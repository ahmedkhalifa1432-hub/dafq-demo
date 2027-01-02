// مطبوعات العقد: المبلغ بالحروف، إيصال أمانة، عقد بيع، إيصالات أقساط، إيصال حراري. من غير DOM عشان نختبرها
import { money } from './money.js?v=05df65c7b266';

const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة',
  'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
const SCALES = [[1e9, 'مليار', 'ملياران', 'مليارا', 'مليارات'], [1e6, 'مليون', 'مليونان', 'مليونا', 'ملايين'], [1e3, 'ألف', 'ألفان', 'ألفا', 'آلاف']];

// construct = العدد جاي بعده المعدود مباشرة (مائتا جنيه، ألفا جنيه)
function under1000(n, construct) {
  const h = Math.floor(n / 100), r = n % 100, out = [];
  if (h) out.push(h === 2 && !r && construct ? 'مائتا' : HUNDREDS[h]);
  if (r >= 20) out.push((r % 10 ? ONES[r % 10] + ' و' : '') + TENS[Math.floor(r / 10)]);
  else if (r) out.push(ONES[r]);
  return out.join(' و');
}
function words(n) {
  const parts = [];
  for (const [v, one, two, twoC, few] of SCALES) {
    const q = Math.floor(n / v); if (!q) continue;
    n %= v;
    if (q === 1) parts.push(one);
    else if (q === 2) parts.push(n ? two : twoC);
    else if (q % 100 >= 3 && q % 100 <= 10) parts.push(`${under1000(q, true)} ${few}`);
    else parts.push(`${under1000(q, true)} ${q % 100 >= 11 && n ? one + 'ًا' : one}`); // قبل المعدود: ألف جنيه
  }
  if (n) parts.push(under1000(n, true));
  return parts.join(' و');
}
function counted(n, one, two, few, many) {
  if (n === 1) return `${one} واحد`;
  if (n === 2) return two;
  const r = n % 100;
  return `${words(n)} ${r >= 3 && r <= 10 ? few : r >= 11 ? many : one}`;
}
// المبلغ بالقرش
export function tafqeet(piastres) {
  const p = Math.round(Math.abs(Number(piastres) || 0));
  const pounds = Math.floor(p / 100), rest = p % 100, out = [];
  if (pounds) out.push(counted(pounds, 'جنيه', 'جنيهان', 'جنيهات', 'جنيهًا'));
  if (rest) out.push(counted(rest, 'قرش', 'قرشان', 'قروش', 'قرشًا'));
  return `فقط ${out.join(' و') || 'صفر جنيه'} لا غير`;
}

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const egp = (p) => `${money(p)} ج.م`;
const blank = (v) => (v ? `<b>${esc(v)}</b>` : '<i class="pd-blank"></i>');
const remainingOf = (r) => Math.max(0, r.amount - (r.paidAmount || 0));
const signs = (...labels) => `<div class="pd-signs">${labels.map(l => `<div><span>${l}</span><i></i></div>`).join('')}</div>`;
const headOf = (d, title) => `<div class="pd-head"><div><b>${esc(d.company)}</b><small>${esc([d.companyPhone, d.companyAddress].filter(Boolean).join(' · '))}</small></div><h3>${title}</h3><div class="pd-no">عقد ${esc(d.contractNo)}<small>${esc(d.today)}</small></div></div>`;

export const RECEIPT_FILTERS = { unpaid: 'غير المحصلة', paid: 'المحصلة', all: 'كل الأقساط' };
export function receiptRows(rows, filter = 'all') {
  return rows.filter(r => r.amount > 0 && (filter === 'all' || (filter === 'paid') === (r.status === 'paid')));
}

// d: بيانات العقد الجاهزة للطباعة
export function promissoryNote(d, party = 'client') {
  const who = party === 'guarantor'
    ? { name: d.guarantorName, phone: d.guarantorPhone, nationalId: '', address: '', label: 'الضامن' }
    : { name: d.name, phone: d.phone, nationalId: d.nationalId, address: d.address, label: 'العميل' };
  const one = () => `<section class="pd-note">${headOf(d, 'إيصال أمانة')}
    <p>أقر أنا / ${blank(who.name)} المقيم في ${blank(who.address)} وأحمل بطاقة رقم قومي ${blank(who.nationalId)}
    أنني استلمت من السيد / ${blank('')} مبلغًا وقدره <b>${egp(d.due)}</b> (${tafqeet(d.due)})
    على سبيل الأمانة، لتوصيله إلى ${blank('')}، وأتعهد بتسليمه كاملًا، وإن لم أفعل أكون مبددًا للأمانة ومسؤولًا عن ذلك قانونًا.</p>
    ${signs(`توقيع ${who.label}`, 'البصمة', 'شاهد أول', 'شاهد ثانٍ')}</section>`;
  return one() + '<div class="pd-cut"></div>' + one();
}

export function legalContract(d, terms = '') {
  const due = d.rows.filter(r => r.amount > 0); // قسط اتلغى بمرتجع ما يتكتبش
  const clauses = String(terms).split('\n').map(x => x.trim()).filter(Boolean);
  return `<article class="pd-contract">${headOf(d, 'عقد بيع بالتقسيط')}
    <h4>الطرفان</h4>
    <table><tbody>
      <tr><th>الطرف الأول (البائع)</th><td colspan="3">${esc(d.company)}</td></tr>
      <tr><th>الطرف الثاني (المشتري)</th><td>${blank(d.name)}</td><th>الموبايل</th><td>${blank(d.phone)}</td></tr>
      <tr><th>الرقم القومي</th><td>${blank(d.nationalId)}</td><th>العنوان</th><td>${blank(d.address)}</td></tr>
      <tr><th>الضامن</th><td>${blank(d.guarantorName)}</td><th>موبايل الضامن</th><td>${blank(d.guarantorPhone)}</td></tr>
      ${(d.extraGuarantors || []).map((g) => `<tr><th>ضامن إضافي</th><td>${esc(g.name)}</td><th>موبايله</th><td>${blank(g.phone)}</td></tr>`).join('')}
      ${d.guarantor2Name ? `<tr><th>ضامن تاني</th><td>${esc(d.guarantor2Name)}</td><th>موبايله</th><td>${blank(d.guarantor2Phone)}</td></tr>` : ''}
    </tbody></table>
    <h4>المبيع والثمن</h4>
    <table><tbody>
      <tr><th>البيان</th><td colspan="3">${esc(d.device)}</td></tr>
      <tr><th>سعر البيع</th><td>${egp(d.cashPrice)}</td><th>المقدم</th><td>${egp(d.downPayment)}</td></tr>
      <tr><th>الإجمالي بعد الفائدة</th><td>${egp(d.total)}</td><th>عدد الأقساط</th><td>${due.length}</td></tr>
      <tr><th>الإجمالي بالحروف</th><td colspan="3">${tafqeet(d.total)}</td></tr>
    </tbody></table>
    <h4>جدول السداد</h4>
    <table class="pd-sched"><thead><tr><th>القسط</th><th>الاستحقاق</th><th>المبلغ</th></tr></thead>
      <tbody>${due.map(r => `<tr><td>${r.number}</td><td>${esc(r.dueDate)}</td><td>${egp(r.amount)}</td></tr>`).join('')}</tbody></table>
    ${clauses.length ? `<h4>البنود</h4><ol>${clauses.map(c => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
    ${signs('الطرف الأول', 'الطرف الثاني', 'الضامن')}</article>`;
}

// 4 إيصالات في الورقة، بين كل واحد والتاني خط قص
export function installmentReceipts(d, filter = 'all') {
  const rows = receiptRows(d.rows, filter);
  return `<div class="pd-receipts">${rows.map(r => {
    const due = r.status === 'paid' ? r.paidAmount || 0 : remainingOf(r);
    return `<section class="pd-rc">${headOf(d, `إيصال قسط ${r.number} من ${d.rows.filter(x => x.amount > 0).length}`)}
      <div class="pd-grid">
        <span>العميل</span><b>${esc(d.name)}</b><span>الموبايل</span><b>${esc(d.phone || '—')}</b>
        <span>البيان</span><b>${esc(d.device)}</b><span>تاريخ الاستحقاق</span><b>${esc(r.dueDate)}</b>
        <span>${r.status === 'paid' ? 'المحصل' : 'المطلوب'}</span><b class="pd-amt">${egp(due)}</b><span>الحالة</span><b>${r.status === 'paid' ? 'مسدد ' + esc(r.paidOn || '') : 'لم يُحصّل'}</b>
      </div>
      <p>${tafqeet(due)}</p>${signs('توقيع المحصّل', 'توقيع العميل')}</section>`;
  }).join('')}</div>`;
}

export function thermalReceipt(d, pay) {
  const line = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  return `<div class="pd-thermal"><h3>${esc(d.company)}</h3><small>${esc(d.companyPhone || '')}</small>
    <div class="pd-big">${egp(pay.total)}</div><p>${tafqeet(pay.total)}</p>
    ${line('التاريخ', esc(pay.date))}${line('العميل', esc(d.name))}${line('رقم العقد', esc(d.contractNo))}
    ${pay.parts.map(p => line(p.number ? 'قسط ' + esc(p.number) : 'مقدم', egp(p.amount))).join('')}
    ${pay.fine ? line('غرامة', egp(pay.fine)) : ''}${pay.remaining == null ? '' : line('المتبقي على العقد', egp(pay.remaining))}
    <p class="pd-end">احتفظ بالإيصال كمرجع للسداد</p></div>`;
}
