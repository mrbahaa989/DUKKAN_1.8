/* دكان — اختصارات الكيبورد للكمبيوتر. تتعرض في صفحة المساعدة وبـ ? من أي مكان. */
(function () {
  'use strict';
  const DK = window.DK;
  const { $, $$, dialog, esc, toast } = DK;
  const P = (window.DKP = window.DKP || {});
  const GO = [['1', 'home', 'الرئيسية'], ['2', 'pos', 'الكاشير'], ['3', 'orders', 'الطلبات'], ['4', 'sales', 'فواتير المبيعات'], ['5', 'customers', 'العملاء'], ['6', 'products', 'المنتجات'], ['7', 'purchases', 'المشتريات'], ['8', 'accounting', 'الحسابات'], ['9', 'assistant', 'المساعد الذكي'], ['0', 'help', 'المساعدة']];
  P.SHORTCUTS = [
    { g: 'التنقل (في أي صفحة)', rows: [
      ...GO.map(([k, , l]) => [`Alt + ${k}`, `فتح ${l}`]),
      ['Ctrl + K  أو  /', 'بحث سريع في المنتجات والعملاء والموردين والفواتير'],
      ['؟  أو  F1', 'عرض قائمة الاختصارات دي'],
      ['Esc', 'قفل أي نافذة مفتوحة'],
      ['Ctrl + Enter', 'تأكيد/حفظ النافذة المفتوحة (من غير ما تمسك الماوس)'],
    ] },
    { g: 'الكاشير', rows: [
      ['F2', 'الكتابة في خانة الباركود/البحث عن منتج (جاهز تمسح)'],
      ['Enter', 'إضافة المنتج بعد كتابة الباركود أو الاسم'],
      ['F3', 'الكتابة في خانة «المبلغ المستلم»'],
      ['F4', 'اختيار العميل'],
      ['F6', 'الكتابة في خانة الخصم'],
      ['F7', 'الدفع كاش'], ['F8', 'الدفع كارت'], ['F9', 'الدفع محفظة'], ['F10', 'بيع آجل (على حساب العميل)'],
      ['Ctrl + Enter', 'تأكيد الدفع وتسجيل البيع'],
      ['Alt + X', 'مسح الفاتورة (بيسألك قبلها)'],
    ] },
    { g: 'الطلبات والمنتجات', rows: [
      ['N', 'في صفحة الطلبات: طلب تليفون جديد'],
      ['N', 'في صفحة المنتجات: منتج جديد'],
      ['F2', 'في صفحة المنتجات: الكتابة في خانة البحث'],
    ] },
  ];
  P.shortcutsHtml = () => P.SHORTCUTS.map((s) => `<div class="card stack" style="gap:6px"><h3 style="margin:0">${esc(s.g)}</h3>${s.rows.map(([k, d]) => `<div class="row small" style="gap:10px"><kbd class="kbd">${esc(k)}</kbd><span class="grow">${esc(d)}</span></div>`).join('')}</div>`).join('');
  P.showShortcuts = () => { if ($('#kbd-dlg')) return; const d = dialog(`<div class="stack" id="kbd-dlg"><div class="row"><h2 style="margin:0">اختصارات الكيبورد</h2><span class="spacer"></span><button class="btn sm" data-close>إغلاق</button></div><div class="stack">${P.shortcutsHtml()}</div></div>`, true); return d; };

  const typing = (el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName || '') || el?.isContentEditable;
  const here = () => (location.hash.slice(1).split('?')[0] || '');
  const click = (sel) => { const el = $(sel); if (el && !el.disabled) { el.click(); return true; } return false; };
  const focus = (sel) => { const el = $(sel); if (el) { el.focus(); el.select?.(); return true; } return false; };
  const openDlg = () => document.querySelector('dialog[open]');

  document.addEventListener('keydown', (e) => {
    if (!DK.B || e.isComposing) return;
    const k = e.key;
    // open dialog: Ctrl+Enter confirms its form
    if ((e.ctrlKey || e.metaKey) && k === 'Enter') {
      const d = openDlg();
      if (d) { const f = d.querySelector('form'); if (f) { e.preventDefault(); f.requestSubmit(); } return; }
      if (here() === 'pos' || here() === '') { if (click('#pay')) e.preventDefault(); }
      return;
    }
    // Alt + digit: go to page (only pages the user is allowed to see)
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const g = GO.find(([d]) => 'Digit' + d === e.code || 'Numpad' + d === e.code);
      if (g) { if ($(`a.nav[data-page="${g[1]}"]`) || g[1] === 'help') { e.preventDefault(); location.hash = '#' + g[1]; } return; }
      if (e.code === 'KeyX' && here() === 'pos') { if ($('#clr') && confirm('تمسح الفاتورة الحالية؟')) { e.preventDefault(); click('#clr'); } }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    if (k === 'F1' || ((k === '?' || k === '؟') && !typing(document.activeElement))) { e.preventDefault(); P.showShortcuts(); return; }
    if (openDlg()) return;
    if (here() === 'pos') {
      const map = { F2: () => focus('#sc'), F3: () => focus('#rc'), F4: () => click('#cu'), F6: () => focus('#ds'), F7: () => click('[data-m="cash"]'), F8: () => click('[data-m="card"]'), F9: () => click('[data-m="wallet"]'), F10: () => click('[data-m="credit"]') };
      if (map[k]) { e.preventDefault(); if (!map[k]()) toast('الاختصار ده مش متاح دلوقتي'); }
      if (k === 'Enter' && document.activeElement?.id === 'rc') { e.preventDefault(); click('#pay'); }
      return;
    }
    if (typing(document.activeElement)) return;
    if (e.code === 'KeyN' && here() === 'orders') { e.preventDefault(); click('#no'); }
    else if (e.code === 'KeyN' && here() === 'products') { const b = $('#main button.primary'); if (b) { e.preventDefault(); b.click(); } }
    else if (k === 'F2' && here() === 'products') { e.preventDefault(); focus('#q'); }
  });
})();
