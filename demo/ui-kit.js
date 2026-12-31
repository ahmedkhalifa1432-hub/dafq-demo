// أدوات عرض مشتركة بين شاشات المخزون والمبيعات والمشتريات
export const short = (id) => '#' + String(id).slice(0, 6).toUpperCase();
export const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');
export const dmy = (d) => (d ? `${dm(d)}/${d.slice(0, 4)}` : '—');
export const sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
export const norm = (s) => String(s || '').toLowerCase();
export const piastres = (v) => Math.round(Number(v || 0) * 100);

export const chips = (name, list, value) => `<div class="fx-chips" data-chips="${name}">${list.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === value ? 'on' : ''}">${l}</button>`).join('')}</div>`;
export const onChips = (root, name, fn) => root.querySelectorAll(`[data-chips="${name}"] button`).forEach((b) => b.onclick = () => {
  b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  fn(b.dataset.v);
});
export const kpis = (items) => `<div class="kpis st-kpis">${items.map(([t, v, c, n = '']) => `<div class="kpi" style="--dc:${c}"><span>${t}</span><b>${v}</b><small>${n}</small></div>`).join('')}</div>`;
export const empty = (a, b = '', btn = '') => `<div class="st-empty"><b>${a}</b><small>${b}</small>${btn}</div>`;

// جدول على الكمبيوتر، وكروت على الموبايل. bodyId يتحط على جسم الجدول
export const both = (heads, rows, card, bodyId = '') => `<div class="rt-d"><div class="table-wrap fx-open"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.attr || ''}>${r.cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
    <div class="rt-m"${bodyId ? ` id="${bodyId}"` : ''}>${rows.map((r) => `<div class="fx-item"${r.attr || ''}>${card(r)}</div>`).join('')}</div>`;

// بحث يضيف أصنافاً للقايمة
export const findBox = (label, placeholder, attr = 'data-find') => `<div class="st-find">${label}<input ${attr} data-find type="search" placeholder="🔍 ${placeholder}" autocomplete="off" aria-label="${placeholder}"><div data-found hidden></div></div>`;
export const finder = (root, list, onPick, hx, text = (p) => `${p.name} ${p.sku || ''} ${p.barcode || ''}`, show = (p) => `${hx(p.name)} <small>${hx(p.sku || '')}</small>`) => {
  const input = root.querySelector('[data-find]'), box = root.querySelector('[data-found]');
  const open = () => {
    const q = norm(input.value.trim());
    const found = list.filter((p) => !q || norm(text(p)).includes(q)).slice(0, 8);
    box.innerHTML = found.map((p) => `<button type="button" data-pick="${p.id}">${show(p)}</button>`).join('') || '<small class="muted">مفيش نتيجة</small>';
    box.hidden = false;
    box.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { box.hidden = true; input.value = ''; onPick(b.dataset.pick); });
  };
  input.onfocus = open; input.oninput = open;
  input.onblur = () => setTimeout(() => { box.hidden = true; }, 200);
};

// مستند مطبوع بجدول وتوقيعات
export const printTable = (printDoc) => (title, meta, heads, rows, signs, foot = '') => printDoc({ title, sign: false },
  `<div class="st-meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>${foot}${signs.length ? `<div class="fx-sign">${signs.map((s) => `<span>${s}: ..............</span>`).join('')}</div>` : ''}`);
