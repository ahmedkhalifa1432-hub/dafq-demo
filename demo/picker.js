// اختيار العميل ببحث: الـselect الأصلي بيفضل هو صاحب القيمة، وفوقه خانة بحث وقايمة نتايج
const MATCH = 'select#f-clientId, select#adv-client, select#sr-contract, select[data-pick]';
const norm = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');

function enhance(sel) {
  sel.dataset.picked = '1';
  const box = document.createElement('div'); box.className = 'pk';
  const input = document.createElement('input'); input.className = 'pk-in'; input.autocomplete = 'off';
  input.placeholder = sel.id === 'sr-contract' ? 'ابحث باسم العميل أو المنتج' : 'ابحث بالاسم أو الموبايل أو الرقم القومي';
  const list = document.createElement('div'); list.className = 'pk-list'; list.hidden = true;
  box.append(input, list); sel.after(box); sel.classList.add('pk-native'); sel.tabIndex = -1;
  const sync = () => { if (document.activeElement !== input) input.value = sel.value ? sel.selectedOptions[0]?.textContent || '' : ''; };
  const draw = (q) => {
    const k = norm(q);
    const found = [...sel.options].filter((o) => o.value && (!k || norm(o.textContent + ' ' + (o.dataset.search || '')).includes(k)));
    list.replaceChildren(...found.slice(0, 30).map((o) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = o.textContent; b.dataset.v = o.value;
      return b;
    }));
    if (!found.length) list.textContent = 'مفيش نتيجة';
    list.hidden = false;
  };
  input.addEventListener('focus', () => { input.select(); draw(''); });
  input.addEventListener('input', (e) => { e.stopPropagation(); draw(input.value); });
  input.addEventListener('blur', () => { list.hidden = true; sync(); });
  list.addEventListener('mousedown', (e) => e.preventDefault());
  list.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const v = e.target.dataset.v;
    if (!v) return;
    sel.value = v; input.blur();
    sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
  });
  sel.addEventListener('change', sync);
  new MutationObserver(() => queueMicrotask(sync)).observe(sel, { childList: true });
  sync();
}

const scan = () => document.querySelectorAll(MATCH).forEach((s) => { if (!s.dataset.picked) enhance(s); });
new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
scan();
