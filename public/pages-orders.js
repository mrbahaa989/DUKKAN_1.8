/* دكان — الطلبات (واتساب / تليفون): الطلب مابيخصمش من المخزون غير بعد «تم الاستلام» */
(function () {
  'use strict';
  const DK = window.DK;
  const { api, $, $$, esc, num, toast, dialog } = DK;
  const P = (window.DKP = window.DKP || {});
  const { help, empty, money } = P.util;
  const err = (e) => (e && e.message) || 'حصلت مشكلة';
  const SRC = { whatsapp: 'واتساب', phone: 'تليفون', manual: 'يدوي', storefront: 'المتجر' };
  const ST = { new: ['جديد', 'info'], preparing: ['بيتجهّز', 'warn'], out: ['مع المندوب', 'warn'], delivered: ['تم الاستلام', 'good'], cancelled: ['ملغي', 'off'] };
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? 'دلوقتي' : m < 60 ? `من ${m} دقيقة` : m < 1440 ? `من ${Math.round(m / 60)} ساعة` : `من ${Math.round(m / 1440)} يوم`; };
  const canPrice = () => DK.owner() || DK.can('discount');
  let tab = 'new', catalogCache = null;
  const products = async () => (catalogCache = catalogCache || (await api('/api/products')).products);
  const couriers = () => { try { return JSON.parse(localStorage.getItem('dk_couriers') || '[]'); } catch { return []; } };
  const rememberCourier = (n, ph) => { try { const l = couriers().filter((c) => c.name !== n); l.unshift({ name: n, phone: ph }); localStorage.setItem('dk_couriers', JSON.stringify(l.slice(0, 8))); } catch {} };

  P.orders = async function (main) {
    const { orders, recent, summary, messages } = await api('/api/orders');
    const mobile = matchMedia('(max-width: 900px)').matches;
    const cols = [['new', 'طلبات جديدة'], ['preparing', 'بيتجهّز'], ['out', 'مع المندوب']];
    if (!cols.some(([k]) => k === tab)) tab = 'new';
    const card = (o) => {
      const lines = o.lines.map((l) => `<div class="row small"><span class="grow">${esc(l.name)} × ${num(l.qty)}</span><span>${money(l.qty * l.price)}</span>${l.short ? `<span class="pill bad" title="الرصيد الحالي">الرصيد ${num(l.stock)} بس</span>` : ''}</div>`).join('');
      const un = o.unmatched.length ? `<div class="warnbox small"><b>كلام لسه محتاج تحديد:</b> ${o.unmatched.map((u) => esc(u.text)).join(' · ')}<br>اضغط «تعديل» وحدد الصنف.</div>` : '';
      const acts = { new: `<button class="btn sm" data-a="edit">تعديل</button><button class="btn sm" data-a="prep">ابدأ التجهيز</button><button class="btn sm primary" data-a="out">جاهز + مندوب</button>`, preparing: `<button class="btn sm" data-a="edit">تعديل</button><button class="btn sm primary" data-a="out">جاهز + مندوب</button>`, out: `<button class="btn sm primary" data-a="done">تم الاستلام ✓</button>` }[o.status] || '';
      return `<article class="card stack order" data-id="${o.id}" style="gap:6px"><div class="row"><b>#${o.no}</b><span class="pill info">${SRC[o.source] || o.source}</span><span class="spacer"></span><span class="small muted">${ago(o.createdAt)}</span></div>
        <div><b>${esc(o.customerName || 'عميل')}</b> <span class="muted small" dir="ltr">${esc(o.phone || '')}</span></div>${o.address ? `<div class="small muted">📍 ${esc(o.address)}</div>` : ''}${o.note ? `<div class="small">📝 ${esc(o.note)}</div>` : ''}
        ${lines || '<div class="small muted">مفيش أصناف</div>'}${un}
        ${o.status === 'out' ? `<div class="small">🛵 المندوب: <b>${esc(o.courierName)}</b> ${esc(o.courierPhone || '')}</div>` : ''}
        <div class="row"><b>الإجمالي ${money(o.total)}</b>${o.deliveryFee ? `<span class="small muted">(شامل توصيل ${money(o.deliveryFee)})</span>` : ''}</div>
        <div class="row" style="flex-wrap:wrap">${acts}<span class="spacer"></span><button class="btn sm" data-a="cancel">إلغاء</button></div></article>`;
    };
    const col = ([k, label]) => { const l = orders.filter((o) => o.status === k); return `<section class="kcol" data-stage="${k}"><header><b>${label}</b><span class="pill ${ST[k][1]}">${l.length}</span></header><div class="stack">${l.map(card).join('') || '<p class="muted small" style="margin:6px">مفيش</p>'}</div></section>`; };
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>الطلبات</h1><p class="muted small" style="margin:0">طلبات العملاء من واتساب والتليفون. المخزون بيتخصم بس لما تدوس «تم الاستلام».</p></div><span class="spacer"></span><button class="btn primary" id="no" type="button">+ طلب تليفون</button></div>
      ${help('إزاي الطلبات بتشتغل؟', ['العميل يبعت طلبه على واتساب المحل، فيظهر هنا <b>طلب جديد</b> بأصنافه تلقائيًا. راجعه وعدّله لو محتاج.', '<b>جاهز + مندوب</b>: اكتب اسم المندوب، والعميل يوصله واتساب «أوردرك جاهز وجايلك مع فلان وتدفع كذا».', 'المندوب يرجع ويسلّمك الفلوس، اضغط <b>تم الاستلام</b>: وقتها بس يتسجل البيع ويتخصم المخزون وتتحدث الدفاتر.', 'لو الطلب اتلغى في أي مرحلة، المخزون ماتلمسش.'])}
      <div class="grid3" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="kpi"><span class="lbl2">جديدة</span><span class="val">${summary.new}</span></div><div class="kpi"><span class="lbl2">بيتجهّز</span><span class="val">${summary.preparing}</span></div><div class="kpi"><span class="lbl2">مع المندوب</span><span class="val">${summary.out}</span></div></div>
      ${mobile ? `<div class="chips">${cols.map(([k, l]) => `<button class="btn sm" type="button" data-tab="${k}" aria-pressed="${tab === k}">${l} (${orders.filter((o) => o.status === k).length})</button>`).join('')}</div>${col(cols.find(([k]) => k === tab))}` : `<div class="kanban" style="grid-template-columns:repeat(3,minmax(0,1fr))">${cols.map(col).join('')}</div>`}
      ${messages.length ? `<details class="card"><summary><b>رسائل واتساب تانية (${messages.length})</b> <span class="small muted">مش اتعرفت كطلب</span></summary><div class="stack" style="margin-top:8px">${messages.slice(0, 15).map((m) => `<div class="row" data-m="${esc(m.id)}"><div class="grow"><b>${esc(m.name || m.from)}</b> <span class="small muted" dir="ltr">${esc(m.from)}</span><div class="small">${esc(m.text)}</div></div><button class="btn sm" data-a="conv">حوّل لطلب</button></div>`).join('')}</div></details>` : ''}
      ${recent.length ? `<details class="card"><summary><b>آخر الطلبات المقفولة</b></summary><div class="stack" style="margin-top:8px">${recent.map((o) => `<div class="row small"><b>#${o.no}</b><span class="grow">${esc(o.customerName || o.phone || '')} — ${money(o.total)}</span><span class="pill ${ST[o.status][1]}">${ST[o.status][0]}</span>${o.saleNo ? `<span class="muted">فاتورة ${o.saleNo}</span>` : ''}</div>`).join('')}</div></details>` : ''}</div>`;
    const reload = () => P.orders(main);
    $('#no', main).onclick = () => newOrder(reload);
    $$('[data-tab]', main).forEach((b) => (b.onclick = () => { tab = b.dataset.tab; reload(); }));
    $$('.order [data-a]', main).forEach((b) => (b.onclick = () => { const o = orders.find((x) => x.id === b.closest('.order').dataset.id); act(b.dataset.a, o, reload); }));
    $$('[data-m] [data-a="conv"]', main).forEach((b) => (b.onclick = async () => { try { const r = await api(`/api/orders/messages/${encodeURIComponent(b.closest('[data-m]').dataset.m)}/convert`, { method: 'POST', body: {} }); toast('اتحول لطلب'); await reload(); edit(r.order, reload); } catch (e) { toast(err(e)); } }));
    window.DK_ordersBadge?.();
  };

  async function setStatus(o, body) { return api(`/api/orders/${o.id}/status`, { method: 'POST', body }); }

  function act(a, o, reload) {
    if (a === 'edit') return edit(o, reload);
    if (a === 'prep') return setStatus(o, { status: 'preparing' }).then(() => { tab = 'preparing'; reload(); }).catch((e) => toast(err(e)));
    if (a === 'out') return ready(o, reload);
    if (a === 'done') return done(o, reload);
    if (a === 'cancel') {
      const d = dialog(`<form class="stack"><h2 style="margin:0">إلغاء الطلب #${o.no}؟</h2><p class="muted">المخزون مش هيتأثر.</p><label class="field">السبب (اختياري)<input name="r" maxlength="200"></label><div class="err" id="ce"></div><div class="row"><button class="btn bad" type="submit">إلغاء الطلب</button><span class="spacer"></span><button class="btn" type="button" data-close>رجوع</button></div></form>`);
      $('form', d).onsubmit = async (e) => { e.preventDefault(); try { await setStatus(o, { status: 'cancelled', reason: e.target.r.value }); d.close(); toast('اتلغى'); reload(); } catch (x) { $('#ce', d).textContent = err(x); } };
    }
  }

  function ready(o, reload) {
    const last = couriers();
    const d = dialog(`<form class="stack"><h2 style="margin:0">الطلب #${o.no} جاهز</h2>
      <p class="muted small" style="margin:0">هيتبعت للعميل (${esc(o.customerName || o.phone || '')}) رسالة واتساب فيها اسم المندوب والحساب <b>${money(o.total)}</b>.</p>
      <label class="field">اسم المندوب<input name="c" required maxlength="60" list="cl" value="${esc(o.courierName || last[0]?.name || '')}" autocomplete="off"></label><datalist id="cl">${last.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
      <label class="field">موبايل المندوب (اختياري)<input name="p" inputmode="tel" maxlength="30" value="${esc(o.courierPhone || last[0]?.phone || '')}"></label>
      <div class="err" id="re"></div><div class="row"><button class="btn primary" type="submit">أرسل للعميل وخلّي الطلب مع المندوب</button><span class="spacer"></span><button class="btn" type="button" data-close>رجوع</button></div></form>`);
    $('form', d).onsubmit = async (e) => {
      e.preventDefault(); const f = e.target; const btn = $('button[type=submit]', f); btn.disabled = true;
      try {
        const r = await setStatus(o, { status: 'out', courierName: f.c.value, courierPhone: f.p.value }); rememberCourier(f.c.value.trim(), f.p.value.trim()); d.close(); tab = 'out';
        const m = r.message;
        if (m?.sent) toast('الرسالة وصلت للعميل ✓');
        else if (m?.link) linkDialog(m, m.error ? 'واتساب الأوتوماتيك مارضيش يبعت (' + m.error + '). ابعتها بإيدك:' : 'الإرسال الأوتوماتيك مش مفعّل. اضغط الزرار وابعت الرسالة من واتساب:');
        else toast('العميل مالوش رقم واتساب، كلمه بإيدك');
        reload();
      } catch (x) { $('#re', d).textContent = err(x); btn.disabled = false; }
    };
  }
  function linkDialog(m, lead) {
    const d = dialog(`<div class="stack"><h2 style="margin:0">ابعت للعميل</h2><p class="muted">${lead}</p><pre class="copy">${esc(m.text)}</pre><div class="row"><a class="btn primary" href="${esc(m.link)}" target="_blank" rel="noopener">افتح واتساب وابعت</a><span class="spacer"></span><button class="btn" data-close>تم</button></div></div>`);
    return d;
  }

  function done(o, reload) {
    const d = dialog(`<form class="stack"><h2 style="margin:0">استلام الطلب #${o.no}</h2>
      <div class="card" style="background:var(--accent-soft)"><div class="small muted">المطلوب من المندوب</div><div style="font-size:1.6rem;font-weight:800">${money(o.total)}</div><div class="small muted">المندوب: ${esc(o.courierName)}</div></div>
      <label class="field">اتدفع إزاي؟<select name="m"><option value="cash">كاش</option><option value="card">كارت</option><option value="wallet">محفظة</option></select></label>
      <p class="small muted" style="margin:0">لما تأكد: هيتسجل البيع، ويتخصم المخزون، وتتحدث الدفاتر والخزنة. اتأكد إن الفلوس معاك الأول.</p>
      <div class="err" id="de"></div><div class="row"><button class="btn primary" type="submit">أيوه، الفلوس معايا — سجّل البيع</button><span class="spacer"></span><button class="btn" type="button" data-close>رجوع</button></div></form>`);
    $('form', d).onsubmit = async (e) => { e.preventDefault(); const btn = $('button[type=submit]', d); btn.disabled = true; try { const r = await setStatus(o, { status: 'delivered', method: e.target.m.value }); d.close(); toast(`اتسجل ✓ فاتورة رقم ${r.order.saleNo}`); reload(); } catch (x) { $('#de', d).textContent = err(x); btn.disabled = false; } };
  }

  function newOrder(reload) {
    const d = dialog(`<form class="stack"><h2 style="margin:0">طلب تليفون جديد</h2>
      <div class="grid2"><label class="field">اسم العميل<input name="n" maxlength="80"></label><label class="field">الموبايل<input name="p" inputmode="tel" maxlength="30"></label></div>
      <label class="field">العنوان<input name="a" maxlength="200"></label>
      <label class="field">الطلب (اكتبه بالعربي)<textarea name="t" rows="4" required placeholder="مثال: عايز 2 سكر و 3 زيت و 1 رز"></textarea></label>
      <p class="small muted" style="margin:0">هنحوّل الكلام لأصناف وتراجعها في الخطوة الجاية.</p>
      <div class="err" id="ne"></div><div class="row"><button class="btn primary" type="submit">إنشاء</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
    $('form', d).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { const r = await api('/api/orders', { method: 'POST', body: { source: 'phone', customerName: f.n.value, phone: f.p.value, address: f.a.value, text: f.t.value } }); d.close(); tab = 'new'; await reload(); edit(r.order, reload); } catch (x) { $('#ne', d).textContent = err(x); } };
  }

  async function edit(o, reload) {
    const all = await products();
    let items = o.items.map((i) => ({ ...i })), unmatched = (o.unmatched || []).map((u) => ({ ...u }));
    const d = dialog(`<form class="stack" id="of"><h2 style="margin:0">تعديل الطلب #${o.no}</h2>
      ${o.rawText ? `<div class="small muted">رسالة العميل: «${esc(o.rawText)}»</div>` : ''}
      <div class="grid2"><label class="field">الاسم<input name="n" maxlength="80" value="${esc(o.customerName)}"></label><label class="field">الموبايل<input name="p" inputmode="tel" maxlength="30" value="${esc(o.phone)}"></label></div>
      <label class="field">العنوان<input name="a" maxlength="200" value="${esc(o.address)}"></label>
      <div id="un"></div><div id="its" class="stack" style="gap:6px"></div>
      <label class="field">ضيف صنف<input id="ps" placeholder="ابحث باسم المنتج…" autocomplete="off"></label><div id="pr" class="chips"></div>
      <div class="grid2"><label class="field">رسوم التوصيل<input name="f" inputmode="decimal" value="${o.deliveryFee || ''}"></label><label class="field">ملاحظة<input name="o" maxlength="300" value="${esc(o.note)}"></label></div>
      <div class="err" id="ee"></div><div class="row"><button class="btn primary" type="submit">حفظ</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`, true);
    const draw = () => {
      $('#its', d).innerHTML = items.map((i, ix) => `<div class="row" data-i="${ix}"><span class="grow">${esc(i.name)}</span><input class="q" style="width:64px" inputmode="decimal" aria-label="الكمية" value="${i.qty}"><input class="pr" style="width:84px" inputmode="decimal" aria-label="السعر" value="${i.price}" ${canPrice() ? '' : 'disabled'}><button class="btn sm" type="button" data-rm aria-label="حذف">✕</button></div>`).join('') || '<p class="muted small">لسه مفيش أصناف.</p>';
      $('#un', d).innerHTML = unmatched.map((u, ix) => `<div class="warnbox small" data-u="${ix}"><b>«${esc(u.text)}»</b> مش واضح — اختار الصنف:<div class="chips" style="margin-top:4px">${u.candidates.map((c) => `<button class="btn sm" type="button" data-pick="${c.id}">${esc(c.name)}</button>`).join('')}<button class="btn sm" type="button" data-drop>تجاهل</button></div></div>`).join('');
      $$('[data-rm]', d).forEach((b) => (b.onclick = () => { sync(); items.splice(+b.closest('[data-i]').dataset.i, 1); draw(); }));
      $$('[data-pick]', d).forEach((b) => (b.onclick = () => { sync(); const u = unmatched[+b.closest('[data-u]').dataset.u]; const p = all.find((x) => x.id === b.dataset.pick); add(p, u.qty); unmatched.splice(unmatched.indexOf(u), 1); draw(); }));
      $$('[data-drop]', d).forEach((b) => (b.onclick = () => { sync(); unmatched.splice(+b.closest('[data-u]').dataset.u, 1); draw(); }));
    };
    const sync = () => $$('[data-i]', d).forEach((r) => { const i = items[+r.dataset.i]; i.qty = r.querySelector('.q').value; i.price = r.querySelector('.pr').value; });
    const add = (p, qty = 1) => { const ex = items.find((i) => i.productId === p.id); if (ex) ex.qty = (+ex.qty || 0) + (+qty || 1); else items.push({ productId: p.id, name: p.name, qty: +qty || 1, price: p.price }); };
    $('#ps', d).oninput = (e) => { const q = e.target.value.trim().toLowerCase(); $('#pr', d).innerHTML = q ? all.filter((p) => p.name.toLowerCase().includes(q) || (p.barcode || '').includes(q)).slice(0, 8).map((p) => `<button class="btn sm" type="button" data-add="${p.id}">${esc(p.name)} · ${money(p.price)}</button>`).join('') : ''; $$('[data-add]', d).forEach((b) => (b.onclick = () => { sync(); add(all.find((x) => x.id === b.dataset.add)); $('#ps', d).value = ''; $('#pr', d).innerHTML = ''; draw(); })); };
    draw();
    $('#of', d).onsubmit = async (e) => {
      e.preventDefault(); sync(); const f = e.target;
      try { await api('/api/orders/' + o.id, { method: 'PUT', body: { customerName: f.n.value, phone: f.p.value, address: f.a.value, note: f.o.value, deliveryFee: f.f.value, items: items.map((i) => ({ productId: i.productId, qty: i.qty, price: i.price })), unmatched } }); d.close(); toast('اتحفظ'); reload(); } catch (x) { $('#ee', d).textContent = err(x); }
    };
  }
})();
