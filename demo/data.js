// كل قراءات التطبيق من Firestore تمر من هنا، والاستعلام يتحدد حسب الدور.
// قواعد Firestore لا تفلتر: استعلام الموظف لازم يكون مقيداً بمفتاح تقدر القاعدة تثبت ملكيته.
import { clean } from './safe.js?v=311f7f0b9a73';

const OPEN = ['warehouses', 'branches', 'reps', 'cashAccounts', 'settings', 'calendar', 'categories', 'brands', 'itemRequests']; // لكل موظف مفعّل
const BY_CLIENT = ['contracts', 'requests', 'advances', 'clientOpeningBalances', 'reminders'];
const BY_CONTRACT = ['installments', 'payments', 'legalCases'];
const OWN_DRAFTS = ['purchaseDrafts', 'supplierPaymentDrafts', 'voucherDrafts', 'pendingExpenses', 'visits']; // الموظف يقرا بتاعه بس
const VIEWS = ['contracts', 'installments', 'payments', 'serialEvents', 'purchases', 'salesReturns'];

export function createData(fs, db, session) {
  const { uid, isAdmin, flags, cid } = session;
  // كل مستندات الشركة تحت companies/{cid}: مفيش طريقة نوصل لشركة تانية من هنا
  const ccol = (...p) => fs.collection(db, 'companies', cid, ...p);
  const cdoc = (...p) => fs.doc(db, 'companies', cid, ...p);
  // دمج الطلبات المتزامنة فقط؛ لا تخزين بعد انتهائها حتى لا تظهر بيانات قديمة بعد الحفظ
  const memo = {};
  const once = (k, f) => (memo[k] ||= f().finally(() => { delete memo[k]; }));

  const row = (d) => ({ id: d.id, ...clean(d.data()) });
  const run = async (name, ...where) => {
    const ref = ccol(name);
    const snap = await fs.getDocs(where.length ? fs.query(ref, ...where.map(([f, v]) => fs.where(f, '==', v))) : ref);
    return snap.docs.map(row);
  };
  const one = async (name, id) => {
    const d = await fs.getDoc(cdoc(name, id));
    return d.exists() ? { id: d.id, ...clean(d.data()) } : null;
  };
  const clientIds = () => once('clientIds', async () => (await run('clientOwners', ['ownerId', uid])).map(x => x.id));
  const each = async (list, f) => (await Promise.all(list.map(f))).flat();

  // المستندات كما هي. القائمة الفارغة لغير المسموح تعني "لا يخص هذا الدور"، ولا يُرسل أي استعلام.
  const raw = (name) => once(name, async () => {
    // التكلفة في productCosts (للمدير فقط) وتُدمج في عرض المنتجات
    if (isAdmin && name === 'products') {
      return Promise.all([run('products'), run('productCosts')]).then(([ps, cs]) => {
        const cost = new Map(cs.map(c => [c.id, c.costPrice]));
        return ps.map(p => (cost.has(p.id) ? { ...p, costPrice: cost.get(p.id) } : p));
      });
    }
    if (isAdmin || OPEN.includes(name)) return run(name);
    // «يشوف كل العملاء»: كل العملاء وتبعياتهم للعرض، مع علامة mine على المسندين ليه
    if (flags.canViewAllClients) {
      if (name === 'clients') { const [list, ids] = await Promise.all([run(name), clientIds()]); const mine = new Set(ids); return list.map(c => ({ ...c, mine: mine.has(c.id) })); }
      if (BY_CLIENT.includes(name) || BY_CONTRACT.includes(name)) return run(name);
    }
    if (name === 'clients') return each(await clientIds(), async (id) => (await one('clients', id)) || []);
    if (BY_CLIENT.includes(name)) return each(await clientIds(), (c) => run(name, ['clientId', c]));
    if (BY_CONTRACT.includes(name)) return each(await raw('contracts'), (k) => run(name, ['contractId', k.id]));
    if (name === 'returnDrafts') return each(await clientIds(), (c) => run(name, ['by', uid], ['clientId', c]));
    if (OWN_DRAFTS.includes(name)) return run(name, ['by', uid]);
    if (name === 'products') return run(name, ['costFree', true]);
    if (name === 'suppliers') return flags.canReadSuppliers ? run(name) : [];
    if (name === 'users') return [await one('users', uid)].filter(Boolean);
    if (name === 'commissions') return run(name, ['userId', uid]);
    return [];
  });

  // عرض العقود الجديدة (schemaVersion 2) بنفس شكل الحقول الذي تقرأه الشاشات. لا يُكتب أي شيء.
  // تاريخ البيع = يوم تسجيل العقد (بتوقيت القاهرة)، مش تاريخ أول قسط. للتقارير بس ومبيتكتبش
  const dayOf = (t) => {
    const d = t?.toDate ? t.toDate() : t?.seconds ? new Date(t.seconds * 1000) : null;
    return d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d) : '';
  };
  const view = {
    contracts: (list) => list.filter(c => !(c.schemaVersion === 2 && c.status === 'draft')).map(x => {
      const c = dayOf(x.createdAt) ? { ...x, saleDate: dayOf(x.createdAt) } : x;
      if (c.schemaVersion !== 2) return c;
      const down = c.downPayment || 0, interest = c.interest || 0;
      return { ...c, frequency: c.terms?.frequency || '', totals: {
        cashPrice: c.netTotal, downPayment: down, financed: c.netTotal - down, interest,
        totalAfterInterest: c.netTotal + interest, remaining: c.netTotal - down + interest } };
    }),
    // المرتجع يغطي من آخر الأقساط: المطلوب = القيمة الأصلية ناقص المغطى
    installments: async (list) => {
      const contracts = new Map((await raw('contracts')).map(c => [c.id, c]));
      return list.flatMap(i => {
        const c = contracts.get(i.contractId);
        if (c?.schemaVersion !== 2) return [i];
        if (c.status === 'draft' || c.status === 'cancelled') return [];
        const b = c.balance, credited = Math.max(0, Math.min(b.creditedTotal - (b.scheduleTotal - i.cumEnd), i.amount));
        const amount = i.amount - credited;
        // قسط اتلغى بتقليل العدد
        if (i.amount === 0) return [];
        return [{ ...i, originalAmount: i.amount, credited, amount,
          status: i.paidAmount >= amount ? 'paid' : i.paidAmount > 0 ? 'partial' : 'upcoming' }];
      });
    },
    // الأحداث الجديدة بمعرف productId_serial وتاريخ: نعرضها بشكل serial/at الذي تقرأه الشاشات
    serialEvents: (list) => list.map(e => (e.serial || !e.serialId ? e : {
      ...e, serial: e.serialId.slice(e.serialId.indexOf('_') + 1), at: `${e.date}T${String(e.at?.seconds || 0).padStart(12, '0')}` })),
    // بنود الشراء الجديدة: المرحَّل فقط، بآجل محسوب ورقم فاتورة المورد من رأس الفاتورة
    purchases: async (list) => {
      if (!list.some(p => p.status)) return list;
      const heads = new Map((await raw('purchaseInvoices')).map(h => [h.id, h]));
      return list.filter(p => !p.status || p.status === 'posted').map(p => (p.status
        ? { ...p, due: p.total - p.paidNow, supplierRef: heads.get(p.invoiceId)?.ref || '', notes: heads.get(p.invoiceId)?.notes || '' } : p));
    },
    salesReturns: (list) => list.map(r => (r.refund === undefined && r.cashRefund !== undefined ? { ...r, refund: r.cashRefund } : r)),
    payments: (list) => list.map(p => (p.createdAt || !p.at ? p : { ...p, createdAt: p.at })),
  };

  const all = async (name) => (VIEWS.includes(name) ? view[name](await raw(name)) : [...(await raw(name))]);

  return {
    all,
    one,
    // مستند الشركة نفسه (الاشتراك والحدود): برّه مجموعات الشركة، فله قراءة خاصة
    async company() {
      const d = await fs.getDoc(fs.doc(db, 'companies', cid));
      return d.exists() ? { id: cid, ...clean(d.data()) } : null;
    },
    // أكواد العملاء المسندين للمستخدم الحالي
    mineIds: async () => new Set(await clientIds()),
    // بنود عقد واحد
    // مرفقات وروابط عميل واحد: بتتقرا لما المستخدم يطلبها بس
    attachments: (clientId) => run('attachments', ['clientId', clientId]),
    shares: (clientId) => run('shares', ['clientId', clientId]),
    async lines(id) {
      const snap = await fs.getDocs(ccol('contracts', id, 'lines'));
      return snap.docs.map(row);
    },
    // نفس شكل نتيجة getDocs/getDoc التي تستخدمها الشاشات
    async snap(name) {
      const docs = (await all(name)).map(({ id, ...d }) => ({ id, data: () => d }));
      return { docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f) };
    },
    async doc(name, id) {
      const v = await one(name, id);
      return { id, exists: () => !!v, data: () => { if (!v) return undefined; const { id: _, ...d } = v; return d; } };
    },
  };
}
