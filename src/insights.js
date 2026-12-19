// "Smart" features that need no external service: stock forecast, anomaly detection, period summaries and
import { getExpiringBatches } from './units-batches.js';
// rule-based answers. Claude API is optional and only used when the owner adds a key.
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const DAY = 864e5;
const cairoDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(d));

export function periodSales(data, from, to) {
  return data.sales.filter((x) => !x.refunded && cairoDay(x.at) >= from && cairoDay(x.at) <= to);
}

export function summary(data, from, to) {
  const sales = periodSales(data, from, to);
  const prod = new Map(), emp = new Map(), cust = new Map();
  let revenue = 0, cost = 0, discount = 0;
  for (const x of sales) {
    const net = (x.total || 0) - (x.tax || 0); revenue += net; discount += x.discount || 0;
    const f = x.subtotal > 0 ? net / x.subtotal : 0;
    const e = emp.get(x.by) || { name: x.by === 'owner' ? 'المالك' : x.by === 'staff' ? 'كاشير' : x.by || '—', revenue: 0, count: 0 }; e.revenue += net; e.count++; emp.set(x.by, e);
    if (x.customer) { const c = cust.get(x.customer) || { name: x.customer, revenue: 0, count: 0 }; c.revenue += net; c.count++; cust.set(x.customer, c); }
    for (const l of x.items) {
      const lc = l.qty * (l.cost || 0); cost += lc;
      const p = prod.get(l.productId) || { name: l.name, qty: 0, revenue: 0, profit: 0 };
      const lr = l.qty * l.price * f; p.qty += l.qty; p.revenue += lr; p.profit += lr - lc; prod.set(l.productId, p);
    }
  }
  const top = (m, k) => [...m.values()].sort((a, b) => b[k] - a[k]).slice(0, 5).map((o) => ({ ...o, revenue: r2(o.revenue), profit: o.profit === undefined ? undefined : r2(o.profit) }));
  const expenses = r2((data.expenses || []).filter((x) => !x.voided && cairoDay(x.at) >= from && cairoDay(x.at) <= to).reduce((s, x) => s + x.amount, 0));
  const refunds = data.sales.filter((x) => x.refunded && cairoDay(x.refundedAt || x.at) >= from && cairoDay(x.refundedAt || x.at) <= to);
  return { from, to, invoices: sales.length, revenue: r2(revenue), cost: r2(cost), profit: r2(revenue - cost), discount: r2(discount), expenses, net: r2(revenue - cost - expenses), refunds: refunds.length, refundsValue: r2(refunds.reduce((s, x) => s + x.total, 0)), topProducts: top(prod, 'profit'), topCustomers: top(cust, 'revenue'), byEmployee: top(emp, 'revenue') };
}

/** Products that will run out soon, using the average daily sales of the last 28 days. */
export function forecast(data, now = Date.now(), horizonDays = 21) {
  const since = cairoDay(now - 28 * DAY), qty = new Map();
  for (const x of periodSales(data, since, cairoDay(now))) for (const l of x.items) qty.set(l.productId, (qty.get(l.productId) || 0) + l.qty);
  const rows = [];
  for (const p of data.products) {
    if (p.active === false) continue;
    const perDay = (qty.get(p.id) || 0) / 28;
    if (perDay <= 0) continue;
    const daysLeft = Math.max(0, p.stock) / perDay;
    if (daysLeft > horizonDays) continue;
    rows.push({ productId: p.id, name: p.name, stock: p.stock, perDay: r2(perDay), daysLeft: Math.round(daysLeft * 10) / 10, suggestQty: Math.max(1, Math.ceil(perDay * 30 - Math.max(0, p.stock))), minStock: p.minStock || 0 });
  }
  return rows.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** Patterns worth a manager's attention. Each finding has a level, a message and a short key. */
export function anomalies(data, now = Date.now()) {
  const out = [];
  const since = cairoDay(now - 30 * DAY), sales = periodSales(data, since, cairoDay(now));
  const shopSub = sales.reduce((s, x) => s + (x.subtotal || 0), 0), shopDisc = sales.reduce((s, x) => s + (x.discount || 0), 0);
  const shopRatio = shopSub ? shopDisc / shopSub : 0;
  const byEmp = new Map();
  for (const x of sales) { const e = byEmp.get(x.by) || { sub: 0, disc: 0, n: 0 }; e.sub += x.subtotal || 0; e.disc += x.discount || 0; e.n++; byEmp.set(x.by, e); }
  for (const [by, e] of byEmp) {
    const ratio = e.sub ? e.disc / e.sub : 0;
    if (e.n >= 5 && ratio >= 0.1 && ratio > shopRatio * 2) out.push({ level: 'warn', key: 'disc:' + by, text: `${by === 'owner' ? 'المالك' : by}: خصومه ${(ratio * 100).toFixed(1)}% من مبيعاته في آخر 30 يوم، أعلى من المتوسط (${(shopRatio * 100).toFixed(1)}%).` });
  }
  const refunded = data.sales.filter((x) => x.refunded && cairoDay(x.refundedAt || x.at) >= since);
  const rByEmp = new Map(); for (const x of refunded) rByEmp.set(x.by, (rByEmp.get(x.by) || 0) + 1);
  for (const [by, n] of rByEmp) { const tot = byEmp.get(by)?.n || 0; if (n >= 3 && n / Math.max(1, tot + n) >= 0.1) out.push({ level: 'warn', key: 'ref:' + by, text: `${by}: ${n} مرتجع في آخر 30 يوم (${Math.round((n / (tot + n)) * 100)}% من فواتيره).` }); }
  const below = sales.filter((x) => { const c = x.items.reduce((t, l) => t + l.qty * (l.cost || 0), 0); return c > 0 && (x.total || 0) - (x.tax || 0) < c; });
  if (below.length) out.push({ level: 'bad', key: 'below', text: `${below.length} فاتورة اتباعت بأقل من تكلفتها في آخر 30 يوم (مثلًا فاتورة #${below[0].no}).` });
  for (const s of (data.shifts || []).filter((y) => y.status === 'closed' && Math.abs(y.variance || 0) >= 20 && cairoDay(y.closedAt || y.openedAt) >= since)) out.push({ level: 'bad', key: 'shift:' + s.id, text: `وردية ${s.actor || ''} اتقفلت بفرق ${s.variance > 0 ? 'زيادة' : 'عجز'} ${Math.abs(s.variance)} في الخزنة.` });
  const week = periodSales(data, cairoDay(now - 7 * DAY), cairoDay(now)).reduce((s, x) => s + x.total, 0);
  const prev = periodSales(data, cairoDay(now - 14 * DAY), cairoDay(now - 8 * DAY)).reduce((s, x) => s + x.total, 0);
  if (prev > 0 && week < prev * 0.6) out.push({ level: 'warn', key: 'drop', text: `مبيعات آخر 7 أيام (${r2(week)}) أقل من الأسبوع اللي قبله (${r2(prev)}) بأكتر من 40%.` });
  return out;
}

/** Free (offline) answers for common questions. Returns null when it does not understand. */
export function ruleAnswer(data, q, now = Date.now()) {
  const s = String(q || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const has = (...w) => w.some((x) => s.includes(x));
  const today = cairoDay(now), month = today.slice(0, 8) + '01', money = (n) => r2(n).toLocaleString('en-US');
  if (has('اكتر عميل', 'افضل عميل', 'احسن عميل')) { const t = summary(data, month, today).topCustomers[0]; return t ? `أكتر عميل اشترى الشهر ده: ${t.name} بمبلغ ${money(t.revenue)} في ${t.count} فاتورة.` : 'مفيش مبيعات لعملاء مسجّلين الشهر ده.'; }
  if (has('اكتر منتج', 'افضل منتج', 'اكتر صنف', 'اكتر حاجه')) { const t = summary(data, month, today).topProducts[0]; return t ? `أكتر صنف ربحًا الشهر ده: ${t.name} (ربح ${money(t.profit)} من ${t.qty} وحدة).` : 'مفيش مبيعات الشهر ده.'; }
  if (has('هيخلص', 'هتخلص', 'هتنفد', 'نقص', 'ناقص')) { const f = forecast(data, now).slice(0, 6); return f.length ? 'الأصناف اللي قربت تخلص:\n' + f.map((x) => `• ${x.name}: باقي ${x.stock} (يكفي حوالي ${x.daysLeft} يوم) ← اطلب ${x.suggestQty}`).join('\n') : 'مفيش أصناف هتخلص قريب حسب سرعة البيع.'; }
  if (has('دين', 'ديون', 'مديون', 'متاخر')) { const d = data.parties.filter((p) => p.type === 'customer' && p.balance > 0).sort((a, b) => b.balance - a.balance); return d.length ? `ديون العملاء ${money(d.reduce((x, p) => x + p.balance, 0))}. الأكبر: ` + d.slice(0, 5).map((p) => `${p.name} (${money(p.balance)})`).join('، ') : 'مفيش ديون على عملاء.'; }
  if (has('ربح', 'مكسب', 'صافي')) { const m = summary(data, month, today); return `الشهر ده لحد دلوقتي: مبيعات ${money(m.revenue)}، ربح البضاعة ${money(m.profit)}، مصروفات ${money(m.expenses)}، الصافي ${money(m.net)}.`; }
  if (has('مبيعات', 'بعت', 'ايراد')) { const d = summary(data, today, today), m = summary(data, month, today); return `النهارده: ${money(d.revenue)} في ${d.invoices} فاتورة. الشهر: ${money(m.revenue)} في ${m.invoices} فاتورة.`; }
  if (has('طلبات', 'اوردر', 'اوردرات')) { const o = (data.orders || []).filter((x) => ['new', 'preparing', 'out'].includes(x.status)); return o.length ? `فيه ${o.length} طلب مفتوح: ` + o.slice(0, 6).map((x) => `#${x.no} ${x.customerName || x.phone || ''} (${{ new: 'جديد', preparing: 'بيتجهّز', out: 'مع المندوب' }[x.status]})`).join('، ') : 'مفيش طلبات مفتوحة دلوقتي.'; }
  if (has('مصروف', 'مصاريف')) { const m = summary(data, month, today); return `مصروفات الشهر ده: ${money(m.expenses)}، وربح البضاعة ${money(m.profit)}.`; }
  if (has('امبارح', 'مبارح')) { const y = cairoDay(now - DAY); const d = summary(data, y, y); return `امبارح: ${money(d.revenue)} في ${d.invoices} فاتورة، وربح ${money(d.profit)}.`; }
  if (has('اعمل ايه', 'اعمل ايه النهارده', 'نصيحه', 'اقتراح')) { const a = actions(data, now); return a.length ? 'أهم حاجات تعملها:\n' + a.slice(0, 6).map((x) => '• ' + x.text).join('\n') : 'مفيش حاجة مستعجلة دلوقتي. كله ماشي تمام 👍'; }
  { const named = data.products.filter((p) => p.active !== false && s.includes(String(p.name).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي'))).slice(0, 3);
    if (named.length && has('رصيد', 'كام', 'فاضل', 'مخزون', 'باقي')) return named.map((p) => `${p.name}: الرصيد ${p.stock}${p.minStock && p.stock <= p.minStock ? ' (وصل للحد الأدنى)' : ''}، سعر البيع ${money(p.price)}.`).join('\n');
    const who = data.parties.filter((p) => p.name && s.includes(String(p.name).replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي'))).slice(0, 3);
    if (who.length) return who.map((p) => (p.type === 'supplier' ? `${p.name}: ليه عندنا ${money(Math.max(0, p.balance))} (لسه ما اتسددش).` : `${p.name}: ${p.balance > 0 ? `عليه ${money(p.balance)}` : 'مفيش عليه ديون'}.`)).join('\n'); } 
  if (has('موظف', 'كاشير')) { const e = summary(data, month, today).byEmployee; return e.length ? 'مبيعات الموظفين الشهر ده: ' + e.map((x) => `${x.name} (${money(x.revenue)})`).join('، ') : 'مفيش مبيعات الشهر ده.'; }
  return null;
}


/** Concrete things to do today, each with a reason. Rule based, works offline. */
export function actions(data, now = Date.now()) {
  const out = []; const money = (n) => r2(n).toLocaleString('en-US'); const DAYMS = 86400000;
  const sales = (data.sales || []).filter((x) => !x.refunded);
  const lastSale = new Map(), spend = new Map(), prodLast = new Map();
  for (const x of sales) {
    const t = Date.parse(x.at) || 0;
    if (x.partyId) { lastSale.set(x.partyId, Math.max(lastSale.get(x.partyId) || 0, t)); if (now - t < 180 * DAYMS) spend.set(x.partyId, (spend.get(x.partyId) || 0) + x.total); }
    for (const it of x.items || []) prodLast.set(it.productId, Math.max(prodLast.get(it.productId) || 0, t));
  }
  for (const o of data.orders || []) {
    const age = (now - Date.parse(o.createdAt)) / 60000;
    if (o.status === 'new' && age > 10) out.push({ kind: 'order', level: 'bad', text: `طلب #${o.no} (${o.customerName || o.phone || 'عميل'}) مستني ${Math.round(age)} دقيقة ومحدش بدأ فيه.`, page: 'orders' });
    if (o.status === 'out' && age > 180) out.push({ kind: 'order', level: 'warn', text: `طلب #${o.no} مع المندوب ${o.courierName} بقاله ${Math.round(age / 60)} ساعة ولسه ماتسلّمش.`, page: 'orders' });
  }
  for (const p of data.parties.filter((x) => x.type === 'customer' && x.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 5)) {
    const days = lastSale.get(p.id) ? Math.round((now - lastSale.get(p.id)) / DAYMS) : null;
    out.push({ kind: 'debt', level: p.balance > 0 && (days === null || days > 14) ? 'warn' : 'info', text: `${p.name} عليه ${money(p.balance)}${days !== null ? ` (آخر شراء من ${days} يوم)` : ''}. ذكّره بالسداد.`, phone: p.phone || '', page: 'customers' });
  }
  const vips = [...spend.entries()].filter(([id, v]) => v >= 3000 && now - (lastSale.get(id) || 0) > 30 * DAYMS).sort((a, b) => b[1] - a[1]).slice(0, 3);
  for (const [id, v] of vips) { const p = data.parties.find((x) => x.id === id); if (p) out.push({ kind: 'vip', level: 'info', text: `${p.name} اشترى بـ ${money(v)} في آخر 6 شهور، بس بقاله أكتر من شهر ماجاش. ابعتله عرض.`, phone: p.phone || '', page: 'customers' }); }
  const dead = data.products.filter((p) => p.active !== false && p.stock > 0 && p.cost > 0 && now - (prodLast.get(p.id) || Date.parse(p.createdAt) || 0) > 60 * DAYMS).sort((a, b) => b.stock * b.cost - a.stock * a.cost).slice(0, 3);
  for (const p of dead) out.push({ kind: 'dead', level: 'info', text: `${p.name}: واقف بقاله 60 يوم ومحبوس فيه ${money(p.stock * p.cost)}. اعمل عليه عرض.`, page: 'products' });
  const thin = data.products.filter((p) => p.active !== false && p.price > 0 && p.cost > 0 && (p.price - p.cost) / p.price < 0.1).slice(0, 3);
  for (const p of thin) out.push({ kind: 'margin', level: 'warn', text: `${p.name}: هامش الربح أقل من 10% (بيع ${money(p.price)} وتكلفة ${money(p.cost)}). راجع السعر.`, page: 'products' });
  try {
    const names = new Map(data.products.map((p) => [p.id, p.name]));
    const ex = getExpiringBatches(data, 14).filter((b) => b.isExpired || b.isExpiringSoon).sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate))).slice(0, 4);
    for (const b of ex) out.unshift({ kind: 'expiry', level: b.isExpired ? 'bad' : 'warn', text: `${names.get(b.productId) || 'صنف'}: ${b.qty} قطعة ${b.isExpired ? 'انتهت صلاحيتها' : 'هتنتهي صلاحيتها'} (${String(b.expiryDate).slice(0, 10)}). ${b.isExpired ? 'شيلها من الرف.' : 'اعمل عليها عرض.'}`, page: 'products' });
  } catch { /* data without batches */ }
  return out.slice(0, 14);
}

export function snapshot(data, now = Date.now()) {
  const today = cairoDay(now), d30 = cairoDay(now - 30 * DAY), d90 = cairoDay(now - 90 * DAY);
  return {
    today, currency: data.settings.currency || 'EGP',
    last30: summary(data, d30, today), last90: { revenue: summary(data, d90, today).revenue, profit: summary(data, d90, today).profit },
    receivables: r2(data.parties.filter((p) => p.type === 'customer').reduce((s, p) => s + Math.max(0, p.balance), 0)),
    payables: r2(data.parties.filter((p) => p.type === 'supplier').reduce((s, p) => s + Math.max(0, p.balance), 0)),
    topDebtors: data.parties.filter((p) => p.type === 'customer' && p.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 8).map((p) => ({ name: p.name, owes: r2(p.balance) })),
    lowStock: forecast(data, now).slice(0, 15), actions: actions(data, now).map((a) => a.text), openOrders: (data.orders || []).filter((o) => ['new', 'preparing', 'out'].includes(o.status)).length, anomalies: anomalies(data, now).map((a) => a.text),
    inventoryValue: r2(data.products.filter((p) => p.active !== false).reduce((s, p) => s + Math.max(0, p.stock) * p.cost, 0)),
  };
}

export async function claudeAsk({ fetchImpl, key, model, question, snap }) {
  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(25000),
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 900, system: 'إنت مساعد ذكي لصاحب محل. جاوب بالعربي المصري المبسّط وباختصار، اعتمادًا على بيانات المحل في الرسالة فقط. لو الإجابة مش في البيانات قول كده ومتخترعش أرقام.', messages: [{ role: 'user', content: `بيانات المحل (JSON):\n${JSON.stringify(snap)}\n\nالسؤال: ${question}` }] }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body?.error?.message || `خطأ من خدمة الذكاء الاصطناعي (${res.status})`), { status: 502 });
  return (body.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
}
