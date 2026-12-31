// أسماء الحسابات ومجموعاتها، وحسابات شاشات «الحسابات». كل الأرقام بالقروش
export const NAMES = { 1000: 'الخزن والبنوك', 1100: 'أقساط العملاء', 1200: 'المخزون', 1500: 'الأصول الثابتة', 1550: 'إهلاك الأصول', 2000: 'الموردين', 2200: 'بضاعة لسه ما اتسلمتش',
  2210: 'فوايد مؤجلة', 2300: 'مقدمات العملاء', 3000: 'رأس المال', 4000: 'المبيعات', 4050: 'مرتجعات المبيعات', 4100: 'فوايد التقسيط', 4200: 'الغرامات',
  4300: 'إيرادات تانية', 5000: 'تكلفة البضاعة', 5100: 'المصروفات', 5200: 'مدفوعات تانية', 5300: 'الإهلاك', 5400: 'فروق الجرد والمرتجعات' };
export const nm = (code) => NAMES[code] || code;

// sign: ١ الرصيد الطبيعي مدين، -١ دائن
export const GROUPS = [
  { key: 'assets', title: 'عندك وليك (أصول)', codes: ['1000', '1100', '1200', '1500', '1550', '2210'], sign: 1, open: true },
  { key: 'liab', title: 'عليك (خصوم)', codes: ['2000', '2200', '2300'], sign: -1, open: true },
  { key: 'equity', title: 'رأس المال والأرباح', codes: ['3000'], sign: -1, open: true, profit: true },
  { key: 'sales', title: 'المبيعات', codes: ['4000', '4050', '4100', '4200', '4300'], sign: -1 },
  { key: 'cost', title: 'تكلفة البضاعة', codes: ['5000'], sign: 1 },
  { key: 'exp', title: 'المصروفات', codes: ['5100', '5200', '5300', '5400'], sign: 1 },
];
export const sideOf = (code) => (GROUPS.find((g) => g.codes.includes(code))?.sign) || 1;

export const balances = (entries) => {
  const b = {};
  for (const e of entries) for (const l of e.lines) b[l.account] = (b[l.account] || 0) + (l.debit || 0) - (l.credit || 0);
  return b;
};
export const profitOf = (b) => -['4000', '4050', '4100', '4200', '4300', '5000', '5100', '5200', '5300', '5400'].reduce((t, c) => t + (b[c] || 0), 0);
export const within = (entries, from, to) => entries.filter((e) => e.date >= from && e.date <= to);

const iso = (d) => d.toISOString().slice(0, 10);
const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
export const monthEnd = (ym) => iso(utc(+ym.slice(0, 4), +ym.slice(5, 7), 0));
export const addMonths = (ym, n) => iso(utc(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).slice(0, 7);
export const monthName = (ym, year = false) => new Date(ym + '-15T12:00:00Z').toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });

// الفترة المختارة والفترة اللي قبلها للمقارنة
export function periodOf(per, today, from = '', to = '') {
  const ym = today.slice(0, 7), y = +today.slice(0, 4);
  if (per === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, prevFrom: `${y - 1}-01-01`, prevTo: `${y - 1}-12-31`, label: `سنة ${y}`, prevLabel: `${y - 1}` };
  if (per === 'custom') {
    const a = from || ym + '-01', z = to || today;
    const days = Math.round((Date.parse(z) - Date.parse(a)) / 864e5) + 1;
    const shift = (d, n) => iso(new Date(Date.parse(d) - n * 864e5));
    return { from: a, to: z, prevFrom: shift(a, days), prevTo: shift(a, 1), label: `من ${a} إلى ${z}`, prevLabel: 'اللي قبلها' };
  }
  const m = per === 'last' ? addMonths(ym, -1) : ym, prev = addMonths(m, -1);
  return { from: m + '-01', to: monthEnd(m), prevFrom: prev + '-01', prevTo: monthEnd(prev), label: monthName(m, true), prevLabel: monthName(prev) };
}

export const change = (now, before) => (before ? Math.round((now - before) / Math.abs(before) * 100) : null);

// التدفق النقدي: كل حركة على الخزنة متصنفة حسب الحساب المقابل
export function cashFlow(entries, from, to) {
  let opening = 0;
  const rows = { collect: 0, sale: 0, supplier: 0, expense: 0, other: 0, asset: 0, partner: 0 };
  for (const e of entries) {
    const cash = e.lines.filter((l) => l.account === '1000').reduce((t, l) => t + (l.debit || 0) - (l.credit || 0), 0);
    if (!cash) continue;
    if (e.date < from) { opening += cash; continue; }
    if (e.date > to) continue;
    const has = (...c) => e.lines.some((l) => c.includes(l.account));
    const key = has('1500') ? 'asset' : has('3000') ? 'partner' : has('1100', '2300', '4200') ? 'collect' : has('4000', '4050') ? 'sale'
      : has('2000') ? 'supplier' : has('5100', '5200') ? 'expense' : 'other';
    rows[key] += cash;
  }
  const business = rows.collect + rows.sale + rows.supplier + rows.expense + rows.other;
  return { opening, rows, business, closing: opening + business + rows.asset + rows.partner };
}

export const toCsv = (tables) => '﻿' + tables.map((t) => [t.title ? [t.title] : null, t.heads, ...t.rows].filter(Boolean)
  .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')).join('\r\n\r\n');
