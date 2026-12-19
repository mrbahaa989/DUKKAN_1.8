/* Dukkan UX guardrails: clear Arabic validation, inline guidance and accessible errors. */
(() => {
  if (window.__dukkanUxReady) return;
  window.__dukkanUxReady = true;

  const messages = {
    valueMissing: 'هذا الحقل مطلوب. اكتب البيانات قبل الحفظ.',
    typeMismatch: 'صيغة البيانات غير صحيحة. راجع القيمة المكتوبة.',
    email: 'اكتب بريدًا إلكترونيًا صحيحًا، مثل name@example.com.',
    url: 'اكتب رابطًا صحيحًا يبدأ بـ https:// أو http://.',
    number: 'اكتب رقمًا صحيحًا في هذا الحقل.',
    rangeUnderflow: 'القيمة أقل من الحد المسموح.',
    rangeOverflow: 'القيمة أكبر من الحد المسموح.',
    stepMismatch: 'القيمة لا تطابق مقدار الزيادة المسموح.',
    tooShort: 'النص أقصر من الحد المطلوب.',
    tooLong: 'النص أطول من الحد المسموح.',
    patternMismatch: 'صيغة الإدخال غير صحيحة. راجع المثال الموضح بجانب الحقل.'
  };

  function messageFor(field) {
    const v = field.validity;
    if (v.valueMissing) return messages.valueMissing;
    if (v.typeMismatch) return field.type === 'email' ? messages.email : field.type === 'url' ? messages.url : messages.typeMismatch;
    if (v.badInput) return messages.number;
    if (v.rangeUnderflow) return `${messages.rangeUnderflow} أقل قيمة مسموحة: ${field.min}.`;
    if (v.rangeOverflow) return `${messages.rangeOverflow} أكبر قيمة مسموحة: ${field.max}.`;
    if (v.stepMismatch) return messages.stepMismatch;
    if (v.tooShort) return `${messages.tooShort} الحد الأدنى ${field.minLength} حرفًا.`;
    if (v.tooLong) return `${messages.tooLong} الحد الأقصى ${field.maxLength} حرفًا.`;
    if (v.patternMismatch) return messages.patternMismatch;
    return field.dataset.errorMessage || 'راجع هذه القيمة ثم حاول مرة أخرى.';
  }

  function errorNode(field) {
    const id = field.id || `dukkan-field-${Math.random().toString(36).slice(2, 9)}`;
    field.id = id;
    let node = document.getElementById(`${id}-error`);
    if (!node) {
      node = document.createElement('small');
      node.id = `${id}-error`;
      node.className = 'dukkan-field-error';
      node.setAttribute('role', 'alert');
      node.hidden = true;
      field.insertAdjacentElement('afterend', node);
    }
    return node;
  }

  function clearField(field) {
    field.setCustomValidity('');
    field.removeAttribute('aria-invalid');
    const node = document.getElementById(`${field.id}-error`);
    if (node) { node.hidden = true; node.textContent = ''; }
    field.classList.remove('dukkan-invalid');
  }

  function validateField(field) {
    if (!(field instanceof HTMLElement) || !('validity' in field) || field.disabled || field.type === 'hidden') return true;
    field.setCustomValidity('');
    if (field.validity.valid) { clearField(field); return true; }
    const message = messageFor(field);
    field.setCustomValidity(message);
    field.setAttribute('aria-invalid', 'true');
    field.classList.add('dukkan-invalid');
    const node = errorNode(field);
    node.textContent = message;
    node.hidden = false;
    const described = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    if (!described.includes(node.id)) field.setAttribute('aria-describedby', [...described, node.id].join(' '));
    return false;
  }

  document.addEventListener('input', event => {
    const field = event.target;
    if (field?.matches?.('input,select,textarea') && field.getAttribute('aria-invalid') === 'true') validateField(field);
  }, true);
  document.addEventListener('change', event => {
    const field = event.target;
    if (field?.matches?.('input,select,textarea') && field.getAttribute('aria-invalid') === 'true') validateField(field);
  }, true);
  document.addEventListener('invalid', event => validateField(event.target), true);
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const fields = [...form.querySelectorAll('input,select,textarea')];
    const invalid = fields.filter(field => !validateField(field));
    if (invalid.length) {
      event.preventDefault();
      event.stopImmediatePropagation();
      invalid[0].focus({ preventScroll: false });
      invalid[0].reportValidity();
      let summary = form.querySelector('.dukkan-form-error-summary');
      if (!summary) {
        summary = document.createElement('div');
        summary.className = 'dukkan-form-error-summary';
        summary.setAttribute('role', 'alert');
        summary.tabIndex = -1;
        form.prepend(summary);
      }
      summary.textContent = `لم يتم الحفظ: يوجد ${invalid.length} حقل يحتاج إلى تصحيح. راجع الرسائل أسفل الحقول المحددة.`;
      summary.focus();
    } else {
      const summary = form.querySelector('.dukkan-form-error-summary');
      if (summary) summary.remove();
    }
  }, true);

  // Small, consistent helper hints can be authored with data-help on any field.
  document.querySelectorAll('[data-help]').forEach(field => {
    if (field.dataset.helpMounted) return;
    field.dataset.helpMounted = '1';
    const hint = document.createElement('small');
    hint.className = 'dukkan-field-help';
    hint.textContent = field.dataset.help;
    hint.id = `${field.id || 'dukkan-help-' + Math.random().toString(36).slice(2, 8)}-help`;
    field.insertAdjacentElement('afterend', hint);
    const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    field.setAttribute('aria-describedby', [...ids, hint.id].join(' '));
  });
})();
