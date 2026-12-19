import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';

let app, base, dir, owner, prod;
before(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-team-')); app = createApp({ dataDir: dir, env: {} }); base = `http://127.0.0.1:${await app.start(0)}`; });
after(async () => { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
async function call(p, { method = 'GET', body, jar } = {}) {
  const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
const jarOf = (r) => r.headers.get('set-cookie').split(';')[0];
const login = async (pw) => jarOf(await call('/api/login', { method: 'POST', body: { password: pw } }));

test('team: employees get only the permissions of their role', async () => {
  owner = jarOf(await call('/api/setup', { method: 'POST', body: { businessName: 'اختبار', password: 'owner-pass-1' } }));
  prod = (await call('/api/products', { method: 'POST', jar: owner, body: { name: 'لبن', barcode: '1', price: 100, cost: 60, stock: 10 } })).body.product;
  const mk = async (name, role, pin) => (await call('/api/users', { method: 'POST', jar: owner, body: { name, role, pin } }));
  assert.equal((await mk('منى', 'cashier', '1111')).status, 201);
  assert.equal((await mk('سمير', 'accountant', '2222')).status, 201);
  assert.equal((await mk('تاني', 'cashier', '1111')).status, 400, 'PIN must be unique');
  assert.equal((await mk('owner', 'cashier', '3333')).status, 400);
  const mona = await login('1111'); const samir = await login('2222');
  assert.equal((await call('/api/session', { jar: mona })).body.role, 'staff');
  // cashier: sells, but no discount, no cost, no expenses, no users, no backup, no refund
  const prods = (await call('/api/products', { jar: mona })).body.products;
  assert.equal(prods[0].cost, undefined, 'cashier must not see cost');
  assert.equal((await call('/api/sales', { method: 'POST', jar: mona, body: { items: [{ productId: prod.id, qty: 1 }], discount: 10, method: 'cash' } })).status, 403);
  const sale = await call('/api/sales', { method: 'POST', jar: mona, body: { items: [{ productId: prod.id, qty: 1 }], method: 'cash' } });
  assert.equal(sale.status, 200); assert.equal(sale.body.sale.by, 'منى');
  assert.equal((await call(`/api/sales/${sale.body.sale.no}/refund`, { method: 'POST', jar: mona, body: {} })).status, 403);
  assert.equal((await call('/api/books/expenses', { method: 'POST', jar: mona, body: { amount: 5, category: '5120' } })).status, 403);
  for (const p of ['/api/users', '/api/backup', '/api/books/trial-balance']) assert.equal((await call(p, { jar: mona })).status, 403, p);
  // accountant: accounting + expenses yes, selling no
  assert.equal((await call('/api/books/trial-balance', { jar: samir })).status, 200);
  assert.equal((await call('/api/books/expenses', { method: 'POST', jar: samir, body: { amount: 5, category: '5120', method: 'cash' } })).status, 201);
  assert.equal((await call('/api/sales', { method: 'POST', jar: samir, body: { items: [{ productId: prod.id, qty: 1 }], method: 'cash' } })).status, 403);
  assert.equal((await call('/api/users', { jar: samir })).status, 403);
  // expense is recorded under the employee's name
  const audit = (await call('/api/audit-logs', { jar: owner })).body;
  assert.ok(JSON.stringify(audit).includes('سمير') || app.data.journalEntries.some((j) => j.by === 'سمير'));
  // disabling an employee kills the session at once
  const u = (await call('/api/users', { jar: owner })).body.users.find((x) => x.name === 'منى');
  await call(`/api/users/${u.id}`, { method: 'DELETE', jar: owner, body: {} });
  assert.equal((await call('/api/products', { jar: mona })).status, 401);
  assert.equal((await call('/api/login', { method: 'POST', body: { password: '1111' } })).status, 401);
});

test('backup and restore round-trip', async () => {
  const snap = JSON.parse((await call('/api/backup', { jar: owner }).then((r) => JSON.stringify(r.body))));
  assert.equal(snap.products.length, 1);
  await call('/api/products', { method: 'POST', jar: owner, body: { name: 'شاي', barcode: '2', price: 50, cost: 30, stock: 5 } });
  assert.equal(app.data.products.length, 2);
  assert.equal((await call('/api/restore', { method: 'POST', jar: owner, body: { data: { foo: 1 } } })).status, 400);
  const r = await call('/api/restore', { method: 'POST', jar: owner, body: { data: snap } });
  assert.equal(r.status, 200);
  assert.equal(app.data.products.length, 1);
  assert.ok((await call('/api/backups', { jar: owner })).body.backups.some((b) => b.file.startsWith('before-restore')));
  owner = await login('owner-pass-1');
  assert.ok((await call('/api/books/health', { jar: owner })).body.ok);
});

test('license: trial, expiry blocks writes, signed key unlocks', async () => {
  assert.equal((await call('/api/license', { jar: owner })).body.license.status, 'trial');
  app.data.meta.createdAt = new Date(Date.now() - 40 * 864e5).toISOString();
  assert.equal((await call('/api/license', { jar: owner })).body.license.status, 'expired');
  assert.equal((await call('/api/products', { method: 'POST', jar: owner, body: { name: 'x', barcode: '9', price: 1 } })).status, 402);
  assert.equal((await call('/api/products', { jar: owner })).status, 200, 'reading still works');
  assert.equal((await call('/api/backup', { jar: owner })).status, 200, 'backup still works');
  assert.equal((await call('/api/license/activate', { method: 'POST', jar: owner, body: { key: 'bogus.key' } })).status, 400);
  // a key signed with a different private key must be rejected
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const payload = Buffer.from(JSON.stringify({ id: 'x', customer: 'c', plan: 'lifetime', expires: null })).toString('base64url');
  const forged = `${payload}.${crypto.sign(null, Buffer.from(payload), privateKey).toString('base64url')}`;
  assert.equal((await call('/api/license/activate', { method: 'POST', jar: owner, body: { key: forged } })).status, 400);
  const real = fs.existsSync('../dukkan-license-tool/private.pem') ? (await import('node:child_process')).execFileSync('node', ['../dukkan-license-tool/make-license.mjs', 'عميل', 'yearly']).toString().trim() : null;
  if (real) {
    assert.equal((await call('/api/license/activate', { method: 'POST', jar: owner, body: { key: real } })).status, 200);
    assert.equal((await call('/api/license', { jar: owner })).body.license.status, 'active');
    assert.equal((await call('/api/products', { method: 'POST', jar: owner, body: { name: 'x', barcode: '9', price: 1 } })).status, 200);
  }
});
