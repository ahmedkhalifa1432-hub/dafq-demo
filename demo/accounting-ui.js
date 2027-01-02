// الحسابات: الملخص، دليل الحسابات، قيود اليومية، الفترات والإقفال، المطابقات، الإعدادات
import { pageHead } from './page-head.js?v=311f7f0b9a73';
import { both, chips, onChips, empty, dm, dmy, sum, short, piastres, printTable } from './ui-kit.js?v=311f7f0b9a73';
import { maxLockDate } from './accounting-control.js?v=311f7f0b9a73';
import { NAMES, nm, GROUPS, sideOf, balances, profitOf, within, monthEnd, addMonths, monthName, periodOf, change, toCsv } from './accounting-book.js?v=311f7f0b9a73';
import { createReports } from './accounting-reports.js?v=311f7f0b9a73';

const MANUAL = ['1500', '1550', '2000', '2200', '2210', '2300', '3000', '4000', '4050', '4100', '4200', '4300', '5000', '5100', '5200', '5300', '5400'];
const DOC_PAGE = { 'عقد': 'sales.invoices', 'تحصيل': 'sales.installments', 'عكس تحصيل': 'sales.installments', 'فاتورة شراء': 'purchases.direct', 'دفعة مورد': 'purchases.payments',
  'عكس دفعة مورد': 'purchases.payments', 'مصروف': 'finance.expenses', 'عكس مصروف': 'finance.expenses', 'سند': 'finance.vouchers', 'بيع كاش': 'sales.cash', 'مرتجع كاش': 'sales.cash',
  'مرتجع مبيعات': 'sales.returns', 'مرتجع مشتريات': 'purchases.returns', 'شراء أصل': 'fixedAssets.register', 'بيع أو استغناء عن أصل': 'fixedAssets.register', 'عكس شراء أصل': 'fixedAssets.register',
  'إهلاك': 'fixedAssets.register', 'رصيد افتتاحي للمخزون': 'stock.openingBalances', 'تسوية جرد': 'stock.adjustments', 'فتح خزنة': 'finance.cashbox', 'صرف مخزون': 'stock.contractIssue' };
const ICON = (source) => (/تحصيل|مقدم/.test(source) ? ['↓', '#10b981'] : /شراء|مورد/.test(source) ? ['🛒', '#3b82f6'] : /مصروف|دفعة/.test(source) ? ['$', '#f43f5e']
  : /عكس|مرتجع|إلغاء/.test(source) ? ['↶', '#94a3b8'] : /عقد|بيع/.test(source) ? ['📄', '#8b5cf6'] : ['✎', '#f59e0b']);

export function createAccounting(ctx) {
  const { viewEl, popup, fmt, hx, todayStr } = ctx;
  const money = (v) => fmt(Math.abs(v)).replace(/\.00$/, '');
  const num = (v) => (v < 0 ? `(${money(v)})` : money(v));
  const signed = (v) => `<bdi dir="ltr">${v > 0 ? '+' : v < 0 ? '−' : ''}${money(v)}</bdi>`;
  const say = (err, fallback) => (err.constructor.name === 'OpError' ? err.message : fallback);
  const table = printTable((...a) => ctx.printDoc(...a));
  const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); };
  const state = { per: 'month', from: '', to: '', account: '1000', find: '', asOf: '', closed: null, jTab: 'all', jType: '', jAcc: '', shown: 40, quarters: false, month: '', report: '', recon: '' };
  let page = 'accounting.summary';

  const all = (name) => ctx.repo.all(name).catch(() => []);
  const doc = async (id) => { const s = await ctx.repo.doc('settings', id); return s.exists() ? s.data() : {}; };

  // القيود ومعاها اسم الطرف ورقم العملية
  async function load() {
    const [entries, operations, clients, suppliers, purchases, supplierPayments, expenses, manual, users] = await Promise.all(
      [ctx.loadAccounting(), ...['operations', 'clients', 'suppliers', 'purchases', 'supplierPayments', 'expenses', 'journalEntries', 'users'].map(all)]);
    const client = new Map(clients.map((c) => [c.id, c.name])), supplier = new Map(suppliers.map((s) => [s.id, s.name])), party = new Map();
    for (const o of operations) if (client.get(o.clientId)) party.set(o.id, client.get(o.clientId));
    for (const p of [...purchases, ...supplierPayments]) if (p.opId && supplier.get(p.supplierId)) party.set(p.opId, supplier.get(p.supplierId));
    for (const e of expenses) if (e.opId && e.name) party.set(e.opId, e.name);
    const manualBy = new Map(manual.filter((m) => m.schema === 2).map((m) => ['manual-' + m.id, m]));
    const undone = new Set(manual.map((m) => m.reversalOf).filter(Boolean));
    const who = new Map(users.map((u) => [u.id, u.name || u.email]));
    const ops = new Map(operations.map((o) => [o.id, o]));
    const list = entries.map((e) => {
      const m = manualBy.get(e.id), opId = m ? m.id : e.opId || (e.id.startsWith('lg-') ? e.id.slice(3) : ''), name = party.get(opId) || '';
      const title = m ? (m.reversalOf ? m.note || 'قيد عكسي' : `قيد يدوي${m.note ? ': ' + m.note : ''}`) : `${e.source}${name ? ' · ' + name : ''}`;
      return { ...e, manual: m, opId, name, title, by: who.get(m?.by || ops.get(opId)?.by) || '', at: m?.at || ops.get(opId)?.at, undone: m ? undone.has(m.id) : false,
        status: m && (m.reversalOf || undone.has(m.id)) ? 'reversed' : 'posted', total: sum(e.lines, (l) => l.debit || 0) };
    });
    return { entries: list, b: balances(list), clients, suppliers, expenses, users: who, ops, party };
  }

  const head = (title, sub, acts = '') => (page === 'accounting.summary' ? '' : `<button type="button" class="ac-back rt-m" data-go="accounting.summary">‹ رجوع للحسابات</button>`) + pageHead(title, sub, acts);
  const periodBar = () => {
    const p = periodOf(state.per, todayStr(), state.from, state.to);
    return `<div class="ac-period">${chips('per', [['month', monthName(todayStr().slice(0, 7), true)], ['last', 'الشهر اللي فات'], ['year', 'السنة'], ['custom', 'من – إلى']], state.per)}
      ${state.per === 'custom' ? `<span class="ac-range"><input type="date" id="ac-from" value="${p.from}" aria-label="من"><input type="date" id="ac-to" value="${p.to}" aria-label="إلى"></span>` : ''}</div>`;
  };

  function paint(html) {
    viewEl.innerHTML = `<div class="ac-page">${html}</div>`;
    viewEl.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => ctx.go(b.dataset.go));
    onChips(viewEl, 'per', (v) => { state.per = v; draw(); });
    for (const k of ['from', 'to']) { const el = viewEl.querySelector('#ac-' + k); if (el) el.onchange = () => { state[k] = el.value; draw(); }; }
  }
  const on = (sel, f, ev = 'onclick') => viewEl.querySelectorAll(sel).forEach((b) => { b[ev] = (e) => f(b, e); });

  // ===== المطابقات =====
  async function reconcileData(d, asOf) {
    const [cash, moves, balancesNow, contracts, openings, supplierData] = await Promise.all(
      [ctx.cashTotal(asOf), all('stockMovements'), all('stockBalances'), all('contracts'), all('clientOpeningBalances'), ctx.supplierOwed(asOf)]);
    const b = balances(d.entries.filter((e) => e.date <= asOf)), today = asOf >= todayStr();
    const stock = today ? sum(balancesNow, (x) => x.value || 0) : sum(moves.filter((m) => m.date <= asOf), (m) => m.valueDelta || 0);
    const live = contracts.filter((c) => c.status !== 'cancelled' && c.status !== 'draft' && c.balance);
    const owed = sum(live, (c) => (c.balance.principalDue || 0) + (c.balance.interestDue || 0))
      + sum(openings.filter((o) => o.status === 'posted'), (o) => (o.type === 'credit' ? -o.amount : o.amount));
    const booked = new Set(d.entries.map((e) => e.opId).filter(Boolean));
    const noEntry = live.filter((c) => !booked.has(c.opId)).length;
    const loose = d.entries.find((e) => e.manual && e.status === 'posted' && e.lines.some((l) => l.account === '2000'));
    return [
      { key: '1000', title: 'الخزنة', book: b['1000'] || 0, real: cash, note: 'من حركات الخزن', why: 'فيه حركة فلوس من غير قيد، أو قيد من غير حركة.' },
      { key: '1100', title: 'العملاء', book: b['1100'] || 0, real: today ? owed : null, note: `مجموع الباقي على ${live.length} عقد`, why: noEntry ? `${noEntry} عقد قديم من غير قيد في الدفتر.` : 'فيه حركة على العملاء من غير عقد.' },
      { key: '2000', title: 'الموردين', book: -(b['2000'] || 0), real: supplierData, note: 'مجموع أرصدة الموردين', why: loose ? `قيد يدوي يوم ${dm(loose.date)} على الموردين من غير مورد.` : 'سند على حساب الموردين من غير مورد.', entry: loose?.id },
      { key: '1200', title: 'المخزون', book: b['1200'] || 0, real: stock, note: 'الأصناف بسعر التكلفة', why: 'فيه بضاعة دخلت أو خرجت من غير قيد.' },
    ].map((r) => ({ ...r, diff: r.real === null ? null : r.real - r.book }));
  }

  // ===== الملخص =====
  async function summary() {
    const d = await load(), p = periodOf(state.per, todayStr(), state.from, state.to);
    const b = balances(within(d.entries, p.from, p.to)), prev = balances(within(d.entries, p.prevFrom, p.prevTo));
    const revenue = -sum(['4000', '4050', '4100', '4200', '4300'], (c) => b[c] || 0), cost = b['5000'] || 0, profit = profitOf(b), pct = change(profit, profitOf(prev));
    const t = balances(d.entries.filter((e) => e.date <= todayStr())), asset = (c) => t[c] || 0, liab = (c) => -(t[c] || 0);
    const box = (title, color, rows) => `<section class="dpanel ac-box"><h3 style="color:${color}">${title} · ${num(sum(rows, (r) => r[1]))}</h3>${rows.map(([k, v]) => `<div class="sl-row"><span>${k}</span><b>${num(v)}</b></div>`).join('')}</section>`;
    const months = Array.from({ length: 6 }, (_, i) => addMonths(todayStr().slice(0, 7), i - 5));
    const flows = months.map((ym) => {
      const l = within(d.entries, ym + '-01', monthEnd(ym)).flatMap((e) => e.lines).filter((x) => x.account === '1000');
      return { ym, in: sum(l, (x) => x.debit || 0), out: sum(l, (x) => x.credit || 0) };
    });
    const top = Math.max(1, ...flows.flatMap((f) => [f.in, f.out])), now = flows.at(-1);
    const [recon, pending, lockDate] = await Promise.all([reconcileData(d, todayStr()), all('pendingExpenses'), doc('main').then((s) => s.lockDate || '')]);
    const lastMonth = addMonths(todayStr().slice(0, 7), -1);
    const needs = [
      ...recon.filter((r) => r.diff).map((r) => ['!', '#f59e0b', `فرق ${money(r.diff)} في ${r.title}`, r.why, 'شوف', 'accounting.reconcile']),
      ...pending.slice(0, 3).map((x) => ['$', '#f43f5e', `${hx(x.name)} ما اتدفعش`, `${money(x.amount)} ج.م`, 'سداد', 'finance.expenses']),
      ...(lockDate < monthEnd(lastMonth) && d.entries.some((e) => e.date <= monthEnd(lastMonth)) ? [['🔒', '#3b82f6', `${monthName(lastMonth)} لسه مفتوح`, 'تقدر تقفله', 'قفل', 'accounting.periods']] : []),
    ];
    const tiles = [['accounting.chart', 'دليل الحسابات', 'كل حساب ورصيده وحركته', '▦', '#8b5cf6'], ['accounting.journal', 'قيود اليومية', 'كل حركة اتسجلت', '📒', '#10b981'], ['accounting.reports', 'التقارير المحاسبية', 'اطبع أو صدّر', '📊', '#3b82f6'],
      ['accounting.periods', 'الفترات والإقفال', 'اقفل الشهر', '📅', '#f59e0b'], ['accounting.reconcile', 'المطابقات', 'الحسابات زي الواقع؟', '☑', '#14b8a6'], ['accounting.settings', 'إعدادات الحسابات', 'تتظبط مرة واحدة', '⚙', '#0ea5e9']];
    paint(head('الحسابات', 'نظرة واحدة: كسبت كام، وعندك وعليك إيه') + periodBar() + `
      <section class="ac-hero ${profit < 0 ? 'bad' : ''}"><div class="ac-hero-top"><div><small>${profit < 0 ? 'خسرت' : 'كسبت'} في ${p.label}</small><b>${money(profit)} <i>ج.م</i></b></div>
          ${pct === null ? '' : `<span class="cbadge ${pct < 0 ? 'bad' : 'ok'}">${pct < 0 ? '▼' : '▲'} ${Math.abs(pct)}% عن ${p.prevLabel}</span>`}</div>
        <div class="ac-eq"><span><small>بعت وفوايد</small><b>${num(revenue)}</b></span><em>−</em><span><small>البضاعة كلفتك</small><b class="ac-amber">${num(cost)}</b></span><em>−</em><span><small>مصاريفك</small><b class="by-red">${num(revenue - cost - profit)}</b></span></div></section>
      <div class="ac-three">${box('عندك', '#10b981', [['خزن وبنوك', asset('1000')], ['بضاعة في المخزن', asset('1200')], ['أصول ثابتة', asset('1500') + asset('1550')]])}
        ${box('ليك', '#3b82f6', [['أقساط على العملاء', asset('1100')], ['فوايد لسه ما استحقتش', asset('2210')]])}
        ${box('عليك', '#f43f5e', [['موردين', liab('2000')], ['بضاعة ومقدمات للعملاء', liab('2200') + liab('2300')]])}</div>
      <div class="ac-two"><section class="dpanel"><h3>الفلوس الداخلة والخارجة</h3><small><span class="by-green">■ داخل ${money(now.in)}</span> · <span class="by-red">■ خارج ${money(now.out)}</span></small>
          <div class="ac-bars">${flows.map((f) => `<div><span><i style="height:${Math.round(f.in / top * 100)}%" class="in" title="${money(f.in)}"></i><i style="height:${Math.round(f.out / top * 100)}%" class="out" title="${money(f.out)}"></i></span><small>${monthName(f.ym)}</small></div>`).join('')}</div></section>
        <section class="dpanel"><h3>محتاج منك</h3>${needs.map(([i, c, title, note, btn, go]) => `<div class="ac-need"><i style="--c:${c}">${i}</i><span><b>${title}</b><small>${note}</small></span><button type="button" class="btn-small ghost" data-go="${go}">${btn}</button></div>`).join('') || '<p class="muted">مفيش حاجة مستنياك ✓</p>'}</section></div>
      <h3 class="ac-h">عايز تعمل إيه؟</h3><div class="ac-tiles">${tiles.map(([go, title, note, icon, color]) => `<button type="button" data-go="${go}" style="--c:${color}"><i>${icon}</i><span><b>${title}</b><small>${note}</small></span><em>‹</em></button>`).join('')}</div>`);
  }

  // ===== دليل الحسابات وكشف الحساب =====
  async function chart() {
    const d = await load(), asOf = state.asOf || todayStr();
    const b = balances(d.entries.filter((e) => e.date <= asOf));
    const cashAccounts = await ctx.cashBalancesByAccount();
    state.closed ||= new Set(GROUPS.filter((g) => !g.open).map((g) => g.key));
    const month = asOf.slice(0, 7), code = state.account;
    const movements = d.entries.filter((e) => e.date <= asOf && e.lines.some((l) => l.account === code)).sort((a, z) => a.date.localeCompare(z.date));
    let running = 0, opening = 0;
    const rows = [];
    for (const e of movements) {
      const v = sum(e.lines.filter((l) => l.account === code), (l) => (l.debit || 0) - (l.credit || 0)) * sideOf(code);
      running += v;
      if (e.date < month + '-01') opening = running; else rows.push({ e, v, balance: running });
    }
    const inAll = sum(rows.filter((r) => r.v > 0), (r) => r.v), outAll = -sum(rows.filter((r) => r.v < 0), (r) => r.v);
    const words = code === '1000' ? ['دخل', 'خرج'] : ['زاد', 'قل'];
    const tree = GROUPS.map((g) => {
      const profit = g.profit ? profitOf(b) : 0, total = g.sign * sum(g.codes, (c) => b[c] || 0) + profit, open = !state.closed.has(g.key);
      return `<div class="ac-group"><button type="button" class="ac-gh" data-group="${g.key}" aria-expanded="${open}"><b>${open ? '▾' : '◂'} ${g.title}</b><b>${num(total)}</b></button>${open ? g.codes.map((c) => `
        <button type="button" class="ac-acc ${c === code ? 'on' : ''}" data-acc="${c}" data-name="${nm(c)} ${c}"><span>${nm(c)}</span><b>${num(g.sign * (b[c] || 0))}</b></button>
        ${c === '1000' && asOf >= todayStr() ? cashAccounts.map((a) => `<button type="button" class="ac-acc child" data-go="finance.cashbox" data-name="${hx(a.name)}"><span>${hx(a.name)}</span><b>${num(a.balance)}</b></button>`).join('') : ''}`).join('')
        + (g.profit ? `<div class="ac-acc" data-name="الأرباح"><span>الأرباح</span><b>${num(profit)}</b></div>` : '') : ''}</div>`;
    }).join('');
    paint(head('دليل الحسابات', 'كل حساب ورصيده. دوس على الحساب تشوف حركته')
      + `<div class="ac-chart"><section class="dpanel"><div class="ac-tools"><input id="ac-find" type="search" placeholder="🔍 اسم أو رقم" value="${hx(state.find)}" aria-label="اسم أو رقم"><label>حتى<input id="ac-asof" type="date" value="${asOf}" max="${todayStr()}"></label></div>${tree}</section>
        <section class="dpanel" id="ac-ledger"><div class="ac-lhead"><div><h3>كشف حساب: ${nm(code)}</h3><small class="muted">حركة ${monthName(month)}</small></div><span><button type="button" class="btn-small ghost" id="ac-print">🖨 طباعة</button><button type="button" class="btn-small ghost" id="ac-csv">Excel</button></span></div>
          <div class="ac-stats"><span><small>أول الشهر</small><b>${num(opening)}</b></span><span><small>${words[0]}</small><b class="by-green">${money(inAll)}</b></span><span><small>${words[1]}</small><b class="by-red">${money(outAll)}</b></span><span><small>رصيد آخر المدة</small><b>${num(running)}</b></span></div>
          ${rows.length ? both(['التاريخ', 'الحركة', words[0], words[1], 'الرصيد', ''], rows.map((r) => ({ cells: [dm(r.e.date), hx(r.e.title), r.v > 0 ? `<span class="by-green">${money(r.v)}</span>` : '', r.v < 0 ? `<span class="by-red">${money(r.v)}</span>` : '', num(r.balance), `<button type="button" class="rp-link" data-entry="${r.e.id}">المستند ‹</button>`] })),
            (x) => `<button type="button" class="ac-line" data-entry="${rows.find((r) => num(r.balance) === x.cells[4] && hx(r.e.title) === x.cells[1])?.e.id}"><span><b>${x.cells[1]}</b><small>${x.cells[0]} · الرصيد ${x.cells[4]}</small></span>${x.cells[2] || x.cells[3]}</button>`) : empty('مفيش حركة في الشهر ده')}</section></div>`);
    const filter = () => viewEl.querySelectorAll('.ac-group [data-name]').forEach((el) => { el.hidden = !!state.find && !el.dataset.name.includes(state.find); });
    filter();
    on('#ac-find', (el) => { state.find = el.value.trim(); filter(); }, 'oninput');
    on('#ac-asof', (el) => { state.asOf = el.value >= todayStr() ? '' : el.value; draw(); }, 'onchange');
    on('[data-group]', (el) => { state.closed.has(el.dataset.group) ? state.closed.delete(el.dataset.group) : state.closed.add(el.dataset.group); draw(); });
    on('[data-acc]', async (el) => { state.account = el.dataset.acc; await draw(); viewEl.querySelector('#ac-ledger')?.scrollIntoView({ block: 'nearest' }); });
    on('[data-entry]', (el) => detail(d, d.entries.find((e) => e.id === el.dataset.entry)));
    const sheet = () => [['التاريخ', 'الحركة', words[0], words[1], 'الرصيد'], rows.map((r) => [dmy(r.e.date), r.e.title, r.v > 0 ? money(r.v) : '', r.v < 0 ? money(r.v) : '', num(r.balance)])];
    on('#ac-print', () => { const [h, list] = sheet(); table(`كشف حساب: ${nm(code)}`, [monthName(month, true), `أول الشهر: ${num(opening)}`, `رصيد آخر المدة: ${num(running)}`], h, list.map((r) => r.map(hx)), []); });
    on('#ac-csv', () => { const [h, list] = sheet(); download(`dafq-account-${code}-${todayStr()}.csv`, toCsv([{ heads: h, rows: list }])); });
  }

  // ===== قيود اليومية =====
  const badge = (e) => `<span class="cbadge ${e.status === 'reversed' ? 'mute' : 'ok'}">${e.status === 'reversed' ? 'معكوس' : 'مرحّل'}</span>`;
  const direction = (e) => { const side = (k) => [...new Set(e.lines.filter((l) => l[k]).map((l) => nm(l.account)))].join('، '); return `من ${side('credit')} ← إلى ${side('debit')}`; };

  async function journal() {
    const d = await load(), p = periodOf(state.per, todayStr(), state.from, state.to);
    const period = within(d.entries, p.from, p.to).reverse();
    const types = [...new Set(period.map((e) => e.source))];
    const drafts = await all('journalDrafts');
    paint(head('قيود اليومية', 'كل حركة فلوس اتسجلت. دوس على أي قيد تشوف تفاصيله', '<button type="button" class="btn-primary" id="ac-new">+ قيد جديد</button>') + periodBar()
      + chips('jtab', [['all', `الكل · ${period.length}`], ['posted', 'مرحّل'], ['reversed', 'معكوس']], state.jTab)
      + `<div class="ac-filters"><input id="j-find" type="search" placeholder="🔍 عميل، مورد، مبلغ، وصف" aria-label="بحث" value="${hx(state.find)}">
        <select id="j-type" aria-label="النوع"><option value="">كل الأنواع</option>${types.map((t) => `<option ${t === state.jType ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <select id="j-acc" aria-label="الحساب"><option value="">كل الحسابات</option>${Object.keys(NAMES).map((c) => `<option value="${c}" ${c === state.jAcc ? 'selected' : ''}>${nm(c)}</option>`).join('')}</select>
        <button type="button" class="btn-small ghost" id="j-csv">Excel</button><button type="button" class="btn-small ghost" id="j-print">🖨 طباعة</button></div>
        ${drafts.length ? `<section class="dpanel" id="j-drafts"><h3>مسودات · ${drafts.length}</h3>${drafts.map((x) => `<div class="ac-need"><i style="--c:#f59e0b">✎</i><span><b>${hx(x.note || 'من غير وصف')}</b><small>${money(sum(x.lines, (l) => l.debit || 0))} · لسه ما اترحّلتش</small></span><button type="button" class="btn-small ghost" data-draft="${x.id}">كمّل</button><button type="button" class="btn-small ghost" data-drop-draft="${x.id}">امسح</button></div>`).join('')}</section>` : ''}
        <section class="dpanel ac-list" id="j-list"></section><p class="muted ac-note">أغلب القيود بتتعمل لوحدها من البيع والشرا والتحصيل. «قيد جديد» للحالات الخاصة بس.</p>`);
    let list = [];
    const show = () => {
      const q = state.find.toLowerCase();
      list = period.filter((e) => (state.jTab === 'all' || e.status === state.jTab) && (!state.jType || e.source === state.jType) && (!state.jAcc || e.lines.some((l) => l.account === state.jAcc))
        && (!q || `${e.title} ${money(e.total)} ${e.total / 100}`.toLowerCase().includes(q)));
      viewEl.querySelector('#j-list').innerHTML = list.slice(0, state.shown).map((e) => `<button type="button" class="ac-entry" data-entry="${e.id}"><i style="--c:${ICON(e.source)[1]}">${ICON(e.source)[0]}</i>
          <span><b>${hx(e.title)}</b><small>${dm(e.date)} · ${direction(e)}</small></span><span class="ac-amt"><b>${money(e.total)}</b>${badge(e)}</span></button>`).join('') + (list.length > state.shown ? '<button type="button" class="btn-small ghost" id="j-more">عرض المزيد</button>' : '')
        || empty('مفيش قيود');
      on('[data-entry]', (el) => detail(d, d.entries.find((e) => e.id === el.dataset.entry)));
      on('#j-more', () => { state.shown += 40; show(); });
    };
    show();
    onChips(viewEl, 'jtab', (v) => { state.jTab = v; state.shown = 40; show(); });
    on('#j-find', (el) => { state.find = el.value.trim(); show(); }, 'oninput');
    on('#j-type', (el) => { state.jType = el.value; show(); }, 'onchange');
    on('#j-acc', (el) => { state.jAcc = el.value; show(); }, 'onchange');
    on('#ac-new', () => newEntry(d));
    on('[data-draft]', (el) => newEntry(d, drafts.find((x) => x.id === el.dataset.draft)));
    on('[data-drop-draft]', async (el) => { if (await ctx.ask('تمسح المسودة؟', 'المسودة مش قيد مترحّل، وهتتمسح خالص.', 'امسح', true)) { await ctx.ops.dropDraft('journalDrafts', el.dataset.dropDraft); draw(); } });
    const rows = () => [['التاريخ', 'البيان', 'القيد', 'المبلغ'], list.map((e) => [dmy(e.date), e.title, direction(e), money(e.total)])];
    on('#j-print', () => { const [h, l] = rows(); table('دفتر اليومية', [p.label, `${l.length} قيد`], h, l.map((r) => r.map(hx)), []); });
    on('#j-csv', () => { const [h, l] = rows(); download(`dafq-journal-${todayStr()}.csv`, toCsv([{ heads: h, rows: l }])); });
  }

  function detail(d, e) {
    if (!e) return;
    const lines = e.lines.map((l) => [nm(l.account), l.debit ? money(l.debit) : '—', l.credit ? money(l.credit) : '—']);
    const stamp = e.at?.seconds ? new Date(e.at.seconds * 1000).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' }) : '';
    const src = !e.manual && DOC_PAGE[e.source];
    const canReverse = e.manual && e.status === 'posted';
    const m = popup(`قيد ${short(e.opId || e.id)} · ${e.manual ? 'يدوي' : e.source}`, `<p>${hx(e.title)} ${badge(e)}</p>
      <div class="table-wrap"><table><thead><tr><th>الحساب</th><th>مدين</th><th>دائن</th></tr></thead><tbody>${lines.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="muted">${e.by ? `سجّله ${hx(e.by)} · ` : ''}${dmy(e.date)}${stamp ? ' الساعة ' + stamp : ''}</p>
      <div class="ac-dacts">${src ? '<button type="button" class="btn-small ghost" data-doc>المستند الأصلي</button>' : ''}<button type="button" class="btn-small ghost" data-print>🖨 طباعة</button>
        ${canReverse ? `<button type="button" class="btn-small ghost" data-reverse="${e.manual.id}">↶ عكس القيد</button>` : ''}</div>`);
    m.querySelector('[data-print]').onclick = () => table(`قيد ${short(e.opId || e.id)}`, [dmy(e.date), hx(e.title)], ['الحساب', 'مدين', 'دائن'], lines, ['المحاسب', 'المدير']);
    const doc_ = m.querySelector('[data-doc]');
    if (doc_) doc_.onclick = () => { m.remove(); ctx.go(src); };
    const rev = m.querySelector('[data-reverse]');
    if (rev) rev.onclick = () => { m.remove(); ctx.askReverse('قيد يدوي', 'هيتعمل قيد عكسي بتاريخ النهارده، والأصلي يفضل.', (why) => ctx.ops.reverseJournal(e.manual.id, why), draw); };
  }

  function newEntry(d, draft) {
    const lines = draft ? draft.lines.map((l) => ({ account: l.account, debit: l.debit ? l.debit / 100 : '', credit: l.credit ? l.credit / 100 : '' }))
      : [{ account: '5100', debit: '', credit: '' }, { account: '3000', debit: '', credit: '' }];
    const m = popup(draft ? 'مسودة قيد' : 'قيد جديد', `<div class="ac-new"><label>التاريخ<input type="date" value="${todayStr()}" readonly></label><label>الوصف *<input id="j-note" maxlength="200" placeholder="القيد ده ليه؟" value="${hx(draft?.note || '')}"></label>
      <p class="muted">السطور</p><div id="j-lines"></div><label id="j-sup" hidden>المورد *<select id="j-supplier"><option value="">اختار المورد</option>${d.suppliers.map((x) => `<option value="${x.id}" ${x.id === draft?.supplierId ? 'selected' : ''}>${hx(x.name)}</option>`).join('')}</select></label><button type="button" class="rp-link" id="j-add">+ سطر</button><p id="j-hint" class="ac-hint" hidden></p>
      <div class="ac-bal"><b id="j-state"></b><small id="j-total"></small></div><small class="ferr" id="j-msg"></small><div class="ac-dacts"><button type="button" class="btn-primary" id="j-save">ترحيل</button><button type="button" class="btn-small ghost" id="j-keep">حفظ كمسودة</button></div>
      <small class="muted">الخزنة والأقساط والمخزون مش هنا، لأنهم بيتسجلوا من شاشاتهم.</small></div>`);
    const check = () => {
      const dr = sum(lines, (l) => piastres(l.debit)), cr = sum(lines, (l) => piastres(l.credit)), ok = dr > 0 && dr === cr;
      m.querySelector('#j-state').textContent = ok ? '✓ متوازن' : 'غير متوازن';
      m.querySelector('#j-state').className = ok ? 'by-green' : 'by-red';
      m.querySelector('#j-total').textContent = `مدين ${money(dr)} · دائن ${money(cr)}`;
      const sup = sum(lines.filter((l) => l.account === '2000'), (l) => piastres(l.debit) - piastres(l.credit));
      const hint = m.querySelector('#j-hint');
      hint.hidden = !sup;
      m.querySelector('#j-sup').hidden = !lines.some((l) => l.account === '2000');
      hint.textContent = `قبل ما ترحّل: اللي عليك للمورد هي${sup > 0 ? 'قل' : 'زيد'} ${money(sup)}.`;
    };
    const drawLines = () => {
      m.querySelector('#j-lines').innerHTML = lines.map((l, i) => `<div class="ac-jline" data-l="${i}"><select data-k="account" aria-label="الحساب">${MANUAL.map((c) => `<option value="${c}" ${c === l.account ? 'selected' : ''}>${nm(c)}</option>`).join('')}</select>
        <button type="button" data-drop aria-label="امسح السطر" ${lines.length <= 2 ? 'disabled' : ''}>✕</button>
        <input data-k="debit" type="number" min="0" step="0.01" placeholder="مدين" aria-label="مدين" value="${l.debit}"><input data-k="credit" type="number" min="0" step="0.01" placeholder="دائن" aria-label="دائن" value="${l.credit}"></div>`).join('');
      m.querySelectorAll('[data-l]').forEach((row) => {
        const i = Number(row.dataset.l);
        row.querySelectorAll('[data-k]').forEach((el) => el.oninput = () => {
          lines[i][el.dataset.k] = el.value;
          const other = { debit: 'credit', credit: 'debit' }[el.dataset.k];
          if (other && el.value) { lines[i][other] = ''; row.querySelector(`[data-k="${other}"]`).value = ''; }
          check();
        });
        row.querySelector('[data-drop]').onclick = () => { lines.splice(i, 1); drawLines(); };
      });
      m.querySelector('#j-add').hidden = lines.length >= 6;
      check();
    };
    drawLines();
    m.querySelector('#j-add').onclick = () => { lines.push({ account: '4300', debit: '', credit: '' }); drawLines(); };
    const supplierId = () => (lines.some((l) => l.account === '2000') ? m.querySelector('#j-supplier').value : '');
    const cents = () => lines.map((l) => ({ account: l.account, debit: piastres(l.debit), credit: piastres(l.credit) }));
    m.querySelector('#j-keep').onclick = async (ev) => {
      ev.target.disabled = true;
      try {
        await ctx.ops.saveDraft('journalDrafts', draft?.id || '', { note: m.querySelector('#j-note').value.trim(), lines: cents(), supplierId: supplierId() });
        m.remove(); draw();
      } catch (err) { ev.target.disabled = false; m.querySelector('#j-msg').textContent = say(err, 'مش قادر أحفظ المسودة دلوقتي'); }
    };
    m.querySelector('#j-save').onclick = async (ev) => {
      const msg = m.querySelector('#j-msg'), note = m.querySelector('#j-note').value.trim();
      if (!note) { msg.textContent = 'اكتب وصف القيد'; return; }
      ev.target.disabled = true;
      try {
        await ctx.ops.addJournal({ lines: cents(), note, draftId: draft?.id || '', supplierId: supplierId() });
        m.remove(); draw();
      } catch (err) { ev.target.disabled = false; msg.textContent = say(err, 'مش قادر أحفظ القيد دلوقتي'); }
    };
  }

  // ===== الفترات والإقفال =====
  async function periods() {
    const d = await load(), today = todayStr(), year = today.slice(0, 4);
    const [cfg, recon, pending, log] = await Promise.all([doc('main'), reconcileData(d, today), all('pendingExpenses'), all('periodLog')]);
    const lockDate = cfg.lockDate || '', hard = cfg.hardLockDate || '';
    const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
    const closed = (ym) => monthEnd(ym) <= lockDate;
    const lockable = (ym) => !closed(ym) && monthEnd(ym) <= maxLockDate(today);
    const last = addMonths(today.slice(0, 7), -1);
    const target = state.month && lockable(state.month) ? state.month : (lockable(last) ? last : '');
    const cells = state.quarters ? [0, 1, 2, 3].map((q) => ({ ym: months[q * 3 + 2], label: `الربع ${q + 1}` })) : months.map((ym) => ({ ym, label: monthName(ym) }));
    const year_ = balances(within(d.entries, year + '-01-01', year + '-12-31'));
    const revenue = -sum(['4000', '4050', '4100', '4200', '4300'], (c) => year_[c] || 0), profit = profitOf(year_);
    const matched = recon.filter((r) => !r.diff).length;
    const check = (ok, title, note, btn = '', go = '') => `<div class="ac-need"><i style="--c:${ok ? '#10b981' : '#f59e0b'}">${ok ? '✓' : '!'}</i><span><b>${title}</b><small>${note}</small></span>${btn ? `<button type="button" class="btn-small ghost" data-go="${go}">${btn}</button>` : ''}</div>`;
    paint(head('الفترات والإقفال', 'القفل بيمنع أي تعديل في شهر خلص حسابه')
      + `<section class="dpanel"><div class="ac-lhead"><h3>${state.quarters ? 'أرباع' : 'شهور'} ${year}</h3>${chips('view', [['m', 'شهور'], ['q', 'أرباع']], state.quarters ? 'q' : 'm')}</div>
        <div class="ac-months ${state.quarters ? 'q' : ''}">${cells.map((c) => `<button type="button" data-month="${c.ym}" class="${closed(c.ym) ? 'closed' : 'open'} ${c.ym === target ? 'on' : ''}" ${lockable(c.ym) ? '' : 'disabled'} title="${closed(c.ym) ? (monthEnd(c.ym) <= hard ? 'قفل نهائي' : 'قفل مبدئي') : 'مفتوح'}">${closed(c.ym) ? '🔒 ' : ''}${c.label}</button>`).join('')}</div>
        <small class="muted">أخضر = مقفول · أصفر = مفتوح${lockDate ? ` · مقفول لحد ${dmy(lockDate)}` : ''}</small></section>
      <div class="ac-two"><section class="dpanel"><h3>1 · راجع قبل القفل</h3>${check(matched === recon.length, `المطابقة: ${matched} من ${recon.length}`, matched === recon.length ? 'كله مطابق' : recon.filter((r) => r.diff).map((r) => `${r.title} فيه فرق ${money(r.diff)}`).join('، '), matched === recon.length ? '' : 'شوف', 'accounting.reconcile')}
          ${check(!pending.length, pending.length ? `${pending.length} مصروف ما اتدفعش` : 'مفيش مصروف مستني', pending.length ? 'لو دفعته بعد القفل هيتسجل بتاريخ يوم الدفع' : 'كل المصاريف مدفوعة', pending.length ? 'سداد' : '', 'finance.expenses')}</section>
        <section class="dpanel"><h3>2 · اختار نوع القفل واقفل</h3>
          <label class="ac-kind"><input type="radio" name="pd-kind" value="soft" checked><span><b>مبدئي</b><small>المدير يقدر يفتحه بسبب</small></span></label>
          <label class="ac-kind"><input type="radio" name="pd-kind" value="hard"><span><b>نهائي</b><small>ما يتفتحش خالص</small></span></label>
          <p class="ac-hint">آخر تاريخ ينفع تقفله <b>${dmy(maxLockDate(today))}</b>. الشهر الحالي واللي جاي مش بيتقفلوا.</p>
          <button type="button" class="btn-primary" id="pd-save" ${target ? '' : 'disabled'}>${target ? `قفل لحد آخر ${monthName(target)}` : 'مفيش شهر يتقفل دلوقتي'}</button>
          <button type="button" class="btn-small ghost" id="pd-open" ${lockDate && lockDate > hard ? '' : 'disabled'}>إعادة فتح شهر · السبب إجباري</button><small class="ferr" id="pd-msg"></small></section></div>
      ${log.length ? `<section class="dpanel" id="pd-log"><h3>سجل القفل والفتح</h3>${log.sort((x, y) => (y.at?.seconds || 0) - (x.at?.seconds || 0)).slice(0, 8).map((x) => `<div class="sl-row"><span>${x.action === 'lock' ? `🔒 قفل ${x.kind === 'hard' ? 'نهائي' : 'مبدئي'}` : '🔓 إعادة فتح'} · ${monthName(x.month)}${x.reason ? ` · ${hx(x.reason)}` : ''}</span><b>${hx(d.users.get(x.by) || '')}</b></div>`).join('')}</section>` : ''}
      <section class="dpanel"><h3>حساب سنة ${year}</h3><div class="sl-row"><span>المبيعات والفوايد</span><b>${num(revenue)}</b></div><div class="sl-row"><span>التكلفة والمصروفات</span><b class="by-red">${num(profit - revenue)}</b></div><div class="sl-row"><span>صافي السنة</span><b class="${profit < 0 ? 'by-red' : 'by-green'}">${num(profit)}</b></div>
        <small class="muted">توزيع أرباح الشركاء من شاشة الشركاء.</small></section>`);
    onChips(viewEl, 'view', (v) => { state.quarters = v === 'q'; draw(); });
    on('[data-month]', (el) => { state.month = el.dataset.month; draw(); });
    const fail_ = (err) => { viewEl.querySelector('#pd-msg').textContent = say(err, 'مش قادر أحفظ القفل'); };
    on('#pd-save', async (el) => {
      el.disabled = true;
      const kind = viewEl.querySelector('[name="pd-kind"]:checked').value;
      const note = kind === 'hard' ? 'القفل النهائي مش بيتفتح تاني.' : 'تقدر تفتحه تاني بسبب.';
      if (!await ctx.ask(`تقفل لحد آخر ${monthName(target)}؟`, `${note} أي عملية بتاريخ قبل كده هتترفض.`, 'قفل', true)) { el.disabled = false; return; }
      try { await ctx.ops.lockPeriod(target, kind); draw(); } catch (err) { el.disabled = false; fail_(err); }
    });
    on('#pd-open', () => {
      const openable = months.filter((ym) => closed(ym) && `${ym}-01` > hard);
      const last_ = lockDate.slice(0, 7), list = openable.includes(last_) ? openable : [...openable, last_];
      const m = popup('إعادة فتح شهر', `<label>من شهر<select id="po-month">${list.map((ym) => `<option value="${ym}" ${ym === last_ ? 'selected' : ''}>${monthName(ym, true)}</option>`).join('')}</select></label>
        <p class="ac-hint warn">الشهر ده وكل اللي بعده هيتفتحوا.</p><label>السبب *<input id="po-why" maxlength="200" placeholder="ليه بتفتحه؟"></label><small class="ferr" id="po-msg"></small><button type="button" class="btn-primary" id="po-ok">افتح</button>`);
      m.querySelector('#po-ok').onclick = async (ev) => {
        ev.target.disabled = true;
        try { await ctx.ops.reopenPeriod(m.querySelector('#po-month').value, m.querySelector('#po-why').value); m.remove(); draw(); }
        catch (err) { ev.target.disabled = false; m.querySelector('#po-msg').textContent = say(err, 'مش قادر أفتح الشهر'); }
      };
    });
  }

  // ===== المطابقات =====
  async function reconcile() {
    const d = await load(), asOf = state.recon || todayStr();
    const [list, history] = await Promise.all([reconcileData(d, asOf), all('reconciliations')]);
    paint(head('المطابقات', 'بنقارن رقم الحسابات بالرقم الفعلي، ولو فيه فرق نقولك من فين', '<button type="button" class="btn-primary" id="rc-run">طابق دلوقتي</button>')
      + `<label class="ac-asof">حتى تاريخ<input id="rc-date" type="date" value="${asOf}" max="${todayStr()}"></label>
      <div class="ac-recon">${list.map((r) => `<section class="dpanel ${r.diff ? 'diff' : ''}" data-recon="${r.key}"><div class="ac-lhead"><h3>${r.title}</h3><span class="cbadge ${r.diff === null ? 'mute' : r.diff ? 'warn' : 'ok'}">${r.diff === null ? 'لتاريخ النهارده بس' : r.diff ? `فرق ${money(r.diff)}` : '✓ مطابق'}</span></div>
        <div class="sl-row"><span>في الحسابات</span><b>${num(r.book)}</b></div><div class="sl-row"><span>في الواقع</span><b>${r.real === null ? '—' : num(r.real)}</b></div><small class="muted">${r.note}</small>
        ${r.diff ? `<p class="ac-hint warn"><b>السبب:</b> ${r.why}${r.entry ? ` <button type="button" class="rp-link" data-entry="${r.entry}">افتح القيد ‹</button>` : ''}</p>` : ''}</section>`).join('')}</div>
      ${history.length ? `<section class="dpanel" id="rc-log"><h3>سجل المطابقات</h3>${history.sort((x, y) => (y.at?.seconds || 0) - (x.at?.seconds || 0)).slice(0, 8).map((h) => { const bad = h.results.filter((r) => r.diff); return `<div class="sl-row"><span>${dmy(h.asOf)} · ${hx(d.users.get(h.by) || '')}</span><span class="cbadge ${bad.length ? 'warn' : 'ok'}">${bad.length ? `فرق ${money(sum(bad, (r) => Math.abs(r.diff)))}` : '✓ مطابق'}</span></div>`; }).join('')}</section>` : ''}`);
    // «طابق دلوقتي» بيسجل النتيجة في السجل
    on('#rc-run', async (el) => {
      el.disabled = true; state.recon = '';
      try { await ctx.ops.saveReconciliation(await reconcileData(await load(), todayStr())); } catch (err) { console.error(err); }
      draw();
    });
    on('#rc-date', (el) => { state.recon = el.value >= todayStr() ? '' : el.value; draw(); }, 'onchange');
    on('[data-entry]', (el) => detail(d, d.entries.find((e) => e.id === el.dataset.entry)));
  }

  // ===== الإعدادات =====
  async function settings() {
    const cfg = await doc('accounting');
    const options = (cur) => ['2000', '3000', '4300', '5100', '5200'].map((c) => `<option value="${c}" ${c === cur ? 'selected' : ''}>${nm(c)}</option>`).join('');
    paint(head('إعدادات الحسابات', 'بتتظبط مرة في الأول، وغالباً مش هترجع لها', '<button type="button" class="btn-primary" id="as-save">حفظ الإعدادات</button>')
      + `<div class="ac-two"><section class="dpanel"><h3>حساب السندات الافتراضي</h3><label>سند القبض يتحسب تحت<select id="as-r">${options(cfg.receiptAccount || '4300')}</select></label><label>سند الصرف يتحسب تحت<select id="as-p">${options(cfg.paymentAccount || '5200')}</select></label><small class="muted" id="as-msg"></small></section>
        <section class="dpanel"><h3>حسابات كل عملية</h3>${[['المبيعات', nm('4000')], ['فوايد التقسيط', nm('4100')], ['الغرامات', nm('4200')], ['المصروفات', nm('5100')], ['الخزنة والعملاء والمخزون والموردين', 'ثابتين 🔒']].map(([k, v]) => `<div class="sl-row"><span>${k}</span><b>${v}</b></div>`).join('')}
          <p class="ac-hint">الأربعة الثابتين عشان المطابقة ما تتلخبطش.</p></section></div>`);
    on('#as-save', async () => {
      const msg = viewEl.querySelector('#as-msg');
      try { await ctx.ops.saveSettings('accounting', { receiptAccount: viewEl.querySelector('#as-r').value, paymentAccount: viewEl.querySelector('#as-p').value }); msg.textContent = 'تم الحفظ ✓'; }
      catch { msg.textContent = 'الحفظ للمدير بس'; }
    });
  }

  const reports = createReports({ ...ctx, state, load, head, periodBar, paint, on, money, num, signed, table, download, redraw: () => draw() });
  const PAGES = { 'accounting.summary': summary, 'accounting.chart': chart, 'accounting.journal': journal, 'accounting.reports': () => reports.render(), 'accounting.periods': periods, 'accounting.reconcile': reconcile, 'accounting.settings': settings };
  // لو المستخدم ساب الصفحة أثناء التحميل ما نرسمش فوق غيرها
  async function draw() {
    if (document.body.dataset.page !== page) return;
    await PAGES[page]();
  }

  return {
    async render(key) {
      page = key;
      Object.assign(state, { find: '', shown: 40, report: '' });
      viewEl.innerHTML = '<p class="muted">جاري الحساب...</p>';
      await draw();
    },
  };
}
