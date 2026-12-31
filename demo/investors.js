// المستثمرين (هم أصحاب الشركة): كل الحسابات هنا بالقروش ومن غير أي اتصال بقاعدة البيانات.
// رأس المال والأرباح المتروكة ما بتتخزنش كرصيد: بتتجمع من الحركات ومن الشهور المتقفلة.

const DAY = 86400000;
const toDay = (s) => Math.round(Date.parse(s + 'T00:00:00Z') / DAY);
const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const monthStart = (m) => m + '-01';
export const monthEnd = (m) => { const [y, mm] = m.split('-').map(Number); return fromDay(Date.UTC(y, mm, 1) / DAY - 1); };

// الحركة اللي سندها اتعكس ما تتحسبش
export const liveMoves = (moves, reversedIds) => moves.filter(x => !x.voucherId || !reversedIds.has(x.voucherId));

const rowOf = (month, id) => month.rows.find(r => r.investorId === id);

// رصيد مستثمر لحد تاريخ (شامل اليوم). من غير تاريخ = كل حاجة
export function balanceOf(id, moves, months, upTo = '9999-12-31') {
  let capital = 0, retained = 0, deferred = 0;
  for (const x of moves) if (x.investorId === id && x.date <= upTo) {
    capital += x.capitalDelta || 0; retained += x.retainedDelta || 0; deferred += x.deferredDelta || 0;
  }
  for (const m of months) if (monthEnd(m.month) <= upTo) retained += rowOf(m, id)?.investorAmount || 0;
  return { capital, retained, deferred, due: capital + retained };
}

// نصيبك إنت: من كل الشهور ناقص اللي سحبته
export function ownerBalance(moves, months) {
  const earned = months.reduce((s, m) => s + m.ownerTotal, 0);
  const paid = moves.filter(x => x.investorId === 'owner').reduce((s, x) => s + x.amount, 0);
  return { earned, paid, due: earned - paid };
}

// رأس المال × عدد الأيام خلال الشهر (رأس المال آخر كل يوم)
export function capitalDays(id, moves, month) {
  let total = 0;
  for (let d = toDay(monthStart(month)); d <= toDay(monthEnd(month)); d++) total += Math.max(0, balanceOf(id, moves, [], fromDay(d)).capital);
  return total;
}

// تقسيم مبلغ على أوزان من غير ما يضيع قرش (أكبر باقي)
function split(total, weights) {
  const sum = weights.reduce((s, w) => s + BigInt(w), 0n);
  const abs = BigInt(Math.abs(total));
  const parts = weights.map((w, i) => ({ i, q: abs * BigInt(w) / sum, r: abs * BigInt(w) % sum }));
  let left = abs - parts.reduce((s, p) => s + p.q, 0n);
  for (const p of [...parts].sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1))) { if (!left) break; p.q++; left--; }
  const sign = total < 0 ? -1 : 1;
  return parts.map(p => sign * Number(p.q) || 0);
}

// توزيع ربح (أو خسارة) الشهر: نصيب فلوس كل مستثمر حسب رأس ماله وأيامه، وهو ياخد نسبته والباقي ليك.
export function distributeMonth({ month, profit, investors, moves }) {
  const days = toDay(monthEnd(month)) - toDay(monthStart(month)) + 1;
  const list = investors.map(v => ({ v, w: capitalDays(v.id, moves, month) })).filter(x => x.w > 0);
  if (!list.length) throw new Error('مفيش رأس مال لأي مستثمر في الشهر ده');
  const gross = split(profit, list.map(x => x.w));
  const rows = list.map(({ v, w }, i) => {
    const g = gross[i], mine = Math.sign(g) * Math.round(Math.abs(g) * v.shareBps / 10000) || 0;
    return { investorId: v.id, name: v.name, capital: Math.round(w / days), shareBps: v.shareBps, gross: g, investorAmount: mine, ownerAmount: g - mine };
  });
  return { rows, ownerTotal: rows.reduce((s, r) => s + r.ownerAmount, 0), investorsTotal: rows.reduce((s, r) => s + r.investorAmount, 0) };
}

const LABELS = { opening: 'رأس مال من قبل', deposit: 'إيداع رأس مال', reinvest: 'ضم أرباح لرأس المال', payout: 'صرف أرباح', withdraw: 'سحب من رأس المال', exit: 'خروج وتصفية', deferredPay: 'صرف من المؤجل' };

// ميعاد الصرف بعد المهلة: نفس اليوم بعد عدد الشهور، ولو اليوم مش موجود في الشهر ياخد آخر يوم
export function dueAfter(date, months) {
  const [y, m, d] = date.split('-').map(Number), t = m - 1 + months;
  const last = new Date(Date.UTC(y, t + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, t, Math.min(d, last))).toISOString().slice(0, 10);
}

// كشف حساب من تاريخ لتاريخ: له / عليه / الرصيد
export function statementOf(id, moves, months, from, to) {
  const items = [];
  for (const x of moves) if (x.investorId === id) {
    const delta = (x.capitalDelta || 0) + (x.retainedDelta || 0);
    items.push({ id: x.id, cash: !!x.accountId, date: x.date, text: LABELS[x.type] + (x.note ? ` · ${x.note}` : ''), delta, type: x.type });
  }
  for (const m of months) {
    const r = rowOf(m, id);
    if (r) items.push({ date: monthEnd(m.month), text: `${r.investorAmount < 0 ? 'خسارة' : 'ربح'} شهر ${m.month}`, delta: r.investorAmount, type: 'month' });
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'month') - (b.type === 'month'));
  const opening = items.filter(i => i.date < from).reduce((s, i) => s + i.delta, 0);
  let run = opening;
  const rows = items.filter(i => i.date >= from && i.date <= to).map(i => ({ ...i, balance: (run += i.delta) }));
  return { opening, rows, closing: run };
}

// الخروج: (1) المستحق دلوقتي والباقي مع التحصيل، أو (2) تصفية مرة واحدة بخصم على غير المحصّل
export function exitPlan({ balance, uncollected = 0, mode, discountBps = 0 }) {
  const extra = mode === 'settle' ? Math.round(uncollected * (10000 - discountBps) / 10000) : 0;
  return { pay: balance.due + extra, extra, deferred: mode === 'settle' ? 0 : uncollected };
}

// نسبة الربح في العقد من البضاعة المصروفة بعد المرتجع. null = التكلفة مش معروفة
export function marginOf(lines) {
  let rev = 0, cost = 0;
  for (const l of lines) { rev += (l.issuedRevenue || 0) - (l.returnedValue || 0); cost += (l.issuedCost || 0) - (l.returnedCost || 0); }
  return rev > 0 ? (rev - cost) / rev : null;
}

// الربح المحصّل في الشهر (مقترح، والمدير يراجعه قبل التقفيل)
export function monthProfit({ month, payments, contracts, margins, salesReturns, cashSales, expenses, reversedIds, moves }) {
  const inMonth = (d) => !!d && d.slice(0, 7) === month;
  let installments = 0, cash = 0, costs = 0;
  const unknown = new Set();
  const margin = (id) => { const m = margins.get(id); if (m == null) { unknown.add(id); return 0; } return m; };
  for (const p of payments) if (inMonth(p.date) && ['collection', 'collectionReversal', 'down_payment'].includes(p.type)) {
    installments += (p.interestPart || 0) + (p.finePart || 0) + (p.principalPart ? Math.round(p.principalPart * margin(p.contractId)) : 0);
  }
  for (const c of contracts) if (inMonth(c.saleDate) && c.downAdvance) installments += Math.round(c.downAdvance * margin(c.id));
  for (const r of salesReturns) if (inMonth(r.date) && r.cashRefund) installments -= Math.round(r.cashRefund * margin(r.contractId));
  for (const s of cashSales) if (inMonth(s.date)) cash += (s.kind === 'return' ? -1 : 1) * ((s.amount || 0) - (s.cost || 0));
  for (const e of expenses) if (inMonth(e.date) && !reversedIds.has(e.id)) costs += e.amount || 0;
  const early = moves.filter(x => inMonth(x.date)).reduce((s, x) => s + (x.type === 'deferredPay' ? x.amount : x.type === 'exit' ? x.extra || 0 : 0), 0);
  return { installments, cash, expenses: costs, early, profit: installments + cash - costs - early, unknown: unknown.size };
}

export function validateInvestor({ name, phone = '', sharePct }) {
  if ((name || '').trim().length < 2) throw new Error('اكتب اسم المستثمر');
  const bps = Math.round(Number(sharePct) * 100);
  if (!(bps > 0 && bps <= 10000)) throw new Error('النسبة لازم تكون من 0 لـ 100%');
  return { name: name.trim(), phone: String(phone).trim(), shareBps: bps };
}
