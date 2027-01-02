// كل اللي بيظهر للموظف ليه مفتاح هنا. المفاتيح اللي ليها flag بتتمنع كمان في firestore.rules،
// والباقي إخفاء من العرض بس.
import { canOpen } from './permissions.js?v=311f7f0b9a73';

// أنواع الإخفاء: css = محددات، kpi = عنوان كارت، kv = عنوان سطر، col = عنوان عمود،
// btn = نص زرار، panel = عنوان قسم. من غير أي نوع = الشاشة نفسها بتراعيه (بيانات).
const see = (k, t, how = {}) => ({ k, t, see: true, ...how });
const act = (k, t, how = {}) => ({ k, t, see: false, ...how });
const card = (label, extra = []) => see('db.' + label, label, { kpi: [label, ...extra] });

export const PAGES = [
  { key: 'dashboard', label: 'الرئيسية', items: [
    see('db.hero', 'كارت الترحيب وملخص اليوم', { css: ['.hero'] }),
    see('db.dueToday', 'واجب التحصيل اليوم', { kpi: ['واجب التحصيل اليوم'] }),
    card('تم تحصيله اليوم'), card('أقساط متأخرة'), card('واجب التحصيل غداً'), card('مبيعات الشهر'), card('إجمالي المقدمات'),
    card('أقساط محصلة هذا الشهر'), card('أرباح التقسيط المتوقعة'), card('أقساط هذا الشهر'),
    see('db.chart', 'رسم تحصيل الأقساط', { panel: ['تحصيل الأقساط'] }),
    see('db.ops', 'آخر العمليات', { panel: ['آخر العمليات'] }),
    card('إجمالي العملاء'), card('العقود الجارية'), card('رأس المال المتبقي لدى العملاء'), card('إجمالي أصل المبيعات'), card('أصل المبيعات بعد المقدم'),
    act('db.newContract', 'زرار «عقد جديد»', { css: ['.hero-actions [data-go="sales.invoices"]'] }),
    act('db.instBtn', 'زرار «الأقساط»', { css: ['.hero-actions [data-go="sales.installments"]'] }),
  ] },
  { key: 'customers.list', label: 'العملاء', items: [
    see('cl.phone', 'موبايل العميل', { css: ['.cl-contact', '.pf-card .cl-name [dir="ltr"]', '.st-client bdi'] }),
    see('cl.address', 'العنوان والموقع', { kv: ['العنوان'], css: ['.pf-card a[href*="maps.google"]'] }),
    see('cl.nid', 'رقم البطاقة', { kv: ['الرقم القومي'] }),
    see('cl.guarantor', 'بيانات الضامن', { kv: ['الضامن', 'ضامن إضافي', 'ضامن تاني', 'موبايل الضامن'] }),
    see('cl.files', 'المرفقات', { css: ['[data-files]'] }),
    see('cl.debts', 'العقود والديون', { col: ['عليه', 'عقود نشطة'], css: ['.pf-sum', '.cl-debt', '#cl-detail [data-sec="money"]'] }),
    see('cl.limit', 'الحد الائتماني', { kv: ['الحد الائتماني'] }),
    see('canViewAllClients', 'عملاء غير المسندين له (للعرض فقط)', { flag: 'canViewAllClients' }),
    act('noAddClient', 'عميل جديد', { flag: 'noAddClient' }),
    act('canOwnNew', 'العميل الجديد يتسند له تلقائي', { flag: 'canOwnNew' }),
    act('noEditClient', 'تعديل العميل', { flag: 'noEditClient', css: ['[data-edit]', '[data-pedit]'] }),
    act('noAttach', 'رفع مرفقات', { flag: 'noAttach' }),
    act('noStatement', 'كشف حساب', { flag: 'noStatement', css: ['[data-st]'] }),
    act('noOpening', 'رصيد افتتاحي', { flag: 'noOpening', css: ['[data-file]'] }),
    act('cl.contact', 'اتصال وواتساب', { css: ['.contact', 'a[href^="tel:"]', 'a[href*="wa.me"]'] }),
    act('cl.gps', 'تحديد موقع العميل', { css: ['[data-gps]'] }),
    act('cl.csv', 'تصدير CSV', { css: ['#cl-csv'] }),
  ] },
  { key: 'customers.legal', label: 'الشؤون القانونية', flag: 'noLegal', items: [
    see('lg.phone', 'موبايل العميل', { css: ['.lg-phone'] }),
    act('lg.new', 'فتح ملف قانوني', { css: ['[data-new]:not(input)'] }),
    act('lg.follow', 'متابعة الملفات', { css: ['[data-case]'] }),
  ] },
  { key: 'customers.rating', label: 'تقييم العملاء', flag: 'canViewRating', items: [] },
  { key: 'sales.requests', label: 'مطلوب للعملاء', items: [
    act('canApproveRequests', 'اعتماد ورفض الطلبات اللي بيسجلها غيره', { flag: 'canApproveRequests' }),
  ] },
  { key: 'reports.main', label: 'التقارير (من غير تكلفة أو ربح)', flag: 'canViewReports', also: ['reports.aging', 'reports.forecast', 'reports.clients', 'reports.exports'], items: [] },
  { key: 'sales.installments', label: 'الأقساط', items: [
    see('in.kpis', 'كروت الإجماليات', { css: ['.kpis5', '.fu-kpis'] }),
    see('in.amount', 'المبلغ', { col: ['المبلغ'], css: ['.in-amt'] }),
    see('in.fine', 'الغرامة', { col: ['الغرامة'], css: ['.in-fine'] }),
    see('in.left', 'المتبقي', { col: ['المتبقي'], css: ['.in-left'] }),
    see('in.future', 'الأقساط اللي لسه ما جتش'),
    act('noCollect', 'تحصيل', { flag: 'noCollect', css: ['[data-collect]', '#cd-next', '[data-cgo]'] }),
    act('in.wa', 'تذكير واتساب', { css: ['.in-wa'] }),
    act('in.csv', 'تصدير CSV', { css: ['#in-export'] }),
    act('in.receipt', 'طباعة الإيصال', { css: ['[data-rc]', '[data-irc]'] }),
  ] },
  { key: 'sales.invoices', label: 'العقود', items: [
    see('ct.price', 'السعر والمقدم', { kv: ['سعر الجهاز', 'المقدم', 'المبلغ المطلوب تمويله', 'الإجمالي'], css: ['.ct-t .c-total', '.ct-t th:nth-child(4)'] }),
    see('ct.interest', 'الفوايد', { kv: ['الفائدة', 'مبلغ الفائدة', 'الإجمالي بعد الفائدة'] }),
    see('ct.debt', 'المتبقي والمحصّل والمستحق', { kpi: ['إجمالي المحصّل', 'المبلغ المتبقي', 'المستحق دلوقتي'], css: ['.ct-t .c-rem', '.ct-t .c-bar', '.ct-t th:nth-child(5)', '.ct-t th:nth-child(7)', '.cd-sum .mx-grid3', '.cd-sum .mx-bar'] }),
    see('ct.next', 'القسط القادم وقيمة القسط', { kv: ['القسط الشهري', 'قيمة القسط'], css: ['.ct-t .c-inst', '.ct-t th:nth-child(6)'] }),
    see('ct.schedule', 'جدول الأقساط', { css: ['[data-pane="inst"]', '[data-ct="inst"]'] }),
    see('ct.payments', 'التحصيلات السابقة', { panel: ['سجل التحصيلات', 'التحصيلات', 'سجل الدفعات'], css: ['[data-pane="pay"]', '[data-ct="pay"]'] }),
    see('ct.guarantor', 'بيانات الضامن', { kv: ['الضامن', 'موبايل الضامن'] }),
    see('ct.phone', 'موبايل العميل', { kv: ['الموبايل'] }),
    act('noContract', 'عقد جديد', { flag: 'noContract', css: ['#ci-new', '[data-newc]'] }),
    act('noAdvance', 'تسجيل دفعة مقدمة', { flag: 'noAdvance' }),
    act('noReturnDraft', 'مسودة مرتجع', { flag: 'noReturnDraft' }),
    act('ct.requests', 'طلبات العقود', { css: ['#ci-reqs'] }),
    act('ct.advances', 'دفعات مقدمة', { css: ['#ci-adv'] }),
    act('ct.edit', 'تعديل العقد', { css: ['#edit-contract', '[data-cedit]'] }),
    act('ct.print', 'طباعة كشف العقد', { css: ['#print-contract'] }),
    act('ct.export', 'تصدير Excel', { css: ['#ci-export'] }),
    act('ct.legal', 'تحويل للشؤون القانونية', { css: ['#cd-legal', '.pf-card [data-legal]'] }),
  ] },
  { key: 'sales.mine', label: 'حسابي وتحصيلاتي', items: [
    see('me.custody', 'رصيد العهدة', { kpi: ['رصيد العهدة'] }),
    see('me.today', 'تحصيل النهارده', { kpi: ['تحصيلي النهارده'] }),
    see('me.month', 'تحصيل الشهر', { kpi: ['تحصيلي الشهر ده'] }),
    see('me.clients', 'عدد عملائه', { kpi: ['عملائي'] }),
    see('me.commission', 'عمولة الشهر', { kpi: ['عمولة الشهر'], css: ['.me-note'] }),
    see('me.log', 'سجل تحصيلاته', { css: ['.me-log'] }),
  ] },
  { key: 'sales.route', label: 'خط السير', items: [
    see('ro.money', 'المبلغ المطلوب', { css: ['.ro-money', '.ro-total'] }),
    see('ro.late', 'أيام التأخير', { css: ['.ro-head .rt-bad'] }),
    see('ro.last', 'آخر زيارة', { css: ['.ro-last'] }),
    see('ro.address', 'العنوان', { css: ['.ro-address'] }),
    act('ro.visit', 'تسجيل زيارة', { css: ['[data-visit]'] }),
    act('ro.call', 'اتصال', { css: ['.ro-acts a[href^="tel:"]'] }),
    act('ro.map', 'الموقع', { css: ['.ro-acts a[target="_blank"]'] }),
    act('ro.collect', 'تحصيل', { css: ['.ro-acts [data-open]'] }),
    act('ro.near', 'رتب بالأقرب', { css: ['#ro-near'] }),
  ] },
  { key: 'products.items', label: 'المنتجات', items: [
    see('pr.price', 'سعر البيع', { col: ['البيع'], css: ['.pr-price'] }),
    see('pr.kpis', 'كروت العدد', { css: ['.kpis'] }),
  ] },
  { key: 'finance.expenses', label: 'المصروفات', flag: 'noExpense', items: [
    see('ex.total', 'إجمالي المصروفات', { css: ['.lg-stats'] }),
    act('ex.new', 'تسجيل مصروف', { css: ['#ex-new'] }),
    act('ex.csv', 'تصدير CSV', { css: ['#fn-csv'] }),
  ] },
  { key: 'stock.contractIssue', label: 'المخزون والصرف', flag: 'canIssue', items: [] },
  { key: 'purchases.suppliers', label: 'الموردين والمشتريات', flag: 'canReadSuppliers', also: ['purchases.direct', 'purchases.payments'], items: [
    act('canCreateSuppliers', 'إضافة مورد', { flag: 'canCreateSuppliers' }),
    act('canEditSuppliers', 'تعديل مورد', { flag: 'canEditSuppliers' }),
  ] },
  { key: 'finance.vouchers', label: 'السندات (مسودة)', flag: 'canDraftVoucher', items: [] },
  { key: 'topbar', label: 'الشريط العلوي', fixed: true, items: [
    see('top.branch', 'زرار الفرع', { css: ['#chip-branch'] }),
    see('top.updates', 'زرار التحديثات', { css: ['#upd-btn', '#mtop-upd', '#nav [data-key="system.updates"]'] }),
  ] },
];

export const allItems = () => PAGES.flatMap(p => p.items.map(i => ({ ...i, page: p.key })));

// المفتاح شغال (مسموح)؟ الصلاحيات no* متخزنة معكوسة
export const itemOn = (u, item) => item.flag
  ? (item.flag.startsWith('no') ? u[item.flag] !== true : u[item.flag] === true)
  : !(u.hiddenItems || []).includes(item.k);

export const pageOn = (u, page) => {
  if (page.fixed) return true;
  if (page.flag) {
    if (page.flag.startsWith('no')) return u[page.flag] !== true && !(u.hiddenPages || []).includes(page.key);
    return u[page.flag] === true;
  }
  return !(u.hiddenPages || []).includes(page.key);
};

export function setItem(u, item, on) {
  if (item.flag) { u[item.flag] = item.flag.startsWith('no') ? !on : on; return; }
  const set = new Set(u.hiddenItems || []);
  on ? set.delete(item.k) : set.add(item.k);
  u.hiddenItems = [...set].sort();
}

export function setPageOn(u, page, on) {
  if (page.fixed) return;
  if (page.flag) u[page.flag] = page.flag.startsWith('no') ? !on : on;
  if (page.flag && !page.flag.startsWith('no')) return;
  const set = new Set(u.hiddenPages || []);
  on ? set.delete(page.key) : set.add(page.key);
  u.hiddenPages = [...set].sort();
}

// القوالب: مندوب تحصيل بيقفل كل حاجة ما عدا اللي محتاجه في الشارع
const COLLECTOR = {
  pages: ['sales.route', 'customers.list', 'sales.installments', 'sales.mine'],
  items: ['cl.phone', 'cl.address', 'noStatement', 'cl.contact', 'cl.gps', 'in.amount', 'in.fine', 'in.left', 'in.wa', 'noCollect', 'in.receipt',
    'me.custody', 'me.today', 'me.log', 'ro.money', 'ro.late', 'ro.last', 'ro.address', 'ro.visit', 'ro.call', 'ro.map', 'ro.collect', 'ro.near'],
  start: 'sales.route',
};
export const TEMPLATES = { collector: 'مندوب تحصيل', sales: 'موظف مبيعات', custom: 'مخصص' };

export function applyTemplate(u, name) {
  if (name === 'custom') return u;
  const collector = name === 'collector';
  u.hiddenPages = []; u.hiddenItems = [];
  for (const p of PAGES) {
    const pageAllowed = collector ? COLLECTOR.pages.includes(p.key) || !!p.fixed : !(p.flag && !p.flag.startsWith('no'));
    setPageOn(u, p, pageAllowed);
    for (const i of p.items) {
      // الافتراضي للموظف: كل العرض والأفعال العادية، من غير الصلاحيات الإضافية
      const on = collector ? COLLECTOR.items.includes(i.k) : !(i.flag && !i.flag.startsWith('no'));
      setItem(u, i, p.fixed ? true : on);
    }
  }
  u.startPage = collector ? COLLECTOR.start : 'dashboard';
  return u;
}

export const permsOf = (u) => ({
  hiddenPages: u.hiddenPages || [], hiddenItems: u.hiddenItems || [], startPage: u.startPage || 'dashboard',
  ...Object.fromEntries([...new Set([...allItems().map(i => i.flag), ...PAGES.map(p => p.flag)].filter(Boolean))].map(f => [f, u[f] === true])),
});

// أول صفحة: اللي المدير اختارها لو مفتوحة، وإلا أول صفحة مسموحة
export function landing(session) {
  if (session.isAdmin) return 'dashboard';
  return [session.startPage, 'dashboard', ...PAGES.filter(p => !p.fixed).map(p => p.key), 'system.profile']
    .find(k => k && canOpen(session, k)) || 'system.profile';
}

// ===== الإخفاء على الشاشة =====
const clean = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const hide = (el) => { if (el && el.style.display !== 'none') el.style.display = 'none'; };

export function createHider(session, doc, currentPage) {
  const off = new Set(session.isAdmin ? [] : session.hiddenItems || []);
  if (!session.isAdmin) for (const i of allItems()) if (i.flag && i.flag.startsWith('no') && session.flags[i.flag]) off.add(i.k);
  // روابط للصفحات المقفولة جوه الشاشات المفتوحة
  const closed = session.isAdmin ? [] : [
    ...PAGES.filter(p => !p.fixed && !canOpen(session, p.key)).map(p => `#view [data-go="${p.key}"]`),
    ...(canOpen(session, 'customers.legal') ? [] : ['[data-legal]', '#cd-legal']),
  ];
  if (!off.size && !closed.length) return { off, stop() {} };
  // العنصر المشترك بين الصفحات (زي موبايل العميل) بيتخفي في صفحته هو بس
  const items = allItems().filter(i => off.has(i.k));
  const scope = (i) => {
    if (i.page === 'topbar' || i.flag) return '';
    return `body[data-page="${i.page}"] `;
  };
  const style = doc.createElement('style');
  style.id = 'access-css';
  style.textContent = [...items.flatMap(i => (i.css || []).map(s => `${scope(i)}${s}`)), ...closed].map(s => `${s}{display:none !important}`).join('\n');
  doc.head.appendChild(style);

  // عنوان قسم كل كروته مقفولة ما يفضلش لوحده
  const emptyHeads = () => doc.querySelectorAll('#view .sec-h, #view h3.sec').forEach(h => {
    let n = h.nextElementSibling;
    while (n && n.classList.contains('sec-sub')) n = n.nextElementSibling;
    if (n && n.classList.contains('dgrid4') && [...n.children].every(c => c.style.display === 'none')) {
      for (let x = h; x && x !== n; x = x.nextElementSibling) hide(x);
    }
  });

  const run = () => {
    const page = currentPage();
    for (const i of items) {
      if (i.page !== page) continue;
      const root = doc.getElementById('view');
      if (!root) return;
      if (i.kpi) root.querySelectorAll('.kpi > span, .dcard-h > span, .dcard > span:first-child').forEach(s => {
        if (i.kpi.includes(clean(s))) hide(s.closest('.kpi, .dcard'));
      });
      if (i.kv) root.querySelectorAll('.kv > span:first-child, .pf-row > span:first-child').forEach(s => {
        if (i.kv.includes(clean(s))) hide(s.parentElement);
      });
      if (i.col) root.querySelectorAll('table').forEach(t => {
        const heads = [...t.querySelectorAll('thead th')];
        heads.forEach((h, n) => {
          if (!i.col.includes(clean(h))) return;
          hide(h);
          t.querySelectorAll('tbody tr').forEach(r => { if (r.children.length === heads.length) hide(r.children[n]); });
        });
      });
      if (i.panel) root.querySelectorAll('h3, h4, .pf-card > b').forEach(h => {
        if (i.panel.some(p => clean(h) === p || clean(h).startsWith(p + ' '))) hide(h.closest('.dpanel, .pf-card, .dcard'));
      });
    }
    if (page === 'dashboard') emptyHeads();
  };
  const obs = new doc.defaultView.MutationObserver(run);
  obs.observe(doc.body, { childList: true, subtree: true });
  run();
  return { off, run, stop() { obs.disconnect(); style.remove(); } };
}
