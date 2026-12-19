/* Dukkan (دكان): point of sale and inventory — Bahaa Adam */
(function () {
  'use strict';
  const STR = {
    ar: {
      pos: 'الكاشير', products: 'المنتجات', sales: 'المبيعات', report: 'التقارير', settings: 'الإعدادات', restaurant: 'المطاعم',
      ops: 'الجهات والعمليات', logout: 'خروج', lang: 'English',
      setupTitle: 'أهلاً بيك في دكان', setupLead: 'كاشير ودكان لمحلك: باركود من الكاميرا أو الجهاز، فاتورة، مخزون بينقص لوحده، وتنبيه لما حاجة تخلص.', biz: 'اسم المحل', password: 'كلمة السر', pwHint: '8 حروف على الأقل', start: 'ابدأ', loginTitle: 'تسجيل الدخول', login: 'دخول', loginHint: 'الكاشير يدخل بالرقم السري بتاعه.',
      scanPh: 'امسح الباركود أو اكتب اسم المنتج', camera: '📷 كاميرا', camOff: 'المتصفح ده مش بيدعم قراية الباركود بالكاميرا. استخدم قارئ باركود USB أو اكتب الكود.', all: 'الكل', notFound: 'المنتج ده مش موجود', stockLeft: 'باقي', cart: 'الفاتورة', empty: 'امسح أو اختار منتج', discount: 'خصم', subtotal: 'المجموع', tax: 'ضريبة', total: 'الإجمالي', m_cash: 'كاش', m_card: 'كارت', m_wallet: 'محفظة', m_credit: 'آجل', received: 'المدفوع', change: 'الباقي للعميل', customer: 'اسم العميل (اختياري)', payBtn: 'دفع وطباعة', clear: 'مسح', saleDone: 'فاتورة #{n} ✓', receipt: 'فاتورة', cashier: 'الكاشير', noStock: 'مفيش رصيد كفاية',
      name: 'الاسم', barcode: 'الباركود', sku: 'الكود الفريد (يتولد تلقائيًا لو فاضي)', category: 'القسم', unit: 'الوحدة', price: 'سعر البيع', cost: 'التكلفة', stock: 'الرصيد', minStock: 'الحد الأدنى', addProduct: '+ منتج', save: 'حفظ', saved: 'اتحفظ ✓', close: 'إغلاق', del: 'إيقاف', delQ: 'متأكد؟', lowOnly: 'اللي قرب يخلص بس', search: 'دوّر', importCsv: 'استيراد CSV', importHint: 'أعمدة: الاسم، الباركود، الكود، القسم، الوحدة، السعر، التكلفة، الكمية، الحد الأدنى', imported: 'اتضاف {c} واتحدّث {u}', receive: 'استلام بضاعة', count: 'جرد', labels: 'طباعة ملصقات', supplier: 'المورد', ref: 'رقم الفاتورة', qty: 'الكمية', addLine: '+ صنف', moves: 'حركة المنتج', mv_sale: 'بيع', mv_purchase: 'شراء', mv_adjust: 'تسوية', mv_return: 'مرتجع', mv_online: 'أونلاين', countHint: 'اكتب الكمية الحقيقية اللي على الرف، والفرق هيتسجّل تسوية.', margin: 'هامش', exportCsv: 'تصدير CSV', copies: 'عدد النسخ', print: 'اطبع', lowBadge: 'قرب يخلص', outBadge: 'خلص',
      day: 'اليوم', count2: 'عدد الفواتير', cashTotal: 'كاش في الدرج', refund: 'مرتجع', refunded: 'اترجعت', refundQ: 'ترجّع الفاتورة كلها وتزوّد المخزون؟', reprint: 'إعادة طباعة', items: 'الأصناف', time: 'الوقت', method: 'الدفع', noSales: 'مفيش مبيعات في اليوم ده.',
      today: 'النهارده', month: 'الشهر ده', revenue: 'المبيعات', profit: 'المكسب', avgTicket: 'متوسط الفاتورة', invoices: 'فاتورة', last30: 'المبيعات آخر 30 يوم', top: 'الأكثر مبيعاً', byCat: 'حسب القسم', lowList: 'محتاج تطلبه', stockValue: 'قيمة المخزون بالتكلفة', retail: 'بسعر البيع', outN: 'منتج خلص', from: 'من', to: 'لحد', byHour: 'المبيعات حسب الساعة', byMethod: 'طرق الدفع', refunds: 'مرتجعات',
      general: 'عام', phone: 'التليفون', address: 'العنوان', currency: 'العملة', tz: 'المنطقة الزمنية', taxRate: 'الضريبة %', taxIncluded: 'الأسعار شاملة الضريبة', allowNegative: 'اسمح بالبيع لو الرصيد صفر', footer: 'آخر سطر في الفاتورة', categories: 'الأقسام (سطر لكل قسم)', units: 'الوحدات (سطر لكل وحدة)', staffPin: 'رقم سري للكاشير (فاضي = مقفول)', staffHint: 'الكاشير يبيع ويستلم بضاعة ويجرد. مايشوفش التكلفة ولا التقارير، ومايقدرش يعمل مرتجع.', integrations: 'الربط', webhook: 'ابعت كل فاتورة لـ (مثلاً رابط الطلبات في رصيد)', hook: 'طلبات Dukkan أو Wakeel تنقّص المخزون: حط الرابط ده في إعدادات الـ Webhook', copy: 'نسخ', copied: 'اتنسخ ✓', pwTitle: 'تغيير كلمة السر', current: 'الحالية', next: 'الجديدة', changePw: 'تغيير',
    },
    en: {
      pos: 'Checkout', products: 'Products', sales: 'Sales', report: 'Reports', settings: 'Settings', restaurant: 'Restaurant',
      ops: 'Parties & Ops', logout: 'Sign out', lang: 'العربية',
      setupTitle: 'Welcome to Dukkan', setupLead: 'Checkout and stock for your shop: barcodes from a scanner or the camera, receipts, stock that updates itself, and alerts when something runs low.', biz: 'Shop name', password: 'Password', pwHint: 'At least 8 characters', start: 'Get started', loginTitle: 'Sign in', login: 'Sign in', loginHint: 'Cashiers sign in with their PIN.',
      scanPh: 'Scan a barcode or type a product name', camera: '📷 Camera', camOff: 'This browser cannot read barcodes with the camera. Use a USB scanner or type the code.', all: 'All', notFound: 'Product not found', stockLeft: 'left', cart: 'Sale', empty: 'Scan or tap a product', discount: 'Discount', subtotal: 'Subtotal', tax: 'Tax', total: 'Total', m_cash: 'Cash', m_card: 'Card', m_wallet: 'Wallet', m_credit: 'On credit', received: 'Received', change: 'Change', customer: 'Customer name (optional)', payBtn: 'Pay and print', clear: 'Clear', saleDone: 'Sale #{n} ✓', receipt: 'Receipt', cashier: 'Cashier', noStock: 'Not enough stock',
      name: 'Name', barcode: 'Barcode', sku: 'Unique code (auto-generated if blank)', category: 'Category', unit: 'Unit', price: 'Price', cost: 'Cost', stock: 'Stock', minStock: 'Reorder at', addProduct: '+ Product', save: 'Save', saved: 'Saved ✓', close: 'Close', del: 'Deactivate', delQ: 'Are you sure?', lowOnly: 'Running low only', search: 'Search', importCsv: 'Import CSV', importHint: 'Columns: name, barcode, sku, category, unit, price, cost, stock, min', imported: '{c} added, {u} updated', receive: 'Receive stock', count: 'Stock count', labels: 'Print labels', supplier: 'Supplier', ref: 'Invoice no.', qty: 'Qty', addLine: '+ Line', moves: 'Stock history', mv_sale: 'Sale', mv_purchase: 'Purchase', mv_adjust: 'Adjustment', mv_return: 'Return', mv_online: 'Online', countHint: 'Type the real quantity on the shelf; the difference is recorded as an adjustment.', margin: 'Margin', exportCsv: 'Export CSV', copies: 'Copies', print: 'Print', lowBadge: 'Low', outBadge: 'Out',
      day: 'Day', count2: 'Sales', cashTotal: 'Cash in drawer', refund: 'Return', refunded: 'Returned', refundQ: 'Return the whole sale and put the items back in stock?', reprint: 'Reprint', items: 'Items', time: 'Time', method: 'Payment', noSales: 'No sales on this day.',
      today: 'Today', month: 'This month', revenue: 'Sales', profit: 'Profit', avgTicket: 'Average sale', invoices: 'sales', last30: 'Sales, last 30 days', top: 'Best sellers', byCat: 'By category', lowList: 'To reorder', stockValue: 'Stock value at cost', retail: 'at retail', outN: 'sold out', from: 'From', to: 'To', byHour: 'Sales by hour', byMethod: 'Payment methods', refunds: 'Returns',
      general: 'General', phone: 'Phone', address: 'Address', currency: 'Currency', tz: 'Time zone', taxRate: 'Tax %', taxIncluded: 'Prices include tax', allowNegative: 'Allow selling with zero stock', footer: 'Receipt footer', categories: 'Categories (one per line)', units: 'Units (one per line)', staffPin: 'Cashier PIN (empty = off)', staffHint: 'Cashiers can sell, receive stock and count. They cannot see costs or reports, or make returns.', integrations: 'Connections', webhook: 'Send every sale to (for example Raseed’s order link)', hook: 'Dukkan or Wakeel orders reduce stock: paste this in their webhook setting', copy: 'Copy', copied: 'Copied ✓', pwTitle: 'Change password', current: 'Current', next: 'New', changePw: 'Change',
    },
  };
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
  let lang = 'ar';
  const t = (k) => STR[lang][k] ?? k;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');
  let session = null, B = null, catalog = [], cart = [], disc = 0, down = 0, payMethod = 'cash', cat = '', showAll = false, rp = 0;
  async function api(p, opts = {}) {
    let res;
    try {
    res = await fetch(p, { method: opts.method || 'GET', headers: opts.raw ? {} : opts.body !== undefined ? { 'content-type': 'application/json' } : {}, body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
    } catch (e) { throw Object.assign(new Error('مفيش اتصال بالسيرفر'), { offline: true }); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && p !== '/api/login' && p !== '/api/password') { boot(); throw new Error(data.error); }
    if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { data });
    return data;
  }
  const toast = (m) => { const el = $('#toast'); el.textContent = m; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2400); };
  const loc = () => (lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
  const num = (n) => Number(n || 0).toLocaleString(loc(), { maximumFractionDigits: 2 });
  const money = (n) => `${num(n)} <span class="small muted">${esc(B?.currency || '')}</span>`;
  const owner = () => B?.role === 'owner';
  const can = (perm) => owner() || (B?.perms || []).includes(perm);
  function beep(ok) { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(); o.frequency.value = ok ? 1200 : 300; o.connect(c.destination); o.start(); o.stop(c.currentTime + 0.08); } catch { /* no audio */ } }
  function dialog(html, wide) {
    const d = document.createElement('dialog');
    d.innerHTML = html;
    d.style.cssText = `border:1px solid var(--line);border-radius:16px;background:var(--surface);color:var(--ink);width:min(94vw,${wide ? 900 : 560}px)`;
    document.body.appendChild(d);
    d.showModal();
    d.addEventListener('close', () => d.remove());
    $$('[data-close]', d).forEach((b) => (b.onclick = () => d.close()));
    return d;
  }

  // ---------- offline sales queue ----------
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  function localQuote() {
    const sub = round2(cart.reduce((x, l) => x + l.qty * l.price, 0));
    const d = Math.min(sub, Math.max(0, round2(disc)));
    const r = Number(B?.taxRate || 0) / 100;
    const net = sub - d;
    const tax = r ? (B.taxIncluded ? round2(net - net / (1 + r)) : round2(net * r)) : 0;
    return { subtotal: sub, discount: d, tax, total: r && !B.taxIncluded ? round2(net + tax) : round2(net) };
  }
  const readQ = () => { try { return JSON.parse(get('dk_queue') || '[]'); } catch { return []; } };
  const writeQ = (q) => { set('dk_queue', JSON.stringify(q)); drawSyncBar(); };
  let syncing = false;
  async function syncQueue() {
    if (syncing || !session?.authed) return;
    syncing = true;
    try {
      for (const it of readQ().filter((x) => !x.error)) {
        try {
          await api('/api/sales', { method: 'POST', body: { ...it.body, clientId: it.clientId } });
          writeQ(readQ().filter((x) => x.clientId !== it.clientId));
        } catch (e) {
          if (e.offline) break;
          writeQ(readQ().map((x) => (x.clientId === it.clientId ? { ...x, error: e.message } : x)));
        }
      }
    } finally { syncing = false; }
  }
  function drawSyncBar() {
    $('.syncbar')?.remove();
    const q = readQ();
    if (!q.length && navigator.onLine) return;
    const bad = q.filter((x) => x.error).length;
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'syncbar' + (bad ? ' bad' : '');
    el.textContent = !navigator.onLine ? `أوفلاين${q.length ? ` · ${q.length} فاتورة مستنية` : ''}` : bad ? `${bad} فاتورة محتاجة مراجعة` : `بنرفع ${q.length} فاتورة...`;
    el.onclick = () => {
      const d = dialog(`<div class="stack"><h2 style="margin:0">فواتير مستنية الرفع</h2>${q.length ? q.map((x) => `<div class="card"><b>${num(x.total)} ${esc(B?.currency || '')}</b> · ${new Date(x.at).toLocaleString(loc())}<div class="small muted">${x.items.map((i) => esc(i)).join('، ')}</div>${x.error ? `<div class="err">${esc(x.error)}</div>` : '<div class="small muted">مستنية الاتصال</div>'}<div class="row" style="margin-top:6px"><button class="btn sm" data-retry="${x.clientId}" type="button">إعادة المحاولة</button><button class="btn sm danger" data-drop="${x.clientId}" type="button">حذف</button></div></div>`).join('') : '<p class="muted">مفيش حاجة مستنية ✓</p>'}<button class="btn" data-close type="button">إغلاق</button></div>`);
      $$('[data-retry]', d).forEach((b) => (b.onclick = () => { writeQ(readQ().map((x) => (x.clientId === b.dataset.retry ? { ...x, error: '' } : x))); d.close(); syncQueue(); }));
      $$('[data-drop]', d).forEach((b) => (b.onclick = () => { if (confirm('تحذف الفاتورة دي نهائيًا؟ لن تتسجل.')) { writeQ(readQ().filter((x) => x.clientId !== b.dataset.drop)); d.close(); } }));
    };
    document.body.appendChild(el);
  }
  window.addEventListener('online', () => { drawSyncBar(); syncQueue(); });
  window.addEventListener('offline', drawSyncBar);
  setInterval(() => { if (readQ().length && navigator.onLine) syncQueue(); }, 20000);

  // ---------- new-order watcher: badge, title count and a short beep ----------
  let orderTimer = null, lastNew = null;
  function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.15; o.start(); setTimeout(() => { o.stop(); c.close(); }, 350); } catch {} }
  function setBadge(n) {
    $$('a[href="#orders"]').forEach((a) => { let b = a.querySelector('.nbadge'); if (n && !b) { b = document.createElement('b'); b.className = 'nbadge'; a.appendChild(b); } if (b) { b.textContent = n; b.hidden = !n; } });
    document.title = (n ? `(${n}) ` : '') + document.title.replace(/^\(\d+\) /, '');
  }
  window.DK_ordersBadge = () => { lastNew = null; pollOrders(true); };
  async function pollOrders(quiet) {
    try {
      if (!session?.authed || !can('sell')) return;
      const s = await api('/api/orders/summary'); const n = s.new || 0;
      setBadge(n);
      if (!quiet && lastNew !== null && n > lastNew) { beep(); toast(`وصل طلب جديد (${n})`); if (page() === 'orders') route(); }
      lastNew = n;
    } catch {}
  }
  function startOrderWatch() { clearInterval(orderTimer); lastNew = null; if (!can('sell')) return; pollOrders(true); orderTimer = setInterval(() => pollOrders(false), 15000); }

  async function boot() {
    document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    session = await api('/api/session').catch((e) => (e.offline && get('dk_basics') ? { authed: true, offline: true } : {}));
    if (session.needsSetup) return auth(true);
    if (!session.authed) return auth(false);
    if (session.offline) { B = JSON.parse(get('dk_basics')); toast('شغال أوفلاين'); } else { B = await api('/api/basics'); set('dk_basics', JSON.stringify(B)); }
    shell(); route(); syncQueue(); drawSyncBar(); startOrderWatch();
    $('.licbar')?.remove();
    if (owner()) api('/api/license').then(({ license: l }) => {
      const msg = l.status === 'expired' ? 'انتهى الترخيص: البيع واقف. فعّل نسخة من «النسخ الاحتياطي والترخيص».' : l.status === 'trial' && l.daysLeft <= 7 ? `فترة التجربة هتخلص بعد ${l.daysLeft} يوم.` : l.status === 'active' && l.daysLeft != null && l.daysLeft <= 7 ? `الترخيص هيخلص بعد ${l.daysLeft} يوم.` : '';
      if (msg) document.body.insertAdjacentHTML('afterbegin', `<a class="licbar" href="#system">${msg} اضغط للتفعيل</a>`);
    }).catch(() => {});
  }
  function auth(setup) {
    app.innerHTML = `<div class="auth"><form class="card" id="f"><div class="brand"><img src="favicon.svg" alt="">دكان <span class="muted small">Dukkan</span></div>
      <h1>${setup ? t('setupTitle') : t('loginTitle')}</h1>${setup ? `<p class="muted">${t('setupLead')}</p><label class="field" for="b">${t('biz')}<input type="text" id="b" required></label>
      <p class="muted small" style="margin:4px 0 0">اختار نوع النشاط وهنجهز لك الأقسام والوحدات المناسبة.</p>
      <label class="field">نوع النشاط<select id="businessType"><option value="general">محل تجاري عام</option><option value="spice_shop">عطارة</option><option value="mini_market">ميني ماركت</option><option value="supermarket">سوبر ماركت</option><option value="hypermarket">سوبر ماركت كبير / هايبر ماركت</option><option value="wholesale">تجارة جملة وتوزيع</option><option value="retail_wholesale">جملة وقطاعي</option><option value="restaurant">مطعم</option><option value="cafe">كافيه</option></select></label>
      <label class="field">حجم المحل<select id="businessSize"><option value="single_small">صغير</option><option value="single_medium">متوسط</option><option value="single_large" selected>كبير — محل واحد</option></select></label>
      <div class="field"><span>طرق البيع المستخدمة</span><div class="modes"><label class="chip-check"><input type="checkbox" name="salesMode" value="piece" checked><span>بالقطعة</span></label><label class="chip-check"><input type="checkbox" name="salesMode" value="weight" checked><span>بالوزن / الكيلو</span></label><label class="chip-check"><input type="checkbox" name="salesMode" value="wholesale" checked><span>جملة</span></label><label class="chip-check"><input type="checkbox" name="salesMode" value="retail" checked><span>قطاعي</span></label><label class="chip-check"><input type="checkbox" name="salesMode" value="dine_in"><span>داخل المطعم</span></label><label class="chip-check"><input type="checkbox" name="salesMode" value="takeaway"><span>تيك أواي</span></label><label class="chip-check"><input type="checkbox" name="salesMode" value="delivery"><span>توصيل</span></label></div></div>` : ''}
      <label class="field" for="pw">${t('password')} ${setup ? `<span class="hint">${t('pwHint')}</span>` : ''}<input type="password" id="pw" autocomplete="${setup ? 'new-password' : 'current-password'}"></label>
      ${!setup && session.staffEnabled ? `<p class="small muted" style="margin:0">${t('loginHint')}</p>` : ''}
      ${setup && session.setupTokenRequired ? `<label class="field" for="st">Setup token<input type="password" id="st" class="ltr"></label>` : ''}
      <div class="err" id="err"></div><div class="row"><button class="btn primary" type="submit">${setup ? t('start') : t('login')}</button></div></form></div>`;
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      try {
        if (setup) await api('/api/setup', { method: 'POST', body: { businessName: $('#b').value, businessType: $('#businessType').value, businessSize: $('#businessSize').value, salesModes: $$('input[name="salesMode"]:checked').map((x) => x.value), password: $('#pw').value, lang, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, setupToken: $('#st')?.value } });
        else await api('/api/login', { method: 'POST', body: { password: $('#pw').value } });
        location.hash = ''; boot();
      } catch (err) { $('#err').textContent = err.message; }
    };
  }
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>', cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a1 1 0 001 .8h9.3a1 1 0 001-.8L21 7H6"/>',
    receipt: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>', box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    truck: '<path d="M2 6h11v10H2zM13 9h5l3 3v4h-8z"/><circle cx="6.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/>', warehouse: '<path d="M3 21V9l9-6 9 6v12"/><path d="M8 21v-7h8v7M8 17h8"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.6 3.2-5.5 6.5-5.5s6 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c2 .6 3.2 2.3 3.5 5.2"/>', factory: '<path d="M3 21V10l6 4V10l6 4V6h6v15z"/>',
    wallet: '<path d="M3 7a2 2 0 012-2h13v4"/><path d="M3 7v11a2 2 0 002 2h16V9H5a2 2 0 01-2-2z"/><circle cx="16.5" cy="14.5" r="1.2"/>', book: '<path d="M4 4h12a3 3 0 013 3v13H7a3 3 0 01-3-3z"/><path d="M4 17a3 3 0 013-3h12M9 8h6"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-5M13 16V8M18 16v-9"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>', chef: '<path d="M7 14a4 4 0 01-1-7.7A5 5 0 0116 5a4 4 0 011 8.3V20H7z"/><path d="M7 17h10"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>', plus: '<path d="M12 5v14M5 12h14"/>', logout: '<path d="M9 4H5a2 2 0 00-2 2v12a2 2 0 002 2h4M16 17l5-5-5-5M21 12H9"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>', print: '<path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  const NAV = [
    { g: '', items: [['home', 'الرئيسية', 'home']] },
    { g: 'الواجهة الأمامية (المحل)', items: [['pos', 'الكاشير', 'cart'], ['orders', 'الطلبات', 'phone'], ['sales', 'فواتير المبيعات', 'receipt'], ['customers', 'العملاء (CRM)', 'users'], ['quotes', 'عروض الأسعار', 'receipt'], ['deals', 'فرص البيع', 'chart']] },
    { g: 'المطعم والكافيه', items: [['floor', 'صالة الطاولات', 'chef'], ['kitchen', 'شاشة المطبخ', 'chef']] },
    { g: 'الإدارة الخلفية: المخزون والمشتريات', items: [['products', 'المنتجات', 'box'], ['purchases', 'المشتريات', 'truck'], ['suppliers', 'الموردون', 'factory'], ['warehouses', 'المخازن والتحويلات', 'warehouse']] },
    { g: 'الإدارة الخلفية: المالية', items: [['expenses', 'المصروفات', 'wallet'], ['accounting', 'الحسابات والتقارير المالية', 'book'], ['report', 'تحليل المبيعات', 'chart'], ['profit', 'تقارير الأرباح', 'chart'], ['audit', 'الورديات والمراجعة', 'shield']] },
    { g: 'الذكاء والتنبيهات', items: [['assistant', 'المساعد الذكي', 'chat'], ['notify', 'التنبيهات والواتساب', 'phone']] },
    { g: 'النظام', items: [['settings', 'الإعدادات', 'gear'], ['team', 'الموظفون والصلاحيات', 'users'], ['system', 'النسخ الاحتياطي والترخيص', 'shield'], ['help', 'المساعدة', 'chat'], ['restaurant', 'المطعم والكافيه', 'chef']] },
  ];
  const PAGE_PERMS = { pos: ['sell'], orders: ['sell'], sales: ['sell', 'reports', 'refund'], products: ['sell', 'products', 'stock', 'cost'], purchases: ['purchases'], warehouses: ['warehouses'], customers: ['sell', 'customers', 'collect'], suppliers: ['purchases'], expenses: ['expenses'], accounting: ['accounting'], report: ['reports', 'cost'], profit: ['cost'], deals: ['crm'], quotes: ['crm'], audit: ['audit'], floor: ['restaurant'], kitchen: ['kitchen', 'restaurant'] };
  const RESTAURANT_ONLY = ['restaurant', 'floor', 'kitchen'];
  const isFoodBusiness = () => ['restaurant', 'cafe'].includes(B?.businessType);
  const pages = () => {
    const all = NAV.flatMap((s) => s.items.map((i) => i[0]));
    if (!owner()) return all.filter((p) => (p === 'home' || p === 'help' || (PAGE_PERMS[p] || []).some((x) => can(x))) && (!RESTAURANT_ONLY.includes(p) || isFoodBusiness()));
    return all.filter((p) => !RESTAURANT_ONLY.includes(p) || isFoodBusiness());
  };
  const label = (p) => NAV.flatMap((s) => s.items).find((i) => i[0] === p);
  const defaultPage = () => (owner() ? 'home' : can('sell') ? 'pos' : 'home');
  const hashParts = () => { const [h, q] = location.hash.slice(1).split('?'); return [decodeURIComponent(h || ''), new URLSearchParams(q || '')]; };
  function shell() {
    const nav = NAV.map((s) => {
      const items = s.items.filter((i) => pages().includes(i[0]));
      return items.length ? `${s.g ? `<div class="grp">${s.g}</div>` : ''}${items.map((i) => `<a class="nav" href="#${i[0]}" data-page="${i[0]}">${icon(i[2])}<span>${i[1]}</span></a>`).join('')}` : '';
    }).join('');
    const tabs = (owner() ? (isFoodBusiness() ? ['home', 'floor', 'kitchen', 'pos'] : ['home', 'pos', 'orders', 'products']) : ['home', 'floor', 'kitchen', 'pos', 'orders', 'sales', 'products', 'customers', 'purchases', 'expenses', 'accounting'].filter((x) => pages().includes(x)).slice(0, 4)).map((p) => { const l = label(p); return `<a class="nav" href="#${p}" data-page="${p}">${icon(l[2])}<span>${l[1].replace(' (CRM)', '').replace('فواتير ', '')}</span></a>`; }).join('');
    app.innerHTML = `<div class="shell"><nav class="rail" aria-label="القائمة الرئيسية"><div class="brand"><img src="favicon.svg" alt="">دكان</div>${nav}
      <div class="rail-foot"><button class="nav" id="gs2" type="button">🔍<span>بحث سريع (Ctrl+K)</span></button><div class="rail-user">${esc(B.businessName || '')} · ${owner() ? 'مالك' : esc(B.me || 'موظف')}</div><button class="nav" id="lo" type="button">${icon('logout')}<span>تسجيل الخروج</span></button></div></nav>
      <div class="main-wrap"><header class="topbar"><div class="brand"><img src="favicon.svg" alt="">دكان</div><span class="spacer"></span><h1 id="ptitle"></h1><button class="icon-btn" id="gs" type="button" aria-label="بحث (Ctrl+K)" title="بحث (Ctrl+K)">🔍</button></header><main class="main" id="main"></main></div>
      <nav class="tabbar" aria-label="تنقل سريع">${tabs}<button class="nav" id="moreb" type="button">${icon('more')}<span>المزيد</span></button></nav></div>`;
    $('#lo').onclick = logout;
    $('#gs').onclick = $('#gs2').onclick = () => window.DKP?.search?.();
    $('#moreb').onclick = () => {
      const d = dialog(`<div class="stack"><h2 style="margin:0">كل الصفحات</h2><div class="grid2">${pages().map((p) => { const l = label(p); return `<a class="btn" href="#${p}" data-close>${icon(l[2])} ${l[1]}</a>`; }).join('')}</div><button class="btn danger" id="lo3" type="button">${icon('logout')} تسجيل الخروج</button><button class="btn" data-close type="button">إغلاق</button></div>`);
      $('#lo3', d).onclick = () => { d.close(); logout(); };
    };
  }
  async function logout() { await api('/api/logout', { method: 'POST', body: {} }); location.hash = ''; boot(); }
  const page = () => { const h = hashParts()[0]; return pages().includes(h) ? h : defaultPage(); };
  function route() {
    stopCam();
    const p = page();
    $$('.nav[data-page]').forEach((a) => a.setAttribute('aria-current', a.dataset.page === p ? 'page' : 'false'));
    const l = label(p); if ($('#ptitle')) $('#ptitle').textContent = l ? l[1] : '';
    const legacy = { pos: pPos, products: pProducts, sales: pSales, report: pReport, settings: pSettings, restaurant: pRestaurant };
    const fn = legacy[p] || window.DKP?.[p];
    const main = $('#main');
    window.scrollTo(0, 0);
    Promise.resolve(fn ? fn(main) : (main.innerHTML = '<div class="page"><div class="card empty"><b>الصفحة غير متاحة</b></div></div>')).catch((err) => { main.innerHTML = `<div class="page"><div class="card empty"><b>حصلت مشكلة في تحميل الصفحة</b>${esc(err.message)}<br><button class="btn" id="retry" type="button" style="margin-top:10px">حاول تاني</button></div></div>`; $('#retry').onclick = route; });
  }
  window.addEventListener('hashchange', () => session?.authed && route());

  // ---------- checkout ----------
  let stream = null, scanTimer = null, cust = null, lastTot = { total: 0 };
  function stopCam() { clearInterval(scanTimer); if (stream) stream.getTracks().forEach((x) => x.stop()); stream = null; }
  function addToCart(pr) {
    const line = cart.find((l) => l.productId === pr.id);
    const want = (line ? line.qty : 0) + 1;
    if (!B.allowNegative && pr.stock < want) { beep(false); toast(`${t('noStock')}: ${pr.name}`); return; }
    if (line) line.qty = want; else cart.push({ productId: pr.id, name: pr.name, price: pr.price, qty: 1, stock: pr.stock });
    beep(true);
    drawCart();
  }
  async function scanCode(code) {
    const c = String(code).trim();
    if (!c) return;
    const local = catalog.find((p) => p.barcode === c || p.sku.toLowerCase() === c.toLowerCase());
    if (local) return addToCart(local);
    try { addToCart((await api('/api/scan?code=' + encodeURIComponent(c))).product); } catch { beep(false); toast(t('notFound')); }
  }
  const waLink = (phone, text) => { let d = String(phone || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '20' + d.slice(1); return d ? `https://wa.me/${d}${text ? '?text=' + encodeURIComponent(text) : ''}` : ''; };
  async function pPos(main) {
    try { catalog = (await api('/api/products')).products; set('dk_catalog', JSON.stringify(catalog)); } catch (e) { if (!e.offline || !get('dk_catalog')) throw e; catalog = JSON.parse(get('dk_catalog')); toast('أوفلاين: بنعرض آخر منتجات اتحمّلت'); }
    try { const fq = JSON.parse(sessionStorage.getItem('dk_from_quote') || 'null'); if (fq) { sessionStorage.removeItem('dk_from_quote'); cart = []; for (const it of fq.items) { const pr = catalog.find((x) => x.id === it.productId); if (pr) cart.push({ productId: pr.id, name: pr.name, price: it.price, qty: it.qty, stock: pr.stock }); } disc = fq.discount || 0; if (fq.partyId) { const r = await api('/api/books/parties/' + fq.partyId).catch(() => null); if (r) cust = r.party; } window._quoteId = fq.id; toast('اتحمّل عرض السعر في الفاتورة'); } } catch {}
    main.innerHTML = `<div class="page"><div class="pos">
      <section class="stack"><div id="shiftbar"></div>
        <form class="scan" id="sf"><input type="search" id="sc" placeholder="${t('scanPh')}" autocomplete="off" aria-label="${t('scanPh')}" style="flex:1"><button class="btn" type="button" id="cam">${t('camera')}</button></form>
        <div id="camBox"></div>
        <div class="cats"><button class="btn sm" type="button" data-cat="" aria-pressed="${!cat}">${t('all')}</button>${B.categories.map((c) => `<button class="btn sm" type="button" data-cat="${esc(c)}" aria-pressed="${cat === c}">${esc(c)}</button>`).join('')}</div>
        <div class="row" id="tilehint" style="flex-wrap:wrap;gap:8px"></div><div class="grid-p" id="tiles"></div></section>
      <aside class="card cart" id="cart" aria-label="فاتورة البيع"></aside></div>
      <button class="cartbar" id="cartbar" type="button" hidden></button></div>`;
    const rank = (x, y) => (y.fav ? 1 : 0) - (x.fav ? 1 : 0) || (y.sold30 || 0) - (x.sold30 || 0) || x.name.localeCompare(y.name);
    const drawTiles = () => {
      const q = $('#sc').value.trim().toLowerCase();
      const big = catalog.length > 18, top = big && !q && !cat && !showAll;
      let list = catalog.filter((p) => (!cat || p.category === cat) && (!q || p.name.toLowerCase().includes(q) || p.barcode.includes(q) || p.sku.toLowerCase().includes(q))).sort(rank);
      if (top) list = list.filter((p) => p.fav || p.sold30 > 0).slice(0, 18);
      if (top && !list.length) list = catalog.slice().sort(rank).slice(0, 18);
      list = list.slice(0, 150);
      const hint = $('#tilehint');
      if (hint) hint.innerHTML = top ? `<span class="small muted">⭐ المفضلة والأكثر مبيعًا (آخر 30 يوم). اكتب في البحث أو اختار قسم لباقي المنتجات.</span><button class="btn sm" type="button" id="showall">عرض كل المنتجات (${catalog.length})</button>` : (big && showAll && !q && !cat ? `<span class="small muted">كل المنتجات</span><button class="btn sm" type="button" id="showtop">الأكثر مبيعًا بس</button>` : '');
      if ($('#showall')) $('#showall').onclick = () => { showAll = true; drawTiles(); };
      if ($('#showtop')) $('#showtop').onclick = () => { showAll = false; drawTiles(); };
      const star = (p) => (owner() ? `<button class="favbtn" type="button" data-fav="${p.id}" aria-label="${p.fav ? 'شيل من المفضلة' : 'ثبّت في المفضلة'}" aria-pressed="${Boolean(p.fav)}">${p.fav ? '★' : '☆'}</button>` : (p.fav ? '<span class="favbtn on" aria-hidden="true">★</span>' : ''));
      $('#tiles').innerHTML = list.length ? list.map((p) => `<div class="tilew"><button ${p.stock <= 0 && !B.allowNegative ? 'disabled aria-disabled="true"' : ''} class="tile ${p.stock <= 0 ? 'out' : ''}" type="button" data-p="${p.id}"><b>${esc(p.name)}</b><span class="pr">${num(p.price)}</span><span class="st ${p.low ? 'low' : ''}">${p.stock <= 0 ? 'خلص' : (p.low ? 'قرب يخلص · ' : '') + t('stockLeft') + ' ' + num(p.stock)}</span></button>${star(p)}</div>`).join('') : `<div class="card empty" style="grid-column:1/-1"><b>${catalog.length ? 'مفيش منتج بالاسم ده' : 'لسه مفيش منتجات'}</b>${catalog.length ? '' : owner() ? '<a class="btn primary" href="#products">ضيف أول منتج</a>' : 'اطلب من المالك يضيف المنتجات.'}</div>`;
      $$('[data-fav]', main).forEach((b) => (b.onclick = async () => { const pr = catalog.find((x) => x.id === b.dataset.fav); try { await api(`/api/products/${pr.id}/fav`, { method: 'POST', body: { fav: !pr.fav } }); pr.fav = !pr.fav; set('dk_catalog', JSON.stringify(catalog)); drawTiles(); } catch (e) { toast(e.message); } }));
      $$('[data-p]:not([disabled])', main).forEach((b) => (b.onclick = () => addToCart(catalog.find((p) => p.id === b.dataset.p))));
    };
    $('#sf').onsubmit = (e) => {
      e.preventDefault();
      const v = $('#sc').value.trim();
      const byName = catalog.filter((p) => p.name.toLowerCase().includes(v.toLowerCase()));
      if (catalog.some((p) => p.barcode === v || p.sku.toLowerCase() === v.toLowerCase()) || byName.length !== 1) scanCode(v);
      else addToCart(byName[0]);
      $('#sc').value = '';
      drawTiles();
    };
    $('#sc').oninput = drawTiles;
    $$('[data-cat]', main).forEach((b) => (b.onclick = () => { cat = b.dataset.cat; $$('[data-cat]', main).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.cat === cat))); drawTiles(); }));
    $('#cartbar').onclick = () => $('#cart').classList.add('open');
    $('#cam').onclick = async () => {
      if (stream) { stopCam(); $('#camBox').innerHTML = ''; return; }
      if (!('BarcodeDetector' in window)) { $('#camBox').innerHTML = `<p class="notice small">${t('camOff')}</p>`; return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        $('#camBox').innerHTML = '<video class="cam" autoplay playsinline muted></video>';
        const v = $('video', main); v.srcObject = stream;
        const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e', 'code_39', 'qr_code'] });
        let last = '', lastAt = 0;
        scanTimer = setInterval(async () => { try { const r = await det.detect(v); if (r[0] && (r[0].rawValue !== last || Date.now() - lastAt > 2000)) { last = r[0].rawValue; lastAt = Date.now(); scanCode(last); } } catch { /* frame not ready */ } }, 350);
      } catch (err) { $('#camBox').innerHTML = `<p class="notice small">${esc(err.message)}</p>`; }
    };
    drawTiles();
    drawCart();
    window.DKP?.shiftBar?.($('#shiftbar'));
    if (matchMedia('(min-width: 901px)').matches) $('#sc').focus();
  }
  // ---------- held (parked) bills: stored on this device so they survive reloads ----------
  const held = () => { try { return JSON.parse(get('dk_held') || '[]'); } catch { return []; } };
  const saveHeld = (l) => set('dk_held', JSON.stringify(l));
  function heldDialog() {
    const l = held();
    const d = dialog(`<div class="stack"><div class="row"><h2 style="margin:0">فواتير معلّقة</h2><span class="spacer"></span><button class="btn sm" data-close>إغلاق</button></div>${l.length ? l.map((h) => `<div class="card row" data-h="${h.id}"><div class="grow"><b>${h.cust ? esc(h.cust.name) : 'عميل نقدي'}</b> <span class="small muted">${new Date(h.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })} · ${h.cart.reduce((s, x) => s + x.qty, 0)} قطعة</span><div class="small muted">${h.cart.slice(0, 3).map((x) => esc(x.name)).join('، ')}${h.cart.length > 3 ? '…' : ''}</div></div><button class="btn sm primary" data-act="open">استرجاع</button><button class="btn sm" data-act="del">مسح</button></div>`).join('') : '<p class="muted">مفيش فواتير معلّقة.</p>'}</div>`);
    $$('[data-h]', d).forEach((row) => {
      const id = row.dataset.h;
      $('[data-act=del]', row).onclick = () => { saveHeld(held().filter((x) => x.id !== id)); d.close(); drawCart(); if (held().length) heldDialog(); };
      $('[data-act=open]', row).onclick = () => {
        const h = held().find((x) => x.id === id); if (!h) return;
        if (cart.length && !confirm('الفاتورة الحالية هتتمسح. تكمل؟')) return;
        const miss = [];
        cart = h.cart.map((x) => { const pr = catalog.find((c) => c.id === x.productId); if (!pr) { miss.push(x.name); return null; } return { ...x, price: pr.price, stock: pr.stock }; }).filter(Boolean);
        cust = h.cust; disc = h.disc || 0; down = 0; payMethod = 'cash'; saveHeld(held().filter((x) => x.id !== id)); d.close();
        toast(miss.length ? `اتشالت أصناف مش موجودة: ${miss.join('، ')}` : 'اتسترجعت الفاتورة'); drawCart();
      };
    });
  }
  async function drawCart() {
    const box = $('#cart');
    if (!box) return;
    const wasOpen = box.classList.contains('open');
    const tot = cart.length ? await api('/api/quote', { method: 'POST', body: { items: cart, discount: disc, partyId: cust?.id, redeemPoints: rp } }).catch((e) => { if (e.offline) return localQuote(); toast(e.message); return lastTot; }) : { subtotal: 0, discount: 0, tax: 0, total: 0 };
    lastTot = tot;
    if (tot && tot.redeemPoints !== undefined && tot.redeemPoints !== rp) rp = tot.redeemPoints;
    const credit = payMethod === 'credit';
    const bar = $('#cartbar');
    if (bar) { const n = cart.reduce((s, l) => s + l.qty, 0); bar.hidden = !cart.length; bar.innerHTML = `${icon('cart')}<span>الفاتورة (${num(n)})</span><span class="spacer"></span><span>${num(tot.total)} ${esc(B.currency || '')}</span>`; }
    const heldN = held().length;
    box.innerHTML = `<div class="row"><h2 style="margin:0">فاتورة البيع</h2><span class="spacer"></span>${heldN ? `<button class="btn sm" type="button" id="held">المعلّقة (${heldN})</button>` : ''}${cart.length ? `<button class="btn sm" type="button" id="hold" title="علّق الفاتورة وابدأ فاتورة تانية">تعليق</button>` : ''}${cart.length ? `<button class="btn sm" type="button" id="clr">${t('clear')}</button>` : ''}<button class="btn sm sheet-x" type="button" id="cx" aria-label="إغلاق">✕</button></div>
      <button class="btn custbtn" type="button" id="cu"><span>${icon('users')} ${cust ? `<b>${esc(cust.name)}</b>` : 'العميل: نقدي (بدون تسجيل)'}</span><span class="small muted">${cust ? 'تغيير' : 'اختيار / إضافة'}</span></button>
      ${cust && cust.balance ? `<div class="notice small ${cust.balance > 0 ? 'warn' : 'good'}">${cust.balance > 0 ? 'عليه مستحقات' : 'له رصيد'}: <b>${num(Math.abs(cust.balance))}</b>${cust.creditLimit ? ` · حد الائتمان ${num(cust.creditLimit)}` : ''}</div>` : ''}
      ${B.loyalty?.on && cust && cust.points > 0 ? `<div class="notice small good row" style="gap:8px"><span class="grow">⭐ نقاط ${esc(cust.name)}: <b>${num(cust.points)}</b> (كل نقطة = ${num(B.loyalty.pointValue)})</span><label class="row small" style="gap:4px">استخدم<input type="number" id="rpi" min="0" max="${cust.points}" step="1" value="${rp || ''}" style="width:72px"></label></div>` : ''}
      <div class="cart-lines">${cart.length ? cart.map((l, i) => `<div class="line"><span><b>${esc(l.name)}</b><br><span class="small muted">${num(l.price)} × ${num(l.qty)} = ${num(l.price * l.qty)}</span></span><span class="qty"><button type="button" data-dec="${i}" aria-label="نقص">−</button><input type="number" min="0" step="any" value="${l.qty}" data-q="${i}" aria-label="الكمية"><button type="button" data-inc="${i}" aria-label="زيادة">+</button></span><button class="btn sm ghost" type="button" data-rm="${i}" aria-label="حذف">✕</button></div>`).join('') : `<div class="empty small"><b>الفاتورة فاضية</b>اضغط على منتج أو امسح الباركود</div>`}</div>
      <div class="row small"><span>${t('subtotal')}</span><span class="spacer"></span><span class="num">${num(tot.subtotal)}</span></div>
      <div class="row small"><label for="ds">${t('discount')}</label><span class="spacer"></span><input type="number" id="ds" min="0" step="any" value="${disc || ''}" style="width:110px"></div>
      ${tot.tax ? `<div class="row small"><span>${t('tax')} ${B.taxIncluded ? '(مضمنة في السعر)' : ''}</span><span class="spacer"></span><span class="num">${num(tot.tax)}</span></div>` : ''}
      <div class="row"><b>${t('total')}</b><span class="spacer"></span><span class="total">${num(tot.total)}</span></div>
      <div class="methods">${[['cash', 'كاش'], ['card', 'كارت'], ['wallet', 'محفظة'], ['credit', 'آجل']].map(([m, l]) => `<button class="btn sm" type="button" data-m="${m}" aria-pressed="${payMethod === m}">${l}</button>`).join('')}</div>
      ${payMethod === 'cash' ? `<div class="grid2"><label class="field small">المبلغ المستلم<input type="number" id="rc" min="0" step="any" inputmode="decimal"></label><div class="field small">الباقي للعميل<b id="chg" class="total" style="font-size:1.4rem">0</b></div></div>`
        : credit ? `<div class="grid2"><label class="field small">دفعة مقدمة الآن (اختياري)<input type="number" id="dp" min="0" step="any" inputmode="decimal" value="${down || ''}"></label><div class="field small">هيتسجل على العميل<b id="rem" class="total" style="font-size:1.4rem">${num(Math.max(0, tot.total - down))}</b></div></div>${cust ? '' : '<p class="notice warn small" style="margin:0">اختار العميل الأول عشان البيع الآجل يتسجل على حسابه.</p>'}` : ''}
      <button class="btn primary pay" type="button" id="pay" ${cart.length ? '' : 'disabled'}>${credit ? 'تسجيل بيع آجل' : 'تأكيد الدفع'} · ${num(tot.total)}</button>`;
    if (wasOpen) box.classList.add('open');
    $$('[data-inc]', box).forEach((b) => (b.onclick = () => { const l = cart[b.dataset.inc]; if (!B.allowNegative && l.qty + 1 > l.stock) { toast(t('noStock')); return; } l.qty += 1; drawCart(); }));
    $$('[data-dec]', box).forEach((b) => (b.onclick = () => { const l = cart[b.dataset.dec]; l.qty -= 1; if (l.qty <= 0) cart.splice(b.dataset.dec, 1); drawCart(); }));
    $$('[data-rm]', box).forEach((b) => (b.onclick = () => { cart.splice(b.dataset.rm, 1); drawCart(); }));
    $$('[data-q]', box).forEach((inp) => (inp.onchange = () => { const v = Number(inp.value); if (v <= 0) cart.splice(inp.dataset.q, 1); else cart[inp.dataset.q].qty = v; drawCart(); }));
    $$('[data-m]', box).forEach((b) => (b.onclick = () => { payMethod = b.dataset.m; if (payMethod === 'credit' && !cust) window.DKP?.pickCustomer?.((c) => { cust = c; drawCart(); }); drawCart(); }));
    if ($('#hold', box)) $('#hold', box).onclick = () => { const l = held(); l.unshift({ id: String(Date.now()), at: new Date().toISOString(), cart, cust, disc, payMethod: 'cash' }); saveHeld(l.slice(0, 12)); cart = []; disc = 0; down = 0; rp = 0; payMethod = 'cash'; cust = null; toast('اتعلّقت الفاتورة. ابدأ فاتورة جديدة'); drawCart(); };
    if ($('#held', box)) $('#held', box).onclick = () => heldDialog();
    if ($('#clr', box)) $('#clr', box).onclick = () => { cart = []; disc = 0; down = 0; rp = 0; drawCart(); };
    $('#cx', box).onclick = () => box.classList.remove('open');
    $('#cu', box).onclick = () => window.DKP?.pickCustomer?.((c) => { cust = c; if (!c && payMethod === 'credit') payMethod = 'cash'; drawCart(); }, cust);
    if ($('#rpi', box)) $('#rpi', box).onchange = () => { rp = Math.max(0, Math.floor(Number($('#rpi', box).value || 0))); drawCart(); };
    $('#ds', box).onchange = () => { disc = Number($('#ds', box).value || 0); drawCart(); };
    if ($('#rc', box)) $('#rc', box).oninput = () => { const r = Number($('#rc', box).value || 0); $('#chg', box).textContent = num(Math.max(0, r - tot.total)); };
    if ($('#dp', box)) $('#dp', box).oninput = () => { down = Math.min(tot.total, Math.max(0, Number($('#dp', box).value || 0))); $('#rem', box).textContent = num(Math.max(0, tot.total - down)); };
    $('#pay', box).onclick = async (ev) => {
      if (credit && !cust) { toast('اختار العميل الأول'); return window.DKP?.pickCustomer?.((c) => { cust = c; drawCart(); }); }
      const rcv = Number($('#rc', box)?.value || 0);
      if (payMethod === 'cash' && rcv && rcv < tot.total - 0.001 && !confirm('المبلغ المستلم أقل من الإجمالي. تكمل على إنه دفع كامل؟')) return;
      ev.target.disabled = true;
      try {
        const body = { items: cart.map((l) => ({ productId: l.productId, qty: l.qty })), discount: disc, method: payMethod, partyId: cust?.id, customer: cust?.name, redeemPoints: rp || undefined };
        if (payMethod === 'cash') body.paid = rcv || undefined; if (credit) body.paid = down || 0;
        const r = await api('/api/sales', { method: 'POST', body });
        const saleCust = cust;
        cart = []; disc = 0; down = 0; rp = 0; payMethod = 'cash'; cust = null;
        box.classList.remove('open');
        await pPos($('#main'));
        if (window._quoteId) { api(`/api/crm/quotes/${window._quoteId}/status`, { method: 'POST', body: { status: 'converted', saleNo: r.sale.no } }).catch(() => {}); window._quoteId = null; }
        saleDone(r.sale, saleCust, rcv);
        if (r.sale.pointsEarned || r.sale.pointsRedeemed) toast(`⭐ ${r.sale.pointsRedeemed ? 'استبدل ' + r.sale.pointsRedeemed + ' نقطة. ' : ''}${r.sale.pointsEarned ? 'كسب ' + r.sale.pointsEarned + ' نقطة' : ''}`);
      } catch (err) {
        ev.target.disabled = false;
        if (err.offline && !credit) {
          const body = { items: cart.map((l) => ({ productId: l.productId, qty: l.qty })), discount: disc, method: payMethod };
          if (payMethod === 'cash') body.paid = rcv || undefined;
          const clientId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
          const q = localQuote();
          const local = { no: 'أوفلاين', at: new Date().toISOString(), items: cart.map((l) => ({ name: l.name, qty: l.qty, price: l.price })), subtotal: q.subtotal, discount: q.discount, tax: q.tax, total: q.total, method: payMethod, paid: payMethod === 'cash' ? Math.max(q.total, rcv || q.total) : q.total, change: payMethod === 'cash' ? Math.max(0, round2((rcv || q.total) - q.total)) : 0 };
          writeQ([...readQ(), { clientId, body, total: q.total, at: local.at, items: local.items.map((i) => `${i.name} ×${i.qty}`) }]);
          for (const l of cart) { const pr = catalog.find((x) => x.id === l.productId); if (pr) pr.stock = round2(pr.stock - l.qty); }
          set('dk_catalog', JSON.stringify(catalog));
          cart = []; disc = 0; down = 0; rp = 0; payMethod = 'cash'; cust = null;
          box.classList.remove('open');
          await pPos($('#main'));
          saleDone(local, null, rcv);
          toast('اتحفظت على الجهاز وهتتبعت لما النت يرجع');
        } else toast(credit && err.offline ? 'البيع الآجل محتاج اتصال بالسيرفر' : err.message);
      }
    };
  }
  function saleDone(x, c, received) {
    const msg = `${B.businessName}\nفاتورة #${x.no}\nالإجمالي: ${num(x.total)} ${B.currency || ''}${x.creditAmount ? `\nالمتبقي عليك: ${num(x.creditAmount)}` : ''}\n${B.footer || 'شكرًا لزيارتكم'}`;
    const wa = c?.phone ? waLink(c.phone, msg) : '';
    const d = dialog(`<div class="stack" style="text-align:center"><div class="notice good"><b>تم البيع ✓ فاتورة #${x.no}</b></div><div class="total">${num(x.total)} <span class="small muted">${esc(B.currency || '')}</span></div>
      ${x.method === 'cash' && x.change > 0 ? `<div class="notice warn"><b>الباقي للعميل: ${num(x.change)}</b></div>` : ''}${x.creditAmount ? `<div class="notice warn">اتسجل على ${esc(c?.name || 'العميل')}: <b>${num(x.creditAmount)}</b></div>` : ''}
      <div class="grid2"><button class="btn" id="pr" type="button">${icon('print')} طباعة الإيصال</button>${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">${icon('chat')} إرسال واتساب</a>` : ''}</div>
      <button class="btn primary" data-close type="button">فاتورة جديدة</button></div>`);
    $('#pr', d).onclick = () => printReceipt(x);
  }

  function printReceipt(x) {
    const el = $('#print');
    el.className = 'thermal';
    el.dir = 'rtl';
    let paper = '80'; try { paper = localStorage.getItem('dk_paper') || '80'; } catch {}
    el.style.width = paper === '58' ? '48mm' : '72mm';
    el.innerHTML = `<div style="text-align:center"><b style="font-size:15px">${esc(B.businessName)}</b>${B.address ? `<div>${esc(B.address)}</div>` : ''}${B.phone ? `<div dir="ltr">${esc(B.phone)}</div>` : ''}${B.taxId ? `<div>رقم التسجيل الضريبي: <span dir="ltr">${esc(B.taxId)}</span></div>` : ''}</div><hr>
      <div class="r"><b>${t('receipt')} <span dir="ltr">#${x.no}</span></b><span dir="ltr">${new Date(x.at).toLocaleString(loc(), { dateStyle: 'short', timeStyle: 'short' })}</span></div><hr>
      ${x.items.map((i) => `<div>${esc(i.name)}</div><div class="r"><span>${num(i.qty)} × ${num(i.price)}</span><span>${num(i.qty * i.price)}</span></div>`).join('')}<hr>
      ${x.discount ? `<div class="r"><span>${t('discount')}</span><span>− ${num(x.discount)}</span></div>` : ''}${x.tax ? `<div class="r"><span>${t('tax')}</span><span>${num(x.tax)}</span></div>` : ''}
      <div class="r" style="font-size:15px"><b>${t('total')}</b><b>${num(x.total)} ${esc(B.currency)}</b></div>
      <div class="r"><span>${t('m_' + x.method)}</span><span>${num(x.method === 'credit' ? x.paid : x.paid)}</span></div>${x.change ? `<div class="r"><span>${t('change')}</span><span>${num(x.change)}</span></div>` : ''}${x.creditAmount ? `<div class="r"><b>المتبقي على الحساب</b><b>${num(x.creditAmount)}</b></div>` : ''}
      ${x.customer ? `<div>${esc(x.customer)}</div>` : ''}<hr><div style="text-align:center">${esc(B.footer)}</div>`;
    window.print();
  }

  // ---------- products ----------
  let prodQ = { q: '', low: '' };
  async function pProducts(main) {
    const { products } = await api('/api/products?' + new URLSearchParams(prodQ));
    main.innerHTML = `<div class="page"><div class="page-head"><h1>${t('products')} <span class="muted small">(${products.length})</span></h1><div class="row">
        ${can('products') ? `<button class="btn primary" id="np" type="button">${t('addProduct')}</button>` : ''}<button class="btn" id="rv" type="button">${t('receive')}</button><button class="btn" id="ct" type="button">${t('count')}</button><button class="btn" id="lb2" type="button">${t('labels')}</button>
        ${can('products') ? `<label class="btn" style="cursor:pointer">${t('importCsv')}<input type="file" id="imp" accept=".csv,text/csv" hidden></label><a class="btn" href="/api/products.csv">${t('exportCsv')}</a>` : ''}</div></div>
      <div class="row"><input type="search" id="q" value="${esc(prodQ.q)}" placeholder="${t('search')}" style="flex:1;min-width:200px"><label class="row small"><input type="checkbox" id="lo" ${prodQ.low ? 'checked' : ''}> ${t('lowOnly')}</label></div>
      <div class="table-wrap"><table><thead><tr><th>${t('name')}</th><th>${t('barcode')}</th><th>${t('category')}</th><th>${t('price')}</th>${can('cost') ? `<th>${t('cost')}</th><th>${t('margin')}</th>` : ''}<th>${t('stock')}</th></tr></thead><tbody>
      ${products.map((p) => `<tr data-id="${p.id}" style="cursor:pointer"><td><b>${esc(p.name)}</b><br><span class="small muted">${esc(p.sku)}</span></td><td class="mono small">${esc(p.barcode)}</td><td>${esc(p.category)}</td><td class="num">${num(p.price)}</td>
        ${can('cost') ? `<td class="num">${num(p.cost)}</td><td class="num">${p.price ? Math.round(((p.price - p.cost) / p.price) * 100) : 0}%</td>` : ''}<td class="num">${p.low ? `<b style="color:var(--bad)">${num(p.stock)}</b> <span class="pill bad">${p.stock <= 0 ? t('outBadge') : t('lowBadge')}</span>` : num(p.stock)} <span class="small muted">${esc(p.unit)}</span></td></tr>`).join('')}
      </tbody></table></div><p class="small muted">${t('importHint')}</p></div>`;
    let tm;
    $('#q').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { prodQ.q = $('#q').value; pProducts(main).then(() => { const i = $('#q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
    $('#lo').onchange = () => { prodQ.low = $('#lo').checked ? '1' : ''; pProducts(main); };
    const reload = () => pProducts(main);
    if ($('#np')) $('#np').onclick = () => productForm(null, reload);
    $$('[data-id]', main).forEach((r) => (r.onclick = () => productForm(products.find((p) => p.id === r.dataset.id), reload)));
    $('#rv').onclick = () => (window.DKP?.purchaseForm ? window.DKP.purchaseForm({ done: reload }) : stockForm('receive', products, reload));
    $('#ct').onclick = () => stockForm('count', products, reload);
    $('#lb2').onclick = () => labelsForm(products);
    if ($('#imp')) $('#imp').onchange = async () => { const f = $('#imp').files[0]; if (!f) return; try { const r = await api('/api/products/import', { method: 'POST', raw: await f.text() }); toast(t('imported').replace('{c}', r.created).replace('{u}', r.updated)); reload(); } catch (err) { toast(err.message); } };
  }
  async function productForm(p, done) {
    const moves = p ? (await api('/api/products/' + p.id)).moves : [];
    const ro = !can('products') ? 'disabled' : '';
    const d = dialog(`<form id="pf" class="stack"><h2 style="margin:0">${p ? esc(p.name) : t('addProduct')}</h2>
      <label class="field">${t('name')}<input type="text" name="name" value="${esc(p?.name || '')}" required ${ro}></label>
      <div class="grid2"><label class="field">${t('barcode')}<input type="text" name="barcode" class="ltr" value="${esc(p?.barcode || '')}" ${ro}></label><label class="field">${t('sku')}<input type="text" name="sku" class="ltr" value="${esc(p?.sku || '')}" ${ro}></label></div>
      <div class="grid2"><label class="field">${t('category')}<input type="text" name="category" list="cats" value="${esc(p?.category || B.categories[0] || '')}" ${ro}><datalist id="cats">${B.categories.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label><label class="field">${t('unit')}<input type="text" name="unit" list="units" value="${esc(p?.unit || B.units[0] || '')}" ${ro}><datalist id="units">${B.units.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label></div>
      <label class="field">وصف المنتج<input type="text" name="description" maxlength="500" value="${esc(p?.description || '')}" ${ro}></label>
      <label class="field">رابط صورة المنتج<input type="url" name="imageUrl" class="ltr" placeholder="https://..." value="${esc(p?.imageUrl || '')}" ${ro}></label>
      <label class="row" style="justify-content:space-between">عرض المنتج في صفحة المنتجات العامة <span class="switch"><input type="checkbox" name="public" ${p?.public !== false ? 'checked' : ''} ${ro}></span></label>
      <div class="grid4"><label class="field">${t('price')}<input type="number" name="price" min="0" step="any" value="${p?.price ?? ''}" ${ro}></label>${can('cost') ? `<label class="field">${t('cost')}<input type="number" name="cost" min="0" step="any" value="${p?.cost ?? ''}"></label>` : ''}<label class="field">${t('minStock')}<input type="number" name="minStock" min="0" step="any" value="${p?.minStock ?? ''}" ${ro}></label>${p ? '' : `<label class="field">${t('stock')}<input type="number" name="stock" min="0" step="any"></label>`}</div>
      <div class="err" id="pe"></div>${can('products') ? `<div class="row"><button class="btn primary" type="submit">${t('save')}</button>${p ? `<button class="btn danger" type="button" id="pd">${t('del')}</button>` : ''}<span class="spacer"></span><button class="btn" type="button" data-close>${t('close')}</button></div>` : `<div class="row"><span class="spacer"></span><button class="btn" type="button" data-close>${t('close')}</button></div>`}
      ${moves.length ? `<h3 style="margin:8px 0 0">${t('moves')}</h3><div class="stack small">${moves.slice(0, 25).map((m) => `<div class="row"><span class="muted">${new Date(m.at).toLocaleString(loc(), { dateStyle: 'short', timeStyle: 'short' })}</span><span>${t('mv_' + m.type)}</span><b style="color:${m.qty < 0 ? 'var(--bad)' : 'var(--good)'}">${m.qty > 0 ? '+' : ''}${num(m.qty)}</b><span class="muted">${esc(m.ref ? '#' + m.ref : '')} ${esc(m.note)}</span></div>`).join('')}</div>` : ''}</form>`);
    const f = $('#pf', d);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = { name: f.name.value, barcode: f.barcode.value, sku: f.sku.value, category: f.category.value, unit: f.unit.value, price: f.price.value, cost: f.cost?.value, minStock: f.minStock.value, stock: f.stock?.value, description: f.description.value, imageUrl: f.imageUrl.value, public: f.public.checked };
      try { if (p) await api('/api/products/' + p.id, { method: 'PUT', body }); else await api('/api/products', { method: 'POST', body }); d.close(); toast(t('saved')); B = await api('/api/basics'); done(); } catch (err) { $('#pe', d).textContent = err.message; }
    };
    if ($('#pd', d)) $('#pd', d).onclick = async () => { if (!confirm(t('delQ'))) return; await api('/api/products/' + p.id, { method: 'DELETE', body: {} }); d.close(); done(); };
  }
  function stockForm(kind, products, done) {
    const opts = products.map((p) => `<option value="${p.id}">${esc(p.name)} (${num(p.stock)})</option>`).join('');
    const row = () => `<div class="grid4" data-row><label class="field small">${t('name')}<select>${opts}</select></label><label class="field small">${t('qty')}<input type="number" min="0" step="any"></label>${kind === 'receive' && owner() ? `<label class="field small">${t('cost')}<input type="number" min="0" step="any"></label>` : ''}</div>`;
    const d = dialog(`<form id="sf2" class="stack"><h2 style="margin:0">${t(kind)}</h2>${kind === 'count' ? `<p class="small muted" style="margin:0">${t('countHint')}</p>` : `<div class="grid2"><label class="field">${t('supplier')}<input type="text" name="supplier"></label><label class="field">${t('ref')}<input type="text" name="ref"></label></div>`}
      <div class="stack" id="rows">${row()}</div><button class="btn sm" type="button" id="ar" style="justify-self:start">${t('addLine')}</button>
      <div class="row"><button class="btn primary" type="submit">${t('save')}</button><span class="spacer"></span><button class="btn" type="button" data-close>${t('close')}</button></div></form>`, true);
    $('#ar', d).onclick = () => $('#rows', d).insertAdjacentHTML('beforeend', row());
    $('#sf2', d).onsubmit = async (e) => {
      e.preventDefault();
      const items = $$('[data-row]', d).map((r) => { const [sel, q, c] = [$('select', r), ...$$('input', r)]; return { productId: sel.value, qty: q.value === '' ? null : Number(q.value), cost: c && c.value !== '' ? Number(c.value) : undefined }; }).filter((x) => x.qty != null);
      try { await api(kind === 'receive' ? '/api/stock/receive' : '/api/stock/count', { method: 'POST', body: { items, supplier: e.target.supplier?.value, ref: e.target.ref?.value } }); d.close(); toast(t('saved')); done(); } catch (err) { toast(err.message); }
    };
  }
  function labelsForm(products) {
    const withCode = products.filter((p) => p.barcode || p.sku);
    const d = dialog(`<form id="lf" class="stack"><h2 style="margin:0">${t('labels')}</h2><div class="stack" style="max-height:50vh;overflow:auto">${withCode.map((p) => `<label class="row small"><input type="number" min="0" value="0" data-l="${p.id}" style="width:70px" aria-label="${t('copies')}"> ${esc(p.name)} <span class="muted mono">${esc(p.barcode || p.sku)}</span></label>`).join('')}</div>
      <div class="row"><button class="btn primary" type="submit">${t('print')}</button><span class="spacer"></span><button class="btn" type="button" data-close>${t('close')}</button></div></form>`);
    $('#lf', d).onsubmit = (e) => {
      e.preventDefault();
      const out = [];
      $$('[data-l]', d).forEach((i) => { const p = withCode.find((x) => x.id === i.dataset.l); for (let k = 0; k < Number(i.value || 0); k++) out.push(`<div class="lbl"><div>${esc(p.name)}</div><img src="/api/barcode.svg?code=${encodeURIComponent(p.barcode || p.sku)}" alt=""><b>${num(p.price)} ${esc(B.currency)}</b></div>`); });
      if (!out.length) return;
      const el = $('#print');
      el.className = '';
      el.innerHTML = `<div class="labels">${out.join('')}</div>`;
      d.close();
      const imgs = $$('img', el);
      let left = imgs.length;
      imgs.forEach((im) => { if (im.complete) left--; else im.onload = im.onerror = () => { if (--left <= 0) window.print(); }; });
      if (left <= 0) window.print();
    };
  }

  // ---------- sales ----------
  async function pSales(main, day) {
    const r = await api('/api/sales' + (day ? '?day=' + day : ''));
    main.innerHTML = `<div class="page"><div class="page-head"><h1>${t('sales')}</h1><div class="row"><input type="date" id="d" value="${esc(r.day)}" aria-label="${t('day')}">${can('reports') ? `<a class="btn" href="/api/sales.csv">${t('exportCsv')}</a>` : ''}</div></div>
      <div class="grid4"><div class="card stat"><b>${r.totals.count}</b><span>${t('count2')}</span></div><div class="card stat"><b>${money(r.totals.total)}</b><span>${t('revenue')}</span></div><div class="card stat"><b>${money(r.totals.cash)}</b><span>${t('cashTotal')}</span></div></div>
      ${r.sales.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>${t('time')}</th><th>${t('items')}</th><th>${t('method')}</th><th>${t('total')}</th><th></th></tr></thead><tbody>
      ${r.sales.map((x) => `<tr${x.refunded ? ' style="opacity:.5"' : ''}><td class="mono"><b>${x.no}</b></td><td class="small">${new Date(x.at).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' })}</td><td class="small">${x.items.map((i) => `${esc(i.name)} × ${num(i.qty)}`).join('، ')}</td><td>${t('m_' + x.method)}</td><td class="num"><b>${num(x.total)}</b></td>
        <td><div class="row" style="gap:6px">${x.refunded ? `<span class="pill off">${t('refunded')}</span>` : ''}<button class="btn sm" type="button" data-rp="${x.no}">${t('reprint')}</button>${can('refund') && !x.refunded ? `<button class="btn sm danger" type="button" data-rf="${x.no}">${t('refund')}</button>` : ''}</div></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="card empty">${t('noSales')}</div>`}</div>`;
    $('#d').onchange = () => pSales(main, $('#d').value);
    $$('[data-rp]', main).forEach((b) => (b.onclick = () => printReceipt(r.sales.find((x) => x.no === Number(b.dataset.rp)))));
    $$('[data-rf]', main).forEach((b) => (b.onclick = async () => { if (!confirm(t('refundQ'))) return; try { await api(`/api/sales/${b.dataset.rf}/refund`, { method: 'POST', body: {} }); toast(t('saved')); pSales(main, r.day); } catch (err) { toast(err.message); } }));
  }

  // ---------- reports ----------
  async function pReport(main) {
    const o = await api('/api/overview');
    const max = Math.max(1, ...o.perDay.map((d) => d.total));
    const hmax = Math.max(1, ...o.month.hours);
    main.innerHTML = `<div class="page"><div class="page-head"><h1>${t('report')}</h1></div>
      <div class="grid4"><div class="card stat"><b>${money(o.today.revenue)}</b><span>${t('today')} · ${o.today.count} ${t('invoices')}</span></div><div class="card stat"><b>${money(o.today.profit)}</b><span>${t('profit')} ${t('today')}</span><span class="small muted">بعد الخصم والمرتجعات</span></div>
        <div class="card stat"><b>${money(o.month.revenue)}</b><span>${t('month')} · ${t('avgTicket')} ${num(o.month.avgTicket)}</span></div><div class="card stat"><b>${money(o.month.profit)}</b><span>${t('profit')} ${t('month')}</span></div></div>
      <section class="card"><h2>${t('last30')}</h2><div class="bars" style="grid-template-columns:repeat(30,1fr)">${o.perDay.map((d, i) => `<div class="bar ${i === 29 ? 'today' : ''}" title="${esc(d.day)}: ${num(d.total)}"><i style="height:${Math.max(2, Math.round((d.total / max) * 110))}px"></i></div>`).join('')}</div></section>
      <div class="grid2"><section class="card"><h2>${t('lowList')} <span class="muted small">· ${o.out} ${t('outN')}</span></h2>${o.low.length ? `<table style="min-width:0"><tbody>${o.low.map((p) => `<tr><td>${esc(p.name)}</td><td class="num"><b style="color:var(--bad)">${num(p.stock)}</b> / ${num(p.minStock)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">—</p>'}</section>
        <section class="card"><h2>${t('top')} · ${t('month')}</h2><table style="min-width:0"><tbody>${o.month.top.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${num(p.qty)}</td><td class="num">${money(p.revenue)}</td><td class="num muted">${num(p.profit)}</td></tr>`).join('')}</tbody></table></section></div>
      <div class="grid2"><section class="card"><h2>${t('byCat')}</h2><table style="min-width:0"><tbody>${o.month.byCategory.map((c) => `<tr><td>${esc(c.k)}</td><td class="num">${money(c.v)}</td></tr>`).join('')}</tbody></table>
          <h2>${t('byMethod')}</h2><table style="min-width:0"><tbody>${o.month.byMethod.map((c) => `<tr><td>${t('m_' + c.k)}</td><td class="num">${money(c.v)}</td></tr>`).join('')}</tbody></table></section>
        <section class="card"><h2>${t('byHour')}</h2><div class="bars" style="grid-template-columns:repeat(24,1fr)">${o.month.hours.map((h, i) => `<div class="bar" title="${i}:00 · ${num(h)}"><i style="height:${Math.max(2, Math.round((h / hmax) * 110))}px"></i></div>`).join('')}</div><div class="row small muted"><span>0:00</span><span class="spacer"></span><span>23:00</span></div>
          <p>${t('stockValue')}: <b>${money(o.stockValue)}</b> · ${t('retail')} ${money(o.retailValue)}</p><p class="small muted">${t('refunds')}: ${o.month.refunds} · ${t('discount')}: ${num(o.month.discounts)}</p></section></div></div>`;
  }


  async function pRestaurant(main) {
    const refresh = async () => {
      const [overview, products] = await Promise.all([api('/api/erp/restaurant/overview'), api('/api/products')]);
      const active = overview.orders.filter(o => !['closed', 'cancelled'].includes(o.status));
      main.innerHTML = `<div class="page"><div class="page-head"><div><h1>إدارة المطعم والكافيه</h1><p class="muted small">الطاولات · قائمة الطعام · الوصفات · طلبات المطبخ · التحصيل</p></div><button class="btn" id="restaurant-refresh">تحديث</button></div>
        <div class="grid4"><div class="card"><div class="muted small">الطلبات النشطة</div><div class="total">${active.length}</div></div><div class="card"><div class="muted small">المبالغ المتبقية</div><div class="total">${money(overview.unpaid)}</div></div><div class="card"><div class="muted small">الطاولات</div><div class="total">${overview.tables.length}</div></div><div class="card"><div class="muted small">أصناف القائمة</div><div class="total">${overview.menu.length}</div></div></div>
        <div class="grid2"><form class="card stack" id="restaurant-table-form"><h2>إضافة طاولة</h2><label class="field">اسم الطاولة<input name="name" required maxlength="80" placeholder="طاولة 1"></label><label class="field">عدد المقاعد<input name="seats" type="number" min="1" max="100" value="4"></label><label class="field">المنطقة<input name="zone" value="الداخل"></label><button class="btn primary">حفظ الطاولة</button></form>
        <form class="card stack" id="restaurant-menu-form"><h2>إضافة صنف للقائمة</h2><label class="field">اسم الصنف<input name="name" required maxlength="120"></label><label class="field">القسم<input name="category" value="رئيسي"></label><label class="field">السعر<input name="price" type="number" min="0" step="0.01" required></label><button class="btn primary">حفظ الصنف</button></form></div>
        <form class="card stack" id="restaurant-recipe-form"><h2>وصفة وربطها بالمخزون</h2><p class="small muted">حدد كمية المكون التي تُستهلك عند بيع وحدة واحدة من الصنف.</p><div class="grid3"><label class="field">صنف القائمة<select name="menuItemId" required>${overview.menu.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label><label class="field">مكون المخزون<select name="productId" required>${products.products.map(x=>`<option value="${esc(x.id)}">${esc(x.name)} — رصيد ${num(x.stock)}</option>`).join('')}</select></label><label class="field">الكمية لكل وجبة<input name="qty" type="number" min="0.001" step="0.001" required></label></div><button class="btn">حفظ الوصفة</button></form>
        <form class="card stack" id="restaurant-order-form"><h2>فتح طلب جديد</h2><div class="grid3"><label class="field">طريقة الخدمة<select name="serviceType"><option value="dine_in">داخل المطعم</option><option value="takeaway">تيك أواي</option><option value="delivery">توصيل</option></select></label><label class="field">الطاولة<select name="tableId"><option value="">بدون طاولة</option>${overview.tables.filter(t=>t.active && t.status==='available').map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label><label class="field">العميل<input name="customerName" placeholder="اختياري"></label></div><div class="grid3"><label class="field">الصنف<select name="menuItemId" required>${overview.menu.filter(x=>x.active).map(x=>`<option value="${esc(x.id)}">${esc(x.name)} — ${money(x.price)}</option>`).join('')}</select></label><label class="field">الكمية<input name="qty" type="number" min="0.001" step="0.001" value="1" required></label><label class="field">ملاحظات للمطبخ<input name="notes" maxlength="300"></label></div><button class="btn primary">إرسال الطلب</button></form>
        <section class="card stack"><h2>الطاولات</h2><div class="grid3">${overview.tables.map(t=>`<div class="card"><b>${esc(t.name)}</b><div class="small muted">${esc(t.zone||'')} · ${num(t.seats)} مقاعد</div><span class="badge">${t.status==='occupied'?'مشغولة':'متاحة'}</span></div>`).join('')||'<p class="muted">لا توجد طاولات بعد.</p>'}</div></section>
        <section class="card stack"><h2>طلبات المطبخ والطلبات المفتوحة</h2>${active.length ? active.map(o=>`<div class="card stack"><div class="row"><b>طلب #${o.number}</b><span class="spacer"></span><b>${money(o.total)}</b></div><div class="small muted">${o.tableName?`طاولة ${esc(o.tableName)} · `:''}${o.serviceType==='delivery'?'توصيل':o.serviceType==='dine_in'?'داخل المطعم':'تيك أواي'} · ${o.status} · ${o.paymentStatus||'unpaid'}</div><div>${o.items.map(i=>`${esc(i.name)} × ${num(i.qty)}`).join('، ')}</div><div class="row wrap"><button class="btn sm" data-order-status="${esc(o.id)}" data-next-status="${o.status==='new'?'preparing':o.status==='preparing'?'ready':o.status==='ready'?'served':'closed'}">${o.status==='new'?'إرسال للمطبخ':o.status==='preparing'?'جاهز':o.status==='ready'?'تم التقديم':'إغلاق الطلب'}</button><button class="btn sm" data-order-pay="${esc(o.id)}" data-remaining="${Math.max(0,o.total-o.paid)}">تحصيل المتبقي (${money(Math.max(0,o.total-o.paid))})</button></div></div>`).join('') : '<p class="muted">لا توجد طلبات مفتوحة.</p>'}</section></div>`;
      $('#restaurant-refresh').onclick = refresh;
      $('#restaurant-table-form').onsubmit = async e => { e.preventDefault(); const f=e.currentTarget; try { await api('/api/erp/restaurant/tables',{method:'POST',body:{name:f.name.value,seats:Number(f.seats.value),zone:f.zone.value}}); toast('تم حفظ الطاولة'); refresh(); } catch(err){toast(err.message);} };
      $('#restaurant-menu-form').onsubmit = async e => { e.preventDefault(); const f=e.currentTarget; try { await api('/api/erp/restaurant/menu',{method:'POST',body:{name:f.name.value,category:f.category.value,price:Number(f.price.value)}}); toast('تم حفظ الصنف'); refresh(); } catch(err){toast(err.message);} };
      $('#restaurant-recipe-form').onsubmit = async e => { e.preventDefault(); const f=e.currentTarget; try { await api('/api/erp/restaurant/recipes',{method:'POST',body:{menuItemId:f.menuItemId.value,ingredients:[{productId:f.productId.value,qty:Number(f.qty.value)}]}}); toast('تم حفظ الوصفة'); } catch(err){toast(err.message);} };
      $('#restaurant-order-form').onsubmit = async e => { e.preventDefault(); const f=e.currentTarget; try { await api('/api/erp/restaurant/orders',{method:'POST',body:{serviceType:f.serviceType.value,tableId:f.tableId.value||undefined,customerName:f.customerName.value,items:[{menuItemId:f.menuItemId.value,qty:Number(f.qty.value),notes:f.notes.value}]}}); toast('تم فتح الطلب'); refresh(); } catch(err){toast(err.message);} };
      $$('[data-order-status]',main).forEach(b=>b.onclick=async()=>{try{await api(`/api/erp/restaurant/orders/${encodeURIComponent(b.dataset.orderStatus)}/status`,{method:'PATCH',body:{status:b.dataset.nextStatus}});refresh();}catch(err){toast(err.message);}});
      $$('[data-order-pay]',main).forEach(b=>b.onclick=async()=>{const amount=Number(b.dataset.remaining);if(!(amount>0))return;const d=dialog(`<form id="restaurant-payment" class="stack"><h2>تحصيل الطلب</h2><label class="field">المبلغ<input name="amount" type="number" min="0.01" max="${amount}" step="0.01" value="${amount}" required></label><label class="field">طريقة الدفع<select name="method"><option value="cash">نقدي</option><option value="card">بطاقة</option><option value="bank">تحويل بنكي</option><option value="wallet">محفظة</option></select></label><div class="row"><button class="btn primary">تأكيد التحصيل</button><button class="btn" type="button" data-close>إلغاء</button></div></form>`);$('#restaurant-payment',d).onsubmit=async e=>{e.preventDefault();const f=e.currentTarget;try{await api(`/api/erp/restaurant/orders/${encodeURIComponent(b.dataset.orderPay)}/payments`,{method:'POST',body:{amount:Number(f.amount.value),method:f.method.value}});d.close();toast('تم تسجيل التحصيل');refresh();}catch(err){toast(err.message);}};});
    };
    try { await refresh(); } catch(err) { main.innerHTML = `<div class="card"><h2>تعذر تحميل وحدة المطاعم</h2><p>${esc(err.message)}</p></div>`; }
  }

  async function pSettings(main) {
    const { settings: s } = await api('/api/settings');
    const hook = `${location.origin}/hooks/order?key=${s.hookKey}`;
    main.innerHTML = `<div class="page"><div class="page-head"><h1>${t('settings')}</h1></div>
      <form class="card" id="sf" style="max-width:780px"><h2>${t('general')}</h2>
        <h3>نوع النشاط وإعدادات التشغيل</h3><div class="grid2"><label class="field">نوع النشاط<select name="businessType"><option value="general" ${s.businessType==='general'?'selected':''}>محل تجاري عام</option><option value="spice_shop" ${s.businessType==='spice_shop'?'selected':''}>عطارة</option><option value="mini_market" ${s.businessType==='mini_market'?'selected':''}>ميني ماركت</option><option value="supermarket" ${s.businessType==='supermarket'?'selected':''}>سوبر ماركت</option><option value="hypermarket" ${s.businessType==='hypermarket'?'selected':''}>سوبر ماركت كبير / هايبر ماركت</option><option value="wholesale" ${s.businessType==='wholesale'?'selected':''}>تجارة جملة وتوزيع</option><option value="retail_wholesale" ${s.businessType==='retail_wholesale'?'selected':''}>جملة وقطاعي</option><option value="restaurant" ${s.businessType==='restaurant'?'selected':''}>مطعم</option><option value="cafe" ${s.businessType==='cafe'?'selected':''}>كافيه</option></select></label><label class="field">حجم النشاط<select name="businessSize"><option value="single_small" ${s.businessSize==='single_small'?'selected':''}>صغير — محل واحد</option><option value="single_medium" ${s.businessSize==='single_medium'?'selected':''}>متوسط — محل واحد</option><option value="single_large" ${(!s.businessSize||s.businessSize==='single_large')?'selected':''}>كبير — محل واحد</option></select></label></div>
        <fieldset style="border:1px solid var(--line);border-radius:12px;padding:10px"><legend>طرق البيع والخدمة</legend><div class="grid2">${[['piece','بالقطعة'],['weight','بالوزن / الكيلو'],['volume','باللتر / الحجم'],['wholesale','جملة'],['retail','قطاعي'],['dine_in','داخل المطعم'],['takeaway','تيك أواي'],['delivery','توصيل']].map(([v,l])=>`<label><input type="checkbox" name="salesMode" value="${v}" ${(s.salesModes||['piece','weight','wholesale']).includes(v)?'checked':''}> ${l}</label>`).join('')}</div></fieldset>
        <div class="grid2"><label class="field">اسم المحل / النشاط<input type="text" name="businessName" value="${esc(s.businessName)}"></label><label class="field">${t('phone')}<input type="tel" name="phone" class="ltr" value="${esc(s.phone)}"></label></div>
        <div class="card stack" style="gap:6px"><label class="row" style="gap:8px"><input type="checkbox" name="loyaltyOn" ${B.loyalty?.on ? 'checked' : ''}><b>نقاط الولاء للعملاء</b></label><p class="small muted" style="margin:0">العميل المسجّل يكسب نقط على كل فاتورة، ويستبدلها بخصم في فاتورة بعدها. المرتجع بيرجّع النقاط.</p><div class="grid2"><label class="field">كل كام جنيه = نقطة<input name="loyaltyEarnEvery" inputmode="decimal" value="${B.loyalty?.earnEvery ?? 10}"></label><label class="field">قيمة النقطة بالجنيه<input name="loyaltyPointValue" inputmode="decimal" value="${B.loyalty?.pointValue ?? 0.5}"></label></div></div>
        <label class="field">رقم التسجيل الضريبي (بيظهر على الفاتورة وفي الفاتورة الإلكترونية)<input type="text" name="taxId" class="ltr" value="${esc(s.taxId || '')}"></label>
        <label class="field">${t('address')}<input type="text" name="address" value="${esc(s.address)}"></label>
        <div class="grid4"><label class="field">${t('currency')}<input type="text" name="currency" value="${esc(s.currency)}"></label><label class="field">${t('taxRate')}<input type="number" name="taxRate" min="0" max="50" step="any" value="${s.taxRate}"></label><label class="field">${t('tz')}<input type="text" name="timezone" class="ltr" value="${esc(s.timezone)}"></label></div>
        <label class="row" style="justify-content:space-between">${t('taxIncluded')}<span class="switch"><input type="checkbox" name="taxIncluded" ${s.taxIncluded ? 'checked' : ''}></span></label>
        <label class="row" style="justify-content:space-between">${t('allowNegative')}<span class="switch"><input type="checkbox" name="allowNegative" ${s.allowNegative ? 'checked' : ''}></span></label>
        <label class="field">${t('footer')}<input type="text" name="footer" value="${esc(s.footer)}"></label>
        <div class="grid2"><label class="field">${t('categories')}<textarea name="categories" rows="5">${esc(s.categories.join('\n'))}</textarea></label><label class="field">${t('units')}<textarea name="units" rows="5">${esc(s.units.join('\n'))}</textarea></label></div>
        <label class="field">${t('staffPin')}<input type="text" name="staffPin" class="ltr" inputmode="numeric" value="${esc(s.staffPin)}" style="max-width:200px"></label><p class="small muted" style="margin:0">${t('staffHint')}</p>
        <h2>هوية المحل والمتجر</h2>
        <p class="small muted">اكتب اسم نشاطك وارفع شعاره؛ سيظهران للعملاء في صفحة المتجر.</p>
        <div class="grid2"><label class="field">شعار المحل (PNG / JPG / WebP)<input type="file" id="brandLogoFile" accept="image/png,image/jpeg,image/webp"><small class="muted">حتى 1.5 ميجابايت</small></label><label class="field">لون المتجر الأساسي<input type="color" name="brandColor" value="${esc(s.brandColor || '#0f766e')}" style="height:44px;padding:4px"></label></div>
        <div class="row" style="align-items:center;gap:12px"><img id="brandLogoPreview" src="${esc(s.brandLogo || '')}" alt="معاينة الشعار" style="${s.brandLogo ? '' : 'display:none;'}width:64px;height:64px;object-fit:contain;border:1px solid var(--line);border-radius:12px;background:#fff;padding:5px"><button class="btn sm" type="button" id="clearBrandLogo">إزالة الشعار</button><a class="btn sm" href="/store" target="_blank" rel="noopener">معاينة المتجر</a></div>
        <h2>واتساب والمتجر الإلكتروني</h2>
        <p class="small muted">صندوق استقبال والرد على رسائل واتساب: <a href="/inbox" target="_blank" rel="noopener">افتح صندوق الرسائل</a>. لإكمال الربط الرسمي راجع دليل WhatsApp Cloud API واضبط أسرار Meta على الخادم فقط.</p>
        <label class="field">رقم واتساب الطلبات والعملاء (بصيغة دولية أو رقم مصري)<input type="tel" name="whatsappNumber" class="ltr" inputmode="tel" placeholder="2010xxxxxxxx" value="${esc(s.whatsappNumber || s.phone || '')}"></label>
        <label class="field">عنوان صفحة المنتجات<input type="text" name="storefrontTitle" value="${esc(s.storefrontTitle || 'منتجاتنا')}"></label>
        <label class="field">وصف صفحة المنتجات<input type="text" name="storefrontDescription" value="${esc(s.storefrontDescription || 'تصفح المنتجات واطلب مباشرة عبر واتساب')}"></label>
        <label class="row" style="justify-content:space-between">تفعيل صفحة المنتجات العامة <span class="switch"><input type="checkbox" name="storefrontEnabled" ${s.storefrontEnabled !== false ? 'checked' : ''}></span></label>
        <label class="row" style="justify-content:space-between">إظهار الكميات المتاحة للعملاء <span class="switch"><input type="checkbox" name="storefrontShowStock" ${s.storefrontShowStock ? 'checked' : ''}></span></label>
        <p class="small muted">رابط صفحة المنتجات: <a href="/store" target="_blank" rel="noopener">${esc(location.origin)}/store</a> — العملاء يختارون المنتجات ويرسلون الطلب إلى واتساب، ولا يتم خصم المخزون إلا بعد تسجيل البيع/تأكيد الطلب داخل دكان.</p>
        <h2>${t('integrations')}</h2><label class="field">${t('webhook')}<input type="url" name="webhookUrl" class="ltr" value="${esc(s.webhookUrl)}"></label>
        <p class="small muted" style="margin:0">${t('hook')}</p><div class="copy"><pre>${esc(hook)}</pre><button class="btn sm" type="button" id="hc">${t('copy')}</button></div>
        <div class="row"><button class="btn primary" type="submit">${t('save')}</button></div></form>
      <form class="card" id="pf" style="max-width:480px"><h2>${t('pwTitle')}</h2><label class="field" for="pc">${t('current')}<input type="password" id="pc" autocomplete="current-password"></label><label class="field" for="pn">${t('next')}<input type="password" id="pn" autocomplete="new-password"></label><div class="err" id="pe"></div><div class="row" style="flex-wrap:wrap"><button class="btn primary" type="submit">${t('changePw')}</button><button class="btn" type="button" id="logoutAll">تسجيل الخروج من كل الأجهزة</button></div><p class="muted small" style="margin:0">لو ضاع جهاز أو شاركت كلمة المرور، ده بيقفل كل الجلسات المفتوحة ما عدا جلستك الحالية.</p></form>
      <p class="muted small">دكان · ${esc(session.version)} · MIT · Bahaa Adam</p></div>`;
    const f = $('#sf');
    let brandLogo = s.brandLogo || '';
    $('#brandLogoFile').onchange = () => { const file = $('#brandLogoFile').files[0]; if (!file) return; if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 1.5 * 1024 * 1024) { toast('اختر صورة PNG أو JPG أو WebP بحجم لا يتجاوز 1.5 ميجابايت'); $('#brandLogoFile').value = ''; return; } const reader = new FileReader(); reader.onload = () => { brandLogo = String(reader.result); $('#brandLogoPreview').src = brandLogo; $('#brandLogoPreview').style.display = ''; }; reader.readAsDataURL(file); };
    $('#clearBrandLogo').onclick = () => { brandLogo = ''; $('#brandLogoPreview').removeAttribute('src'); $('#brandLogoPreview').style.display = 'none'; $('#brandLogoFile').value = ''; };
    const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
    f.onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/api/settings', { method: 'PUT', body: { settings: { loyaltyOn: f.loyaltyOn.checked, loyaltyEarnEvery: f.loyaltyEarnEvery.value, loyaltyPointValue: f.loyaltyPointValue.value, taxId: f.taxId.value, businessName: f.businessName.value, businessType: f.businessType.value, businessSize: f.businessSize.value, salesModes: $$('input[name="salesMode"]:checked', f).map((x) => x.value), brandLogo, brandColor: f.brandColor.value, phone: f.phone.value, address: f.address.value, currency: f.currency.value, taxRate: Number(f.taxRate.value || 0), timezone: f.timezone.value, taxIncluded: f.taxIncluded.checked, allowNegative: f.allowNegative.checked, footer: f.footer.value, categories: lines(f.categories.value), units: lines(f.units.value), staffPin: f.staffPin.value, webhookUrl: f.webhookUrl.value, whatsappNumber: f.whatsappNumber.value, storefrontTitle: f.storefrontTitle.value, storefrontDescription: f.storefrontDescription.value, storefrontEnabled: f.storefrontEnabled.checked, storefrontShowStock: f.storefrontShowStock.checked } } }); B = await api('/api/basics'); toast(t('saved')); } catch (err) { toast(err.message); }
    };
    $('#hc').onclick = async () => { try { await navigator.clipboard.writeText(hook); toast(t('copied')); } catch { toast(hook); } };
    $('#logoutAll').onclick = async () => { if (!confirm('هتتقفل كل الجلسات على كل الأجهزة (غير الجهاز ده). متأكد؟')) return; try { await api('/api/logout-all', { method: 'POST', body: {} }); toast('اتقفلت كل الجلسات الأخرى ✓'); } catch (err) { toast(err.message); } };
    $('#pf').onsubmit = async (e) => { e.preventDefault(); try { await api('/api/password', { method: 'POST', body: { current: $('#pc').value, next: $('#pn').value } }); toast(t('saved')); } catch (err) { $('#pe').textContent = err.message; } };
  }
  window.DK = { api, $, $$, esc, num, money, toast, dialog, t, loc, owner, can, icon, waLink, printReceipt, hashParts, route, boot, get B() { return B; }, get catalog() { return catalog; }, go: (h) => { location.hash = h; } };
  boot();
}
)();
