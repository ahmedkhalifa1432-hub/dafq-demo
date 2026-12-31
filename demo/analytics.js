// تحليلات من السجلات نفسها (من غير DOM): أعمار الديون، التحصيل، التدفق المتوقع، العملاء، المناديب، الأستاذ
import { installmentStatus } from './installments.js?v=59c9e3ff3901';

const DAY = 86400000;
const days = (a, b) => Math.floor((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const left = (i) => Math.max(0, i.amount - (i.paidAmount || 0));

// الأقساط المفتوحة على العقود السارية
function openRows(contracts, installments) {
  const byId = new Map(contracts.filter(c => c.status !== 'cancelled').map(c => [c.id, c]));
  return installments.flatMap(i => { const c = byId.get(i.contractId); return c && left(i) > 0 ? [{ i, c }] : []; });
}

export const BUCKETS = [['current', 'لسه ما استحقش'], ['d30', '1 - 30 يوم'], ['d60', '31 - 60 يوم'], ['d90', '61 - 90 يوم'], ['older', 'أكتر من 90 يوم']];
export function aging(contracts, installments, today) {
  const sum = Object.fromEntries(BUCKETS.map(([k]) => [k, 0])), clients = new Map();
  for (const { i, c } of openRows(contracts, installments)) {
    const late = days(i.dueDate, today);
    const k = late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'older';
    sum[k] += left(i);
    const key = c.clientId || c.customerName;
    const row = clients.get(key) || { id: key, name: c.customerName || '', ...Object.fromEntries(BUCKETS.map(([x]) => [x, 0])), total: 0 };
    row[k] += left(i); row.total += left(i); clients.set(key, row);
  }
  const total = Object.values(sum).reduce((a, b) => a + b, 0);
  const late = total - sum.current;
  return { sum, total, late, lateShare: total ? late / total : 0,
    clients: [...clients.values()].filter(r => r.total > r.current).sort((a, b) => (b.total - b.current) - (a.total - a.current)) };
}

// كفاءة التحصيل: من اللي استحق في الفترة اتسدد كام
export function efficiency(contracts, installments, from, to) {
  const live = new Set(contracts.filter(c => c.status !== 'cancelled').map(c => c.id));
  let due = 0, paid = 0;
  for (const i of installments) if (live.has(i.contractId) && i.dueDate >= from && i.dueDate <= to) { due += i.amount; paid += Math.min(i.amount, i.paidAmount || 0); }
  return { due, paid, rate: due ? paid / due : null };
}

// المتوقع تحصيله في الشهور الجاية (المتأخر لوحده)
export function forecast(contracts, installments, today, months = 6) {
  let [y, m] = today.split('-').map(Number);
  const rows = Array.from({ length: months }, () => { const month = `${y}-${String(m).padStart(2, '0')}`; if (++m > 12) { m = 1; y++; } return { month, amount: 0, count: 0 }; });
  const byMonth = new Map(rows.map(r => [r.month, r]));
  let overdue = 0;
  for (const { i } of openRows(contracts, installments)) {
    if (i.dueDate < today) { overdue += left(i); continue; }
    const r = byMonth.get(i.dueDate.slice(0, 7));
    if (r) { r.amount += left(i); r.count++; }
  }
  return { overdue, rows };
}

// قيمة التعامل بعد المرتجع: قيمة البضاعة الراجعة وفوايدها الملغاة بتتخصم
export function topClients(contracts, installments, today, limit = 10, returns = []) {
  const back = new Map();
  for (const r of returns) back.set(r.contractId, (back.get(r.contractId) || 0) + (r.value || 0) + (r.interestCancelled || 0));
  const map = new Map(), owner = new Map();
  for (const c of contracts) {
    if (c.status === 'cancelled') continue;
    const id = c.clientId || c.customerName;
    const r = map.get(id) || { id, name: c.customerName || '', contracts: 0, value: 0, paid: 0, due: 0, late: 0 };
    r.contracts++; r.value += Math.max(0, (c.totals?.totalAfterInterest || 0) - (back.get(c.id) || 0));
    map.set(id, r); owner.set(c.id, r);
  }
  for (const i of installments) {
    const r = owner.get(i.contractId); if (!r) continue;
    r.paid += i.paidAmount || 0; r.due += left(i);
    if (installmentStatus(i, {}, today).status === 'overdue') r.late++;
  }
  return [...map.values()].sort((a, b) => b.value - a.value).slice(0, limit);
}

// أداء المندوب = عملاؤه المسندين: مبيعات الشهر، تحصيل الشهر، المتأخر
export function repPerformance({ users, owners, contracts, installments, payments }, month, today) {
  const ownerOf = new Map(owners.filter(o => o.ownerId).map(o => [o.id, o.ownerId]));
  const rows = new Map(users.filter(u => u.role !== 'admin').map(u => [u.id, { id: u.id, name: u.name || u.email || 'موظف', active: u.active !== false, clients: 0, sales: 0, salesValue: 0, collected: 0, due: 0, dueCount: 0 }]));
  for (const id of ownerOf.values()) if (rows.has(id)) rows.get(id).clients++;
  const byContract = new Map();
  for (const c of contracts) {
    if (c.status === 'cancelled') continue;
    const r = rows.get(ownerOf.get(c.clientId)); if (!r) continue;
    byContract.set(c.id, r);
    if ((c.saleDate || c.startDate || '').startsWith(month)) { r.sales++; r.salesValue += Math.max(0, (c.totals?.cashPrice || 0) - (c.balance?.returnedValue || 0)); }
  }
  for (const p of payments) { const r = byContract.get(p.contractId); if (r && (p.date || '').startsWith(month)) r.collected += p.amount; }
  for (const i of installments) { const r = byContract.get(i.contractId); if (r && i.dueDate < today && left(i) > 0) { r.due += left(i); r.dueCount++; } }
  return [...rows.values()].sort((a, b) => b.collected - a.collected);
}

// دفتر أستاذ حساب واحد برصيد متحرك
export function ledgerOf(entries, account, from = '', to = '9999') {
  let opening = 0; const rows = [];
  for (const e of [...entries].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    let dr = 0, cr = 0;
    for (const l of e.lines) if (l.account === account) { dr += l.debit || 0; cr += l.credit || 0; }
    if (!dr && !cr) continue;
    if (e.date < from) opening += dr - cr;
    else if (e.date <= to) rows.push({ date: e.date, source: e.source, debit: dr, credit: cr });
  }
  let bal = opening;
  for (const r of rows) r.balance = bal += r.debit - r.credit;
  return { opening, rows, closing: bal };
}

// المركز المالي من ميزان المراجعة: الأصول = الخصوم + حقوق الملكية (ومنها صافي الربح)
export function balanceSheet(tb, netProfit) {
  const pick = (type, sign) => tb.rows.filter(r => r.type === type && r.balance).map(r => ({ code: r.code, name: r.name, amount: sign * r.balance }));
  const assets = pick('asset', 1), liabilities = pick('liability', -1), equity = pick('equity', -1);
  const total = (a) => a.reduce((s, x) => s + x.amount, 0);
  equity.push({ code: '', name: 'صافي الربح حتى الآن', amount: netProfit });
  const t = { assets: total(assets), liabilities: total(liabilities), equity: total(equity) };
  return { assets, liabilities, equity, totals: t, balanced: t.assets === t.liabilities + t.equity };
}

// تقفيلة يوم: تحصيل كل مستخدم من إيصالاته، موزع على الخزن (العكس بينزل بالسالب)
export function dayClosing(payments, date) {
  const rows = new Map();
  for (const p of payments) {
    if (p.date !== date) continue;
    const r = rows.get(p.by) || { id: p.by, count: 0, total: 0, accounts: {} };
    r.count += p.amount < 0 ? -1 : 1; r.total += p.amount;
    r.accounts[p.accountId] = (r.accounts[p.accountId] || 0) + p.amount;
    rows.set(p.by, r);
  }
  return [...rows.values()].sort((a, b) => b.total - a.total);
}

export const commission = (collected, bps) => Math.floor(Math.max(0, collected) * (bps || 0) / 10000);

// المستحق حسب طريقة العمولة: نسبة من التحصيل أو من المبيعات، أو مبلغ ثابت
export function commissionDue(u, { collected = 0, salesValue = 0 }) {
  if (u?.commissionBase === 'fixed') return u.commissionFixed || 0;
  return commission(u?.commissionBase === 'sales' ? salesValue : collected, u?.commissionBps);
}

// ربح كل صنف: من المصروف على العقود (بعد المرتجع) ومن البيع الكاش
export function productProfit(lines, cashSales, products) {
  const names = new Map(products.map(p => [p.id, p.name])), rows = new Map();
  const row = (id) => rows.get(id) || rows.set(id, { id, name: names.get(id) || 'صنف محذوف', qty: 0, revenue: 0, cost: 0 }).get(id);
  for (const l of lines) {
    const r = row(l.productId);
    r.qty += (l.issuedQty || 0) - (l.returnedQty || 0);
    r.revenue += (l.issuedRevenue || 0) - (l.returnedValue || 0);
    r.cost += (l.issuedCost || 0) - (l.returnedCost || 0);
  }
  for (const s of cashSales) {
    const r = row(s.productId), sign = s.kind === 'return' ? -1 : 1;
    r.qty += sign * (s.qty || 0); r.revenue += sign * (s.amount || 0); r.cost += sign * (s.cost || 0);
  }
  return [...rows.values()].filter(r => r.qty || r.revenue || r.cost).map(r => ({ ...r, profit: r.revenue - r.cost })).sort((a, b) => b.profit - a.profit);
}
