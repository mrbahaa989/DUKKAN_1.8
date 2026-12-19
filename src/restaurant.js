import crypto from 'node:crypto';

const n = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
const money = (v) => Math.round((n(v) + Number.EPSILON) * 100) / 100;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

export function ensureRestaurantData(data) {
  for (const key of ['restaurantTables', 'restaurantMenu', 'restaurantRecipes', 'restaurantOrders', 'restaurantPayments']) {
    if (!Array.isArray(data[key])) data[key] = [];
  }
}

function log(data, actor, action, entity, entityId, details = {}) {
  if (!Array.isArray(data.auditLogs)) data.auditLogs = [];
  data.auditLogs.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), actor, action, entity, entityId, after: details });
}

export function upsertRestaurantTable(data, input, actor = 'owner') {
  ensureRestaurantData(data);
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw fail('اسم الطاولة مطلوب.');
  let table = input.id ? data.restaurantTables.find(x => x.id === input.id) : null;
  if (table && table.status === 'occupied') throw fail('لا يمكن تعديل طاولة عليها طلب مفتوح.', 409);
  if (data.restaurantTables.some(x => x.id !== table?.id && x.name.toLowerCase() === name.toLowerCase())) throw fail('اسم الطاولة مستخدم بالفعل.', 409);
  if (!table) { table = { id: crypto.randomUUID(), createdAt: new Date().toISOString() }; data.restaurantTables.push(table); }
  Object.assign(table, { name, zone: String(input.zone || 'الداخل').slice(0, 60), seats: Math.max(1, Math.min(100, Math.floor(n(input.seats, 2)))), active: input.active !== false, status: table.status || 'available' });
  log(data, actor, 'restaurant.table.upsert', 'restaurant_table', table.id, table);
  return table;
}

export function upsertMenuItem(data, input, actor = 'owner') {
  ensureRestaurantData(data);
  const name = String(input.name || '').trim().slice(0, 120);
  const price = money(input.price);
  if (!name || price < 0 || !Number.isFinite(price)) throw fail('اسم الصنف وسعر صحيح مطلوبان.');
  let item = input.id ? data.restaurantMenu.find(x => x.id === input.id) : null;
  if (!item) { item = { id: crypto.randomUUID(), createdAt: new Date().toISOString() }; data.restaurantMenu.push(item); }
  Object.assign(item, { name, category: String(input.category || 'عام').slice(0, 80), price, active: input.active !== false, description: String(input.description || '').slice(0, 500) });
  log(data, actor, 'restaurant.menu.upsert', 'restaurant_menu_item', item.id, item);
  return item;
}

export function upsertRecipe(data, input, actor = 'owner') {
  ensureRestaurantData(data);
  const menuItem = data.restaurantMenu.find(x => x.id === input.menuItemId);
  if (!menuItem) throw fail('صنف قائمة الطعام غير موجود.', 404);
  if (!Array.isArray(input.ingredients) || !input.ingredients.length) throw fail('الوصفة يجب أن تحتوي مكونًا واحدًا على الأقل.');
  const ingredients = input.ingredients.map(line => {
    const product = data.products.find(p => p.id === line.productId);
    const qty = n(line.qty);
    if (!product || !(qty > 0)) throw fail('راجع مكونات الوصفة والكميات.');
    return { productId: product.id, name: product.name, qty };
  });
  let recipe = data.restaurantRecipes.find(x => x.menuItemId === menuItem.id);
  if (!recipe) { recipe = { id: crypto.randomUUID(), menuItemId: menuItem.id }; data.restaurantRecipes.push(recipe); }
  recipe.ingredients = ingredients;
  recipe.updatedAt = new Date().toISOString();
  log(data, actor, 'restaurant.recipe.upsert', 'restaurant_recipe', recipe.id, recipe);
  return recipe;
}

function calculateLines(data, rawLines) {
  if (!Array.isArray(rawLines) || !rawLines.length || rawLines.length > 100) throw fail('أضف أصنافًا للطلب.');
  return rawLines.map(line => {
    const item = data.restaurantMenu.find(x => x.id === line.menuItemId && x.active !== false);
    const qty = n(line.qty);
    if (!item || !(qty > 0) || qty > 10000) throw fail('صنف أو كمية غير صحيحة في الطلب.');
    const options = Array.isArray(line.options) ? line.options.slice(0, 20).map(o => ({ name: String(o.name || '').slice(0, 80), price: money(o.price) })) : [];
    const unitPrice = money(item.price + options.reduce((s, o) => s + o.price, 0));
    return { menuItemId: item.id, name: item.name, qty, unitPrice, total: money(qty * unitPrice), notes: String(line.notes || '').slice(0, 300), options, addedAt: new Date().toISOString() };
  });
}

function consumeRecipe(data, lines, orderId, actor) {
  const required = new Map();
  for (const line of lines) {
    const recipe = data.restaurantRecipes.find(r => r.menuItemId === line.menuItemId);
    for (const ingredient of recipe?.ingredients || []) required.set(ingredient.productId, n(required.get(ingredient.productId)) + ingredient.qty * line.qty);
  }
  for (const [productId, qty] of required) {
    const product = data.products.find(p => p.id === productId);
    if (!product || n(product.stock) < qty) throw fail(`مخزون المكون غير كافٍ: ${product?.name || productId}`, 409);
  }
  for (const [productId, qty] of required) {
    const product = data.products.find(p => p.id === productId);
    product.stock = Math.round((n(product.stock) - qty) * 1000) / 1000;
    if (!Array.isArray(data.moves)) data.moves = [];
    data.moves.push({ id: crypto.randomUUID(), productId, type: 'restaurant_consumption', qty: -qty, note: 'استهلاك وصفة مطعم', ref: orderId, by: actor, at: new Date().toISOString() });
  }
  return required.size;
}

export function createRestaurantOrder(data, input, actor = 'owner') {
  ensureRestaurantData(data);
  const serviceType = ['dine_in', 'takeaway', 'delivery'].includes(input.serviceType) ? input.serviceType : 'takeaway';
  const table = input.tableId ? data.restaurantTables.find(t => t.id === input.tableId && t.active !== false) : null;
  if (serviceType === 'dine_in' && !table) throw fail('اختر طاولة صالحة للطلبات داخل المطعم.');
  if (table && table.status !== 'available') throw fail('الطاولة مشغولة بالفعل.', 409);
  const lines = calculateLines(data, input.items);
  const subtotal = money(lines.reduce((s, l) => s + l.total, 0));
  const discount = money(input.discount);
  if (discount < 0 || discount > subtotal) throw fail('قيمة الخصم غير صحيحة.');
  const taxRate = n(input.taxRate, n(data.settings?.taxRate));
  if (taxRate < 0 || taxRate > 100) throw fail('نسبة الضريبة غير صحيحة.');
  const tax = money((subtotal - discount) * taxRate / 100);
  const total = money(subtotal - discount + tax);
  const order = { id: crypto.randomUUID(), number: data.restaurantOrders.length + 1, serviceType, tableId: table?.id || null, tableName: table?.name || null, customerName: String(input.customerName || '').slice(0, 120), phone: String(input.phone || '').slice(0, 30), address: String(input.address || '').slice(0, 300), items: lines, subtotal, discount, taxRate, tax, total, paid: 0, status: 'new', paymentStatus: 'unpaid', stockConsumed: false, createdAt: new Date().toISOString(), createdBy: actor };
  if (input.sendToKitchen !== false) { order.stockConsumed = consumeRecipe(data, lines, order.id, actor) > 0; order.status = 'preparing'; order.sentAt = order.createdAt; }
  data.restaurantOrders.push(order);
  if (table) { table.status = 'occupied'; table.currentOrderId = order.id; }
  log(data, actor, 'restaurant.order.create', 'restaurant_order', order.id, { number: order.number, total, serviceType });
  return order;
}

export function updateRestaurantOrderStatus(data, orderId, status, actor = 'owner') {
  ensureRestaurantData(data);
  const order = data.restaurantOrders.find(x => x.id === orderId);
  if (!order) throw fail('الطلب غير موجود.', 404);
  const allowed = { new: ['preparing', 'cancelled'], preparing: ['ready', 'cancelled'], ready: ['served', 'preparing', 'cancelled'], served: ['closed'], closed: [], cancelled: [] };
  if (!allowed[order.status]?.includes(status)) throw fail(`لا يمكن تغيير حالة الطلب من ${order.status} إلى ${status}.`, 409);
  if (status === 'preparing' && !order.stockConsumed) order.stockConsumed = consumeRecipe(data, order.items, order.id, actor) > 0;
  if (status === 'closed' && n(order.paid) + 0.009 < n(order.total)) throw fail('لا يمكن إغلاق الطلب قبل تحصيل كامل المبلغ.', 409);
  if (status === 'cancelled' && order.stockConsumed) throw fail('لا يمكن إلغاء طلب تم خصم مكوناته تلقائيًا؛ يلزم إجراء مرتجع مخزون معتمد.', 409);
  const now = new Date().toISOString();
  if (status === 'preparing' && !order.sentAt) order.sentAt = now;
  if (status === 'ready') order.readyAt = now;
  if (status === 'served') order.servedAt = now;
  order.status = status;
  if (['closed', 'cancelled'].includes(status) && order.tableId) {
    const table = data.restaurantTables.find(t => t.id === order.tableId);
    if (table?.currentOrderId === order.id) { table.status = 'available'; delete table.currentOrderId; }
  }
  order.updatedAt = new Date().toISOString();
  log(data, actor, 'restaurant.order.status', 'restaurant_order', order.id, { status });
  return order;
}

export function payRestaurantOrder(data, orderId, input, actor = 'owner') {
  ensureRestaurantData(data);
  const order = data.restaurantOrders.find(x => x.id === orderId);
  if (!order) throw fail('الطلب غير موجود.', 404);
  if (['cancelled', 'closed'].includes(order.status)) throw fail('لا يمكن تحصيل طلب ملغي أو مغلق.', 409);
  const amount = money(input.amount);
  if (!(amount > 0) || amount > money(order.total - order.paid)) throw fail('قيمة التحصيل أكبر من المتبقي أو غير صحيحة.');
  const method = ['cash', 'card', 'bank', 'wallet'].includes(input.method) ? input.method : 'cash';
  const payment = { id: crypto.randomUUID(), orderId, amount, method, at: new Date().toISOString(), by: actor };
  data.restaurantPayments.push(payment);
  order.paid = money(order.paid + amount);
  order.paymentStatus = order.paid >= order.total ? 'paid' : 'partial';
  log(data, actor, 'restaurant.order.payment', 'restaurant_order', order.id, payment);
  return { order, payment, remaining: money(order.total - order.paid) };
}

function recomputeTotals(order) {
  order.subtotal = money(order.items.reduce((sum, line) => sum + line.total, 0));
  order.discount = Math.min(money(order.discount), order.subtotal);
  order.tax = money((order.subtotal - order.discount) * n(order.taxRate) / 100);
  order.total = money(order.subtotal - order.discount + order.tax);
  order.paymentStatus = order.paid >= order.total && order.total > 0 ? 'paid' : order.paid > 0 ? 'partial' : 'unpaid';
}

/** Add dishes to an order that is still open (a second round at the table). */
export function addItemsToOrder(data, orderId, rawLines, actor = 'owner') {
  ensureRestaurantData(data);
  const order = data.restaurantOrders.find(x => x.id === orderId);
  if (!order) throw fail('الطلب غير موجود.', 404);
  if (['closed', 'cancelled'].includes(order.status)) throw fail('لا يمكن إضافة أصناف لطلب مغلق أو ملغي.', 409);
  const lines = calculateLines(data, rawLines);
  // Stock is checked and taken first; if an ingredient is short nothing about the order changes.
  if (order.status !== 'new') order.stockConsumed = consumeRecipe(data, lines, order.id, actor) > 0 || order.stockConsumed;
  order.items.push(...lines);
  recomputeTotals(order);
  if (['ready', 'served'].includes(order.status)) order.status = 'preparing';
  order.updatedAt = new Date().toISOString();
  log(data, actor, 'restaurant.order.add_items', 'restaurant_order', order.id, { added: lines.length, total: order.total });
  return order;
}

/** Move an open dine-in order to a different free table. */
export function moveOrderTable(data, orderId, tableId, actor = 'owner') {
  ensureRestaurantData(data);
  const order = data.restaurantOrders.find(x => x.id === orderId);
  if (!order) throw fail('الطلب غير موجود.', 404);
  if (order.serviceType !== 'dine_in' || ['closed', 'cancelled'].includes(order.status)) throw fail('النقل متاح للطلبات المفتوحة داخل المطعم فقط.', 409);
  const target = data.restaurantTables.find(t => t.id === tableId && t.active !== false);
  if (!target) throw fail('الطاولة غير موجودة.', 404);
  if (target.status !== 'available') throw fail('الطاولة المطلوبة مشغولة.', 409);
  const from = data.restaurantTables.find(t => t.id === order.tableId);
  if (from) { from.status = 'available'; delete from.currentOrderId; }
  target.status = 'occupied';
  target.currentOrderId = order.id;
  order.tableId = target.id;
  order.tableName = target.name;
  order.updatedAt = new Date().toISOString();
  log(data, actor, 'restaurant.order.move', 'restaurant_order', order.id, { from: from?.name || null, to: target.name });
  return order;
}

/** What the kitchen screen may see: no phone numbers, addresses or money. */
export function kitchenView(order) {
  const { phone, address, subtotal, discount, tax, taxRate, total, paid, paymentStatus, ...rest } = order;
  return { ...rest, items: order.items.map(({ unitPrice, total: lineTotal, ...line }) => line) };
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => { let raw = ''; req.on('data', c => { raw += c.toString('utf8'); if (raw.length > 1024 * 1024) reject(fail('حجم الطلب أكبر من المسموح.')); }); req.on('end', () => { try { resolve(raw.trim() ? JSON.parse(raw) : {}); } catch { reject(fail('صيغة JSON غير صحيحة.')); } }); req.on('error', reject); });
}
function send(res, status, body) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); }

export function mountRestaurantRoutes(_app, ctx) {
  const data = ctx.data;
  const save = typeof ctx.saveData === 'function' ? ctx.saveData : () => {};
  return async function handleRestaurant(req, res) {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/erp/restaurant')) return false;
    ensureRestaurantData(data);
    // Who is asking comes from the signed-in session, never from a client-supplied header.
    const actor = req.actor || req.user?.username || req.user?.id || 'owner';
    const direct = !Array.isArray(req.perms); // module used without the HTTP auth layer (unit tests)
    const isOwner = direct || req.isOwner === true;
    const has = (perm) => isOwner || req.perms.includes(perm);
    const anyOf = (...perms) => perms.some(has);
    const forbid = () => { send(res, 403, { error: 'مش مسموح لك بالعملية دي. اطلب صلاحية «خدمة المطعم» من المالك.' }); return true; };
    const query = new URLSearchParams((req.url || '').split('?')[1] || '');
    try {
      if (req.method === 'GET' && pathname === '/api/erp/restaurant/overview') {
        if (!anyOf('restaurant', 'kitchen')) return forbid();
        const activeOnly = query.get('scope') === 'active';
        let orders = activeOnly ? data.restaurantOrders.filter(o => !['closed', 'cancelled'].includes(o.status)) : data.restaurantOrders;
        if (!has('restaurant')) orders = orders.map(kitchenView);
        send(res, 200, { ok: true, tables: data.restaurantTables, menu: data.restaurantMenu, orders, recipes: has('restaurant') ? data.restaurantRecipes : [], activeOrders: data.restaurantOrders.filter(o => !['closed', 'cancelled'].includes(o.status)).length, unpaid: money(data.restaurantOrders.reduce((s, o) => s + Math.max(0, o.total - o.paid), 0)) }); return true;
      }
      if (req.method === 'POST' && ['/api/erp/restaurant/tables', '/api/erp/restaurant/menu', '/api/erp/restaurant/recipes'].includes(pathname) && !(isOwner || (has('products') && has('restaurant')))) return forbid();
      if (req.method === 'POST' && pathname === '/api/erp/restaurant/tables') { const item = upsertRestaurantTable(data, await readBody(req), actor); save(); send(res, 201, { ok: true, item }); return true; }
      if (req.method === 'POST' && pathname === '/api/erp/restaurant/menu') { const item = upsertMenuItem(data, await readBody(req), actor); save(); send(res, 201, { ok: true, item }); return true; }
      if (req.method === 'POST' && pathname === '/api/erp/restaurant/recipes') { const item = upsertRecipe(data, await readBody(req), actor); save(); send(res, 201, { ok: true, item }); return true; }
      if (req.method === 'POST' && pathname === '/api/erp/restaurant/orders') { if (!has('restaurant')) return forbid(); const item = createRestaurantOrder(data, await readBody(req), actor); save(); send(res, 201, { ok: true, item }); return true; }
      const statusMatch = pathname.match(/^\/api\/erp\/restaurant\/orders\/([^/]+)\/status$/);
      if (req.method === 'PATCH' && statusMatch) { const body = await readBody(req); const allowed = { preparing: ['restaurant', 'kitchen'], ready: ['restaurant', 'kitchen'] }[body.status] || ['restaurant']; if (!anyOf(...allowed)) return forbid(); const item = updateRestaurantOrderStatus(data, decodeURIComponent(statusMatch[1]), body.status, actor); save(); send(res, 200, { ok: true, item }); return true; }
      const paymentMatch = pathname.match(/^\/api\/erp\/restaurant\/orders\/([^/]+)\/payments$/);
      if (req.method === 'POST' && paymentMatch) { if (!anyOf('restaurant', 'sell')) return forbid(); const result = payRestaurantOrder(data, decodeURIComponent(paymentMatch[1]), await readBody(req), actor); save(); send(res, 201, { ok: true, ...result }); return true; }
      const itemsMatch = pathname.match(/^\/api\/erp\/restaurant\/orders\/([^/]+)\/items$/);
      if (req.method === 'POST' && itemsMatch) { if (!has('restaurant')) return forbid(); const body = await readBody(req); const item = addItemsToOrder(data, decodeURIComponent(itemsMatch[1]), body.items, actor); save(); send(res, 200, { ok: true, item }); return true; }
      const moveMatch = pathname.match(/^\/api\/erp\/restaurant\/orders\/([^/]+)\/move$/);
      if (req.method === 'POST' && moveMatch) { if (!has('restaurant')) return forbid(); const body = await readBody(req); const item = moveOrderTable(data, decodeURIComponent(moveMatch[1]), body.tableId, actor); save(); send(res, 200, { ok: true, item }); return true; }
      send(res, 404, { error: 'مسار المطاعم غير موجود.' }); return true;
    } catch (error) { send(res, error.statusCode || 400, { error: error.message || 'تعذر تنفيذ العملية.' }); return true; }
  };
}
