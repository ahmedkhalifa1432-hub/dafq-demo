// تقييم سداد العميل، وقايمة خط سير المندوب. حسابات بس، من غير DOM ولا قاعدة بيانات
import { contractSummary } from './contract-summary.js?v=05df65c7b266';

const DAY = 86400000;
const t = (s) => Date.parse(s + 'T00:00:00Z');
const diff = (a, b) => Math.round((t(a) - t(b)) / DAY);
export const GRADES = { excellent: 'ممتاز', good: 'كويس', late: 'بيتأخر', bad: 'متعثر', new: 'جديد' };
export const RESULTS = { paid: 'دفع', promise: 'وعد بالدفع', absent: 'مش موجود', refused: 'رفض الدفع', other: 'تاني' };
export const REASONS = { salary: 'مستني القبض', money: 'ظروف مالية', travel: 'مسافر', dispute: 'خلاف على الحساب', device: 'مشكلة في الجهاز', other: 'سبب تاني' };

const live = (contracts, clientId) => contracts.filter((k) => k.clientId === clientId && k.status !== 'cancelled' && k.status !== 'draft');

// الأسوأ يكسب: متعثر ← بيتأخر ← جديد ← ممتاز/كويس
export function clientRating({ clientId, contracts, installments, cases = [], today }) {
  const mine = live(contracts, clientId), ids = new Set(mine.map((k) => k.id));
  const insts = installments.filter((i) => ids.has(i.contractId) && i.amount > 0);
  const rows = [];
  let overdueAmount = 0, overdueCount = 0, worstOpen = 0, early = 0, remaining = 0;
  for (const i of insts) {
    const paid = i.paidAmount || 0, done = paid >= i.amount;
    remaining += Math.max(0, i.amount - paid);
    if (done) {
      if (!i.paidOn) continue; // متغطي بمرتجع أو بيانات قديمة من غير تاريخ دفع
      const late = Math.max(0, diff(i.paidOn, i.dueDate));
      if (i.paidOn < i.dueDate) early++;
      rows.push({ due: i.dueDate, late, paid: true });
    } else if (i.dueDate < today) {
      const late = diff(today, i.dueDate);
      overdueCount++; overdueAmount += i.amount - paid; worstOpen = Math.max(worstOpen, late);
      rows.push({ due: i.dueDate, late, paid: false });
    }
  }
  rows.sort((a, b) => a.due.localeCompare(b.due));
  const lates = rows.filter((r) => r.late > 0), counted = rows.length;
  const onTime = counted ? Math.floor(((counted - lates.length) * 100) / counted) : null;
  const avgDelay = lates.length ? Math.round(lates.reduce((s, r) => s + r.late, 0) / lates.length) : 0;
  const openCase = cases.some((c) => ids.has(c.contractId) && c.stage !== 'closed');
  const grade = worstOpen > 30 || openCase ? 'bad'
    : counted && (onTime < 70 || avgDelay > 10) ? 'late'
      : !counted ? 'new'
        : onTime >= 90 && !overdueCount ? 'excellent' : 'good';
  const downs = mine.map((k) => (k.totals?.cashPrice ? (k.totals.downPayment || 0) / k.totals.cashPrice : null)).filter((x) => x !== null);
  return { grade, counted, lateCount: lates.length, onTime, avgDelay, maxDelay: lates.reduce((m, r) => Math.max(m, r.late), 0),
    overdueAmount, overdueCount, worstOpen, early, remaining, openCase,
    downPct: downs.length ? Math.round(downs.reduce((s, x) => s + x, 0) * 100 / downs.length) : null,
    finished: mine.filter((k) => contractSummary(k, installments, today).closed).length,
    last12: rows.slice(-12).map((r) => (r.late > 30 ? 'bad' : r.late > 0 ? 'late' : 'ok')) };
}

export function ratingReason(r) {
  if (r.grade === 'new') return 'لسه مفيش قسط جه ميعاده';
  const n = (v, one, two, few, many) => (v === 1 ? one : v === 2 ? two : `${v} ${v <= 10 ? few : many}`);
  if (r.grade === 'bad') return [r.worstOpen > 30 ? `${n(r.overdueCount, 'قسط متأخر', 'قسطين متأخرين', 'أقساط متأخرة', 'قسط متأخر')} من ${r.worstOpen} يوم` : '', r.openCase ? 'قضية مفتوحة' : ''].filter(Boolean).join(' · ');
  if (r.grade === 'late') return `اتأخر ${n(r.lateCount, 'مرة', 'مرتين', 'مرات', 'مرة')}، متوسطها ${r.avgDelay} يوم`;
  return `دفع ${r.counted - r.lateCount} من ${r.counted} قسط في ميعادهم`;
}

// خط السير: اللي عليه متأخر أو مستحق النهارده أو وعد يدفع. المتزار النهارده في الآخر
export function routeList({ clients, contracts, installments, visits = [], today }) {
  const out = [];
  for (const c of clients) {
    const mine = live(contracts, c.id), ids = new Set(mine.map((k) => k.id));
    let overdue = 0, due = 0, days = 0, worst = '';
    for (const i of installments) {
      if (!ids.has(i.contractId)) continue;
      const left = i.amount - (i.paidAmount || 0);
      if (left <= 0 || i.dueDate > today) continue;
      if (i.dueDate === today) due += left;
      else { overdue += left; const d = diff(today, i.dueDate); if (d > days) { days = d; worst = i.contractId; } }
      worst ||= i.contractId;
    }
    const seen = visits.filter((v) => v.clientId === c.id).sort((a, b) => a.madeAt.localeCompare(b.madeAt));
    const last = seen.at(-1) || null;
    const promise = last?.result === 'promise' && last.promiseDate && last.promiseDate <= today && (overdue + due) > 0;
    if (!overdue && !due && !promise) continue;
    const loc = c.location && Number.isFinite(Number(c.location.lat)) ? { lat: Number(c.location.lat), lng: Number(c.location.lng) } : null;
    out.push({ id: c.id, name: c.name, phone: c.phone || '', address: c.address || '', loc, overdue, due, days, contractId: worst, promise, last, visited: last?.date === today });
  }
  return out.sort((a, b) => a.visited - b.visited || b.promise - a.promise || b.days - a.days || b.overdue - a.overdue);
}

export function distanceKm(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
