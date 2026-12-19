import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dir, owner, calls = [], failNext = false;
const fakeFetch = async (url, opts) => {
  calls.push({ url: String(url), opts });
  if (failNext) return { ok: false, status: 400, json: async () => ({ error: { message: 'boom' } }) };
  if (String(url).includes('anthropic')) return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'إجابة ذكية' }] }) };
  return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
};
before(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-ntf-')); app = createApp({ dataDir: dir, env: {}, fetchImpl: fakeFetch }); base = `http://127.0.0.1:${await app.start(0)}`; });
after(async () => { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
async function call(p, { method = 'GET', body, jar } = {}) {
  const res = await fetch(base + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
const jarOf = (r) => r.headers.get('set-cookie').split(';')[0];
const inbox = async () => (await call('/api/notify/inbox', { jar: owner })).body.inbox;

test('alerts: link mode keeps messages pending, API mode sends, failures are recorded', async () => {
  owner = jarOf(await call('/api/setup', { method: 'POST', body: { businessName: 'محل', password: 'owner-pass-1' } }));
  const pr = (await call('/api/products', { method: 'POST', jar: owner, body: { name: 'زيت', barcode: '1', price: 100, cost: 60, stock: 20, minStock: 5 } })).body.product;
  const big = { items: [{ productId: pr.id, qty: 2 }], discount: 80, method: 'cash' };
  await call('/api/sales', { method: 'POST', jar: owner, body: big });
  let box = await inbox();
  assert.equal(box.length, 1); assert.equal(box[0].kind, 'discount'); assert.equal(box[0].status, 'pending'); assert.equal(calls.length, 0, 'link mode never calls WhatsApp');
  // settings never leak the secrets back
  await call('/api/notify/settings', { method: 'PUT', jar: owner, body: { mode: 'api', ownerPhone: '+20 101 234 5678', token: 'SECRET-TOKEN', phoneId: '999' } });
  const s = (await call('/api/notify/settings', { jar: owner })).body.settings;
  assert.equal(s.apiReady, true); assert.equal(s.hasToken, true); assert.ok(!JSON.stringify(s).includes('SECRET-TOKEN'));
  await call('/api/sales', { method: 'POST', jar: owner, body: { items: [{ productId: pr.id, qty: 1 }], discount: 50, method: 'cash' } });
  const sent = calls.find((c) => c.url.includes('graph.facebook.com') && c.url.includes('/999/messages'));
  assert.ok(sent, 'sent through the Graph API'); assert.equal(sent.opts.headers.authorization, 'Bearer SECRET-TOKEN');
  const payload = JSON.parse(sent.opts.body); assert.equal(payload.to, '201012345678'); assert.ok(payload.text.body.includes('خصم كبير'));
  assert.equal((await inbox())[0].status, 'sent');
  failNext = true;
  const t = (await call('/api/notify/test', { method: 'POST', jar: owner, body: {} })).body.notification;
  failNext = false;
  assert.equal(t.status, 'failed'); assert.ok(t.error.includes('boom'));
  // a below-cost sale triggers its own alert, and refunds too
  const sale = (await call('/api/sales', { method: 'POST', jar: owner, body: { items: [{ productId: pr.id, qty: 1 }], discount: 45, method: 'cash' } })).body.sale;
  assert.ok((await inbox()).some((n) => n.kind === 'below-cost'));
  await call(`/api/sales/${sale.no}/refund`, { method: 'POST', jar: owner, body: {} });
  assert.ok((await inbox()).some((n) => n.kind === 'refund'));
  assert.equal((await call('/api/notify/inbox', { jar: 'x=1' })).status, 401);
});

test('scheduler: low stock once, weekly report once, monthly on the 1st', async () => {
  const pr = app.data.products[0];
  pr.stock = 3; pr.minStock = 5; app.data.notify.mode = 'link';
  const before = (await inbox()).length;
  const fri = Date.parse('2026-12-18T08:00:00Z'); // Friday 10:00 Cairo
  await app.notify.tick(fri);
  await app.notify.tick(fri + 60000);
  const box = (await inbox()).slice(0, (await inbox()).length - before);
  assert.equal(box.filter((n) => n.kind === 'stock').length, 1, 'low stock alert is not repeated');
  assert.equal(box.filter((n) => n.title === 'التقرير الأسبوعي').length, 1, 'weekly report is sent once');
  const rep = box.find((n) => n.kind === 'report').text;
  assert.ok(rep.includes('المبيعات') && rep.includes('ديون العملاء'));
  pr.stock = 50; await app.notify.tick(fri + 120000); pr.stock = 2; await app.notify.tick(fri + 180000);
  assert.equal((await inbox()).filter((n) => n.kind === 'stock').length, 2, 'alerts again after restock then shortage');
  await app.notify.tick(Date.parse('2027-01-01T08:00:00Z'));
  assert.ok((await inbox()).some((n) => n.title.startsWith('تقرير شهر 2026-12')));
});

test('insights and AI questions', async () => {
  const ins = (await call('/api/insights', { jar: owner })).body;
  assert.ok(Array.isArray(ins.forecast) && Array.isArray(ins.anomalies));
  const r = (await call('/api/ai/ask', { method: 'POST', jar: owner, body: { question: 'إيه الأصناف اللي هتخلص؟' } })).body;
  assert.equal(r.via, 'rules'); assert.ok(r.answer.length > 5);
  assert.equal((await call('/api/ai/ask', { method: 'POST', jar: owner, body: { question: 'ازاي الجو' } })).body.via, 'rules');
  await call('/api/notify/settings', { method: 'PUT', jar: owner, body: { claudeKey: 'sk-test-123' } });
  calls = [];
  const c = (await call('/api/ai/ask', { method: 'POST', jar: owner, body: { question: 'حلل لي المبيعات' } })).body;
  assert.equal(c.via, 'claude'); assert.equal(c.answer, 'إجابة ذكية');
  const a = calls.find((x) => x.url.includes('anthropic.com'));
  assert.equal(a.opts.headers['x-api-key'], 'sk-test-123'); assert.equal(JSON.parse(a.opts.body).model, 'claude-sonnet-5-5');
  failNext = true;
  const f = (await call('/api/ai/ask', { method: 'POST', jar: owner, body: { question: 'الديون' } })).body;
  failNext = false;
  assert.equal(f.via, 'rules'); assert.ok(f.note);
  // staff cannot reach any of it
  await call('/api/users', { method: 'POST', jar: owner, body: { name: 'منى', role: 'manager', pin: '7777' } });
  const m = jarOf(await call('/api/login', { method: 'POST', body: { password: '7777' } }));
  for (const p of ['/api/notify/settings', '/api/insights', '/api/notify/inbox']) assert.equal((await call(p, { jar: m })).status, 403, p);
});

test('automatic alerts reach owner and manager from the scheduler alone', async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-auto-'));
  const sent = [];
  const fetchImpl = async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'm' + sent.length }] }) }; };
  const a2 = createApp({ dataDir: dir2, setupToken: 't', env: {}, fetchImpl });
  try {
    const n = a2.notify, now = Date.parse('2026-12-17T08:00:00Z');
    n.updateSettings({ mode: 'api', ownerPhone: '01011112222', managerPhone: '01033334444', phoneId: '1', token: 'tok' });
    assert.ok(n.apiReady());
    a2.data.products.push({ id: 'p1', name: 'شاي', price: 20, cost: 10, stock: 1, minStock: 5, active: true, createdAt: new Date(now).toISOString() });
    a2.data.orders = [{ id: 'o1', no: 9, status: 'new', customerName: 'منى', createdAt: new Date(now - 20 * 60000).toISOString(), items: [] }];
    await n.tick(now);
    const texts = sent.filter((x) => x.to === '201033334444').map((x) => x.text.body);
    assert.ok(texts.some((t) => t.includes('شاي')), 'low stock reached the manager');
    assert.ok(texts.some((t) => t.includes('#9')), 'stale order reached the manager');
    assert.deepEqual([...new Set(sent.map((x) => x.to))].sort(), ['201011112222', '201033334444']);
    const before = sent.length; await n.tick(now + 60000); assert.equal(sent.length, before, 'nothing repeats');
  } finally { await a2.stop(); fs.rmSync(dir2, { recursive: true, force: true }); }
});
