// CRM pipeline (deals), quotations, reorder suggestions and global search.
import crypto from 'node:crypto';

export const STAGES = [
  ['new', 'جديدة'],
  ['contact', 'تم التواصل'],
  ['quote', 'عرض سعر'],
  ['negotiation', 'تفاوض'],
  ['won', 'تمت (كسبناها)'],
  ['lost', 'خسرناها'],
];
const STAGE_KEYS = STAGES.map((s) => s[0]);
const fail = (status, message) => Object.assign(new Error(message), { status });
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function createCrm(ctx) {
  const { data, clean, normDigits, recordAudit, save, send, readJson, product, today } = ctx;
  const ensure = () => { for (const k of ['deals', 'quotes']) if (!Array.isArray(data[k])) data[k] = []; if (!data.seq) data.seq = {}; };
  const nextNo = (k) => { data.seq[k] = (Number(data.seq[k]) || 0) + 1; return data.seq[k]; };
  const partyOf = (id) => (id ? data.parties.find((p) => p.id === id) : null);

  // ---- deals
  const dealOut = (d) => ({ ...d, partyName: partyOf(d.partyId)?.name || d.contactName || '—', phone: partyOf(d.partyId)?.phone || d.phone || '' });
  function saveDeal(b, by, existing) {
    ensure();
    const title = clean(b.title ?? existing?.title, 120);
    if (!title) throw fail(400, 'اكتب اسم الفرصة');
    if (b.partyId && !partyOf(b.partyId)) throw fail(400, 'العميل غير موجود');
    const stage = b.stage === undefined ? existing?.stage || 'new' : b.stage;
    if (!STAGE_KEYS.includes(stage)) throw fail(400, 'مرحلة غير صحيحة');
    const d = existing || { id: crypto.randomUUID(), no: nextNo('deal'), createdAt: new Date().toISOString(), by, stage: 'new' };
    const was = d.stage;
    Object.assign(d, {
      title,
      partyId: b.partyId !== undefined ? b.partyId || '' : d.partyId || '',
      contactName: b.contactName !== undefined ? clean(b.contactName, 80) : d.contactName || '',
      phone: b.phone !== undefined ? clean(b.phone, 30) : d.phone || '',
      value: b.value !== undefined ? Math.max(0, r2(normDigits(b.value))) : d.value || 0,
      expectedAt: b.expectedAt !== undefined ? clean(b.expectedAt, 10) : d.expectedAt || '',
      note: b.note !== undefined ? clean(b.note, 500) : d.note || '',
      lostReason: stage === 'lost' ? clean(b.lostReason ?? d.lostReason, 200) : '',
      stage, updatedAt: new Date().toISOString(),
    });
    if (!existing) data.deals.unshift(d);
    if (was !== stage) {
      d.stageAt = d.updatedAt;
      if (d.partyId) data.interactions.unshift({ id: crypto.randomUUID(), partyId: d.partyId, kind: 'note', text: `فرصة «${d.title}»: ${STAGES.find((s) => s[0] === stage)[1]}${d.lostReason ? ' (' + d.lostReason + ')' : ''}`, at: d.updatedAt, by, done: true });
    }
    recordAudit(data, { action: existing ? 'deal.update' : 'deal.create', entity: 'deal', entityId: d.id, actor: by, after: { title: d.title, stage: d.stage, value: d.value } });
    return d;
  }

  // ---- quotes
  function quoteTotals(q) { q.subtotal = r2(q.items.reduce((s, i) => s + i.qty * i.price, 0)); q.discount = Math.min(q.subtotal, Math.max(0, r2(q.discount))); q.total = r2(q.subtotal - q.discount); return q; }
  function saveQuote(b, by) {
    ensure();
    if (!Array.isArray(b.items) || !b.items.length) throw fail(400, 'ضيف صنف واحد على الأقل');
    const items = b.items.map((i) => {
      const pr = product(i.productId); if (!pr) throw fail(400, 'صنف غير موجود');
      const qty = Math.max(0, Number(normDigits(i.qty)) || 0); if (!qty) throw fail(400, 'الكمية لازم تكون أكبر من صفر');
      const price = i.price === undefined || i.price === '' ? pr.price : Math.max(0, r2(normDigits(i.price)));
      return { productId: pr.id, name: pr.name, qty, price };
    });
    if (b.partyId && !partyOf(b.partyId)) throw fail(400, 'العميل غير موجود');
    const q = quoteTotals({ id: crypto.randomUUID(), no: nextNo('quote'), partyId: b.partyId || '', customerName: clean(b.customerName, 80), items, discount: normDigits(b.discount || 0), validUntil: clean(b.validUntil, 10), note: clean(b.note, 500), status: 'open', dealId: b.dealId || '', createdAt: new Date().toISOString(), by });
    data.quotes.unshift(q);
    recordAudit(data, { action: 'quote.create', entity: 'quote', entityId: q.id, actor: by, after: { no: q.no, total: q.total } });
    return q;
  }
  const quoteOut = (q) => ({ ...q, partyName: partyOf(q.partyId)?.name || q.customerName || 'عميل', phone: partyOf(q.partyId)?.phone || '', expired: q.status === 'open' && q.validUntil && q.validUntil < today() });

  // ---- reorder suggestions grouped by the supplier we last bought each item from
  function reorder() {
    const lastSupplier = new Map(); const ordered = new Map();
    for (const b of data.purchaseBills.slice().sort((x, y) => (x.createdAt || '') < (y.createdAt || '') ? -1 : 1)) {
      if (b.status === 'cancelled') continue;
      for (const it of b.items || []) {
        if (b.status === 'ordered') ordered.set(it.productId, (ordered.get(it.productId) || 0) + it.qty);
        else if (b.supplierId) lastSupplier.set(it.productId, { supplierId: b.supplierId, cost: it.cost });
      }
    }
    const groups = new Map();
    for (const p of data.products) {
      if (p.active === false || !(p.minStock > 0)) continue;
      const incoming = ordered.get(p.id) || 0;
      if (p.stock + incoming > p.minStock) continue;
      const target = p.minStock * 2;
      const qty = Math.max(1, Math.ceil(target - p.stock - incoming));
      const ls = lastSupplier.get(p.id);
      const key = ls?.supplierId || '';
      const g = groups.get(key) || { supplierId: key, supplierName: partyOf(key)?.name || 'مورد غير محدد', items: [], total: 0 };
      const cost = ls?.cost || p.cost || 0;
      g.items.push({ productId: p.id, name: p.name, stock: p.stock, minStock: p.minStock, incoming, qty, cost });
      g.total = r2(g.total + qty * cost);
      groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
  }

  // ---- global search
  function search(q, full) {
    const s = String(q || '').trim().toLowerCase(); if (s.length < 2) return [];
    const has = (v) => String(v || '').toLowerCase().includes(s);
    const out = [];
    for (const p of data.products.filter((x) => x.active !== false && (has(x.name) || has(x.barcode) || has(x.sku))).slice(0, 6)) out.push({ kind: 'منتج', title: p.name, sub: `سعر ${p.price} · رصيد ${p.stock}`, href: '#products' });
    for (const p of data.parties.filter((x) => has(x.name) || has(x.phone)).slice(0, 6)) out.push({ kind: p.type === 'supplier' ? 'مورد' : 'عميل', title: p.name, sub: p.phone || '', href: p.type === 'supplier' ? '#suppliers' : '#customers', partyId: p.id });
    if (/^\d+$/.test(s)) for (const x of data.sales.filter((y) => String(y.no) === s).slice(0, 2)) out.push({ kind: 'فاتورة بيع', title: `#${x.no}`, sub: `${x.total} · ${x.customer || ''}`, href: '#sales' });
    if (full) {
      for (const d of data.deals.filter((x) => has(x.title)).slice(0, 4)) out.push({ kind: 'فرصة', title: d.title, sub: STAGES.find((x) => x[0] === d.stage)?.[1], href: '#deals' });
      if (/^\d+$/.test(s)) for (const b of data.purchaseBills.filter((y) => String(y.no) === s).slice(0, 2)) out.push({ kind: 'فاتورة شراء', title: `#${b.no}`, sub: `${b.total}`, href: '#purchases' });
    }
    return out;
  }

  async function handle(req, res, url, p, method, who) {
    ensure();
    const by = req.actor || who; let m;
    try {
      if (p === '/api/crm/search' && method === 'GET') return send(res, 200, { results: search(url.searchParams.get('q'), who === 'owner') });
      if (p === '/api/crm/reorder' && method === 'GET') { if (who !== 'owner') throw fail(403, 'للمالك أو المحاسب فقط'); return send(res, 200, { groups: reorder() }); }
      if (p === '/api/crm/stages' && method === 'GET') return send(res, 200, { stages: STAGES });
      if (p === '/api/crm/deals' && method === 'GET') { const deals = data.deals.map(dealOut); const open = deals.filter((d) => !['won', 'lost'].includes(d.stage)); return send(res, 200, { deals, stages: STAGES, summary: { open: open.length, openValue: r2(open.reduce((s, d) => s + d.value, 0)), won: r2(deals.filter((d) => d.stage === 'won').reduce((s, d) => s + d.value, 0)), lost: deals.filter((d) => d.stage === 'lost').length } }); }
      if (p === '/api/crm/deals' && method === 'POST') { const d = saveDeal(await readJson(req), by, null); save(); return send(res, 201, { deal: dealOut(d) }); }
      if ((m = p.match(/^\/api\/crm\/deals\/([\w-]+)$/))) {
        const d = data.deals.find((x) => x.id === m[1]); if (!d) throw fail(404, 'مش موجود');
        if (method === 'PUT') { saveDeal(await readJson(req), by, d); save(); return send(res, 200, { deal: dealOut(d) }); }
        if (method === 'DELETE') { if (who !== 'owner') throw fail(403, 'للمالك فقط'); data.deals = data.deals.filter((x) => x.id !== d.id); save(); return send(res, 200, { ok: true }); }
      }
      if (p === '/api/crm/quotes' && method === 'GET') return send(res, 200, { quotes: data.quotes.map(quoteOut) });
      if (p === '/api/crm/quotes' && method === 'POST') { const q = saveQuote(await readJson(req), by); if (q.dealId) { const d = data.deals.find((x) => x.id === q.dealId); if (d && d.stage === 'new') saveDeal({ stage: 'quote' }, by, d); } save(); return send(res, 201, { quote: quoteOut(q) }); }
      if ((m = p.match(/^\/api\/crm\/quotes\/([\w-]+)\/(status)$/)) && method === 'POST') {
        const q = data.quotes.find((x) => x.id === m[1]); if (!q) throw fail(404, 'مش موجود');
        const b = await readJson(req);
        if (!['accepted', 'rejected', 'converted', 'open'].includes(b.status)) throw fail(400, 'حالة غير صحيحة');
        q.status = b.status; if (b.saleNo) q.saleNo = b.saleNo;
        if (b.status === 'converted' && q.dealId) { const d = data.deals.find((x) => x.id === q.dealId); if (d) saveDeal({ stage: 'won' }, by, d); }
        save(); return send(res, 200, { quote: quoteOut(q) });
      }
    } catch (e) { if (e.status) return send(res, e.status, { error: e.message }); throw e; }
    return send(res, 404, { error: 'Not found' });
  }
  return { handle, ensure, reorder, search };
}
