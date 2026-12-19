// Customer orders (WhatsApp, phone, storefront). An order never touches stock or the books until the
// cashier confirms delivery AND receipt of the money; only then is a real sale created.
import crypto from 'node:crypto';
import { normalizeWhatsAppRecipient } from './whatsapp.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fail = (status, message) => Object.assign(new Error(message), { status });
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const latin = (s) => String(s || '').replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d));
const norm = (s) => latin(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const STOP = new Set('عايز عاوز عايزه عاوزه محتاج محتاجه هات هاتلي ابغي اطلب اطلبلي لو سمحت سمحتي من فضلك كيلو كيلوا علبه علب كيس اكياس زجاجه قطعه قطع كرتونه حبه حبات عبوه باكو لتر جرام عندكم في انا يا ياريت والله معلم باشا ممكن طلب اوردر و مع ده دي دول بتاع بتاعه اللي ال'.split(' '));
const WORD_QTY = { واحد: 1, واحده: 1, اتنين: 2, اثنين: 2, تنين: 2, تلاته: 3, ثلاثه: 3, تلات: 3, اربعه: 4, اربع: 4, خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7, تمانيه: 8, ثمانيه: 8, تسعه: 9, تسع: 9, عشره: 10, عشر: 10, دستت: 24, نص: 0.5, ربع: 0.25 };
const tokens = (s) => norm(s).split(/[^a-z0-9\u0600-\u06FF.]+/).map((t) => (t.startsWith('ال') && t.length > 3 ? t.slice(2) : t)).filter(Boolean);
const INTENT = /(عايز|عاوز|محتاج|هات|اطلب|اوردر|طلب|ابعتلي|ابغي|توصيل)/;

export function parseOrderText(text, products) {
  const live = products.filter((p) => p.active !== false).map((p) => ({ p, toks: tokens(p.name).filter((t) => !STOP.has(t)) })).filter((x) => x.toks.length);
  const items = [], unmatched = [];
  const segs = latin(text).split(/[\n\r،,؛;+]|\sو(?=\s)|\sوكمان\s|\sكمان\s|\sمع\s/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segs) {
    let qty = null; const words = [];
    for (const t of tokens(seg)) {
      if (/^\d+(\.\d+)?$/.test(t)) { if (qty === null) qty = Number(t); else words.push(t); continue; }
      if (WORD_QTY[t] !== undefined && qty === null) { qty = WORD_QTY[t]; continue; }
      if (!STOP.has(t)) words.push(t);
    }
    if (!words.length) continue;
    const scored = live.map(({ p, toks }) => {
      const hit = toks.filter((t) => words.some((w) => w === t || (w.length >= 3 && t.length >= 3 && (t.startsWith(w) || w.startsWith(t))))).length;
      const cover = words.filter((w) => toks.some((t) => w === t || (w.length >= 3 && t.length >= 3 && (t.startsWith(w) || w.startsWith(t))))).length / words.length;
      return { p, score: hit / toks.length, hit, n: toks.length, cover };
    }).filter((x) => x.hit > 0).sort((a, b) => b.cover - a.cover || b.score - a.score || b.n - a.n);
    const best = scored[0];
    const tie = best && scored.filter((x) => x.cover === best.cover && x.score === best.score && x.n === best.n).length > 1;
    if (best && (best.score >= 0.5 || best.cover === 1) && !tie) items.push({ productId: best.p.id, name: best.p.name, qty: qty ?? 1, price: best.p.price });
    else unmatched.push({ text: seg, qty: qty ?? 1, candidates: scored.slice(0, 4).map((x) => ({ id: x.p.id, name: x.p.name, price: x.p.price })) });
  }
  const merged = [];
  for (const it of items) { const ex = merged.find((m) => m.productId === it.productId); if (ex) ex.qty = r2(ex.qty + it.qty); else merged.push(it); }
  return { items: merged, unmatched, looksLikeOrder: merged.length > 0 || INTENT.test(norm(text)) };
}

export const toWaNumber = (phone) => {
  let d = latin(phone).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '20' + d.slice(1);
  return normalizeWhatsAppRecipient(d);
};
const sameAs = (a, b) => { const x = toWaNumber(a), y = toWaNumber(b); return Boolean(x && y && x.slice(-10) === y.slice(-10)); };

export function createOrders(ctx) {
  const { data, save, clean, recordAudit, send, readJson, product, sell, books, notify, totalsFor } = ctx;
  const ensure = () => { if (!Array.isArray(data.orders)) data.orders = []; if (!data.seq) data.seq = {}; };
  const money = (n) => r2(n).toLocaleString('en-US');
  const cur = () => data.settings.currency || 'جنيه';
  const OPEN = ['new', 'preparing', 'out'];

  const calc = (o) => { const t = totalsFor(o.items.map((i) => ({ qty: i.qty, price: i.price })), 0); o.subtotal = t.total; o.tax = t.tax; o.deliveryFee = Math.max(0, r2(o.deliveryFee)); o.total = r2(o.subtotal + o.deliveryFee); return o; };
  const log = (o, by, status, note = '') => { o.history.push({ at: new Date().toISOString(), by, status, note }); o.status = status; o.updatedAt = new Date().toISOString(); };
  const view = (o) => ({ ...o, lines: o.items.map((i) => ({ ...i, stock: product(i.productId)?.stock ?? 0, short: (product(i.productId)?.stock ?? 0) < i.qty })) });

  function build(b, by, source) {
    ensure();
    const items = [];
    for (const i of Array.isArray(b.items) ? b.items : []) {
      const p = product(i.productId); const qty = Number(latin(i.qty)); if (!p || !(qty > 0)) throw fail(400, 'صنف أو كمية غير صحيحة');
      items.push({ productId: p.id, name: p.name, qty: r2(qty), price: i.price !== undefined && i.price !== '' ? Math.max(0, r2(latin(i.price))) : p.price });
    }
    const phone = clean(b.phone, 30);
    const party = phone ? data.parties.find((x) => x.type === 'customer' && x.phone && sameAs(x.phone, phone)) : null;
    data.seq.order = (Number(data.seq.order) || 0) + 1;
    const o = { id: crypto.randomUUID(), no: data.seq.order, source, status: 'new', customerName: clean(b.customerName, 80) || party?.name || '', phone, address: clean(b.address, 200), partyId: party?.id || '', items, unmatched: b.unmatched || [], rawText: clean(b.rawText, 2000), note: clean(b.note, 300), deliveryFee: b.deliveryFee || 0, courierName: '', courierPhone: '', messageIds: b.messageId ? [b.messageId] : [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), history: [], saleNo: null };
    calc(o); log(o, by, 'new');
    data.orders.unshift(o);
    if (data.orders.length > 3000) data.orders.length = 3000;
    recordAudit(data, { action: 'order.create', entity: 'order', entityId: o.id, actor: by, after: { no: o.no, source, total: o.total } });
    return o;
  }

  /** Incoming WhatsApp text from a customer. Returns the order, or null when it does not look like an order. */
  function ingestMessage(ev) {
    ensure();
    if (ev.direction !== 'inbound' || !ev.text) return null;
    if (data.orders.some((o) => o.messageIds?.includes(ev.id))) return null;
    const recent = data.orders.find((o) => o.status === 'new' && !o.edited && o.source === 'whatsapp' && sameAs(o.phone, ev.from) && Date.now() - Date.parse(o.createdAt) < 30 * 60 * 1000);
    const text = recent ? `${recent.rawText}\n${ev.text}` : ev.text;
    const parsed = parseOrderText(text, data.products);
    if (!parsed.looksLikeOrder) return null;
    if (recent) {
      Object.assign(recent, { rawText: clean(text, 2000), items: parsed.items, unmatched: parsed.unmatched }); recent.messageIds.push(ev.id); calc(recent); recent.updatedAt = new Date().toISOString();
      save(); return recent;
    }
    const o = build({ customerName: ev.contactName, phone: ev.from, rawText: ev.text, items: parsed.items, unmatched: parsed.unmatched, messageId: ev.id }, 'whatsapp', 'whatsapp');
    if (notify && notify.cfg().events.orders) notify.push('order', 'طلب واتساب جديد', `#${o.no} من ${o.customerName || o.phone}: ${o.items.map((i) => `${i.name} ×${i.qty}`).join('، ') || o.rawText.slice(0, 120)}`, { key: 'order:' + o.id });
    save();
    return o;
  }

  const readyText = (o) => `أهلاً ${o.customerName || ''} 👋\nأوردرك رقم ${o.no} جاهز وفي الطريق مع ${o.courierName}${o.courierPhone ? ' (' + o.courierPhone + ')' : ''}.\n${o.items.map((i) => `• ${i.name} × ${i.qty}`).join('\n')}\nالحساب: ${money(o.subtotal)} ${cur()}${o.deliveryFee ? ` + توصيل ${money(o.deliveryFee)}` : ''} = *${money(o.total)} ${cur()}*\nتدفع المبلغ للمندوب عند الاستلام. شكراً لثقتك في ${data.settings.businessName || 'المحل'} 🌿`;
  const doneText = (o) => `شكراً ${o.customerName || ''} 🙏 استلمنا حسابك ${money(o.total)} ${cur()} عن الأوردر رقم ${o.no}. نتمنى نشوفك تاني في ${data.settings.businessName || 'المحل'}.`;

  async function tell(o, text) {
    const to = toWaNumber(o.phone);
    if (!to) return { sent: false, reason: 'no-phone', text };
    if (notify) { const r = await notify.sendText(to, text); return { ...r, text }; }
    return { sent: false, link: `https://wa.me/${to}?text=${encodeURIComponent(text)}`, text };
  }

  async function setStatus(o, b, by, perms) {
    const to = b.status;
    if (!['preparing', 'out', 'delivered', 'cancelled'].includes(to)) throw fail(400, 'حالة غير صحيحة');
    if (!OPEN.includes(o.status)) throw fail(409, 'الأوردر ده اتقفل قبل كده');
    if (to !== 'cancelled' && !o.items.length) throw fail(400, 'ضيف أصناف للأوردر الأول');
    if (o.unmatched.length && to !== 'cancelled' && to !== 'preparing') throw fail(400, 'فيه كلام في الطلب لسه مش متحوّل لصنف. اختار الصنف أو امسحه.');
    let msg = null;
    if (to === 'preparing') { log(o, by, 'preparing'); }
    else if (to === 'out') {
      o.courierName = clean(b.courierName || o.courierName, 60); o.courierPhone = clean(b.courierPhone ?? o.courierPhone, 30);
      if (!o.courierName) throw fail(400, 'اكتب اسم المندوب');
      log(o, by, 'out', o.courierName);
      msg = await tell(o, readyText(o));
    } else if (to === 'cancelled') { log(o, by, 'cancelled', clean(b.reason, 200)); o.cancelReason = clean(b.reason, 200); }
    else {
      // delivered: money is in the drawer, now (and only now) stock moves and the sale is booked
      const method = ['cash', 'card', 'wallet'].includes(b.method) ? b.method : 'cash';
      const r = sell({ items: o.items.map((i) => ({ productId: i.productId, qty: i.qty, price: i.price })), method, paid: o.subtotal, customer: o.customerName, partyId: o.partyId || undefined }, by, { trustedPrices: true, channel: o.source, orderNo: o.no });
      if (r.error) throw fail(409, r.code === 'stock' ? `الرصيد مش كفاية: ${r.error.replace('Not enough stock: ', '')}` : r.error);
      o.saleNo = r.sale.no; o.paymentMethod = method; o.deliveredAt = new Date().toISOString();
      if (o.deliveryFee > 0) books.post({ ref: 'order-fee-' + o.no, type: 'order-fee', memo: `رسوم توصيل أوردر ${o.no}`, by, lines: [{ accountCode: method === 'cash' ? '1010' : '1020', debit: o.deliveryFee }, { accountCode: '4090', credit: o.deliveryFee }] });
      log(o, by, 'delivered');
      msg = await tell(o, doneText(o)).catch(() => null);
    }
    recordAudit(data, { action: 'order.' + to, entity: 'order', entityId: o.id, actor: by, after: { no: o.no, total: o.total, saleNo: o.saleNo } });
    save();
    return { order: view(o), message: msg };
  }

  function summary() { ensure(); const c = { new: 0, preparing: 0, out: 0 }; for (const o of data.orders) if (c[o.status] !== undefined) c[o.status]++; return c; }

  function otherMessages() {
    const used = new Set(data.orders.flatMap((o) => o.messageIds || []));
    return (data.whatsappMessages || []).filter((m) => m.direction === 'inbound' && m.text && !used.has(m.id)).slice(-30).reverse().map((m) => ({ id: m.id, from: m.from, name: m.contactName, text: m.text, at: m.createdAt }));
  }

  async function handle(req, res, url, p, method, who) {
    ensure();
    const by = req.actor || who; let m;
    try {
      if (p === '/api/orders/summary' && method === 'GET') return send(res, 200, summary());
      if (p === '/api/orders' && method === 'GET') {
        const st = url.searchParams.get('status');
        const list = data.orders.filter((o) => (st ? o.status === st : OPEN.includes(o.status))).slice(0, 200).map(view);
        const closed = st ? [] : data.orders.filter((o) => !OPEN.includes(o.status)).slice(0, 15).map(view);
        return send(res, 200, { orders: list, recent: closed, summary: summary(), messages: otherMessages() });
      }
      if (p === '/api/orders/parse' && method === 'POST') { const b = await readJson(req); return send(res, 200, parseOrderText(String(b.text || ''), data.products)); }
      if (p === '/api/orders' && method === 'POST') {
        const b = await readJson(req);
        let items = b.items, unmatched = [];
        if (b.text && !(Array.isArray(items) && items.length)) { const ps = parseOrderText(String(b.text), data.products); items = ps.items; unmatched = ps.unmatched; }
        if (!(items || []).length && !unmatched.length) throw fail(400, 'ضيف أصناف أو الصق نص الطلب');
        const o = build({ ...b, items, unmatched, rawText: b.text || '' }, by, ['phone', 'manual', 'whatsapp'].includes(b.source) ? b.source : 'phone');
        save(); return send(res, 201, { order: view(o) });
      }
      if ((m = p.match(/^\/api\/orders\/messages\/([^/]+)\/convert$/)) && method === 'POST') {
        const msg = (data.whatsappMessages || []).find((x) => x.id === decodeURIComponent(m[1]) && x.direction === 'inbound'); if (!msg) throw fail(404, 'الرسالة مش موجودة');
        const ps = parseOrderText(msg.text, data.products);
        const o = build({ customerName: msg.contactName, phone: msg.from, rawText: msg.text, items: ps.items, unmatched: ps.unmatched, messageId: msg.id }, by, 'whatsapp'); save();
        return send(res, 201, { order: view(o) });
      }
      if ((m = p.match(/^\/api\/orders\/([\w-]+)$/))) {
        const o = data.orders.find((x) => x.id === m[1]); if (!o) throw fail(404, 'الأوردر مش موجود');
        if (method === 'GET') return send(res, 200, { order: view(o) });
        if (method === 'PUT') {
          if (!OPEN.includes(o.status)) throw fail(409, 'الأوردر اتقفل');
          const b = await readJson(req);
          if (Array.isArray(b.items)) {
            const canPrice = req.perms?.includes('discount') || who === 'owner';
            o.items = b.items.map((i) => { const pr = product(i.productId); const qty = Number(latin(i.qty)); if (!pr || !(qty > 0)) throw fail(400, 'صنف أو كمية غير صحيحة'); const old = o.items.find((x) => x.productId === pr.id); const price = i.price !== undefined && i.price !== '' ? Math.max(0, r2(latin(i.price))) : old?.price ?? pr.price; if (canPrice === false && old && price !== old.price) throw fail(403, 'تغيير السعر محتاج صلاحية الخصم'); return { productId: pr.id, name: pr.name, qty: r2(qty), price }; });
            o.unmatched = Array.isArray(b.unmatched) ? b.unmatched : o.unmatched.filter(() => false);
          }
          for (const k of ['customerName', 'address', 'note']) if (b[k] !== undefined) o[k] = clean(b[k], k === 'address' ? 200 : 80);
          if (b.phone !== undefined) { o.phone = clean(b.phone, 30); const party = o.phone ? data.parties.find((x) => x.type === 'customer' && x.phone && sameAs(x.phone, o.phone)) : null; o.partyId = party?.id || ''; }
          if (b.deliveryFee !== undefined) o.deliveryFee = b.deliveryFee;
          o.edited = true; calc(o); o.updatedAt = new Date().toISOString(); save();
          return send(res, 200, { order: view(o) });
        }
        if (method === 'POST') return send(res, 404, { error: 'Not found' });
      }
      if ((m = p.match(/^\/api\/orders\/([\w-]+)\/status$/)) && method === 'POST') {
        const o = data.orders.find((x) => x.id === m[1]); if (!o) throw fail(404, 'الأوردر مش موجود');
        const b = await readJson(req);
        return send(res, 200, await setStatus(o, b, by, req.perms));
      }
    } catch (e) { if (e.status) return send(res, e.status, { error: e.message }); throw e; }
    return send(res, 404, { error: 'Not found' });
  }
  return { handle, ingestMessage, ensure, summary, parseOrderText };
}
