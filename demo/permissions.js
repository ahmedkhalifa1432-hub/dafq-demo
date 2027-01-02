// ما يظهر لكل دور. هذا ترتيب واجهة فقط؛ المنع الفعلي في firestore.rules.
const STAFF = ['dashboard', 'customers.list', 'customers.legal', 'sales.invoices', 'sales.installments',
  'finance.expenses', 'products.items', 'sales.mine', 'sales.route', 'sales.requests',
  'system.notifications', 'system.updates', 'system.support', 'system.profile', 'system.download'];
// التقارير للموظف: من غير تكلفة أو ربح أو أداء المناديب وتقفيلة اليوم (دول للمدير بس)
export const STAFF_REPORTS = ['reports.main', 'reports.aging', 'reports.forecast', 'reports.clients', 'reports.exports'];
const BY_FLAG = { canViewReports: STAFF_REPORTS, canViewRating: ['customers.rating'], canDraftVoucher: ['finance.vouchers'], canIssue: ['stock.contractIssue'], canReadSuppliers: ['purchases.suppliers', 'purchases.direct', 'purchases.payments'] };

export const FLAGS = ['canIssue', 'canReadSuppliers', 'canCreateSuppliers', 'canEditSuppliers', 'canDraftVoucher', 'noCollect', 'noContract', 'noAddClient', 'noExpense', 'noEditClient', 'noAdvance', 'noLegal', 'noAttach', 'noStatement',
  'canViewAllClients', 'canOwnNew', 'noReturnDraft', 'noOpening', 'canViewRating', 'canViewReports', 'canApproveRequests'];
// شاشات المدير يقدر يخفيها عن موظف معين (ترتيب واجهة)
export const HIDEABLE = ['dashboard', 'customers.list', 'customers.legal', 'sales.invoices', 'sales.installments', 'sales.mine', 'sales.route', 'products.items', 'finance.expenses', 'sales.requests'];

export function canOpen(session, key) {
  if (!session) return false;
  if (session.isAdmin) return true;
  if (session.hidden?.includes(key)) return false;
  if (key === 'customers.legal' && session.flags.noLegal) return false;
  if (key === 'finance.expenses' && session.flags.noExpense) return false;
  return STAFF.includes(key) || Object.entries(BY_FLAG).some(([flag, keys]) => session.flags[flag] && keys.includes(key));
}
