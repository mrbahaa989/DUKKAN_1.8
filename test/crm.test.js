import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dir, owner;
before(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-crm-')); app = createApp({ dataDir: dir, env: {} }); base = `http://127.0.0.1:${await app.start(0)}`; });
after(async () => { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
async function call(p, { method = 'GET', body, jar } = {}) {
  const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
const jarOf = (r) => r.headers.get('set-cookie').split(';')[0];

test('CRM: deals pipeline, quotes, reorder suggestions, search, permissions', async () => {
  owner = jarOf(await call('/api/setup', { method: 'POST', body: { businessName: 'محل', password: 'owner-pass-1' } }));
  const cust = (await call('/api/books/parties', { method: 'POST', jar: owner, body: { type: 'customer', name: 'أحمد علي', phone: '01012345678' } })).body.party;
  const sup = (await call('/api/books/parties', { method: 'POST', jar: owner, body: { type: 'supplier', name: 'مورد النيل' } })).body.party;
  const pr = (await call('/api/products', { method: 'POST', jar: owner, body: { name: 'أرز', barcode: '777', price: 40, cost: 30, stock: 2, minStock: 10 } })).body.product;
  // deal moves through stages and logs on the customer
  const d = (await call('/api/crm/deals', { method: 'POST', jar: owner, body: { title: 'توريد شهري لمطعم', partyId: cust.id, value: 5000 } })).body.deal;
  assert.equal(d.stage, 'new');
  assert.equal((await call(`/api/crm/deals/${d.id}`, { method: 'PUT', jar: owner, body: { stage: 'negotiation' } })).body.deal.stage, 'negotiation');
  assert.equal((await call(`/api/crm/deals/${d.id}`, { method: 'PUT', jar: owner, body: { stage: 'bogus' } })).status, 400);
  const list = (await call('/api/crm/deals', { jar: owner })).body;
  assert.equal(list.summary.open, 1); assert.equal(list.summary.openValue, 5000);
  const detail = (await call(`/api/books/parties/${cust.id}`, { jar: owner })).body;
  assert.ok(detail.interactions.some((i) => i.text.includes('تفاوض')), 'stage change is logged on the customer');
  // quote, then converted → deal is won
  const q = (await call('/api/crm/quotes', { method: 'POST', jar: owner, body: { partyId: cust.id, dealId: d.id, items: [{ productId: pr.id, qty: 5 }], discount: 20 } })).body.quote;
  assert.equal(q.total, 180); assert.equal(q.partyName, 'أحمد علي');
  assert.equal((await call('/api/crm/quotes', { method: 'POST', jar: owner, body: { items: [] } })).status, 400);
  await call(`/api/crm/quotes/${q.id}/status`, { method: 'POST', jar: owner, body: { status: 'converted', saleNo: 1 } });
  assert.equal((await call('/api/crm/deals', { jar: owner })).body.deals[0].stage, 'won');
  // reorder: low stock grouped by the supplier we last bought from
  const bill = (await call('/api/books/purchases', { method: 'POST', jar: owner, body: { supplierId: sup.id, items: [{ productId: pr.id, qty: 1, cost: 28 }] } })).body;
  assert.ok(bill.bill || bill.purchase || bill);
  const g = (await call('/api/crm/reorder', { jar: owner })).body.groups;
  assert.equal(g.length, 1); assert.equal(g[0].supplierName, 'مورد النيل'); assert.equal(g[0].items[0].qty, 17); // target 20 - stock 3
  // search
  const s = (await call('/api/crm/search?q=أحمد', { jar: owner })).body.results;
  assert.ok(s.some((x) => x.kind === 'عميل'));
  assert.ok((await call('/api/crm/search?q=777', { jar: owner })).body.results.some((x) => x.kind === 'منتج'));
  // permissions: plain cashier has no CRM or reorder access
  await call('/api/users', { method: 'POST', jar: owner, body: { name: 'كاشير', role: 'cashier', pin: '5555' } });
  const c = jarOf(await call('/api/login', { method: 'POST', body: { password: '5555' } }));
  assert.equal((await call('/api/crm/deals', { jar: c })).status, 403);
  assert.equal((await call('/api/crm/reorder', { jar: c })).status, 403);
  assert.equal((await call('/api/crm/search?q=777', { jar: c })).status, 200);
});
