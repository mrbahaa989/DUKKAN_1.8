/* دكان — smart assistant (insights + ask) and owner notifications (WhatsApp). Owner only. */
(function () {
  'use strict';
  const DK = window.DK;
  const { api, $, $$, esc, num, toast, icon } = DK;
  const P = (window.DKP = window.DKP || {});
  const { help, empty, sdt } = P.util;
  const err = (e) => (e && e.message) || 'حصلت مشكلة';

  // ------------------------------------------------------------------ assistant
  P.assistant = async function (main) {
    const { forecast, anomalies, actions = [] } = await api('/api/insights');
    const LEVEL = { bad: 'bad', warn: 'warn', info: 'info' };
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>المساعد الذكي</h1><p class="muted small" style="margin:0">اسأل بياناتك بالعربي، وشوف اللي محتاج انتباه.</p></div></div>
      ${help('إزاي يشتغل؟', ['اكتب سؤالك أو اختار سؤال جاهز. من غير مفتاح ذكاء اصطناعي بيجاوب على الأسئلة الشائعة (أكتر عميل، أكتر صنف، الأرباح، الديون، اللي هيخلص).', 'لو ضفت مفتاح Claude من «التنبيهات والواتساب» بيفهم أي سؤال حر. ملحوظة: وقتها بيتبعت ملخص أرقام المحل (من غير باركودات أو تليفونات) لخدمة الذكاء الاصطناعي.', 'التوقعات والتنبيهات تحت بتتحسب على جهازك ومن غير إنترنت.'])}
      <div class="card stack"><form id="af" class="row" style="flex-wrap:wrap"><input name="q" id="aq" placeholder="مثال: مين أكتر عميل اشترى الشهر ده؟" style="flex:1;min-width:220px" maxlength="400" required><button class="btn primary" type="submit">اسأل</button></form>
        <div class="chips">${['اعمل إيه النهارده؟', 'الطلبات المفتوحة', 'أكتر عميل', 'أكتر منتج ربحًا', 'إيه اللي هيخلص؟', 'الديون', 'مبيعات امبارح', 'الربح الشهر ده'].map((x) => `<button class="btn sm" type="button" data-s="${x}">${x}</button>`).join('')}</div>
        <div id="ans" class="muted small"></div></div>
      <div class="card stack"><h2 style="margin:0">اعمل إيه النهارده؟</h2>${actions.length ? actions.map((a) => `<div class="alert ${LEVEL[a.level] || 'info'} row" style="gap:8px"><span class="grow">${esc(a.text)}</span>${a.phone ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(DK.waLink(a.phone, 'أهلاً، ' + (a.kind === 'debt' ? 'تذكير بسيط بحسابك عندنا. شكراً لتعاملك معانا 🌿' : 'وحشتنا! عندنا عروض جديدة ليك 🌿')))}">واتساب</a>` : ''}${a.page ? `<a class="btn sm" href="#${a.page}">افتح</a>` : ''}</div>`).join('') : '<p class="muted small" style="margin:0">مفيش حاجة مستعجلة. كله ماشي تمام 👍</p>'}</div>
      <div class="card stack"><h2 style="margin:0">لفت نظري</h2>${anomalies.length ? anomalies.map((a) => `<div class="alert ${LEVEL[a.level] || 'info'}">${esc(a.text)}</div>`).join('') : '<p class="muted small" style="margin:0">مفيش حاجة غريبة في آخر 30 يوم ✓</p>'}</div>
      <div class="card stack"><h2 style="margin:0">توقع المخزون</h2><p class="muted small" style="margin:0">حسب متوسط البيع في آخر 28 يوم. الكمية المقترحة تكفي 30 يوم.</p>${forecast.length ? `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الرصيد</th><th>بيتباع/يوم</th><th>يكفي</th><th>اطلب</th></tr></thead><tbody>${forecast.map((f) => `<tr><td><b>${esc(f.name)}</b></td><td class="num">${num(f.stock)}</td><td class="num">${num(f.perDay)}</td><td class="num"><span class="pill ${f.daysLeft <= 3 ? 'bad' : f.daysLeft <= 7 ? 'warn' : 'info'}">${num(f.daysLeft)} يوم</span></td><td class="num">${num(f.suggestQty)}</td></tr>`).join('')}</tbody></table></div><div class="row"><a class="btn primary" href="#purchases">اقتراحات الشراء</a></div>` : '<p class="muted small" style="margin:0">مفيش صنف هيخلص خلال 3 أسابيع حسب سرعة البيع ✓</p>'}</div></div>`;
    const ask = async (q) => { const a = $('#ans', main); a.textContent = 'بفكر...'; try { const r = await api('/api/ai/ask', { method: 'POST', body: { question: q } }); a.innerHTML = `<div style="white-space:pre-wrap;color:var(--text);font-size:1rem">${esc(r.answer)}</div><div class="small muted" style="margin-top:6px">${r.via === 'claude' ? 'بالذكاء الاصطناعي' : 'من بيانات المحل'}${r.note ? ' — ' + esc(r.note) : ''}</div>`; } catch (e) { a.textContent = err(e); } };
    $('#af', main).onsubmit = (e) => { e.preventDefault(); ask($('#aq', main).value); };
    $$('[data-s]', main).forEach((b) => (b.onclick = () => { $('#aq', main).value = b.dataset.s; ask(b.dataset.s); }));
  };

  // ------------------------------------------------------------------ notifications
  const DAYS = [['Sat', 'السبت'], ['Sun', 'الأحد'], ['Mon', 'الاتنين'], ['Tue', 'التلات'], ['Wed', 'الأربع'], ['Thu', 'الخميس'], ['Fri', 'الجمعة']];
  const ST = { sent: ['اتبعتت', 'good'], pending: ['مستنية', 'warn'], failed: ['فشلت', 'bad'] };
  P.notify = async function (main) {
    const [{ settings: s }, { inbox }] = await Promise.all([api('/api/notify/settings'), api('/api/notify/inbox')]);
    const ev = s.events;
    main.innerHTML = `<div class="page stack"><div class="page-head"><div><h1>التنبيهات والواتساب</h1><p class="muted small" style="margin:0">تقارير وتنبيهات توصلك أنت (المالك) على واتساب.</p></div></div>
      ${help('إزاي توصلني الرسائل؟', ['<b>رابط واتساب (الوضع البسيط):</b> البرنامج بيجهّز الرسالة وانت بتضغط «فتح واتساب» من الصندوق تحت. من غير أي حسابات.', '<b>واتساب Business API (تلقائي):</b> الرسائل بتتبعت لوحدها حتى لو التطبيق مقفول عندك (طالما السيرفر شغال). محتاج حساب Meta Business ورقم مخصص. واتساب بيسمح بنص حر خلال 24 ساعة من آخر رسالة منك للرقم، وبعدها لازم «قالب» معتمد: اكتب اسمه في الإعدادات.', 'التقارير الدورية والتنبيهات بتتجمع هنا في الحالتين.', 'ملحوظة: السيرفر لازم يكون شغال وقت التقرير. لو بتشغّله على موبايلك، سيب Termux شغال.'])}
      <form id="nf" class="card stack"><h2 style="margin:0">الإعدادات</h2>
        <div class="grid2"><label class="field">رقم واتساب المالك<input name="ownerPhone" class="ltr" inputmode="tel" placeholder="مثال: 01012345678" value="${esc(s.ownerPhone)}"></label>
        <label class="field">رقم واتساب المدير (اختياري)<input name="managerPhone" class="ltr" inputmode="tel" placeholder="بيوصله نفس التنبيهات" value="${esc(s.managerPhone || '')}"></label></div>
        <div class="field"><span>طريقة الإرسال</span><div class="modes"><label class="chip-check"><input type="radio" name="mode" value="link" ${s.mode !== 'api' ? 'checked' : ''}><span>رابط واتساب (بسيط)</span></label><label class="chip-check"><input type="radio" name="mode" value="api" ${s.mode === 'api' ? 'checked' : ''}><span>Business API (تلقائي)</span></label></div></div>
        <details class="help" ${s.mode === 'api' ? 'open' : ''}><summary>بيانات Business API</summary><div class="stack" style="padding:10px 0">
          <label class="field">Phone Number ID<input name="phoneId" class="ltr" value="${esc(s.phoneId)}"></label>
          <label class="field">Access Token ${s.hasToken ? '<span class="pill good">محفوظ</span>' : ''}<input name="token" type="password" class="ltr" autocomplete="off" placeholder="${s.hasToken ? 'سيبه فاضي لو مش هتغيّره' : 'الصق التوكن'}"></label>
          <div class="grid2"><label class="field">اسم القالب (اختياري)<input name="templateName" class="ltr" value="${esc(s.templateName)}"></label><label class="field">لغة القالب<input name="templateLang" class="ltr" value="${esc(s.templateLang)}"></label></div>
          <p class="small muted" style="margin:0">القالب لازم يكون فيه متغير واحد {{1}} في النص. لو سبته فاضي هيبعت نص حر.</p></div></details>
        <div class="field"><span>إيه اللي يوصلني؟</span><div class="modes">${[['instant', 'تنبيهات فورية (خصم كبير، مرتجع، تحت التكلفة، عجز وردية)'], ['stock', 'نقص مخزون'], ['weekly', 'تقرير أسبوعي'], ['monthly', 'تقرير شهري'], ['orders', 'طلب مستني أو متأخر'], ['anomaly', 'حاجة غريبة (خصومات، مرتجعات، عجز)'], ['debts', 'ديون متأخرة (يوميًا)'], ['expiry', 'قرب انتهاء الصلاحية (يوميًا)']].map(([k, l]) => `<label class="chip-check"><input type="checkbox" name="ev_${k}" ${ev[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
        <div class="grid3"><label class="field">ساعة التقارير<input name="hour" type="number" min="0" max="23" value="${s.hour}"></label><label class="field">يوم التقرير الأسبوعي<select name="weeklyDay">${DAYS.map(([k, l]) => `<option value="${k}" ${s.weeklyDay === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="field">خصم كبير من (%)<input name="bigDiscountPct" type="number" min="1" max="100" value="${s.bigDiscountPct}"></label></div>
        <details class="help"><summary>الذكاء الاصطناعي (اختياري)</summary><div class="stack" style="padding:10px 0"><label class="field">مفتاح Claude API ${s.hasClaudeKey ? '<span class="pill good">محفوظ</span>' : ''}<input name="claudeKey" type="password" class="ltr" autocomplete="off" placeholder="${s.hasClaudeKey ? 'سيبه فاضي لو مش هتغيّره' : 'sk-ant-...'}"></label>
          <label class="row" style="gap:8px"><input type="checkbox" name="aiSummary" ${s.aiSummary ? 'checked' : ''}> أضف «تحليل ذكي» في آخر التقارير</label>
          <p class="small muted" style="margin:0">لما تفعّله، ملخص أرقام المحل (من غير تليفونات العملاء ولا باركودات) بيتبعت لخدمة Claude. المفتاح محفوظ في ملف بياناتك، فاحمي النسخ الاحتياطية.</p></div></details>
        <div class="err" id="ne"></div><div class="row" style="flex-wrap:wrap"><button class="btn primary" type="submit">حفظ الإعدادات</button><button class="btn" id="nt" type="button">رسالة تجربة</button><button class="btn" data-r="weekly" type="button">ابعت تقرير الأسبوع</button><button class="btn" data-r="monthly" type="button">ابعت تقرير الشهر</button><button class="btn" data-r="daily" type="button">ابعت تقرير النهارده</button></div></form>
      <div class="card stack"><h2 style="margin:0">صندوق الرسائل</h2>${inbox.length ? inbox.slice(0, 40).map((n) => { const st = ST[n.status] || ST.pending; const link = n.status !== 'sent' && s.ownerPhone ? DK.waLink(s.ownerPhone, `*${n.title}*\n${n.text}`) : ''; return `<div class="card"><div class="row"><b>${esc(n.title)}</b><span class="pill ${st[1]}">${st[0]}</span><span class="spacer"></span><span class="small muted">${sdt(n.at)}</span></div><div style="white-space:pre-wrap" class="small">${esc(n.text)}</div>${n.error ? `<div class="err">${esc(n.error)}</div>` : ''}${link ? `<div class="row" style="margin-top:6px"><a class="btn sm primary" target="_blank" rel="noopener" href="${link}" data-done="${n.id}">${icon('chat')} فتح واتساب</a></div>` : ''}</div>`; }).join('') : empty('مفيش رسائل لسه', 'التنبيهات والتقارير هتظهر هنا. جرّب «رسالة تجربة».')}</div></div>`;
    const f = $('#nf', main);
    const save = async () => {
      const body = { ownerPhone: f.ownerPhone.value, managerPhone: f.managerPhone.value, mode: f.mode.value, phoneId: f.phoneId.value, templateName: f.templateName.value, templateLang: f.templateLang.value, hour: f.hour.value, weeklyDay: f.weeklyDay.value, bigDiscountPct: f.bigDiscountPct.value, aiSummary: f.aiSummary.checked, events: Object.fromEntries(['instant', 'stock', 'weekly', 'monthly', 'orders', 'anomaly', 'debts', 'expiry'].map((k) => [k, f['ev_' + k].checked])) };
      if (f.token.value) body.token = f.token.value; if (f.claudeKey.value) body.claudeKey = f.claudeKey.value;
      await api('/api/notify/settings', { method: 'PUT', body });
    };
    f.onsubmit = async (e) => { e.preventDefault(); try { await save(); toast('اتحفظ ✓'); P.notify(main); } catch (x) { $('#ne', main).textContent = err(x); } };
    const run = (fn) => async (e) => { e.currentTarget.disabled = true; try { await save(); const r = await fn(); const n = r.notification; toast(n?.status === 'sent' ? 'اتبعتت على واتساب ✓' : n?.status === 'failed' ? 'فشل الإرسال: ' + n.error : 'اتحفظت في الصندوق'); P.notify(main); } catch (x) { $('#ne', main).textContent = err(x); e.currentTarget.disabled = false; } };
    $('#nt', main).onclick = run(() => api('/api/notify/test', { method: 'POST', body: {} }));
    $$('[data-r]', main).forEach((b) => (b.onclick = run(() => api('/api/notify/report', { method: 'POST', body: { kind: b.dataset.r } }))));
    $$('[data-done]', main).forEach((a) => a.addEventListener('click', () => { api(`/api/notify/inbox/${a.dataset.done}/done`, { method: 'POST', body: {} }).catch(() => {}); }));
  };
})();
