/* دكان — صالة المطعم: مخطط الطاولات، أخذ الطلب، التحصيل، وشاشة المطبخ (KDS). */
(function () {
  'use strict';
  const DK = window.DK;
  const { api, $, $$, esc, num, toast, dialog } = DK;
  const P = (window.DKP = window.DKP || {});
  const R = '/api/erp/restaurant';

  const STATUS = { new: 'لم يُرسل للمطبخ', preparing: 'قيد التحضير', ready: 'جاهز للتقديم', served: 'تم التقديم', closed: 'مغلق', cancelled: 'ملغي' };
  const SERVICE = { dine_in: 'داخل المطعم', takeaway: 'تيك أواي', delivery: 'توصيل' };
  const METHODS = [['cash', 'كاش'], ['card', 'كارت'], ['wallet', 'محفظة'], ['bank', 'تحويل']];
  const minsSince = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000)) : 0);
  const fmt = (n) => `${num(n)} <span class="small muted">${esc(DK.B?.currency || '')}</span>`;
  const canServe = () => DK.owner() || DK.can('restaurant');
  const canKitchen = () => DK.owner() || DK.can('kitchen');
  const denied = (main) => { main.innerHTML = '<div class="page"><div class="card empty"><b>الصفحة دي محتاجة صلاحية «خدمة المطعم» أو «شاشة المطبخ».</b><p class="muted small">اطلب من المالك يغيّر صلاحيتك من «الموظفون والصلاحيات».</p></div></div>'; };
  const fail = (e) => toast(e?.message || 'حصلت مشكلة، حاول تاني');
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

  function beep() {
    try {
      const c = new (window.AudioContext || window.webkitAudioContext)();
      const o = c.createOscillator(); const g = c.createGain();
      o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.2; o.start();
      setTimeout(() => { o.frequency.value = 1100; }, 140); setTimeout(() => { o.stop(); c.close(); }, 320);
    } catch { /* no audio */ }
  }

  // Re-run `fn` while the page is on screen. Stops by itself when the page is replaced.
  function poll(root, fn, ms) {
    let busy = false;
    const id = setInterval(async () => {
      if (!root.isConnected) return clearInterval(id);
      if (busy || document.hidden || document.querySelector('dialog[open]')) return;
      busy = true;
      try { await fn(); } catch { /* keep the last screen; the next tick retries */ } finally { busy = false; }
    }, ms);
  }

  const load = () => api(`${R}/overview?scope=active`);
  const orderOf = (ov, id) => ov.orders.find((o) => o.id === id);
  const optionsText = (l) => (l.options || []).map((o) => esc(o.name)).join('، ');

  // ------------------------------------------------------------------------------------------ floor
  P.floor = async function floor(main) {
    if (!canServe()) return denied(main);
    const root = document.createElement('div');
    root.className = 'page';
    main.replaceChildren(root);
    let ov = await load();
    let zone = '';

    const tableState = (t) => {
      if (t.status !== 'occupied') return { key: 'free', label: 'متاحة', order: null };
      const o = orderOf(ov, t.currentOrderId);
      if (!o) return { key: 'busy', label: 'مشغولة', order: null };
      if (o.status === 'ready') return { key: 'ready', label: 'جاهز للتقديم', order: o };
      if (o.status === 'served') return { key: 'pay', label: o.total - o.paid > 0.009 ? 'بانتظار الدفع' : 'جاهزة للإغلاق', order: o };
      return { key: 'busy', label: STATUS[o.status] || 'مشغولة', order: o };
    };

    function draw() {
      const tables = ov.tables.filter((t) => t.active !== false);
      const zones = [...new Set(tables.map((t) => t.zone || 'الداخل'))];
      const shown = tables.filter((t) => !zone || (t.zone || 'الداخل') === zone);
      const free = tables.filter((t) => t.status !== 'occupied').length;
      const walkIns = ov.orders.filter((o) => o.serviceType !== 'dine_in');
      const tableCard = (t) => {
        const s = tableState(t);
        return `<button class="tbl tbl-${s.key}" type="button" data-table="${esc(t.id)}"><b>${esc(t.name)}</b><span class="small muted">${num(t.seats)} مقاعد${zones.length > 1 ? ` · ${esc(t.zone || '')}` : ''}</span><span class="pill">${esc(s.label)}</span>${s.order ? `<span class="small">${fmt(s.order.total)} · ${minsSince(s.order.createdAt)} د</span>` : ''}</button>`;
      };
      const orderCard = (o) => `<button class="tbl tbl-${o.status === 'ready' ? 'ready' : 'busy'}" type="button" data-order="${esc(o.id)}"><b>#${num(o.number)} · ${esc(SERVICE[o.serviceType] || '')}</b><span class="small muted">${esc(o.customerName || 'بدون اسم')}</span><span class="pill">${esc(STATUS[o.status] || o.status)}</span><span class="small">${fmt(o.total)} · ${minsSince(o.createdAt)} د</span></button>`;
      root.innerHTML = `<div class="page-head"><div><h1>صالة المطعم</h1><p class="muted small">${num(free)} من ${num(tables.length)} طاولة متاحة · ${num(ov.orders.length)} طلب نشط</p></div>
        <div class="row"><button class="btn" type="button" data-new="takeaway">+ تيك أواي</button><button class="btn" type="button" data-new="delivery">+ توصيل</button><button class="btn" type="button" id="fl-refresh">تحديث</button></div></div>
        ${zones.length > 1 ? `<div class="cats"><button class="btn sm" type="button" data-zone="" aria-pressed="${!zone}">كل المناطق</button>${zones.map((z) => `<button class="btn sm" type="button" data-zone="${esc(z)}" aria-pressed="${zone === z}">${esc(z)}</button>`).join('')}</div>` : ''}
        ${tables.length ? `<div class="floor">${shown.map(tableCard).join('')}</div>` : `<div class="card empty"><b>لسه مفيش طاولات</b><p class="muted small">${DK.owner() ? 'أضف الطاولات وقائمة الطعام من صفحة «المطعم والكافيه» الأول.' : 'اطلب من المالك إضافة الطاولات.'}</p>${DK.owner() ? '<a class="btn primary" href="#restaurant">إعداد المطعم</a>' : ''}</div>`}
        ${walkIns.length ? `<h2>طلبات التيك أواي والتوصيل</h2><div class="floor">${walkIns.map(orderCard).join('')}</div>` : ''}`;
      $$('[data-zone]', root).forEach((b) => (b.onclick = () => { zone = b.dataset.zone; draw(); }));
      $$('[data-table]', root).forEach((b) => (b.onclick = () => {
        const t = ov.tables.find((x) => x.id === b.dataset.table);
        const s = tableState(t);
        if (s.order) orderPanel(s.order.id); else if (t.status === 'occupied') toast('الطاولة مشغولة بطلب غير ظاهر؛ حدّث الصفحة'); else menuPicker({ table: t });
      }));
      $$('[data-order]', root).forEach((b) => (b.onclick = () => orderPanel(b.dataset.order)));
      $$('[data-new]', root).forEach((b) => (b.onclick = () => menuPicker({ serviceType: b.dataset.new })));
      $('#fl-refresh', root).onclick = refresh;
    }

    async function refresh() { try { ov = await load(); draw(); } catch (e) { fail(e); } }

    // ---- take an order (new) or add a round (existing)
    function menuPicker({ table = null, serviceType = 'dine_in', order = null }) {
      const menu = ov.menu.filter((m) => m.active !== false);
      if (!menu.length) { toast('قائمة الطعام فاضية. أضف الأصناف من صفحة «المطعم والكافيه».'); return; }
      const svc = order ? order.serviceType : table ? 'dine_in' : serviceType;
      const cats = [...new Set(menu.map((m) => m.category || 'عام'))];
      const cart = [];
      let cat = '';
      const title = order ? `إضافة أصناف — ${order.tableName ? esc(order.tableName) : '#' + num(order.number)}` : table ? `طلب جديد — ${esc(table.name)}` : `طلب ${esc(SERVICE[svc])}`;
      const d = dialog(`<div class="stack"><div class="row"><h2 style="margin:0">${title}</h2><span class="spacer"></span><button class="btn sm" type="button" data-close>إغلاق</button></div>
        ${!order && svc !== 'dine_in' ? `<div class="grid2"><label class="field">اسم العميل<input id="mp-name" maxlength="120"></label><label class="field">التليفون<input id="mp-phone" class="ltr" inputmode="tel" maxlength="30"></label></div>${svc === 'delivery' ? '<label class="field">العنوان<input id="mp-addr" maxlength="300"></label>' : ''}` : ''}
        <div class="cats" id="mp-cats"></div><input type="search" id="mp-q" placeholder="بحث في القائمة" aria-label="بحث في القائمة">
        <div class="menu-grid" id="mp-grid"></div><div class="mp-cart" id="mp-cart"></div>
        <div class="row" style="flex-wrap:wrap;gap:8px"><b>الإجمالي قبل الضريبة</b><span class="spacer"></span><b id="mp-total"></b></div>
        <div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn primary" type="button" id="mp-send" disabled>${order ? 'إضافة للطلب' : 'إرسال للمطبخ'}</button>${order ? '' : '<button class="btn" type="button" id="mp-save" disabled>حفظ بدون إرسال</button>'}</div></div>`, true);

      const drawCats = () => {
        $('#mp-cats', d).innerHTML = [['', 'الكل'], ...cats.map((c) => [c, c])].map(([v, l]) => `<button class="btn sm" type="button" data-cat="${esc(v)}" aria-pressed="${cat === v}">${esc(l)}</button>`).join('');
        $$('[data-cat]', d).forEach((b) => (b.onclick = () => { cat = b.dataset.cat; drawCats(); drawGrid(); }));
      };
      const drawGrid = () => {
        const q = $('#mp-q', d).value.trim().toLowerCase();
        const list = menu.filter((m) => (!cat || (m.category || 'عام') === cat) && (!q || m.name.toLowerCase().includes(q)));
        $('#mp-grid', d).innerHTML = list.length ? list.map((m) => `<button class="mi" type="button" data-mi="${esc(m.id)}"><b>${esc(m.name)}</b><span class="small muted">${fmt(m.price)}</span></button>`).join('') : '<p class="muted small">مفيش أصناف مطابقة.</p>';
        $$('[data-mi]', d).forEach((b) => (b.onclick = () => {
          const m = menu.find((x) => x.id === b.dataset.mi);
          const line = cart.find((l) => l.id === m.id && !l.notes);
          if (line) line.qty += 1; else cart.push({ id: m.id, name: m.name, price: m.price, qty: 1, notes: '' });
          drawCart();
        }));
      };
      const drawCart = () => {
        const total = cart.reduce((s, l) => s + l.qty * l.price, 0);
        $('#mp-total', d).innerHTML = fmt(total);
        $('#mp-send', d).disabled = !cart.length;
        if ($('#mp-save', d)) $('#mp-save', d).disabled = !cart.length;
        $('#mp-cart', d).innerHTML = cart.length ? cart.map((l, i) => `<div class="rline"><span class="rq"><button type="button" class="btn sm" data-dec="${i}" aria-label="تقليل">−</button><b>${num(l.qty)}</b><button type="button" class="btn sm" data-inc="${i}" aria-label="زيادة">+</button></span><span class="grow"><b>${esc(l.name)}</b><input class="note" data-note="${i}" maxlength="300" placeholder="ملاحظة للمطبخ (اختياري)" value="${esc(l.notes)}"></span><span class="num">${fmt(l.qty * l.price)}</span></div>`).join('') : '<p class="muted small">اضغط على صنف لإضافته للطلب.</p>';
        $$('[data-inc]', d).forEach((b) => (b.onclick = () => { cart[b.dataset.inc].qty += 1; drawCart(); }));
        $$('[data-dec]', d).forEach((b) => (b.onclick = () => { const l = cart[b.dataset.dec]; l.qty -= 1; if (l.qty <= 0) cart.splice(b.dataset.dec, 1); drawCart(); }));
        $$('[data-note]', d).forEach((inp) => (inp.onchange = () => { cart[inp.dataset.note].notes = inp.value.trim(); }));
      };
      const submit = async (send) => {
        $$('[data-note]', d).forEach((inp) => { cart[inp.dataset.note].notes = inp.value.trim(); });
        const items = cart.map((l) => ({ menuItemId: l.id, qty: l.qty, notes: l.notes }));
        const buttons = $$('#mp-send, #mp-save', d);
        buttons.forEach((b) => { b.disabled = true; });
        try {
          if (order) await api(`${R}/orders/${encodeURIComponent(order.id)}/items`, { method: 'POST', body: { items } });
          else await api(`${R}/orders`, { method: 'POST', body: { serviceType: svc, tableId: table?.id, items, sendToKitchen: send, customerName: $('#mp-name', d)?.value, phone: $('#mp-phone', d)?.value, address: $('#mp-addr', d)?.value } });
          d.close();
          toast(order ? 'اتضافت الأصناف' : send ? 'اتبعت للمطبخ ✓' : 'اتحفظ الطلب');
          refresh();
        } catch (e) { buttons.forEach((b) => { b.disabled = false; }); fail(e); }
      };
      $('#mp-q', d).oninput = drawGrid;
      $('#mp-send', d).onclick = () => submit(true);
      if ($('#mp-save', d)) $('#mp-save', d).onclick = () => submit(false);
      drawCats(); drawGrid(); drawCart();
    }

    // ---- one order: lines, totals and every next step
    function orderPanel(id) {
      const o = orderOf(ov, id);
      if (!o) { toast('الطلب ده اتقفل. حدّث الصفحة.'); return refresh(); }
      const remaining = Math.max(0, Math.round((o.total - o.paid) * 100) / 100);
      const active = !['closed', 'cancelled'].includes(o.status);
      const canCancel = o.status === 'new' || (o.status === 'preparing' && !o.stockConsumed);
      const b = (act, label, cls = '') => `<button class="btn ${cls}" type="button" data-act="${act}">${label}</button>`;
      const actions = [
        o.status === 'new' ? b('status:preparing', 'إرسال للمطبخ', 'primary') : '',
        o.status === 'preparing' && canKitchen() ? b('status:ready', 'الأكل جاهز', 'primary') : '',
        o.status === 'ready' ? b('status:served', 'تم التقديم', 'primary') : '',
        o.status === 'served' && remaining <= 0.009 ? b('status:closed', 'إغلاق الطلب', 'primary') : '',
        active && remaining > 0.009 ? b('pay', `تحصيل ${num(remaining)}`, o.status === 'served' ? 'primary' : '') : '',
        active ? b('add', 'إضافة أصناف') : '',
        active && o.serviceType === 'dine_in' ? b('move', 'نقل لطاولة أخرى') : '',
        b('print', 'طباعة الفاتورة'),
        active && canCancel ? b('status:cancelled', 'إلغاء الطلب', 'danger') : '',
      ].join('');
      const d = dialog(`<div class="stack"><div class="row" style="flex-wrap:wrap"><h2 style="margin:0">${o.tableName ? esc(o.tableName) : esc(SERVICE[o.serviceType] || '')} · #${num(o.number)}</h2><span class="pill">${esc(STATUS[o.status] || o.status)}</span><span class="spacer"></span><span class="small muted">من ${minsSince(o.createdAt)} دقيقة</span><button class="btn sm" type="button" data-close>إغلاق</button></div>
        ${o.customerName || o.phone || o.address ? `<div class="notice small">${esc(o.customerName || '')} ${o.phone ? `· <span dir="ltr">${esc(o.phone)}</span>` : ''} ${o.address ? `· ${esc(o.address)}` : ''}</div>` : ''}
        <div class="mp-cart">${o.items.map((l) => `<div class="rline"><span class="rq"><b>${num(l.qty)}×</b></span><span class="grow"><b>${esc(l.name)}</b>${optionsText(l) ? `<br><span class="small muted">${optionsText(l)}</span>` : ''}${l.notes ? `<br><em class="small">${esc(l.notes)}</em>` : ''}</span><span class="num">${fmt(l.total)}</span></div>`).join('')}</div>
        <div class="small stack" style="gap:2px"><div class="row"><span>المجموع</span><span class="spacer"></span><span>${fmt(o.subtotal)}</span></div>${o.discount ? `<div class="row"><span>خصم</span><span class="spacer"></span><span>− ${fmt(o.discount)}</span></div>` : ''}${o.tax ? `<div class="row"><span>ضريبة ${num(o.taxRate)}%</span><span class="spacer"></span><span>${fmt(o.tax)}</span></div>` : ''}<div class="row"><b>الإجمالي</b><span class="spacer"></span><b>${fmt(o.total)}</b></div><div class="row"><span>المدفوع</span><span class="spacer"></span><span>${fmt(o.paid)}</span></div><div class="row"><b>المتبقي</b><span class="spacer"></span><b>${fmt(remaining)}</b></div></div>
        <div class="row" style="flex-wrap:wrap;gap:8px">${actions}</div>${o.status === 'preparing' && o.stockConsumed ? '<p class="small muted">الطلب اتخصمت مكوناته من المخزون، فمينفعش يتلغي من هنا.</p>' : ''}</div>`, true);

      const patch = async (status) => {
        try { await api(`${R}/orders/${encodeURIComponent(o.id)}/status`, { method: 'PATCH', body: { status } }); d.close(); refresh(); } catch (e) { fail(e); }
      };
      $$('[data-act]', d).forEach((btn) => (btn.onclick = async () => {
        const [act, arg] = btn.dataset.act.split(':');
        if (act === 'status') {
          if (arg === 'cancelled' && !confirm('تلغي الطلب ده؟')) return;
          return patch(arg);
        }
        if (act === 'add') { d.close(); return menuPicker({ order: o }); }
        if (act === 'pay') { d.close(); return payDialog(o, remaining); }
        if (act === 'move') { d.close(); return moveDialog(o); }
        if (act === 'print') {
          return DK.printReceipt({ no: o.number, at: o.createdAt, items: o.items.map((l) => ({ name: l.name, qty: l.qty, price: l.unitPrice })), subtotal: o.subtotal, discount: o.discount, tax: o.tax, total: o.total, method: 'cash', paid: o.paid, change: 0, customer: o.tableName || o.customerName || '' });
        }
      }));
    }

    function payDialog(o, remaining) {
      let method = 'cash';
      const d = dialog(`<form class="stack" id="pay-form"><h2 style="margin:0">تحصيل — #${num(o.number)}</h2><p class="muted small" style="margin:0">المتبقي: ${fmt(remaining)}</p>
        <label class="field">المبلغ<input name="amount" type="number" min="0.01" max="${remaining}" step="any" inputmode="decimal" value="${remaining}" required></label>
        <div class="methods">${METHODS.map(([v, l]) => `<button class="btn sm" type="button" data-m="${v}" aria-pressed="${v === method}">${l}</button>`).join('')}</div>
        <div class="row"><button class="btn primary" type="submit">تأكيد التحصيل</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
      $$('[data-m]', d).forEach((b) => (b.onclick = () => { method = b.dataset.m; $$('[data-m]', d).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.m === method))); }));
      $('#pay-form', d).onsubmit = async (e) => {
        e.preventDefault();
        const amount = Number(e.target.amount.value);
        try {
          const r = await api(`${R}/orders/${encodeURIComponent(o.id)}/payments`, { method: 'POST', body: { amount, method } });
          if (o.status === 'served' && r.remaining <= 0.009) await api(`${R}/orders/${encodeURIComponent(o.id)}/status`, { method: 'PATCH', body: { status: 'closed' } });
          d.close(); toast(r.remaining <= 0.009 ? 'اتحصّل بالكامل ✓' : `اتحصّل. المتبقي ${num(r.remaining)}`); refresh();
        } catch (err) { fail(err); }
      };
    }

    function moveDialog(o) {
      const free = ov.tables.filter((t) => t.active !== false && t.status !== 'occupied');
      if (!free.length) return toast('مفيش طاولة فاضية تنقل ليها');
      const d = dialog(`<form class="stack" id="mv-form"><h2 style="margin:0">نقل #${num(o.number)} من ${esc(o.tableName || '')}</h2>
        <label class="field">الطاولة الجديدة<select name="t">${free.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} (${num(t.seats)} مقاعد)</option>`).join('')}</select></label>
        <div class="row"><button class="btn primary" type="submit">نقل</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
      $('#mv-form', d).onsubmit = async (e) => {
        e.preventDefault();
        try { await api(`${R}/orders/${encodeURIComponent(o.id)}/move`, { method: 'POST', body: { tableId: e.target.t.value } }); d.close(); toast('اتنقل الطلب'); refresh(); } catch (err) { fail(err); }
      };
    }

    draw();
    poll(root, refresh, 8000);
  };

  // ------------------------------------------------------------------------------------------ kitchen display
  P.kitchen = async function kitchen(main) {
    if (!canKitchen() && !canServe()) return denied(main);
    const root = document.createElement('div');
    root.className = 'page kds';
    main.replaceChildren(root);
    let sound = ls.get('dk_kds_sound') !== '0';
    let seen = null;
    let last = { cooking: [], ready: [] };

    const lineHtml = (o, l) => {
      const fresh = o.readyAt && l.addedAt && l.addedAt > o.readyAt;
      return `<li class="${fresh ? 'tk-new' : ''}"><b class="tk-q">${num(l.qty)}</b><span class="grow"><span class="tk-name">${esc(l.name)}</span>${optionsText(l) ? `<span class="small muted"> · ${optionsText(l)}</span>` : ''}${l.notes ? `<em class="tk-note">${esc(l.notes)}</em>` : ''}</span>${fresh ? '<span class="pill warn">جديد</span>' : ''}</li>`;
    };
    const ticket = (o, col) => {
      const since = col === 'cooking' ? o.sentAt || o.createdAt : o.readyAt || o.createdAt;
      const wait = minsSince(since);
      const tone = col === 'cooking' ? (wait >= 20 ? 'late' : wait >= 10 ? 'warn' : 'ok') : 'done';
      const buttons = col === 'cooking'
        ? `<button class="btn primary tk-btn" type="button" data-id="${esc(o.id)}" data-status="ready">جاهز ✓</button>`
        : `${canServe() ? `<button class="btn primary tk-btn" type="button" data-id="${esc(o.id)}" data-status="served">تم التقديم</button>` : ''}${canKitchen() ? `<button class="btn tk-btn" type="button" data-id="${esc(o.id)}" data-status="preparing">استرجاع</button>` : ''}`;
      return `<article class="tk tk-${tone}"><header><b>#${num(o.number)}</b><span>${o.tableName ? esc(o.tableName) : esc(SERVICE[o.serviceType] || '')}</span><span class="spacer"></span><span class="tk-time">${num(wait)} د</span></header><ul>${o.items.map((l) => lineHtml(o, l)).join('')}</ul><footer class="row" style="gap:8px">${buttons}</footer></article>`;
    };

    function draw() {
      root.innerHTML = `<div class="page-head"><div><h1>شاشة المطبخ</h1><p class="muted small">${num(last.cooking.length)} قيد التحضير · ${num(last.ready.length)} جاهز · بتتحدّث لوحدها</p></div>
        <div class="row"><button class="btn" type="button" id="kd-sound" aria-pressed="${sound}">${sound ? '🔔 الصوت شغال' : '🔕 الصوت مقفول'}</button><button class="btn" type="button" id="kd-full">ملء الشاشة</button><button class="btn" type="button" id="kd-refresh">تحديث</button></div></div>
        <div class="kds-cols"><section><h2>قيد التحضير</h2><div class="kds-list">${last.cooking.length ? last.cooking.map((o) => ticket(o, 'cooking')).join('') : '<div class="card empty">مفيش طلبات في المطبخ دلوقتي ✓</div>'}</div></section>
        <section><h2>جاهز للتقديم</h2><div class="kds-list">${last.ready.length ? last.ready.map((o) => ticket(o, 'ready')).join('') : '<div class="card empty small">لا يوجد</div>'}</div></section></div>`;
      $('#kd-sound', root).onclick = () => { sound = !sound; ls.set('dk_kds_sound', sound ? '1' : '0'); if (sound) beep(); draw(); };
      $('#kd-full', root).onclick = () => { if (document.fullscreenElement) document.exitFullscreen?.(); else root.requestFullscreen?.().catch(() => {}); };
      $('#kd-refresh', root).onclick = () => tick(false);
      $$('[data-status]', root).forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { await api(`${R}/orders/${encodeURIComponent(b.dataset.id)}/status`, { method: 'PATCH', body: { status: b.dataset.status } }); await tick(false); } catch (e) { b.disabled = false; fail(e); }
      }));
    }

    async function tick(firstLoad) {
      const ov = await load();
      const byTime = (key) => (a, b) => new Date(a[key] || a.createdAt) - new Date(b[key] || b.createdAt);
      last = {
        cooking: ov.orders.filter((o) => o.status === 'preparing').sort(byTime('sentAt')),
        ready: ov.orders.filter((o) => o.status === 'ready').sort(byTime('readyAt')).reverse().slice(0, 20),
      };
      // A ticket counts as new when it first appears or when dishes were added to it.
      const keys = new Set(last.cooking.map((o) => `${o.id}:${o.items.length}`));
      if (!firstLoad && sound && seen && [...keys].some((k) => !seen.has(k))) beep();
      seen = keys;
      draw();
    }

    try { await tick(true); } catch (e) { root.innerHTML = `<div class="card empty"><b>تعذر تحميل شاشة المطبخ</b><p class="muted small">${esc(e.message)}</p></div>`; }
    poll(root, () => tick(false), 5000);
  };
})();
