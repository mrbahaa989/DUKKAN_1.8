// Owner alerts and automatic reports. Every message lands in an inbox first; it is then sent through the
// WhatsApp Cloud API when the owner configured it, otherwise it waits for a one-tap "send on WhatsApp" link.
import crypto from 'node:crypto';
import { normalizeWhatsAppRecipient, buildWhatsAppTextPayload } from './whatsapp.js';
import { summary, forecast, anomalies, actions, claudeAsk, snapshot } from './insights.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const DAY = 864e5;
const cairo = (d = Date.now()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, month: `${p.year}-${p.month}`, wd: p.weekday };
};
const dayShift = (n, from = Date.now()) => cairo(from - n * DAY).day;
export const DEFAULTS = { ownerPhone: '', managerPhone: '', mode: 'link', token: '', phoneId: '', apiVersion: 'v21.0', templateName: '', templateLang: 'ar', claudeKey: '', claudeModel: 'claude-sonnet-5-5', aiSummary: false, hour: 9, weeklyDay: 'Fri', events: { instant: true, stock: true, weekly: true, monthly: true, orders: true, anomaly: true, debts: true, expiry: true }, bigDiscountPct: 20 };

export function createNotify(ctx) {
  const { data, save, books, fetchImpl, env } = ctx;
  const cfg = () => { data.notify = { ...DEFAULTS, ...(data.notify || {}), events: { ...DEFAULTS.events, ...(data.notify?.events || {}) } }; return data.notify; };
  const state = () => { cfg(); data.notifyState ||= { lowNotified: {}, lastWeekly: '', lastMonthly: '', fired: {} }; return data.notifyState; };
  const inbox = () => (data.notifications ||= []);
  const money = (n) => r2(n).toLocaleString('en-US');

  function publicSettings() {
    const c = cfg();
    return { ...c, token: '', claudeKey: '', hasToken: Boolean(c.token || env.WHATSAPP_ACCESS_TOKEN), hasClaudeKey: Boolean(c.claudeKey || env.ANTHROPIC_API_KEY), apiReady: apiReady() };
  }
  // Egyptian local numbers (010...) become international (2010...) because the Cloud API only accepts the latter.
  const intl = (raw) => { let d = String(raw || '').replace(/[٠-٩]/g, (x) => '٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '20' + d.slice(1); return normalizeWhatsAppRecipient(d); };
  const recipients = () => { const c = cfg(); return [...new Set([c.ownerPhone, c.managerPhone].map(intl).filter(Boolean))]; };
  const apiReady = () => { const c = cfg(); return c.mode === 'api' && Boolean((c.token || env.WHATSAPP_ACCESS_TOKEN) && (c.phoneId || env.WHATSAPP_PHONE_NUMBER_ID) && recipients().length); };
  function updateSettings(b) {
    const c = cfg();
    for (const k of ['ownerPhone', 'managerPhone', 'mode', 'phoneId', 'apiVersion', 'templateName', 'templateLang', 'claudeModel']) if (b[k] !== undefined) c[k] = String(b[k]).trim().slice(0, 80);
    if (b.token) c.token = String(b.token).trim().slice(0, 600);
    if (b.claudeKey) c.claudeKey = String(b.claudeKey).trim().slice(0, 300);
    if (b.clearClaudeKey) c.claudeKey = '';
    if (b.clearToken) c.token = '';
    if (b.aiSummary !== undefined) c.aiSummary = Boolean(b.aiSummary);
    if (b.hour !== undefined) c.hour = Math.min(23, Math.max(0, Number(b.hour) || 9));
    if (['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(b.weeklyDay)) c.weeklyDay = b.weeklyDay;
    if (b.bigDiscountPct !== undefined) c.bigDiscountPct = Math.min(100, Math.max(1, Number(b.bigDiscountPct) || 20));
    if (b.events && typeof b.events === 'object') for (const k of Object.keys(DEFAULTS.events)) if (b.events[k] !== undefined) c.events[k] = Boolean(b.events[k]);
    if (!['link', 'api'].includes(c.mode)) c.mode = 'link';
  }

  async function sendApi(text) {
    const c = cfg(); const token = c.token || env.WHATSAPP_ACCESS_TOKEN, phoneId = c.phoneId || env.WHATSAPP_PHONE_NUMBER_ID;
    const ok = [], bad = [];
    for (const to of recipients()) {
      const payload = c.templateName
        ? { messaging_product: 'whatsapp', to, type: 'template', template: { name: c.templateName, language: { code: c.templateLang || 'ar' }, components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/[\r\n\t]+/g, ' | ').replace(/ {5,}/g, '    ').slice(0, 1000) }] }] } }
        : buildWhatsAppTextPayload(to, text.slice(0, 4000));
      try {
        const res = await fetchImpl(`https://graph.facebook.com/${encodeURIComponent(c.apiVersion || 'v21.0')}/${encodeURIComponent(phoneId)}/messages`, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) bad.push(body?.error?.message || `واتساب رفض الرسالة (${res.status})`); else ok.push(body?.messages?.[0]?.id || '');
      } catch (e) { bad.push(String(e.message || e)); }
    }
    if (!ok.length) throw new Error(bad[0] || 'مفيش رقم مستلم');
    return { id: ok[0], failed: bad.length };
  }

  /** Free-text message to a customer. Sends through the Cloud API when credentials exist, else returns a wa.me link. */
  async function sendText(to, text) {
    const c = cfg(); const token = c.token || env.WHATSAPP_ACCESS_TOKEN, phoneId = c.phoneId || env.WHATSAPP_PHONE_NUMBER_ID;
    const link = `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
    if (!token || !phoneId) return { sent: false, link };
    try {
      const res = await fetchImpl(`https://graph.facebook.com/${encodeURIComponent(c.apiVersion || 'v21.0')}/${encodeURIComponent(phoneId)}/messages`, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(buildWhatsAppTextPayload(to, text.slice(0, 4000))) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { sent: false, link, error: body?.error?.message || `واتساب رفض الرسالة (${res.status})` };
      return { sent: true, id: body?.messages?.[0]?.id || '' };
    } catch (e) { return { sent: false, link, error: String(e.message || e).slice(0, 160) }; }
  }

  /** Adds a message to the inbox and tries to deliver it. Never throws. */
  async function push(kind, title, text, { key = '' } = {}) {
    const st = state();
    if (key) { if (st.fired[key]) return null; st.fired[key] = Date.now(); const ks = Object.keys(st.fired); if (ks.length > 500) for (const k of ks.slice(0, ks.length - 500)) delete st.fired[k]; }
    const n = { id: crypto.randomUUID(), at: new Date().toISOString(), kind, title, text, status: 'pending', via: '', error: '' };
    inbox().unshift(n); if (inbox().length > 300) inbox().length = 300;
    if (apiReady()) {
      try { await sendApi(`*${title}*\n${text}`); n.status = 'sent'; n.via = 'api'; } catch (e) { n.status = 'failed'; n.error = String(e.message || e).slice(0, 200); }
    }
    save();
    return n;
  }

  // ---- reports
  async function buildReport(kind, now = Date.now()) {
    const today = cairo(now).day;
    const firstThis = Date.parse(today.slice(0, 7) + '-01T12:00:00Z'), lastPrev = cairo(firstThis - DAY).day;
    const [from, to, label] = kind === 'monthly' ? [lastPrev.slice(0, 7) + '-01', lastPrev, 'تقرير شهر ' + lastPrev.slice(0, 7)] : kind === 'daily' ? [today, today, 'تقرير اليوم'] : [dayShift(7, now), dayShift(1, now), 'التقرير الأسبوعي'];
    const span = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
    const prevTo = cairo(Date.parse(from + 'T12:00:00Z') - DAY).day, prevFrom = cairo(Date.parse(from + 'T12:00:00Z') - span * DAY).day;
    const cur = summary(data, from, to), prev = summary(data, prevFrom, prevTo);
    const pct = prev.revenue ? Math.round(((cur.revenue - prev.revenue) / prev.revenue) * 100) : null;
    const ar = data.parties.filter((p) => p.type === 'customer' && p.balance > 0).sort((a, b) => b.balance - a.balance);
    const low = forecast(data, now, 14).slice(0, 5), flags = anomalies(data, now).slice(0, 4);
    const lines = [`📅 ${from} ← ${to}`, `💰 المبيعات: ${money(cur.revenue)} (${cur.invoices} فاتورة)${pct === null ? '' : ` — ${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}% عن الفترة اللي قبلها`}`, `📈 ربح البضاعة: ${money(cur.profit)} | مصروفات: ${money(cur.expenses)} | الصافي: ${money(cur.net)}`];
    if (cur.refunds) lines.push(`↩️ مرتجعات: ${cur.refunds} (${money(cur.refundsValue)})`);
    if (cur.topProducts.length) lines.push('⭐ الأعلى ربحًا: ' + cur.topProducts.slice(0, 3).map((x) => `${x.name} (${money(x.profit)})`).join('، '));
    lines.push(`🧾 ديون العملاء: ${money(ar.reduce((s, p) => s + p.balance, 0))}` + (ar.length ? ' — الأكبر: ' + ar.slice(0, 3).map((p) => `${p.name} (${money(p.balance)})`).join('، ') : ''));
    const cash = books?.trialBalance ? books.trialBalance().rows.find((r) => r.code === '1010')?.balance ?? null : null;
    if (cash !== null && Number.isFinite(cash)) lines.push(`🏦 رصيد الخزنة: ${money(cash)}`);
    if (low.length) lines.push('📦 قربت تخلص: ' + low.map((x) => `${x.name} (${Math.round(x.daysLeft)} يوم)`).join('، '));
    if (flags.length) lines.push('⚠️ لفت نظري: ' + flags.map((f) => f.text).join(' ◾ '));
    let text = lines.join('\n');
    const c = cfg(), key = c.claudeKey || env.ANTHROPIC_API_KEY;
    if (c.aiSummary && key) { try { const a = await claudeAsk({ fetchImpl, key, model: c.claudeModel, question: 'اكتب تحليل قصير (3 جمل) لتقرير الفترة ده وإيه أهم حاجة أعملها: ' + text, snap: snapshot(data, now) }); if (a) text += '\n\n🤖 تحليل ذكي:\n' + a; } catch { /* the plain report is still useful */ } }
    return { title: label, text };
  }

  async function sendReport(kind, { now = Date.now(), key = '' } = {}) { const r = await buildReport(kind, now); return push('report', r.title, r.text, { key }); }

  /** Runs every few minutes: low-stock alerts, weekly and monthly reports. */
  async function tick(now = Date.now()) {
    const c = cfg(), st = state(), t = cairo(now);
    if (c.events.stock) {
      const fresh = [];
      for (const p of data.products) {
        if (p.active === false || !(p.minStock > 0)) { delete st.lowNotified[p.id]; continue; }
        if (p.stock <= p.minStock) { if (!st.lowNotified[p.id]) { st.lowNotified[p.id] = 1; fresh.push(p); } } else delete st.lowNotified[p.id];
      }
      if (fresh.length) await push('stock', 'نقص مخزون', fresh.slice(0, 15).map((p) => `• ${p.name}: باقي ${p.stock} (الحد ${p.minStock})`).join('\n') + (fresh.length > 15 ? `\nو${fresh.length - 15} صنف تاني` : ''));
    }
    if (c.events.orders) {
      for (const o of data.orders || []) {
        const age = (now - Date.parse(o.createdAt)) / 60000;
        if (o.status === 'new' && age >= 10) await push('order', 'طلب مستني بقاله فترة', `طلب #${o.no} من ${o.customerName || o.phone || 'عميل'} بقاله ${Math.round(age)} دقيقة ومحدش بدأ فيه.`, { key: 'stale:' + o.id });
        if (o.status === 'out' && age >= 180) await push('order', 'طلب متأخر مع المندوب', `طلب #${o.no} مع ${o.courierName} بقاله ${Math.round(age / 60)} ساعة ولسه ماتسلّمش.`, { key: 'late:' + o.id });
      }
    }
    if (c.events.anomaly) {
      for (const a of anomalies(data, now)) if (a.level !== 'info') await push('anomaly', 'حاجة غريبة', a.text, { key: `anom:${a.text.slice(0, 40)}` });
    }
    if (c.events.expiry && t.hour >= c.hour && st.lastExpiry !== t.day) {
      st.lastExpiry = t.day;
      const ex = actions(data, now).filter((a) => a.kind === 'expiry');
      if (ex.length) await push('expiry', 'صلاحية منتجات', ex.map((a) => '• ' + a.text).join('\n'));
    }
    if (c.events.debts && t.hour >= c.hour && st.lastDebts !== t.day) {
      st.lastDebts = t.day;
      const late = actions(data, now).filter((a) => a.kind === 'debt' && a.level === 'warn');
      if (late.length) await push('debts', 'ديون متأخرة', late.map((a) => '• ' + a.text).join('\n'));
    }
    if (t.hour >= c.hour) {
      if (c.events.weekly && t.wd === c.weeklyDay && st.lastWeekly !== t.day) { st.lastWeekly = t.day; await sendReport('weekly', { now }); }
      if (c.events.monthly && t.day.endsWith('-01') && st.lastMonthly !== t.month) { st.lastMonthly = t.month; await sendReport('monthly', { now }); }
    }
    save();
  }

  // ---- instant events
  const event = {
    sale(x) {
      const c = cfg(); if (!c.events.instant || !x) return;
      const pct = x.subtotal > 0 ? ((x.discount || 0) / x.subtotal) * 100 : 0;
      if (pct >= c.bigDiscountPct && (x.discount || 0) > 0) push('discount', 'خصم كبير', `فاتورة #${x.no} بخصم ${money(x.discount)} (${Math.round(pct)}%) — ${x.by === 'owner' ? 'المالك' : x.by}`, { key: 'disc:' + x.no });
      const net = (x.total || 0) - (x.tax || 0), cost = x.items.reduce((t, l) => t + l.qty * (l.cost || 0), 0);
      if (cost > 0 && net < cost) push('below-cost', 'بيع تحت التكلفة', `فاتورة #${x.no}: اتباعت بـ ${money(net)} وتكلفتها ${money(cost)} (خسارة ${money(cost - net)}) — ${x.by === 'owner' ? 'المالك' : x.by}`, { key: 'below:' + x.no });
    },
    refund(x, by) { if (cfg().events.instant) push('refund', 'مرتجع', `فاتورة #${x.no} اترجعت بقيمة ${money(x.total)} — بواسطة ${by === 'owner' ? 'المالك' : by}`, { key: 'ref:' + x.no }); },
    shiftClosed(s) { if (cfg().events.instant && Math.abs(s.variance || 0) >= 1) push('shift', 'قفل وردية بفرق', `وردية ${s.actor || ''}: ${s.variance > 0 ? 'زيادة' : 'عجز'} ${money(Math.abs(s.variance))} في الخزنة (متوقع ${money(s.expectedCash)} / معدود ${money(s.closingCash)})`, { key: 'shift:' + s.id }); },
  };

  return { sendText, cfg, publicSettings, updateSettings, push, tick, sendReport, buildReport, event, inbox, apiReady };
}
