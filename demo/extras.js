// الإضافات: نصوص واتساب للإيصال والكشف، قراءة ملفات Excel المحفوظة CSV، وأسماء مجموعات النسخة الاحتياطية.
// كله دوال من غير Firebase عشان تتختبر لوحدها.
import { money } from './money.js?v=311f7f0b9a73';
import { validateClient, normalizePhone } from './clients.js?v=311f7f0b9a73';
import { validateProduct, findDuplicate } from './products.js?v=311f7f0b9a73';

export const DEFAULT_REMINDER = 'السلام عليكم {الاسم}، بنفكرك بقسطك {المبلغ} المستحق بتاريخ {التاريخ}. شكراً لتعاملك مع {الشركة}.';

export function receiptText({ company, name, contractNo, date, total, parts = [], fine = 0, remaining }) {
  return [
    `إيصال تحصيل - ${company}`,
    `العميل: ${name}`,
    `العقد: ${contractNo}`,
    `التاريخ: ${date}`,
    `المبلغ المدفوع: ${money(total)} ج.م`,
    ...parts.map((p) => `• ${p.number ? 'قسط ' + p.number : 'مقدم'}: ${money(p.amount)} ج.م`),
    fine ? `• غرامة: ${money(fine)} ج.م` : '',
    remaining == null ? '' : `المتبقي على العقد: ${money(remaining)} ج.م`,
    'شكراً لتعاملك معنا.',
  ].filter(Boolean).join('\n');
}

export function statementText({ company, name, date, outstanding, next }) {
  return [
    `كشف حساب - ${company}`,
    `العميل: ${name}`,
    `بتاريخ: ${date}`,
    outstanding > 0 ? `المستحق عليك: ${money(outstanding)} ج.م` : outstanding < 0 ? `رصيدك عندنا: ${money(-outstanding)} ج.م` : 'حسابك متزن، مفيش مستحقات.',
    next ? `أقرب قسط: ${money(next.amount)} ج.م بتاريخ ${next.date}` : '',
  ].filter(Boolean).join('\n');
}

// Excel العربي بيحفظ CSV أحياناً بفاصلة منقوطة أو Tab
export function parseCsv(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const head = s.split(/\r?\n/, 1)[0];
  const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

export const IMPORT_COLUMNS = {
  clients: [['name', 'الاسم'], ['phone', 'الموبايل'], ['nationalId', 'الرقم القومي'], ['address', 'العنوان'], ['guarantorName', 'اسم الضامن'], ['guarantorPhone', 'موبايل الضامن']],
  products: [['category', 'التصنيف'], ['brand', 'الماركة'], ['model', 'الموديل'], ['name', 'اسم الصنف'], ['unit', 'الوحدة'], ['costPrice', 'سعر التكلفة'], ['sellPrice', 'سعر البيع'], ['minStock', 'حد التنبيه'], ['barcode', 'الباركود'], ['sku', 'الكود']],
};

const digits = (v) => String(v || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
// Excel بيشيل الصفر من أول رقم الموبايل
const phone = (v) => { const p = digits(v); return /^1[0125]\d{8}$/.test(p) ? '0' + p : p; };
const amount = (v) => digits(v).replace(/[,٬]/g, '').replace('٫', '.');

// بيرجع كل سطر: جاهز للإضافة، أو سبب رفضه. التكرار بيتشاف مع الموجود ومع اللي قبله في نفس الملف
export function planImport(type, rows, existing = []) {
  const cols = IMPORT_COLUMNS[type];
  const head = (rows[0] || []).map((h) => h.trim());
  const at = cols.map(([, label]) => head.indexOf(label));
  if (at[type === 'clients' ? 0 : 4] < 0) throw new Error('عناوين الأعمدة مش مطابقة. نزّل النموذج واملاه.');
  const seen = [...existing];
  return rows.slice(1).map((r, i) => {
    const f = Object.fromEntries(cols.map(([k], n) => [k, at[n] < 0 ? '' : String(r[at[n]] ?? '').trim()]));
    const line = i + 2;
    if (type === 'clients') {
      f.phone = phone(f.phone); f.guarantorPhone = phone(f.guarantorPhone); f.nationalId = digits(f.nationalId);
      const v = validateClient(f);
      if (!v.ok) return { line, label: f.name, error: Object.values(v.errors)[0] };
      if (seen.some((c) => normalizePhone(c.phone) === v.client.phone)) return { line, label: f.name, error: 'رقم الموبايل موجود قبل كده' };
      seen.push(v.client);
      return { line, label: v.client.name, data: v.client };
    }
    for (const k of ['costPrice', 'sellPrice', 'minStock']) f[k] = amount(f[k]);
    f.unit ||= 'قطعة';
    const v = validateProduct(f);
    if (!v.ok) return { line, label: f.name || f.model, error: Object.values(v.errors)[0] };
    const dup = findDuplicate(v.product, seen);
    if (dup) return { line, label: v.product.name, error: dup };
    seen.push(v.product);
    return { line, label: v.product.name, data: v.product };
  });
}

export const BACKUP_COLLECTIONS = [
  'users', 'clientOwners', 'ownershipLog', 'adminAudit', 'operations', 'requests', 'ledger', 'contracts', 'installments', 'payments', 'advances',
  'salesReturns', 'discounts', 'reschedules', 'cashSales', 'cashBalances', 'cashMovements', 'cashTransfers', 'stockBalances', 'stockMovements', 'serialStates', 'serialEvents',
  'purchaseInvoices', 'purchases', 'vouchers', 'expenses', 'supplierPayments', 'purchaseReturns', 'purchaseReturnTotals', 'fixedAssets',
  'clientOpeningBalances', 'investors', 'investorMoves', 'investorMonths', 'investorRequests', 'investorProofs', 'visits', 'reminders', 'assetDisposals', 'reversals', 'journalEntries', 'clientCodes', 'clients', 'suppliers', 'legalCases', 'products', 'categories', 'brands',
  'productCosts', 'warehouses', 'branches', 'reps', 'partners', 'cashAccounts', 'settings', 'calendar', 'calendarAmendments', 'inventory',
  'purchaseDrafts', 'supplierPaymentDrafts', 'voucherDrafts', 'pendingExpenses', 'returnDrafts', 'periodLog', 'supplierAdjustments', 'reconciliations', 'journalDrafts', 'shares', 'attachments', 'commissions', 'itemRequests',
];
