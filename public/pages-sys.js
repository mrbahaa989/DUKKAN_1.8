/* دكان — team (employees + permissions) and system (license + backup). Owner only. */
(function () {
  'use strict';
  const DK = window.DK;
  const { api, $, $$, esc, toast, dialog } = DK;
  const P = (window.DKP = window.DKP || {});
  const { help, sdt, sdate } = P.util;
  const err = (e) => (e && e.message) || 'حصلت مشكلة';

  // ------------------------------------------------------------------ team
  P.team = async function (main) {
    const { users, perms, roles } = await api('/api/users');
    main.innerHTML = `<div class="page stack">
      <div class="page-head"><div><h1>الموظفون والصلاحيات</h1><p class="muted small" style="margin:0">كل موظف له رقم سري خاص بيه، وكل عملية بتتسجل باسمه.</p></div><button class="btn primary" id="nu" type="button">${DK.icon('plus')} موظف جديد</button></div>
      ${help('إزاي بتشتغل الصلاحيات؟', ['اختار <b>الدور</b> وهو بيحدد الصلاحيات الجاهزة (كاشير، كاشير أول، أمين مخزن، محاسب، مدير)، وتقدر تعدّلها لكل موظف.', 'الموظف بيدخل بـ <b>الرقم السري بتاعه</b> (4 لـ 8 أرقام) من نفس شاشة الدخول.', 'الموظف مش بيشوف غير الصفحات المسموحة له، والسيرفر بيرفض أي حاجة برا صلاحياته.', 'لو موظف سابك، <b>أوقفه</b>: بيخرج فورًا وسجله بيفضل محفوظ.'])}
      ${users.length ? `<div class="card table-wrap"><table><thead><tr><th>الاسم</th><th>الدور</th><th>الصلاحيات</th><th>الحالة</th><th></th></tr></thead><tbody>${users.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.roleLabel)}</td><td class="small muted">${u.perms.map((x) => esc(perms[x])).join(' · ') || '—'}</td><td>${u.active ? '<span class="pill good">شغال</span>' : '<span class="pill off">موقوف</span>'}</td><td><button class="btn sm" data-e="${u.id}" type="button">تعديل</button></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="card empty"><b>لسه ماضفتش موظفين</b><p>أضف موظف وادّيله دور، وهو يدخل برقمه السري.</p></div>'}
      <div class="card small muted">الكاشير القديم (رقم سري واحد من الإعدادات) لسه شغال. لما تضيف موظفين بأرقامهم، امسح الرقم القديم من الإعدادات.</div></div>`;
    const form = (u) => {
      const role0 = u?.role || 'cashier';
      const d = dialog(`<form id="uf" class="stack"><h2 style="margin:0">${u ? 'تعديل ' + esc(u.name) : 'موظف جديد'}</h2>
        <label class="field">الاسم<input name="name" required maxlength="40" value="${esc(u?.name || '')}"></label>
        <label class="field">${u ? 'رقم سري جديد (سيبه فاضي لو مش هتغيره)' : 'الرقم السري'}<input name="pin" inputmode="numeric" pattern="\\d{4,8}" ${u ? '' : 'required'} placeholder="4 لـ 8 أرقام" autocomplete="off"></label>
        <label class="field">الدور<select name="role">${Object.entries(roles).map(([k, r]) => `<option value="${k}" ${k === role0 ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
        <div class="field"><span>الصلاحيات</span><div class="modes" id="pm">${Object.entries(perms).map(([k, l]) => `<label class="chip-check"><input type="checkbox" value="${k}"><span>${esc(l)}</span></label>`).join('')}</div></div>
        ${u ? `<label class="row" style="gap:8px"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> الموظف شغال</label>` : ''}
        <div class="err" id="ue"></div><div class="row"><button class="btn primary" type="submit">حفظ</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
      const f = $('#uf', d);
      const setPerms = (list) => $$('#pm input', d).forEach((c) => (c.checked = list.includes(c.value)));
      setPerms(u ? u.perms : roles[role0].perms);
      f.role.onchange = () => setPerms(roles[f.role.value].perms);
      f.onsubmit = async (e) => {
        e.preventDefault();
        const body = { name: f.name.value, role: f.role.value, perms: $$('#pm input:checked', d).map((c) => c.value) };
        if (f.pin.value) body.pin = f.pin.value;
        if (u) body.active = f.active.checked;
        try { await api(u ? '/api/users/' + u.id : '/api/users', { method: u ? 'PUT' : 'POST', body }); d.close(); toast('اتحفظ ✓'); P.team(main); } catch (x) { $('#ue', d).textContent = err(x); }
      };
    };
    $('#nu', main).onclick = () => form(null);
    $$('[data-e]', main).forEach((b) => (b.onclick = () => form(users.find((u) => u.id === b.dataset.e))));
  };


  // ------------------------------------------------------------------ profit breakdown
  const DIMS = [['product', 'المنتجات'], ['category', 'الأقسام'], ['customer', 'العملاء'], ['employee', 'الموظفين'], ['method', 'طرق الدفع'], ['day', 'الأيام']];
  let ps = { dim: 'product', from: '', to: '' };
  P.profit = async function (main) {
    const qs = new URLSearchParams({ dim: ps.dim, from: ps.from, to: ps.to });
    const r = await api('/api/reports/breakdown?' + qs);
    const m = (n) => P.util.money(n);
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>تقارير الأرباح</h1><p class="muted small" style="margin:0">المبيعات بدون الضريبة، والربح = المبيعات − تكلفة البضاعة. المرتجعات مش محسوبة.</p></div><a class="btn" href="/api/reports/breakdown?${qs}&format=csv">${DK.icon('receipt')} تصدير Excel</a></div>
      <div class="card row" style="flex-wrap:wrap;gap:10px"><div class="chips">${DIMS.map(([k, l]) => `<button class="btn sm" type="button" data-d="${k}" aria-pressed="${ps.dim === k}">${l}</button>`).join('')}</div><span class="spacer"></span>
        <label class="row small">من <input type="date" id="pf" value="${ps.from}"></label><label class="row small">إلى <input type="date" id="pt" value="${ps.to}"></label></div>
      <div class="grid3"><div class="kpi"><span class="lbl2">المبيعات</span><b class="val">${m(r.totals.revenue)}</b><span class="small muted">${r.totals.invoices} فاتورة</span></div><div class="kpi"><span class="lbl2">التكلفة</span><b class="val">${m(r.totals.cost)}</b></div><div class="kpi ${r.totals.profit >= 0 ? 'good' : 'bad'}"><span class="lbl2">صافي الربح</span><b class="val">${m(r.totals.profit)}</b></div></div>
      ${r.rows.length ? `<div class="card table-wrap"><table><thead><tr><th>${DIMS.find((x) => x[0] === ps.dim)[1]}</th><th>فواتير</th><th>الكمية</th><th>المبيعات</th><th>التكلفة</th><th>الربح</th><th>هامش</th></tr></thead><tbody>${r.rows.map((x) => `<tr><td><b>${esc(x.label)}</b></td><td class="num">${x.invoices}</td><td class="num">${DK.num(x.qty)}</td><td class="num">${DK.num(x.revenue)}</td><td class="num">${DK.num(x.cost)}</td><td class="num"><b style="color:var(--${x.profit >= 0 ? 'good' : 'bad'})">${DK.num(x.profit)}</b></td><td class="num">${x.margin}%</td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty"><b>مفيش مبيعات في الفترة دي</b></div>'}</div>`;
    $$('[data-d]', main).forEach((b) => (b.onclick = () => { ps.dim = b.dataset.d; P.profit(main); }));
    $('#pf', main).onchange = (e) => { ps.from = e.target.value; P.profit(main); };
    $('#pt', main).onchange = (e) => { ps.to = e.target.value; P.profit(main); };
  };

  // ------------------------------------------------------------------ system: license + backup
  const LIC_PLAN = { monthly: 'شهري', yearly: 'سنوي', lifetime: 'مدى الحياة' };
  P.system = async function (main) {
    const [{ license: l }, { backups }, { settings: S }] = await Promise.all([api('/api/license'), api('/api/backups'), api('/api/settings')]);
    const licHtml = l.status === 'active'
      ? `<span class="pill good">مفعّل</span> ${esc(l.customer || '')} · ${LIC_PLAN[l.plan] || ''} ${l.expires ? `· ينتهي ${sdate(l.expires)} (باقي ${l.daysLeft} يوم)` : '· بدون انتهاء'}`
      : l.status === 'trial' ? `<span class="pill warn">فترة تجربة</span> باقي ${l.daysLeft} يوم` : '<span class="pill bad">منتهي</span> البيع والتعديل واقفين. تقدر تشوف بياناتك وتنزّل نسخة احتياطية.';
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>النسخ الاحتياطي والترخيص</h1></div></div>
      <div class="card stack"><h2 style="margin:0">الترخيص</h2><div>${licHtml}</div>
        <form id="lf" class="row" style="flex-wrap:wrap"><input name="key" placeholder="الصق كود التفعيل هنا" required style="flex:1;min-width:220px" class="ltr" autocomplete="off"><button class="btn primary" type="submit">تفعيل</button></form><div class="err" id="le"></div></div>
      <div class="card stack"><h2 style="margin:0">الفاتورة الإلكترونية (مصلحة الضرائب)</h2>
        <div class="notice warn small">ده <b>تصدير مسودة</b> بصيغة الفاتورة الإلكترونية. الإرسال الفعلي للمصلحة محتاج تسجيلك ككيان على بوابتها وتوقيع بشهادة (USB token)، وده مش متنفّذ هنا. استخدم الملف مع برنامج التوقيع أو مع محاسبك.</div>
        <form id="ef" class="grid2"><label class="field">رقم التسجيل الضريبي<input name="taxId" class="ltr" value="${esc(S.taxId || '')}"></label><label class="field">كود النشاط (taxpayerActivityCode)<input name="etaActivityCode" class="ltr" value="${esc(S.etaActivityCode || '')}"></label>
          <label class="field">المحافظة<input name="etaGovernate" value="${esc(S.etaGovernate || '')}"></label><label class="field">المدينة / المنطقة<input name="etaCity" value="${esc(S.etaCity || '')}"></label>
          <label class="field">رقم المبنى<input name="etaBuilding" value="${esc(S.etaBuilding || '')}"></label><label class="field">كود الفرع<input name="etaBranchId" class="ltr" value="${esc(S.etaBranchId || '0')}"></label>
          <div class="row" style="grid-column:1/-1"><button class="btn primary" type="submit">حفظ البيانات</button><a class="btn" href="/api/eta/export">تنزيل فواتير الشهر (JSON)</a></div></form></div>
      <div class="card stack"><h2 style="margin:0">الطباعة</h2><p class="muted small" style="margin:0">مقاس ورق الطابعة الحرارية على الجهاز ده (الإعداد ده خاص بالجهاز).</p>
        <div class="modes" id="paper"><label class="chip-check"><input type="radio" name="pp" value="80"><span>80 مم (عادي)</span></label><label class="chip-check"><input type="radio" name="pp" value="58"><span>58 مم (صغير)</span></label></div>
        <div class="row"><button class="btn" id="tp" type="button">${DK.icon('print')} جرّب طباعة فاتورة تجريبية</button></div></div>
      <div class="card stack"><h2 style="margin:0">نسخة احتياطية</h2>
        ${help('ليه ده مهم؟', ['بياناتك كلها في ملف واحد على الجهاز ده. لو الجهاز اتكسر أو اتمسح، النسخة هي اللي تنقذك.', 'دكان بياخد نسخة تلقائية كل يوم (آخر 14 يوم)، بس <b>نزّل نسخة على موبايل تاني أو درايف</b> بشكل دوري.', 'الاسترجاع بيرجّع كل حاجة زي وقت النسخة، وبياخد نسخة من الوضع الحالي قبلها.'])}
        <div class="row" style="flex-wrap:wrap"><a class="btn primary" href="/api/backup" download>${DK.icon('receipt')} تنزيل نسخة كاملة</a><button class="btn" id="bn" type="button">أخد نسخة دلوقتي على الجهاز</button><label class="btn" style="cursor:pointer">استرجاع من ملف<input type="file" id="rf" accept=".json,application/json" hidden></label></div>
        ${backups.length ? `<div class="table-wrap"><table><thead><tr><th>النسخة</th><th>الوقت</th><th>الحجم</th><th></th></tr></thead><tbody>${backups.slice(0, 15).map((b) => `<tr><td class="small ltr">${esc(b.file)}</td><td>${sdt(b.at)}</td><td>${Math.round(b.size / 1024)} ك.ب</td><td><button class="btn sm" data-r="${esc(b.file)}" type="button">استرجاع</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">مفيش نسخ على الجهاز لسه.</p>'}</div></div>`;
    let paper = '80'; try { paper = localStorage.getItem('dk_paper') || '80'; } catch {}
    $$('#paper input', main).forEach((r) => { r.checked = r.value === paper; r.onchange = () => { try { localStorage.setItem('dk_paper', r.value); } catch {} toast('اتحفظ ✓'); }; });
    $('#tp', main).onclick = () => DK.printReceipt({ no: 0, at: new Date().toISOString(), items: [{ name: 'منتج تجريبي', qty: 2, price: 25 }, { name: 'منتج تاني', qty: 1, price: 10 }], discount: 0, tax: 0, total: 60, method: 'cash', paid: 100, change: 40 });
    $('#ef', main).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/api/settings', { method: 'PUT', body: { settings: Object.fromEntries(['taxId', 'etaActivityCode', 'etaGovernate', 'etaCity', 'etaBuilding', 'etaBranchId'].map((k) => [k, f[k].value])) } }); toast('اتحفظ ✓'); } catch (x) { toast(err(x)); } };
    $('#lf', main).onsubmit = async (e) => { e.preventDefault(); try { await api('/api/license/activate', { method: 'POST', body: { key: e.target.key.value } }); toast('اتفعّل ✓'); P.system(main); } catch (x) { $('#le', main).textContent = err(x); } };
    $('#bn', main).onclick = async () => { await api('/api/backups', { method: 'POST', body: {} }); toast('اتاخدت نسخة ✓'); P.system(main); };
    const restore = async (body) => {
      if (!confirm('هيتم استرجاع كل البيانات زي وقت النسخة دي، وهتحتاج تدخل تاني. متأكد؟')) return;
      try { const r = await api('/api/restore', { method: 'POST', body }); toast(`اترجع ✓ (${r.products} منتج، ${r.sales} فاتورة)`); setTimeout(() => location.reload(), 900); } catch (x) { toast(err(x)); }
    };
    $('#rf', main).onchange = async (e) => { const file = e.target.files[0]; if (!file) return; try { restore({ data: JSON.parse(await file.text()) }); } catch { toast('الملف مش نسخة صالحة'); } };
    $$('[data-r]', main).forEach((b) => (b.onclick = () => restore({ file: b.dataset.r })));
  };
})();
