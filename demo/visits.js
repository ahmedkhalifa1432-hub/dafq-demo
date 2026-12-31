// متابعة الزيارات والوعود وأرقام أداء المناديب. حسابات بس، من غير DOM ولا قاعدة بيانات
const DAY = 86400000;
export const shiftDay = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const PERIODS = { day: ['النهارده', 0], week: ['الأسبوع', 6], month: ['الشهر', 29] };

// التحصيل الفعلي بس: من غير العكس واللي اتعكس
export function realPayments(payments, contracts, reversedIds = new Set()) {
  const client = new Map(contracts.map((c) => [c.id, c.clientId]));
  return payments.filter((p) => p.type !== 'collectionReversal' && !reversedIds.has(p.id) && p.amount > 0 && client.has(p.contractId))
    .map((p) => ({ clientId: client.get(p.contractId), date: p.date }));
}

const byTime = (a, b) => String(a.madeAt).localeCompare(String(b.madeAt));
const paidBetween = (pays, clientId, from, to) => pays.some((p) => p.clientId === clientId && p.date >= from && p.date <= to);

export function followUp({ visits, payments, contracts, installments, today, period = 'week', rep = '' }) {
  const span = PERIODS[period][1], from = shiftDay(today, -span), to = shiftDay(today, span);
  const mine = visits.filter((v) => !rep || v.by === rep).sort(byTime);
  const log = mine.filter((v) => v.date >= from && v.date <= today).reverse();
  // آخر وعد لكل عميل؛ الوعد بيتقفل أول ما يدفع أي مبلغ من يوم الزيارة
  const last = new Map();
  for (const v of [...visits].sort(byTime)) if (v.result === 'promise' && v.promiseDate) last.set(v.clientId, v);
  const promises = [];
  for (const v of last.values()) {
    if ((rep && v.by !== rep) || v.promiseDate < from || v.promiseDate > to || paidBetween(payments, v.clientId, v.date, '9999')) continue;
    const ids = new Set(contracts.filter((c) => c.clientId === v.clientId && c.status !== 'cancelled' && c.status !== 'draft').map((c) => c.id));
    const limit = v.promiseDate > today ? v.promiseDate : today;
    const amount = installments.filter((i) => ids.has(i.contractId) && i.dueDate <= limit).reduce((t, i) => t + Math.max(0, i.amount - (i.paidAmount || 0)), 0);
    promises.push({ ...v, amount, state: v.promiseDate < today ? 'broken' : v.promiseDate === today ? 'today' : 'next' });
  }
  promises.sort((a, b) => a.promiseDate.localeCompare(b.promiseDate));
  const firstSeen = new Map();
  for (const v of [...log].reverse()) if (!firstSeen.has(v.clientId)) firstSeen.set(v.clientId, v.date);
  const paid = [...firstSeen].filter(([id, date]) => paidBetween(payments, id, date, today)).length;
  return { log, promises, stats: { visits: log.length, promises: log.filter((v) => v.result === 'promise').length, paid, broken: promises.filter((p) => p.state === 'broken').length } };
}

// لكل مندوب في شهر: زياراته، ووعوده اللي اتنفذت من اللي جه وقتها، ونسبة التحصيل من المستحق
export function repExtras({ reps, visits, payments, owners, contracts, installments, month, today }) {
  const owner = new Map(owners.filter((o) => o.ownerId).map((o) => [o.id, o.ownerId]));
  const of = new Map(contracts.filter((c) => c.status !== 'cancelled').map((c) => [c.id, owner.get(c.clientId)]));
  return new Map(reps.map((id) => {
    const seen = visits.filter((v) => v.by === id && v.date.startsWith(month));
    let kept = 0, resolved = 0;
    for (const v of seen) {
      if (v.result !== 'promise' || !v.promiseDate) continue;
      if (paidBetween(payments, v.clientId, v.date, v.promiseDate)) { kept++; resolved++; } else if (v.promiseDate < today) resolved++;
    }
    let due = 0, got = 0;
    for (const i of installments) {
      if (of.get(i.contractId) !== id || !i.dueDate.startsWith(month) || i.dueDate > today) continue;
      due += i.amount; got += Math.min(i.amount, i.paidAmount || 0);
    }
    return [id, { visits: seen.length, kept, resolved, due, got, rate: due ? Math.round((got * 100) / due) : null }];
  }));
}

export const prevMonth = (m) => shiftDay(m + '-01', -1).slice(0, 7);
export const change = (now, before) => (before > 0 ? Math.round(((now - before) * 100) / before) : null);
