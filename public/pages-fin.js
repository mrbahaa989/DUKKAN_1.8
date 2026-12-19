/* دكان — purchases, expenses, accounting, warehouses, shifts & audit. */
(function () {
  'use strict';
  const DK = window.DK;
  const P = window.DKP;
  const { api, $, $$, esc, num, toast, dialog, icon } = DK;
  const { money, sdate, sdt, ymd, help, empty, printHtml } = P.util;
  const err = (e) => (e && e.message) || 'حصلت مشكلة';
  const B = () => DK.B;
  const METHOD = { cash: 'الخزنة (كاش)', bank: 'البنك / المحفظة' };
  const monthStart = () => ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1));

  // ------------------------------------------------------------------ purchases
  let pState = { status: '' };
  P.purchases = async function (main) {
    const { purchases } = await api('/api/books/purchases' + (pState.status ? '?status=' + pState.status : ''));
    const stLabel = { received: ['مستلمة', 'good'], ordered: ['أمر شراء', 'info'], cancelled: ['ملغي', 'off'] };
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>المشتريات</h1><p class="muted small" style="margin:0">فواتير الشراء وأوامر التوريد</p></div><div class="row"><button class="btn" id="rq" type="button">اقتراحات الشراء</button><button class="btn" id="po" type="button">أمر شراء</button><button class="btn primary" id="pb" type="button">${icon('plus')} فاتورة شراء</button></div></div>
      ${help('إزاي أستخدم المشتريات؟', ['<b>فاتورة شراء</b>: بتسجّل بضاعة وصلت فعلًا. المخزون بيزيد، التكلفة بتتحدث (متوسط مرجّح)، والمبلغ بيتسجل مدفوع من الخزنة أو مستحق للمورد.', '<b>أمر شراء</b>: طلب للمورد من غير ما يأثر على المخزون أو الحسابات. لما البضاعة توصل اضغط «استلام».', 'لو رجّعت بضاعة للمورد افتح الفاتورة واضغط «مرتجع».', 'لو مفيش مورد مسجل، الفاتورة بتتسجل مدفوعة بالكامل (شراء نقدي).'])}
      <div class="chips">${[['', 'الكل'], ['received', 'مستلمة'], ['ordered', 'أوامر شراء']].map(([v, l]) => `<button class="btn sm" data-st="${v}" type="button" aria-pressed="${pState.status === v}">${l}</button>`).join('')}</div>
      ${purchases.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>المورد</th><th>الإجمالي</th><th>المدفوع</th><th>الباقي</th><th>الحالة</th></tr></thead><tbody>${purchases.map((b) => `<tr data-id="${b.id}"><td class="mono">${b.status === 'ordered' ? 'PO-' : 'B-'}${b.no}</td><td class="small">${sdt(b.receivedAt || b.createdAt)}</td><td>${esc(b.supplierName || 'نقدي')}${b.ref ? ` <span class="small muted">(${esc(b.ref)})</span>` : ''}</td><td class="num">${num(b.total)}</td><td class="num">${b.status === 'received' ? num(b.paid) : '—'}</td><td class="num">${b.status === 'received' && b.total - b.paid > 0 ? `<b style="color:var(--bad)">${num(b.total - b.paid)}</b>` : '—'}</td><td><span class="pill ${stLabel[b.status]?.[1] || ''}">${stLabel[b.status]?.[0] || b.status}</span></td></tr>`).join('')}</tbody></table></div>` : empty('مفيش مشتريات لسه', 'سجّل أول فاتورة شراء لما توصلك بضاعة.', '<button class="btn primary" id="pb2" type="button">فاتورة شراء</button>')}</div>`;
    const reload = () => P.purchases(main);
    $('#pb').onclick = () => P.purchaseForm({ done: reload });
    if ($('#pb2')) $('#pb2').onclick = () => P.purchaseForm({ done: reload });
    $('#rq').onclick = () => P.reorder();
    $('#po').onclick = () => P.purchaseForm({ order: true, done: reload });
    $$('[data-st]', main).forEach((b) => (b.onclick = () => { pState.status = b.dataset.st; reload(); }));
    $$('[data-id]', main).forEach((r) => (r.onclick = () => purchaseDetail(purchases.find((x) => x.id === r.dataset.id), reload)));
  };

  P.purchaseForm = async function ({ supplierId = '', order = false, prefill = [], done } = {}) {
    const [{ parties: sups }, { products }] = await Promise.all([api('/api/books/parties?type=supplier'), api('/api/products?all=1')]);
    const live = products.filter((p) => p.active !== false);
    const d = dialog(`<form id="bf" class="stack"><h2 style="margin:0">${order ? 'أمر شراء جديد' : 'فاتورة شراء جديدة'}</h2>
      <div class="grid2"><label class="field">المورد<select name="supplierId"><option value="">${order ? '— اختار —' : 'شراء نقدي (بدون مورد)'}</option>${sups.map((s) => `<option value="${s.id}" ${s.id === supplierId ? 'selected' : ''}>${esc(s.name)}${s.balance ? ` — مستحق ${num(s.balance)}` : ''}</option>`).join('')}</select></label>
        <label class="field">رقم فاتورة المورد (اختياري)<input name="ref" maxlength="40"></label></div>
      <datalist id="plist">${live.map((p) => `<option value="${esc(p.name)}${p.barcode ? ' — ' + esc(p.barcode) : ''}"></option>`).join('')}</datalist>
      <div id="rows" class="stack"></div><button class="btn sm" id="ar" type="button" style="justify-self:start">${icon('plus')} إضافة صنف</button>
      ${order ? '<label class="field">تاريخ التوريد المتوقع<input type="date" name="expectedAt"></label>' : `<div class="grid3"><label class="field">المدفوع للمورد الآن<input name="paid" type="number" min="0" step="any" inputmode="decimal" placeholder="0"></label><label class="field">اتدفع منين؟<select name="method"><option value="cash">الخزنة (كاش)</option><option value="bank">البنك / المحفظة</option></select></label><div class="field">الباقي على المورد<b id="rest" class="total" style="font-size:1.35rem">0</b></div></div>`}
      <div class="row"><b>الإجمالي:</b><span class="total" id="tot">0</span><span class="spacer"></span></div>
      <div class="err" id="perr"></div><div class="row"><button class="btn primary" type="submit">${order ? 'حفظ أمر الشراء' : 'تسجيل الفاتورة وتحديث المخزون'}</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`, true);
    const f = $('#bf', d);
    const addRow = () => {
      const el = document.createElement('div'); el.className = 'card'; el.dataset.row = '1';
      el.innerHTML = `<div class="grid4"><label class="field" style="grid-column:span 2">الصنف<input list="plist" data-p placeholder="اكتب الاسم أو الباركود" autocomplete="off"></label><label class="field">الكمية<input type="number" min="0" step="any" data-q inputmode="decimal"></label><label class="field">سعر الشراء<input type="number" min="0" step="any" data-c inputmode="decimal"></label></div>
        <details><summary class="small muted" style="cursor:pointer">رقم التشغيلة وتاريخ الصلاحية (اختياري)</summary><div class="grid2" style="margin-top:6px"><label class="field">رقم التشغيلة<input data-b></label><label class="field">تاريخ الانتهاء<input type="date" data-e></label></div></details><div class="row"><span class="small muted" data-hint></span><span class="spacer"></span><button class="btn sm ghost danger" type="button" data-x>حذف السطر</button></div>`;
      $('#rows', d).appendChild(el);
      const pin = $('[data-p]', el), cin = $('[data-c]', el);
      pin.onchange = () => { const p = match(pin.value); $('[data-hint]', el).textContent = p ? `الرصيد الحالي ${num(p.stock)} · التكلفة الحالية ${num(p.cost)}` : ''; if (p && !cin.value) cin.value = p.cost || ''; totals(); };
      $('[data-x]', el).onclick = () => { el.remove(); totals(); };
      el.addEventListener('input', totals);
    };
    const match = (v) => { const s = String(v).trim(); return live.find((p) => `${p.name}${p.barcode ? ' — ' + p.barcode : ''}` === s) || live.find((p) => p.barcode === s || p.name === s); };
    const lines = () => $$('[data-row]', d).map((r) => { const p = match($('[data-p]', r).value); return { p, qty: Number($('[data-q]', r).value || 0), cost: $('[data-c]', r).value === '' ? (p?.cost || 0) : Number($('[data-c]', r).value), batchNo: $('[data-b]', r).value, expiryDate: $('[data-e]', r).value }; });
    function totals() { const t = lines().reduce((s, l) => s + (l.p ? l.qty * l.cost : 0), 0); $('#tot', d).textContent = num(t); if (f.paid) $('#rest', d).textContent = f.supplierId.value ? num(Math.max(0, t - Number(f.paid.value || 0))) : '0'; }
    f.supplierId.onchange = totals; if (f.paid) f.paid.oninput = totals;
    $('#ar', d).onclick = addRow;
    if (prefill.length) { for (const it of prefill) { addRow(); const r = $$('[data-row]', d).pop(); const p = live.find((x) => x.id === it.productId); if (!p) continue; $('[data-p]', r).value = `${p.name}${p.barcode ? ' — ' + p.barcode : ''}`; $('[data-q]', r).value = it.qty; $('[data-c]', r).value = it.cost || ''; } totals(); } else addRow();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const ls = lines();
      if (ls.some((l) => !l.p && (l.qty || false))) return ($('#perr', d).textContent = 'فيه صنف مش متعرف. اختاره من القائمة.');
      const items = ls.filter((l) => l.p && l.qty > 0).map((l) => ({ productId: l.p.id, qty: l.qty, cost: l.cost, batchNo: l.batchNo, expiryDate: l.expiryDate }));
      if (!items.length) return ($('#perr', d).textContent = 'ضيف صنف واحد بكمية على الأقل.');
      if (order && !f.supplierId.value) return ($('#perr', d).textContent = 'اختار المورد لأمر الشراء.');
      try {
        await api('/api/books/purchases', { method: 'POST', body: { status: order ? 'ordered' : 'received', supplierId: f.supplierId.value || undefined, ref: f.ref.value, items, paid: f.paid?.value, method: f.method?.value, expectedAt: f.expectedAt?.value } });
        d.close(); toast(order ? 'اتحفظ أمر الشراء ✓' : 'اتسجلت الفاتورة والمخزون اتحدث ✓'); done?.();
      } catch (e2) { $('#perr', d).textContent = err(e2); }
    };
  };

  async function purchaseDetail(b, done) {
    const d = dialog('<div id="pd"></div>', true);
    const draw = () => {
      const left = b.status === 'received' ? Math.max(0, b.total - b.paid) : 0;
      $('#pd', d).innerHTML = `<div class="stack"><div class="row"><h2 style="margin:0">${b.status === 'ordered' ? 'أمر شراء PO-' : 'فاتورة شراء B-'}${b.no}</h2><span class="spacer"></span><button class="btn sm" data-close type="button">✕</button></div>
        <p class="muted" style="margin:0">${esc(b.supplierName || 'شراء نقدي')} · ${sdt(b.receivedAt || b.createdAt)}${b.ref ? ' · فاتورة المورد ' + esc(b.ref) : ''}</p>
        <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th>${b.status === 'received' ? '<th>مرتجع</th>' : ''}</tr></thead><tbody>${b.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${num(i.qty)}</td><td class="num">${num(i.cost)}</td><td class="num">${num(i.total)}</td>${b.status === 'received' ? `<td class="num">${i.returned ? num(i.returned) : '—'}</td>` : ''}</tr>`).join('')}</tbody><tfoot><tr><td colspan="3">الإجمالي</td><td class="num">${num(b.total)}</td>${b.status === 'received' ? '<td></td>' : ''}</tr></tfoot></table></div>
        ${b.status === 'received' ? `<div class="grid3"><div class="kpi"><span class="lbl2">المدفوع</span><span class="val" style="font-size:1.2rem">${money(b.paid)}</span></div><div class="kpi"><span class="lbl2">الباقي على المورد (عند الفاتورة)</span><span class="val" style="font-size:1.2rem">${money(left)}</span></div><div class="kpi"><span class="lbl2">مرتجعات</span><span class="val" style="font-size:1.2rem">${money(b.returns.reduce((s, r) => s + r.amount, 0))}</span></div></div>` : ''}
        <div class="row">${b.status === 'ordered' ? '<button class="btn primary" id="rc" type="button">استلام البضاعة</button><button class="btn danger" id="cn" type="button">إلغاء الأمر</button>' : b.status === 'received' ? '<button class="btn" id="rt" type="button">مرتجع للمورد</button>' : ''}</div></div>`;
      $$('[data-close]', d).forEach((x) => (x.onclick = () => d.close()));
      const refresh = async () => { b = (await api('/api/books/purchases/' + b.id)).purchase; draw(); done?.(); };
      if ($('#rc', d)) $('#rc', d).onclick = () => { const paid = prompt('المدفوع للمورد عند الاستلام (0 لو آجل بالكامل):', '0'); if (paid === null) return; const m = b.supplierId && Number(paid) > 0 && confirm('الدفع من الخزنة؟ (موافق = خزنة، إلغاء = بنك/محفظة)') ? 'cash' : 'bank'; api(`/api/books/purchases/${b.id}/receive`, { method: 'POST', body: { paid, method: m } }).then(() => { toast('تم الاستلام وتحديث المخزون ✓'); refresh(); }).catch((e) => toast(err(e))); };
      if ($('#cn', d)) $('#cn', d).onclick = () => { if (confirm('إلغاء أمر الشراء؟')) api(`/api/books/purchases/${b.id}/cancel`, { method: 'POST', body: {} }).then(() => { d.close(); done?.(); }).catch((e) => toast(err(e))); };
      if ($('#rt', d)) $('#rt', d).onclick = () => returnForm(b, refresh);
    };
    draw();
  }

  function returnForm(b, done) {
    const d = dialog(`<form id="rf" class="stack"><h2 style="margin:0">مرتجع للمورد — B-${b.no}</h2>
      ${b.items.map((i) => `<label class="field">${esc(i.name)} <span class="hint">(متاح للإرجاع ${num(i.qty - i.returned)})</span><input type="number" min="0" max="${i.qty - i.returned}" step="any" data-pid="${i.productId}"></label>`).join('')}
      ${b.supplierId ? '<label class="field">التسوية<select name="mode"><option value="credit">تخصم من مستحقات المورد</option><option value="cash">المورد رجّع فلوس</option></select></label>' : ''}
      <label class="field">لو المورد رجّع فلوس<select name="method"><option value="cash">اتحصلت في الخزنة</option><option value="bank">اتحصلت في البنك</option></select></label>
      <div class="err" id="perr"></div><div class="row"><button class="btn primary" type="submit">تسجيل المرتجع</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
    $('#rf', d).onsubmit = async (e) => {
      e.preventDefault();
      const items = $$('[data-pid]', d).filter((x) => Number(x.value) > 0).map((x) => ({ productId: x.dataset.pid, qty: Number(x.value) }));
      if (!items.length) return ($('#perr', d).textContent = 'اكتب كمية المرتجع.');
      try { await api(`/api/books/purchases/${b.id}/return`, { method: 'POST', body: { items, mode: e.target.mode?.value, method: e.target.method.value } }); d.close(); toast('اتسجل المرتجع ✓'); done(); } catch (e2) { $('#perr', d).textContent = err(e2); }
    };
  }

  // ------------------------------------------------------------------ expenses
  let eState = { from: monthStart(), to: ymd() };
  P.expenseForm = async function ({ done } = {}) {
    const { categories } = await api('/api/books/expenses?from=' + ymd() + '&to=' + ymd());
    const d = dialog(`<form id="ef" class="stack"><h2 style="margin:0">تسجيل مصروف</h2>
      <label class="field">نوع المصروف<select name="category">${categories.map((c) => `<option value="${c.code}">${esc(c.name)}</option>`).join('')}</select></label>
      <div class="grid2"><label class="field">المبلغ<input name="amount" type="number" min="0.01" step="any" required inputmode="decimal"></label><label class="field">اتدفع منين؟<select name="method"><option value="cash">الخزنة (كاش)</option><option value="bank">البنك / المحفظة</option></select></label></div>
      <label class="field">اتدفع لمين (اختياري)<input name="payee" maxlength="80"></label><label class="field">ملاحظة<input name="note" maxlength="150"></label><div class="err" id="perr"></div>
      <div class="row"><button class="btn primary" type="submit">حفظ المصروف</button><span class="spacer"></span><button class="btn" type="button" data-close>إلغاء</button></div></form>`);
    $('#ef', d).onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      try { await api('/api/books/expenses', { method: 'POST', body: { category: f.category.value, amount: f.amount.value, method: f.method.value, payee: f.payee.value, note: f.note.value } }); d.close(); toast('اتسجل المصروف ✓'); done?.(); } catch (e2) { $('#perr', d).textContent = err(e2); }
    };
  };
  P.expenses = async function (main) {
    const { expenses } = await api(`/api/books/expenses?from=${eState.from}&to=${eState.to}`);
    const live = expenses.filter((e) => !e.voided);
    const total = live.reduce((s, e) => s + e.amount, 0);
    const byCat = {}; for (const e of live) byCat[e.categoryName] = (byCat[e.categoryName] || 0) + e.amount;
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>المصروفات</h1><p class="muted small" style="margin:0">إجمالي الفترة ${money(total)}</p></div><button class="btn primary" id="ne" type="button">${icon('plus')} مصروف جديد</button></div>
      ${help('إزاي أستخدم المصروفات؟', ['سجّل أي مبلغ بتدفعه (إيجار، كهرباء، رواتب...) وحدد اتدفع من الخزنة ولا البنك.', 'المصروف بيتخصم من الخزنة وبيدخل في حساب الأرباح والخسائر تلقائيًا.', 'لو سجلت مصروف بالغلط اضغط «إلغاء» وهيتعمل قيد عكسي (مفيش حذف عشان الحسابات تفضل سليمة).'])}
      <div class="row"><label class="field small">من<input type="date" id="df" value="${eState.from}"></label><label class="field small">إلى<input type="date" id="dt" value="${eState.to}"></label></div>
      ${Object.keys(byCat).length ? `<div class="chips">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="pill">${esc(k)}: ${num(v)}</span>`).join('')}</div>` : ''}
      ${expenses.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>النوع</th><th>التفاصيل</th><th>المدفوع من</th><th>المبلغ</th><th></th></tr></thead><tbody>${expenses.map((e) => `<tr${e.voided ? ' style="opacity:.45;text-decoration:line-through"' : ''}><td class="mono">${e.no}</td><td class="small">${sdt(e.at)}</td><td>${esc(e.categoryName)}</td><td class="small">${esc([e.payee, e.note].filter(Boolean).join(' — '))}</td><td class="small">${e.method === 'cash' ? 'الخزنة' : 'البنك'}</td><td class="num"><b>${num(e.amount)}</b></td><td>${e.voided ? '<span class="pill off">ملغي</span>' : `<button class="btn sm danger" data-v="${e.id}" type="button">إلغاء</button>`}</td></tr>`).join('')}</tbody></table></div>` : empty('مفيش مصروفات في الفترة دي', 'اضغط «مصروف جديد» لتسجيل أول مصروف.')}</div>`;
    const reload = () => P.expenses(main);
    $('#ne').onclick = () => P.expenseForm({ done: reload });
    $('#df').onchange = () => { eState.from = $('#df').value; reload(); }; $('#dt').onchange = () => { eState.to = $('#dt').value; reload(); };
    $$('[data-v]', main).forEach((b) => (b.onclick = async () => { if (!confirm('إلغاء المصروف ده؟ هيتسجل قيد عكسي.')) return; try { await api(`/api/books/expenses/${b.dataset.v}/void`, { method: 'POST', body: {} }); toast('اتلغى ✓'); reload(); } catch (e) { toast(err(e)); } }));
  };

  // ------------------------------------------------------------------ accounting
  let aState = { tab: 'sum', from: monthStart(), to: ymd(), agingType: 'customer', q: '' };
  const presets = () => { const t = new Date(); return [['اليوم', ymd(), ymd()], ['الشهر', monthStart(), ymd()], ['السنة', ymd(new Date(t.getFullYear(), 0, 1)), ymd()], ['الكل', '', '']]; };
  const TABS = [['sum', 'الملخص'], ['journal', 'دفتر اليومية'], ['trial', 'ميزان المراجعة'], ['bs', 'الميزانية'], ['vat', 'الضريبة'], ['cash', 'النقدية والبنك'], ['aging', 'أعمار الديون'], ['coa', 'دليل الحسابات']];
  const TYPE_AR = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' };
  const REF_AR = { sale: 'بيع', 'sale.refund': 'مرتجع بيع', purchase: 'شراء', 'purchase.return': 'مرتجع شراء', receipt: 'تحصيل', payment: 'سداد', expense: 'مصروف', 'expense.void': 'إلغاء مصروف', 'party.opening': 'رصيد افتتاحي', 'party.adjust': 'تسوية', 'stock.count': 'جرد', 'stock.opening': 'مخزون افتتاحي', 'equity.capital': 'رأس مال', 'equity.draw': 'مسحوبات', manual: 'قيد يدوي', reconcile: 'تسوية آلية' };
  P.accounting = async function (main) {
    const q = `?from=${aState.from}&to=${aState.to}`;
    const health = await api('/api/books/health');
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>الحسابات والتقارير المالية</h1><p class="muted small" style="margin:0">دفاتر مزدوجة القيد — كل عملية بيع أو شراء أو مصروف بتتسجل تلقائيًا</p></div><div class="row"><button class="btn" id="je" type="button">قيد يومية</button><button class="btn" id="eq" type="button">رأس مال / مسحوبات</button><button class="btn" id="pt" type="button">${icon('print')} طباعة</button></div></div>
      ${health.ok ? '<div class="notice good">✓ الدفاتر سليمة: ميزان المراجعة متوازن وحسابات العملاء والموردين والمخزون مطابقة للتفاصيل.</div>' : `<div class="notice bad"><b>فيه فروقات في الدفاتر:</b><ul style="margin:6px 0">${health.checks.filter((c) => !c.ok).map((c) => `<li>${esc(c.label)} — الدفتر ${num(c.ledger)} مقابل ${num(c.other)}</li>`).join('')}</ul>${health.checks.some((c) => !c.ok && c.fixable) ? '<button class="btn sm primary" id="rec" type="button">تسوية الفروقات تلقائيًا</button> <span class="small">(بتتسجل قيود تسوية واضحة في دفتر اليومية)</span>' : ''}</div>`}
      ${help('إزاي أقرأ الصفحة دي؟', ['<b>الملخص</b>: الأرباح والمصاريف والنقدية والمديونيات في الفترة.', '<b>دفتر اليومية</b>: كل القيود بالتفصيل (من مدين ومن دائن).', '<b>ميزان المراجعة</b>: لازم يكون إجمالي المدين = إجمالي الدائن.', '<b>الميزانية</b>: الأصول = الخصوم + حقوق الملكية.', '<b>الضريبة</b>: الضريبة المحصلة على المبيعات المستحقة للجهة الضريبية.', '<b>أعمار الديون</b>: مين متأخر في السداد ومنذ قد إيه.'])}
      <div class="row"><div class="chips">${presets().map(([l, f, t]) => `<button class="btn sm" data-pr="${f}|${t}" type="button" aria-pressed="${aState.from === f && aState.to === t}">${l}</button>`).join('')}</div><label class="field small"><input type="date" id="df" value="${aState.from}" aria-label="من"></label><label class="field small"><input type="date" id="dt" value="${aState.to}" aria-label="إلى"></label></div>
      <div class="tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${aState.tab === k}">${l}</button>`).join('')}</div><div id="acc" class="stack"><p class="muted">جاري التحميل…</p></div></div>`;
    const reload = () => P.accounting(main);
    $$('[data-pr]', main).forEach((b) => (b.onclick = () => { [aState.from, aState.to] = b.dataset.pr.split('|'); reload(); }));
    $('#df').onchange = () => { aState.from = $('#df').value; reload(); }; $('#dt').onchange = () => { aState.to = $('#dt').value; reload(); };
    $$('[data-tab]', main).forEach((b) => (b.onclick = () => { aState.tab = b.dataset.tab; reload(); }));
    if ($('#rec')) $('#rec').onclick = async () => { if (!confirm('هيتسجل قيود تسوية تطابق الدفاتر مع كشوف العملاء والموردين وقيمة المخزون الفعلية. تكمل؟')) return; try { await api('/api/books/reconcile', { method: 'POST', body: {} }); toast('اتسوّت الفروقات ✓'); reload(); } catch (e) { toast(err(e)); } };
    $('#je').onclick = () => journalForm(reload); $('#eq').onclick = () => equityForm(reload);
    $('#pt').onclick = () => printHtml(`<h2 style="text-align:center">${esc(B().businessName)} — ${TABS.find((t) => t[0] === aState.tab)[1]}</h2><p style="text-align:center">${aState.from || 'البداية'} → ${aState.to || 'اليوم'}</p>${$('#acc').innerHTML}`);
    const box = $('#acc');
    const tbl = (head, rows, foot = '') => `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table></div>`;
    try {
      if (aState.tab === 'sum') {
        const [is, dash] = await Promise.all([api('/api/books/income' + q), api('/api/books/dashboard')]);
        const line = (n, v, strong) => `<tr><td${strong ? ' style="font-weight:800"' : ''}>${n}</td><td class="num"${strong ? ' style="font-weight:800"' : ''}>${num(v)}</td></tr>`;
        box.innerHTML = `<div class="grid4"><div class="kpi"><span class="lbl2">الخزنة</span><span class="val">${money(dash.cash)}</span></div><div class="kpi"><span class="lbl2">البنك والمحافظ</span><span class="val">${money(dash.bank)}</span></div><div class="kpi"><span class="lbl2">عملاء (مدينون)</span><span class="val">${money(dash.receivables)}</span></div><div class="kpi"><span class="lbl2">موردون (دائنون)</span><span class="val">${money(dash.payables)}</span></div></div>
          <section class="card"><h2>قائمة الدخل</h2><div class="table-wrap" style="border:0;box-shadow:none"><table><tbody>${is.revenues.map((r) => line(r.name, r.amount)).join('')}${line('إجمالي الإيرادات', is.totalRevenue, true)}${line('تكلفة البضاعة المباعة', -is.cogs)}${line('مجمل الربح', is.grossProfit, true)}${is.expenses.map((r) => line(r.name, -r.amount)).join('')}${line('إجمالي المصروفات', -is.totalExpenses, true)}<tr><td style="font-weight:800;font-size:1.1rem">صافي الربح (الخسارة)</td><td class="num" style="font-weight:800;font-size:1.1rem;color:${is.netIncome >= 0 ? 'var(--good)' : 'var(--bad)'}">${num(is.netIncome)}</td></tr></tbody></table></div><p class="small muted">هامش صافي الربح: ${is.margin}%</p></section>`;
      } else if (aState.tab === 'journal') {
        const { entries } = await api(`/api/books/journal${q}&limit=150&q=${encodeURIComponent(aState.q)}`);
        box.innerHTML = `<input type="search" id="jq" placeholder="ابحث في البيان أو رقم القيد" value="${esc(aState.q)}">${entries.length ? entries.map((j) => `<details class="card"><summary style="cursor:pointer"><b>قيد #${j.no}</b> <span class="pill">${REF_AR[j.refType] || j.refType}</span> <span class="small muted">${sdt(j.date)}</span> — ${esc(j.memo)} <b class="num" style="float:inline-end">${num(j.totalDebit)}</b></summary><div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th></tr></thead><tbody>${j.lines.map((l) => `<tr><td>${esc(l.accountCode)} — ${esc(l.accountName)}</td><td class="num">${l.debit ? num(l.debit) : ''}</td><td class="num">${l.credit ? num(l.credit) : ''}</td></tr>`).join('')}</tbody></table></div></details>`).join('') : empty('مفيش قيود في الفترة دي')}`;
        let tm; $('#jq').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { aState.q = $('#jq').value; reload().then(() => { const i = $('#jq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
      } else if (aState.tab === 'trial') {
        const t = await api('/api/books/trial-balance?to=' + aState.to);
        box.innerHTML = `${t.balanced ? '<div class="notice good">الميزان متوازن ✓</div>' : '<div class="notice bad">الميزان غير متوازن!</div>'}${tbl(['الحساب', 'النوع', 'مدين', 'دائن'], t.rows.map((r) => `<tr data-acc="${r.code}" data-click="1"><td>${r.code} — ${esc(r.name)}</td><td class="small">${TYPE_AR[r.type]}</td><td class="num">${r.debit ? num(r.debit) : ''}</td><td class="num">${r.credit ? num(r.credit) : ''}</td></tr>`).join(''), `<tr><td colspan="2">الإجمالي</td><td class="num">${num(t.totalDebit)}</td><td class="num">${num(t.totalCredit)}</td></tr>`)}`;
      } else if (aState.tab === 'bs') {
        const s = await api('/api/books/balance-sheet?to=' + aState.to);
        const sec = (title, arr, tot) => `<section class="card"><h2>${title}</h2><div class="list">${arr.map((x) => `<div><span style="flex:1">${esc(x.name)}</span><b class="num">${num(x.amount)}</b></div>`).join('') || '<p class="muted">—</p>'}<div><b style="flex:1">الإجمالي</b><b class="num">${num(tot)}</b></div></div></section>`;
        box.innerHTML = `${s.balanced ? '<div class="notice good">الأصول = الخصوم + حقوق الملكية ✓</div>' : '<div class="notice bad">الميزانية غير متوازنة!</div>'}<div class="grid2">${sec('الأصول', s.assets, s.totalAssets)}<div class="stack">${sec('الخصوم', s.liabilities, s.totalLiabilities)}${sec('حقوق الملكية', s.equity, s.totalEquity)}</div></div>`;
      } else if (aState.tab === 'vat') {
        const v = await api('/api/books/vat' + q);
        box.innerHTML = `<div class="grid4"><div class="kpi"><span class="lbl2">المبيعات الخاضعة (صافي)</span><span class="val">${money(v.taxableSales)}</span></div><div class="kpi"><span class="lbl2">ضريبة محصلة</span><span class="val">${money(v.taxCollected)}</span></div><div class="kpi"><span class="lbl2">ضريبة مرتجعات</span><span class="val">${money(v.taxReturned)}</span></div><div class="kpi accent"><span class="lbl2">صافي الضريبة المستحقة</span><span class="val">${money(v.netTaxDue)}</span></div></div><p class="muted small">نسبة الضريبة الحالية ${num(v.rate)}% — بتتغير من الإعدادات. الضريبة على المشتريات غير مفصولة (التكلفة شاملة).</p>`;
      } else if (aState.tab === 'cash') {
        const c = await api('/api/books/cashbook' + q);
        const one = (k) => { const x = c[k]; return `<section class="card stack"><div class="row"><h2 style="margin:0">${esc(x.name)}</h2><span class="spacer"></span><span class="small muted">رصيد أول الفترة ${num(x.opening)}</span></div><div class="grid3"><div class="stat"><b>${num(x.totalIn)}</b><span>داخل</span></div><div class="stat"><b>${num(x.totalOut)}</b><span>خارج</span></div><div class="stat"><b>${num(x.closing)}</b><span>الرصيد</span></div></div>${x.rows.length ? tbl(['التاريخ', 'البيان', 'داخل', 'خارج', 'الرصيد'], x.rows.slice(-150).reverse().map((r) => `<tr><td class="small">${sdt(r.date)}</td><td class="small">${esc(r.memo)}</td><td class="num">${r.in ? num(r.in) : ''}</td><td class="num">${r.out ? num(r.out) : ''}</td><td class="num">${num(r.balance)}</td></tr>`).join('')) : '<p class="muted">مفيش حركة.</p>'}</section>`; };
        box.innerHTML = one('cash') + one('bank');
      } else if (aState.tab === 'aging') {
        const a = await api('/api/books/aging?type=' + aState.agingType);
        box.innerHTML = `<div class="chips"><button class="btn sm" data-ag="customer" aria-pressed="${aState.agingType === 'customer'}" type="button">العملاء</button><button class="btn sm" data-ag="supplier" aria-pressed="${aState.agingType === 'supplier'}" type="button">الموردون</button></div>${a.rows.length ? tbl(['الاسم', '0–30 يوم', '31–60', '61–90', '+90', 'الإجمالي'], a.rows.map((r) => `<tr data-pid="${r.id}" data-click="1"><td><b>${esc(r.name)}</b></td><td class="num">${r.current ? num(r.current) : ''}</td><td class="num">${r.d30 ? num(r.d30) : ''}</td><td class="num">${r.d60 ? `<b style="color:var(--warn)">${num(r.d60)}</b>` : ''}</td><td class="num">${r.d90 ? `<b style="color:var(--bad)">${num(r.d90)}</b>` : ''}</td><td class="num"><b>${num(r.balance)}</b></td></tr>`).join(''), `<tr><td colspan="5">الإجمالي</td><td class="num">${num(a.total)}</td></tr>`) : empty('مفيش مديونيات 🎉')}`;
        $$('[data-ag]', box).forEach((b) => (b.onclick = () => { aState.agingType = b.dataset.ag; reload(); }));
        $$('[data-pid]', box).forEach((r) => (r.onclick = () => P.partyDetail(r.dataset.pid, reload)));
      } else {
        const { accounts } = await api('/api/books/accounts');
        box.innerHTML = `<div class="row"><span class="muted small">اضغط على أي حساب لعرض كشف الأستاذ</span><span class="spacer"></span><button class="btn sm" id="na" type="button">${icon('plus')} حساب جديد</button></div>${tbl(['الكود', 'الحساب', 'النوع', 'الرصيد'], accounts.map((a) => `<tr data-acc="${a.code}" data-click="1"><td class="mono">${a.code}</td><td>${esc(a.name)}</td><td class="small">${TYPE_AR[a.type]}</td><td class="num">${num(a.balance)}</td></tr>`).join(''))}`;
        $('#na').onclick = () => newAccount(reload);
      }
      $$('[data-acc]', box).forEach((r) => (r.onclick = () => ledgerView(r.dataset.acc)));
    } catch (e) { box.innerHTML = `<div class="notice bad">${esc(err(e))}</div>`; }
  };

  async function ledgerView(code) {
    const g = await api(`/api/books/ledger/${code}?from=${aState.from}&to=${aState.to}`);
    dialog(`<div class="stack"><div class="row"><h2 style="margin:0">كشف حساب: ${esc(g.account.name)} (${g.account.code})</h2><span class="spacer"></span><button class="btn sm" data-close type="button">✕</button></div><div class="grid3"><div class="stat"><b>${num(g.opening)}</b><span>رصيد أول الفترة</span></div><div class="stat"><b>${num(g.closing)}</b><span>رصيد آخر الفترة</span></div><div class="stat"><b>${g.rows.length}</b><span>حركة</span></div></div>
      ${g.rows.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>${g.rows.slice(-300).map((r) => `<tr><td class="mono">${r.no}</td><td class="small">${sdt(r.date)}</td><td class="small">${esc(r.memo)}</td><td class="num">${r.debit ? num(r.debit) : ''}</td><td class="num">${r.credit ? num(r.credit) : ''}</td><td class="num">${num(r.balance)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">مفيش حركة في الفترة.</p>'}</div>`, true);
  }

  function newAccount(done) {
    const d = dialog(`<form id="af" class="stack"><h2 style="margin:0">حساب جديد</h2><div class="grid2"><label class="field">الكود (4 أرقام)<input name="code" pattern="\\d{4}" required inputmode="numeric" class="ltr"></label><label class="field">النوع<select name="type">${Object.entries(TYPE_AR).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div><label class="field">اسم الحساب<input name="name" required maxlength="80"></label><div class="err" id="perr"></div><div class="row"><button class="btn primary" type="submit">إضافة</button><span class="spacer"></span><button class="btn" data-close type="button">إلغاء</button></div></form>`);
    $('#af', d).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/api/books/accounts', { method: 'POST', body: { code: f.code.value, name: f.name.value, type: f.type.value } }); d.close(); toast('اتضاف ✓'); done(); } catch (e2) { $('#perr', d).textContent = err(e2); } };
  }

  async function journalForm(done) {
    const { accounts } = await api('/api/books/accounts');
    const opts = accounts.filter((a) => !['1120', '2010'].includes(a.code)).map((a) => `<option value="${a.code}">${a.code} — ${esc(a.name)}</option>`).join('');
    const d = dialog(`<form id="jf" class="stack"><h2 style="margin:0">قيد يومية يدوي</h2><p class="muted small" style="margin:0">لازم المدين = الدائن. حسابا العملاء والموردين بيتحركوا من شاشاتهم فقط.</p><label class="field">البيان<input name="memo" required maxlength="150"></label><div id="ls" class="stack"></div><button class="btn sm" type="button" id="al" style="justify-self:start">${icon('plus')} سطر</button><div class="row"><b>مدين <span id="sd">0</span></b><b>دائن <span id="sc2">0</span></b><span id="ok" class="pill off">غير متوازن</span></div><div class="err" id="perr"></div><div class="row"><button class="btn primary" type="submit">ترحيل القيد</button><span class="spacer"></span><button class="btn" data-close type="button">إلغاء</button></div></form>`, true);
    const add = () => { const r = document.createElement('div'); r.className = 'grid3'; r.dataset.l = 1; r.innerHTML = `<select>${opts}</select><input type="number" min="0" step="any" placeholder="مدين" data-d><input type="number" min="0" step="any" placeholder="دائن" data-c>`; $('#ls', d).appendChild(r); r.oninput = calc; };
    const calc = () => { let a = 0, c = 0; $$('[data-l]', d).forEach((r) => { a += Number($('[data-d]', r).value || 0); c += Number($('[data-c]', r).value || 0); }); $('#sd', d).textContent = num(a); $('#sc2', d).textContent = num(c); const ok = a > 0 && Math.abs(a - c) < 0.01; $('#ok', d).textContent = ok ? 'متوازن ✓' : 'غير متوازن'; $('#ok', d).className = 'pill ' + (ok ? 'good' : 'off'); };
    $('#al', d).onclick = add; add(); add();
    $('#jf', d).onsubmit = async (e) => { e.preventDefault(); const lines = $$('[data-l]', d).map((r) => ({ accountCode: $('select', r).value, debit: $('[data-d]', r).value, credit: $('[data-c]', r).value })); try { await api('/api/books/journal', { method: 'POST', body: { memo: e.target.memo.value, lines } }); d.close(); toast('اترحّل القيد ✓'); done(); } catch (e2) { $('#perr', d).textContent = err(e2); } };
  }

  function equityForm(done) {
    const d = dialog(`<form id="qf" class="stack"><h2 style="margin:0">رأس مال / مسحوبات المالك</h2><label class="field">العملية<select name="kind"><option value="capital">إضافة رأس مال (فلوس دخلت من المالك)</option><option value="draw">مسحوبات المالك (فلوس خرجت للمالك)</option></select></label><div class="grid2"><label class="field">المبلغ<input name="amount" type="number" min="0.01" step="any" required></label><label class="field">من/إلى<select name="method"><option value="cash">الخزنة</option><option value="bank">البنك / المحفظة</option></select></label></div><label class="field">ملاحظة<input name="note" maxlength="100"></label><div class="err" id="perr"></div><div class="row"><button class="btn primary" type="submit">تسجيل</button><span class="spacer"></span><button class="btn" data-close type="button">إلغاء</button></div></form>`);
    $('#qf', d).onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/api/books/equity', { method: 'POST', body: { kind: f.kind.value, amount: f.amount.value, method: f.method.value, note: f.note.value } }); d.close(); toast('اتسجل ✓'); done(); } catch (e2) { $('#perr', d).textContent = err(e2); } };
  }

  // ------------------------------------------------------------------ warehouses
  P.warehouses = async function (main) {
    const [{ warehouses }, { transfers }, { products }] = await Promise.all([api('/api/warehouses').catch(() => ({ warehouses: [] })), api('/api/transfers').catch(() => ({ transfers: [] })), api('/api/products')]);
    const wn = (id) => warehouses.find((w) => w.id === id)?.name || '—';
    const stl = { in_transit: ['في الطريق', 'warn'], received: ['تم الاستلام', 'good'], rejected: ['مرفوض', 'bad'] };
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>المخازن والتحويلات</h1><p class="muted small" style="margin:0">لو عندك أكتر من مخزن أو فرع</p></div><button class="btn primary" id="nw" type="button">${icon('plus')} مخزن جديد</button></div>
      ${help('إزاي أستخدم المخازن؟', ['أضف مخزن لكل فرع أو مستودع.', 'التحويل بينقل كمية من مخزن لمخزن، وتفضل «في الطريق» لحد ما المخزن المستلم يأكد الاستلام.'])}
      <div class="grid3">${warehouses.map((w) => `<div class="card"><b>${esc(w.name)}</b><div class="small muted">${esc(w.code || '')}</div></div>`).join('') || empty('مفيش مخازن', 'ضيف مخزن لتبدأ.')}</div>
      ${warehouses.length > 1 ? `<form class="card stack" id="tf"><h2>تحويل مخزني جديد</h2><div class="grid2"><label class="field">من<select name="from">${warehouses.map((w) => `<option value="${w.id}">${esc(w.name)}</option>`).join('')}</select></label><label class="field">إلى<select name="to">${warehouses.map((w, i) => `<option value="${w.id}" ${i === 1 ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label></div><div class="grid2"><label class="field">الصنف<select name="p">${products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label class="field">الكمية<input name="q" type="number" min="0" step="any" required></label></div><div class="err" id="perr"></div><button class="btn primary" type="submit" style="justify-self:start">إنشاء التحويل</button></form>` : ''}
      ${transfers.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>من</th><th>إلى</th><th>الأصناف</th><th>الحالة</th><th></th></tr></thead><tbody>${transfers.map((t) => `<tr><td class="mono">${t.no}</td><td>${esc(wn(t.fromWarehouseId))}</td><td>${esc(wn(t.toWarehouseId))}</td><td class="small">${(t.items || []).map((i) => `${esc(i.name || products.find((p) => p.id === i.productId)?.name || '')} × ${num(i.qty)}`).join('، ')}</td><td><span class="pill ${stl[t.status]?.[1] || ''}">${stl[t.status]?.[0] || t.status}</span></td><td>${t.status === 'in_transit' ? `<button class="btn sm primary" data-rc="${t.id}" type="button">استلام</button>${DK.owner() ? `<button class="btn sm danger" data-rj="${t.id}" type="button">رفض</button>` : ''}` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
    const reload = () => P.warehouses(main);
    $('#nw').onclick = () => { const name = prompt('اسم المخزن / الفرع:'); if (name) api('/api/warehouses', { method: 'POST', body: { name, code: '', type: 'branch' } }).then(reload).catch((e) => toast(err(e))); };
    if ($('#tf')) $('#tf').onsubmit = async (e) => { e.preventDefault(); const f = e.target; try { await api('/api/transfers', { method: 'POST', body: { fromWarehouseId: f.from.value, toWarehouseId: f.to.value, items: [{ productId: f.p.value, qty: f.q.value }] } }); toast('اتعمل التحويل ✓'); reload(); } catch (e2) { $('#perr').textContent = err(e2); } };
    $$('[data-rc]', main).forEach((b) => (b.onclick = () => api(`/api/transfers/${b.dataset.rc}/receive`, { method: 'POST', body: {} }).then(() => { toast('تم الاستلام ✓'); reload(); }).catch((e) => toast(err(e)))));
    $$('[data-rj]', main).forEach((b) => (b.onclick = () => { const reason = prompt('سبب الرفض:') || ''; api(`/api/transfers/${b.dataset.rj}/reject`, { method: 'POST', body: { reason } }).then(reload).catch((e) => toast(err(e))); }));
  };

  // ------------------------------------------------------------------ shifts & audit
  P.shiftBar = async function (el) {
    if (!el) return;
    try {
      const { shift } = await api('/api/shifts/current');
      el.innerHTML = shift ? `<div class="notice good row"><span>وردية مفتوحة منذ ${sdt(shift.openedAt)} · النقدية المتوقعة بالدرج <b>${num(shift.expectedCash)}</b></span><span class="spacer"></span><button class="btn sm" id="cs" type="button">إغلاق الوردية</button></div>` : `<div class="notice warn row"><span>مفيش وردية مفتوحة — افتح وردية عشان تتابع عهدة الدرج</span><span class="spacer"></span><button class="btn sm primary" id="os" type="button">فتح وردية</button></div>`;
      if ($('#os', el)) $('#os', el).onclick = () => { const v = prompt('النقدية الموجودة في الدرج الآن:', '0'); if (v !== null) api('/api/shifts/open', { method: 'POST', body: { openingCash: v } }).then(() => { toast('اتفتحت الوردية ✓'); P.shiftBar(el); }).catch((e) => toast(err(e))); };
      if ($('#cs', el)) $('#cs', el).onclick = () => { const v = prompt(`عدّ النقدية الفعلية في الدرج (المتوقع ${num(shift.expectedCash)}):`, shift.expectedCash); if (v !== null) api('/api/shifts/close', { method: 'POST', body: { shiftId: shift.id, closingCash: v } }).then((r) => { const x = r.shift; toast(x.variance ? `اتقفلت — الفرق ${num(x.variance)}` : 'اتقفلت — مفيش فروق ✓'); P.shiftBar(el); }).catch((e) => toast(err(e))); };
    } catch { el.innerHTML = ''; }
  };

  P.audit = async function (main) {
    const [{ shifts }, { logs }] = await Promise.all([api('/api/shifts'), api('/api/audit-logs?limit=100')]);
    const AC = { 'sale.create': 'بيع', 'sale.refund': 'مرتجع بيع', 'stock.receive': 'استلام بضاعة', 'purchase.receive': 'فاتورة شراء', 'purchase.return': 'مرتجع شراء', 'party.create': 'عميل/مورد جديد', 'party.update': 'تعديل جهة', 'party.receipt': 'تحصيل', 'party.payment': 'سداد', 'party.adjust': 'تسوية رصيد', 'expense.create': 'مصروف', 'expense.void': 'إلغاء مصروف', 'journal.manual': 'قيد يدوي', 'books.reconcile': 'تسوية الدفاتر', 'shift.open': 'فتح وردية', 'shift.close': 'إغلاق وردية', 'product.update': 'تعديل منتج', 'product.delete': 'إيقاف منتج' };
    main.innerHTML = `<div class="page"><div class="page-head"><div><h1>الورديات والمراجعة</h1><p class="muted small" style="margin:0">عهدة الدرج وسجل كل عملية حساسة</p></div></div><div id="sb"></div>
      <section class="card"><h2>الورديات</h2>${shifts.length ? `<div class="table-wrap" style="border:0;box-shadow:none"><table><thead><tr><th>#</th><th>فُتحت</th><th>بواسطة</th><th>افتتاحي</th><th>المتوقع</th><th>الفعلي</th><th>الفرق</th></tr></thead><tbody>${shifts.map((s) => `<tr><td class="mono">${s.no}</td><td class="small">${sdt(s.openedAt)}${s.status === 'open' ? ' <span class="pill good">مفتوحة</span>' : ''}</td><td class="small">${s.openedBy === 'owner' ? 'المالك' : 'كاشير'}</td><td class="num">${num(s.openingCash)}</td><td class="num">${num(s.expectedCash)}</td><td class="num">${s.closingCash == null ? '—' : num(s.closingCash)}</td><td class="num">${s.variance ? `<b style="color:${s.variance < 0 ? 'var(--bad)' : 'var(--warn)'}">${num(s.variance)}</b>` : s.status === 'closed' ? '0' : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">مفيش ورديات.</p>'}</section>
      <section class="card"><h2>سجل العمليات</h2>${logs.length ? `<div class="list">${logs.map((l) => `<div><span class="small muted" style="width:110px;flex:none">${sdt(l.at)}</span><b style="flex:1">${AC[l.action] || esc(l.action)}</b><span class="small muted">${l.actor === 'owner' ? 'المالك' : l.actor === 'staff' ? 'كاشير' : esc(l.actor)}</span></div>`).join('')}</div>` : '<p class="muted">لسه مفيش عمليات.</p>'}</section></div>`;
    P.shiftBar($('#sb'));
  };
})();
