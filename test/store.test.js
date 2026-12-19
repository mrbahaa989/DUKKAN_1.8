import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore, sqliteAvailable } from '../src/store.js';
import { createApp } from '../src/app.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-store-'));
const sample = () => ({
  version: 1,
  meta: { secret: 'abc', createdAt: '2026-01-01' },
  settings: { businessName: 'محل', categories: ['عام', 'مشروبات'] },
  products: [{ id: 'p1', name: 'شاي', stock: 5 }, { id: 'p2', name: 'سكر', stock: 9 }],
  moves: [{ id: 'm2', qty: 1 }, { id: 'm1', qty: 2 }],
  processedOrders: ['a', 'b'],
  empty: [],
  seq: { a: 1 },
});

test('sqlite store round-trips data and preserves array order, including prepends', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  let store = createStore(dir, { backend: 'sqlite' });
  assert.equal(store.load(), null);
  const data = sample();
  store.save(data);
  data.moves.unshift({ id: 'm3', qty: 7 });              // newest first, like the real app
  data.moves.push({ id: 'm0', qty: 1 });
  data.products.splice(1, 0, { id: 'p15', name: 'وسط', stock: 1 }); // insert in the middle
  data.products[0].stock = 4;                             // in-place edit
  data.processedOrders.push('c');
  store.save(data);
  store.close();

  store = createStore(dir, { backend: 'sqlite' });
  const back = store.load();
  assert.deepEqual(back, data);
  assert.deepEqual(back.moves.map((m) => m.id), ['m3', 'm2', 'm1', 'm0']);
  assert.deepEqual(back.products.map((p) => p.id), ['p1', 'p15', 'p2']);
  assert.deepEqual(back.empty, []);
  store.close();
});

test('sqlite store persists deletions, trimming, reordering and key removal', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  const store = createStore(dir, { backend: 'sqlite' });
  store.load();
  const data = sample();
  data.moves = Array.from({ length: 50 }, (_, i) => ({ id: `m${i}`, qty: i }));
  store.save(data);
  data.moves.splice(0, 10);                               // trim like the real app does
  data.products.reverse();                                // in-place reorder
  data.products.pop();                                    // delete a row
  delete data.seq;                                        // remove a top-level key
  data.empty.push({ id: 'e1' });                          // empty list becomes a record list
  store.save(data);
  store.close();

  const again = createStore(dir, { backend: 'sqlite' });
  const back = again.load();
  assert.deepEqual(back, data);
  assert.equal(back.moves.length, 40);
  assert.equal('seq' in back, false);
  assert.deepEqual(back.products.map((p) => p.id), ['p2']);
  again.close();
});

test('arrays without unique ids fall back to a single stored value', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  const store = createStore(dir, { backend: 'sqlite' });
  store.load();
  const data = { list: [{ id: 'x', v: 1 }, { id: 'x', v: 2 }], noids: [{ a: 1 }, { a: 2 }] };
  store.save(data);
  store.close();
  const back = createStore(dir, { backend: 'sqlite' }).load();
  assert.deepEqual(back, data);
});

test('a legacy dukkan.json is imported, verified and set aside, not deleted', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  const legacy = sample();
  fs.writeFileSync(path.join(dir, 'dukkan.json'), JSON.stringify(legacy));
  const store = createStore(dir, { backend: 'sqlite' });
  assert.deepEqual(store.load(), legacy);
  store.close();
  assert.equal(fs.existsSync(path.join(dir, 'dukkan.json')), false);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('dukkan.json.migrated-')));
  const reopened = createStore(dir, { backend: 'sqlite' });
  assert.deepEqual(reopened.load(), legacy);
  reopened.close();
});

test('a second process cannot open the same database while the server holds it', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  const first = createStore(dir, { backend: 'sqlite' });
  first.load();
  first.save(sample());
  assert.throws(() => createStore(dir, { backend: 'sqlite' }).load(), /مفتوحة من عملية أخرى|in use/i);
  first.close();
  assert.doesNotThrow(() => createStore(dir, { backend: 'sqlite' }).close());
});

test('snapshot is a consistent, openable copy and integrity check passes', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  const store = createStore(dir, { backend: 'sqlite' });
  store.load();
  const data = sample();
  store.save(data);
  const target = path.join(dir, 'snap.db');
  store.snapshotTo(target);
  assert.equal(store.integrity().ok, true);
  assert.ok(store.info().bytes > 0);
  store.close();
  const copy = tmp();
  fs.copyFileSync(target, path.join(copy, 'dukkan.db'));
  const restored = createStore(copy, { backend: 'sqlite' });
  assert.deepEqual(restored.load(), data);
  restored.close();
});

test('json backend keeps working for legacy deployments', () => {
  const dir = tmp();
  const store = createStore(dir, { backend: 'json' });
  assert.equal(store.load(), null);
  store.save(sample());
  assert.deepEqual(createStore(dir, { backend: 'json' }).load(), sample());
  assert.equal(store.kind, 'json');
});

test('a full app restart keeps sales, stock and the owner login', { skip: !sqliteAvailable }, async () => {
  const dir = tmp();
  const json = { 'content-type': 'application/json' };
  let pid;
  let app = createApp({ dataDir: dir, setupToken: '', env: { DUKKAN_STORAGE: 'sqlite' } });
  try {
    const base = `http://127.0.0.1:${await app.start(0)}`;
    const setup = await fetch(`${base}/api/setup`, { method: 'POST', headers: json, body: JSON.stringify({ password: 'password-123', businessName: 'محل الاختبار' }) });
    assert.equal(setup.status, 200);
    const h = { ...json, cookie: setup.headers.get('set-cookie').split(';')[0] };
    const created = await (await fetch(`${base}/api/products`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'شاي', price: 10, cost: 6, stock: 20 }) })).json();
    pid = created.product.id;
    const sold = await fetch(`${base}/api/sales`, { method: 'POST', headers: h, body: JSON.stringify({ items: [{ productId: pid, qty: 3 }], method: 'cash', paid: 30 }) });
    assert.ok(sold.status === 200 || sold.status === 201, `sale status ${sold.status}`);
  } finally {
    await app.stop();
  }

  app = createApp({ dataDir: dir, setupToken: '', env: { DUKKAN_STORAGE: 'sqlite' } });
  try {
    assert.equal(app.data.sales.length, 1);
    assert.equal(app.data.products.find((p) => p.id === pid).stock, 17);
    const base = `http://127.0.0.1:${await app.start(0)}`;
    const login = await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: JSON.stringify({ password: 'password-123' }) });
    assert.equal(login.status, 200);
  } finally {
    await app.stop();
  }
});

test('editing an old row in a very large list is still persisted (exact pass on close)', { skip: !sqliteAvailable }, () => {
  const dir = tmp();
  let store = createStore(dir, { backend: 'sqlite' });
  store.load();
  const data = { sales: Array.from({ length: 21000 }, (_, i) => ({ id: `s${i}`, no: i, refunded: false })) };
  store.save(data);
  data.sales[10000].refunded = true;      // far from both ends: skipped by the quick pass
  data.sales.push({ id: 's-new', no: 21000, refunded: false });
  store.save(data);                       // quick pass: new row written, old edit deferred
  store.close();                          // close runs the exact pass
  store = createStore(dir, { backend: 'sqlite' });
  const back = store.load();
  assert.equal(back.sales[10000].refunded, true);
  assert.equal(back.sales.at(-1).id, 's-new');
  store.close();
});

import { execFileSync } from 'node:child_process';

test('backup-tool: backup, damage, restore, check', { skip: !sqliteAvailable }, () => {
  const dataDir = tmp();
  const backups = tmp();
  const env = { ...process.env, DATA_DIR: dataDir, BACKUP_DIR: backups };
  const run = (...args) => execFileSync(process.execPath, [new URL('../scripts/backup-tool.js', import.meta.url).pathname, ...args], { env, encoding: 'utf8' });
  const store = createStore(dataDir, { backend: 'sqlite' });
  store.load();
  const data = { ...sample(), admin: { salt: 's', hash: 'h' }, sales: [{ id: 's1', no: 1, total: 10 }], products: [{ id: 'p1', name: 'شاي', stock: 5 }] };
  store.save(data);
  store.close();

  assert.match(run('backup'), /تم حفظ نسخة احتياطية/);
  assert.match(run('check'), /سليمة/);
  const files = fs.readdirSync(backups);
  assert.ok(files.some((f) => f.endsWith('.json')) && files.some((f) => f.endsWith('.db')));

  const damaged = createStore(dataDir, { backend: 'sqlite' });
  damaged.load();
  damaged.save({ ...data, sales: [], products: [] });
  damaged.close();

  assert.match(run('restore'), /تمت الاستعادة بنجاح/);
  const restored = createStore(dataDir, { backend: 'sqlite' });
  const back = restored.load();
  restored.close();
  assert.equal(back.sales.length, 1);
  assert.equal(back.products[0].name, 'شاي');
  assert.ok(fs.readdirSync(backups).some((f) => f.includes('pre-restore')), 'a safety copy of the replaced data is kept');
});

test('owner can download a consistent SQLite snapshot that opens as a Dukkan database', { skip: !sqliteAvailable }, async () => {
  const dir = tmp();
  const app = createApp({ dataDir: dir, env: {} });
  try {
    const base = `http://127.0.0.1:${await app.start(0)}`;
    const setup = await fetch(`${base}/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'password-123', businessName: 'محل' }) });
    const cookie = setup.headers.get('set-cookie').split(';')[0];
    const res = await fetch(`${base}/api/backup.db`, { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /dukkan-backup-.*\.db/);
    const copyDir = tmp();
    fs.writeFileSync(path.join(copyDir, 'dukkan.db'), Buffer.from(await res.arrayBuffer()));
    const copy = createStore(copyDir, { backend: 'sqlite' });
    const data = copy.load();
    copy.close();
    assert.equal(data.settings.businessName, 'محل');
    assert.ok(data.admin?.hash);
    assert.equal((await fetch(`${base}/api/backup.db`)).status, 401);
    assert.equal((await (await fetch(`${base}/health`)).json()).storage, 'sqlite');
  } finally { await app.stop(); }
});
