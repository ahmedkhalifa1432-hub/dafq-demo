// «تقييم العملاء»: قايمة بالتقييم والبحث، وملف كل عميل، وزرار التحويل للشؤون القانونية
import { clientRating, ratingReason, GRADES } from './rating.js?v=05df65c7b266';
import { eligibleContracts, statusOf } from './legal.js?v=05df65c7b266';
import { toCSV } from './reports.js?v=05df65c7b266';

const COLOR = { excellent: '#12a866', good: '#0a7aef', late: '#e09a12', bad: '#d84343', new: '#94a3b8' };
export const badge = (g) => `<span class="rt-b rt-${g}">${GRADES[g]}</span>`;
const ring = (r) => `<div class="rt-ring" style="background:conic-gradient(${COLOR[r.grade]} ${r.onTime ?? 0}%,var(--line) 0)"><i>${r.onTime === null ? '—' : r.onTime + '%'}</i></div>`;

export function createRatingScreens(ctx) {
  const { viewEl, popup, tell, hx, todayStr, session } = ctx;
  const fmt = (v) => ctx.fmt(v).replace(/\.00$/, '');
  const days = (n) => `${n} ${n >= 3 && n <= 10 ? 'أيام' : 'يوم'}`;
  const times = (n) => (!n ? 'مفيش' : n === 1 ? 'مرة واحدة' : n === 2 ? 'مرتين' : `${n} ${n <= 10 ? 'مرات' : 'مرة'}`);
  const SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';

  async function load() {
    const [clients, contracts, installments, cases] = await Promise.all(['clients', 'contracts', 'installments', 'legalCases'].map((n) => ctx.repo.all(n)));
    const today = todayStr();
    const list = clients.map((c) => ({ c, r: clientRating({ clientId: c.id, contracts, installments, cases, today }) }))
      .filter((x) => contracts.some((k) => k.clientId === x.c.id && k.status !== 'cancelled'));
    const order = ['excellent', 'good', 'late', 'bad', 'new'];
    list.sort((a, b) => order.indexOf(a.r.grade) - order.indexOf(b.r.grade) || b.r.overdueAmount - a.r.overdueAmount);
    return { list, contracts, installments, cases, today };
  }

  let grade = 'all', query = '';
  async function renderList() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    let s;
    try { s = await load(); } catch { viewEl.innerHTML = '<div class="empty">مش قادر أحمّل البيانات</div>'; return; }
    viewEl.innerHTML = `<div class="rt-head"><h2>تقييم العملاء</h2><div class="no-print"><button type="button" class="btn-small ghost" id="rt-csv">تصدير Excel</button><button type="button" class="btn-small" id="rt-print">طباعة</button></div></div>
      <div class="rt-stats">${['excellent', 'good', 'late', 'bad'].map((g) => `<div class="rt-card"><b style="color:${COLOR[g]}">${s.list.filter((x) => x.r.grade === g).length}</b><span class="muted">${GRADES[g]}</span></div>`).join('')}</div>
      <label class="rt-search no-print">${SEARCH}<input id="rt-q" type="search" aria-label="بحث" placeholder="ابحث بالاسم أو رقم الهاتف..." value="${hx(query)}"></label>
      <div class="rt-chips no-print" id="rt-tabs">${[['all', 'الكل'], ...Object.entries(GRADES).filter(([k]) => k !== 'new')].map(([k, l]) => `<button type="button" data-g="${k}">${l}</button>`).join('')}</div>
      <div id="rt-list"></div>`;
    let shown = [];
    const draw = () => {
      shown = s.list.filter((x) => (grade === 'all' || x.r.grade === grade) && (!query || x.c.name.includes(query) || (x.c.phone || '').includes(query)));
      viewEl.querySelectorAll('#rt-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.g === grade));
      const none = '<div class="empty">مفيش عملاء مطابقين</div>';
      document.getElementById('rt-list').innerHTML = !shown.length ? none : `
        <div class="rt-m">${shown.map((x) => `<button type="button" class="rt-card rt-item" data-r="${x.c.id}">${ring(x.r)}<span class="rt-who"><b>${hx(x.c.name)}</b><small class="muted">متبقي ${fmt(x.r.remaining)} ج.م</small></span>${badge(x.r.grade)}<span class="rt-why">${ratingReason(x.r)}</span></button>`).join('')}</div>
        <div class="rt-d table-wrap"><table><thead><tr>${['العميل', 'التقييم', 'في الميعاد', 'متوسط التأخير', 'متأخر دلوقتي', 'المقدم', 'المتبقي'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${shown.map((x) => `<tr data-r="${x.c.id}" tabindex="0"><td><b>${hx(x.c.name)}</b></td><td>${badge(x.r.grade)}</td><td>${x.r.onTime === null ? '—' : x.r.onTime + '%'}</td><td>${x.r.avgDelay ? days(x.r.avgDelay) : x.r.counted ? 0 : '—'}</td><td>${x.r.overdueAmount ? fmt(x.r.overdueAmount) : '—'}</td><td>${x.r.downPct === null ? '—' : x.r.downPct + '%'}</td><td><b>${fmt(x.r.remaining)}</b></td></tr>`).join('')}</tbody></table></div>`;
      viewEl.querySelectorAll('[data-r]').forEach((el) => { el.onclick = () => profile(s, el.dataset.r); el.onkeydown = (e) => { if (e.key === 'Enter') el.click(); }; });
    };
    document.getElementById('rt-q').oninput = (e) => { query = e.target.value.trim(); draw(); };
    viewEl.querySelectorAll('#rt-tabs button').forEach((b) => b.onclick = () => { grade = b.dataset.g; draw(); });
    document.getElementById('rt-csv').onclick = () => {
      const csv = toCSV(shown, [{ label: 'العميل', get: (x) => x.c.name }, { label: 'الموبايل', get: (x) => x.c.phone || '' }, { label: 'التقييم', get: (x) => GRADES[x.r.grade] },
        { label: 'في الميعاد %', get: (x) => x.r.onTime ?? '' }, { label: 'متوسط التأخير', get: (x) => x.r.avgDelay }, { label: 'متأخر دلوقتي', get: (x) => fmt(x.r.overdueAmount) }, { label: 'المتبقي', get: (x) => fmt(x.r.remaining) }]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `dafq-rating-${todayStr()}.csv`; a.click();
    };
    document.getElementById('rt-print').onclick = () => ctx.print({ title: 'تقييم العملاء', sub: grade === 'all' ? '' : GRADES[grade] });
    draw();
  }

  async function profile(s, id) {
    const { c, r } = s.list.find((x) => x.c.id === id);
    const kv = (a, b) => `<div class="pf-row"><span class="muted">${a}</span><b>${b}</b></div>`;
    // سجل التأجيل بيقراه المدير بس؛ التأجيل هو السجل اللي من غير kind
    const postponed = session.isAdmin ? (await ctx.repo.all('reschedules').catch(() => [])).filter((x) => !x.kind && s.contracts.some((k) => k.id === x.contractId && k.clientId === id)).length : null;
    const phone = String(c.phone || '').replace(/[^\d+]/g, '');
    viewEl.innerHTML = `<div class="rt-page"><div class="rt-head"><h2>${hx(c.name)}</h2><button type="button" class="rt-back" data-back>رجوع</button></div>
      <section class="rt-card rt-top">${ring(r)}<span>${badge(r.grade)}<small class="muted">نسبة السداد في الميعاد</small></span></section>
      <section class="rt-card"><h3>ليه التقييم ده؟</h3>${kv('أقساط اتأخرت', `${r.lateCount} من ${r.counted}`)}${kv('متوسط التأخير', days(r.avgDelay))}${kv('أطول تأخير', days(r.maxDelay))}${kv('متأخر عليه دلوقتي', r.overdueAmount ? `<span class="rt-red">${fmt(r.overdueAmount)} ج.م</span>` : 'مفيش')}</section>
      ${r.last12.length ? `<section class="rt-card"><h3>آخر ${r.last12.length} قسط</h3><div class="rt-dots">${r.last12.map((x) => `<i class="rt-dot-${x}"></i>`).join('')}</div><small class="muted">أخضر في الميعاد · برتقالي متأخر · أحمر أكتر من 30 يوم</small></section>` : ''}
      <section class="rt-card"><h3>الدفع والتاريخ</h3>${kv('متوسط المقدم', r.downPct === null ? '—' : r.downPct + '% من السعر')}${kv('دفع قبل الميعاد', times(r.early))}${kv('عقود خلصها', r.finished)}${postponed === null ? '' : kv('مرات تأجيل الأقساط', postponed)}${kv('قضايا قانونية', s.cases.filter((x) => statusOf(x) !== 'closed' && s.contracts.some((k) => k.id === x.contractId && k.clientId === id)).length || 'مفيش')}</section>
      <div class="rt-acts">${phone ? `<a class="btn-primary" href="tel:${phone}">اتصال</a>` : ''}<button type="button" class="btn-small ghost" data-st>كشف الحساب</button>${legalButton(s, c, r)}</div></div>`;
    viewEl.querySelector('[data-back]').onclick = renderList;
    viewEl.querySelector('[data-st]').onclick = () => ctx.openStatement(id);
    bindLegal(viewEl, s, c);
    window.scrollTo(0, 0);
  }

  // يظهر لو عليه متأخر أو ملف مفتوح، ولمن له الشؤون القانونية، ولعملائه بس
  function legalButton(s, c, r) {
    if (!ctx.canLegal() || c.mine === false || (!r.overdueAmount && !r.openCase)) return '';
    return `<button type="button" class="btn-small ghost rt-legal" data-legal>${r.openCase ? 'عرض الملف القانوني' : 'تحويل للشؤون القانونية'}</button>`;
  }
  function bindLegal(root, s, c) {
    const b = root.querySelector('[data-legal]');
    if (!b) return;
    b.onclick = () => {
      const mine = s.contracts.filter((k) => k.clientId === c.id);
      const open = s.cases.find((x) => statusOf(x) !== 'closed' && mine.some((k) => k.id === x.contractId));
      if (open) return ctx.openLegal(open.contractId);
      const late = eligibleContracts(mine, s.installments, s.cases, s.today).filter((x) => x.summary.overdueCount > 0);
      if (!late.length) return tell('مفيش عقد متأخر يتفتح له ملف.');
      if (late.length === 1) return ctx.openLegal(late[0].contract.id);
      const m = popup('أنهي عقد؟', late.map((x) => `<button type="button" class="btn-small ghost" data-k="${x.contract.id}">#${x.contract.id.slice(0, 6).toUpperCase()} · ${hx(x.contract.device || '')} · متأخر ${x.summary.overdueCount}</button>`).join(''));
      m.querySelectorAll('[data-k]').forEach((el) => el.onclick = () => { m.remove(); ctx.openLegal(el.dataset.k); });
    };
  }

  // تنبيه في العقد الجديد زي التصور. مش بيمنع
  async function contractWarning(box, clientId) {
    box.innerHTML = '';
    if (!clientId) return;
    const s = await load(), x = s.list.find((y) => y.c.id === clientId);
    if (box.dataset.client !== clientId || !x || !['late', 'bad'].includes(x.r.grade)) return;
    const { r } = x;
    const cfg = (await ctx.repo.doc('settings', 'rating').catch(() => null))?.data() || {};
    const down = (r.grade === 'bad' ? cfg.downBad : cfg.downLate) ?? 25;
    const why = r.lateCount ? `${r.lateCount} أقساط متأخرة من ${r.counted}${r.overdueAmount ? `، ومتأخر عليه دلوقتي <span class="nw">${fmt(r.overdueAmount)} ج.م</span>` : ''}` : ratingReason(r);
    box.innerHTML = `<div class="rt-warn rt-warn-${r.grade}" role="alert"><b>⚠ العميل ده ${r.grade === 'bad' ? 'متعثر' : 'بيتأخر'}</b><span>${why}</span><button type="button" data-show>عرض التقييم</button></div>
      ${down && (r.downPct === null || r.downPct < down) ? `<div class="rt-card rt-suggest"><div class="pf-row"><span class="muted">المقدم المقترح</span><b>${down}%${r.downPct === null ? '' : ` بدل ${r.downPct}%`}</b></div></div>` : ''}
      <p class="muted rt-note">التنبيه مش بيمنع العقد، القرار ليك</p>`;
    // في نافذة عشان بيانات العقد اللي بتتكتب ما تضيعش
    box.querySelector('[data-show]').onclick = () => popup(hx(x.c.name), `<div class="rt-card rt-top">${ring(r)}<span>${badge(r.grade)}<small class="muted">نسبة السداد في الميعاد</small></span></div><p>${ratingReason(r)}</p>`);
  }

  return { renderList, contractWarning, load, legalButton, bindLegal };
}
