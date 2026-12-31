// التقارير المحاسبية: معرض أسئلة، وكل تقرير في صفحته بطباعة و Excel وواتساب
import { empty, chips, onChips, dm, dmy, sum } from './ui-kit.js?v=59c9e3ff3901';
import { NAMES, nm, GROUPS, sideOf, balances, profitOf, within, periodOf, change, cashFlow, toCsv } from './accounting-book.js?v=59c9e3ff3901';

const GALLERY = [
  ['كسبت ولا خسرت؟', [['income', 'قائمة الدخل', 'المبيعات ناقص التكلفة والمصاريف']]],
  ['عندي وعليا إيه؟', [['balance', 'المركز المالي', 'الأصول والخصوم ورأس المال'], ['assets', 'سجل الأصول الثابتة', 'كل أصل وإهلاكه']]],
  ['الفلوس راحت فين؟', [['cashflow', 'التدفق النقدي', 'من أول المدة لآخرها'], ['cashmoves', 'حركة النقدية', 'كل خزنة وبنك'], ['receipts', 'المقبوضات', 'بالطرف أو الموظف أو الخزنة'], ['payments', 'المدفوعات', 'بالطرف أو النوع أو الخزنة'], ['expenses', 'المصروفات', 'بالتصنيف أو الموظف']]],
  ['للمحاسب', [['tb', 'ميزان المراجعة', 'كل الحسابات مدين ودائن'], ['book', 'دفتر اليومية', 'القيود بالتاريخ'], ['summary', 'ملخص اليومية', 'القيود حسب النوع'], ['ledger', 'دفتر الأستاذ', 'كل حساب بحركته'], ['account', 'حركة حساب', 'حساب واحد في مدة'], ['tree', 'شجرة الحسابات', 'الدليل للطباعة']]],
];
const TITLES = Object.fromEntries(GALLERY.flatMap(([, l]) => l.map(([k, t, s]) => [k, [t, s]])));
const BY = { receipts: [['name', 'الطرف'], ['by', 'الموظف'], ['box', 'الخزنة'], ['date', 'المدة']], payments: [['name', 'الطرف'], ['source', 'نوع الصرف'], ['by', 'الموظف'], ['box', 'الخزنة'], ['date', 'المدة']],
  expenses: [['category', 'التصنيف'], ['box', 'الخزنة'], ['by', 'الموظف'], ['date', 'المدة']] };

export function createReports(ctx) {
  const { viewEl, hx, todayStr, state, load, head, periodBar, paint, on, money, num, table, download } = ctx;
  const group = {};

  const card = (title, inner) => `<section class="dpanel">${title ? `<h3>${title}</h3>` : ''}${inner}</section>`;
  const grid = (t) => (t.rows.length ? `<div class="table-wrap" data-all><table><thead><tr>${t.heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r, i) => `<tr class="${t.bold?.includes(i) ? 'ac-strong' : ''}">${r.map((c) => `<td>${hx(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : empty('مفيش حركة في الفترة'));
  const line = (k, v, cls = '') => `<div class="sl-row ${cls}"><span>${k}</span><b>${v}</b></div>`;

  function gallery() {
    paint(head('التقارير المحاسبية', 'اختار السؤال اللي عايز إجابته') + GALLERY.map(([q, list], g) => `<h3 class="ac-h">${q}</h3><div class="ac-tiles">${list.map(([k, t, s]) => `<button type="button" data-report="${k}" style="--c:${['#10b981', '#8b5cf6', '#f59e0b', '#3b82f6'][g]}"><i>${['📈', '⚖️', '💵', '🧮'][g]}</i><span><b>${t}</b><small>${s}</small></span><em>‹</em></button>`).join('')}</div>`).join(''));
    on('[data-report]', (b) => {
      const k = b.dataset.report;
      if (k === 'assets') return ctx.go('fixedAssets.register');
      if (k === 'account') return ctx.go('accounting.chart');
      state.report = k; state.find = ''; render();
    });
  }

  // كل تقرير بيرجع: html للعرض، و tables للطباعة والتصدير
  const builders = {
    async income({ entries, expenses }, p) {
      const cur = balances(within(entries, p.from, p.to)), prev = balances(within(entries, p.prevFrom, p.prevTo));
      const rev = (b) => -sum(['4000', '4050', '4100', '4200', '4300'], (c) => b[c] || 0);
      const spent = (from, to) => { const m = {}; for (const e of expenses) if (e.date >= from && e.date <= to) m[e.category || 'تانية'] = (m[e.category || 'تانية'] || 0) + e.amount; return m; };
      const a = spent(p.from, p.to), z = spent(p.prevFrom, p.prevTo);
      const cats = [...new Set([...Object.keys(a), ...Object.keys(z)])];
      const rest = (b, m) => (b['5100'] || 0) - sum(Object.values(m), (v) => v);
      const items = [
        ...['4000', '4050', '4100', '4200', '4300'].map((c) => [nm(c), -(cur[c] || 0), -(prev[c] || 0), 1]),
        [nm('5000'), cur['5000'] || 0, prev['5000'] || 0, -1],
        ['مجمل الربح', rev(cur) - (cur['5000'] || 0), rev(prev) - (prev['5000'] || 0), 1, true],
        ...cats.map((c) => [c, a[c] || 0, z[c] || 0, -1]),
        ['مصروفات تانية', rest(cur, a), rest(prev, z), -1],
        ...['5200', '5300', '5400'].map((c) => [nm(c), cur[c] || 0, prev[c] || 0, -1]),
        ['صافي الربح', profitOf(cur), profitOf(prev), 1, true],
      ].filter((r) => r[4] || r[1] || r[2]);
      const badge = (now, before, good) => { const c = change(now, before); return c === null ? '<span class="cbadge mute">—</span>' : `<span class="cbadge ${!c ? 'mute' : c * good > 0 ? 'ok' : 'bad'}">${c < 0 ? '▼' : '▲'} ${Math.abs(c)}%</span>`; };
      const costs = [...cats.map((c) => [c, a[c] || 0]), ...['5200', '5300', '5400'].map((c) => [nm(c), cur[c] || 0]), ['تانية', rest(cur, a)]].filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]);
      const top = Math.max(1, ...costs.map((x) => x[1]));
      const html = `<div class="ac-two wide">${card('', `<div class="ac-cmp"><div class="ac-cmp-h"><span>البند</span><span>${p.label}</span><span>${p.prevLabel}</span><span>التغيير</span></div>${items.map(([k, now, before, good, strong]) => `<div class="${strong ? 'ac-strong' : ''}"><span>${hx(k)}</span><span>${num(now)}</span><span class="muted">${num(before)}</span><span>${badge(now, before, good)}</span></div>`).join('')}</div>`)}
        ${card('مصاريفك راحت فين', (costs.map(([k, v]) => `<div class="ac-hbar"><span>${hx(k)}</span><i><em style="width:${Math.round(v / top * 100)}%"></em></i><b>${money(v)}</b></div>`).join('') || '<p class="muted">مفيش مصاريف</p>')
          + (rev(cur) > 0 ? `<p class="ac-hint">من كل 100 جنيه مبيعات وفوايد، ${profitOf(cur) < 0 ? 'بتخسر' : 'بيفضل لك'} <b>${Math.abs(Math.round(profitOf(cur) / rev(cur) * 100))} جنيه</b>.</p>` : ''))}</div>`;
      return { html, tables: [{ heads: ['البند', p.label, p.prevLabel], rows: items.map((r) => [r[0], num(r[1]), num(r[2])]) }] };
    },

    async balance({ entries }, p) {
      const to = p.to > todayStr() ? todayStr() : p.to;
      const b = balances(entries.filter((e) => e.date <= to)), profit = profitOf(b);
      const part = (title, rows) => ({ title: `${title}: ${num(sum(rows, (r) => r[1]))}`, rows: rows.filter((r) => r[1]), total: sum(rows, (r) => r[1]) });
      const assets = part('الأصول', [[nm('1000'), b['1000'] || 0], [nm('1100'), b['1100'] || 0], ['يُطرح: فوايد مؤجلة', b['2210'] || 0], [nm('1200'), b['1200'] || 0], [nm('1500'), (b['1500'] || 0) + (b['1550'] || 0)]]);
      const liab = part('الخصوم', ['2000', '2200', '2300'].map((c) => [nm(c), -(b[c] || 0)]));
      const equity = part('حقوق الملكية', [[nm('3000'), -(b['3000'] || 0)], ['صافي الربح', profit]]);
      const ok = assets.total === liab.total + equity.total;
      const html = card(`المركز المالي في ${dmy(to)}`, [[assets, '#3b82f6'], [liab, '#f43f5e'], [equity, '#f59e0b']].map(([s, c]) => line(s.title.split(':')[0], num(s.total), 'ac-sec').replace('class="sl-row ac-sec"', `class="sl-row ac-sec" style="color:${c}"`) + s.rows.map(([k, v]) => line(k, num(v))).join('')).join('')
        + `<p class="ac-hint ${ok ? 'good' : 'warn'}">${ok ? '✓ متوازن' : 'غير متوازن'}: ${num(assets.total)} = ${num(liab.total)} + ${num(equity.total)}</p>`);
      return { html, tables: [assets, liab, equity].map((s) => ({ title: s.title, heads: ['البند', 'المبلغ'], rows: s.rows.map(([k, v]) => [k, num(v)]) })) };
    },

    async cashflow({ entries }, p) {
      const f = cashFlow(entries, p.from, p.to), r = f.rows;
      const rows = [['فلوس أول المدة', f.opening], ['من الشغل', f.business, true], ['تحصيل أقساط وغرامات', r.collect], ['بيع كاش', r.sale], ['دفعات الموردين', r.supplier], ['مصروفات مدفوعة', r.expense], ['حركات تانية', r.other],
        ['استثمار', r.asset, true], ['شراء وبيع أصول', r.asset], ['رأس المال', r.partner, true], ['إيداع أو سحب', r.partner], ['فلوس آخر المدة', f.closing, true]];
      const html = card(`التدفق النقدي · ${p.label}`, rows.map(([k, v, strong]) => line(k, num(v), strong ? 'ac-sec' : v < 0 ? 'neg' : '')).join(''));
      return { html, tables: [{ heads: ['البند', 'المبلغ'], rows: rows.map(([k, v]) => [k, num(v)]) }] };
    },

    async tb({ entries }, p) {
      const to = p.to > todayStr() ? todayStr() : p.to, b = balances(entries.filter((e) => e.date <= to));
      const list = Object.keys(NAMES).filter((c) => b[c]);
      const dr = sum(list, (c) => Math.max(0, b[c])), cr = sum(list, (c) => Math.max(0, -b[c]));
      const t = { heads: ['الحساب', 'مدين', 'دائن'], rows: [...list.map((c) => [nm(c), b[c] > 0 ? money(b[c]) : '', b[c] < 0 ? money(b[c]) : '']), ['الإجمالي', money(dr), money(cr)]], bold: [list.length] };
      return { html: card(`ميزان المراجعة في ${dmy(to)}`, grid(t) + `<p class="ac-hint ${dr === cr ? 'good' : 'warn'}">${dr === cr ? '✓ المدين = الدائن' : 'فيه فرق ' + money(dr - cr)}</p>`), tables: [t] };
    },

    async book({ entries }, p) {
      const list = within(entries, p.from, p.to).reverse();
      const side = (e, k) => [...new Set(e.lines.filter((l) => l[k]).map((l) => nm(l.account)))].join('، ');
      const t = { heads: ['التاريخ', 'البيان', 'مدين', 'دائن', 'المبلغ'], rows: list.map((e) => [dm(e.date), e.title, side(e, 'debit'), side(e, 'credit'), money(e.total)]) };
      return { html: card('', list.map((e) => `<div class="sl-row"><span><b>${dm(e.date)} · ${hx(e.title)}</b><small class="muted"> مدين ${side(e, 'debit')} · دائن ${side(e, 'credit')}</small></span><b>${money(e.total)}</b></div>`).join('') || empty('مفيش قيود')), tables: [t] };
    },

    async summary({ entries }, p) {
      const count = {};
      for (const e of within(entries, p.from, p.to)) count[e.source] = (count[e.source] || 0) + 1;
      const list = Object.entries(count).sort((a, b) => b[1] - a[1]), top = list[0]?.[1] || 1, total = sum(list, (x) => x[1]);
      return { html: card(`ملخص اليومية حسب النوع · ${total} قيد`, list.map(([k, v]) => `<div class="ac-hbar"><span>${k}</span><i><em style="width:${Math.round(v / top * 100)}%"></em></i><b>${v}</b></div>`).join('') || empty('مفيش قيود')), tables: [{ heads: ['النوع', 'عدد القيود'], rows: list }] };
    },

    async ledger({ entries }, p) {
      const tables = Object.keys(NAMES).map((c) => {
        let running = 0, rows = [];
        for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
          const v = sum(e.lines.filter((l) => l.account === c), (l) => (l.debit || 0) - (l.credit || 0)) * sideOf(c);
          if (!v || e.date > p.to) continue;
          running += v;
          if (e.date >= p.from) rows.push([dm(e.date), e.title, num(v), num(running)]);
        }
        return { title: nm(c), heads: ['التاريخ', 'الحركة', 'المبلغ', 'الرصيد'], rows };
      }).filter((t) => t.rows.length);
      return { html: tables.map((t) => card(t.title, grid(t))).join('') || empty('مفيش حركة'), tables };
    },

    async tree({ entries }) {
      const b = balances(entries);
      const tables = GROUPS.map((g) => ({ title: g.title, heads: ['الرقم', 'الحساب', 'الرصيد'], rows: g.codes.map((c) => [c, nm(c), num(g.sign * (b[c] || 0))]) }));
      return { html: `<div class="ac-recon">${tables.map((t) => card(t.title, grid(t))).join('')}</div>`, tables };
    },

    async cashmoves(d, p) {
      const moves = await cashRows(d, p);
      const boxes = [...new Set(moves.map((m) => m.box))];
      const tables = boxes.map((box) => {
        const list = moves.filter((m) => m.box === box);
        return { title: `${box} · دخل ${money(sum(list, (m) => Math.max(0, m.delta)))} · خرج ${money(sum(list, (m) => Math.min(0, m.delta)))}`, heads: ['التاريخ', 'الحركة', 'دخل', 'خرج'], rows: list.map((m) => [dm(m.date), m.title, m.delta > 0 ? money(m.delta) : '', m.delta < 0 ? money(m.delta) : '']) };
      });
      return { html: tables.map((t) => card(t.title, grid(t))).join('') || empty('مفيش حركة في الفترة'), tables };
    },

    receipts: (d, p) => grouped('receipts', d, p, (m) => m.delta > 0 && !m.transfer),
    payments: (d, p) => grouped('payments', d, p, (m) => m.delta < 0 && !m.transfer),
    expenses: (d, p) => grouped('expenses', d, p, (m) => m.category !== undefined),
  };

  async function cashRows(d, p) {
    const [moves, boxes] = await Promise.all([ctx.repo.all('cashMovements').catch(() => []), ctx.cashBalancesByAccount()]);
    const boxName = new Map(boxes.map((b) => [b.id, b.name]));
    const byOp = new Map(d.entries.filter((e) => e.opId).map((e) => [e.opId, e]));
    const expense = new Map(d.expenses.map((x) => [x.opId, x]));
    return moves.filter((m) => m.date >= p.from && m.date <= p.to && m.delta).map((m) => {
      const e = byOp.get(m.opId), x = expense.get(m.opId);
      return { date: m.date, delta: m.delta, box: boxName.get(m.accountId) || 'الخزنة', title: e?.title || 'تحويل بين الخزن', source: e?.source || 'تحويل', name: e?.name || e?.source || 'تحويل', by: d.users.get(m.by) || '—', transfer: !e, category: x ? x.category || 'تانية' : undefined };
    }).sort((a, b) => b.date.localeCompare(a.date));
  }

  async function grouped(kind, d, p, keep) {
    const by = group[kind] || BY[kind][0][0];
    const list = (await cashRows(d, p)).filter(keep);
    const sums = new Map();
    for (const m of list) { const k = by === 'date' ? dmy(m.date) : m[by] || '—'; const v = sums.get(k) || [0, 0]; v[0] += 1; v[1] += Math.abs(m.delta); sums.set(k, v); }
    const rows = [...sums].sort((a, b) => b[1][1] - a[1][1]).map(([k, [n, v]]) => [k, n, money(v)]);
    const total = sum(list, (m) => Math.abs(m.delta));
    const head_ = BY[kind].find((x) => x[0] === by)[1];
    const tables = [{ title: 'ملخص', heads: [head_, 'العدد', 'المبلغ'], rows: [...rows, ...(rows.length ? [['الإجمالي', list.length, money(total)]] : [])], bold: [rows.length] },
      { title: 'تفاصيل', heads: ['التاريخ', 'الحركة', 'الخزنة', 'المبلغ'], rows: list.map((m) => [dm(m.date), m.title, m.box, money(m.delta)]) }];
    return { html: card('حسب', chips('by', BY[kind], by)) + tables.map((t) => card(t.title, grid(t))).join(''), tables, after: () => onChips(viewEl, 'by', (v) => { group[kind] = v; render(); }) };
  }

  async function render() {
    if (!state.report) return gallery();
    const key = state.report, [title, sub] = TITLES[key];
    const d = await load(), p = periodOf(state.per, todayStr(), state.from, state.to);
    const out = await builders[key](d, p);
    if (state.report !== key || document.body.dataset.page !== 'accounting.reports') return;
    paint(`<button type="button" class="ac-back" data-gallery>‹ رجوع للتقارير</button>`
      + head(title, sub, '<button type="button" class="btn-small ghost" id="ac-print">🖨 طباعة</button><button type="button" class="btn-small ghost" id="ac-csv">Excel</button><button type="button" class="btn-small ghost" id="ac-wa">واتساب</button>')
      + (key === 'tree' ? '' : periodBar()) + out.html);
    out.after?.();
    on('[data-gallery]', () => { state.report = ''; render(); });
    const meta = key === 'tree' ? dmy(todayStr()) : p.label;
    on('#ac-print', () => {
      const [first, ...rest] = out.tables;
      const more = rest.map((t) => `<h4>${hx(t.title || '')}</h4><table><thead><tr>${t.heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${hx(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('');
      table(title, [meta, first?.title || ''].filter(Boolean).map(hx), first?.heads || [], (first?.rows || []).map((r) => r.map((c) => hx(c))), [], more);
    });
    on('#ac-csv', () => download(`dafq-${key}-${todayStr()}.csv`, toCsv(out.tables)));
    // رسالة جاهزة، والمستخدم هو اللي بيختار يبعتها لمين
    on('#ac-wa', () => {
      const text = [`${title} · ${meta}`, ...out.tables.flatMap((t) => [t.title || '', ...t.rows.slice(0, 30).map((r) => r.filter((c) => c !== '').join(' · '))])].filter(Boolean).join('\n');
      window.open('https://wa.me/?text=' + encodeURIComponent(text.slice(0, 3000)), '_blank', 'noopener');
    });
  }

  return { render };
}
