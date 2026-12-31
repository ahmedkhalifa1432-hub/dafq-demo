// نوافذ التأكيد والتنبيه بشكل الموقع بدل رسائل المتصفح (confirm / alert / prompt)
function open({ title, message = '', ok = 'تأكيد', cancel = 'إلغاء', danger = false, input = false }) {
  return new Promise((resolve) => {
    const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const field = input ? el('textarea', { rows: 2, maxLength: 300 }) : null;
    const yes = el('button', { type: 'button', className: danger ? 'btn-danger' : 'btn-primary', textContent: ok });
    const no = cancel ? el('button', { type: 'button', className: 'btn-small ghost', textContent: cancel }) : null;
    const d = el('dialog', { className: 'ask' },
      el('h3', { textContent: title }),
      ...(message ? [el('p', { textContent: message })] : []),
      ...(field ? [field] : []),
      el('div', { className: 'ask-acts' }, ...(no ? [no] : []), yes));
    d.dir = 'rtl';
    let done = false;
    const end = (v) => { if (done) return; done = true; d.close(); d.remove(); resolve(v); };
    yes.onclick = () => end(field ? field.value : true);
    if (no) no.onclick = () => end(field ? null : false);
    d.addEventListener('cancel', (e) => { e.preventDefault(); end(field ? null : false); });
    // Esc يقفل النافذة دي بس، مش النافذة اللي تحتها
    d.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(field ? null : false); } });
    document.body.append(d);
    d.showModal();
    (field || (danger && no) || yes).focus();
  });
}
export const ask = (title, message = '', ok = 'تأكيد', danger = false) => open({ title, message, ok, danger });
export const askDelete = (what) => open({ title: 'تأكيد الحذف', message: `هتحذف ${what} نهائياً، ومينفعش ترجّعه.`, ok: 'حذف', danger: true });
export const tell = (message, title = 'تنبيه') => open({ title, message, ok: 'حسناً', cancel: '' });
export const askText = (title, ok = 'تأكيد') => open({ title, ok, input: true });
