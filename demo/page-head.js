// رأس الصفحة الموحد لكل الشاشات: أيقونة + اسم القسم + العنوان + وصف + أزرار في مكان ثابت
import { findLabel } from './nav.js?v=311f7f0b9a73';

export const ICONS = {
  'customers.list': '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M16 4a4 4 0 010 8M22 21c0-3-2-5-5-5.5"/>',
  'customers.legal': '<path d="M12 4v16M7 20h10M4 7h16M7 7l-3 6h6zM17 7l-3 6h6z"/>',
  'sales.invoices': '<path d="M6 2h9l4 4v16H6z"/><path d="M9 11h7M9 15h7M9 7h3"/>',
  'sales.installments': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4"/>',
  'sales.mine': '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  'sales.cash': '<path d="M3 7h18v10H3z"/><circle cx="12" cy="12" r="2.5"/>',
  'sales.returns': '<path d="M9 7L4 12l5 5"/><path d="M4 12h11a5 5 0 015 5v2"/>',
  'purchases.direct': '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l3 12h11l2-8H7"/>',
  'purchases.suppliers': '<path d="M2 6h11v10H2zM13 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  'purchases.payments': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h5"/>',
  'purchases.returns': '<path d="M15 7l5 5-5 5"/><path d="M20 12H9a5 5 0 00-5 5v2"/>',
  'products.items': '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
  'products.categories': '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  'products.brands': '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
  'stock.warehouses': '<path d="M3 10l9-6 9 6v11H3z"/><path d="M8 21v-6h8v6"/>',
  'stock.openingBalances': '<path d="M12 3v11M8 10l4 4 4-4M4 17v4h16v-4"/>',
  'stock.contractIssue': '<path d="M12 14V3M8 7l4-4 4 4M4 17v4h16v-4"/>',
  'stock.reconcile': '<path d="M12 4v16M7 20h10M4 7h16M7 7l-3 6h6zM17 7l-3 6h6z"/>',
  'stock.adjustments': '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="18" r="2"/>',
  'stock.count': '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v4H9zM8 13l2 2 5-5"/>',
  'stock.transfers': '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
  'stock.freeze': '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  'stock.serialTrace': '<path d="M3 5v14M7 5v14M10 5v14M14 5v14M17 5v14M21 5v14"/>',
  'finance.cashbox': '<rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M16 15h2"/>',
  'finance.vouchers': '<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  'finance.expenses': '<path d="M12 3v18M17 7a5 3 0 00-5-2c-3 0-5 1.300-5 3.500S9 12 12 12s5 1.300 5 3.500S15 19 12 19a5 3 0 01-5-2"/>',
  'accounting.summary': '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h2M14 11h2M8 15h2M14 15h2"/>',
  'accounting.chart': '<path d="M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4"/>',
  'accounting.journal': '<path d="M6 3h13v18H6a2 2 0 01-2-2V5a2 2 0 012-2zM4 17h15M9 8h6"/>',
  'accounting.periods': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  'accounting.reconcile': '<path d="M4 12l5 5L20 6"/>',
  'accounting.reports': '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  'accounting.settings': '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100"/>',
  'fixedAssets.register': '<path d="M3 21V9l9-6 9 6v12M2 21h20"/><path d="M9 21v-6h6v6"/>',
  'fixedAssets.purchases': '<path d="M3 21V9l9-6 9 6v12M2 21h20"/><path d="M12 10v6M9 13h6"/>',
  'reports.main': '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  'reports.aging': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  'reports.forecast': '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  'reports.clients': '<path d="M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8z"/>',
  'reports.reps': '<circle cx="12" cy="7" r="4"/><path d="M4 21c0-4 3.500-6 8-6s8 2 8 6"/>',
  'reports.closing': '<path d="M20 14A8 8 0 1110 4a7 7 0 0010 10z"/>',
  'reports.profit': '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
  'reports.exports': '<path d="M12 3v11M8 10l4 4 4-4M4 17v4h16v-4"/>',
  'company.team': '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/>',
  'company.branches': '<path d="M12 22s-7-6-7-12a7 7 0 0114 0c0 6-7 12-7 12z"/><circle cx="12" cy="10" r="2.500"/>',
  'customers.rating': '<path d="M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8z"/>',
  'sales.route': '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H15a3.5 3.5 0 000-7H9a3.5 3.5 0 010-7h6.5"/>',
  'sales.visits': '<path d="M9 11l2 2 4-4"/><rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 2v4M15 2v4"/>',
  'company.reps': '<circle cx="12" cy="7" r="4"/><path d="M4 21c0-4 3.500-6 8-6s8 2 8 6"/>',
  'company.partners': '<path d="M8 12l3 3a2 2 0 003-3l-2-2M3 9l4-4 5 2 5-2 4 4-7 9M3 9l5 7"/>',
  'system.profile': '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.500-6 8-6s8 2 8 6"/>',
  'system.notifications': '<path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.700 21a2 2 0 01-3.400 0"/>',
  'system.updates': '<path d="M20 11a8 8 0 10-2 6M20 5v6h-6"/>',
  'system.support': '<circle cx="12" cy="12" r="9"/><path d="M9.500 9a2.500 2.500 0 015 0c0 2-2.500 2-2.500 4M12 17h.01"/>',
  'system.download': '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 7v7M9 11l3 3 3-3"/>',
  'settings.general': '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100"/>',
  'settings.whatsapp': '<path d="M4 20l1.500-4.500a8 8 0 113 3z"/><path d="M9 10h6M9 13h4"/>',
  'settings.sms': '<path d="M4 4h16v13H9l-5 4z"/><path d="M8 9h8M8 13h5"/>',
  'settings.companyType': '<path d="M3 21V5h9v16M12 9h9v12M2 21h20M6 9h3M6 13h3M15 13h3M15 17h3"/>',
};

export const GROUP_COLOR = { dashboard:'#10b981', customers:'#3b82f6', sales:'#10b981', purchases:'#8b5cf6', products:'#f59e0b', stock:'#f97316', finance:'#22c55e', accounting:'#6366f1', fixedAssets:'#06b6d4', reports:'#ef4444', company:'#3b82f6', settings:'#ec4899', system:'#0ea5e9' };

let current = 'dashboard';
export const setPage = (key) => { current = key; };

// العنوان والوصف والأزرار HTML جاهز: اللي ينادي مسؤول عن تهريب أي نص من المستخدم
export function pageHead(title, sub = '', actions = '') {
  const group = current.split('.')[0];
  const section = current.includes('.') ? findLabel(group) || '' : '';
  return `<div class="page-head" style="--ic:${GROUP_COLOR[group] || '#0ea5e9'}"><span class="ph-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[current] || ICONS['reports.main']}</svg></span>`
    + `<div class="ph-text">${section && section !== title ? `<small>${section}</small>` : ''}<h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>`
    + `${actions ? `<div class="ph-acts">${actions}</div>` : ''}</div>`;
}
