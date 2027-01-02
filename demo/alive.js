// حيوية الواجهة: أيقونات القائمة، القائمة الطائرة، ألوان الكروت، عد الأرقام، والنبض. عرض فقط، من غير أي لمس للبيانات
import { ICONS } from './page-head.js?v=05df65c7b266';

const nav = document.getElementById('nav');
const view = document.getElementById('view');
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const svg = (d, cls) => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const KID = ['#22c55e', '#38bdf8', '#2dd4bf', '#818cf8', '#fbbf24', '#f472b6', '#fb923c', '#a78bfa', '#34d399'];
const CARD = ['#3b82f6', '#22c55e', '#f43f5e', '#f59e0b', '#8b5cf6', '#06b6d4', '#10b981', '#3b82f6', '#14b8a6', '#f97316', '#ef4444', '#6366f1'];

// ===== القائمة =====
nav.querySelectorAll('.sub-wrap').forEach((w) => w.querySelectorAll('.nav-btn.child').forEach((b, i) => {
  b.style.setProperty('--kc', KID[i % KID.length]);
  b.insertAdjacentHTML('afterbegin', svg(ICONS[b.dataset.key] || '', 'kic'));
}));

let fly = null;
const closeFly = () => { fly?.remove(); fly = null; };
const narrow = () => document.body.classList.contains('side-collapsed') && matchMedia('(min-width: 861px)').matches;
function openFly(head) {
  const wrap = nav.querySelector(`.sub-wrap[data-group="${head.dataset.key}"]`);
  const same = fly?.dataset.group === head.dataset.key;
  closeFly();
  if (same || !wrap) return;
  fly = document.createElement('div');
  fly.className = 'fly'; fly.dataset.group = head.dataset.key;
  fly.append(Object.assign(document.createElement('b'), { textContent: head.querySelector('.lbl > span:last-child').textContent }));
  wrap.querySelectorAll('.nav-btn.child').forEach((c) => {
    if (c.style.display === 'none') return;
    const item = c.cloneNode(true);
    item.removeAttribute('data-key');
    item.onclick = () => { closeFly(); c.click(); };
    fly.append(item);
  });
  document.body.append(fly);
  const r = head.getBoundingClientRect(), a = head.closest('aside').getBoundingClientRect();
  fly.style.right = `${innerWidth - a.left + 6}px`;
  fly.style.top = `${Math.max(8, Math.min(r.top, innerHeight - fly.offsetHeight - 8))}px`;
}
// قبل معالج القائمة الأصلي: وهي مقفولة الضغط على القسم يفتح القائمة الصغيرة
nav.addEventListener('click', (e) => {
  const head = e.target.closest('.nav-btn.group');
  if (head && narrow()) { e.stopImmediatePropagation(); e.preventDefault(); openFly(head); } else closeFly();
}, true);
document.addEventListener('click', (e) => { if (fly && !e.target.closest('.fly, #nav')) closeFly(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFly(); });
document.getElementById('side-toggle')?.addEventListener('click', closeFly);

// ===== المحتوى =====
function countUp(el) {
  const node = el.firstChild;
  if (el.childNodes.length !== 1 || node.nodeType !== 3) return;
  const full = node.data, m = full.match(/\d[\d,]*(\.\d+)?/);
  if (!m) return;
  const end = Number(m[0].replace(/,/g, ''));
  if (!end || still()) return;
  const dec = m[1] ? m[1].length - 1 : 0, start = performance.now();
  const nf = new Intl.NumberFormat('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: m[0].includes(',') });
  let last = full;
  const step = (now) => {
    if (node.data !== last) return; // الشاشة حدّثت الرقم بنفسها: منلمسوش
    const t = Math.min(1, (now - start) / 700);
    last = t === 1 ? full : full.replace(m[0], nf.format(end * (1 - (1 - t) ** 3)));
    node.data = last;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const nonZero = (el) => /[1-9]/.test(el?.textContent || '');

function emptyAction(box) {
  const main = view.querySelector('.page-head .btn-primary');
  if (!main || box.querySelector('button')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn-primary empty-act'; b.textContent = main.textContent;
  b.onclick = () => main.click();
  box.append(b);
}

let waiting = false;
function enliven() {
  waiting = false;
  view.querySelectorAll('.dcard').forEach((c, i) => {
    if (c.dataset.alive) return;
    c.dataset.alive = 1;
    c.style.setProperty('--dc', CARD[i % CARD.length]);
  });
  view.querySelectorAll('.dcard > b, .dcard .dval, .kpi > b, .lg-stat > b').forEach((b) => {
    if (b.dataset.alive) return;
    b.dataset.alive = 1;
    countUp(b);
  });
  // النبض: للمتأخرات والمستحق النهارده، ولما يكون فيه مبلغ فعلاً بس
  view.querySelectorAll('.dcard.bad, .dcard.hi, .kpi.bad').forEach((c) => {
    const value = c.querySelector('.dval, :scope > b');
    const urgent = /متأخر|متعثر|غرام|واجب|تحت حد/.test(c.querySelector('span')?.textContent || '');
    c.classList.toggle('pulse', urgent && nonZero(value));
  });
  if (view.querySelector('.hero')) document.body.classList.toggle('has-due', !!view.querySelector('.dcard.pulse'));
  view.querySelectorAll(':scope > .empty').forEach(emptyAction);
  view.querySelectorAll('small, .muted').forEach((m) => m.classList.toggle('okmsg', m.textContent.includes('✓') && !m.closest('table')));
}
new MutationObserver(() => { if (!waiting) { waiting = true; queueMicrotask(enliven); } }).observe(view, { childList: true, subtree: true, characterData: true });
enliven();
