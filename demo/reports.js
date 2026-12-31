// التقارير والإعدادات: تقارير بفترة، وتصدير CSV، ورسائل واتساب بقوالب
export function inRange(date, from, to) {
  return date >= from && date <= to;
}

export function periodReport({ contracts, payments, purchases, expenses, returns = [], advances = [], reversals = [], cashSales = [], discounts = [] }, from, to) {
  const sales = contracts.filter(c => inRange(c.saleDate || c.startDate || '', from, to));
  const pays = payments.filter(p => inRange(p.date, from, to));
  const buys = purchases.filter(p => inRange(p.date, from, to));
  const exps = expenses.filter(e => inRange(e.date, from, to));
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const returned = sum(returns.filter(r => inRange(r.date, from, to)), r => r.value || 0);
  // البيع الكاش: البيع ناقص مرتجعه، كل واحد بتاريخه
  const cash = sum(cashSales.filter(x => inRange(x.date, from, to)), x => (x.kind === 'return' ? -x.amount : x.amount));
  // العقود الملغاة بتتخصم في تاريخ الإلغاء، من غير ما شهر البيع يتغير
  const cancels = reversals.filter(r => r.type === 'contract' && inRange(r.date, from, to));
  const cancelled = sum(cancels, r => r.netTotal);
  const returnedInterest = sum(returns.filter(r => inRange(r.date, from, to)), r => r.interestCancelled || 0);
  // إيصال الدفعة المقدمة فلوس اتحصلت فعلاً (المردود للعميل مبيتحسبش)
  const advanced = sum(advances.filter(a => a.status !== 'refunded' && inRange(a.date || '', from, to)), a => a.amount);
  const earlyOff = sum(discounts.filter(x => inRange(x.date, from, to)), x => x.amount);
  return {
    from, to,
    salesCount: sales.length,
    salesValue: sum(sales, c => c.totals?.cashPrice || 0),
    returns: returned,
    cancelled,
    cashSales: cash,
    netSales: sum(sales, c => c.totals?.cashPrice || 0) - returned - cancelled + cash,
    interest: sum(sales, c => c.totals?.interest || 0) - sum(cancels, r => r.interest) - returnedInterest - earlyOff,
    collected: sum(pays, p => p.amount) + advanced - sum(cancels, r => r.downAdvance) + cash,
    purchases: sum(buys, p => p.total || 0),
    expenses: sum(exps, e => e.amount) - sum(reversals.filter(r => r.type === 'expense' && inRange(r.date, from, to)), r => r.amount),
  };
}

export function toCSV(rows, headers) {
  const esc = (v) => {
    let s = v == null ? '' : String(v);
    // مبلغ متنسق للعرض: بيتصدر رقم عشان Excel يجمعه
    if (/^-?\d{1,3}(,\d{3})+\.\d\d$/.test(s)) s = s.replace(/,/g, '');
    // نص بيبدأ برمز معادلة ممكن Excel ينفذه: بنسبقه بعلامة. الأرقام السالبة زي ما هي
    if (/^[=+@\t\r-]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\uFEFF' + [headers.map(h => esc(h.label)).join(','), ...rows.map(r => headers.map(h => esc(h.get(r))).join(','))].join('\r\n');
}

// قالب رسالة: {الاسم} {المبلغ} {التاريخ} — بيتبدل، ولو متغير مش معروف بيترفض
const VARS = ['الاسم', 'المبلغ', 'التاريخ', 'الشركة', 'العدد', 'الرابط'];
export function validateTemplate(t) {
  if (!t || t.trim().length < 5) throw new Error('اكتب نص الرسالة');
  const found = [...t.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
  const bad = found.filter(v => !VARS.includes(v));
  if (bad.length) throw new Error('متغيرات غير معروفة: ' + bad.join('، '));
  return t;
}
export function renderTemplate(t, vars) {
  return t.replace(/\{([^}]+)\}/g, (_, k) => (vars[k] ?? ''));
}
