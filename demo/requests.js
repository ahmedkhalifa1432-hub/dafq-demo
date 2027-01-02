// مطلوب للعملاء: الزبون بيطلب صنف مش متوفر، نسجله ونطلبه من المورد
// الحالات: pending مستني اعتماد · new جديد · ordered طلبته من المورد · arrived وصل · delivered اتسلم
//           cancelled اتلغى · rejected المدير رفضه
// اللي بيسجله موظف أو مندوب بيبدأ pending لحد ما المدير (أو اللي ليه صلاحية الاعتماد) يعتمده
import { installmentStatus } from './installments.js?v=311f7f0b9a73';

export const STATUSES = { pending: 'مستني اعتماد', new: 'جديد', ordered: 'طلبته من المورد', arrived: 'وصل', delivered: 'اتسلم', cancelled: 'اتلغى', rejected: 'اترفض' };
export const OPEN = ['pending', 'new', 'ordered', 'arrived'];
export const canApprove = (session) => !!session && (session.isAdmin || session.flags?.canApproveRequests === true);

const txt = (v, max = 120) => String(v == null ? '' : v).trim().slice(0, max);
const int = (v) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : NaN; };

// ===== تسجيل طلب جديد =====
// العميل: إما clientId لعميل مسجل، أو اسم ورقم لزبون لسه مش عميل
export function newRequest(f, today, by) {
  const productId = txt(f.productId, 40);
  const item = txt(f.item);
  if (!productId && !item) throw new Error('اكتب الصنف المطلوب');
  const qty = int(f.qty);
  if (!(qty >= 1 && qty <= 999)) throw new Error('الكمية من 1 لـ 999');
  const clientId = txt(f.clientId, 40);
  const name = txt(f.name, 80);
  const phone = txt(f.phone, 20).replace(/[^\d+]/g, '');
  if (!clientId && !name) throw new Error('اختار العميل أو اكتب اسم الزبون');
  if (!clientId && !phone) throw new Error('اكتب رقم الزبون');
  if (!today) throw new Error('التاريخ غير صحيح');
  return {
    productId, item, qty, clientId, name: clientId ? '' : name, phone: clientId ? '' : phone,
    note: txt(f.note, 300), urgent: f.urgent === true,
    // المدير بيسجل على طول، وغيره بيستنى الاعتماد
    status: f.isAdmin ? 'new' : 'pending', supplierId: '', date: today, by,
  };
}

// تغيير الحالة بإيد المستخدم: مسموح بس بالنقلات المنطقية
const NEXT = { pending: ['new', 'rejected', 'cancelled'], new: ['ordered', 'arrived', 'cancelled'], ordered: ['arrived', 'new', 'cancelled'],
  arrived: ['delivered', 'ordered', 'cancelled'], delivered: [], cancelled: ['new'], rejected: ['new'] };
// الاعتماد والرفض والرجوع من «اترفض»: لصاحب صلاحية الاعتماد بس
const NEEDS_APPROVAL = { 'pending>new': 1, 'pending>rejected': 1, 'rejected>new': 1 };
export const movesFor = (from, session) => (NEXT[from] || []).filter((to) => !NEEDS_APPROVAL[`${from}>${to}`] || canApprove(session));
export function canMove(from, to) { return (NEXT[from] || []).includes(to); }
export function moveRequest(current, to, today, session = { isAdmin: true }) {
  const from = current.status || 'new';
  if (!STATUSES[to]) throw new Error('حالة غير معروفة');
  if (!canMove(from, to)) throw new Error(`مش ينفع تنقله من «${STATUSES[from]}» لـ «${STATUSES[to]}»`);
  if (NEEDS_APPROVAL[`${from}>${to}`] && !canApprove(session)) throw new Error('اعتماد الطلبات للمدير أو اللي ليه الصلاحية');
  if (NEEDS_APPROVAL[`${from}>${to}`]) return { status: to, approvedBy: session.uid || '', approvedAt: today };
  return { status: to, ...(to === 'delivered' ? { deliveredAt: today } : {}) };
}

// ===== آخر مرة اشتريت الصنف ده: المورد والسعر والتاريخ =====
// بيتقري من فواتير الشراء اللي عندك، من غير أي بيانات جديدة
export function lastPurchase(productId, invoices) {
  if (!productId) return null;
  let best = null;
  for (const v of invoices) {
    if (!v || !v.supplierId || !Array.isArray(v.lines)) continue;
    for (const l of v.lines) {
      if (l.productId !== productId) continue;
      const qty = Number(l.qty) || 0, total = Number(l.total) || 0;
      if (!best || String(v.date) > String(best.date)) {
        best = { supplierId: v.supplierId, date: String(v.date || ''), unit: qty > 0 ? Math.round(total / qty) : 0 };
      }
    }
  }
  return best;
}

// ===== تجميع الطلبات حسب المورد =====
// المورد بيتحدد بالترتيب: اللي اتحدد بإيد المستخدم، بعدين آخر مورد اشتريت منه الصنف
// الطلبات اللي لسه مالهاش مورد بتتجمع في مجموعة لوحدها supplierId = ''
export function groupBySupplier(requests, invoices, { products = new Map() } = {}) {
  const groups = new Map();
  for (const r of requests) {
    const last = r.supplierId ? null : lastPurchase(r.productId, invoices);
    const supplierId = r.supplierId || (last ? last.supplierId : '');
    const g = groups.get(supplierId) || { supplierId, items: [], requestIds: [] };
    const label = r.productId ? (products.get(r.productId) || r.item || '') : r.item;
    const key = r.productId || `free:${label}`;
    const line = g.items.find((i) => i.key === key);
    const price = last ? last.unit : (r.productId ? (lastPurchase(r.productId, invoices)?.unit || 0) : 0);
    if (line) { line.qty += r.qty || 1; line.clients.push(r.clientName || r.name || ''); line.requestIds.push(r.id); }
    else g.items.push({ key, productId: r.productId || '', label, qty: r.qty || 1, lastPrice: price, clients: [r.clientName || r.name || ''], requestIds: [r.id] });
    g.requestIds.push(r.id);
    groups.set(supplierId, g);
  }
  // اللي مالوش مورد في الآخر
  return [...groups.values()].sort((a, b) => (a.supplierId ? 0 : 1) - (b.supplierId ? 0 : 1));
}

// ===== نص رسالة الواتساب =====
// أسعار الشراء عمرها ما بتدخل الرسالة
export const DEFAULT_OPENING = 'السلام عليكم، محتاج من حضرتك:';
export const DEFAULT_CLOSING = 'لو متوفر ابعتلي السعر والتوفر. شكراً.';
export function supplierMessage(items, { opening = DEFAULT_OPENING, closing = DEFAULT_CLOSING, company = '' } = {}) {
  const lines = items.map((i) => `• ${i.label} — عدد ${i.qty}`);
  return [opening, '', ...lines, '', closing, company].filter((l, n, a) => !(l === '' && a[n - 1] === '')).join('\n').trim();
}

export function requestStats(requests) {
  const c = { pending: 0, new: 0, ordered: 0, arrived: 0, delivered: 0, cancelled: 0, rejected: 0 };
  for (const r of requests) if (c[r.status] !== undefined) c[r.status]++;
  return { ...c, open: c.new + c.ordered + c.arrived, total: requests.length };
}

// أكتر صنف مستنيين عليه: عشان نقترح فاتورة شراء
export function topWanted(requests, { products = new Map(), min = 2 } = {}) {
  const map = new Map();
  for (const r of requests) {
    if (r.status !== 'new') continue;
    const label = r.productId ? (products.get(r.productId) || r.item || '') : r.item;
    const key = r.productId || `free:${label}`;
    const e = map.get(key) || { key, label, count: 0, qty: 0 };
    e.count++; e.qty += r.qty || 1;
    map.set(key, e);
  }
  return [...map.values()].filter((e) => e.count >= min).sort((a, b) => b.count - a.count);
}

// ===== انتظام العميل في الدفع =====
// الحكم من الأقساط نفسها: متأخر دلوقتي؟ كام قسط دفعه في ميعاده؟ اتأخر قبل كده؟
// good منتظم · soso بيتأخر بس بيدفع · late عليه متأخر دلوقتي · none مش عميل
export function payBehavior(contracts, installments, today) {
  const owner = new Map();
  for (const c of contracts) { if (c.status !== 'cancelled' && c.clientId) owner.set(c.id, c.clientId); }
  const out = new Map();
  for (const i of installments) {
    const cid = owner.get(i.contractId); if (!cid) continue;
    const e = out.get(cid) || { late: 0, lateAmount: 0, onTime: 0, everLate: 0, contracts: new Set() };
    e.contracts.add(i.contractId);
    const st = installmentStatus(i, {}, today).status;
    const left = Math.max(0, (i.amount || 0) - (i.paidAmount || 0));
    if (st === 'overdue') { e.late++; e.lateAmount += left; }
    else if (left === 0) {
      e.onTime++;
      if (i.paidOn && i.dueDate && String(i.paidOn) > String(i.dueDate)) { e.everLate++; e.onTime--; }
    }
    out.set(cid, e);
  }
  const rated = new Map();
  for (const [cid, e] of out) {
    const tone = e.late ? 'late' : e.everLate >= 3 ? 'soso' : 'good';
    rated.set(cid, { tone, late: e.late, lateAmount: e.lateAmount, onTime: e.onTime, everLate: e.everLate, contracts: e.contracts.size });
  }
  return rated;
}

export function behaviorText(b) {
  if (!b) return { tone: 'none', text: 'مش عميل — أول تعامل' };
  if (b.tone === 'late') return { tone: 'late', text: `عليه متأخر ${b.lateAmount.toLocaleString('en-US')} · ${b.late} قسط` };
  if (b.tone === 'soso') return { tone: 'soso', text: `بيتأخر · ${b.everLate} مرات` };
  return { tone: 'good', text: b.onTime ? `منتظم · ${b.onTime} قسط في ميعاده` : 'منتظم' };
}

// لما فاتورة شراء تتسجل: الطلبات المطلوبة للأصناف دي تبقى «وصل»
export function arrivedBy(requests, invoiceLines) {
  const got = new Set(invoiceLines.map((l) => l.productId).filter(Boolean));
  return requests.filter((r) => r.status === 'ordered' && r.productId && got.has(r.productId)).map((r) => r.id);
}
