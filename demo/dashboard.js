// حسابات الرئيسية: كلها من السجلات (العقود + الأقساط + الدفعات) بدون أرقام مخزنة مسبقاً
import { installmentStatus } from './installments.js?v=05df65c7b266';

const monthOf = (s) => s.slice(0, 7);

export function dashboardStats({ contracts, installments, payments }, todayStr) {
  const thisMonth = monthOf(todayStr);
  const contractsById = new Map(contracts.map(c => [c.id, c]));

  // تحصيل اليوم والشهر من سجل الدفعات
  const collectedToday = payments.filter(p => p.date === todayStr).reduce((s, p) => s + p.amount, 0);
  const collectedMonth = payments.filter(p => monthOf(p.date) === thisMonth).reduce((s, p) => s + p.amount, 0);

  // مبيعات الشهر: العقود اللي اتعملت في الشهر ده
  const salesMonth = contracts.filter(c => monthOf(c.saleDate || c.startDate || '') === thisMonth);
  const salesMonthValue = salesMonth.reduce((s, c) => s + (c.totals?.cashPrice || 0), 0);

  let overdueCount = 0, overdueAmount = 0, dueToday = 0, dueTodayCount = 0, upcoming7 = 0;
  const in7 = addDays(todayStr, 7);
  for (const i of installments) {
    const c = contractsById.get(i.contractId);
    if (!c || c.status === 'cancelled') continue;
    const st = installmentStatus(i, c.terms || {}, todayStr);
    if (st.status === 'paid') continue;
    if (st.status === 'overdue') { overdueCount++; overdueAmount += st.totalDue; }
    if (st.status === 'today') { dueTodayCount++; dueToday += st.totalDue; }
    if (i.dueDate > todayStr && i.dueDate <= in7) upcoming7 += Math.max(0, i.amount - (i.paidAmount || 0));
  }

  const openContracts = contracts.filter(c => {
    if (c.status === 'cancelled') return false;
    const mine = installments.filter(i => i.contractId === c.id);
    return mine.length > 0 && mine.some(i => i.status !== 'paid');
  }).length;

  return {
    collectedToday, collectedMonth,
    salesMonthCount: salesMonth.length, salesMonthValue,
    overdueCount, overdueAmount,
    dueTodayCount, dueToday,
    upcoming7,
    openContracts,
  };
}

export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// تحصيل آخر N يوم (للرسم البياني)
export function collectionSeries(payments, todayStr, days) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(todayStr, -i);
    out.push({ date: d, amount: Math.max(0, payments.filter(p => p.date === d).reduce((s, p) => s + p.amount, 0)) });
  }
  return out;
}

// أصل الأقساط غير المحصّلة + عدد العملاء
export function portfolio(installments) {
  return installments.reduce((s, i) => s + Math.max(0, i.amount - (i.paidAmount || 0)), 0);
}

// فترة رسمة التحصيل: يوم (دفعة بدفعة) أو أسبوع أو شهر (يوم بيوم) أو سنة (شهر بشهر). offset: 0 الحالية، -1 اللي قبلها
export function collectionPeriod(payments, todayStr, mode, offset = 0) {
  const sum = (rows) => Math.max(0, rows.reduce((s, p) => s + p.amount, 0));
  const on = (prefix) => payments.filter(p => (p.date || '').startsWith(prefix));
  const bar = (key) => ({ key, rows: on(key), amount: sum(on(key)) });
  const [y, m] = todayStr.split('-').map(Number);
  let bars, rows;
  if (mode === 'day') {
    const day = addDays(todayStr, offset);
    rows = on(day);
    const undone = new Set(payments.map(p => p.reversalOf).filter(Boolean));
    bars = rows.filter(p => p.amount > 0 && !undone.has(p.id)).map(p => ({ key: p.id, rows: [p], amount: p.amount }));
  } else if (mode === 'week') {
    bars = [6, 5, 4, 3, 2, 1, 0].map(i => bar(addDays(todayStr, offset * 7 - i)));
  } else if (mode === 'month') {
    const first = new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 7);
    const days = new Date(Date.UTC(y, m + offset, 0)).getUTCDate();
    bars = Array.from({ length: days }, (_, i) => bar(`${first}-${String(i + 1).padStart(2, '0')}`));
  } else {
    bars = Array.from({ length: 12 }, (_, i) => bar(`${y + offset}-${String(i + 1).padStart(2, '0')}`));
  }
  rows = rows || bars.flatMap(b => b.rows);
  // إجمالي الفترة = مجموع الأعمدة، إلا اليوم: صافي دفعاته (بعد العكس)
  const total = mode === 'day' ? sum(rows) : bars.reduce((s, b) => s + b.amount, 0);
  const best = bars.reduce((a, b) => (b.amount > (a?.amount || 0) ? b : a), null);
  return { bars, rows, total, best, avg: bars.length ? Math.round(total / bars.length) : 0 };
}
