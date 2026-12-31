// صفحات التقارير: صفحة لكل تقرير، على الكمبيوتر جداول وعلى الموبايل قوايم
import { periodReport, toCSV } from './reports.js?v=59c9e3ff3901';
import { BUCKETS, aging, efficiency, forecast, topClients, repPerformance, dayClosing, commissionDue, productProfit } from './analytics.js?v=59c9e3ff3901';
import { repExtras, realPayments, prevMonth, change } from './visits.js?v=59c9e3ff3901';
import { balance } from './stock.js?v=59c9e3ff3901';
import { pageHead } from './page-head.js?v=59c9e3ff3901';

export const REPORTS = [
  ['reports.main', '📊', 'ملخص الفترة', 'بعت وحصّلت وصرفت كام', '#60a5fa'],
  ['reports.aging', '⏰', 'المتأخرات', 'مين متأخر وقد إيه', '#fb7185'],
  ['reports.forecast', '📈', 'التحصيل المتوقع', 'اللي جاي في 6 شهور', '#34d399'],
  ['reports.clients', '⭐', 'أفضل العملاء', 'أكتر ناس بتتعامل معاك', '#fbbf24'],
  ['reports.reps', '🧑‍💼', 'أداء المناديب', 'مين حصّل وعمولته', '#a78bfa'],
  ['reports.closing', '🌙', 'تقفيلة اليوم', 'مين يسلّم كام', '#38bdf8'],
  ['reports.profit', '📦', 'ربح المنتجات', 'كل صنف كسب كام', '#2dd4bf'],
  ['reports.exports', '⬇', 'تصديراتي', 'Excel ونسخة احتياطية واستيراد', '#94a3b8'],
];

const RED = '#fb7185', GREEN = '#34d399', BLUE = '#60a5fa', VIOLET = '#a78bfa', AMBER = '#fbbf24';
const monthName = (m, year = true) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
const shift = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastOfMonth = (m) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
const pct = (v) => v == null ? '—' : Math.round(v * 100) + '%';
const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); };

// فترات الملخص: الحالية والفترة اللي قبلها للمقارنة
export function periodRange(kind, today) {
  const m = today.slice(0, 7), prev = prevMonth(m), y = Number(today.slice(0, 4));
  if (kind === 'today') return { from: today, to: today, before: [shift(today, -1), shift(today, -1)], than: 'امبارح' };
  if (kind === 'month') return { from: m + '-01', to: today, before: [prev + '-01', lastOfMonth(prev)], than: monthName(prev, false) };
  if (kind === 'last') { const p2 = prevMonth(prev); return { from: prev + '-01', to: lastOfMonth(prev), before: [p2 + '-01', lastOfMonth(p2)], than: monthName(p2, false) }; }
  return { from: `${y}-01-01`, to: today, before: [`${y - 1}-01-01`, `${y - 1}-12-31`], than: String(y - 1) };
}

export function createReports(ctx) {
  const { viewEl, fmt, hx, todayStr, repo, ops, popup, session } = ctx;
  let per = 'month', repMonth = '', closeDay = '', seq = 0;

  const get = (n) => repo.all(n);
  const money = (v) => `${fmt(v)} ج.م`;
  const kpis = (items) => `<div class="kpis rp-kpis">${items.map(([t, v, c, note = '']) => `<div class="kpi" style="--dc:${c}"><span>${t}</span><b>${v}</b>${note}</div>`).join('')}</div>`;
  const note = (text, color = '') => `<small class="rp-note"${color ? ` style="color:${color}"` : ''}>${text}</small>`;
  const card = (title, body) => `<section class="dpanel rp-card"><h3>${title}</h3>${body}</section>`;
  const empty = (icon, a, b = '') => `<div class="rp-empty"><i>${icon}</i><b>${a}</b>${b}</div>`;
  const line = (a, b, color = '') => `<div class="rp-ln"><span>${a}</span><b${color ? ` style="color:${color}"` : ''}>${b}</b></div>`;
  const track = (p, color) => `<div class="rp-tk"><i style="width:${Math.max(0, Math.min(100, p))}%;background:${color}"></i></div>`;
  // جدول على الكمبيوتر، وعلى الموبايل سطر لكل صف: الاسم والرقم المهم فوق والباقي تحته
  const grid = (heads, rows, main, none) => {
    if (!rows.length) return none;
    const table = `<div class="rt-d"><div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
    const list = `<div class="rt-m">${rows.map((r) => `<div class="rp-row"><div><b>${r[0]}</b><b>${r[main]}</b></div><small>${r.map((c, i) => (i && i !== main ? `${heads[i]}: ${c}` : '')).filter(Boolean).join(' · ')}</small></div>`).join('')}</div>`;
    return table + list;
  };
  const head = (title, sub, acts = '', back = true) => `${back ? '<button type="button" class="rp-back no-print" data-rp="reports.main">› رجوع للتقارير</button>' : ''}${pageHead(title, sub, acts)}`;
  const printBtn = '<button type="button" class="btn-small ghost" id="an-print">طباعة / PDF</button>';
  const wire = (info) => {
    viewEl.querySelectorAll('[data-rp]').forEach((b) => b.onclick = () => ctx.open(b.dataset.rp));
    const p = document.getElementById('an-print');
    if (p && info) p.onclick = () => ctx.printSheet(info);
  };
  const loading = () => { viewEl.innerHTML = '<p class="muted">جاري الحساب...</p>'; return ++seq; };
  const contractsData = async () => {
    const { contracts, installments } = await ctx.loadAll();
    return { contracts: [...contracts.values()], installments };
  };
  // الشاشة اتغيرت أثناء التحميل: منرسمش فوقها
  const stale = (n) => n !== seq || !String(document.body.dataset.page).startsWith('reports.');

  async function period() {
    const n = loading(), today = todayStr();
    const [contracts, payments, purchases, expenses, advances, returns, reversals, cashSales, discounts] = await Promise.all(
      ['contracts', 'payments', 'purchases', 'expenses', 'advances', 'salesReturns', 'reversals', 'cashSales', 'discounts'].map(get));
    if (stale(n)) return;
    // الموظف مبيقراش المرتجعات ولا سجل الإلغاء: العقود الملغاة بتتشال من مبيعاته على طول
    const boss = session.isAdmin;
    const src = { contracts: boss ? contracts : contracts.filter((c) => c.status !== 'cancelled'), payments, purchases, expenses, advances, returns, reversals, cashSales, discounts };
    const thisMonth = today.slice(0, 7);
    viewEl.innerHTML = `
      ${head('ملخص الفترة', 'بعت وحصّلت وصرفت كام', '<button type="button" class="btn-small ghost" id="rp-csv">تصدير CSV</button><button type="button" class="btn-small ghost" id="rp-pdf">طباعة / PDF</button>', false)}
      <div class="rp-chips no-print">${[['today', 'النهارده'], ['month', monthName(thisMonth)], ['last', 'الشهر اللي فات'], ['year', 'السنة'], ['custom', 'من – إلى']].map(([k, t]) => `<button type="button" data-per="${k}">${t}</button>`).join('')}</div>
      <div class="dpanel rp-range no-print" hidden><label>من <input id="rp-from" type="date" value="${thisMonth}-01"></label><label>إلى <input id="rp-to" type="date" value="${today}"></label><button class="btn-primary" id="rp-run" type="button">عرض</button></div>
      <div id="rp-out"></div>
      <h3 class="sec">كل التقارير</h3>
      <div class="rp-tiles">${REPORTS.slice(1).filter(([key]) => ctx.canOpen(key)).map(([key, icon, t, d, c]) => `<button type="button" class="rp-tile" data-rp="${key}"><i style="color:${c};background:${c}26">${icon}</i><span><b>${t}</b><small>${d}</small></span><em>‹</em></button>`).join('')}</div>`;
    let last = null;
    const chart = card('المبيعات والتحصيل · 6 شهور', sixMonths(src, thisMonth));
    const out = document.getElementById('rp-out');
    const show = (from, to, before, than) => {
      if (!from || !to || from > to) { last = null; out.innerHTML = '<div class="rp-bad">لو «من» بعد «إلى»: اختار فترة صحيحة</div>'; return; }
      last = periodReport(src, from, to);
      const old = before ? periodReport(src, ...before) : null;
      // الزيادة في المبيعات والتحصيل كويسة، وفي المشتريات والمصروفات العكس
      const vs = (key, goodUp, label) => {
        const p = old ? change(last[key], old[key]) : null;
        if (p === null) return '';
        return note(`${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%${label ? ` عن ${than}` : ''}`, (p >= 0) === goodUp ? GREEN : RED);
      };
      if (!boss) {
        out.innerHTML = kpis([['المبيعات', money(last.netSales), BLUE, vs('netSales', true, true)], ['المحصّل', money(last.collected), GREEN, vs('collected', true)]])
          + `<div class="rp-two rp-sum">${chart}${card('المبيعات', line('عدد العقود', last.salesCount) + line('قيمة العقود', fmt(last.salesValue), BLUE) + '<small class="muted">من غير خصم المرتجعات، دي بتظهر للمدير.</small>')}</div>`;
        return;
      }
      out.innerHTML = kpis([['صافي المبيعات', money(last.netSales), BLUE, vs('netSales', true, true)], ['المحصّل', money(last.collected), GREEN, vs('collected', true)],
        ['المشتريات', money(last.purchases), VIOLET, vs('purchases', false)], ['المصروفات', money(last.expenses), RED, vs('expenses', false)]])
        + `<div class="rp-two rp-sum">${chart}${card('صافي المبيعات جه إزاي', line(`قيمة المبيعات · ${last.salesCount} عقد`, fmt(last.salesValue)) + line('+ مبيعات الكاش (بعد المرتجع)', fmt(last.cashSales), GREEN)
          + line('− المرتجعات', fmt(last.returns), RED) + line('− قيمة العقود الملغاة', fmt(last.cancelled), RED) + line('<b>= صافي المبيعات</b>', fmt(last.netSales), BLUE)
          + line('فوايد عقود الفترة (مش داخلة في الصافي)', fmt(last.interest), AMBER))}</div>`;
    };
    const choose = (kind) => {
      per = kind;
      viewEl.querySelectorAll('[data-per]').forEach((b) => b.classList.toggle('on', b.dataset.per === kind));
      viewEl.querySelector('.rp-range').hidden = kind !== 'custom';
      if (kind === 'custom') { show(document.getElementById('rp-from').value, document.getElementById('rp-to').value); return; }
      const range = periodRange(kind, today);
      show(range.from, range.to, range.before, range.than);
    };
    viewEl.querySelectorAll('[data-per]').forEach((b) => b.onclick = () => choose(b.dataset.per));
    document.getElementById('rp-run').onclick = () => show(document.getElementById('rp-from').value, document.getElementById('rp-to').value);
    document.getElementById('rp-pdf').onclick = () => { if (last) ctx.printDoc({ title: 'تقرير الفترة', sub: `من ${last.from} إلى ${last.to}` }, periodPaper(last, boss)); };
    document.getElementById('rp-csv').onclick = () => {
      if (!last) return;
      download(`dafq-report-${last.from}-${last.to}.csv`, toCSV([last], (boss ? [
        { label: 'من', get: (r) => r.from }, { label: 'إلى', get: (r) => r.to },
        { label: 'عدد العقود', get: (r) => r.salesCount }, { label: 'قيمة المبيعات', get: (r) => fmt(r.salesValue) },
        { label: 'مبيعات الكاش', get: (r) => fmt(r.cashSales) }, { label: 'المرتجعات', get: (r) => fmt(r.returns) }, { label: 'قيمة العقود الملغاة', get: (r) => fmt(r.cancelled) }, { label: 'صافي المبيعات', get: (r) => fmt(r.netSales) },
        { label: 'الفوائد', get: (r) => fmt(r.interest) }, { label: 'المحصّل', get: (r) => fmt(r.collected) },
        { label: 'المشتريات', get: (r) => fmt(r.purchases) }, { label: 'المصروفات', get: (r) => fmt(r.expenses) },
      ] : [{ label: 'من', get: (r) => r.from }, { label: 'إلى', get: (r) => r.to }, { label: 'عدد العقود', get: (r) => r.salesCount }, { label: 'المبيعات', get: (r) => fmt(r.netSales) }, { label: 'المحصّل', get: (r) => fmt(r.collected) }])));
    };
    wire();
    choose(per);
  }

  function periodPaper(r, boss) {
    const table = (title, rows) => `<h3 class="pr-h">${title}</h3><table class="pr-kv"><tbody>${rows.map(([a, b]) => `<tr><th>${a}</th><td><b>${b}</b></td></tr>`).join('')}</tbody></table>`;
    if (!boss) return table('المبيعات', [['عدد العقود', r.salesCount], ['المبيعات', fmt(r.netSales)]]) + table('التحصيل', [['المحصّل', fmt(r.collected)]]);
    return table('المبيعات', [['عدد العقود', r.salesCount], ['قيمة المبيعات', fmt(r.salesValue)], ['مبيعات الكاش', fmt(r.cashSales)], ['المرتجعات', fmt(r.returns)], ['قيمة العقود الملغاة', fmt(r.cancelled)], ['صافي المبيعات', fmt(r.netSales)]])
      + table('التحصيل', [['الفوايد', fmt(r.interest)], ['المحصّل', fmt(r.collected)]])
      + table('المشتريات والمصروفات', [['المشتريات', fmt(r.purchases)], ['المصروفات', fmt(r.expenses)]]);
  }

  function sixMonths(src, month) {
    const months = [month];
    while (months.length < 6) months.unshift(prevMonth(months[0]));
    const data = months.map((m) => ({ m, r: periodReport(src, m + '-01', lastOfMonth(m)) }));
    const max = Math.max(1, ...data.map((d) => Math.max(d.r.netSales, d.r.collected)));
    const bar = (v, c, t) => `<i style="height:${Math.max(1, Math.round((Math.max(0, v) * 100) / max))}%;background:${c}" title="${t}: ${fmt(v)}"></i>`;
    return `<small class="rp-legend"><span style="color:${BLUE}">■ صافي المبيعات</span> · <span style="color:${GREEN}">■ المحصّل</span></small>
      <div class="rp-bars">${data.map((d) => `<div><p>${bar(d.r.netSales, BLUE, 'صافي المبيعات')}${bar(d.r.collected, GREEN, 'المحصّل')}</p><span>${monthName(d.m, false)}</span></div>`).join('')}</div>`;
  }

  async function late() {
    const n = loading(), today = todayStr(), { contracts, installments } = await contractsData();
    if (stale(n)) return;
    const a = aging(contracts, installments, today), e = efficiency(contracts, installments, today.slice(0, 7) + '-01', today);
    const open = new Set(installments.filter((i) => (i.paidAmount || 0) < i.amount).map((i) => i.contractId));
    const count = contracts.filter((c) => c.status !== 'cancelled' && open.has(c.id)).length;
    const colors = [BLUE, AMBER, '#fb923c', RED, '#e11d48'];
    const name = (r) => `<button type="button" class="rp-link" data-client="${hx(r.id)}">${hx(r.name)} ‹</button>`;
    const short = ['لحد 30 يوم', '31 لـ60 يوم', '61 لـ90 يوم', 'أكتر من 90 يوم'];
    const list = !a.clients.length ? empty('🎉', 'مفيش متأخرات', 'كل العملاء ملتزمين')
      : `<div class="rt-d"><div class="table-wrap"><table><thead><tr>${['العميل', ...BUCKETS.slice(1).map((b) => b[1]), 'المديونية'].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${a.clients.map((r) => `<tr><td>${name(r)}</td>${BUCKETS.slice(1).map(([k]) => `<td>${fmt(r[k])}</td>`).join('')}<td><b>${fmt(r.total)}</b></td></tr>`).join('')}</tbody></table></div></div>
        <div class="rt-m">${a.clients.map((r) => `<div class="rp-row"><div><b>${name(r)}</b><b>${fmt(r.total)}</b></div><small>${BUCKETS.slice(1).map(([k], i) => (r[k] ? `${short[i]}: ${fmt(r[k])}` : '')).filter(Boolean).join(' · ')}</small></div>`).join('')}</div>
        <small class="muted">دوس على العميل تفتح ملفه.</small>`;
    viewEl.innerHTML = head('المتأخرات', 'أعمار الديون: مين متأخر، وقد إيه، ومن إمتى', printBtn)
      + kpis([['المتأخر', money(a.late), RED, note(`${pct(a.lateShare)} من المحفظة`, RED)], ['إجمالي المديونية', money(a.total), BLUE, note(`على ${count} عقد`)], ['كفاءة تحصيل الشهر', pct(e.rate), GREEN, note('من اللي استحق')]])
      + card('حسب عمر الدين', BUCKETS.map(([k, t], i) => { const p = a.total ? a.sum[k] / a.total : 0; return `<div class="rp-bl"><span>${t}</span>${track(p * 100, colors[i])}<b>${fmt(a.sum[k])} <small>${pct(p)}</small></b></div>`; }).join(''))
      + card(`العملاء المتأخرين · ${a.clients.length}`, list);
    wire();
    viewEl.querySelectorAll('[data-client]').forEach((b) => b.onclick = () => ctx.openClient(b.dataset.client));
    document.getElementById('an-print').onclick = () => {
      const t = (heads, rows) => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      ctx.printDoc({ title: 'أعمار الديون', sub: today }, '<h3 class="pr-h">حسب عمر الدين</h3>' + t(['الفترة', 'المبلغ', 'النسبة'], BUCKETS.map(([k, label]) => [label, fmt(a.sum[k]), pct(a.total ? a.sum[k] / a.total : 0)]))
        + '<h3 class="pr-h">العملاء المتأخرين</h3>' + (a.clients.length ? t(['العميل', ...BUCKETS.slice(1).map((b) => b[1]), 'المديونية'], a.clients.map((r) => [hx(r.name), ...BUCKETS.slice(1).map(([k]) => fmt(r[k])), fmt(r.total)])) : '<p>مفيش متأخرات</p>'));
    };
  }

  async function expected() {
    const n = loading(), today = todayStr(), { contracts, installments } = await contractsData();
    if (stale(n)) return;
    const f = forecast(contracts, installments, today, 6), total = f.rows.reduce((t, r) => t + r.amount, 0), max = Math.max(1, ...f.rows.map((r) => r.amount));
    viewEl.innerHTML = head('التحصيل المتوقع', 'الأقساط اللي ميعادها في الـ6 شهور الجاية', printBtn)
      + kpis([['المتوقع خلال 6 شهور', money(total), GREEN, note('من غير المتأخر')], ['متأخر لحد النهارده', money(f.overdue), RED, '<button type="button" class="rp-link" data-rp="reports.aging">شوف مين ‹</button>']])
      + card('شهر بشهر', `<div class="rp-bars rp-one">${f.rows.map((r) => `<div><p><u>${fmt(r.amount).replace(/\.00$/, '')}</u><i style="height:${Math.max(1, Math.round((r.amount * 85) / max))}%;background:${GREEN}"></i></p><span>${monthName(r.month, false)}</span></div>`).join('')}</div>`)
      + card('التفاصيل', grid(['الشهر', 'عدد الأقساط', 'المتوقع تحصيله'], f.rows.map((r) => [r.month, r.count, money(r.amount)]), 2, ''));
    wire({ title: 'التحصيل المتوقع', sub: today });
  }

  async function best() {
    const n = loading(), today = todayStr();
    const [{ contracts, installments }, returns] = await Promise.all([contractsData(), get('salesReturns')]);
    if (stale(n)) return;
    const rows = topClients(contracts, installments, today, 20, returns);
    viewEl.innerHTML = head('أفضل العملاء', 'أكبر 20 عميل بقيمة تعاملهم', printBtn)
      + card('الترتيب', grid(['العميل', 'العقود', 'قيمة التعامل', 'المسدد', 'المتبقي', 'أقساط متأخرة'], rows.map((r, i) => [`${['🥇', '🥈', '🥉'][i] || i + 1} ${hx(r.name)}`, r.contracts, `<b>${fmt(r.value)}</b>`,
        `<span style="color:${GREEN}">${fmt(r.paid)}</span>`, fmt(r.due), r.late ? `<span class="cbadge bad">${r.late}</span>` : '0']), 2, empty('⭐', 'لسه مفيش عقود'))
        + '<small class="muted">قيمة التعامل = سعر العقود بالفوايد بعد خصم المرتجع.</small>');
    wire({ title: 'أفضل العملاء', sub: today });
  }

  async function reps() {
    const n = loading(), today = todayStr(), month = repMonth || today.slice(0, 7);
    const [{ contracts, installments }, users, owners, payments, visits, reversals, balancesList, commissions] = await Promise.all(
      [contractsData(), ...['users', 'clientOwners', 'payments', 'visits', 'reversals', 'cashBalances', 'commissions'].map(get)]);
    if (stale(n)) return;
    const src = { users, owners, contracts, installments, payments };
    const rows = repPerformance(src, month, today), before = new Map(repPerformance(src, prevMonth(month), today).map((r) => [r.id, r.collected]));
    const reversed = new Set(reversals.map((x) => x.id));
    const extra = repExtras({ reps: rows.map((r) => r.id), visits, payments: realPayments(payments, contracts, reversed), owners, contracts, installments, month, today });
    const byId = new Map(users.map((u) => [u.id, u])), held = new Map(balancesList.map((b) => [b.id, b.balance]));
    const done = new Map(commissions.filter((x) => x.month === month).map((x) => [x.userId, x]));
    const sum = (f) => rows.reduce((t, r) => t + f(extra.get(r.id), r), 0);
    const due = sum((x) => x.due), rate = due ? Math.round((sum((x) => x.got) * 100) / due) : null;
    const color = (p) => (p === null ? '#94a3b8' : p >= 75 ? GREEN : p >= 50 ? AMBER : RED);
    const arrow = (now, old, than = '') => { const p = change(now, old); return p === null ? '' : `<small class="rp-note" style="color:${p >= 0 ? GREEN : RED}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%${than ? ` عن ${than}` : ''}</small>`; };
    const months = [today.slice(0, 7)];
    while (months.length < 12) months.push(prevMonth(months.at(-1)));
    const cardOf = (r) => {
      const x = extra.get(r.id), u = byId.get(r.id), com = commissionDue(u, r), paid = done.get(r.id), acct = u?.custodyAccountId;
      const act = paid && !reversed.has(paid.opId) ? `<span class="cbadge ok">اتصرفت ${fmt(paid.amount)}</span>`
        : com > 0 ? `<button type="button" class="btn-small" data-pay="${r.id}" data-amount="${com}" data-name="${hx(r.name)}">اعتماد عمولة ${fmt(com)}</button>` : '<b>—</b>';
      return `<section class="dpanel rp-card"><div class="rp-rh"><h3>${hx(r.name)}${r.active ? '' : ' <span class="tag">موقوف</span>'}</h3><b style="color:${color(x.rate)}">${x.rate === null ? '—' : x.rate + '%'}</b></div>${track(x.rate || 0, color(x.rate))}
        ${line('تحصيل الشهر', `${fmt(r.collected)} ${arrow(r.collected, before.get(r.id))}`)}${line('العملاء', r.clients)}${line('عقود الشهر', `${r.sales} · ${fmt(r.salesValue)}`)}${line('قيمة المبيعات', fmt(r.salesValue))}
        ${line('المتأخر', `${fmt(r.due)}${r.dueCount ? ` (${r.dueCount})` : ''}`)}${line('الزيارات', x.visits)}${line('الوعود اللي اتنفذت', x.resolved ? `${x.kept} من ${x.resolved}` : '—')}${line('العهدة', acct ? fmt(held.get(acct) || 0) : '—')}
        <div class="rp-ln"><span>العمولة</span>${act}</div></section>`;
    };
    const total = sum((x, r) => r.collected), oldTotal = rows.reduce((t, r) => t + (before.get(r.id) || 0), 0);
    viewEl.innerHTML = head('أداء المناديب', 'المندوب هو الموظف المسند له العملاء', printBtn)
      + `<label class="vf-sel vf-month no-print">الشهر:<select id="rp-month">${months.map((m) => `<option value="${m}" ${m === month ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select></label>`
      + kpis([['تحصيل الشهر', fmt(total), BLUE, arrow(total, oldTotal, monthName(prevMonth(month), false))], ['نسبة التحصيل', rate === null ? '—' : rate + '%', GREEN], ['زيارة', sum((x) => x.visits), VIOLET], ['وعود اتنفذت', `${sum((x) => x.kept)}/${sum((x) => x.resolved)}`, AMBER]])
      + (rows.length ? `<div class="rp-two">${rows.map(cardOf).join('')}</div>` : card('المناديب', empty('🧑‍💼', 'مفيش موظفين')));
    wire({ title: 'أداء المناديب', sub: month });
    document.getElementById('rp-month').onchange = (e) => { repMonth = e.target.value; reps(); };
    viewEl.querySelectorAll('[data-pay]').forEach((b) => b.onclick = async () => {
      const accounts = await ctx.cashAccounts(), uid = b.dataset.pay, amount = Number(b.dataset.amount), name = b.dataset.name;
      const m = popup('اعتماد عمولة ' + hx(name), `<p>شهر ${month} — <b>${money(amount)}</b></p><label>الخزنة<select id="cm-acc">${ctx.accountOptions(accounts)}</select></label><p class="muted">هتتسجل مصروف «عمولات»، ومرة واحدة في الشهر.</p><small class="ferr" data-msg></small><button type="button" class="btn-primary" data-ok>اعتماد وصرف</button>`);
      m.querySelector('[data-ok]').onclick = async (e) => {
        e.target.disabled = true;
        try {
          await ops.addExpense({ name: `عمولة ${name} — ${month}`, category: 'عمولات', amount, accountId: m.querySelector('#cm-acc').value }, '', { userId: uid, month });
          m.remove(); reps();
        } catch (err) { e.target.disabled = false; m.querySelector('[data-msg]').textContent = err.constructor.name === 'OpError' ? err.message : 'مش قادر أصرف دلوقتي'; }
      };
    });
  }

  async function closing() {
    const n = loading(), today = todayStr(), date = closeDay || today;
    const [{ contracts }, users, payments, accounts, balancesList, cashSales, warehouses, stock] = await Promise.all(
      [contractsData(), get('users'), get('payments'), ctx.cashAccounts(true), get('cashBalances'), get('cashSales'), get('warehouses'), ctx.loadStock()]);
    if (stale(n)) return;
    const who = new Map(users.map((u) => [u.id, u.name || u.email || 'موظف'])), acc = new Map(accounts.map((a) => [a.id, a.name]));
    const name = (id) => hx(who.get(id) || 'مستخدم');
    const rows = dayClosing(payments, date), held = new Map(balancesList.map((b) => [b.id, b.balance]));
    const hand = (id) => { const a = users.find((u) => u.id === id)?.custodyAccountId; return a ? held.get(a) || 0 : null; };
    for (const u of users) if (hand(u.id) > 0 && !rows.some((r) => r.id === u.id)) rows.push({ id: u.id, count: 0, total: 0, accounts: {} });
    const act = new Map(), row = (id) => act.get(id) || act.set(id, { cash: 0, contracts: 0, value: 0 }).get(id);
    for (const x of cashSales) if (x.date === date) row(x.by).cash += x.kind === 'return' ? -x.amount : x.amount;
    for (const c of contracts) if (c.saleDate === date && c.status !== 'cancelled') { const r = row(c.createdBy); r.contracts++; r.value += c.totals?.cashPrice || 0; }
    const van = [];
    for (const w of warehouses.filter((w) => w.repId)) for (const p of stock.products) { const q = balance(stock.movements, p.id, w.id); if (q) van.push([name(w.repId), hx(w.name), hx(p.name), q]); }
    const sold = [...act.values()], sumOf = (list, k) => list.reduce((t, r) => t + r[k], 0), receipts = sumOf(rows, 'count');
    viewEl.innerHTML = head('تقفيلة اليوم', 'كل محصّل المفروض يسلّم كام', printBtn)
      + `<div class="rp-chips no-print"><button type="button" data-day="${today}" class="${date === today ? 'on' : ''}">النهارده</button><button type="button" data-day="${shift(today, -1)}" class="${date === shift(today, -1) ? 'on' : ''}">امبارح</button><label>اليوم <input id="dc-date" type="date" value="${date}"></label></div>`
      + kpis([['إجمالي تحصيل اليوم', money(sumOf(rows, 'total')), BLUE, note(`${receipts} إيصال`)], ['عقود اليوم', `${sumOf(sold, 'contracts')} · ${fmt(sumOf(sold, 'value'))}`, VIOLET], ['بيع كاش اليوم', money(sumOf(sold, 'cash')), GREEN]])
      + card('التحصيل بالمحصّل', grid(['المحصّل', 'عدد الإيصالات', 'الإجمالي', 'موزع على الخزن', 'المفروض يسلّم (رصيد العهدة)'],
        rows.map((r) => [name(r.id), r.count, `<b>${fmt(r.total)}</b>`, Object.entries(r.accounts).map(([id, v]) => `${hx(acc.get(id) || id)}: ${fmt(v)}`).join('<br>') || '—', hand(r.id) === null ? 'من غير عهدة' : `<b style="color:${AMBER}">${fmt(hand(r.id))}</b>`]), 4, empty('🌙', 'مفيش تحصيل في اليوم ده', 'اختار يوم تاني')))
      + `<div class="rp-two">${card(date === today ? 'المبيعات والبضاعة المسلمة النهارده' : 'المبيعات والبضاعة المسلمة في اليوم ده', grid(['الموظف', 'عقود اليوم', 'قيمة العقود', 'بيع كاش'], [...act].map(([id, r]) => [name(id), r.contracts, fmt(r.value), fmt(r.cash)]), 3, empty('🧾', 'مفيش مبيعات في اليوم ده')))}
        ${card('بضاعة عربيات المناديب (الرصيد الحالي)', grid(['المندوب', 'المخزن', 'الصنف', 'الكمية'], van, 3, empty('🚚', 'مفيش مخزن عربية عليه رصيد')))}</div>`;
    wire({ title: 'تقفيلة اليوم', sub: date });
    viewEl.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { closeDay = b.dataset.day; closing(); });
    document.getElementById('dc-date').onchange = (e) => { if (e.target.value) { closeDay = e.target.value; closing(); } };
  }

  async function profit() {
    const n = loading(), today = todayStr();
    const [{ contracts }, cashSales, products] = await Promise.all([contractsData(), get('cashSales'), get('products')]);
    const live = contracts.filter((c) => c.schemaVersion === 2 && c.status === 'active');
    const lines = (await Promise.all(live.map((c) => ctx.contractLines(c.id)))).flat();
    if (stale(n)) return;
    const rows = productProfit(lines, cashSales, products), sum = (k) => rows.reduce((t, r) => t + r[k], 0);
    const reserved = new Map();
    for (const l of lines) { const left = l.qty - (l.issuedQty || 0); if (left > 0) reserved.set(l.productId, (reserved.get(l.productId) || 0) + left); }
    const pname = new Map(products.map((p) => [p.id, p.name]));
    const signed = (v) => (v < 0 ? `(${fmt(-v)})` : fmt(v));
    const top = rows.filter((r) => r.profit > 0).slice(0, 5), max = Math.max(1, ...top.map((r) => r.profit));
    viewEl.innerHTML = head('ربح المنتجات', 'من البضاعة المصروفة على العقود والكاش بعد المرتجع، من غير الفوايد · كل الفترة', printBtn)
      + kpis([['المبيعات', money(sum('revenue')), BLUE], ['التكلفة', money(sum('cost')), RED], ['الربح', money(sum('profit')), sum('profit') < 0 ? RED : GREEN, sum('revenue') ? note(`الهامش ${pct(sum('profit') / sum('revenue'))}`, sum('profit') < 0 ? RED : GREEN) : '']])
      + (top.length ? card('الأكتر ربحاً', top.map((r) => `<div class="rp-bl"><span>${hx(r.name)}</span>${track((r.profit * 100) / max, GREEN)}<b>${fmt(r.profit)}</b></div>`).join('')) : '')
      + card('كل الأصناف', grid(['الصنف', 'الكمية', 'المبيعات', 'التكلفة', 'الربح', 'الهامش'], rows.map((r) => [hx(r.name), r.qty, fmt(r.revenue), fmt(r.cost), `<b>${signed(r.profit)}</b>`, pct(r.revenue ? r.profit / r.revenue : null)]), 4, empty('📦', 'لسه مفيش بضاعة مصروفة')))
      + card('محجوز لعقود لسه ما اتصرفتش', grid(['الصنف', 'الكمية المحجوزة'], [...reserved].map(([id, q]) => [hx(pname.get(id) || id), q]), 1, empty('📦', 'مفيش حاجة محجوزة')));
    wire({ title: 'ربح المنتجات', sub: today });
  }

  const PAGES = { 'reports.main': period, 'reports.aging': late, 'reports.forecast': expected, 'reports.clients': best, 'reports.reps': reps, 'reports.closing': closing, 'reports.profit': profit };
  return { render: (key) => PAGES[key]().catch((e) => { console.error(e); viewEl.innerHTML = '<div class="empty">مش قادر أحمّل التقرير دلوقتي</div>'; }) };
}
