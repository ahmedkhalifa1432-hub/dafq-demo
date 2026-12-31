// حالة اشتراك الشركة وحدودها. كلها حساب من مستند الشركة، وبدون DOM عشان نختبرها.
// المالك هو اللي بيكتب المستند، والتطبيق بيقراه بس. القواعد هي اللي بتمنع فعلاً.

export const PLANS = {
  trial: { name: 'تجربة', price: 0, contracts: 20, users: 2, branches: 1, warehouses: 1 },
  basic: { name: 'الأساسية', price: 25000, contracts: 200, users: 3, branches: 1, warehouses: 1 },
  pro: { name: 'المتقدمة', price: 45000, contracts: 600, users: 10, branches: 3, warehouses: 3 },
  custom: { name: 'خاصة', price: 0, contracts: 0, users: 0, branches: 0, warehouses: 0 },
};

// أسعار الزيادة فوق الباقة، بالقروش في الشهر
export const ADDONS = {
  contracts: { label: 'حزمة 100 عقد', step: 100, price: 6000 },
  users: { label: 'مستخدم زيادة', step: 1, price: 5000 },
  branches: { label: 'فرع زيادة', step: 1, price: 10000 },
};

export const GRACE_DAYS = 7;
export const OVERFLOW = 0.2; // سماح فوق حد العقود قبل القفل

const DAY = 86400000;
const dayOf = (s) => Date.UTC(...String(s).split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))));
export const addDays = (s, n) => new Date(dayOf(s) + n * DAY).toISOString().slice(0, 10);
export const monthOf = (s) => String(s).slice(0, 7);

// الحدود الفعلية = الباقة + الإضافات المدفوعة
export function limitsOf(co) {
  const p = PLANS[co?.planKey] || PLANS.custom;
  const a = co?.addons || {};
  const n = (k) => Number(a[k] || 0);
  return {
    contracts: Number(co?.contractLimit ?? p.contracts + n('contracts') * ADDONS.contracts.step),
    users: Number(co?.userLimit ?? p.users + n('users')),
    branches: Number(co?.branchLimit ?? p.branches + n('branches')),
    warehouses: Number(co?.warehouseLimit ?? p.warehouses + n('branches')),
  };
}

// المبلغ الشهري = الباقة + الإضافات
export function monthlyPrice(co) {
  const p = PLANS[co?.planKey] || PLANS.custom;
  const a = co?.addons || {};
  const base = Number(co?.price ?? p.price);
  return base + Object.entries(ADDONS).reduce((t, [k, x]) => t + Number(a[k] || 0) * x.price, 0);
}

// الحالة: suspended | expired | grace | soon | trial | active
export function subState(co, todayStr) {
  if (!co) return { state: 'missing', label: 'مفيش اشتراك مسجل', tone: 'bad', daysLeft: 0, canWrite: false };
  if (co.status === 'suspended') return { state: 'suspended', label: 'موقوف', tone: 'bad', daysLeft: 0, canWrite: false };
  const end = co.endDate || '', grace = co.graceEnd || addDays(end || todayStr, GRACE_DAYS);
  const daysLeft = end ? Math.round((dayOf(end) - dayOf(todayStr)) / DAY) : 0;
  const graceLeft = Math.round((dayOf(grace) - dayOf(todayStr)) / DAY);
  if (todayStr > grace) return { state: 'expired', label: 'انتهى · قراءة فقط', tone: 'bad', daysLeft, graceLeft, canWrite: false };
  if (todayStr > end) return { state: 'grace', label: `مهلة · باقي ${graceLeft} يوم`, tone: 'bad', daysLeft, graceLeft, canWrite: true };
  if (co.planKey === 'trial') return { state: 'trial', label: `تجربة · باقي ${daysLeft} يوم`, tone: 'trial', daysLeft, graceLeft, canWrite: true };
  if (daysLeft <= 7) return { state: 'soon', label: `ينتهي خلال ${daysLeft} يوم`, tone: 'warn', daysLeft, graceLeft, canWrite: true };
  return { state: 'active', label: 'نشط', tone: 'ok', daysLeft, graceLeft, canWrite: true };
}

// استخدام الشهر الحالي مقابل الحدود
export function usageOf(co, counter, counts = {}) {
  const lim = limitsOf(co);
  const used = {
    contracts: Number(counter?.contracts || 0),
    users: Number(counts.users || 0),
    branches: Number(counts.branches || 0),
    warehouses: Number(counts.warehouses || 0),
  };
  const row = (k, label) => ({
    key: k, label, used: used[k], limit: lim[k],
    pct: lim[k] > 0 ? Math.min(100, Math.round((used[k] / lim[k]) * 100)) : 0,
    full: lim[k] > 0 && used[k] >= lim[k],
  });
  return [row('contracts', 'عقود الشهر'), row('users', 'المستخدمين'), row('branches', 'الفروع'), row('warehouses', 'المخازن')];
}

// آخر عدد عقود مسموح بيه فعلاً (الحد + السماح)، زي ما القاعدة بتحسبه
export const contractCap = (co) => { const l = limitsOf(co).contracts; return l + Math.floor(l * OVERFLOW); };

// هل ينفع عقد جديد دلوقتي؟ سبب الرفض بالعربي لو لأ
export function canAddContract(co, counter, todayStr) {
  const s = subState(co, todayStr);
  if (!s.canWrite) return { ok: false, why: s.state === 'suspended' ? 'الاشتراك موقوف. كلّم مقدم الخدمة.' : 'الاشتراك انتهى. جدده عشان تسجل عقود جديدة.' };
  const used = Number(counter?.contracts || 0);
  if (used >= contractCap(co)) return { ok: false, why: `وصلت لحد عقود الشهر (${limitsOf(co).contracts}). زوّد حزمة عقود أو رقّي الباقة.` };
  return { ok: true, why: '' };
}
