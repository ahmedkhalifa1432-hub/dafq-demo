// «متابعة الزيارات» وإضافات «أداء المناديب»
import { followUp, realPayments, PERIODS } from './visits.js?v=311f7f0b9a73';
import { RESULTS, REASONS } from './rating.js?v=311f7f0b9a73';
import { toCSV } from './reports.js?v=311f7f0b9a73';

const TONE = { paid: 'excellent', promise: 'late', refused: 'bad', absent: 'good', other: 'good' };
const map = (v) => `<a target="_blank" rel="noopener" href="https://maps.google.com/?q=${Number(v.lat)},${Number(v.lng)}">المكان</a>`;
const place = (v) => (v.lat === null || v.lat === undefined ? '<span class="muted">من غير موقع</span>' : map(v));
const dm = (s) => `${Number(s.slice(8))}/${Number(s.slice(5, 7))}`;
const weekday = (s) => new Intl.DateTimeFormat('ar-EG', { weekday: 'long', timeZone: 'UTC' }).format(new Date(s + 'T00:00:00Z'));
const clock = (iso) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso)).replace(/\s?AM/, ' ص').replace(/\s?PM/, ' م');
const tiles = (list) => `<div class="rt-stats">${list.map(([t, v, c]) => `<div class="rt-card"><b${c ? ` style="color:${c}"` : ''}>${v}</b><span class="muted">${t}</span></div>`).join('')}</div>`;

export function createVisitScreens(ctx) {
  const { viewEl, hx, todayStr } = ctx;
  const fmt = (v) => ctx.fmt(v).replace(/\.00$/, '');
  let period = 'week', rep = '', tab = 'promises';

  async function renderFollow() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    let d;
    try { d = await Promise.all(['visits', 'payments', 'contracts', 'installments', 'clients', 'users', 'reversals'].map((n) => ctx.repo.all(n))); }
    catch { viewEl.innerHTML = '<div class="empty">مش قادر أحمّل البيانات</div>'; return; }
    const [visits, payments, contracts, installments, clients, users, reversals] = d;
    const today = todayStr(), name = new Map(clients.map((c) => [c.id, c.name])), who = new Map(users.map((u) => [u.id, u.name || u.email || 'موظف']));
    const real = realPayments(payments, contracts, new Set(reversals.map((r) => r.id)));
    const reps = users.filter((u) => u.role !== 'admin' || visits.some((v) => v.by === u.id));
    const client = (v) => hx(name.get(v.clientId) || '—'), by = (v) => hx(who.get(v.by) || 'مستخدم');
    const state = (p, long) => (p.state === 'broken' ? '<span class="rt-b rt-bad">وعد فات</span>' : p.state === 'today' ? '<span class="rt-b rt-late">النهارده</span>' : `<span class="rt-b rt-good">${weekday(p.promiseDate)}${long ? ' ' + dm(p.promiseDate) : ''}</span>`);
    const result = (v) => `<span class="rt-b rt-${TONE[v.result]}">${RESULTS[v.result]}</span>`;
    let r;
    const draw = () => {
      r = followUp({ visits, payments: real, contracts, installments, today, period, rep });
      const none = (t) => `<div class="empty">${t}</div>`;
      const table = (title, heads, rows, empty) => `<section class="rt-card"><h3>${title}</h3><div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((x) => `<tr>${x.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${heads.length}" class="muted">${empty}</td></tr>`}</tbody></table></div></section>`;
      document.getElementById('vf-body').innerHTML = `${tiles([['زيارة', r.stats.visits], ['وعد', r.stats.promises, '#a66a00'], ['دفعوا', r.stats.paid, '#0d8a55'], ['وعد فات', r.stats.broken, '#c62f2f']])}
        <div class="rt-m"><div class="rt-chips" id="vf-tabs"><button type="button" data-t="promises" class="${tab === 'promises' ? 'on' : ''}">وعود الدفع</button><button type="button" data-t="log" class="${tab === 'log' ? 'on' : ''}">سجل الزيارات</button></div>
          ${tab === 'promises' ? r.promises.map((p) => `<section class="rt-card vf-card"><div class="ro-head"><b>${client(p)}</b>${state(p, true)}</div><div class="ro-money">${fmt(p.amount)} ج.م</div>
              <div class="rt-why">${p.note ? `«${hx(p.note)}»` : 'من غير ملاحظة'}${p.state === 'broken' ? ` · كان ميعاده ${dm(p.promiseDate)}` : ''}</div><small class="muted">المندوب: ${by(p)} · زاره ${dm(p.date)}</small></section>`).join('') || none('مفيش وعود في الفترة دي')
            : r.log.map((v) => `<section class="rt-card vf-card"><div class="ro-head"><b>${client(v)}</b>${result(v)}</div>${v.reason ? `<div>السبب: <b>${REASONS[v.reason]}</b></div>` : ''}${v.note ? `<div class="rt-why">${hx(v.note)}</div>` : ''}
              <div class="ro-head"><small class="muted">${by(v)} · ${dm(v.date)} · ${clock(v.madeAt)}</small>${place(v)}</div></section>`).join('') || none('مفيش زيارات في الفترة دي')}</div>
        <div class="rt-d">${table('وعود الدفع', ['العميل', 'الحالة', 'المطلوب', 'ميعاد الوعد', 'كلام العميل', 'المندوب', 'تاريخ الزيارة'],
            r.promises.map((p) => [`<b>${client(p)}</b>`, state(p, false), `<b>${fmt(p.amount)}</b>`, dm(p.promiseDate), hx(p.note) || '—', by(p), dm(p.date)]), 'مفيش وعود في الفترة دي')}
          ${table('سجل الزيارات', ['العميل', 'النتيجة', 'السبب', 'الملاحظة', 'المندوب', 'الوقت', ''],
            r.log.map((v) => [`<b>${client(v)}</b>`, result(v), v.reason ? REASONS[v.reason] : '—', hx(v.note) || '—', by(v), `${dm(v.date)} · ${clock(v.madeAt)}`, place(v)]), 'مفيش زيارات في الفترة دي')}</div>`;
      viewEl.querySelectorAll('#vf-period button').forEach((b) => b.classList.toggle('on', b.dataset.p === period));
      viewEl.querySelectorAll('#vf-tabs button').forEach((b) => b.onclick = () => { tab = b.dataset.t; draw(); });
    };
    viewEl.innerHTML = `<div class="rt-head"><h2>متابعة الزيارات</h2><div class="no-print"><button type="button" class="btn-small ghost" id="vf-csv">تصدير Excel</button><button type="button" class="btn-small rt-primary" id="vf-print">طباعة</button></div></div>
      <div class="vf-bar no-print"><div class="rt-chips" id="vf-period">${Object.entries(PERIODS).map(([k, [t]]) => `<button type="button" data-p="${k}">${t}</button>`).join('')}</div>
        <label class="vf-sel">المندوب:<select id="vf-rep"><option value="">كل المندوبين</option>${reps.map((u) => `<option value="${u.id}" ${u.id === rep ? 'selected' : ''}>${hx(u.name || u.email || 'موظف')}</option>`).join('')}</select></label></div>
      <div id="vf-body"></div>`;
    viewEl.querySelectorAll('#vf-period button').forEach((b) => b.onclick = () => { period = b.dataset.p; draw(); });
    document.getElementById('vf-rep').onchange = (e) => { rep = e.target.value; draw(); };
    document.getElementById('vf-print').onclick = () => ctx.print({ title: 'متابعة الزيارات', sub: PERIODS[period][0] });
    document.getElementById('vf-csv').onclick = () => {
      const csv = toCSV(r.log, [{ label: 'العميل', get: (v) => name.get(v.clientId) || '' }, { label: 'النتيجة', get: (v) => RESULTS[v.result] }, { label: 'السبب', get: (v) => REASONS[v.reason] || '' },
        { label: 'ميعاد الوعد', get: (v) => v.promiseDate }, { label: 'الملاحظة', get: (v) => v.note }, { label: 'المندوب', get: (v) => who.get(v.by) || '' }, { label: 'التاريخ', get: (v) => v.date }, { label: 'الوقت', get: (v) => clock(v.madeAt) }]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `dafq-visits-${today}.csv`; a.click();
    };
    draw();
  }

  return { renderFollow };
}
