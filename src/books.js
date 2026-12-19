// Dukkan "books": one accounting engine + suppliers/purchasing + customers/CRM + expenses.
// Every money event (sale, refund, purchase, payment, expense, stock count) is posted here as a
// balanced double-entry journal entry, and the customer/supplier sub-ledgers are updated in the
// same step so the general ledger and the party balances can never silently drift apart.
import crypto from 'node:crypto';

const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const r2 = (v) => Math.round(n(v) * 100) / 100;
const r3 = (v) => Math.round(n(v) * 1000) / 1000;
const EPS = 0.009;

export const CODES = { CASH: '1010', BANK: '1020', AR: '1120', INV: '1140', AP: '2010', TAX: '2150', CAPITAL: '3010', DRAW: '3020', REV: '4010', RETURNS: '4020', OTHER_INC: '4090', COGS: '5010', SHRINK: '5210' };

export const CHART = [
  { code: '1010', name: 'الصندوق (نقدية)', type: 'asset', normalSide: 'debit' },
  { code: '1020', name: 'البنك والمحافظ والبطاقات', type: 'asset', normalSide: 'debit' },
  { code: '1120', name: 'العملاء (مدينون)', type: 'asset', normalSide: 'debit' },
  { code: '1140', name: 'المخزون', type: 'asset', normalSide: 'debit' },
  { code: '2010', name: 'الموردون (دائنون)', type: 'liability', normalSide: 'credit' },
  { code: '2150', name: 'ضريبة القيمة المضافة المستحقة', type: 'liability', normalSide: 'credit' },
  { code: '3010', name: 'رأس المال والأرصدة الافتتاحية', type: 'equity', normalSide: 'credit' },
  { code: '3020', name: 'مسحوبات المالك', type: 'equity', normalSide: 'debit' },
  { code: '4010', name: 'إيرادات المبيعات', type: 'revenue', normalSide: 'credit' },
  { code: '4020', name: 'مردودات المبيعات', type: 'revenue', normalSide: 'debit' },
  { code: '4090', name: 'إيرادات أخرى', type: 'revenue', normalSide: 'credit' },
  { code: '5010', name: 'تكلفة البضاعة المباعة', type: 'expense', normalSide: 'debit' },
  { code: '5110', name: 'مصروفات تشغيل عامة', type: 'expense', normalSide: 'debit' },
  { code: '5120', name: 'إيجار', type: 'expense', normalSide: 'debit' },
  { code: '5130', name: 'رواتب وأجور', type: 'expense', normalSide: 'debit' },
  { code: '5140', name: 'كهرباء ومياه وغاز', type: 'expense', normalSide: 'debit' },
  { code: '5150', name: 'نقل ومواصلات', type: 'expense', normalSide: 'debit' },
  { code: '5160', name: 'دعاية وتسويق', type: 'expense', normalSide: 'debit' },
  { code: '5170', name: 'صيانة', type: 'expense', normalSide: 'debit' },
  { code: '5180', name: 'اتصالات وإنترنت', type: 'expense', normalSide: 'debit' },
  { code: '5190', name: 'مصروفات أخرى', type: 'expense', normalSide: 'debit' },
  { code: '5210', name: 'فروق وعجز الجرد', type: 'expense', normalSide: 'debit' },
];
const OLD_ENGLISH = /^[A-Za-z&' ]+$/;

const fail = (status, message, extra = {}) => { const e = new Error(message); e.status = status; Object.assign(e, extra); return e; };

export function createBooks(ctx) {
  const { data, product, move, clean, normDigits, recordAudit, upsertBatch, save, dayOf, today, send, readJson } = ctx;

  // ---------------------------------------------------------------- setup
  function ensure() {
    for (const k of ['journalEntries', 'purchaseBills', 'expenses', 'interactions', 'parties', 'ledgerEntries', 'accounts']) if (!Array.isArray(data[k])) data[k] = [];
    if (!data.seq || typeof data.seq !== 'object') data.seq = {};
    if (!data.booksEnabledAt) data.booksEnabledAt = new Date().toISOString();
    let changed = false;
    for (const c of CHART) {
      const ex = data.accounts.find((a) => a.code === c.code);
      if (!ex) { data.accounts.push({ id: 'acc-' + c.code, ...c, balance: 0 }); changed = true; }
      else if (OLD_ENGLISH.test(String(ex.name || ''))) { ex.name = c.name; changed = true; }
    }
    if (changed) rebuildBalances();
  }
  const nextSeq = (k, floor = 0) => { data.seq[k] = Math.max(n(data.seq[k]), floor) + 1; return data.seq[k]; };
  const acc = (code) => data.accounts.find((a) => a.code === String(code));
  const cashAcc = (method) => (method === 'cash' ? CODES.CASH : CODES.BANK);
  const partyOf = (id) => data.parties.find((p) => p.id === id);

  function signed(a, d, c) { return a.normalSide === 'credit' ? c - d : d - c; }
  function rebuildBalances() {
    const tot = new Map();
    for (const j of data.journalEntries) for (const l of j.lines) { const t = tot.get(l.accountCode) || { d: 0, c: 0 }; t.d += n(l.debit); t.c += n(l.credit); tot.set(l.accountCode, t); }
    for (const a of data.accounts) { const t = tot.get(a.code) || { d: 0, c: 0 }; a.balance = r2(signed(a, t.d, t.c)); }
  }

  // The single place where journal entries are created. Idempotent per `ref`.
  function post({ ref, type = 'manual', memo = '', lines, at, partyId = null, by = 'system', docNo = null }) {
    ensure();
    if (ref && data.journalEntries.some((j) => j.syncRef === ref)) return null;
    const ls = (lines || []).map((l) => ({ accountCode: String(l.accountCode), debit: r2(Math.max(0, n(l.debit))), credit: r2(Math.max(0, n(l.credit))), memo: l.memo || '' })).filter((l) => l.debit > 0 || l.credit > 0);
    if (ls.length < 2) return null;
    for (const l of ls) if (!acc(l.accountCode)) throw fail(400, 'حساب غير موجود: ' + l.accountCode);
    if (ls.some((l) => l.debit > 0 && l.credit > 0)) throw fail(400, 'السطر الواحد لا يكون مدينًا ودائنًا معًا');
    const td = r2(ls.reduce((s, l) => s + l.debit, 0));
    const tc = r2(ls.reduce((s, l) => s + l.credit, 0));
    if (Math.abs(td - tc) > EPS) throw fail(400, `القيد غير متوازن: مدين ${td} ≠ دائن ${tc}`);
    for (const l of ls) { const a = acc(l.accountCode); a.balance = r2(n(a.balance) + signed(a, l.debit, l.credit)); }
    const entry = { id: crypto.randomUUID(), no: nextSeq('journal', data.journalEntries.length), date: at || new Date().toISOString(), memo, syncRef: ref || null, refType: type, docNo, partyId, by, lines: ls, totalDebit: td, totalCredit: tc, engine: 'books' };
    data.journalEntries.push(entry);
    return entry;
  }

  // ---------------------------------------------------------------- parties (sub-ledgers)
  function ledger(party, kind, delta, { ref = '', note = '', by = 'system', at, journalNo = null } = {}) {
    const before = r2(party.balance);
    party.balance = r2(before + delta);
    party.updatedAt = new Date().toISOString();
    const e = { id: crypto.randomUUID(), partyId: party.id, kind, amount: Math.abs(r2(delta)), delta: r2(delta), balanceAfter: party.balance, ref: String(ref || ''), note: clean(note, 200), by, at: at || new Date().toISOString(), journalNo };
    data.ledgerEntries.unshift(e);
    return e;
  }

  function creditCheck(partyId, extra) {
    const p = partyOf(partyId);
    if (!p || p.type !== 'customer') throw fail(400, 'اختر عميلًا مسجلًا للبيع الآجل', { code: 'party' });
    if (p.active === false) throw fail(400, 'العميل موقوف');
    if (p.creditLimit > 0 && r2(p.balance + extra) > p.creditLimit + EPS) throw fail(400, `تجاوز حد الائتمان للعميل ${p.name}: المستحق سيصبح ${r2(p.balance + extra)} والحد ${p.creditLimit}`, { code: 'credit_limit' });
    return p;
  }

  function createParty(b, by = 'owner') {
    ensure();
    const name = clean(b.name, 120);
    if (!name) throw fail(400, 'اسم الجهة مطلوب');
    const type = b.type === 'supplier' ? 'supplier' : 'customer';
    const phone = clean(normDigits(b.phone), 40);
    const dup = phone && data.parties.find((p) => p.type === type && p.phone === phone && p.active !== false);
    if (dup && !b.force) throw fail(409, `رقم الهاتف ده مسجل بالفعل باسم: ${dup.name}`, { code: 'duplicate', partyId: dup.id });
    const opening = r2(normDigits(b.openingBalance ?? 0));
    const limit = Math.max(0, r2(normDigits(b.creditLimit ?? 0)));
    const prefix = type === 'supplier' ? 'SUP' : 'CUS';
    const party = { id: crypto.randomUUID(), code: `${prefix}-${nextSeq('party_' + type, data.parties.filter((p) => p.type === type).length)}`, type, name, phone, address: clean(b.address, 200), taxNo: clean(b.taxNo, 50), email: clean(b.email, 120), city: clean(b.city, 60), notes: clean(b.notes, 1000), tags: cleanTags(b.tags), birthday: clean(b.birthday, 10), stage: b.stage === 'lead' ? 'lead' : 'customer', creditLimit: limit, openingBalance: opening, balance: 0, active: true, createdAt: new Date().toISOString() };
    data.parties.push(party);
    if (opening !== 0) {
      const sign = type === 'customer' ? 1 : -1; // positive balance: customer owes us / we owe supplier
      const d = opening * sign;
      const control = type === 'customer' ? CODES.AR : CODES.AP;
      const j = post({ ref: 'open:' + party.id, type: 'party.opening', memo: 'رصيد افتتاحي — ' + name, partyId: party.id, by, lines: d > 0 ? [{ accountCode: control, debit: Math.abs(opening) }, { accountCode: CODES.CAPITAL, credit: Math.abs(opening) }] : [{ accountCode: CODES.CAPITAL, debit: Math.abs(opening) }, { accountCode: control, credit: Math.abs(opening) }] });
      ledger(party, 'opening', opening, { ref: party.code, note: 'رصيد افتتاحي', by, journalNo: j?.no });
    }
    recordAudit(data, { action: 'party.create', entity: 'party', entityId: party.id, actor: by, after: { name, type, opening } });
    return party;
  }
  const cleanTags = (t) => (Array.isArray(t) ? t : String(t || '').split(/[,،]/)).map((x) => clean(x, 24)).filter(Boolean).slice(0, 8);

  function updateParty(id, b, by = 'owner') {
    const p = partyOf(id);
    if (!p) throw fail(404, 'غير موجود');
    if (b.name !== undefined) { const nm = clean(b.name, 120); if (!nm) throw fail(400, 'الاسم مطلوب'); p.name = nm; }
    if (b.phone !== undefined) {
      const ph = clean(normDigits(b.phone), 40);
      const dup = ph && data.parties.find((x) => x.id !== p.id && x.type === p.type && x.phone === ph && x.active !== false);
      if (dup && !b.force) throw fail(409, `رقم الهاتف ده مسجل بالفعل باسم: ${dup.name}`, { code: 'duplicate' });
      p.phone = ph;
    }
    for (const [k, len] of [['address', 200], ['taxNo', 50], ['email', 120], ['city', 60], ['notes', 1000], ['birthday', 10]]) if (b[k] !== undefined) p[k] = clean(b[k], len);
    if (b.tags !== undefined) p.tags = cleanTags(b.tags);
    if (b.stage !== undefined) p.stage = b.stage === 'lead' ? 'lead' : 'customer';
    if (b.creditLimit !== undefined) p.creditLimit = Math.max(0, r2(normDigits(b.creditLimit)));
    if (typeof b.active === 'boolean') p.active = b.active;
    p.updatedAt = new Date().toISOString();
    recordAudit(data, { action: 'party.update', entity: 'party', entityId: p.id, actor: by, after: { name: p.name } });
    return p;
  }

  function partyPayment({ partyId, amount, method = 'cash', note = '', ref = '', by = 'owner', at }) {
    ensure();
    const p = partyOf(partyId);
    if (!p) throw fail(404, 'الجهة غير موجودة');
    const amt = r2(normDigits(amount));
    if (!(amt > 0)) throw fail(400, 'المبلغ لازم يكون أكبر من صفر');
    const m = method === 'cash' ? 'cash' : 'bank';
    const isCustomer = p.type === 'customer';
    const j = post({ ref: null, type: isCustomer ? 'receipt' : 'payment', memo: (isCustomer ? 'تحصيل من ' : 'سداد إلى ') + p.name, partyId: p.id, by, at, lines: isCustomer ? [{ accountCode: cashAcc(m), debit: amt }, { accountCode: CODES.AR, credit: amt }] : [{ accountCode: CODES.AP, debit: amt }, { accountCode: cashAcc(m), credit: amt }] });
    const e = ledger(p, 'payment', -amt, { ref, note: note || (isCustomer ? 'تحصيل' : 'سداد'), by, at, journalNo: j.no });
    e.method = m;
    recordAudit(data, { action: isCustomer ? 'party.receipt' : 'party.payment', entity: 'party', entityId: p.id, actor: by, after: { amount: amt, method: m, balance: p.balance } });
    return { party: p, entry: e, journal: j };
  }

  // Manual correction of a party balance (write-off, fee, error fix). Posted against income/expense so books stay balanced.
  function partyAdjust({ partyId, delta, note = '', by = 'owner' }) {
    const p = partyOf(partyId);
    if (!p) throw fail(404, 'الجهة غير موجودة');
    const d = r2(normDigits(delta));
    if (!d) throw fail(400, 'قيمة التسوية لازم تكون غير صفر');
    if (!clean(note, 200)) throw fail(400, 'اكتب سبب التسوية');
    const a = Math.abs(d);
    let lines;
    if (p.type === 'customer') lines = d > 0 ? [{ accountCode: CODES.AR, debit: a }, { accountCode: CODES.OTHER_INC, credit: a }] : [{ accountCode: '5190', debit: a }, { accountCode: CODES.AR, credit: a }];
    else lines = d > 0 ? [{ accountCode: '5190', debit: a }, { accountCode: CODES.AP, credit: a }] : [{ accountCode: CODES.AP, debit: a }, { accountCode: CODES.OTHER_INC, credit: a }];
    const j = post({ type: 'party.adjust', memo: 'تسوية رصيد ' + p.name + ' — ' + note, partyId: p.id, by, lines });
    const e = ledger(p, 'adjust', d, { note, by, journalNo: j.no });
    recordAudit(data, { action: 'party.adjust', entity: 'party', entityId: p.id, actor: by, after: { delta: d, note } });
    return { party: p, entry: e };
  }

  // ---------------------------------------------------------------- sales
  const saleCogs = (sale) => r2(sale.items.reduce((s, i) => s + n(i.qty) * n(i.cost), 0));

  // Called by sell() after the sale object is built and stock moved. Throws on a bad credit sale BEFORE anything is saved
  // (sell() calls `prepareSale` first for validation).
  function prepareSale(b, total, by) {
    const method = ['cash', 'card', 'wallet', 'credit'].includes(b.method) ? b.method : 'cash';
    if (method !== 'credit') return { method, partyId: b.partyId && partyOf(b.partyId) ? b.partyId : null, creditAmount: 0, paid: null };
    const paid = Math.min(total, Math.max(0, r2(normDigits(b.paid ?? 0))));
    const creditAmount = r2(total - paid);
    const p = creditCheck(b.partyId, creditAmount);
    return { method, partyId: p.id, creditAmount, paid };
  }

  function postSale(sale, by) {
    ensure();
    const credit = r2(sale.creditAmount || 0);
    const cashPart = r2(sale.total - credit);
    const net = r2(sale.total - sale.tax);
    const cogs = saleCogs(sale);
    const payAcc = sale.method === 'credit' ? CODES.CASH : cashAcc(sale.method);
    const lines = [];
    if (cashPart > 0) lines.push({ accountCode: payAcc, debit: cashPart });
    if (credit > 0) lines.push({ accountCode: CODES.AR, debit: credit });
    lines.push({ accountCode: CODES.REV, credit: net });
    if (sale.tax > 0) lines.push({ accountCode: CODES.TAX, credit: sale.tax });
    if (cogs > 0) { lines.push({ accountCode: CODES.COGS, debit: cogs }); lines.push({ accountCode: CODES.INV, credit: cogs }); }
    const j = post({ ref: 'sale:' + sale.id, type: 'sale', memo: 'فاتورة بيع #' + sale.no, docNo: sale.no, partyId: sale.partyId || null, by, at: sale.at, lines });
    if (sale.partyId) {
      const p = partyOf(sale.partyId);
      if (p && sale.method === 'credit') {
        ledger(p, 'debit', sale.total, { ref: 'S-' + sale.no, note: 'فاتورة بيع آجل', by, at: sale.at, journalNo: j?.no });
        if (cashPart > 0) { const e = ledger(p, 'payment', -cashPart, { ref: 'S-' + sale.no, note: 'دفعة مقدمة', by, at: sale.at, journalNo: j?.no }); e.method = 'cash'; }
      }
    }
    return j;
  }

  function postRefund(sale, by) {
    ensure();
    const credit = r2(sale.creditAmount || 0);
    const cashPart = r2(sale.total - credit);
    const net = r2(sale.total - sale.tax);
    const cogs = saleCogs(sale);
    const payAcc = sale.method === 'credit' ? CODES.CASH : cashAcc(sale.method);
    const lines = [{ accountCode: CODES.RETURNS, debit: net }];
    if (sale.tax > 0) lines.push({ accountCode: CODES.TAX, debit: sale.tax });
    if (cashPart > 0) lines.push({ accountCode: payAcc, credit: cashPart });
    if (credit > 0) lines.push({ accountCode: CODES.AR, credit: credit });
    if (cogs > 0) { lines.push({ accountCode: CODES.INV, debit: cogs }); lines.push({ accountCode: CODES.COGS, credit: cogs }); }
    const j = post({ ref: 'refund:' + sale.id, type: 'sale.refund', memo: 'مرتجع فاتورة #' + sale.no, docNo: sale.no, partyId: sale.partyId || null, by, lines });
    if (sale.partyId && sale.method === 'credit') {
      const p = partyOf(sale.partyId);
      if (p) {
        if (cashPart > 0) { const e = ledger(p, 'debit', cashPart, { ref: 'S-' + sale.no, note: 'رد الدفعة المقدمة (مرتجع)', by, journalNo: j?.no }); e.method = 'cash'; }
        ledger(p, 'refund', -sale.total, { ref: 'S-' + sale.no, note: 'مرتجع فاتورة', by, journalNo: j?.no });
      }
    }
    return j;
  }

  // ---------------------------------------------------------------- purchases
  function normBillItems(items) {
    const out = [];
    for (const it of Array.isArray(items) ? items : []) {
      const pr = product(it.productId);
      const qty = r3(normDigits(it.qty));
      if (!pr || !(qty > 0)) throw fail(400, 'صنف أو كمية غير صحيحة');
      const cost = it.cost != null && String(it.cost).trim() !== '' ? Math.max(0, r2(normDigits(it.cost))) : pr.cost;
      out.push({ productId: pr.id, name: pr.name, qty, cost, total: r2(qty * cost), returned: 0, batchNo: clean(it.batchNo, 60), expiryDate: clean(it.expiryDate, 30) || null });
    }
    if (!out.length) throw fail(400, 'ضيف صنف واحد على الأقل');
    return out;
  }

  function newBill(b, by, status) {
    ensure();
    const items = normBillItems(b.items);
    const supplier = b.supplierId ? partyOf(b.supplierId) : null;
    if (b.supplierId && (!supplier || supplier.type !== 'supplier')) throw fail(400, 'المورد غير موجود');
    const total = r2(items.reduce((s, i) => s + i.total, 0));
    const method = b.method === 'bank' || b.method === 'card' || b.method === 'wallet' ? 'bank' : 'cash';
    const bill = { id: crypto.randomUUID(), no: nextSeq(status === 'ordered' ? 'po' : 'bill'), kind: status === 'ordered' ? 'order' : 'bill', status: status === 'ordered' ? 'ordered' : 'pending', supplierId: supplier?.id || null, supplierName: supplier?.name || clean(b.supplier, 80) || '', ref: clean(b.ref, 40), items, total, paid: 0, method, note: clean(b.note, 300), warehouseId: b.warehouseId || null, expectedAt: clean(b.expectedAt, 10) || null, createdAt: new Date().toISOString(), receivedAt: null, by, returns: [], _paidInput: b.paid };
    return bill;
  }

  function receiveBill(bill, by) {
    if (bill.status === 'received') throw fail(409, 'تم الاستلام قبل كده');
    const supplier = bill.supplierId ? partyOf(bill.supplierId) : null;
    const total = bill.total;
    let paid = supplier ? Math.min(total, Math.max(0, r2(normDigits(bill._paidInput ?? 0)))) : total; // no supplier → cash purchase, fully paid
    delete bill._paidInput;
    const credit = r2(total - paid);
    for (const it of bill.items) {
      const pr = product(it.productId);
      if (!pr) throw fail(400, 'صنف محذوف: ' + it.name);
      const before = Math.max(0, pr.stock);
      pr.cost = before + it.qty > 0 ? r2((before * pr.cost + it.qty * it.cost) / (before + it.qty)) : it.cost;
      move(pr, 'purchase', it.qty, { cost: it.cost, note: bill.supplierName, ref: 'B-' + bill.no, by });
      if (it.batchNo || it.expiryDate) upsertBatch(data, { productId: pr.id, batchNo: it.batchNo || `RCV-B${bill.no}`, expiryDate: it.expiryDate, qty: it.qty, warehouseId: bill.warehouseId, actor: by });
    }
    bill.status = 'received'; bill.kind = 'bill'; bill.receivedAt = new Date().toISOString(); bill.paid = paid;
    if (!bill.billNo) bill.billNo = bill.no;
    const lines = [{ accountCode: CODES.INV, debit: total }];
    if (paid > 0) lines.push({ accountCode: cashAcc(bill.method), credit: paid });
    if (credit > 0) lines.push({ accountCode: CODES.AP, credit: credit });
    const j = post({ ref: 'bill:' + bill.id, type: 'purchase', memo: 'فاتورة شراء #' + bill.no + (bill.supplierName ? ' — ' + bill.supplierName : ''), docNo: bill.no, partyId: supplier?.id || null, by, lines });
    if (supplier) {
      ledger(supplier, 'debit', total, { ref: 'B-' + bill.no, note: 'فاتورة شراء' + (bill.ref ? ' ' + bill.ref : ''), by, journalNo: j?.no });
      if (paid > 0) { const e = ledger(supplier, 'payment', -paid, { ref: 'B-' + bill.no, note: 'دفعة عند الاستلام', by, journalNo: j?.no }); e.method = bill.method; }
    }
    recordAudit(data, { action: 'purchase.receive', entity: 'purchase', entityId: bill.id, actor: by, after: { no: bill.no, total, paid, supplier: bill.supplierName } });
    return bill;
  }

  function purchaseReturn(billId, b, by) {
    const bill = data.purchaseBills.find((x) => x.id === billId);
    if (!bill || bill.status !== 'received') throw fail(404, 'فاتورة الشراء غير موجودة أو لم تُستلم');
    const lines = [];
    let amount = 0;
    for (const it of Array.isArray(b.items) ? b.items : []) {
      const bi = bill.items.find((x) => x.productId === it.productId);
      const qty = r3(normDigits(it.qty));
      if (!bi || !(qty > 0)) continue;
      if (qty > r3(bi.qty - bi.returned) + 0.0005) throw fail(400, `كمية المرتجع أكبر من المتاح للصنف ${bi.name}`);
      const pr = product(bi.productId);
      if (pr && !data.settings.allowNegative && pr.stock < qty) throw fail(400, `الرصيد الحالي للصنف ${bi.name} أقل من كمية المرتجع`);
      lines.push({ bi, pr, qty });
      amount = r2(amount + qty * bi.cost);
    }
    if (!lines.length) throw fail(400, 'اختر أصناف المرتجع');
    const supplier = bill.supplierId ? partyOf(bill.supplierId) : null;
    const mode = supplier && b.mode !== 'cash' ? 'credit' : 'cash';
    const method = b.method === 'bank' ? 'bank' : 'cash';
    let invValue = 0;
    for (const { bi, pr, qty } of lines) { bi.returned = r3(bi.returned + qty); invValue = r2(invValue + qty * (pr ? pr.cost : bi.cost)); if (pr) move(pr, 'purchase_return', -qty, { cost: bi.cost, ref: 'B-' + bill.no, by }); }
    const variance = r2(amount - invValue); // supplier credits the invoice price; stock leaves at average cost
    const rid = crypto.randomUUID();
    const jl = [mode === 'credit' ? { accountCode: CODES.AP, debit: amount } : { accountCode: cashAcc(method), debit: amount }, { accountCode: CODES.INV, credit: invValue }];
    if (variance > 0) jl.push({ accountCode: CODES.SHRINK, credit: variance }); else if (variance < 0) jl.push({ accountCode: CODES.SHRINK, debit: -variance });
    const j = post({ ref: 'billret:' + rid, type: 'purchase.return', memo: 'مرتجع مشتريات على فاتورة #' + bill.no, docNo: bill.no, partyId: supplier?.id || null, by, lines: jl });
    if (supplier && mode === 'credit') ledger(supplier, 'return', -amount, { ref: 'B-' + bill.no, note: 'مرتجع مشتريات', by, journalNo: j?.no });
    bill.returns.push({ id: rid, at: new Date().toISOString(), amount, mode, items: lines.map((l) => ({ productId: l.bi.productId, qty: l.qty })) });
    recordAudit(data, { action: 'purchase.return', entity: 'purchase', entityId: bill.id, actor: by, after: { amount, mode } });
    return bill;
  }

  // ---------------------------------------------------------------- expenses & equity
  function addExpense(b, by) {
    ensure();
    const a = acc(b.category);
    if (!a || a.type !== 'expense' || a.code === CODES.COGS) throw fail(400, 'اختر بند مصروف صحيح');
    const amount = r2(normDigits(b.amount));
    if (!(amount > 0)) throw fail(400, 'المبلغ لازم يكون أكبر من صفر');
    const method = b.method === 'bank' ? 'bank' : 'cash';
    const ex = { id: crypto.randomUUID(), no: nextSeq('expense'), category: a.code, categoryName: a.name, amount, method, payee: clean(b.payee, 80), note: clean(b.note, 200), at: b.at ? new Date(b.at).toISOString() : new Date().toISOString(), by, voided: false };
    const j = post({ ref: 'exp:' + ex.id, type: 'expense', memo: `مصروف: ${a.name}${ex.payee ? ' — ' + ex.payee : ''}`, docNo: ex.no, by, at: ex.at, lines: [{ accountCode: a.code, debit: amount }, { accountCode: cashAcc(method), credit: amount }] });
    ex.journalNo = j.no;
    data.expenses.unshift(ex);
    recordAudit(data, { action: 'expense.create', entity: 'expense', entityId: ex.id, actor: by, after: { amount, category: a.code } });
    return ex;
  }
  function voidExpense(id, by) {
    const ex = data.expenses.find((x) => x.id === id);
    if (!ex) throw fail(404, 'غير موجود');
    if (ex.voided) throw fail(409, 'ملغي بالفعل');
    post({ ref: 'expvoid:' + ex.id, type: 'expense.void', memo: 'إلغاء مصروف #' + ex.no, docNo: ex.no, by, lines: [{ accountCode: cashAcc(ex.method), debit: ex.amount }, { accountCode: ex.category, credit: ex.amount }] });
    ex.voided = true; ex.voidedAt = new Date().toISOString();
    recordAudit(data, { action: 'expense.void', entity: 'expense', entityId: ex.id, actor: by, after: { amount: ex.amount } });
    return ex;
  }
  function equity(b, by) {
    const amount = r2(normDigits(b.amount));
    if (!(amount > 0)) throw fail(400, 'المبلغ لازم يكون أكبر من صفر');
    const method = b.method === 'bank' ? 'bank' : 'cash';
    const isDraw = b.kind === 'draw';
    if (!isDraw && b.kind !== 'capital') throw fail(400, 'نوع غير صحيح');
    return post({ type: isDraw ? 'equity.draw' : 'equity.capital', memo: (isDraw ? 'مسحوبات المالك' : 'إضافة رأس مال') + (b.note ? ' — ' + clean(b.note, 100) : ''), by, lines: isDraw ? [{ accountCode: CODES.DRAW, debit: amount }, { accountCode: cashAcc(method), credit: amount }] : [{ accountCode: cashAcc(method), debit: amount }, { accountCode: CODES.CAPITAL, credit: amount }] });
  }

  function postStockCount(refId, diffValue, by) {
    const v = r2(diffValue);
    if (!v) return null;
    return post({ ref: 'count:' + refId + ':' + Math.random().toString(36).slice(2, 6), type: 'stock.count', memo: v > 0 ? 'زيادة جرد' : 'عجز جرد', by, lines: v > 0 ? [{ accountCode: CODES.INV, debit: v }, { accountCode: CODES.SHRINK, credit: v }] : [{ accountCode: CODES.SHRINK, debit: -v }, { accountCode: CODES.INV, credit: -v }] });
  }
  function postOpeningStock(pr, qty, by) {
    const v = r2(qty * pr.cost);
    if (v <= 0) return null;
    return post({ ref: 'open-stock:' + pr.id + ':' + Date.now() + ':' + Math.random().toString(36).slice(2, 6), type: 'stock.opening', memo: 'مخزون افتتاحي — ' + pr.name, by, lines: [{ accountCode: CODES.INV, debit: v }, { accountCode: CODES.CAPITAL, credit: v }] });
  }

  // ---------------------------------------------------------------- reports
  const inRange = (iso, from, to) => { const d = dayOf(iso); return (!from || d >= from) && (!to || d <= to); };
  function totalsByAccount({ from = '', to = '', before = false } = {}) {
    const m = new Map();
    for (const j of data.journalEntries) {
      const d = dayOf(j.date);
      if (before ? !(d < from) : !inRange(j.date, from, to)) continue;
      for (const l of j.lines) { const t = m.get(l.accountCode) || { d: 0, c: 0 }; t.d += n(l.debit); t.c += n(l.credit); m.set(l.accountCode, t); }
    }
    return m;
  }
  const signedBal = (a, t) => (t ? r2(signed(a, t.d, t.c)) : 0);

  function trialBalance(to = '') {
    ensure();
    const m = totalsByAccount({ to });
    let td = 0, tc = 0;
    const rows = data.accounts.slice().sort((a, b) => a.code.localeCompare(b.code)).map((a) => {
      const t = m.get(a.code) || { d: 0, c: 0 };
      const net = r2(t.d - t.c);
      const debit = net > 0 ? net : 0, credit = net < 0 ? -net : 0;
      td = r2(td + debit); tc = r2(tc + credit);
      return { code: a.code, name: a.name, type: a.type, debit, credit, balance: signedBal(a, t) };
    }).filter((r) => r.debit || r.credit || ['asset', 'liability'].includes(r.type));
    return { rows, totalDebit: td, totalCredit: tc, balanced: Math.abs(td - tc) <= EPS };
  }

  function incomeStatement(from = '', to = '') {
    ensure();
    const m = totalsByAccount({ from, to });
    const rev = [], exp = [];
    for (const a of data.accounts) {
      const t = m.get(a.code); if (!t) continue;
      if (a.type === 'revenue') { const amount = r2(t.c - t.d); if (amount) rev.push({ code: a.code, name: a.name, amount }); }
      if (a.type === 'expense') { const amount = r2(t.d - t.c); if (amount) exp.push({ code: a.code, name: a.name, amount }); }
    }
    const totalRevenue = r2(rev.reduce((s, x) => s + x.amount, 0));
    const cogs = r2(exp.find((x) => x.code === CODES.COGS)?.amount || 0);
    const opex = exp.filter((x) => x.code !== CODES.COGS);
    const totalOpex = r2(opex.reduce((s, x) => s + x.amount, 0));
    return { from, to, revenues: rev, totalRevenue, cogs, grossProfit: r2(totalRevenue - cogs), expenses: opex, totalExpenses: totalOpex, netIncome: r2(totalRevenue - cogs - totalOpex), margin: totalRevenue ? r2(((totalRevenue - cogs - totalOpex) / totalRevenue) * 100) : 0 };
  }

  function balanceSheet(to = '') {
    ensure();
    const m = totalsByAccount({ to });
    const grp = { asset: [], liability: [], equity: [] };
    let profit = 0;
    for (const a of data.accounts) {
      const t = m.get(a.code); if (!t) continue;
      if (a.type === 'revenue') profit += t.c - t.d;
      else if (a.type === 'expense') profit -= t.d - t.c;
      else { const amount = r2(t.d - t.c) * (a.type === 'asset' ? 1 : -1); if (amount) grp[a.type].push({ code: a.code, name: a.name, amount: r2(amount) }); }
    }
    grp.equity.push({ code: '—', name: 'أرباح (خسائر) الفترة المحتجزة', amount: r2(profit) });
    const sum = (arr) => r2(arr.reduce((s, x) => s + x.amount, 0));
    const assets = sum(grp.asset), liabilities = sum(grp.liability), eq = sum(grp.equity);
    return { to, assets: grp.asset, liabilities: grp.liability, equity: grp.equity, totalAssets: assets, totalLiabilities: liabilities, totalEquity: eq, balanced: Math.abs(assets - liabilities - eq) <= EPS };
  }

  function generalLedger(code, from = '', to = '') {
    const a = acc(code); if (!a) throw fail(404, 'الحساب غير موجود');
    const prior = totalsByAccount({ from, before: true });
    let run = from ? signedBal(a, prior.get(a.code)) : 0;
    const opening = run;
    const rows = [];
    for (const j of data.journalEntries.slice().sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.no - y.no))) {
      if (!inRange(j.date, from, to)) continue;
      for (const l of j.lines) if (l.accountCode === a.code) { run = r2(run + signed(a, n(l.debit), n(l.credit))); rows.push({ no: j.no, date: j.date, memo: j.memo, type: j.refType, debit: l.debit, credit: l.credit, balance: run }); }
    }
    return { account: a, opening, rows, closing: run };
  }

  function vatReport(from = '', to = '') {
    const m = totalsByAccount({ from, to });
    const tax = m.get(CODES.TAX) || { d: 0, c: 0 };
    const rev = m.get(CODES.REV) || { d: 0, c: 0 };
    const ret = m.get(CODES.RETURNS) || { d: 0, c: 0 };
    const taxableSales = r2(rev.c - rev.d - (ret.d - ret.c));
    return { from, to, taxableSales, taxCollected: r2(tax.c), taxReturned: r2(tax.d), netTaxDue: r2(tax.c - tax.d), rate: n(data.settings.taxRate) };
  }

  function aging(type) {
    const now = Date.now();
    const rows = [];
    for (const p of data.parties.filter((x) => x.type === type && x.active !== false)) {
      if (!(p.balance > EPS)) continue;
      const entries = data.ledgerEntries.filter((e) => e.partyId === p.id).slice().reverse();
      let credits = r2(entries.filter((e) => e.delta < 0).reduce((s, e) => s - e.delta, 0));
      const buckets = { current: 0, d30: 0, d60: 0, d90: 0 };
      for (const e of entries.filter((x) => x.delta > 0)) { // oldest first: payments settle the oldest charges
        let open = e.delta;
        const used = Math.min(open, credits); open = r2(open - used); credits = r2(credits - used);
        if (open <= 0) continue;
        const days = Math.floor((now - Date.parse(e.at)) / 864e5);
        if (days <= 30) buckets.current += open; else if (days <= 60) buckets.d30 += open; else if (days <= 90) buckets.d60 += open; else buckets.d90 += open;
      }
      rows.push({ id: p.id, name: p.name, phone: p.phone, balance: p.balance, current: r2(buckets.current), d30: r2(buckets.d30), d60: r2(buckets.d60), d90: r2(buckets.d90) });
    }
    rows.sort((a, b) => b.balance - a.balance);
    return { type, rows, total: r2(rows.reduce((s, x) => s + x.balance, 0)) };
  }

  function cashbook(from = '', to = '') {
    const prior = totalsByAccount({ from, before: true });
    const book = {};
    for (const code of [CODES.CASH, CODES.BANK]) {
      const a = acc(code);
      let run = from ? signedBal(a, prior.get(code)) : 0;
      const opening = run, rows = [];
      for (const j of data.journalEntries.slice().sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.no - y.no))) {
        if (!inRange(j.date, from, to)) continue;
        for (const l of j.lines) if (l.accountCode === code) { run = r2(run + n(l.debit) - n(l.credit)); rows.push({ no: j.no, date: j.date, memo: j.memo, in: l.debit, out: l.credit, balance: run }); }
      }
      book[code === CODES.CASH ? 'cash' : 'bank'] = { name: a.name, opening, rows, closing: run, totalIn: r2(rows.reduce((s, r) => s + r.in, 0)), totalOut: r2(rows.reduce((s, r) => s + r.out, 0)) };
    }
    return book;
  }

  // Control-account reconciliation: the general ledger must agree with the sub-ledgers.
  function health() {
    ensure();
    const tb = trialBalance();
    const bal = (code) => r2(acc(code)?.balance || 0);
    const sum = (type) => r2(data.parties.filter((p) => p.type === type).reduce((s, p) => s + n(p.balance), 0));
    const invValue = r2(data.products.reduce((s, p) => s + n(p.stock) * n(p.cost), 0));
    const checks = [
      { key: 'trial', label: 'ميزان المراجعة متوازن (مدين = دائن)', ok: tb.balanced, ledger: tb.totalDebit, other: tb.totalCredit, fixable: false },
      { key: 'ar', label: 'حساب العملاء = مجموع أرصدة العملاء', ok: Math.abs(bal(CODES.AR) - sum('customer')) <= EPS, ledger: bal(CODES.AR), other: sum('customer'), fixable: true },
      { key: 'ap', label: 'حساب الموردين = مجموع أرصدة الموردين', ok: Math.abs(bal(CODES.AP) - sum('supplier')) <= EPS, ledger: bal(CODES.AP), other: sum('supplier'), fixable: true },
      { key: 'inv', label: 'حساب المخزون = قيمة المخزون (الكمية × التكلفة)', ok: Math.abs(bal(CODES.INV) - invValue) <= Math.max(1, Math.abs(invValue) * 0.005), ledger: bal(CODES.INV), other: invValue, fixable: true },
    ];
    const bs = balanceSheet();
    checks.push({ key: 'bs', label: 'الميزانية: الأصول = الخصوم + حقوق الملكية', ok: bs.balanced, ledger: bs.totalAssets, other: r2(bs.totalLiabilities + bs.totalEquity), fixable: false });
    return { ok: checks.every((c) => c.ok), checks, entries: data.journalEntries.length };
  }

  function reconcile(by) {
    const out = [];
    const h = health();
    const adj = (key, memo, diff, lines) => { const j = post({ type: 'reconcile', memo, by, ref: null, lines }); out.push({ key, diff, journal: j?.no }); };
    for (const c of h.checks.filter((x) => !x.ok && x.fixable)) {
      const d = r2(c.other - c.ledger); // amount to add to the ledger account
      const a = Math.abs(d);
      if (c.key === 'ar') adj('ar', 'تسوية حساب العملاء مع كشوف العملاء', d, d > 0 ? [{ accountCode: CODES.AR, debit: a }, { accountCode: CODES.CAPITAL, credit: a }] : [{ accountCode: CODES.CAPITAL, debit: a }, { accountCode: CODES.AR, credit: a }]);
      if (c.key === 'ap') adj('ap', 'تسوية حساب الموردين مع كشوف الموردين', d, d > 0 ? [{ accountCode: CODES.CAPITAL, debit: a }, { accountCode: CODES.AP, credit: a }] : [{ accountCode: CODES.AP, debit: a }, { accountCode: CODES.CAPITAL, credit: a }]);
      if (c.key === 'inv') adj('inv', 'تسوية حساب المخزون مع قيمة المخزون الفعلية', d, d > 0 ? [{ accountCode: CODES.INV, debit: a }, { accountCode: CODES.CAPITAL, credit: a }] : [{ accountCode: CODES.SHRINK, debit: a }, { accountCode: CODES.INV, credit: a }]);
    }
    if (out.length) recordAudit(data, { action: 'books.reconcile', entity: 'books', actor: by, after: out });
    return out;
  }

  // ---------------------------------------------------------------- CRM
  function salesIndex() {
    const idx = new Map();
    for (const s of data.sales) {
      if (s.refunded) continue;
      const key = s.partyId || null;
      if (!key) continue;
      const r = idx.get(key) || { count: 0, total: 0, last: null, first: null };
      r.count++; r.total = r2(r.total + s.total);
      if (!r.last || s.at > r.last) r.last = s.at;
      if (!r.first || s.at < r.first) r.first = s.at;
      idx.set(key, r);
    }
    return idx;
  }
  function segments(p, st, vipSet) {
    const tags = [];
    if (p.type !== 'customer') return tags;
    if (!st || !st.count) tags.push(p.stage === 'lead' ? 'عميل محتمل' : 'بدون مشتريات');
    else {
      const days = Math.floor((Date.now() - Date.parse(st.last)) / 864e5);
      if (vipSet.has(p.id)) tags.push('VIP');
      if (days <= 30) tags.push('نشط'); else if (days > 60) tags.push('خامل');
      if (st.count === 1 && days <= 30) tags.push('جديد');
    }
    if (p.balance > EPS) tags.push('مديون');
    return tags;
  }
  function listParties({ type = '', q = '', segment = '' } = {}) {
    ensure();
    const idx = salesIndex();
    const buyers = data.parties.filter((p) => p.type === 'customer' && (idx.get(p.id)?.count || 0) >= 3).sort((a, b) => idx.get(b.id).total - idx.get(a.id).total);
    const vipSet = new Set(buyers.slice(0, Math.max(1, Math.ceil(buyers.length * 0.1))).map((p) => p.id));
    const billsBy = new Map();
    for (const b of data.purchaseBills) if (b.status === 'received' && b.supplierId) { const r = billsBy.get(b.supplierId) || { count: 0, total: 0, last: null }; r.count++; r.total = r2(r.total + b.total); if (!r.last || b.receivedAt > r.last) r.last = b.receivedAt; billsBy.set(b.supplierId, r); }
    const openTasks = new Map();
    for (const i of data.interactions) if (i.followUpAt && !i.done) openTasks.set(i.partyId, (openTasks.get(i.partyId) || 0) + 1);
    const ql = q.toLowerCase();
    let list = data.parties.filter((p) => (!type || p.type === type) && p.active !== false && (!ql || p.name.toLowerCase().includes(ql) || (p.phone || '').includes(ql) || (p.code || '').toLowerCase().includes(ql)));
    list = list.map((p) => {
      const st = p.type === 'customer' ? idx.get(p.id) : billsBy.get(p.id);
      return { ...p, stats: st ? { count: st.count, total: st.total, last: st.last } : { count: 0, total: 0, last: null }, segments: segments(p, p.type === 'customer' ? idx.get(p.id) : null, vipSet), openTasks: openTasks.get(p.id) || 0 };
    });
    if (segment) list = list.filter((p) => p.segments.includes(segment));
    return list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }

  function partyDetail(id) {
    const p = listParties({ type: '', q: '' }).find((x) => x.id === id) || (() => { const raw = partyOf(id); return raw ? { ...raw, stats: { count: 0, total: 0, last: null }, segments: [], openTasks: 0 } : null; })();
    if (!p) return null;
    const entries = data.ledgerEntries.filter((e) => e.partyId === id).slice().reverse();
    const docs = p.type === 'customer'
      ? data.sales.filter((s) => s.partyId === id).slice(-50).reverse().map((s) => ({ no: s.no, at: s.at, total: s.total, method: s.method, refunded: s.refunded, creditAmount: s.creditAmount || 0 }))
      : data.purchaseBills.filter((b) => b.supplierId === id).slice(-50).reverse().map((b) => ({ id: b.id, no: b.no, at: b.receivedAt || b.createdAt, total: b.total, paid: b.paid, status: b.status }));
    const interactions = data.interactions.filter((i) => i.partyId === id).slice().sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 100);
    return { party: p, ledger: entries.slice().reverse().slice(0, 300).reverse(), docs, interactions };
  }

  function addInteraction(b, by) {
    const p = partyOf(b.partyId);
    if (!p) throw fail(404, 'العميل غير موجود');
    const text = clean(b.text, 1000);
    if (!text) throw fail(400, 'اكتب ملاحظة أو نتيجة التواصل');
    const kind = ['call', 'visit', 'whatsapp', 'note', 'complaint', 'offer'].includes(b.kind) ? b.kind : 'note';
    const follow = /^\d{4}-\d{2}-\d{2}$/.test(b.followUpAt || '') ? b.followUpAt : null;
    const it = { id: crypto.randomUUID(), partyId: p.id, kind, text, by, at: new Date().toISOString(), followUpAt: follow, done: false, doneAt: null };
    data.interactions.unshift(it);
    p.lastContactAt = it.at;
    if (data.interactions.length > 20000) data.interactions.length = 20000;
    return it;
  }

  function tasks() {
    const t = today();
    const rows = data.interactions.filter((i) => i.followUpAt && !i.done).map((i) => ({ ...i, partyName: partyOf(i.partyId)?.name || '—', phone: partyOf(i.partyId)?.phone || '', overdue: i.followUpAt < t, today: i.followUpAt === t }));
    return rows.sort((a, b) => a.followUpAt.localeCompare(b.followUpAt));
  }

  // ---------------------------------------------------------------- dashboard
  function dashboard() {
    ensure();
    const t = today();
    const month = t.slice(0, 7);
    const live = data.sales.filter((s) => !s.refunded);
    const todays = live.filter((s) => dayOf(s.at) === t);
    const days = [...Array(7)].map((_, i) => dayOf(new Date(Date.now() - (6 - i) * 864e5).toISOString()));
    const per = Object.fromEntries(days.map((d) => [d, 0]));
    for (const s of live) { const d = dayOf(s.at); if (d in per) per[d] = r2(per[d] + s.total); }
    const monthPL = incomeStatement(month + '-01', t);
    const todayPL = incomeStatement(t, t);
    const low = data.products.filter((p) => p.active !== false && p.minStock > 0 && p.stock <= p.minStock);
    const ar = aging('customer');
    const overdue = ar.rows.filter((r) => r.d30 + r.d60 + r.d90 > 0);
    const dueTasks = tasks().filter((x) => x.overdue || x.today);
    const h = health();
    const soon = (data.batches || []).filter((b) => b.expiryDate && n(b.qty ?? b.remaining ?? b.stock) > 0 && String(b.expiryDate).slice(0, 10) <= dayOf(new Date(Date.now() + 14 * 864e5).toISOString()));
    const alerts = [];
    if (!h.ok) alerts.push({ level: 'danger', text: 'الدفاتر فيها فروقات تحتاج مراجعة', href: '#accounting' });
    if (low.length) alerts.push({ level: 'warn', text: `${low.length} صنف قرب يخلص أو خلص`, href: '#products?low=1' });
    if (overdue.length) alerts.push({ level: 'warn', text: `${overdue.length} عميل عليه مديونية متأخرة أكثر من 30 يوم`, href: '#customers?segment=مديون' });
    if (dueTasks.length) alerts.push({ level: 'info', text: `${dueTasks.length} متابعة عملاء مستحقة النهاردة أو متأخرة`, href: '#customers?tab=tasks' });
    if (soon.length) alerts.push({ level: 'warn', text: `${soon.length} دفعة بضاعة تنتهي صلاحيتها خلال 14 يوم`, href: '#products' });
    const top = {};
    for (const s of live.filter((x) => dayOf(x.at).slice(0, 7) === month)) for (const i of s.items) { const r = (top[i.productId] ||= { name: i.name, qty: 0, revenue: 0 }); r.qty = r3(r.qty + i.qty); r.revenue = r2(r.revenue + i.qty * i.price); }
    return {
      today: { count: todays.length, total: r2(todays.reduce((s, x) => s + x.total, 0)), profit: todayPL.grossProfit },
      month: { revenue: monthPL.totalRevenue, grossProfit: monthPL.grossProfit, expenses: monthPL.totalExpenses, netIncome: monthPL.netIncome },
      cash: r2(acc(CODES.CASH)?.balance || 0), bank: r2(acc(CODES.BANK)?.balance || 0), receivables: ar.total, payables: aging('supplier').total, inventoryValue: r2(acc(CODES.INV)?.balance || 0),
      lowStock: low.length, lowItems: low.slice(0, 6).map((p) => ({ id: p.id, name: p.name, stock: p.stock, min: p.minStock })),
      topDebtors: ar.rows.slice(0, 5), tasks: dueTasks.slice(0, 6), week: days.map((d) => ({ day: d, total: per[d] })),
      topProducts: Object.values(top).sort((a, b) => b.revenue - a.revenue).slice(0, 5), alerts, booksOk: h.ok,
      productsCount: data.products.filter((p) => p.active !== false).length, salesCount: data.sales.length,
      customersCount: data.parties.filter((p) => p.type === 'customer' && p.active !== false).length, suppliersCount: data.parties.filter((p) => p.type === 'supplier' && p.active !== false).length,
    };
  }

  // ---------------------------------------------------------------- HTTP
  const range = (url) => { const ok = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? s : ''); return [ok(url.searchParams.get('from')), ok(url.searchParams.get('to'))]; };

  async function handle(req, res, url, p, method, who) {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const owner = who === 'owner';
    const need = () => send(res, 403, { error: 'للمالك فقط' });
    const by = req.actor || who;
    let m;
    try {
      ensure();
      // --- readable by any signed-in user (cashier needs customers; staff can log CRM notes)
      if (p === '/api/books/parties' && method === 'GET') return send(res, 200, { parties: listParties({ type: url.searchParams.get('type') || '', q: (url.searchParams.get('q') || '').trim(), segment: url.searchParams.get('segment') || '' }).map((x) => (owner ? x : { id: x.id, name: x.name, phone: x.phone, type: x.type, balance: x.balance, points: x.points || 0, creditLimit: x.creditLimit, segments: x.segments, code: x.code, stats: x.stats, openTasks: x.openTasks })) });
      if (p === '/api/books/parties' && method === 'POST') {
        const b = await readJson(req);
        if (!owner && b.type === 'supplier') return need();
        if (!owner) { b.openingBalance = 0; b.creditLimit = 0; }
        const party = createParty(b, by); save(); return send(res, 201, { party });
      }
      if ((m = p.match(/^\/api\/books\/parties\/([\w-]+)$/)) && method === 'GET') { const d = partyDetail(m[1]); if (!d) return send(res, 404, { error: 'غير موجود' }); if (!owner) { d.ledger = []; } return send(res, 200, d); }
      if ((m = p.match(/^\/api\/books\/parties\/([\w-]+)\/interactions$/)) && method === 'POST') { const b = await readJson(req); const it = addInteraction({ ...b, partyId: m[1] }, by); save(); return send(res, 201, { interaction: it }); }
      if ((m = p.match(/^\/api\/books\/interactions\/([\w-]+)\/done$/)) && method === 'POST') { const it = data.interactions.find((x) => x.id === m[1]); if (!it) return send(res, 404, { error: 'غير موجود' }); it.done = true; it.doneAt = new Date().toISOString(); save(); return send(res, 200, { interaction: it }); }
      if (p === '/api/books/tasks' && method === 'GET') return send(res, 200, { tasks: tasks() });

      // --- owner only from here
      if (!owner) return need();
      if ((m = p.match(/^\/api\/books\/parties\/([\w-]+)$/)) && method === 'PUT') { const party = updateParty(m[1], await readJson(req), by); save(); return send(res, 200, { party }); }
      if ((m = p.match(/^\/api\/books\/parties\/([\w-]+)$/)) && method === 'DELETE') { const party = partyOf(m[1]); if (!party) return send(res, 404, { error: 'غير موجود' }); if (Math.abs(party.balance) > EPS) return send(res, 400, { error: 'مينفعش تحذف جهة عليها رصيد. سوّي الرصيد الأول.' }); party.active = false; save(); return send(res, 200, { ok: true }); }
      if ((m = p.match(/^\/api\/books\/parties\/([\w-]+)\/payment$/)) && method === 'POST') { const b = await readJson(req); const out = partyPayment({ partyId: m[1], amount: b.amount, method: b.method, note: clean(b.note, 200), ref: clean(b.ref, 60), by }); save(); return send(res, 201, out); }
      if ((m = p.match(/^\/api\/books\/parties\/([\w-]+)\/adjust$/)) && method === 'POST') { const b = await readJson(req); const out = partyAdjust({ partyId: m[1], delta: b.delta, note: b.note, by }); save(); return send(res, 201, out); }

      if (p === '/api/books/dashboard' && method === 'GET') return send(res, 200, dashboard());
      if (p === '/api/books/health' && method === 'GET') return send(res, 200, health());
      if (p === '/api/books/reconcile' && method === 'POST') { const out = reconcile(by); save(); return send(res, 200, { adjustments: out, health: health() }); }
      if (p === '/api/books/accounts' && method === 'GET') return send(res, 200, { accounts: data.accounts.slice().sort((a, b) => a.code.localeCompare(b.code)) });
      if (p === '/api/books/accounts' && method === 'POST') {
        const b = await readJson(req); const code = clean(normDigits(b.code), 10);
        if (!/^\d{4}$/.test(code) || !clean(b.name, 80) || !['asset', 'liability', 'equity', 'revenue', 'expense'].includes(b.type)) return send(res, 400, { error: 'كود (4 أرقام) واسم ونوع صحيح مطلوبين' });
        if (acc(code)) return send(res, 409, { error: 'الكود موجود' });
        const a = { id: 'acc-' + code, code, name: clean(b.name, 80), type: b.type, normalSide: ['asset', 'expense'].includes(b.type) ? 'debit' : 'credit', balance: 0 };
        data.accounts.push(a); save(); return send(res, 201, { account: a });
      }
      if (p === '/api/books/journal' && method === 'GET') {
        const [from, to] = range(url); const q = (url.searchParams.get('q') || '').toLowerCase(); const lim = Math.min(500, Math.max(1, n(url.searchParams.get('limit'), 100)));
        const rows = data.journalEntries.filter((j) => inRange(j.date, from, to) && (!q || (j.memo || '').toLowerCase().includes(q) || String(j.no) === q)).slice().sort((a, b) => b.no - a.no).slice(0, lim).map((j) => ({ ...j, lines: j.lines.map((l) => ({ ...l, accountName: acc(l.accountCode)?.name || l.accountCode })) }));
        return send(res, 200, { entries: rows });
      }
      if (p === '/api/books/journal' && method === 'POST') {
        const b = await readJson(req);
        const mlines = (b.lines || []).map((l) => ({ accountCode: String(l.accountCode), debit: normDigits(l.debit), credit: normDigits(l.credit) }));
        if (mlines.some((l) => [CODES.AR, CODES.AP].includes(l.accountCode))) return send(res, 400, { error: 'حسابا العملاء والموردين بيتحركوا من شاشات العملاء والموردين فقط (عشان كشوف الحساب تفضل مظبوطة)' });
        const j = post({ type: 'manual', memo: clean(b.memo, 200) || 'قيد يومية', by, at: b.date ? new Date(b.date).toISOString() : undefined, lines: mlines });
        if (!j) return send(res, 400, { error: 'القيد لازم يكون فيه سطرين على الأقل' });
        recordAudit(data, { action: 'journal.manual', entity: 'journal', entityId: j.id, actor: by, after: { no: j.no, total: j.totalDebit } }); save(); return send(res, 201, { entry: j });
      }
      if ((m = p.match(/^\/api\/books\/ledger\/(\d{4})$/)) && method === 'GET') { const [from, to] = range(url); return send(res, 200, generalLedger(m[1], from, to)); }
      if (p === '/api/books/trial-balance' && method === 'GET') return send(res, 200, trialBalance(range(url)[1]));
      if (p === '/api/books/income' && method === 'GET') { const [from, to] = range(url); return send(res, 200, incomeStatement(from, to)); }
      if (p === '/api/books/balance-sheet' && method === 'GET') return send(res, 200, balanceSheet(range(url)[1]));
      if (p === '/api/books/vat' && method === 'GET') { const [from, to] = range(url); return send(res, 200, vatReport(from, to)); }
      if (p === '/api/books/cashbook' && method === 'GET') { const [from, to] = range(url); return send(res, 200, cashbook(from, to)); }
      if (p === '/api/books/aging' && method === 'GET') return send(res, 200, aging(url.searchParams.get('type') === 'supplier' ? 'supplier' : 'customer'));
      if (p === '/api/books/expenses' && method === 'GET') { const [from, to] = range(url); return send(res, 200, { expenses: data.expenses.filter((e) => inRange(e.at, from, to)).slice(0, 500), categories: data.accounts.filter((a) => a.type === 'expense' && a.code !== CODES.COGS && a.code !== CODES.SHRINK).map((a) => ({ code: a.code, name: a.name })) }); }
      if (p === '/api/books/expenses' && method === 'POST') { const ex = addExpense(await readJson(req), by); save(); return send(res, 201, { expense: ex }); }
      if ((m = p.match(/^\/api\/books\/expenses\/([\w-]+)\/void$/)) && method === 'POST') { const ex = voidExpense(m[1], by); save(); return send(res, 200, { expense: ex }); }
      if (p === '/api/books/equity' && method === 'POST') { const j = equity(await readJson(req), by); save(); return send(res, 201, { entry: j }); }

      if (p === '/api/books/purchases' && method === 'GET') {
        const st = url.searchParams.get('status') || ''; const sup = url.searchParams.get('supplierId') || '';
        return send(res, 200, { purchases: data.purchaseBills.filter((b) => (!st || b.status === st) && (!sup || b.supplierId === sup)).slice().reverse().slice(0, 300).map(({ _paidInput, ...x }) => x) });
      }
      if ((m = p.match(/^\/api\/books\/purchases\/([\w-]+)$/)) && method === 'GET') { const b = data.purchaseBills.find((x) => x.id === m[1]); return b ? send(res, 200, { purchase: b }) : send(res, 404, { error: 'غير موجود' }); }
      if (p === '/api/books/purchases' && method === 'POST') {
        const b = await readJson(req);
        const bill = newBill(b, by, b.status === 'ordered' ? 'ordered' : 'received');
        data.purchaseBills.push(bill);
        if (bill.status !== 'ordered') { try { receiveBill(bill, by); } catch (e) { data.purchaseBills.pop(); throw e; } }
        save(); return send(res, 201, { purchase: bill });
      }
      if ((m = p.match(/^\/api\/books\/purchases\/([\w-]+)\/receive$/)) && method === 'POST') {
        const bill = data.purchaseBills.find((x) => x.id === m[1]); if (!bill) return send(res, 404, { error: 'غير موجود' });
        const b = await readJson(req); bill._paidInput = b.paid ?? 0; if (b.method) bill.method = b.method === 'bank' ? 'bank' : 'cash'; if (b.ref) bill.ref = clean(b.ref, 40);
        receiveBill(bill, by); save(); return send(res, 200, { purchase: bill });
      }
      if ((m = p.match(/^\/api\/books\/purchases\/([\w-]+)\/cancel$/)) && method === 'POST') { const bill = data.purchaseBills.find((x) => x.id === m[1]); if (!bill || bill.status !== 'ordered') return send(res, 400, { error: 'يمكن إلغاء أوامر الشراء غير المستلمة فقط' }); bill.status = 'cancelled'; save(); return send(res, 200, { purchase: bill }); }
      if ((m = p.match(/^\/api\/books\/purchases\/([\w-]+)\/return$/)) && method === 'POST') { const bill = purchaseReturn(m[1], await readJson(req), by); save(); return send(res, 200, { purchase: bill }); }
    } catch (e) {
      if (e && e.status) return send(res, e.status, { error: e.message, code: e.code, partyId: e.partyId });
      throw e;
    }
    return send(res, 404, { error: 'Not found' });
  }

  return { ensure, post, rebuildBalances, prepareSale, postSale, postRefund, newBill, receiveBill, createParty, partyPayment, partyAdjust, postStockCount, postOpeningStock, addExpense, trialBalance, incomeStatement, balanceSheet, health, reconcile, aging, dashboard, listParties, handle, cashbookNet: (fromIso, toIso) => cashNet(fromIso, toIso) };

  function cashNet(fromIso, toIso) {
    const a = Date.parse(fromIso) || 0, b = Date.parse(toIso) || Date.now();
    let net = 0;
    for (const j of data.journalEntries) { const t = Date.parse(j.date); if (t < a || t > b) continue; for (const l of j.lines) if (l.accountCode === CODES.CASH) net += n(l.debit) - n(l.credit); }
    return r2(net);
  }
}
