import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, owner, staff, dir, milk, tea, cust, sup;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-books-'));
  app = createApp({ dataDir: dir, env: {} });
  base = `http://127.0.0.1:${await app.start(0)}`;
});
after(async () => { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
async function call(p, { method = 'GET', body, jar } = {}) {
  const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
const jarOf = (r) => r.headers.get('set-cookie').split(';')[0];
const health = async () => (await call('/api/books/health', { jar: owner })).body;
const acct = (code) => app.data.accounts.find((a) => a.code === code).balance;
const assertHealthy = async (label) => { const h = await health(); assert.ok(h.ok, label + ' ' + JSON.stringify(h.checks.filter((c) => !c.ok))); };

test('books: setup, products, parties — opening balances balance the books', async () => {
  owner = jarOf(await call('/api/setup', { method: 'POST', body: { businessName: 'اختبار', password: 'owner-pass-1' } }));
  await call('/api/settings', { method: 'PUT', jar: owner, body: { settings: { staffPin: '2468', taxRate: 14, taxIncluded: true } } });
  staff = jarOf(await call('/api/login', { method: 'POST', body: { password: '2468' } }));
  milk = (await call('/api/products', { method: 'POST', jar: owner, body: { name: 'لبن', barcode: '1', price: 114, cost: 60, stock: 10, minStock: 2 } })).body.product;
  tea = (await call('/api/products', { method: 'POST', jar: owner, body: { name: 'شاي', barcode: '2', price: 57, cost: 30, stock: 20 } })).body.product;
  cust = (await call('/api/books/parties', { method: 'POST', jar: owner, body: { type: 'customer', name: 'أحمد', phone: '٠١٠٠٠٠٠٠٠٠١', creditLimit: 1000, openingBalance: 100 } })).body.party;
  sup = (await call('/api/books/parties', { method: 'POST', jar: owner, body: { type: 'supplier', name: 'مورد الألبان', phone: '01200000001', openingBalance: 500 } })).body.party;
  assert.equal(cust.phone, '01000000001');
  assert.equal(cust.balance, 100); assert.equal(sup.balance, 500);
  assert.equal(acct('1140'), 10 * 60 + 20 * 30);
  const dup = await call('/api/books/parties', { method: 'POST', jar: owner, body: { type: 'customer', name: 'تاني', phone: '01000000001' } });
  assert.equal(dup.status, 409);
  await assertHealthy('after setup');
});

test('books: cash sale splits VAT and COGS; refund reverses it', async () => {
  const r = await call('/api/sales', { method: 'POST', jar: staff, body: { items: [{ productId: milk.id, qty: 2 }], method: 'cash' } });
  const sale = r.body.sale;
  assert.equal(sale.total, 228); assert.equal(sale.tax, 28);
  assert.equal(acct('1010'), 228); assert.equal(acct('4010'), 200); assert.equal(acct('2150'), 28);
  assert.equal(acct('5010'), 120);
  await assertHealthy('after cash sale');
  const card = (await call('/api/sales', { method: 'POST', jar: staff, body: { items: [{ productId: tea.id, qty: 1 }], method: 'card' } })).body.sale;
  assert.equal(acct('1020'), 57);
  const ref = await call(`/api/sales/${card.no}/refund`, { method: 'POST', jar: owner, body: {} });
  assert.equal(ref.status, 200);
  assert.equal(acct('1020'), 0); assert.equal(acct('2150'), 28); assert.equal(acct('4020'), 50);
  assert.equal(app.data.products.find((p) => p.id === tea.id).stock, 20);
  await assertHealthy('after refund');
});

test('books: credit sale needs a customer, honours the limit, posts to the customer ledger', async () => {
  assert.equal((await call('/api/sales', { method: 'POST', jar: staff, body: { items: [{ productId: tea.id, qty: 1 }], method: 'credit' } })).status, 400);
  const big = await call('/api/sales', { method: 'POST', jar: staff, body: { items: [{ productId: milk.id, qty: 8 }], method: 'credit', partyId: cust.id } });
  assert.equal(big.status, 400); assert.equal(big.body.code, 'credit_limit');
  const ok = await call('/api/sales', { method: 'POST', jar: staff, body: { items: [{ productId: milk.id, qty: 5 }], method: 'credit', partyId: cust.id, paid: 100 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.sale.creditAmount, 470); // 570 total, 100 down
  const party = app.data.parties.find((p) => p.id === cust.id);
  assert.equal(party.balance, 570); // 100 opening + 470
  await assertHealthy('after credit sale');
  const pay = await call(`/api/books/parties/${cust.id}/payment`, { method: 'POST', jar: owner, body: { amount: 300, method: 'cash' } });
  assert.equal(pay.status, 201); assert.equal(party.balance, 270);
  assert.equal((await call(`/api/books/parties/${cust.id}/payment`, { method: 'POST', jar: owner, body: { amount: 0 } })).status, 400);
  await assertHealthy('after receipt');
});

test('books: supplier purchase on account, payment, partial return', async () => {
  const b = await call('/api/books/purchases', { method: 'POST', jar: owner, body: { supplierId: sup.id, items: [{ productId: milk.id, qty: 10, cost: 70 }], paid: 200, method: 'cash', ref: 'INV-9' } });
  assert.equal(b.status, 201); assert.equal(b.body.purchase.total, 700);
  const supplier = app.data.parties.find((p) => p.id === sup.id);
  assert.equal(supplier.balance, 1000); // 500 opening + 700 - 200
  assert.equal(app.data.products.find((p) => p.id === milk.id).cost, 67.69); // (3×60 + 10×70) / 13
  await assertHealthy('after purchase');
  await call(`/api/books/parties/${sup.id}/payment`, { method: 'POST', jar: owner, body: { amount: 400, method: 'bank' } });
  assert.equal(supplier.balance, 600);
  const ret = await call(`/api/books/purchases/${b.body.purchase.id}/return`, { method: 'POST', jar: owner, body: { items: [{ productId: milk.id, qty: 2 }], mode: 'credit' } });
  assert.equal(ret.status, 200); assert.equal(supplier.balance, 460);
  assert.equal((await call(`/api/books/purchases/${b.body.purchase.id}/return`, { method: 'POST', jar: owner, body: { items: [{ productId: milk.id, qty: 9 }] } })).status, 400);
  await assertHealthy('after return');
  const po = await call('/api/books/purchases', { method: 'POST', jar: owner, body: { status: 'ordered', supplierId: sup.id, items: [{ productId: tea.id, qty: 5, cost: 31 }] } });
  assert.equal(po.body.purchase.status, 'ordered'); assert.equal(supplier.balance, 460, 'an order alone moves nothing');
  await call(`/api/books/purchases/${po.body.purchase.id}/receive`, { method: 'POST', jar: owner, body: { paid: 0 } });
  assert.equal(supplier.balance, 615);
  await assertHealthy('after PO receive');
});

test('books: expenses, equity, stock count, reports and reconcile', async () => {
  const ex = await call('/api/books/expenses', { method: 'POST', jar: owner, body: { category: '5120', amount: 150, method: 'cash', note: 'إيجار' } });
  assert.equal(ex.status, 201);
  assert.equal((await call('/api/books/expenses', { method: 'POST', jar: owner, body: { category: '1010', amount: 5 } })).status, 400);
  const ex2 = await call('/api/books/expenses', { method: 'POST', jar: owner, body: { category: '5140', amount: 40, method: 'bank' } });
  await call(`/api/books/expenses/${ex2.body.expense.id}/void`, { method: 'POST', jar: owner, body: {} });
  await call('/api/books/equity', { method: 'POST', jar: owner, body: { kind: 'capital', amount: 1000, method: 'cash' } });
  await call('/api/books/equity', { method: 'POST', jar: owner, body: { kind: 'draw', amount: 100, method: 'cash' } });
  await call('/api/stock/count', { method: 'POST', jar: owner, body: { items: [{ productId: tea.id, qty: 20 }] } });
  await assertHealthy('after expenses/equity/count');
  const tb = (await call('/api/books/trial-balance', { jar: owner })).body;
  assert.ok(tb.balanced); assert.equal(tb.totalDebit, tb.totalCredit);
  const bs = (await call('/api/books/balance-sheet', { jar: owner })).body;
  assert.ok(bs.balanced, 'assets = liabilities + equity');
  const is = (await call('/api/books/income', { jar: owner })).body;
  assert.equal(is.totalRevenue, r2(is.revenues.reduce((s, x) => s + x.amount, 0)));
  assert.equal(is.netIncome, r2(is.grossProfit - is.totalExpenses));
  assert.ok(is.netIncome < is.grossProfit);
  const vat = (await call('/api/books/vat', { jar: owner })).body;
  assert.equal(vat.netTaxDue, r2(vat.taxCollected - vat.taxReturned));
  const dash = (await call('/api/books/dashboard', { jar: owner })).body;
  assert.ok(dash.booksOk); assert.equal(dash.receivables, app.data.parties.filter((p) => p.type === 'customer').reduce((s, p) => s + p.balance, 0));
  // break the books on purpose, then reconcile
  app.data.parties.find((p) => p.id === cust.id).balance += 25;
  assert.equal((await health()).ok, false);
  const rec = await call('/api/books/reconcile', { method: 'POST', jar: owner, body: {} });
  assert.equal(rec.status, 200); assert.ok(rec.body.health.ok);
  // staff cannot see accounting
  assert.equal((await call('/api/books/trial-balance', { jar: staff })).status, 403);
  assert.equal((await call('/api/books/parties', { jar: staff })).status, 200);
});

test('books: CRM interactions, follow-up tasks and segments', async () => {
  const i = await call(`/api/books/parties/${cust.id}/interactions`, { method: 'POST', jar: staff, body: { kind: 'call', text: 'اتصلت لتذكيره بالسداد', followUpAt: '2020-01-01' } });
  assert.equal(i.status, 201);
  const t = (await call('/api/books/tasks', { jar: staff })).body.tasks;
  assert.equal(t.length, 1); assert.ok(t[0].overdue);
  await call(`/api/books/interactions/${i.body.interaction.id}/done`, { method: 'POST', jar: staff, body: {} });
  assert.equal((await call('/api/books/tasks', { jar: staff })).body.tasks.length, 0);
  const d = (await call(`/api/books/parties/${cust.id}`, { jar: owner })).body;
  assert.ok(d.party.segments.includes('مديون')); assert.equal(d.party.stats.count, 1); assert.equal(d.interactions.length, 1);
  assert.equal((await call(`/api/books/parties/${cust.id}/interactions`, { method: 'POST', jar: staff, body: { text: '' } })).status, 400);
});

test('books: shift expected cash follows the cash account', async () => {
  const o = await call('/api/shifts/open', { method: 'POST', jar: owner, body: { openingCash: 500 } });
  assert.equal(o.status, 201);
  await call('/api/sales', { method: 'POST', jar: owner, body: { items: [{ productId: tea.id, qty: 1 }], method: 'cash' } });
  await call('/api/books/expenses', { method: 'POST', jar: owner, body: { category: '5110', amount: 20, method: 'cash' } });
  const cur = (await call('/api/shifts/current', { jar: owner })).body.shift;
  assert.equal(cur.expectedCash, 500 + 57 - 20);
});
const r2 = (v) => Math.round(v * 100) / 100;
