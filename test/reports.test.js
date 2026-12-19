import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dir, owner, milk;
before(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-rep-')); app = createApp({ dataDir: dir, env: {} }); base = `http://127.0.0.1:${await app.start(0)}`; });
after(async () => { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
async function call(p, { method = 'GET', body, jar } = {}) {
  const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
const jarOf = (r) => r.headers.get('set-cookie').split(';')[0];

test('profit breakdown, CSV, ETA draft and offline de-duplication', async () => {
  owner = jarOf(await call('/api/setup', { method: 'POST', body: { businessName: 'محل', password: 'owner-pass-1' } }));
  await call('/api/settings', { method: 'PUT', jar: owner, body: { settings: { taxRate: 14, taxIncluded: true, taxId: '123456789' } } });
  milk = (await call('/api/products', { method: 'POST', jar: owner, body: { name: 'لبن', barcode: '1', price: 114, cost: 60, stock: 20, category: 'ألبان' } })).body.product;
  await call('/api/users', { method: 'POST', jar: owner, body: { name: 'منى', role: 'cashier', pin: '4444' } });
  const mona = jarOf(await call('/api/login', { method: 'POST', body: { password: '4444' } }));
  const sale = { items: [{ productId: milk.id, qty: 2 }], method: 'cash', clientId: 'abc-123' };
  const a = await call('/api/sales', { method: 'POST', jar: mona, body: sale });
  const b = await call('/api/sales', { method: 'POST', jar: mona, body: sale });
  assert.equal(a.status, 200); assert.equal(b.body.duplicate, true);
  assert.equal(b.body.sale.no, a.body.sale.no);
  assert.equal(app.data.sales.length, 1, 'a retried offline sale must not be booked twice');
  assert.equal(app.data.products[0].stock, 18);
  const r = (await call('/api/reports/breakdown?dim=employee', { jar: owner })).body;
  assert.equal(r.rows[0].label, 'منى');
  assert.equal(r.totals.revenue, 200); // 228 gross - 28 tax
  assert.equal(r.totals.cost, 120);
  assert.equal(r.totals.profit, 80);
  for (const dim of ['product', 'category', 'customer', 'method', 'day']) assert.equal((await call(`/api/reports/breakdown?dim=${dim}`, { jar: owner })).body.totals.profit, 80, dim);
  assert.equal((await call('/api/reports/breakdown?dim=product', { jar: mona })).status, 403, 'cashier cannot see profit');
  const csv = await call('/api/reports/breakdown?dim=product&format=csv', { jar: owner });
  assert.ok(csv.headers.get('content-type').includes('csv') && String(csv.body).includes('البند'));
  const eta = (await call('/api/eta/export', { jar: owner })).body;
  assert.equal(eta.count, 1);
  const doc = eta.documents[0];
  assert.equal(doc.issuer.id, '123456789'); assert.equal(doc.totalAmount, 228); assert.equal(doc.taxTotals[0].amount, 28); assert.equal(doc.netAmount, 200);
  assert.ok(eta.missingSettings.includes('etaActivityCode'));
  assert.equal((await call('/api/eta/export', { jar: mona })).status, 403);
});
