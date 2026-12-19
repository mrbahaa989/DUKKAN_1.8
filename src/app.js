
// Dukkan server: inventory and a point-of-sale screen for shops. Products with barcodes, sales with
// receipts, receiving stock, stock counts, low-stock alerts, returns, profit and reports.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, createSession, checkSession, parseCookies, RateLimiter } from './auth.js';
import { send, readJson, readBody, clientIp, serveStatic, cookie, VERSION } from './http.js';
import { barcodeSvg } from './code128.js';
import { getProfitSummary, getProductPerformance, productPerformanceToCsv } from './reports.js';
import { ensureUnitsAndBatches, setProductUnits, upsertBatch, getExpiringBatches } from './units-batches.js';
import { ensureParties, upsertParty, checkCreditLimit, recordLedgerEntry, getPartyStatement } from './parties.js';
import { ensureWarehouses, createWarehouse, createTransfer, receiveTransfer, rejectTransfer, getWarehouseStock, setWarehouseStock } from './warehouses.js';
import { createBooks } from './books.js';
import { createCrm } from './crm.js';
import { createNotify } from './notify.js';
import { createOrders } from './orders.js';
import { actions, forecast, anomalies, ruleAnswer, snapshot, claudeAsk } from './insights.js';
import { licenseState, readKey } from './license.js';
import { resolve as resolvePerms, PERMS, ROLES, LEGACY_STAFF } from './permissions.js';
import { ensureAuditAndShifts, recordAudit, findOpenShift, openShift, closeShift, calculateShiftExpectedCash } from './audit-shifts.js';

import { mountSalesPurchasesRoutes } from './erp-sales-purchases.js';
import { mountAccountingRoutes } from './erp-accounting.js';
import { mountInventoryRoutes } from './erp-inventory.js';
import { mountPartiesRoutes } from './erp-parties.js';
import { mountExecutiveRoutes } from './erp-executive.js';
import { mountRestaurantRoutes } from './restaurant.js';
import { ensureSyncState, acceptSyncBatch, pullSyncEvents } from './sync-protocol.js';
import { createStore } from './store.js';
import { postJson, isSafePublicUrl } from './net-safety.js';
import { verifyWhatsAppSignature, extractWhatsAppEvents, normalizeWhatsAppRecipient, buildWhatsAppTextPayload } from './whatsapp.js';
export function defaultData(lang = 'ar') {
  return {
    version: 1,
    meta: { secret: crypto.randomBytes(32).toString('hex'), createdAt: new Date().toISOString() },
    admin: null,
    settings: {
      businessName: '', businessType: 'general', businessSize: 'single_large', salesModes: ['piece', 'weight', 'wholesale'], phone: '', address: '', lang, currency: lang === 'ar' ? 'جنيه' : 'USD', timezone: '',
      taxRate: 0, taxIncluded: true, // prices already include tax by default
      footer: lang === 'ar' ? 'شكراً لزيارتكم 🌟 الاستبدال خلال 14 يوم بالفاتورة.' : 'Thank you for shopping with us 🌟 Exchanges within 14 days with this receipt.',
      categories: lang === 'ar' ? ['عام'] : ['General'],
      units: lang === 'ar' ? ['قطعة', 'كيلو', 'علبة', 'كرتونة'] : ['piece', 'kg', 'box', 'carton'],
      nextSale: 1, staffPin: '', allowNegative: false,
      webhookUrl: '', // each sale is sent here (Raseed's order hook works)
      whatsappNumber: '', storefrontTitle: '', storefrontDescription: '', storefrontEnabled: true, storefrontShowStock: false, brandLogo: '', brandColor: '#0f766e',
      hookKey: crypto.randomBytes(12).toString('hex'), // /hooks/order: online orders from Dukkan reduce stock
    },
    products: [], // { id, name, sku, barcode, category, unit, price, cost, stock, minStock, active, createdAt }
    sales: [], // { id, no, items: [{ productId, name, qty, price, cost }], subtotal, discount, tax, total, method, paid, change, customer, by, at, refunded, refundedAt }
    moves: [], // { id, productId, type: sale|purchase|adjust|return|online, qty, cost, note, ref, by, at }
    processedOrders: [],
    auditLogs: [],
    shifts: [],
    warehouses: [],
    transfers: [],
    parties: [],
    ledgerEntries: [],
    batches: [],
    syncEvents: [], syncDevices: [], syncCursor: 0,
    whatsappMessages: [],
  };
}

const clean = (s, n = 200) => String(s ?? '').trim().slice(0, n);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const isUrl = (u) => isSafePublicUrl(u, { allowLocal: process.env.ALLOW_LOCAL_WEBHOOK === '1' || process.env.NODE_ENV !== 'production' });
export const normDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

export function createApp({ dataDir, setupToken = process.env.SETUP_TOKEN || '', env = process.env, fetchImpl = globalThis.fetch } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const store = createStore(dataDir, { backend: env.DUKKAN_STORAGE });
  const def = defaultData();
  const loaded = store.load();
  const data = loaded ? { ...def, ...loaded, settings: { ...def.settings, ...loaded.settings } } : def;
  const generateSku = (excludeId) => {
    let sku;
    do { sku = `DK-${crypto.randomUUID().replace(/-/g, '').toUpperCase()}`; }
    while (data.products.some((p) => p.id !== excludeId && String(p.sku || '').trim().toUpperCase() === sku));
    return sku;
  };
  let productSkusChanged = false;
  const usedSkus = new Set();
  for (const p of data.products) {
    let sku = clean(normDigits(p.sku), 40).toUpperCase();
    if (!sku || usedSkus.has(sku)) {
      sku = generateSku(p.id);
      productSkusChanged = true;
    } else if (p.sku !== sku) productSkusChanged = true;
    p.sku = sku;
    usedSkus.add(sku);
  }
  ensureSyncState(data);
  if (!Array.isArray(data.users)) data.users = [];
  if (!Array.isArray(data.whatsappMessages)) data.whatsappMessages = [];
  // Mount ERP route handlers once per application instance. They must run after
  // authentication but before the legacy API fallback can answer the request.
  const erpContext = { data, saveData: () => flush() };
  const erpHandlers = [
    mountSalesPurchasesRoutes(null, erpContext),
    mountAccountingRoutes(null, erpContext),
    mountInventoryRoutes(null, erpContext),
    mountPartiesRoutes(null, erpContext),
    mountExecutiveRoutes(null, erpContext),
    mountRestaurantRoutes(null, erpContext),
  ];
  let timer;
  const flush = () => { clearTimeout(timer); store.save(data); };
  const save = () => { clearTimeout(timer); timer = setTimeout(flush, 200); };
  if (productSkusChanged) console.info('Assigned unique codes to legacy products without one or with duplicate codes.');
  flush();

  const tz = () => data.settings.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: tz() }).format(new Date(iso));
  const today = () => dayOf(new Date().toISOString());
  const loginLimiter = new RateLimiter(10, 15 * 60_000); // failed sign-ins per client address
  const globalFailLimiter = new RateLimiter(120, 15 * 60_000); // failed sign-ins from everywhere (distributed guessing of short PINs)
  const hookLimiter = new RateLimiter(30, 15 * 60_000); // wrong /hooks/order keys per client address
  const trustProxy = env.TRUST_PROXY === 'true';
  const pinHash = () => (data.settings.staffPin ? crypto.createHash('sha256').update(data.settings.staffPin + data.meta.secret).digest('hex') : null);
  const userById = (id) => data.users.find((u) => u.id === id && u.active !== false);
  const rawHashFor = (uid) => (uid === 'owner' ? data.admin?.hash : uid === 'staff' ? pinHash() : userById(uid)?.pin?.hash || null);
  // Bumping meta.sessionEpoch invalidates every session cookie at once ("log out all devices").
  const hashFor = (uid) => { const h = rawHashFor(uid); const epoch = Number(data.meta.sessionEpoch) || 0; return h && epoch ? crypto.createHash('sha256').update(`${h}:${epoch}`).digest('hex') : h || null; };
  const actorInfo = (uid) => {
    if (uid === 'owner') return { name: 'owner', label: 'المالك', perms: Object.keys(PERMS) };
    if (uid === 'staff') return { name: 'staff', label: LEGACY_STAFF.label, perms: LEGACY_STAFF.perms };
    const u = userById(uid);
    return u ? { name: u.name, label: ROLES[u.role]?.label || 'موظف', perms: u.perms || [] } : null;
  };
  const whoIs = (req) => checkSession(data.meta.secret, parseCookies(req.headers.cookie).dukkan_session, hashFor);
  const newSession = (req, uid) => cookie(req, 'dukkan_session', createSession(data.meta.secret, hashFor(uid), uid), uid === 'owner' ? 30 * 86400 : 14 * 86400);

  const product = (id) => data.products.find((p) => p.id === id);
  const byCode = (code) => { const c = normDigits(code).trim(); return c ? data.products.find((p) => p.active !== false && (p.barcode === c || (p.sku || '').toLowerCase() === c.toLowerCase())) : null; };
  const low = (p) => p.active !== false && p.minStock > 0 && p.stock <= p.minStock;

  function move(p, type, qty, { cost = p.cost, note = '', ref = '', by = '' } = {}) {
    p.stock = round3(p.stock + qty);
    data.moves.push({ id: crypto.randomUUID(), productId: p.id, type, qty: round3(qty), cost: round2(cost), note: clean(note, 200), ref, by, at: new Date().toISOString() });
    if (data.moves.length > 200_000) data.moves.splice(0, 20_000);
  }

  function totalsFor(items, discount) {
    const s = data.settings;
    const subtotal = round2(items.reduce((x, i) => x + i.qty * i.price, 0));
    const disc = Math.min(subtotal, Math.max(0, round2(discount)));
    const rate = Number(s.taxRate) || 0;
    const base = subtotal - disc;
    const tax = round2(s.taxIncluded ? base - base / (1 + rate / 100) : (base * rate) / 100);
    const total = round2(s.taxIncluded ? base : base + tax);
    return { subtotal, discount: disc, tax, total };
  }

  const books = createBooks({ data, product, move, clean, normDigits, recordAudit, upsertBatch, save, dayOf, today, send, readJson });
  books.ensure();
  const crm = createCrm({ data, clean, normDigits, recordAudit, save, send, readJson, product, today });
  crm.ensure();
  const notify = createNotify({ data, save, books, fetchImpl, env });
  const orders = createOrders({ data, save, clean, recordAudit, send, readJson, product, sell, books, notify, totalsFor });
  orders.ensure();
  const notifyTimer = setInterval(() => notify.tick().catch((e) => console.error('notify tick failed', e.message)), 5 * 60 * 1000); notifyTimer.unref();
  const notifyBoot = setTimeout(() => notify.tick().catch(() => {}), 20000); notifyBoot.unref();

  function consumeBatchFEFO(data, { productId, qty, warehouseId = null } = {}) {
  const consumed = [];
  let remaining = Number(qty || 0);
  if (!data || !Array.isArray(data.batches) || remaining <= 0) return { consumed, remaining };
  const nowDay = today();
  const candidates = data.batches
    .filter((b) => {
      if (!b || b.productId !== productId) return false;
      if (warehouseId && b.warehouseId && b.warehouseId !== warehouseId) return false;
      const avail = Number(b.qty ?? b.remaining ?? b.stock ?? 0);
      if (!(avail > 0)) return false;
      if (b.expiryDate && String(b.expiryDate).slice(0, 10) < nowDay) return false;
      return true;
    })
    .sort((a, b) => String(a.expiryDate || '9999-12-31').localeCompare(String(b.expiryDate || '9999-12-31')));

  for (const b of candidates) {
    if (remaining <= 0) break;
    const key = 'qty' in b ? 'qty' : ('remaining' in b ? 'remaining' : 'stock');
    const avail = Number(b[key] || 0);
    const take = Math.min(avail, remaining);
    b[key] = round3(avail - take);
    remaining = round3(remaining - take);
    consumed.push({ batchId: b.id || b.batchNo || null, qty: take, expiryDate: b.expiryDate || null });
  }
  return { consumed, remaining };
}

// ----- loyalty points (customers earn points; points can be redeemed as a discount on a later sale) -----
const loyalty = () => ({ on: Boolean(data.settings.loyaltyOn), earnEvery: Math.max(1, Number(data.settings.loyaltyEarnEvery) || 10), pointValue: Math.max(0.01, Number(data.settings.loyaltyPointValue) || 0.5) });
function redeemFor(partyId, requested, payable) {
  const L = loyalty(); const party = partyId ? data.parties.find((x) => x.id === partyId) : null;
  const want = Math.floor(Number(normDigits(requested)) || 0);
  if (!L.on || !party || want <= 0) return { points: 0, value: 0 };
  const points = Math.max(0, Math.min(want, Math.floor(Number(party.points) || 0), Math.floor(Math.max(0, payable) / L.pointValue)));
  return { points, value: round2(points * L.pointValue) };
}
function sell(b, by, opts = {}) {
    const s = data.settings;
    const lines = [];
    const countRef = String(Date.now()); let countDiffValue = 0;
          for (const it of Array.isArray(b.items) ? b.items : []) {
      const p = product(it.productId);
      const qty = round3(normDigits(it.qty));
      if (!p || !(qty > 0)) return { error: 'Unknown product or quantity' };
      if (!s.allowNegative && p.stock < qty) return { error: `Not enough stock: ${p.name} (${p.stock})`, code: 'stock', productId: p.id };
      const price = it.price != null && (by === 'owner' || opts.trustedPrices) ? Math.max(0, round2(it.price)) : p.price;
      lines.push({ productId: p.id, name: p.name, qty, price, cost: p.cost });
    }
    if (!lines.length) return { error: 'The cart is empty' };
    const baseDisc = round2(normDigits(b.discount));
    const rp = redeemFor(b.partyId, b.redeemPoints, totalsFor(lines, 0).subtotal - baseDisc);
    const t = totalsFor(lines, baseDisc + rp.value);
    let prep;
    try { prep = books.prepareSale(b, t.total, by); } catch (e) { return { error: e.message, code: e.code || 'sale' }; }
    const method = prep.method;
    const paid = method === 'cash' ? Math.max(t.total, round2(b.paid ?? t.total)) : method === 'credit' ? prep.paid : t.total;
    const partyRec = prep.partyId ? data.parties.find((x) => x.id === prep.partyId) : null;
    const sale = { id: crypto.randomUUID(), no: s.nextSale++, items: lines, ...t, method, paid, change: method === 'cash' ? round2(paid - t.total) : 0, creditAmount: prep.creditAmount, partyId: prep.partyId, customer: partyRec ? partyRec.name : clean(b.customer, 80), by, at: new Date().toISOString(), refunded: false, refundedAt: null, ...(opts.channel ? { channel: opts.channel } : {}), ...(opts.orderNo ? { orderNo: opts.orderNo } : {}) };
    const batchAllocations = [];
    for (const l of lines) {
      move(product(l.productId), 'sale', -l.qty, { cost: l.cost, ref: String(sale.no), by });
      const fefo = consumeBatchFEFO(data, { productId: l.productId, qty: l.qty, warehouseId: b.warehouseId || null });
      if (fefo.consumed?.length) batchAllocations.push({ productId: l.productId, consumed: fefo.consumed });
    }
    const openShiftNow = findOpenShift(data, by);
    if (batchAllocations.length) sale.batches = batchAllocations;
    if (openShiftNow) sale.shiftId = openShiftNow.id;
    recordAudit(data, { action: 'sale.create', entity: 'sale', entityId: sale.id, actor: by, after: { no: sale.no, total: sale.total, method: sale.method, shiftId: sale.shiftId || null, itemsCount: lines.length } });
    const L = loyalty();
    if (L.on && sale.partyId) {
      const party = data.parties.find((x) => x.id === sale.partyId);
      if (party) { const earned = Math.floor(sale.total / L.earnEvery); party.points = Math.max(0, (Math.floor(Number(party.points) || 0)) - rp.points + earned); sale.pointsEarned = earned; sale.pointsRedeemed = rp.points; sale.pointsValue = rp.value; }
    }
    data.sales.push(sale);
    books.postSale(sale, by);
    save();
    if (s.webhookUrl) postJson(s.webhookUrl, { event: 'order.paid', order: { no: `POS-${sale.no}`, total: sale.total, customer: { name: sale.customer }, items: lines.map((l) => ({ name: l.name, price: l.price, qty: l.qty })) } }, { allowLocal: process.env.ALLOW_LOCAL_WEBHOOK === '1' || process.env.NODE_ENV !== 'production' }).catch(() => {});
    return { sale };
  }

  function report(from, to) {
    const sales = data.sales.filter((x) => !x.refunded && dayOf(x.at) >= from && dayOf(x.at) <= to);
    const revenue = round2(sales.reduce((s, x) => s + x.total, 0));
    const cogs = round2(sales.reduce((s, x) => s + x.items.reduce((a, i) => a + i.qty * i.cost, 0), 0));
    const byProduct = {};
    for (const x of sales) for (const i of x.items) { byProduct[i.productId] ||= { name: i.name, qty: 0, revenue: 0, profit: 0 }; const r = byProduct[i.productId]; r.qty = round3(r.qty + i.qty); r.revenue = round2(r.revenue + i.qty * i.price); r.profit = round2(r.profit + i.qty * (i.price - i.cost)); }
    const byCat = {};
    for (const x of sales) for (const i of x.items) { const c = product(i.productId)?.category || '—'; byCat[c] = round2((byCat[c] || 0) + i.qty * i.price); }
    const byMethod = {};
    for (const x of sales) byMethod[x.method] = round2((byMethod[x.method] || 0) + x.total);
    const hours = Array.from({ length: 24 }, () => 0);
    for (const x of sales) hours[Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz(), hour: '2-digit', hourCycle: 'h23' }).format(new Date(x.at)))] += x.total;
    return {
      from, to, count: sales.length, revenue, cogs, profit: round2(revenue - cogs), avgTicket: sales.length ? round2(revenue / sales.length) : 0,
      discounts: round2(sales.reduce((s, x) => s + x.discount, 0)), tax: round2(sales.reduce((s, x) => s + x.tax, 0)),
      top: Object.values(byProduct).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
      byCategory: Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k, v })),
      byMethod: Object.entries(byMethod).map(([k, v]) => ({ k, v })),
      hours: hours.map(round2),
      refunds: data.sales.filter((x) => x.refunded && x.refundedAt && dayOf(x.refundedAt) >= from && dayOf(x.refundedAt) <= to).length,
    };
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    // HEAD is answered like GET (Node drops the body); uptime monitors and curl -I rely on it.
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (p === '/health') return send(res, 200, { ok: true, version: VERSION, storage: store.kind });
    // Meta WhatsApp Cloud API webhook verification and signed event intake.
    if (p === '/webhooks/whatsapp' && method === 'GET') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');
      if (mode === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN && token === env.WHATSAPP_VERIFY_TOKEN && challenge) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }); return res.end(challenge);
      }
      return send(res, 403, { error: 'Webhook verification failed' });
    }
    if (p === '/webhooks/whatsapp' && method === 'POST') {
      if (!env.META_APP_SECRET) return send(res, 503, { error: 'WhatsApp webhook is not configured: META_APP_SECRET is missing' });
      const raw = await readBody(req, 1024 * 1024);
      if (!verifyWhatsAppSignature(raw, req.headers['x-hub-signature-256'], env.META_APP_SECRET)) return send(res, 401, { error: 'Invalid webhook signature' });
      let payload; try { payload = JSON.parse(raw.toString('utf8')); } catch { return send(res, 400, { error: 'Invalid JSON' }); }
      for (const event of extractWhatsAppEvents(payload)) {
        if (event.direction === 'status') {
          const prior = data.whatsappMessages.find((m) => m.id === event.id && m.direction === 'outbound');
          if (prior) { prior.status = event.status; prior.statusAt = event.timestamp ? new Date(event.timestamp * 1000).toISOString() : new Date().toISOString(); }
          continue;
        }
        if (!event.id || data.whatsappMessages.some((m) => m.id === event.id)) continue;
        data.whatsappMessages.push(event);
        try { orders.ingestMessage(event); } catch (e) { console.error('order ingest failed', e.message); }
      }
      if (data.whatsappMessages.length > 10000) data.whatsappMessages.splice(0, data.whatsappMessages.length - 10000);
      save(); return send(res, 200, { ok: true });
    }
    if (p === '/api/public/catalog' && method === 'GET') {
      const phone = String(data.settings.whatsappNumber || data.settings.phone || '').replace(/[^0-9]/g, '');
      const products = data.settings.storefrontEnabled === false ? [] : data.products.filter(x => x.active !== false && x.public !== false).map(x => ({ id:x.id, name:x.name, sku:x.sku, category:x.category, unit:x.unit, price:x.price, stock: data.settings.storefrontShowStock ? x.stock : undefined, description:x.description || '', imageUrl:x.imageUrl || '' }));
      return send(res, 200, { businessName:data.settings.businessName || 'متجري', brandLogo:data.settings.brandLogo || '', brandColor:/^#[0-9a-fA-F]{6}$/.test(data.settings.brandColor || '') ? data.settings.brandColor : '#0f766e', title:data.settings.storefrontTitle || 'منتجاتنا', description:data.settings.storefrontDescription || 'تصفح المنتجات واطلب مباشرة عبر واتساب', currency:data.settings.currency || 'جنيه', phone, products });
    }
    if (method === 'GET') {
      if (p === '/store' || p === '/store/') return serveStatic(res, 'store.html');
      if (p === '/inbox' || p === '/inbox/') return serveStatic(res, 'inbox.html');
      if (p === '/' || p === '/index.html') return serveStatic(res, 'index.html');
      if (/^\/[\w.-]+\.(js|css|svg|png|ico|json|webmanifest)$/.test(p)) return serveStatic(res, p.slice(1));
      if (/^\/icons\/[\w.-]+\.(png|svg)$/.test(p)) return serveStatic(res, p.slice(1));
    }

    // Online orders (Dukkan, Wakeel) take items out of stock, matched by SKU, barcode or exact name.
    if (p === '/hooks/order' && method === 'POST') {
      const hookIp = clientIp(req, trustProxy);
      if (hookLimiter.blocked(hookIp)) return send(res, 429, { error: 'Too many attempts' });
      const key = Buffer.from(String(req.headers['x-hook-key'] || url.searchParams.get('key') || ''));
      const want = Buffer.from(data.settings.hookKey);
      if (key.length !== want.length || !crypto.timingSafeEqual(key, want)) { hookLimiter.record(hookIp); return send(res, 403, { error: 'bad_key' }); }
      const body = await readJson(req);
      if (body.event && !/order/.test(body.event)) return send(res, 200, { updated: 0, reason: 'not_an_order' });
      const o = body.request || body.order || body;
      const ref = String(o.id || o.no || o.reference || '');
      if (ref && data.processedOrders.includes(ref)) return send(res, 200, { updated: 0, reason: 'duplicate' });
      let n = 0;
      const missing = [];
      const onlineLines = [];
      for (const it of Array.isArray(o.items) ? o.items : []) {
        const name = String(it.name || '').trim();
        const pr = byCode(it.sku || it.barcode || '') || data.products.find((x) => x.active !== false && x.name === name);
        const qty = Number(it.quantity ?? it.qty) || 1;
        if (!pr) { missing.push(name); continue; }
        move(pr, 'online', -qty, { ref: `#${ref}`, by: 'hook' });
        const unit = Number(it.price ?? it.unitPrice);
        onlineLines.push({ productId: pr.id, name: pr.name, qty, price: Number.isFinite(unit) && unit >= 0 ? round2(unit) : pr.price, cost: pr.cost });
        n += 1;
      }
      if (onlineLines.length) {
        const t = totalsFor(onlineLines, 0);
        const sale = { id: crypto.randomUUID(), no: data.settings.nextSale++, items: onlineLines, ...t, method: 'wallet', paid: t.total, change: 0, creditAmount: 0, partyId: null, customer: clean(o.customer?.name || '', 80), by: 'online', channel: 'online', at: new Date().toISOString(), refunded: false, refundedAt: null };
        data.sales.push(sale);
        books.postSale(sale, 'online');
      }
      if (ref) { data.processedOrders.push(ref); if (data.processedOrders.length > 5000) data.processedOrders.splice(0, 1000); }
      save();
      return send(res, 200, { updated: n, missing });
    }

    if (p === '/api/session' && method === 'GET') { const who = whoIs(req); return send(res, 200, { needsSetup: !data.admin, authed: Boolean(who), role: who === 'owner' ? 'owner' : who ? 'staff' : null, me: who ? { name: actorInfo(who)?.name, label: actorInfo(who)?.label, perms: actorInfo(who)?.perms } : null, staffEnabled: Boolean(data.settings.staffPin), setupTokenRequired: Boolean(setupToken), version: VERSION, demo: null }); }
    if (p === '/api/setup' && method === 'POST') {
      if (data.admin) return send(res, 409, { error: 'Already set up' });
      const b = await readJson(req);
      if (setupToken) {
        const ip = clientIp(req, trustProxy);
        if (loginLimiter.blocked(ip)) return send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
        const given = Buffer.from(String(b.setupToken || ''));
        const want = Buffer.from(setupToken);
        if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) { loginLimiter.record(ip); return send(res, 403, { error: 'Wrong setup token' }); }
      }
      if (String(b.password || '').length < 8) return send(res, 400, { error: 'Password must be at least 8 characters' });
      const lang = b.lang === 'en' ? 'en' : 'ar';
      const allowedTypes = ['general','spice_shop','mini_market','supermarket','hypermarket','wholesale','retail_wholesale','restaurant','cafe'];
      const businessType = allowedTypes.includes(String(b.businessType || '')) ? String(b.businessType) : 'general';
      const businessSize = ['single_small','single_medium','single_large'].includes(String(b.businessSize || '')) ? String(b.businessSize) : 'single_large';
      const allowedModes = ['piece','weight','volume','wholesale','retail','dine_in','takeaway','delivery'];
      const salesModes = Array.isArray(b.salesModes) ? [...new Set(b.salesModes.filter((x) => allowedModes.includes(x)))] : ['piece','weight','wholesale'];
      const profileDefaults = {
        spice_shop: { categories: ['بهارات','أعشاب','حبوب وبقول','مكسرات','زيوت','عطارة متنوعة'], units: ['جرام','كيلو','نصف كيلو','ربع كيلو','عبوة','قطعة'] },
        mini_market: { categories: ['بقالة','مشروبات','ألبان','منظفات','سناكس','معلبات'], units: ['قطعة','عبوة','كرتونة','كيلو','لتر'] },
        supermarket: { categories: ['بقالة','خضروات وفاكهة','لحوم ودواجن','ألبان','مجمدات','منظفات','مشروبات','عناية شخصية'], units: ['قطعة','عبوة','كرتونة','كيلو','جرام','لتر'] },
        hypermarket: { categories: ['مواد غذائية','خضروات وفاكهة','لحوم','أجهزة','ملابس','منزل','منظفات','عناية شخصية'], units: ['قطعة','عبوة','كرتونة','كيلو','جرام','لتر','متر'] },
        wholesale: { categories: ['جملة مواد غذائية','توزيع','مخزون','عبوات'], units: ['قطعة','دستة','كرتونة','شوال','كيلو','طن'] },
        retail_wholesale: { categories: ['قطاعي','جملة','مواد غذائية','متنوع'], units: ['قطعة','دستة','كرتونة','كيلو','جرام','لتر'] },
        restaurant: { categories: ['وجبات','مقبلات','مشروبات','حلويات','إضافات'], units: ['طبق','وجبة','قطعة','كوب','لتر','جرام'] },
        cafe: { categories: ['قهوة','مشروبات ساخنة','مشروبات باردة','حلويات','مخبوزات','إضافات'], units: ['كوب','حجم صغير','حجم وسط','حجم كبير','قطعة','جرام'] },
      };
      const defaults = profileDefaults[businessType] || { categories: defaultData(lang).settings.categories, units: defaultData(lang).settings.units };
      Object.assign(data.settings, defaultData(lang).settings, { hookKey: data.settings.hookKey, businessName: clean(b.businessName, 80), timezone: clean(b.timezone, 60), businessType, businessSize, salesModes, categories: defaults.categories, units: defaults.units });
      data.admin = hashPassword(String(b.password));
      flush();
      return send(res, 200, { ok: true }, { 'set-cookie': newSession(req, 'owner') });
    }
    if (p === '/api/login' && method === 'POST') {
      const ip = clientIp(req, trustProxy);
      if (loginLimiter.blocked(ip) || globalFailLimiter.blocked('all')) return send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
      const b = await readJson(req);
      const pw = String(b.password || '');
      if (verifyPassword(pw, data.admin)) return send(res, 200, { ok: true, role: 'owner' }, { 'set-cookie': newSession(req, 'owner') });
      const pin = data.settings.staffPin;
      if (pin && pw.length === pin.length && crypto.timingSafeEqual(Buffer.from(pw), Buffer.from(pin))) return send(res, 200, { ok: true, role: 'staff' }, { 'set-cookie': newSession(req, 'staff') });
      for (const u of data.users) {
        if (u.active !== false && /^\d{4,8}$/.test(pw) && verifyPassword(pw, u.pin)) return send(res, 200, { ok: true, role: 'staff' }, { 'set-cookie': newSession(req, u.id) });
      }
      loginLimiter.record(ip); globalFailLimiter.record('all');
      return send(res, 401, { error: 'Wrong password' });
    }
    if (p === '/api/logout' && method === 'POST') return send(res, 200, { ok: true }, { 'set-cookie': cookie(req, 'dukkan_session', '', 0) });
    // Cross-site request forgery: cookies are SameSite=Lax and mutations need a JSON body, and on top of
    // that a browser request that names a different origin is refused. Requests without an Origin header
    // (curl, scripts, the cashier app's own fetches on older browsers) are unaffected.
    if (p.startsWith('/api/') && method !== 'GET' && method !== 'HEAD' && req.headers.origin) {
      let sameOrigin = false;
      try { sameOrigin = new URL(req.headers.origin).host === String(req.headers['x-forwarded-host'] || req.headers.host || ''); } catch { /* malformed origin */ }
      if (!sameOrigin) return send(res, 403, { error: 'Cross-origin request refused' });
    }
    if (p.startsWith('/api/')) {
      const uid = whoIs(req);
      if (!uid) return send(res, 401, { error: 'Not signed in' });
      const info = actorInfo(uid);
      req.actor = info.name; req.perms = info.perms; req.isOwner = uid === 'owner';
      const rv = resolvePerms(info.perms, uid === 'owner', method, p);
      if (rv.denied) return send(res, 403, { error: 'مش مسموح لك بالعملية دي. اطلب الصلاحية من المالك.' });
      const who = rv.who;
      if (method !== 'GET' && !/^\/api\/(license|restore|backup)/.test(p) && licenseState(data).status === 'expired') return send(res, 402, { error: 'انتهت فترة الترخيص. فعّل نسخة من «النظام» عشان تكمل البيع. بياناتك محفوظة ولسه تقدر تشوفها وتنزّل نسخة احتياطية.' });
      if (method === 'GET' && p === '/api/barcode.svg') {
        const svg = barcodeSvg(url.searchParams.get('code') || '');
        return svg ? send(res, 200, svg, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=86400' }) : send(res, 400, 'Use letters and digits');
      }
      if (p === '/api/products/import' && method === 'POST') {
        if (who !== 'owner') return send(res, 403, { error: 'Only the owner can do this' });
        return importCsv(req, res, who);
      }
      if (method !== 'GET' && !(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { error: 'Send JSON' });
      if (p === '/api/whatsapp/messages' && method === 'GET') {
        if (who !== 'owner') return send(res, 403, { error: 'Owner access required' });
        const messages = [...data.whatsappMessages].sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
        return send(res, 200, { messages, configured: Boolean(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.META_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN) });
      }
      if (p === '/api/whatsapp/send' && method === 'POST') {
        if (who !== 'owner') return send(res, 403, { error: 'Owner access required' });
        if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_GRAPH_API_VERSION) return send(res, 503, { error: 'اضبط WHATSAPP_ACCESS_TOKEN وWHATSAPP_PHONE_NUMBER_ID وWHATSAPP_GRAPH_API_VERSION على الخادم أولاً.' });
        const body = await readJson(req);
        const to = normalizeWhatsAppRecipient(body.to);
        const text = String(body.text || '').trim();
        if (!to) return send(res, 400, { error: 'رقم العميل غير صحيح. استخدم الصيغة الدولية بدون +.' });
        if (!text || text.length > 4096) return send(res, 400, { error: 'الرسالة مطلوبة وبحد أقصى 4096 حرفًا.' });
        const endpoint = `https://graph.facebook.com/${encodeURIComponent(env.WHATSAPP_GRAPH_API_VERSION)}/${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID)}/messages`;
        const response = await fetch(endpoint, { method: 'POST', headers: { authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(buildWhatsAppTextPayload(to, text)), signal: AbortSignal.timeout(15000) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) return send(res, 502, { error: 'تعذر إرسال رسالة واتساب من Meta.', details: result.error?.message || `HTTP ${response.status}` });
        const messageId = result.messages?.[0]?.id || crypto.randomUUID();
        data.whatsappMessages.push({ id: messageId, to, text, direction: 'outbound', status: 'accepted', createdAt: new Date().toISOString() });
        save(); return send(res, 200, { ok: true, messageId, status: 'accepted' });
      }
      // Sync transport is deliberately owner-only until branch/device scopes and domain
      // conflict resolution are migrated to the transactional PostgreSQL service.
      if (p.startsWith('/api/sync/')) {
        if (who !== 'owner') return send(res, 403, { error: 'مزامنة الإدارة متاحة للمالك فقط في هذه المرحلة.' });
        if (p === '/api/sync/push' && method === 'POST') {
          const body = await readJson(req);
          const result = acceptSyncBatch(data, body.deviceId, body.events);
          if (result.status === 200) save();
          return send(res, result.status, result);
        }
        if (p === '/api/sync/pull' && method === 'GET') {
          const result = pullSyncEvents(data, url.searchParams.get('after') ?? '0', url.searchParams.get('limit') ?? '100');
          return send(res, result.status, result);
        }
        if (p === '/api/sync/status' && method === 'GET') {
          return send(res, 200, { ok: true, cursor: data.syncCursor, queued: data.syncEvents.filter((e) => e.status === 'pending_review').length, devices: data.syncDevices.length, mode: 'transport-only' });
        }
        return send(res, 404, { error: 'مسار المزامنة غير موجود.' });
      }
      if (p.startsWith('/api/erp/')) {
        // Until granular ERP permissions are configured, keep accounting and
        // enterprise administration endpoints owner-only. POS staff continue
        // to use the legacy cashier endpoints with their existing permissions.
        // The restaurant module checks its own finer-grained permissions (waiter / kitchen roles).
        if (who !== 'owner' && !p.startsWith('/api/erp/restaurant')) return send(res, 403, { error: 'Owner access required' });
        for (const handleErp of erpHandlers) {
          if (await handleErp(req, res)) return;
        }
      }
      return api(req, res, url, p, method, who);
    }
    return send(res, 404, 'Not found');
  }


  const pinProblem = (pin, selfId = null) => {
    if (!/^\d{4,8}$/.test(pin)) return 'الرقم السري لازم يكون من 4 لـ 8 أرقام';
    if (verifyPassword(pin, data.admin) || (data.settings.staffPin && data.settings.staffPin === pin)) return 'الرقم ده مستخدم، اختار رقم تاني';
    if (data.users.some((u) => u.id !== selfId && u.active !== false && verifyPassword(pin, u.pin))) return 'الرقم ده مستخدم عند موظف تاني';
    return null;
  };
  const backupDirPath = () => path.join(dataDir, 'backups');
  function writeBackup(kind) {
    fs.mkdirSync(backupDirPath(), { recursive: true });
    const name = `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    fs.writeFileSync(path.join(backupDirPath(), name), JSON.stringify(data));
    const autos = fs.readdirSync(backupDirPath()).filter((f) => f.startsWith(`${kind}-`)).sort();
    while (autos.length > (kind === 'auto' ? 14 : 20)) fs.unlinkSync(path.join(backupDirPath(), autos.shift()));
    return name;
  }
  const autoBackup = () => { try { if (data.admin) { const last = fs.existsSync(backupDirPath()) ? fs.readdirSync(backupDirPath()).filter((f) => f.startsWith('auto-')).sort().pop() : null; if (!last || Date.now() - fs.statSync(path.join(backupDirPath(), last)).mtimeMs > 864e5) writeBackup('auto'); } } catch (e) { console.error('auto backup failed', e.message); } };
  setTimeout(autoBackup, 3000).unref();
  setInterval(autoBackup, 6 * 3600e3).unref();

  async function importCsv(req, res, who) {
    // Columns (by header name, Arabic or English): name, barcode, sku, category, unit, price, cost, stock, min
    const rows = parseCsv((await readBody(req, 5 * 1024 * 1024)).toString('utf8').replace(/^﻿/, ''));
    if (rows.length < 2) return send(res, 400, { error: 'The file needs a header row and at least one product' });
    const alias = { name: ['name', 'الاسم', 'المنتج', 'الصنف'], barcode: ['barcode', 'الباركود'], sku: ['sku', 'code', 'الكود'], category: ['category', 'القسم', 'الفئة'], unit: ['unit', 'الوحدة'], price: ['price', 'السعر', 'سعر البيع'], cost: ['cost', 'التكلفة', 'سعر الشراء'], stock: ['stock', 'qty', 'quantity', 'الكمية', 'الرصيد'], min: ['min', 'minstock', 'الحد الأدنى'] };
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = Object.fromEntries(Object.entries(alias).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
    if (col.name < 0) return send(res, 400, { error: 'No name column' });
    let created = 0, updated = 0;
    const errors = [];
    for (const [index, r] of rows.slice(1).entries()) {
      const v = (k) => (col[k] >= 0 ? normDigits(r[col[k]] ?? '').trim() : '');
      const name = clean(r[col.name], 120);
      if (!name) continue;
      const sku = clean(v('sku'), 40).toUpperCase();
      let pr = (v('barcode') && data.products.find((x) => x.barcode === v('barcode'))) || (sku && data.products.find((x) => String(x.sku || '').trim().toUpperCase() === sku)) || data.products.find((x) => x.name === name);
      const fields = { name, barcode: v('barcode'), sku: v('sku'), category: v('category'), unit: v('unit'), price: v('price'), cost: v('cost'), minStock: v('min') };
      const isNew = !pr;
      if (!pr) pr = newProduct();
      const error = applyProduct(pr, Object.fromEntries(Object.entries(fields).filter(([, x]) => x !== '')));
      if (error) { errors.push(`Row ${index + 2}: ${error}`); continue; }
      if (isNew) { data.products.push(pr); created++; } else updated++;
      if (v('stock') !== '') { const target = round3(v('stock')); if (target !== pr.stock) { const diff = round3(target - pr.stock); const wasEmpty = pr.stock === 0; move(pr, 'adjust', diff, { note: 'CSV import', by: req.actor }); if (wasEmpty && diff > 0) books.postOpeningStock(pr, diff, req.actor); else books.postStockCount('csv-' + pr.id + '-' + Date.now(), diff * pr.cost, req.actor); } }
    }
    save();
    return send(res, errors.length ? 400 : 200, { created, updated, ...(errors.length ? { errors } : {}) });
  }

  const newProduct = () => ({ id: crypto.randomUUID(), name: '', sku: generateSku(), barcode: '', category: data.settings.categories[0] || '', unit: data.settings.units[0] || '', price: 0, cost: 0, stock: 0, minStock: 0, active: true, createdAt: new Date().toISOString() });
  function applyProduct(pr, b) {
    const updated = { ...pr };
    const addToSettings = [];
    if (typeof b.name === 'string') updated.name = clean(b.name, 120);
    if (b.sku !== undefined) updated.sku = clean(normDigits(b.sku), 40).toUpperCase() || generateSku(pr.id);
    if (b.barcode !== undefined) updated.barcode = clean(normDigits(b.barcode), 40);
    for (const k of ['category', 'unit']) if (typeof b[k] === 'string' && b[k].trim()) { updated[k] = clean(b[k], 40); addToSettings.push(k); }
    for (const k of ['price', 'cost']) if (b[k] != null && b[k] !== '') updated[k] = Math.max(0, round2(normDigits(b[k])));
    if (b.minStock != null && b.minStock !== '') updated.minStock = Math.max(0, round3(normDigits(b.minStock)));
    if (typeof b.active === 'boolean') updated.active = b.active;
    if (typeof b.public === 'boolean') updated.public = b.public;
    if (typeof b.description === 'string') updated.description = clean(b.description, 500);
    if (typeof b.imageUrl === 'string') updated.imageUrl = clean(b.imageUrl, 1000);
    if (!updated.name) return 'Product name is required';
    if (data.products.some((x) => x.id !== updated.id && String(x.sku || '').trim().toUpperCase() === updated.sku)) return 'Another product has this code';
    if (updated.barcode && data.products.some((x) => x.id !== updated.id && x.barcode === updated.barcode)) return 'Another product has this barcode';
    Object.assign(pr, updated);
    for (const k of addToSettings) { const list = k === 'category' ? data.settings.categories : data.settings.units; if (!list.includes(pr[k])) list.push(pr[k]); }
    return null;
  }

  async function api(req, res, url, p, method, who) {
    const s = data.settings;
    const owner = who === 'owner';
    const ownerOnly = () => send(res, 403, { error: 'Only the owner can do this' });
    let m;
    if (p.startsWith('/api/crm/')) return crm.handle(req, res, url, p, method, who);
    if (p === '/api/orders' || p.startsWith('/api/orders/')) return orders.handle(req, res, url, p, method, who);
    if (p.startsWith('/api/books/')) return books.handle(req, res, url, p, method, who);

    // ---- employees, backup and license (owner only)
    const backupDir = backupDirPath();
    const listBackups = () => (fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => ({ file: f, size: fs.statSync(path.join(backupDir, f)).size, at: fs.statSync(path.join(backupDir, f)).mtime.toISOString() })) : []);
    const publicUser = (u) => ({ id: u.id, name: u.name, role: u.role, roleLabel: ROLES[u.role]?.label || 'مخصص', perms: u.perms, active: u.active !== false, createdAt: u.createdAt });
    if (p === '/api/license' && method === 'GET') return send(res, 200, { license: licenseState(data), perms: undefined });
    if (p === '/api/license/activate' && method === 'POST') {
      if (!owner) return ownerOnly();
      const b = await readJson(req); const k = readKey(b.key);
      if (!k) return send(res, 400, { error: 'كود التفعيل غلط. اتأكد إنك نسخته كامل.' });
      data.license = { key: String(b.key).trim(), activatedAt: new Date().toISOString() };
      if (licenseState(data).status === 'expired') { delete data.license; return send(res, 400, { error: 'كود التفعيل ده منتهي.' }); }
      recordAudit(data, { action: 'license.activate', entity: 'license', entityId: k.id, actor: req.actor, after: { customer: k.customer, plan: k.plan } });
      save(); return send(res, 200, { license: licenseState(data) });
    }
    if (p === '/api/users' && method === 'GET') { if (!owner) return ownerOnly(); return send(res, 200, { users: data.users.map(publicUser), perms: PERMS, roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v])) }); }
    if (p === '/api/users' && method === 'POST') {
      if (!owner) return ownerOnly();
      const b = await readJson(req); const name = clean(b.name, 40); const pin = String(normDigits(b.pin || ''));
      if (name.length < 2 || ['owner', 'staff'].includes(name.toLowerCase())) return send(res, 400, { error: 'اكتب اسم الموظف (حرفين على الأقل)' });
      if (data.users.some((u) => u.name === name)) return send(res, 409, { error: 'فيه موظف بنفس الاسم' });
      const err = pinProblem(pin); if (err) return send(res, 400, { error: err });
      const role = ROLES[b.role] ? b.role : 'cashier';
      const perms = Array.isArray(b.perms) ? b.perms.filter((x) => PERMS[x]) : ROLES[role].perms;
      const u = { id: crypto.randomUUID(), name, role, perms, pin: hashPassword(pin), active: true, createdAt: new Date().toISOString() };
      data.users.push(u); recordAudit(data, { action: 'user.create', entity: 'user', entityId: u.id, actor: req.actor, after: { name, role, perms } }); save();
      return send(res, 201, { user: publicUser(u) });
    }
    if ((m = p.match(/^\/api\/users\/([\w-]+)$/)) && (method === 'PUT' || method === 'DELETE')) {
      if (!owner) return ownerOnly();
      const u = data.users.find((x) => x.id === m[1]); if (!u) return send(res, 404, { error: 'مش موجود' });
      if (method === 'DELETE') { u.active = false; recordAudit(data, { action: 'user.disable', entity: 'user', entityId: u.id, actor: req.actor, after: { name: u.name } }); save(); return send(res, 200, { user: publicUser(u) }); }
      const b = await readJson(req);
      if (b.name !== undefined) { const name = clean(b.name, 40); if (name.length < 2 || data.users.some((x) => x.id !== u.id && x.name === name) || ['owner', 'staff'].includes(name.toLowerCase())) return send(res, 400, { error: 'الاسم غير صالح أو مكرر' }); u.name = name; }
      if (b.role !== undefined && ROLES[b.role]) { u.role = b.role; if (!Array.isArray(b.perms)) u.perms = ROLES[b.role].perms; }
      if (Array.isArray(b.perms)) u.perms = b.perms.filter((x) => PERMS[x]);
      if (b.active !== undefined) u.active = Boolean(b.active);
      if (b.pin) { const pin = String(normDigits(b.pin)); const err = pinProblem(pin, u.id); if (err) return send(res, 400, { error: err }); u.pin = hashPassword(pin); }
      recordAudit(data, { action: 'user.update', entity: 'user', entityId: u.id, actor: req.actor, after: { name: u.name, role: u.role, perms: u.perms, active: u.active } }); save();
      return send(res, 200, { user: publicUser(u) });
    }
    if (p === '/api/backup' && method === 'GET') {
      if (!owner) return ownerOnly(); flush();
      return send(res, 200, JSON.stringify(data), { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="dukkan-backup-${today()}.json"` });
    }
    if (p === '/api/backup.db' && method === 'GET') {
      if (!owner) return ownerOnly();
      if (store.kind !== 'sqlite') return send(res, 404, { error: 'Not available: this installation uses the JSON store' });
      flush();
      const tmpFile = path.join(dataDir, `.snapshot-${crypto.randomUUID()}.db`);
      try {
        store.snapshotTo(tmpFile);
        return send(res, 200, fs.readFileSync(tmpFile), { 'content-type': 'application/vnd.sqlite3', 'content-disposition': `attachment; filename="dukkan-backup-${today()}.db"` });
      } finally { fs.rmSync(tmpFile, { force: true }); }
    }
    if (p === '/api/backups' && method === 'GET') { if (!owner) return ownerOnly(); return send(res, 200, { backups: listBackups() }); }
    if (p === '/api/backups' && method === 'POST') { if (!owner) return ownerOnly(); const f = writeBackup('manual'); return send(res, 201, { file: f, backups: listBackups() }); }
    if (p === '/api/restore' && method === 'POST') {
      if (!owner) return ownerOnly();
      const b = await readJson(req);
      let snap = b.data;
      if (b.file) { const f = path.basename(String(b.file)); const fp = path.join(backupDir, f); if (!f.endsWith('.json') || !fs.existsSync(fp)) return send(res, 404, { error: 'النسخة مش موجودة' }); snap = JSON.parse(fs.readFileSync(fp, 'utf8')); }
      if (!snap || typeof snap !== 'object' || !snap.admin || !snap.meta?.secret || !Array.isArray(snap.products) || !Array.isArray(snap.sales)) return send(res, 400, { error: 'الملف ده مش نسخة احتياطية صالحة من دكان' });
      writeBackup('before-restore');
      for (const k of Object.keys(data)) delete data[k];
      Object.assign(data, snap);
      if (!Array.isArray(data.users)) data.users = [];
      ensureSyncState(data); ensureAuditAndShifts(data); books.ensure(); flush();
      return send(res, 200, { ok: true, products: data.products.length, sales: data.sales.length, relogin: true });
    }


    // ---- notifications, insights and AI (owner only)
    if (p.startsWith('/api/notify') || p.startsWith('/api/insights') || p.startsWith('/api/ai/')) {
      if (!owner) return ownerOnly();
      if (p === '/api/notify/settings' && method === 'GET') return send(res, 200, { settings: notify.publicSettings() });
      if (p === '/api/notify/settings' && method === 'PUT') { notify.updateSettings(await readJson(req)); save(); return send(res, 200, { settings: notify.publicSettings() }); }
      if (p === '/api/notify/inbox' && method === 'GET') return send(res, 200, { inbox: notify.inbox().slice(0, 100), pending: notify.inbox().filter((n) => n.status !== 'sent' && !n.done).length });
      if ((m = p.match(/^\/api\/notify\/inbox\/([\w-]+)\/done$/)) && method === 'POST') { const n = notify.inbox().find((x) => x.id === m[1]); if (n) { n.done = true; save(); } return send(res, 200, { ok: true }); }
      if (p === '/api/notify/test' && method === 'POST') { const n = await notify.push('test', 'رسالة تجربة', 'لو وصلتك الرسالة دي يبقى التنبيهات شغالة ✓'); return send(res, 200, { notification: n, apiReady: notify.apiReady() }); }
      if (p === '/api/notify/report' && method === 'POST') { const b = await readJson(req); const n = await notify.sendReport(['daily', 'weekly', 'monthly'].includes(b.kind) ? b.kind : 'weekly'); return send(res, 200, { notification: n }); }
      if (p === '/api/insights' && method === 'GET') return send(res, 200, { forecast: forecast(data).slice(0, 30), anomalies: anomalies(data), actions: actions(data) });
      if (p === '/api/ai/ask' && method === 'POST') {
        const b = await readJson(req); const q = clean(b.question, 400); if (!q) return send(res, 400, { error: 'اكتب سؤالك' });
        const c = notify.cfg(), key = c.claudeKey || env.ANTHROPIC_API_KEY;
        if (key) { try { return send(res, 200, { answer: await claudeAsk({ fetchImpl, key, model: c.claudeModel, question: q, snap: snapshot(data) }), via: 'claude' }); } catch (e) { const r = ruleAnswer(data, q); if (r) return send(res, 200, { answer: r, via: 'rules', note: 'تعذر الاتصال بالذكاء الاصطناعي: ' + e.message }); return send(res, 502, { error: e.message }); } }
        const r = ruleAnswer(data, q);
        return send(res, 200, { answer: r || 'مش فاهم السؤال ده بدون الذكاء الاصطناعي. جرّب أسئلة زي: أكتر عميل، أكتر منتج، إيه هيخلص، الديون، الربح، المبيعات. أو فعّل مفتاح Claude من «التنبيهات والواتساب».', via: 'rules' });
      }
    }
    // ---- profit breakdown + ETA export
    if (p === '/api/reports/breakdown' && method === 'GET') {
      if (!owner) return ownerOnly();
      const ok = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
      const from = ok(url.searchParams.get('from')), to = ok(url.searchParams.get('to'));
      const dim = ['product', 'customer', 'employee', 'day', 'method', 'category'].includes(url.searchParams.get('dim')) ? url.searchParams.get('dim') : 'product';
      const catOf = new Map(data.products.map((x) => [x.id, x.category || 'بدون قسم']));
      const rows = new Map();
      const add = (key, label, rev, cost, qty, saleNo) => {
        const r = rows.get(key) || { key, label, sales: new Set(), qty: 0, revenue: 0, cost: 0 };
        r.sales.add(saleNo); r.qty += qty; r.revenue += rev; r.cost += cost; rows.set(key, r);
      };
      let totalRev = 0, totalCost = 0; const all = new Set();
      for (const x of data.sales) {
        if (x.refunded) continue;
        const d = dayOf(x.at); if ((from && d < from) || (to && d > to)) continue;
        const factor = x.subtotal > 0 ? (x.total - (x.tax || 0)) / x.subtotal : 0;
        all.add(x.no);
        const who2 = x.by === 'owner' ? 'المالك' : x.by === 'staff' ? 'كاشير' : x.by || '—';
        for (const l of x.items) {
          const rev = l.qty * l.price * factor, cost = l.qty * (l.cost || 0);
          totalRev += rev; totalCost += cost;
          if (dim === 'product') add(l.productId, l.name, rev, cost, l.qty, x.no);
          else if (dim === 'customer') add(x.partyId || x.customer || 'cash', x.customer || 'نقدي (بدون تسجيل)', rev, cost, l.qty, x.no);
          else if (dim === 'employee') add(who2, who2, rev, cost, l.qty, x.no);
          else if (dim === 'day') add(d, d, rev, cost, l.qty, x.no);
          else if (dim === 'method') add(x.method, { cash: 'كاش', card: 'كارت', wallet: 'محفظة', credit: 'آجل' }[x.method] || x.method, rev, cost, l.qty, x.no);
          else add(catOf.get(l.productId) || 'بدون قسم', catOf.get(l.productId) || 'بدون قسم', rev, cost, l.qty, x.no);
        }
      }
      const list = [...rows.values()].map((r) => ({ key: r.key, label: r.label, invoices: r.sales.size, qty: round3(r.qty), revenue: round2(r.revenue), cost: round2(r.cost), profit: round2(r.revenue - r.cost), margin: r.revenue ? Math.round(((r.revenue - r.cost) / r.revenue) * 1000) / 10 : 0 })).sort((x, y) => (dim === 'day' ? x.key.localeCompare(y.key) : y.profit - x.profit));
      if (url.searchParams.get('format') === 'csv') {
        const head = ['البند', 'عدد الفواتير', 'الكمية', 'المبيعات (بدون ضريبة)', 'التكلفة', 'الربح', 'هامش %'];
        const csvCell = (v) => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
        const body = '\ufeff' + [head, ...list.map((r) => [r.label, r.invoices, r.qty, r.revenue, r.cost, r.profit, r.margin])].map((r) => r.map(csvCell).join(',')).join('\r\n');
        return send(res, 200, body, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="profit-by-${dim}.csv"` });
      }
      return send(res, 200, { dim, from, to, rows: list, totals: { invoices: all.size, revenue: round2(totalRev), cost: round2(totalCost), profit: round2(totalRev - totalCost) } });
    }
    if (p === '/api/eta/export' && method === 'GET') {
      if (!owner) return ownerOnly();
      const ok = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
      const from = ok(url.searchParams.get('from')), to = ok(url.searchParams.get('to'));
      const rate = Number(s.taxRate || 0);
      const docs = [], skipped = [];
      for (const x of data.sales) {
        const d = dayOf(x.at); if ((from && d < from) || (to && d > to)) continue;
        if (x.refunded) { skipped.push({ no: x.no, reason: 'مرتجع' }); continue; }
        const net = x.total - (x.tax || 0); const factor = x.subtotal > 0 ? net / x.subtotal : 0;
        const lines = x.items.map((l, i) => {
          const gross = l.qty * l.price; const lineNet = round2(gross * factor); const lineSales = round2(rate && s.taxIncluded ? gross / (1 + rate / 100) : gross);
          const lineTax = round2(lineNet * rate / 100);
          return { description: l.name, itemType: 'EGS', itemCode: String(data.products.find((pp) => pp.id === l.productId)?.barcode || l.productId), unitType: 'EA', quantity: l.qty, internalCode: String(i + 1), salesTotal: lineSales, total: round2(lineNet + lineTax), valueDifference: 0, totalTaxableFees: 0, netTotal: lineNet, itemsDiscount: 0, unitValue: { currencySold: 'EGP', amountEGP: round2(lineSales / l.qty) }, discount: { rate: 0, amount: round2(lineSales - lineNet) }, taxableItems: rate ? [{ taxType: 'T1', amount: lineTax, subType: 'V009', rate }] : [] };
        });
        docs.push({ issuer: { type: 'B', id: s.taxId || '', name: s.businessName, address: { branchID: s.etaBranchId || '0', country: 'EG', governate: s.etaGovernate || '', regionCity: s.etaCity || '', street: s.address || '', buildingNumber: s.etaBuilding || '' } }, receiver: { type: 'P', id: '', name: x.customer || 'عميل نقدي' }, documentType: 'I', documentTypeVersion: '1.0', dateTimeIssued: new Date(x.at).toISOString().replace(/\.\d+Z$/, 'Z'), taxpayerActivityCode: s.etaActivityCode || '', internalID: String(x.no), invoiceLines: lines, totalDiscountAmount: round2(x.discount || 0), totalSalesAmount: round2(lines.reduce((a, l) => a + l.salesTotal, 0)), netAmount: round2(net), taxTotals: rate ? [{ taxType: 'T1', amount: round2(x.tax || 0) }] : [], totalAmount: round2(x.total), extraDiscountAmount: 0, totalItemsDiscountAmount: 0 });
      }
      const missing = ['taxId', 'etaActivityCode', 'etaGovernate', 'etaCity'].filter((k) => !s[k]);
      return send(res, 200, JSON.stringify({ note: 'مسودة بصيغة الفاتورة الإلكترونية. لم تُرسل لمصلحة الضرائب ولم يتم توقيعها.', missingSettings: missing, count: docs.length, skipped, documents: docs }, null, 2), { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="eta-invoices.json"' });
    }
    if (p === '/api/basics' && method === 'GET') return send(res, 200, { loyalty: loyalty(), role: req.actor === 'owner' ? 'owner' : 'staff', perms: req.perms, me: req.actor, businessName: s.businessName, businessType: s.businessType || 'general', businessSize: s.businessSize || 'single_large', salesModes: s.salesModes || ['piece','weight','wholesale'], phone: s.phone, address: s.address, taxId: s.taxId || '', currency: s.currency, categories: s.categories, units: s.units, footer: s.footer, taxRate: s.taxRate, taxIncluded: s.taxIncluded, allowNegative: s.allowNegative, lang: s.lang });

    // ----- products -----
    if (p === '/api/products' && method === 'GET') {
      const q = clean(url.searchParams.get('q'), 80).toLowerCase();
      let list = data.products.filter((x) => url.searchParams.get('all') ? true : x.active !== false);
      if (q) list = list.filter((x) => x.name.toLowerCase().includes(q) || x.barcode.includes(q) || x.sku.toLowerCase().includes(q));
      if (url.searchParams.get('low')) list = list.filter(low);
      const since = Date.now() - 30 * 86400000, sold = new Map();
      for (const sl of data.sales) { if (sl.refunded || Date.parse(sl.at) < since) continue; for (const it of sl.items || []) sold.set(it.productId, (sold.get(it.productId) || 0) + (Number(it.qty) || 0)); }
      return send(res, 200, { products: list.sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ ...x, low: low(x), sold30: sold.get(x.id) || 0, fav: Boolean(x.fav), cost: owner ? x.cost : undefined })) });
    }
    { const fm = p.match(/^\/api\/products\/([\w-]+)\/fav$/);
      if (fm && method === 'POST') {
        if (!owner) return send(res, 403, { error: 'للمالك بس' });
        const pr = data.products.find((x) => x.id === fm[1]); if (!pr) return send(res, 404, { error: 'المنتج مش موجود' });
        const b = await readJson(req); pr.fav = Boolean(b.fav); save(); return send(res, 200, { ok: true, fav: pr.fav });
      } }
    if (p === '/api/scan' && method === 'GET') {
      const pr = byCode(url.searchParams.get('code'));
      return pr ? send(res, 200, { product: { ...pr, cost: owner ? pr.cost : undefined } }) : send(res, 404, { error: 'not_found' });
    }
    if (p === '/api/products' && method === 'POST') {
      if (!owner) return ownerOnly();
      const b = await readJson(req);
      const pr = newProduct();
      const err = applyProduct(pr, b);
      if (err) return send(res, 400, { error: err });
      data.products.push(pr);
          if (Number(b.stock) > 0) {
            move(pr, 'purchase', round3(b.stock), { cost: pr.cost, note: 'Opening stock', by: req.actor });
            books.postOpeningStock(pr, round3(b.stock), req.actor);
          }
          save();
      return send(res, 200, { product: pr });
    }
    if ((m = p.match(/^\/api\/products\/([\w-]+)$/))) {
      const pr = product(m[1]);
      if (!pr) return send(res, 404, { error: 'Not found' });
      if (method === 'GET') return send(res, 200, { product: pr, moves: data.moves.filter((x) => x.productId === pr.id).slice(-100).reverse() });
      if (!owner) return ownerOnly();
      if (method === 'PUT') { const err = applyProduct(pr, await readJson(req)); if (err) return send(res, 400, { error: err }); recordAudit(data, { action: 'product.update', entity: 'product', entityId: pr.id, actor: req.actor, after: { name: pr.name, price: pr.price, cost: pr.cost, stock: pr.stock } }); save(); return send(res, 200, { product: pr }); }
      if (method === 'DELETE') { pr.active = false; recordAudit(data, { action: 'product.delete', entity: 'product', entityId: pr.id, actor: req.actor, after: { active: false, name: pr.name } }); save(); return send(res, 200, { ok: true }); }
    }
    if (p === '/api/stock/receive' && method === 'POST') {
      // Goods in: adds stock, updates the average cost and posts the purchase to the books
      // (cash purchase, or on account when a supplier is chosen).
      const b = await readJson(req);
      try {
        const items = (Array.isArray(b.items) ? b.items : []).map((it) => ({ ...it, batchNo: it.batchNo ?? b.batchNo, expiryDate: it.expiryDate ?? b.expiryDate }));
        if (!items.length) return send(res, 400, { error: 'No items to receive' });
        const bill = books.newBill({ items, supplierId: b.supplierId, supplier: b.supplier, ref: b.ref, paid: b.paid, method: b.method, note: b.note, warehouseId: b.warehouseId }, req.actor, 'received');
        data.purchaseBills.push(bill);
        try { books.receiveBill(bill, req.actor); } catch (err) { data.purchaseBills.pop(); throw err; }
        save();
        return send(res, 200, { ok: true, count: bill.items.length, purchase: bill });
      } catch (err) {
        return send(res, err.status || 400, { error: err.message });
      }
    }
    if (p === '/api/stock/count' && method === 'POST') {
      // A stock count: sets the real quantity and records the difference.
      const b = await readJson(req);
    let countDiffValue = 0;
    const countRef = 'cnt_' + Date.now().toString(36);
      for (const it of Array.isArray(b.items) ? b.items : []) {
        const pr = product(it.productId);
        if (!pr || it.qty === '' || it.qty == null) continue;
        const counted = round3(normDigits(it.qty));
        if (!(counted >= 0)) return send(res, 400, { error: 'Counted quantity cannot be negative' });
        const diff = round3(counted - pr.stock);
        if (diff) move(pr, 'adjust', diff, { note: clean(b.note, 120) || 'Stock count', by: req.actor });
            if (diff) countDiffValue = round2(countDiffValue + diff * Number(pr.cost || 0));
      }
      if (countDiffValue !== 0) books.postStockCount(countRef, countDiffValue, req.actor);
          save();
      return send(res, 200, { ok: true });
    }

    // ----- sales -----
    if (p === '/api/quote' && method === 'POST') { const b = await readJson(req); const lines = (b.items || []).map((i) => { const pr = product(i.productId); return pr ? { qty: round3(i.qty), price: i.price != null && owner ? round2(i.price) : pr.price } : null; }).filter(Boolean); const sub = totalsFor(lines, 0).subtotal, bd = round2(normDigits(b.discount)); const rp = redeemFor(b.partyId, b.redeemPoints, sub - bd); return send(res, 200, { ...totalsFor(lines, bd + rp.value), ...(loyalty().on ? { redeemPoints: rp.points, redeemValue: rp.value } : {}) }); }
    if (p === '/api/sales' && method === 'POST') {
      try {
        const b = await readJson(req);
        if (round2(normDigits(b.discount)) > 0 && !req.perms.includes('discount')) return send(res, 403, { error: 'الخصم محتاج صلاحية من المالك' });
        const cid = clean(b.clientId, 60);
        const dup = cid && data.sales.find((x) => x.clientId === cid);
        if (dup) return send(res, 200, { sale: dup, duplicate: true });
        const r = sell(b, req.actor);
        if (cid && r && r.sale) r.sale.clientId = cid;
        if (r && r.sale) notify.event.sale(r.sale);
          if (r && r.error) return send(res, 400, r);
          if (r && r.sale) save();
          return send(res, 200, r);
      } catch (err) {
        return send(res, 400, { error: err && err.message ? err.message : 'Sale failed' });
      }
    }
    if (p === '/api/sales' && method === 'GET') {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('day') || '') ? url.searchParams.get('day') : today();
      const list = data.sales.filter((x) => dayOf(x.at) === day).sort((a, b) => b.at.localeCompare(a.at));
      const live = list.filter((x) => !x.refunded);
      return send(res, 200, { day, sales: list, totals: { count: live.length, total: round2(live.reduce((a, x) => a + x.total, 0)), cash: round2(live.filter((x) => x.method === 'cash').reduce((a, x) => a + x.total, 0)) } });
    }
    if ((m = p.match(/^\/api\/sales\/(\d+)$/)) && method === 'GET') { const x = data.sales.find((y) => y.no === Number(m[1])); return x ? send(res, 200, { sale: x }) : send(res, 404, { error: 'Not found' }); }
    if ((m = p.match(/^\/api\/sales\/(\d+)\/refund$/)) && method === 'POST') {
      if (!owner) return ownerOnly();
      const x = data.sales.find((y) => y.no === Number(m[1]));
      if (!x) return send(res, 404, { error: 'Not found' });
      if (x.refunded) return send(res, 409, { error: 'Already returned' });
      for (const l of x.items) { const pr = product(l.productId); if (pr) move(pr, 'return', l.qty, { cost: l.cost, ref: String(x.no), by: req.actor }); }
      x.refunded = true;
      x.refundedAt = new Date().toISOString();
      if (x.partyId && (x.pointsEarned || x.pointsRedeemed)) { const pt = data.parties.find((q) => q.id === x.partyId); if (pt) pt.points = Math.max(0, Math.floor(Number(pt.points) || 0) - (x.pointsEarned || 0) + (x.pointsRedeemed || 0)); }
      recordAudit(data, { action: 'sale.refund', entity: 'sale', entityId: x.id, actor: req.actor, before: { refunded: false }, after: { refunded: true, refundedAt: x.refundedAt, total: x.total } });
          books.postRefund(x, req.actor);
          notify.event.refund(x, req.actor);
          save();
      return send(res, 200, { sale: x });
    }

    // ----- reports (owner) -----
    if (p === '/api/overview' && method === 'GET') {
      if (!owner) return ownerOnly();
      const t = today();
      const days = [...Array(30)].map((_, i) => dayOf(new Date(Date.now() - (29 - i) * 864e5).toISOString()));
      const per = Object.fromEntries(days.map((d) => [d, 0]));
      for (const x of data.sales) if (!x.refunded) { const d = dayOf(x.at); if (d in per) per[d] = round2(per[d] + x.total); }
      const active = data.products.filter((x) => x.active !== false);
      return send(res, 200, {
        today: report(t, t), month: report(t.slice(0, 8) + '01', t),
        perDay: days.map((d) => ({ day: d, total: per[d] })),
        stockValue: round2(active.reduce((a, x) => a + Math.max(0, x.stock) * x.cost, 0)), retailValue: round2(active.reduce((a, x) => a + Math.max(0, x.stock) * x.price, 0)),
        products: active.length, low: active.filter(low).sort((a, b) => a.stock - b.stock).slice(0, 12), out: active.filter((x) => x.stock <= 0).length,
      });
    }
    if (p === '/api/report' && method === 'GET') {
      if (!owner) return ownerOnly();
      const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : today().slice(0, 8) + '01';
      const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('to') || '') ? url.searchParams.get('to') : today();
      return send(res, 200, report(from, to));
    }
    if (p === '/api/products.csv' && method === 'GET') {
      if (!owner) return ownerOnly();
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['name', 'barcode', 'sku', 'category', 'unit', 'price', 'cost', 'stock', 'min'].join(',')];
      for (const x of data.products.filter((y) => y.active !== false)) rows.push([x.name, x.barcode, x.sku, x.category, x.unit, x.price, x.cost, x.stock, x.minStock].map(q).join(','));
      return send(res, 200, '﻿' + rows.join('\n'), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="dukkan-products.csv"' });
    }
    if (p === '/api/sales.csv' && method === 'GET') {
      if (who !== 'owner') return send(res, 403, { error: 'Only the owner can export sales CSV' });
      if (!owner) return ownerOnly();
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['no', 'date', 'items', 'subtotal', 'discount', 'tax', 'total', 'method', 'cashier', 'returned'].join(',')];
      for (const x of data.sales) rows.push([x.no, x.at, x.items.map((i) => `${i.name} x${i.qty}`).join(' | '), x.subtotal, x.discount, x.tax, x.total, x.method, x.by, x.refunded ? 'yes' : ''].map(q).join(','));
      return send(res, 200, '﻿' + rows.join('\n'), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="dukkan-sales.csv"' });
    }

    if (p === '/api/settings' && method === 'GET') { if (!owner) return ownerOnly(); return send(res, 200, { settings: s }); }
    ensureAuditAndShifts(data);
  ensureWarehouses(data, data?.settings?.lang || 'ar');
  ensureParties(data);
  ensureUnitsAndBatches(data);

  if (p === '/api/reports/summary' && method === 'GET') {
    if (!owner) return ownerOnly();
    return send(res, 200, { summary: getProfitSummary(data) });
  }

  if (p === '/api/reports/products' && method === 'GET') {
    if (!owner) return ownerOnly();
    return send(res, 200, { products: getProductPerformance(data) });
  }

  if (p === '/api/reports/products.csv' && method === 'GET') {
    if (!owner) return ownerOnly();
    const csv = productPerformanceToCsv(getProductPerformance(data));
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="product-performance.csv"',
    });
    return res.end(csv);
  }


  const prodUnitsMatch = p.match(/^\/api\/products\/([^/]+)\/units$/);
  if (prodUnitsMatch && method === 'PUT') {
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    const out = setProductUnits(data, {
      productId: prodUnitsMatch[1],
      unitConversions: Array.isArray(b.unitConversions) ? b.unitConversions : [],
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 200, { product: out.product });
  }

  if (p === '/api/batches' && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const productId = url.searchParams.get('productId');
    const list = (data.batches || []).filter((b) => !productId || b.productId === productId).slice(0, 300);
    return send(res, 200, { batches: list });
  }

  if (p === '/api/batches' && method === 'POST') {
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    const out = upsertBatch(data, {
      productId: b.productId,
      batchNo: b.batchNo,
      expiryDate: b.expiryDate || null,
      qty: Number(normDigits(b.qty ?? 0)),
      warehouseId: b.warehouseId || null,
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 201, { batch: out.batch });
  }

  if (p === '/api/batches/expiring' && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const days = Number(normDigits(url.searchParams.get('days') ?? 30)) || 30;
    return send(res, 200, { batches: getExpiringBatches(data, days) });
  }


  if (p === '/api/parties' && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const t = url.searchParams.get('type');
    const list = (data.parties || []).filter((pt) => !t || pt.type === t);
    return send(res, 200, { parties: list });
  }

  if (p === '/api/parties' && method === 'POST') {
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    const out = !b.id ? (() => { try { return { party: books.createParty({ ...b, creditLimit: normDigits(b.creditLimit ?? 0), openingBalance: normDigits(b.openingBalance ?? 0), force: true }, req.actor) }; } catch (e) { return { error: e.message }; } })() : upsertParty(data, {
      id: b.id || null,
      type: b.type,
      name: b.name,
      phone: b.phone,
      address: b.address,
      taxNo: b.taxNo,
      creditLimit: Number(normDigits(b.creditLimit ?? 0)),
      openingBalance: Number(normDigits(b.openingBalance ?? 0)),
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 201, { party: out.party });
  }

  const partyStmtMatch = p.match(/^\/api\/parties\/([^/]+)\/statement$/);
  if (partyStmtMatch && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const stmt = getPartyStatement(data, partyStmtMatch[1]);
    if (!stmt) return send(res, 404, { error: 'Party not found' });
    return send(res, 200, stmt);
  }

  const partyPayMatch = p.match(/^\/api\/parties\/([^/]+)\/payments$/);
  if (partyPayMatch && method === 'POST') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const b = await readJson(req);
    try {
      const out = books.partyPayment({ partyId: partyPayMatch[1], amount: b.amount, method: b.method, ref: clean(b.ref, 60), note: clean(b.note, 200), by: req.actor });
      save();
      return send(res, 201, { party: out.party, entry: out.entry });
    } catch (e) { return send(res, e.status || 400, { error: e.message }); }
  }

  const partyLedgerMatch = p.match(/^\/api\/parties\/([^/]+)\/ledger$/);
  if (partyLedgerMatch && method === 'POST') {
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    try {
      const amt = Math.abs(Number(normDigits(b.amount ?? 0)));
      const out = books.partyAdjust({ partyId: partyLedgerMatch[1], delta: (b.kind === 'payment' || b.kind === 'credit' ? -amt : amt), note: clean(b.note, 200) || 'تسوية يدوية', by: req.actor });
      save();
      return send(res, 201, out);
    } catch (e) { return send(res, e.status || 400, { error: e.message }); }
  }

  if (p === '/api/warehouses' && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const list = (data.warehouses || []).map((w) => ({
      ...w,
      totalUnits: Math.round((data.products || []).reduce((sum, pr) => sum + getWarehouseStock(pr, w.id), 0) * 1000) / 1000,
    }));
    return send(res, 200, { warehouses: list });
  }

  if (p === '/api/warehouses' && method === 'POST') {
      if (who !== 'owner') return send(res, 403, { error: 'Only the owner can create a warehouse' });
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    const out = createWarehouse(data, {
      name: b.name,
      code: b.code,
      type: b.type,
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 201, { warehouse: out.warehouse });
  }

  if (p === '/api/transfers' && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    return send(res, 200, { transfers: (data.transfers || []).slice(0, 200) });
  }

  if (p === '/api/transfers' && method === 'POST') {
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    const normalizedItems = Array.isArray(b.items)
      ? b.items.map((it) => ({ productId: it.productId, qty: Number(normDigits(it.qty)) }))
      : [];
    const out = createTransfer(data, {
      fromWarehouseId: b.fromWarehouseId,
      toWarehouseId: b.toWarehouseId,
      items: normalizedItems,
      note: b.note,
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error, code: out.code });
    save();
    return send(res, 201, { transfer: out.transfer });
  }

  const trReceiveMatch = p.match(/^\/api\/transfers\/([^/]+)\/receive$/);
  if (trReceiveMatch && method === 'POST') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const out = receiveTransfer(data, { transferId: trReceiveMatch[1], actor: req.actor });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 200, { transfer: out.transfer });
  }

  const trRejectMatch = p.match(/^\/api\/transfers\/([^/]+)\/reject$/);
  if (trRejectMatch && method === 'POST') {
    if (!owner) return ownerOnly();
    const b = await readJson(req);
    if (who !== 'owner') return send(res, 403, { error: 'Only the owner can reject a transfer' });
      const out = rejectTransfer(data, { transferId: trRejectMatch[1], reason: b.reason, actor: req.actor });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 200, { transfer: out.transfer });
  }


  if (p === '/api/shifts/current' && method === 'GET') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const cur = findOpenShift(data, req.actor !== 'owner' ? req.actor : null) || findOpenShift(data);
    return send(res, 200, {
      shift: cur ? { ...cur, expectedCash: calculateShiftExpectedCash(data, cur) } : null,
    });
  }

  if (p === '/api/shifts' && method === 'GET') {
    if (!owner) return ownerOnly();
    const list = (data.shifts || []).slice(0, 100).map((sh) =>
      sh.status === 'open' ? { ...sh, expectedCash: calculateShiftExpectedCash(data, sh) } : sh
    );
    return send(res, 200, { shifts: list });
  }

  if (p === '/api/shifts/open' && method === 'POST') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const b = await readJson(req);
    const out = openShift(data, {
      openingCash: normDigits(b.openingCash ?? b.cash ?? 0),
      note: clean(b.note, 200),
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error });
    save();
    return send(res, 201, { shift: out.shift });
  }

  if (p === '/api/shifts/close' && method === 'POST') {
    if (!who) return send(res, 401, { error: 'Not signed in' });
    const b = await readJson(req);
    const out = closeShift(data, {
      shiftId: b.shiftId || null,
      closingCash: normDigits(b.closingCash ?? b.cash ?? 0),
      note: clean(b.note, 200),
      actor: req.actor,
    });
    if (out.error) return send(res, 400, { error: out.error });
    notify.event.shiftClosed(out.shift);
    save();
    return send(res, 200, { shift: out.shift });
  }

  if (p === '/api/audit-logs' && method === 'GET') {
    if (!owner) return ownerOnly();
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 100));
    const entity = clean(url.searchParams.get('entity') || '', 40);
    const rows = (data.auditLogs || []).filter((e) => !entity || e.entity === entity).slice(0, limit);
    return send(res, 200, { logs: rows });
  }

  if (p === '/api/settings' && method === 'PUT') {
      if (!owner) return ownerOnly();
      const b = (await readJson(req)).settings || {};
      for (const k of ['businessName', 'taxId', 'etaActivityCode', 'etaGovernate', 'etaCity', 'etaBuilding', 'etaBranchId', 'phone', 'currency', 'timezone', 'whatsappNumber', 'storefrontTitle']) if (typeof b[k] === 'string') s[k] = clean(b[k], 100);
      if (typeof b.businessType === 'string' && ['general','spice_shop','mini_market','supermarket','hypermarket','wholesale','retail_wholesale','restaurant','cafe'].includes(b.businessType)) s.businessType = b.businessType;
      if (typeof b.businessSize === 'string' && ['single_small','single_medium','single_large'].includes(b.businessSize)) s.businessSize = b.businessSize;
      if (Array.isArray(b.salesModes)) { const allowed = ['piece','weight','volume','wholesale','retail','dine_in','takeaway','delivery']; s.salesModes = [...new Set(b.salesModes.filter((x) => allowed.includes(x)))]; }
      if (typeof b.storefrontDescription === 'string') s.storefrontDescription = clean(b.storefrontDescription, 500);
      if (typeof b.loyaltyOn === 'boolean') s.loyaltyOn = b.loyaltyOn;
      for (const k of ['loyaltyEarnEvery', 'loyaltyPointValue']) if (b[k] !== undefined && b[k] !== '') { const v = Number(normDigits(b[k])); if (v > 0 && v <= 100000) s[k] = round2(v); }
      for (const k of ['storefrontEnabled','storefrontShowStock']) if (typeof b[k] === 'boolean') s[k] = b[k];
      if (typeof b.brandLogo === 'string') { const logo = b.brandLogo.trim(); if (!logo || /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(logo)) { if (logo.length <= 2_000_000) s.brandLogo = logo; else return send(res, 413, { error: 'حجم الشعار أكبر من 1.5 ميجابايت' }); } else return send(res, 400, { error: 'صيغة الشعار غير مدعومة؛ استخدم PNG أو JPG أو WebP' }); }
      if (typeof b.brandColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.brandColor)) s.brandColor = b.brandColor;
      for (const k of ['address', 'footer']) if (typeof b[k] === 'string') s[k] = clean(b[k], 400);
      if (b.lang === 'ar' || b.lang === 'en') s.lang = b.lang;
      if (b.taxRate != null) s.taxRate = Math.min(50, Math.max(0, Number(b.taxRate) || 0));
      for (const k of ['taxIncluded', 'allowNegative']) if (typeof b[k] === 'boolean') s[k] = b[k];
      for (const k of ['categories', 'units']) if (Array.isArray(b[k])) { const list = [...new Set(b[k].map((x) => clean(x, 40)).filter(Boolean))].slice(0, 60); if (list.length) s[k] = list; }
            if (b.staffPin !== undefined) { const pin = String(b.staffPin || ''); if (pin && !/^\d{4,8}$/.test(pin)) return send(res, 400, { error: 'Cashier PIN must be 4 to 8 digits' }); s.staffPin = pin; }
      if (typeof b.webhookUrl === 'string') s.webhookUrl = isUrl(b.webhookUrl) ? b.webhookUrl.trim() : '';
      save();
      return send(res, 200, { settings: s });
    }
    if (p === '/api/logout-all' && method === 'POST') {
      if (!owner) return ownerOnly();
      data.meta.sessionEpoch = (Number(data.meta.sessionEpoch) || 0) + 1;
      recordAudit(data, { action: 'session.logout_all', entity: 'session', entityId: 'all', actor: req.actor, after: { epoch: data.meta.sessionEpoch } });
      flush();
      return send(res, 200, { ok: true }, { 'set-cookie': newSession(req, 'owner') });
    }
    if (p === '/api/password' && method === 'POST') {
      if (!owner) return ownerOnly();
      const b = await readJson(req);
      if (!verifyPassword(String(b.current || ''), data.admin)) return send(res, 401, { error: 'Current password is wrong' });
      if (String(b.next || '').length < 8) return send(res, 400, { error: 'New password must be at least 8 characters' });
      data.admin = hashPassword(String(b.next));
      flush();
      return send(res, 200, { ok: true }, { 'set-cookie': newSession(req, 'owner') });
    }
    return send(res, 404, { error: 'Not found' });
  }

  const server = http.createServer((req, res) => {
    res.setHeader('permissions-policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('cross-origin-opener-policy', 'same-origin');
    if (req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
    route(req, res).catch((err) => {
      const status = err.status || 500;
      if (status === 500) console.error('[http]', err);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Internal error' : err.message });
    });
  });
  // Slow-client protection (the 12 MB body limit alone does not stop a connection that trickles bytes).
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 65_000;
  return {
    server, data,
    async start(port) { await new Promise((r) => server.listen(port, r)); return server.address().port; },
    notify,
    async stop() { clearInterval(notifyTimer); clearTimeout(notifyBoot); flush(); const closed = new Promise((r) => server.close(r)); server.closeIdleConnections?.(); await closed; flush(); store.close(); },
    store,
  };
}
