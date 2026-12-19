import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureRestaurantData, upsertRestaurantTable, upsertMenuItem, upsertRecipe, createRestaurantOrder, updateRestaurantOrderStatus, payRestaurantOrder } from '../src/restaurant.js';

function fixture() {
  const data = { settings: { taxRate: 14 }, products: [{ id: 'tomato', name: 'طماطم', stock: 20, cost: 5 }], moves: [], auditLogs: [] };
  ensureRestaurantData(data);
  return data;
}

test('restaurant setup creates tables, menu items and recipes with validation', () => {
  const data = fixture();
  const table = upsertRestaurantTable(data, { name: 'طاولة 1', seats: 4 });
  const menu = upsertMenuItem(data, { name: 'بيتزا', price: 100 });
  const recipe = upsertRecipe(data, { menuItemId: menu.id, ingredients: [{ productId: 'tomato', qty: 0.5 }] });
  assert.equal(table.status, 'available');
  assert.equal(recipe.ingredients[0].qty, 0.5);
  assert.throws(() => upsertRestaurantTable(data, { name: 'طاولة 1' }), /مستخدم/);
  assert.throws(() => upsertRecipe(data, { menuItemId: menu.id, ingredients: [{ productId: 'missing', qty: 1 }] }), /مكونات/);
});

test('restaurant order sends to kitchen, consumes recipe stock once and occupies table', () => {
  const data = fixture();
  const table = upsertRestaurantTable(data, { name: 'طاولة 2' });
  const menu = upsertMenuItem(data, { name: 'بيتزا', price: 100 });
  upsertRecipe(data, { menuItemId: menu.id, ingredients: [{ productId: 'tomato', qty: 0.5 }] });
  const order = createRestaurantOrder(data, { serviceType: 'dine_in', tableId: table.id, items: [{ menuItemId: menu.id, qty: 2 }] });
  assert.equal(order.status, 'preparing');
  assert.equal(order.stockConsumed, true);
  assert.equal(data.products[0].stock, 19);
  assert.equal(table.status, 'occupied');
  assert.throws(() => createRestaurantOrder(data, { serviceType: 'dine_in', tableId: table.id, items: [{ menuItemId: menu.id, qty: 1 }] }), /مشغولة/);
  assert.throws(() => updateRestaurantOrderStatus(data, order.id, 'preparing'), /لا يمكن/);
});

test('restaurant checks all recipe stock before consuming and supports kitchen lifecycle and payments', () => {
  const data = fixture();
  const menu = upsertMenuItem(data, { name: 'وجبة', price: 50 });
  upsertRecipe(data, { menuItemId: menu.id, ingredients: [{ productId: 'tomato', qty: 2 }] });
  assert.throws(() => createRestaurantOrder(data, { items: [{ menuItemId: menu.id, qty: 11 }] }), /غير كافٍ/);
  assert.equal(data.products[0].stock, 20, 'failed order must not partially consume stock');
  const order = createRestaurantOrder(data, { items: [{ menuItemId: menu.id, qty: 2 }], sendToKitchen: false });
  assert.equal(order.status, 'new');
  updateRestaurantOrderStatus(data, order.id, 'preparing');
  assert.equal(data.products[0].stock, 16);
  updateRestaurantOrderStatus(data, order.id, 'ready');
  updateRestaurantOrderStatus(data, order.id, 'served');
  const payment = payRestaurantOrder(data, order.id, { amount: 30, method: 'cash' });
  assert.equal(payment.remaining, 84);
  assert.equal(order.paymentStatus, 'partial');
  assert.throws(() => updateRestaurantOrderStatus(data, order.id, 'closed'), /تحصيل كامل/);
  payRestaurantOrder(data, order.id, { amount: 84, method: 'card' });
  assert.equal(order.paymentStatus, 'paid');
  updateRestaurantOrderStatus(data, order.id, 'closed');
  assert.equal(order.status, 'closed');
});

test('restaurant HTTP routes require authentication and persist a complete basic order flow', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createApp } = await import('../src/app.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-restaurant-'));
  const app = createApp({ dataDir: dir, env: {} });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  t.after(async () => { await app.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (url, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  assert.equal((await call('/api/erp/restaurant/overview')).status, 401);
  const setup = await call('/api/setup', { method: 'POST', body: { businessName: 'مطعم تجريبي', password: 'secure-pass-123' } });
  const owner = setup.cookie;
  const table = await call('/api/erp/restaurant/tables', { method: 'POST', cookie: owner, body: { name: 'طاولة 1', seats: 4 } });
  assert.equal(table.status, 201);
  const menu = await call('/api/erp/restaurant/menu', { method: 'POST', cookie: owner, body: { name: 'وجبة', price: 50 } });
  assert.equal(menu.status, 201);
  const order = await call('/api/erp/restaurant/orders', { method: 'POST', cookie: owner, body: { serviceType: 'dine_in', tableId: table.body.item.id, items: [{ menuItemId: menu.body.item.id, qty: 2 }] } });
  assert.equal(order.status, 201);
  const payment = await call(`/api/erp/restaurant/orders/${order.body.item.id}/payments`, { method: 'POST', cookie: owner, body: { amount: 100, method: 'cash' } });
  assert.equal(payment.status, 201);
  assert.equal(payment.body.remaining, 0);
  const overview = await call('/api/erp/restaurant/overview', { cookie: owner });
  assert.equal(overview.body.activeOrders, 1);
  assert.equal(overview.body.orders[0].paymentStatus, 'paid');
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addItemsToOrder, moveOrderTable, kitchenView } from '../src/restaurant.js';
import { createApp } from '../src/app.js';

function menuFixture(data, stock = 20) {
  data.products[0].stock = stock;
  const menu = upsertMenuItem(data, { name: 'بيتزا', price: 100 });
  upsertRecipe(data, { menuItemId: menu.id, ingredients: [{ productId: 'tomato', qty: 1 }] });
  const drink = upsertMenuItem(data, { name: 'عصير', price: 20 });
  return { menu, drink };
}

test('a second round adds dishes, recomputes totals, takes stock and sends the order back to the kitchen', () => {
  const data = fixture();
  const table = upsertRestaurantTable(data, { name: 'طاولة 7' });
  const { menu, drink } = menuFixture(data);
  const order = createRestaurantOrder(data, { serviceType: 'dine_in', tableId: table.id, items: [{ menuItemId: menu.id, qty: 1 }] });
  updateRestaurantOrderStatus(data, order.id, 'ready');
  assert.ok(order.readyAt);
  const before = order.total;
  addItemsToOrder(data, order.id, [{ menuItemId: menu.id, qty: 2, notes: 'بدون بصل' }, { menuItemId: drink.id, qty: 1 }]);
  assert.equal(order.items.length, 3);
  assert.equal(order.status, 'preparing');
  assert.equal(data.products[0].stock, 17); // 1 + 2 pizzas, the drink has no recipe
  assert.ok(order.total > before);
  assert.equal(order.subtotal, 100 + 200 + 20);
  assert.ok(order.items[1].addedAt > order.readyAt || order.items[1].addedAt >= order.readyAt);
});

test('adding dishes is all-or-nothing and refused on closed orders', () => {
  const data = fixture();
  const { menu } = menuFixture(data, 3);
  const order = createRestaurantOrder(data, { items: [{ menuItemId: menu.id, qty: 2 }] });
  assert.throws(() => addItemsToOrder(data, order.id, [{ menuItemId: menu.id, qty: 5 }]), /غير كافٍ/);
  assert.equal(order.items.length, 1);
  assert.equal(data.products[0].stock, 1);
  payRestaurantOrder(data, order.id, { amount: order.total });
  updateRestaurantOrderStatus(data, order.id, 'ready');
  updateRestaurantOrderStatus(data, order.id, 'served');
  updateRestaurantOrderStatus(data, order.id, 'closed');
  assert.throws(() => addItemsToOrder(data, order.id, [{ menuItemId: menu.id, qty: 1 }]), /مغلق/);
});

test('adding dishes after a payment keeps the payment and reopens the balance', () => {
  const data = fixture();
  const { drink } = menuFixture(data);
  const order = createRestaurantOrder(data, { items: [{ menuItemId: drink.id, qty: 1 }], sendToKitchen: false });
  payRestaurantOrder(data, order.id, { amount: order.total });
  assert.equal(order.paymentStatus, 'paid');
  addItemsToOrder(data, order.id, [{ menuItemId: drink.id, qty: 1 }]);
  assert.equal(order.paymentStatus, 'partial');
  assert.equal(order.status, 'new'); // never sent, so it still is not in the kitchen
});

test('moving an order frees the old table and occupies the new one', () => {
  const data = fixture();
  const a = upsertRestaurantTable(data, { name: 'A' });
  const b = upsertRestaurantTable(data, { name: 'B' });
  const c = upsertRestaurantTable(data, { name: 'C' });
  const { drink } = menuFixture(data);
  const order = createRestaurantOrder(data, { serviceType: 'dine_in', tableId: a.id, items: [{ menuItemId: drink.id, qty: 1 }] });
  createRestaurantOrder(data, { serviceType: 'dine_in', tableId: c.id, items: [{ menuItemId: drink.id, qty: 1 }] });
  assert.throws(() => moveOrderTable(data, order.id, c.id), /مشغولة/);
  moveOrderTable(data, order.id, b.id);
  assert.equal(a.status, 'available');
  assert.equal(b.status, 'occupied');
  assert.equal(b.currentOrderId, order.id);
  assert.equal(order.tableName, 'B');
});

test('the kitchen view hides contact details and money', () => {
  const data = fixture();
  const { menu } = menuFixture(data);
  const order = createRestaurantOrder(data, { serviceType: 'delivery', phone: '01000000000', address: 'شارع 1', items: [{ menuItemId: menu.id, qty: 1 }] });
  const view = kitchenView(order);
  for (const key of ['phone', 'address', 'total', 'paid', 'subtotal', 'tax']) assert.equal(key in view, false, key);
  assert.equal('unitPrice' in view.items[0], false);
  assert.equal(view.items[0].name, 'بيتزا');
});

test('HTTP: waiter and kitchen roles get exactly the access they need', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-rest-'));
  const app = createApp({ dataDir, env: {} });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  const json = { 'content-type': 'application/json' };
  const call = async (p, { method = 'GET', cookie, body, headers = {} } = {}) => {
    const res = await fetch(base + p, { method, headers: { ...json, ...(cookie ? { cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => ({})), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  try {
    const setup = await call('/api/setup', { method: 'POST', body: { businessName: 'مطعم', password: 'Strong-Test-Password-2026', businessType: 'restaurant' } });
    const owner = setup.cookie;
    const table = (await call('/api/erp/restaurant/tables', { method: 'POST', cookie: owner, body: { name: 'طاولة 1', seats: 4 } })).body.item;
    const dish = (await call('/api/erp/restaurant/menu', { method: 'POST', cookie: owner, body: { name: 'كشري', price: 40 } })).body.item;
    const mk = async (name, role, pin) => { const r = await call('/api/users', { method: 'POST', cookie: owner, body: { name, role, pin } }); assert.equal(r.status, 201, JSON.stringify(r.body)); return (await call('/api/login', { method: 'POST', body: { password: pin } })).cookie; };
    const waiter = await mk('ويتر 1', 'waiter', '4821');
    const cook = await mk('شيف 1', 'kitchen', '7359');
    const cashier = await mk('كاشير 1', 'cashier', '9164');

    // staff without the permission cannot touch the module at all
    assert.equal((await call('/api/erp/restaurant/overview', { cookie: cashier })).status, 403);
    // other ERP areas stay owner-only for everybody else
    assert.equal((await call('/api/erp/accounting/summary', { cookie: waiter })).status, 403);
    // setup is for the owner
    assert.equal((await call('/api/erp/restaurant/tables', { method: 'POST', cookie: waiter, body: { name: 'X' } })).status, 403);

    // the waiter takes and extends an order; the audit trail names the real user, not a header
    const created = await call('/api/erp/restaurant/orders', { method: 'POST', cookie: waiter, headers: { 'x-actor': 'someone-else' }, body: { serviceType: 'dine_in', tableId: table.id, items: [{ menuItemId: dish.id, qty: 2 }] } });
    assert.equal(created.status, 201);
    const id = created.body.item.id;
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/items`, { method: 'POST', cookie: waiter, body: { items: [{ menuItemId: dish.id, qty: 1 }] } })).status, 200);
    const audit = app.data.auditLogs.filter((a) => a.action.startsWith('restaurant.order.')).map((a) => a.actor);
    assert.ok(audit.length >= 2 && audit.every((a) => a === 'ويتر 1'), JSON.stringify(audit));

    // the kitchen sees tickets without money or phones and can only move them through cooking
    const kitchenView = (await call('/api/erp/restaurant/overview?scope=active', { cookie: cook })).body;
    assert.equal(kitchenView.orders.length, 1);
    assert.equal('total' in kitchenView.orders[0], false);
    assert.equal(kitchenView.recipes.length, 0);
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/status`, { method: 'PATCH', cookie: cook, body: { status: 'ready' } })).status, 200);
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/status`, { method: 'PATCH', cookie: cook, body: { status: 'served' } })).status, 403);
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/payments`, { method: 'POST', cookie: cook, body: { amount: 10 } })).status, 403);
    assert.equal((await call('/api/erp/restaurant/orders', { method: 'POST', cookie: cook, body: { items: [{ menuItemId: dish.id, qty: 1 }] } })).status, 403);

    // the waiter finishes: serve, collect, close
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/status`, { method: 'PATCH', cookie: waiter, body: { status: 'served' } })).status, 200);
    const total = created.body.item.total + 40;
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/payments`, { method: 'POST', cookie: waiter, body: { amount: total, method: 'cash' } })).status, 201);
    assert.equal((await call(`/api/erp/restaurant/orders/${id}/status`, { method: 'PATCH', cookie: waiter, body: { status: 'closed' } })).status, 200);
    assert.equal((await call('/api/erp/restaurant/overview?scope=active', { cookie: waiter })).body.orders.length, 0);
  } finally {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
