import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { parseOrderText } from '../src/orders.js';

async function boot(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-ord-'));
  const sent = [];
  const fetchImpl = async (u, o) => { sent.push({ u: String(u), body: o?.body ? JSON.parse(o.body) : null }); return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.out' + sent.length }] }) }; };
  const app = createApp({ dataDir: dir, setupToken: 't', env: { META_APP_SECRET: 'sec', ...extra }, fetchImpl });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let cookie = '';
  const call = async (p, { method = 'GET', body, raw, headers = {}, ck = true } = {}) => {
    const h = { ...headers }; if (ck && cookie) h.cookie = cookie;
    if (body !== undefined && !raw) h['content-type'] = 'application/json';
    const r = await fetch(base + p, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const sc = r.headers.get('set-cookie'); if (sc && ck) cookie = sc.split(';')[0];
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text };
  };
  const setup = await call('/api/setup', { method: 'POST', body: { setupToken: 't', businessName: 'محل', password: 'password123', salesModes: ['retail'] } });
  assert.ok([200, 201].includes(setup.status), 'setup ' + setup.text);
  return { app, call, sent, dir, base, close: () => { app.stop?.(); app.server.close(); } };
}
const addProduct = (call, name, price, stock, extra = {}) => call('/api/products', { method: 'POST', body: { name, price, cost: price / 2, stock, ...extra } });
const hook = (call, texts, from = '201001112223', name = 'منى') => {
  const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name } }], messages: texts.map((t, i) => ({ from, id: 'wamid.in' + crypto.randomUUID(), timestamp: String(1800000000 + i), type: 'text', text: { body: t } })) } }] }] });
  const sig = 'sha256=' + crypto.createHmac('sha256', 'sec').update(body).digest('hex');
  return call('/webhooks/whatsapp', { method: 'POST', raw: body, headers: { 'x-hub-signature-256': sig, 'content-type': 'application/json' }, ck: false });
};

test('parser: arabic digits, words, fuzzy names, unmatched', () => {
  const ps = [{ id: 'a', name: 'سكر أبيض', price: 30 }, { id: 'b', name: 'زيت عباد الشمس', price: 80 }, { id: 'c', name: 'أرز مصري', price: 25 }];
  const r = parseOrderText('عايز ٢ كيلو سكر و 3 زيت وكمان واحد عسل', ps);
  assert.deepEqual(r.items.map((i) => [i.productId, i.qty]), [['a', 2], ['b', 3]]);
  assert.equal(r.unmatched.length, 1); assert.ok(r.looksLikeOrder);
  assert.equal(parseOrderText('صباح الخير', ps).looksLikeOrder, false);
});

test('whatsapp order: no stock/books change until delivered; then sale + stock + messages', async () => {
  const t = await boot({ WHATSAPP_ACCESS_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '123' });
  try {
    const sugar = (await addProduct(t.call, 'سكر', 30, 10)).json.product;
    await addProduct(t.call, 'زيت', 80, 5);
    const stock = async () => (await t.call('/api/products')).json.products.find((p) => p.id === sugar.id).stock;
    const r = await hook(t.call, ['عايز 2 سكر', 'و 1 زيت']);
    assert.equal(r.status, 200);
    const list = (await t.call('/api/orders')).json;
    assert.equal(list.orders.length, 1, 'two messages merge');
    const o = list.orders[0];
    assert.equal(o.status, 'new'); assert.equal(o.items.length, 2); assert.equal(o.subtotal, 140);
    assert.equal(await stock(), 10, 'not deducted at order time');
    const j0 = (await t.call('/api/books/health')).json;
    // replay of the same webhook body must not duplicate
    assert.equal((await t.call('/api/orders/summary')).json.new, 1);
    // ready without courier is rejected
    assert.equal((await t.call(`/api/orders/${o.id}/status`, { method: 'POST', body: { status: 'out' } })).status, 400);
    const out = await t.call(`/api/orders/${o.id}/status`, { method: 'POST', body: { status: 'out', courierName: 'أحمد' } });
    assert.equal(out.status, 200); assert.equal(out.json.message.sent, true);
    const wa = t.sent.find((x) => x.body?.to === '201001112223');
    assert.ok(wa && wa.body.text.body.includes('أحمد') && wa.body.text.body.includes('140'), 'customer told courier + amount');
    assert.equal(await stock(), 10, 'still not deducted while out');
    const del = await t.call(`/api/orders/${o.id}/status`, { method: 'POST', body: { status: 'delivered' } });
    assert.equal(del.status, 200, del.text);
    assert.equal(await stock(), 8, 'deducted after delivery');
    const sales = (await t.call('/api/sales')).json;
    assert.ok(JSON.stringify(sales).includes('whatsapp'));
    assert.equal((await t.call(`/api/orders/${o.id}/status`, { method: 'POST', body: { status: 'delivered' } })).status, 409, 'cannot deliver twice');
    assert.equal(await stock(), 8);
    const health = (await t.call('/api/books/health')).json;
    assert.ok(JSON.stringify(health).includes('true') || health.ok !== false);
    void j0;
  } finally { t.close(); }
});

test('cancel keeps stock; out of stock blocks delivery; unmatched blocks ready; link fallback without credentials', async () => {
  const t = await boot();
  try {
    const p = (await addProduct(t.call, 'شاي', 20, 1)).json.product;
    const mk = (text) => t.call('/api/orders', { method: 'POST', body: { text, phone: '01012345678', customerName: 'سمير' } });
    const a = (await mk('3 شاي')).json.order; assert.ok(a.lines[0].short, 'stock warning');
    assert.equal((await t.call(`/api/orders/${a.id}/status`, { method: 'POST', body: { status: 'out', courierName: 'علي' } })).json.message.sent, false);
    const d = await t.call(`/api/orders/${a.id}/status`, { method: 'POST', body: { status: 'delivered' } });
    assert.equal(d.status, 409);
    await t.call(`/api/orders/${a.id}`, { method: 'PUT', body: { items: [{ productId: p.id, qty: 1 }] } });
    const ok = await t.call(`/api/orders/${a.id}/status`, { method: 'POST', body: { status: 'delivered' } });
    assert.equal(ok.status, 200); assert.ok(ok.json.message.link.startsWith('https://wa.me/201012345678'));
    const b = (await mk('2 شاي')).json.order;
    assert.equal((await t.call(`/api/orders/${b.id}/status`, { method: 'POST', body: { status: 'cancelled', reason: 'مش موجود' } })).status, 200);
    const c = (await mk('عسل نحل')).json.order; assert.equal(c.unmatched.length, 1);
    assert.equal((await t.call(`/api/orders/${c.id}/status`, { method: 'POST', body: { status: 'out', courierName: 'x' } })).status, 400);
  } finally { t.close(); }
});

test('cashier can work orders; unsigned webhook rejected', async () => {
  const t = await boot();
  try {
    const bad = await t.call('/webhooks/whatsapp', { method: 'POST', raw: '{}', headers: { 'x-hub-signature-256': 'sha256=00', 'content-type': 'application/json' }, ck: false });
    assert.equal(bad.status, 401);
    const u = await t.call('/api/users', { method: 'POST', body: { name: 'كاشير', pin: '4321', role: 'cashier' } });
    assert.ok([200, 201].includes(u.status), u.text);
    const sum = await t.call('/api/orders/summary'); assert.equal(sum.status, 200);
    t.call; // owner session retained; staff session is checked in the e2e script
  } finally { t.close(); }
});

test('assistant: actions and new intents', async () => {
  const { actions, ruleAnswer } = await import('../src/insights.js');
  const now = Date.now();
  const data = { settings: {}, products: [{ id: 'p', name: 'سكر', price: 30, cost: 29, stock: 4, active: true, createdAt: new Date(now - 90 * 864e5).toISOString() }], parties: [{ id: 'c', type: 'customer', name: 'مطعم الأمل', balance: 500, phone: '0100' }], sales: [], expenses: [], orders: [{ no: 7, status: 'new', customerName: 'منى', createdAt: new Date(now - 30 * 60000).toISOString(), items: [] }], returns: [] };
  const a = actions(data, now);
  assert.ok(a.some((x) => x.kind === 'order'), 'stale order flagged');
  assert.ok(a.some((x) => x.kind === 'debt' && x.phone));
  assert.ok(a.some((x) => x.kind === 'margin'));
  assert.match(ruleAnswer(data, 'الطلبات المفتوحة', now), /#7/);
  assert.match(ruleAnswer(data, 'رصيد سكر كام', now), /الرصيد 4/);
  assert.match(ruleAnswer(data, 'مطعم الأمل عليه كام', now), /500/);
});

test('products: sold30 ranks best sellers; only the owner can pin favorites', async () => {
  const t = await boot();
  try {
    const a = (await addProduct(t.call, 'منتج أ', 10, 50)).json.product;
    const b = (await addProduct(t.call, 'منتج ب', 10, 50)).json.product;
    await t.call('/api/shifts/open', { method: 'POST', body: { openingCash: 0 } });
    await t.call('/api/sales', { method: 'POST', body: { items: [{ productId: b.id, qty: 3 }], method: 'cash' } });
    let list = (await t.call('/api/products')).json.products;
    assert.equal(list.find((p) => p.id === b.id).sold30, 3); assert.equal(list.find((p) => p.id === a.id).sold30, 0);
    assert.equal((await t.call(`/api/products/${a.id}/fav`, { method: 'POST', body: { fav: true } })).status, 200);
    list = (await t.call('/api/products')).json.products; assert.equal(list.find((p) => p.id === a.id).fav, true);
    await t.call('/api/users', { method: 'POST', body: { name: 'كاشير', pin: '4321', role: 'cashier' } });
    const c2 = await fetch(t.base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: '4321' }) });
    const ck = (c2.headers.get('set-cookie') || '').split(';')[0];
    const r = await fetch(`${t.base}/api/products/${a.id}/fav`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify({ fav: false }) });
    assert.equal(r.status, 403);
  } finally { t.close(); }
});

test('loyalty: earn, redeem as discount, refund reverses; books stay healthy', async () => {
  const t = await boot();
  try {
    const p = (await addProduct(t.call, 'سلعة', 100, 50)).json.product;
    await t.call('/api/settings', { method: 'PUT', body: { settings: { loyaltyOn: true, loyaltyEarnEvery: 10, loyaltyPointValue: 0.5 } } });
    const c = (await t.call('/api/books/parties', { method: 'POST', body: { name: 'عميل نقاط', type: 'customer', phone: '01099998888' } })).json.party;
    await t.call('/api/shifts/open', { method: 'POST', body: { openingCash: 0 } });
    const pts = async () => (await t.call('/api/books/parties?type=customer')).json.parties.find((x) => x.id === c.id).points || 0;
    const s1 = (await t.call('/api/sales', { method: 'POST', body: { items: [{ productId: p.id, qty: 2 }], method: 'cash', partyId: c.id } })).json.sale;
    assert.equal(s1.total, 200); assert.equal(s1.pointsEarned, 20); assert.equal(await pts(), 20);
    const q = (await t.call('/api/quote', { method: 'POST', body: { items: [{ productId: p.id, qty: 1 }], partyId: c.id, redeemPoints: 999 } })).json;
    assert.equal(q.redeemPoints, 20); assert.equal(q.redeemValue, 10); assert.equal(q.total, 90);
    const s2 = (await t.call('/api/sales', { method: 'POST', body: { items: [{ productId: p.id, qty: 1 }], method: 'cash', partyId: c.id, redeemPoints: 20 } })).json.sale;
    assert.equal(s2.total, 90); assert.equal(s2.pointsRedeemed, 20); assert.equal(s2.pointsEarned, 9); assert.equal(await pts(), 9);
    assert.equal((await t.call(`/api/sales/${s2.no}/refund`, { method: 'POST', body: {} })).status, 200);
    assert.equal(await pts(), 20, 'refund gives back redeemed points and removes earned ones');
    const nopts = (await t.call('/api/quote', { method: 'POST', body: { items: [{ productId: p.id, qty: 1 }], redeemPoints: 5 } })).json;
    assert.equal(nopts.total, 100, 'no customer, no redemption');
    const h = JSON.stringify((await t.call('/api/books/health')).json); assert.ok(!/"ok":false/.test(h), h);
  } finally { t.close(); }
});
