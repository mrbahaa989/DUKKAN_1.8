/* دكان — sales pipeline, quotations, purchase suggestions, global search, help center */
(function () {
  'use strict';
  const DK = window.DK;
  const { api, $, $$, esc, num, toast, dialog, icon } = DK;
  const P = (window.DKP = window.DKP || {});
  const { help, empty, sdate, ymd, printHtml, money } = P.util;
  const err = (e) => (e && e.message) || 'حصلت مشكلة';
  const STAGE_CLASS = { new: 'info', contact: 'info', quote: 'warn', negotiation: 'warn', won: 'good', lost: 'off' };

  // ------------------------------------------------------------------ pipeline (deals)
  let stageTab = 'new';
  P.deals = async function (main) {
    const { deals, stages, summary } = await api('/api/crm/deals');
    const isMobile = matchMedia('(max-width: 900px)').matches;
    const col = ([k, label]) => {
      const list = deals.filter((d) => d.stage === k);
      return `<section class="kcol" data-stage="${k}"><header><b>${label}</b><span class="pill ${STAGE_CLASS[k]}">${list.length}</span><span class="small muted">${num(list.reduce((s, d) => s + d.value, 0))}</span></header>${list.map((d) => `<article class="kcard" data-id="${d.id}"><b>${esc(d.title)}</b><div class="small muted">${esc(d.partyName)}${d.expectedAt ? ' · ' + sdate(d.expectedAt) : ''}</div><div class="row"><b>${num(d.value)}</b><span class="spacer"></span><span class="small muted">#${d.no}</span></div></article>`).join('') || '<p class="small muted" style="text-align:center">فاضية</p>'}</section>`;
    };
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>فرص البيع</h1><p class="muted small" style="margin:0">تابع كل صفقة محتملة من أول تواصل لحد ما تتم.</p></div><button class="btn primary" id="nd" type="button">${icon('plus')} فرصة جديدة</button></div>
      ${help('إزاي أستخدم فرص البيع؟', ['كل <b>فرصة</b> هي صفقة ممكن تتم: مطعم عايز توريد، عميل جملة، مناسبة…', 'ابدأ بـ «جديدة» وحرّكها مع كل خطوة: تم التواصل ← عرض سعر ← تفاوض ← تمت أو خسرناها.', 'ربط الفرصة بعميل بيسجّل كل تحريك في سجل العميل لوحده.', 'لما تعمل <b>عرض سعر</b> لفرصة وتحوّله لفاتورة، الفرصة بتبقى «تمت» تلقائيًا.'])}
      <div class="grid3"><div class="kpi"><span class="lbl2">فرص مفتوحة</span><span class="val">${summary.open}</span></div><div class="kpi"><span class="lbl2">قيمتها المتوقعة</span><span class="val">${money(summary.openValue)}</span></div><div class="kpi good"><span class="lbl2">اتكسب</span><span class="val">${money(summary.won)}</span></div></div>
      ${deals.length ? '' : empty('لسه مفيش فرص', 'أضف أول فرصة بيع، حتى لو عميل لسه بيسأل بس.')}
      ${isMobile ? `<div class="chips">${stages.map(([k, l]) => `<button class="btn sm" type="button" data-tab="${k}" aria-pressed="${stageTab === k}">${l} (${deals.filter((d) => d.stage === k).length})</button>`).join('')}</div>${col(stages.find((s) => s[0] === stageTab))}` : `<div class="kanban">${stages.map(col).join('')}</div>`}</div>`;
    $('#nd', main).onclick = () => form(null);
    $$('[data-tab]', main).forEach((b) => (b.onclick = () => { stageTab = b.dataset.tab; P.deals(main); }));
    $$('.kcard', main).forEach((c) => (c.onclick = () => detail(deals.find((d) => d.id === c.dataset.id), stages)));
    const reload = () => P.deals(main);
    function form(d) {
      const x = DK.dialog(`<form id="df" class="stack"><h2 style="margin:0">${d ? 'تعديل الفرصة' : 'فرصة بيع جديدة'}</h2>
        <label class="field">اسم الفرصة<input name="title" required maxlength="120" value="${esc(d?.title || '')}" placeholder="مثال: توريد شهري لمطعم الأمل"></label>
        <div class="field"><span>العميل</span><div class="row"><span id="dc" class="grow">${esc(d?.partyName && d.partyId ? d.partyName : 'غير محدد')}</span><button class="btn sm" id="dpick" type="button">اختار</button></div></div>
        <div class="grid2"><label class="field">القيمة المتوقعة<input name="value" inputmode="decimal" value="${d?.value || ''}"></label><label class="field">تاريخ الإغلاق المتوقع<input name="expectedAt" type="date" value="${esc(d?.expectedAt || '')}"></label></div>
        <label class="field">ملاحظات<textarea name="note" rows="2">${esc(d?.note || '')}</textarea></label>
        <div class="err" id="de"></div><div class="row"><button class="btn primary" type="submit">حفظ</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
      let partyId = d?.partyId || '';
      $('#dpick', x).onclick = () => P.pickCustomer((c) => { partyId = c?.id || ''; $('#dc', x).textContent = c?.name || 'غير محدد'; }, null);
      $('#df', x).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api(d ? '/api/crm/deals/' + d.id : '/api/crm/deals', { method: d ? 'PUT' : 'POST', body: { title: f.title.value, partyId, value: f.value.value, expectedAt: f.expectedAt.value, note: f.note.value } }); x.close(); reload(); } catch (z) { $('#de', x).textContent = err(z); } };
    }
    function detail(d, stages2) {
      const x = DK.dialog(`<div class="stack"><h2 style="margin:0">${esc(d.title)}</h2><div class="muted">${esc(d.partyName)} · ${num(d.value)}${d.expectedAt ? ' · ' + sdate(d.expectedAt) : ''}</div>${d.note ? `<p>${esc(d.note)}</p>` : ''}
        <div class="field"><span>انقل الفرصة إلى</span><div class="chips">${stages2.map(([k, l]) => `<button class="btn sm ${k === d.stage ? 'primary' : ''}" type="button" data-s="${k}">${l}</button>`).join('')}</div></div>
        <div class="row" style="flex-wrap:wrap"><button class="btn" id="dq" type="button">${icon('receipt')} عمل عرض سعر</button><button class="btn" id="de2" type="button">تعديل</button>${d.phone ? `<a class="btn" target="_blank" rel="noopener" href="${DK.waLink(d.phone, '')}">${icon('chat')} واتساب</a>` : ''}<span class="spacer"></span><button class="btn" data-close type="button">إغلاق</button></div></div>`);
      $$('[data-s]', x).forEach((b) => (b.onclick = async () => { const body = { stage: b.dataset.s }; if (body.stage === 'lost') { const why = prompt('سبب الخسارة؟ (اختياري)'); if (why === null) return; body.lostReason = why; } try { await api('/api/crm/deals/' + d.id, { method: 'PUT', body }); x.close(); reload(); } catch (z) { toast(err(z)); } }));
      $('#de2', x).onclick = () => { x.close(); form(d); };
      $('#dq', x).onclick = () => { x.close(); P.quoteForm({ partyId: d.partyId, partyName: d.partyName, dealId: d.id, done: () => { location.hash = '#quotes'; } }); };
    }
  };

  // ------------------------------------------------------------------ quotations
  const Q_STATUS = { open: ['مفتوح', 'info'], accepted: ['اتوافق عليه', 'good'], rejected: ['اترفض', 'off'], converted: ['اتحوّل لفاتورة', 'good'] };
  P.quotes = async function (main) {
    const { quotes } = await api('/api/crm/quotes');
    const reload = () => P.quotes(main);
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>عروض الأسعار</h1><p class="muted small" style="margin:0">اعرض السعر على العميل قبل البيع، وحوّله لفاتورة بضغطة.</p></div><button class="btn primary" id="nq" type="button">${icon('plus')} عرض سعر جديد</button></div>
      ${help('إزاي بتشتغل؟', ['اختار العميل والأصناف والخصم وتاريخ الصلاحية، وابعت العرض واتساب أو اطبعه.', 'لما العميل يوافق اضغط «تحويل لفاتورة»: بيفتح الكاشير والأصناف جاهزة.', 'العرض مش بيحجز مخزون ولا بيسجل حسابات، الفاتورة هي اللي بتسجل.'])}
      ${quotes.length ? `<div class="card table-wrap"><table><thead><tr><th>#</th><th>العميل</th><th>الإجمالي</th><th>صالح لحد</th><th>الحالة</th><th></th></tr></thead><tbody>${quotes.map((q) => `<tr><td>${q.no}</td><td><b>${esc(q.partyName)}</b></td><td class="num">${num(q.total)}</td><td>${q.validUntil ? sdate(q.validUntil) : '—'}${q.expired ? ' <span class="pill bad">منتهي</span>' : ''}</td><td><span class="pill ${Q_STATUS[q.status][1]}">${Q_STATUS[q.status][0]}</span></td><td><button class="btn sm" data-q="${q.id}" type="button">فتح</button></td></tr>`).join('')}</tbody></table></div>` : empty('لسه مفيش عروض أسعار', 'اعمل أول عرض سعر لعميل.')}</div>`;
    $('#nq', main).onclick = () => P.quoteForm({ done: reload });
    $$('[data-q]', main).forEach((b) => (b.onclick = () => view(quotes.find((q) => q.id === b.dataset.q))));
    function html(q) { return `<div style="font-family:inherit"><h2>${esc(DK.B?.businessName || '')} — عرض سعر #${q.no}</h2><p>العميل: ${esc(q.partyName)}<br>التاريخ: ${sdate(q.createdAt)}${q.validUntil ? '<br>صالح لحد: ' + sdate(q.validUntil) : ''}</p><table border="1" cellspacing="0" cellpadding="6" style="width:100%;border-collapse:collapse"><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr>${q.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.qty}</td><td>${num(i.price)}</td><td>${num(i.qty * i.price)}</td></tr>`).join('')}</table><p>الإجمالي: ${num(q.subtotal)}${q.discount ? ' − خصم ' + num(q.discount) : ''} = <b>${num(q.total)}</b></p>${q.note ? `<p>${esc(q.note)}</p>` : ''}<small>الأسعار شاملة/غير شاملة الضريبة حسب إعدادات المحل وقت الفاتورة.</small></div>`; }
    function view(q) {
      const text = `عرض سعر #${q.no} من ${DK.B?.businessName || ''}\n` + q.items.map((i) => `• ${i.name} × ${i.qty} = ${num(i.qty * i.price)}`).join('\n') + `\nالإجمالي: ${num(q.total)}${q.validUntil ? '\nصالح لحد ' + q.validUntil : ''}`;
      const x = dialog(`<div class="stack"><h2 style="margin:0">عرض سعر #${q.no} <span class="pill ${Q_STATUS[q.status][1]}">${Q_STATUS[q.status][0]}</span></h2><div class="muted">${esc(q.partyName)}</div>
        <div class="card">${q.items.map((i) => `<div class="row"><span>${esc(i.name)} × ${i.qty}</span><span class="spacer"></span><b>${num(i.qty * i.price)}</b></div>`).join('')}<hr><div class="row"><b>الإجمالي</b><span class="spacer"></span><b>${num(q.total)}</b></div></div>
        <div class="row" style="flex-wrap:wrap">${q.status === 'open' || q.status === 'accepted' ? '<button class="btn primary" id="qc" type="button">تحويل لفاتورة في الكاشير</button>' : ''}<button class="btn" id="qp" type="button">${icon('print')} طباعة</button>${q.phone ? `<a class="btn" target="_blank" rel="noopener" href="${DK.waLink(q.phone, text)}">${icon('chat')} واتساب</a>` : ''}</div>
        ${q.status === 'open' ? '<div class="row"><button class="btn sm" id="qa" type="button">العميل وافق</button><button class="btn sm danger" id="qr" type="button">العميل رفض</button></div>' : ''}<button class="btn" data-close type="button">إغلاق</button></div>`);
      const st = async (status) => { await api(`/api/crm/quotes/${q.id}/status`, { method: 'POST', body: { status } }); x.close(); reload(); };
      if ($('#qa', x)) { $('#qa', x).onclick = () => st('accepted'); $('#qr', x).onclick = () => st('rejected'); }
      $('#qp', x).onclick = () => printHtml(html(q));
      if ($('#qc', x)) $('#qc', x).onclick = () => { try { sessionStorage.setItem('dk_from_quote', JSON.stringify({ id: q.id, partyId: q.partyId, items: q.items, discount: q.discount })); } catch {} x.close(); location.hash = '#pos'; };
    }
  };

  P.quoteForm = async function ({ partyId = '', partyName = '', dealId = '', done } = {}) {
    const { products } = await api('/api/products');
    const live = products.filter((p) => p.active !== false);
    const d = dialog(`<form id="qf" class="stack"><h2 style="margin:0">عرض سعر جديد</h2>
      <div class="field"><span>العميل</span><div class="row"><span id="qcu" class="grow">${esc(partyName || 'اختار العميل (أو اتركه)')}</span><button class="btn sm" id="qpick" type="button">اختار</button></div></div>
      <datalist id="ql">${live.map((p) => `<option value="${esc(p.name)}${p.barcode ? ' — ' + esc(p.barcode) : ''}"></option>`).join('')}</datalist>
      <div id="qrows" class="stack"></div><button class="btn sm" id="qadd" type="button" style="justify-self:start">${icon('plus')} إضافة صنف</button>
      <div class="grid2"><label class="field">خصم<input name="discount" inputmode="decimal" value="0"></label><label class="field">صالح لحد<input name="validUntil" type="date" value="${ymd(new Date(Date.now() + 7 * 864e5))}"></label></div>
      <label class="field">ملاحظات<input name="note" maxlength="300"></label><div class="row"><b>الإجمالي:</b><span class="total" id="qt">0</span></div>
      <div class="err" id="qe"></div><div class="row"><button class="btn primary" type="submit">حفظ العرض</button><span class="spacer"></span><button class="btn" data-close type="button">إلغاء</button></div></form>`);
    let pid = partyId;
    const match = (v) => live.find((p) => `${p.name}${p.barcode ? ' — ' + p.barcode : ''}` === String(v).trim()) || live.find((p) => p.barcode === String(v).trim() || p.name === String(v).trim());
    const lines = () => $$('[data-r]', d).map((r) => ({ p: match($('[data-p]', r).value), qty: Number($('[data-q]', r).value || 0), price: $('[data-pr]', r).value }));
    const totals = () => { const t = lines().reduce((s, l) => s + (l.p ? l.qty * (l.price === '' ? l.p.price : Number(l.price)) : 0), 0); $('#qt', d).textContent = num(Math.max(0, t - Number($('[name=discount]', d).value || 0))); };
    const addRow = () => { const el = document.createElement('div'); el.className = 'card grid4'; el.dataset.r = '1'; el.innerHTML = '<label class="field" style="grid-column:span 2">الصنف<input list="ql" data-p autocomplete="off" placeholder="اسم أو باركود"></label><label class="field">الكمية<input data-q inputmode="decimal" value="1"></label><label class="field">السعر<input data-pr inputmode="decimal" placeholder="تلقائي"></label>'; $('#qrows', d).appendChild(el); el.oninput = totals; };
    $('#qadd', d).onclick = addRow; addRow(); $('[name=discount]', d).oninput = totals;
    $('#qpick', d).onclick = () => P.pickCustomer((c) => { pid = c?.id || ''; $('#qcu', d).textContent = c?.name || 'بدون عميل'; }, null);
    $('#qf', d).onsubmit = async (e) => {
      e.preventDefault(); const ls = lines();
      if (ls.some((l) => !l.p) || !ls.length) return ($('#qe', d).textContent = 'اختار كل صنف من القائمة.');
      try { await api('/api/crm/quotes', { method: 'POST', body: { partyId: pid, dealId, items: ls.map((l) => ({ productId: l.p.id, qty: l.qty, price: l.price })), discount: e.target.discount.value, validUntil: e.target.validUntil.value, note: e.target.note.value } }); d.close(); toast('اتحفظ ✓'); done && done(); } catch (z) { $('#qe', d).textContent = err(z); }
    };
  };

  // ------------------------------------------------------------------ purchase suggestions
  P.reorder = async function () {
    const { groups } = await api('/api/crm/reorder');
    const d = dialog(`<div class="stack"><h2 style="margin:0">اقتراحات الشراء</h2><p class="muted small" style="margin:0">أصناف رصيدها وصل للحد الأدنى. الكمية المقترحة توصّلك لضعف الحد الأدنى، ومحسوب فيها اللي في أوامر شراء مفتوحة.</p>
      ${groups.length ? groups.map((g, i) => `<div class="card stack"><div class="row"><b>${esc(g.supplierName)}</b><span class="spacer"></span><span class="muted small">${g.items.length} صنف · ${num(g.total)}</span></div>${g.items.map((it) => `<div class="row small"><span>${esc(it.name)}</span><span class="spacer"></span><span class="muted">رصيد ${num(it.stock)} / حد ${num(it.minStock)}</span><b>+${num(it.qty)}</b></div>`).join('')}<button class="btn primary sm" data-g="${i}" type="button">عمل أمر شراء</button></div>`).join('') : '<div class="card empty"><b>مخزونك تمام ✓</b><p>مفيش أصناف تحت الحد الأدنى. حدّد «الحد الأدنى» في بيانات المنتج عشان التنبيه يشتغل.</p></div>'}
      <button class="btn" data-close type="button">إغلاق</button></div>`);
    $$('[data-g]', d).forEach((b) => (b.onclick = () => { const g = groups[Number(b.dataset.g)]; d.close(); P.purchaseForm({ order: true, supplierId: g.supplierId, prefill: g.items, done: () => { location.hash = '#purchases'; } }); }));
  };

  // ------------------------------------------------------------------ global search (Ctrl+K or "/")
  P.search = function () {
    if ($('#gsd')) return;
    const d = dialog(`<div class="stack" id="gsd"><input type="search" id="gq" placeholder="ابحث عن منتج أو عميل أو مورد أو رقم فاتورة..." autocomplete="off" autofocus><div id="gr" class="stack"><p class="muted small">اكتب حرفين على الأقل.</p></div></div>`);
    let tm;
    $('#gq', d).oninput = (e) => { clearTimeout(tm); tm = setTimeout(async () => { const v = e.target.value.trim(); if (v.length < 2) return; const { results } = await api('/api/crm/search?q=' + encodeURIComponent(v)).catch(() => ({ results: [] })); $('#gr', d).innerHTML = results.length ? results.map((r, i) => `<a class="card row" href="${r.href}" data-i="${i}" style="text-decoration:none;color:inherit"><span class="pill info">${esc(r.kind)}</span><b>${esc(r.title)}</b><span class="spacer"></span><span class="small muted">${esc(r.sub || '')}</span></a>`).join('') : '<p class="muted">مفيش نتيجة.</p>'; $$('#gr a', d).forEach((a) => (a.onclick = () => d.close())); }, 200); };
  };
  document.addEventListener('keydown', (e) => { if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || ''))) { if (!DK.B) return; e.preventDefault(); P.search(); } });

  // ------------------------------------------------------------------ help center
  P.help = function (main) {
    const owner = DK.owner();
    const R = (t, steps) => `<details class="help" open><summary>${t}</summary><ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol></details>`;
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>المساعدة</h1><p class="muted small" style="margin:0">طرق جاهزة للشغلانات اليومية.</p></div><button class="btn" id="hs" type="button">${icon('plus')} بحث سريع</button></div>
      ${R('أبيع إزاي؟', ['افتح <b>الكاشير</b> (لازم تفتح وردية الأول).', 'امسح الباركود أو اضغط على المنتج. على الموبايل اضغط شريط «الفاتورة» تحت.', 'اختار طريقة الدفع: كاش، كارت، محفظة، أو <b>آجل</b> (لازم تختار عميل).', 'اضغط «دفع»، وبعدها اطبع الإيصال أو ابعته واتساب.'])}
      ${owner ? R('أشتري بضاعة من مورد إزاي؟', ['افتح <b>المشتريات</b> ← «فاتورة شراء».', 'اختار المورد والأصناف والتكلفة، واكتب اللي دفعته دلوقتي. الباقي بيتسجل دين للمورد.', 'المخزون والتكلفة المتوسطة بيتحدّثوا لوحدهم.', 'جرّب زرار <b>اقتراحات الشراء</b>: بيقولك إيه اللي قرب يخلص وياخد من أي مورد.']) : ''}
      <div class="card stack"><h2 style="margin:0">إزاي اليوم بيمشي؟ (الواجهة الأمامية والإدارة الخلفية)</h2><div class="small"><b>الواجهة الأمامية (المحل):</b> الكاشير، الطلبات، الفواتير، العملاء. دي شغل الكاشير طول اليوم.</div><div class="small"><b>الإدارة الخلفية:</b> المنتجات والمشتريات والموردين والحسابات والتقارير والموظفين. دي شغل المالك أو المحاسب.</div><div class="small muted">الصبح: افتح الوردية ← خلال اليوم: بيع وطلبات ← آخر اليوم: اقفل الوردية وراجع «اعمل إيه النهارده؟» في المساعد الذكي.</div></div>
      ${DK.can('sell') ? R('عميل طلب من واتساب؟', ['الطلب بيظهر لوحده في <b>الطلبات</b> (وصوت وعدّاد أحمر).', 'راجعه وعدّل الأصناف لو محتاج، واضغط «ابدأ التجهيز».', 'لما يتجهّز اضغط <b>جاهز + مندوب</b> واكتب اسم المندوب: العميل بتوصله رسالة بالحساب.', 'لما المندوب يرجع ويسلّمك الفلوس اضغط <b>تم الاستلام</b>: وقتها بس يتسجل البيع ويتخصم المخزون.', 'لو الطلب اتلغى، اضغط «إلغاء» والمخزون مابيتأثرش.']) : ''}
      ${R('عميل واخد آجل وعايز يسدد؟', ['افتح <b>العملاء</b> واضغط على اسمه.', 'اضغط «تحصيل» واكتب المبلغ وطريقة الدفع.', 'كشف الحساب بيتطبع أو يتبعت واتساب من نفس الشاشة.'])}
      ${R('عميل محتمل أو صفقة كبيرة؟', ['سجّلها في <b>فرص البيع</b> وحرّكها بين المراحل.', 'اعمل <b>عرض سعر</b> وابعته واتساب.', 'لما يوافق حوّله لفاتورة من نفس العرض.'])}
      ${owner ? R('أتأكد إن الحسابات سليمة؟', ['افتح <b>الحسابات</b>: شريط «الدفاتر سليمة» لازم يكون أخضر.', 'ميزان المراجعة والميزانية وقائمة الدخل بتتحدّث مع كل عملية.', 'لو ظهر فرق، اضغط «تسوية الفروقات تلقائيًا».']) : ''}
      ${owner ? R('أحمي بياناتي؟', ['من «النسخ الاحتياطي والترخيص» نزّل نسخة دورية على درايف أو موبايل تاني.', 'كل موظف له رقم سري، وتتحكم في صلاحياته من «الموظفون والصلاحيات».']) : ''}
      <div class="card stack"><h2 style="margin:0">مصطلحات</h2><dl class="small" style="margin:0;display:grid;gap:6px"><div><b>آجل</b>: بيع بدون دفع كامل، والباقي دين على العميل.</div><div><b>دفعة مقدمة</b>: جزء بيدفعه العميل وقت الآجل.</div><div><b>التكلفة المتوسطة</b>: متوسط سعر شرائك للصنف، بيتحدّث مع كل فاتورة شراء.</div><div><b>الحد الأدنى</b>: الرصيد اللي تحته تظهر تنبيهات النقص.</div><div><b>ميزان المراجعة</b>: كشف بكل الحسابات، مجموع المدين فيه = مجموع الدائن.</div><div><b>فرصة بيع</b>: صفقة لسه ما اتمّتش.</div></dl></div>
      <div class="card stack"><div class="row"><h2 style="margin:0">اختصارات الكيبورد (للكمبيوتر)</h2><span class="spacer"></span><span class="small muted">اضغط <kbd class="kbd">؟</kbd> في أي مكان</span></div><p class="muted small" style="margin:0">بتسرّع الشغل لما تستخدم كيبورد. على الموبايل مش محتاجها.</p></div>
      ${(P.shortcutsHtml ? P.shortcutsHtml() : '')}</div>`;
    $('#hs', main).onclick = P.search;
  };
})();
