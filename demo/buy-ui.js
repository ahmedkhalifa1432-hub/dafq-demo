// المشتريات والموردين: القوايم وفاتورة الشراء ودفعات الموردين ومرتجعات المشتريات
import { balance, parseSerials } from './stock.js?v=05df65c7b266';
import { validateSupplier, validatePurchase, validateSupplierPayment, supplierDue, splitDiscount } from './purchases.js?v=05df65c7b266';
import { validatePurchaseReturn } from './returns.js?v=05df65c7b266';
import { tafqeet } from './print-docs.js?v=05df65c7b266';
import { pageHead } from './page-head.js?v=05df65c7b266';
import { short, dmy, sum, norm, piastres, chips, onChips, kpis, empty, both, findBox, finder, printTable } from './ui-kit.js?v=05df65c7b266';

const METHODS = { cash: 'نقدي', bank: 'تحويل بنكي', wallet: 'محفظة', other: 'أخرى' };

export function createBuy(ctx) {
  const { viewEl, fmt, hx, todayStr, repo, ops, popup, session, askDelete, askText, askReverse, tell, route } = ctx;
  const readAll = async (n) => { try { return (await repo.snap(n)).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { return []; } };
  const money = (v) => fmt(v).replace(/\.00$/, '');
  const msgOf = (err, fallback) => (err.constructor.name === 'OpError' || String(err.message).includes('متوقف') ? err.message : fallback);
  const loading = () => { viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>'; };
  const here = (key) => document.body.dataset.page === key;
  const doc = printTable(ctx.printDoc);
  const $ = (id) => document.getElementById(id);
  const nameIn = (list, id) => list.find((x) => x.id === id)?.name || '—';
  const badge = (tone, text) => `<span class="cbadge ${tone}">${text}</span>`;
  const btn = (attr, label, cls = 'btn-small ghost') => `<button type="button" class="${cls}" ${attr}>${label}</button>`;
  const acts = (list) => `<span class="fx-row-acts">${list.filter(Boolean).join('')}</span>`;
  const wa = (phone, text, label = 'واتساب', cls = 'btn-small ghost') => { const url = phone && ctx.waLink(phone, text); return url ? `<a class="${cls}" target="_blank" rel="noopener" href="${hx(url)}">${label}</a>` : ''; };
  const accountCards = (accounts, cur) => (accounts.length ? `<div class="sl-accs">${accounts.map((a) => `<button type="button" data-acc="${a.id}" class="${a.id === cur ? 'on' : ''}"><i>${a.type === 'bank' ? '🏦' : '💵'}</i><span>${hx(a.name)}</span></button>`).join('')}</div>` : '<small class="ferr">افتح الخزنة الأول</small>');
  const onAccounts = (root, set) => root.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => { set(b.dataset.acc); root.querySelectorAll('[data-acc]').forEach((x) => x.classList.toggle('on', x === b)); });
  const openAccounts = async () => {
    const [accounts, opened] = await Promise.all([ctx.cashAccounts(), readAll('cashBalances')]);
    return accounts.filter((a) => opened.some((o) => o.id === a.id));
  };
  const methodOf = (a) => (a?.type === 'bank' ? 'bank' : a?.type === 'wallet' ? 'wallet' : 'cash');
  const stepper = (attr, i, value) => `<span class="st-stepper"><button type="button" data-plus="${i}" aria-label="زوّد">+</button><input type="number" min="1" step="1" ${attr} value="${value}" aria-label="الكمية"><button type="button" data-minus="${i}" aria-label="قلّل">−</button></span>`;

  // ===== الأرصدة المشتركة =====
  async function loadDues() {
    const [pc, returns, allAccounts, adjustments] = await Promise.all([ctx.withAssetDues(), readAll('purchaseReturns'), ctx.cashAccounts(true), readAll('supplierAdjustments').catch(() => [])]);
    const { suppliers, purchases, payments } = pc;
    const dueOf = (id) => supplierDue(purchases, payments, id, returns, adjustments);
    // مستند لكل فاتورة: المتبقي = الآجل - اللي اتوزع عليها من الدفعات - مرتجعاتها
    const invoices = new Map();
    purchases.forEach((p) => {
      const k = p.invoiceId || p.id;
      const v = invoices.get(k) || { id: k, supplierId: p.supplierId, date: p.date, lines: [], total: 0, due: 0, allocated: 0, returned: 0 };
      v.lines.push(p); v.total += p.total || 0; v.due += p.due || 0; invoices.set(k, v);
    });
    payments.forEach((p) => Object.entries(p.allocations || {}).forEach(([k, amount]) => { const v = invoices.get(k); if (v) v.allocated += amount; }));
    returns.forEach((r) => { const v = invoices.get(String(r.lineKey || '').replace(/_\d+$/, '')); if (v) v.returned += r.credit || 0; });
    invoices.forEach((v) => { v.open = Math.max(0, v.due - v.allocated - v.returned); });
    const openInvoices = (id) => [...invoices.values()].filter((v) => v.supplierId === id && v.open > 0).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return { ...pc, returns, adjustments, accounts: allAccounts, dueOf, invoices, openInvoices };
  }

  // ===== إضافة وتعديل مورد =====
  async function supplierForm(x, done) {
    const branches = await readAll('branches');
    const inp = (k, label, ph = 'اختياري', attr = '') => `<label>${label}<input data-f="${k}" value="${hx(x?.[k])}" placeholder="${ph}" ${attr}></label>`;
    const m = popup(x ? 'تعديل مورد' : 'إضافة مورد جديد', `<div class="by-form">
      ${inp('name', 'اسم المورد *', 'مثال: شركة النور')}${inp('phone', 'رقم الهاتف', '01xxxxxxxxx', 'type="tel" dir="ltr"')}${inp('contact', 'الشخص المسؤول')}
      <label>نطاق الاستخدام<select data-f="branchId"><option value="">كل فروع الشركة</option>${branches.map((b) => `<option value="${b.id}" ${x?.branchId === b.id ? 'selected' : ''}>${hx(b.name)}</option>`).join('')}</select></label>
      <details ${x?.email || x?.address || x?.notes ? 'open' : ''}><summary>تفاصيل أكتر <small>البريد · العنوان · ملاحظات</small></summary>
        ${inp('email', 'البريد الإلكتروني')}${inp('address', 'العنوان')}<label>ملاحظات داخلية<textarea data-f="notes" rows="2">${hx(x?.notes)}</textarea></label></details>
      ${!x && session.isAdmin ? '<label>رصيد سابق عليك (ج.م)<input data-f="previous" type="number" min="0" step="0.01" inputmode="decimal" placeholder="لو عليك فلوس له من قبل"></label>' : ''}
      </div><small class="ferr" data-msg></small><div class="by-two">${btn('data-ok', 'حفظ المورد', 'btn-primary')}${btn('data-cancel', 'إلغاء')}</div>`);
    m.querySelector('[data-cancel]').onclick = () => m.remove();
    const ok = m.querySelector('[data-ok]'), msg = m.querySelector('[data-msg]');
    ok.onclick = async () => {
      const f = {}; m.querySelectorAll('[data-f]').forEach((e) => f[e.dataset.f] = e.value.trim());
      const r = validateSupplier(f);
      if (!r.ok) { msg.textContent = Object.values(r.errors).join(' · '); return; }
      ok.disabled = true;
      try {
        const id = await ops.saveSupplier(x?.id, { ...r.supplier, contact: f.contact, email: f.email, notes: f.notes, branchId: f.branchId, active: x ? x.active !== false : true });
        const previous = piastres(f.previous || 0);
        // الرصيد السابق قيد: مدين رأس المال، دائن الموردين
        if (!x && previous > 0) {
          try { await ops.addJournal({ lines: [{ account: '3000', debit: previous, credit: 0 }, { account: '2000', debit: 0, credit: previous }], note: `رصيد سابق: ${r.supplier.name}`, supplierId: id }); }
          catch (err) { m.remove(); done(id); tell(`المورد اتحفظ، بس الرصيد السابق ما اتسجلش. ${msgOf(err, 'سجله بقيد من الحسابات.')}`); return; }
        }
        m.remove(); done(id);
      } catch (err) { ok.disabled = false; msg.textContent = msgOf(err, 'مش قادر أحفظ المورد دلوقتي'); }
    };
  }

  function statement(x, d) {
    const mine = (l) => l.filter((i) => i.supplierId === x.id);
    const rows = [...mine(d.purchases).map((p) => [p.date, 'فاتورة شراء (آجل)', p.due || 0]), ...mine(d.allPayments).map((p) => [p.date, 'دفعة', -p.amount]),
      ...mine(d.allPayments).filter((p) => p.reversal).map((p) => [p.reversal.date, 'عكس دفعة', p.amount]), ...mine(d.returns).map((p) => [p.date, 'مرتجع', -(p.credit || 0)]),
      ...mine(d.adjustments).map((a) => [a.date, `${a.source === 'vouchers' ? (a.amount < 0 ? 'سند صرف' : 'سند قبض') : 'قيد'}${a.note ? ' · ' + hx(a.note) : ''}`, a.amount])]
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    let run = 0;
    const table = rows.map(([date, label, v]) => { run += v; return [dmy(date), label, money(v), money(run)]; });
    const m = popup('كشف حساب: ' + hx(x.name), `<div class="table-wrap fx-open"><table><thead><tr><th>التاريخ</th><th>البيان</th><th>المبلغ</th><th>الرصيد</th></tr></thead><tbody>${table.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="4">مفيش حركات</td></tr>'}</tbody></table></div>
      <div class="sl-row"><span>الباقي عليك</span><b>${money(d.dueOf(x.id))} ج.م</b></div>${btn('data-print', 'طباعة')}`);
    m.querySelector('[data-print]').onclick = () => doc(`كشف حساب مورد: ${hx(x.name)}`, [`التاريخ: ${dmy(todayStr())}`], ['التاريخ', 'البيان', 'المبلغ', 'الرصيد'], table, ['المحاسب'], `<p><b>الباقي: ${money(d.dueOf(x.id))} ج.م</b></p>`);
  }

  const reminder = (x, due) => `السلام عليكم، ${x.name}\nالباقي لحضرتك عندنا: ${money(due)} ج.م`;

  // ===== الموردين =====
  let suTab = 'all';
  async function suppliersList() {
    loading();
    const d = await loadDues();
    if (!here('purchases.suppliers')) return;
    const rows = d.suppliers.map((x) => {
      const credit = sum(d.purchases.filter((p) => p.supplierId === x.id), (p) => p.due || 0) + sum(d.adjustments.filter((a) => a.supplierId === x.id && a.amount > 0), (a) => a.amount), due = d.dueOf(x.id);
      return { x, credit, debit: credit - due, due };
    });
    const TABS = { all: () => true, owed: (r) => r.due > 0, clear: (r) => r.due <= 0, off: (r) => r.x.active === false };
    viewEl.innerHTML = pageHead('الموردون', `نظّم بيانات الموردين وتابع أرصدتهم · ${rows.length} مورد`, btn('id="su-new"', '+ إضافة مورد', 'btn-primary'))
      + kpis([['عليك للموردين', money(sum(rows, (r) => Math.max(0, r.due))), '#ef4444'], ['موردين ليهم فلوس', rows.filter(TABS.owed).length, '#8b5cf6'], ['سددت ورجعت', money(sum(rows, (r) => r.debit)), '#10b981']])
      + `<input id="su-q" class="by-search" type="search" placeholder="🔍 اسم المورد، المسؤول، الهاتف أو البريد">`
      + chips('su', [['all', 'الكل'], ['owed', 'ليهم فلوس'], ['clear', 'خالصين'], ['off', 'موقوفين']].map(([k, l]) => [k, `${l} ${rows.filter(TABS[k]).length}`]), suTab)
      + '<div id="su-body"></div>';
    const draw = () => {
      const q = norm($('su-q').value.trim());
      const list = rows.filter(TABS[suTab]).filter((r) => !q || norm([r.x.name, r.x.contact, r.x.phone, r.x.email].join(' ')).includes(q));
      const actions = (r) => acts([session.isAdmin && r.due > 0 && btn(`data-sp="${r.x.id}"`, 'سدد', 'btn-small by-pay'), btn(`data-a="view" data-id="${r.x.id}"`, 'كشف الحساب'),
        wa(r.x.phone, reminder(r.x, r.due)), btn(`data-a="edit" data-id="${r.x.id}"`, 'تعديل'), session.isAdmin && btn(`data-a="power" data-id="${r.x.id}"`, r.x.active === false ? 'تفعيل' : 'إيقاف')]);
      const state = (r) => (r.x.active === false ? badge('mute', 'موقوف') : badge('ok', 'نشط'));
      const left = (r) => (r.due > 0 ? `<b class="by-red">${money(r.due)}</b>` : r.due < 0 ? badge('info', `ليك ${money(-r.due)}`) : badge('ok', 'خالص'));
      $('su-body').innerHTML = !list.length ? empty('مفيش موردين') : `<section class="dpanel">${both(['المورد', 'المسؤول', 'اشتريت آجل (دائن)', 'سددت ورجعت (مدين)', 'الباقي عليك', 'الحالة', 'الإجراءات'],
        list.map((r) => ({ r, cells: [`<b>${hx(r.x.name)}</b><br><small class="muted">${hx(r.x.phone)}</small>`, hx(r.x.contact) || 'غير محدد', money(r.credit), `<span class="by-green">${money(r.debit)}</span>`, left(r), state(r), actions(r)] })),
        ({ r }) => `<span class="fx-top"><span class="fx-who"><b>${hx(r.x.name)}</b><small>${[hx(r.x.phone), 'المسؤول: ' + (hx(r.x.contact) || 'غير محدد')].filter(Boolean).join(' · ')}</small></span>${state(r)}</span>
          <span class="st-mini"><span><small>آجل (دائن)</small><b>${money(r.credit)}</b></span><span><small>سددت ورجعت</small><b class="by-green">${money(r.debit)}</b></span><span><small>الباقي عليك</small>${left(r)}</span></span>${actions(r)}`)}</section>`;
      const body = $('su-body');
      body.querySelectorAll('[data-a]').forEach((b) => b.onclick = async () => {
        const x = d.suppliers.find((i) => i.id === b.dataset.id);
        if (b.dataset.a === 'view') return statement(x, d);
        if (b.dataset.a === 'edit') return supplierForm(x, suppliersList);
        try { await ops.setSupplierActive(x.id, x.active === false); suppliersList(); } catch { tell('مش قادر أغيّر الحالة'); }
      });
      body.querySelectorAll('[data-sp]').forEach((b) => b.onclick = () => paymentForm(d, b.dataset.sp, null, suppliersList));
    };
    onChips(viewEl, 'su', (v) => { suTab = v; draw(); });
    $('su-q').oninput = draw;
    $('su-new').onclick = () => supplierForm(null, suppliersList);
    draw();
  }

  // ===== المشتريات =====
  let puTab = 'all';
  async function purchasesList() {
    route('purchases.direct');
    loading();
    const [d, st, drafts] = await Promise.all([loadDues(), ctx.loadStock(), readAll('purchaseDrafts')]);
    if (!here('purchases.direct')) return;
    const { warehouses, products } = st;
    // الأصول الثابتة بتدخل في دين المورد بس مش فاتورة مخزون
    const list = [...d.invoices.values()].filter((v) => v.lines[0].productId).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const paidOf = (v) => v.total - v.due + v.allocated;
    const items = (v) => {
      const q = new Map(); v.lines.forEach((l) => q.set(l.productId, (q.get(l.productId) || 0) + l.qty));
      return [...q].map(([p, n]) => `${hx(nameIn(products, p))} × ${n}`).join('، ');
    };
    const TABS = { all: () => true, owed: (v) => v.open > 0, paid: (v) => v.open <= 0 };
    viewEl.innerHTML = pageHead('المشتريات المباشرة', `فواتير شراء المخزون وقيمها · ${list.length} فاتورة`, btn('id="pu-new"', '+ فاتورة جديدة', 'btn-primary'))
      + kpis([['المشتريات', money(sum(list, (v) => v.total)), '#8b5cf6'], ['المدفوع', money(sum(list, paidOf)), '#10b981'], ['عليك للموردين', money(sum(list, (v) => v.open)), '#ef4444']])
      + `<section class="dpanel by-filters"><label>البحث<input id="pu-q" type="search" placeholder="رقم المستند أو فاتورة المورد أو المورد"></label>
          <button type="button" class="btn-small ghost by-more" id="pu-more">فلتر ▾</button>
          <span class="by-extra"><label>المخزن<select id="pu-w"><option value="">كل المخازن</option>${warehouses.map((w) => `<option value="${w.id}">${hx(w.name)}</option>`).join('')}</select></label><label>من تاريخ<input type="date" id="pu-from"></label><label>إلى تاريخ<input type="date" id="pu-to"></label></span></section>`
      + chips('pu', [['all', 'الكل'], ['owed', 'عليك فلوس'], ['paid', 'مدفوعة']].map(([k, l]) => [k, `${l} ${list.filter(TABS[k]).length}`]), puTab)
      + (drafts.length ? `<section class="dpanel"><h3>مسودات بانتظار الاعتماد</h3>${drafts.map((x) => `<div class="sl-row"><span>${hx(nameIn(d.suppliers, x.supplierId))} · ${dmy(x.date)} · ${x.lines.length} بند</span><span>${btn(`data-d="${x.id}"`, 'فتح', 'btn-small')} ${btn(`data-dd="${x.id}"`, 'حذف')}</span></div>`).join('')}</section>` : '')
      + '<div id="pu-stuck"></div><div id="pu-body"></div>';

    const printInvoice = (v) => doc(`فاتورة شراء ${short(v.id)}`, [`المورد: ${hx(nameIn(d.suppliers, v.supplierId))}`, `التاريخ: ${dmy(v.date)}`], ['الصنف', 'الكمية', 'الإجمالي'],
      v.lines.map((l) => [hx(nameIn(products, l.productId)), l.qty, fmt(l.total)]), ['المحاسب', 'أمين المخزن'], `<p><b>الإجمالي: ${fmt(v.total)} ج.م · المدفوع: ${fmt(paidOf(v))} · الباقي: ${fmt(v.open)}</b></p>`);
    const view = async (v) => {
      const head = (await readAll('purchaseInvoices')).find((x) => x.id === v.id);
      popup('فاتورة ' + short(v.id), `<p class="muted">${hx(nameIn(d.suppliers, v.supplierId))} · ${hx(nameIn(warehouses, v.lines[0].warehouseId))} · ${dmy(v.date)}${head?.ref ? ' · فاتورة المورد ' + hx(head.ref) : ''}</p>`
        + v.lines.map((l) => `<div class="sl-row"><span>${hx(nameIn(products, l.productId))} × ${l.qty}</span><b>${fmt(l.total)} ج.م</b></div>`).join('')
        + `<div class="sl-row"><span>المدفوع</span><b>${fmt(paidOf(v))}</b></div>${v.returned ? `<div class="sl-row"><span>مرتجع</span><b>${fmt(v.returned)}</b></div>` : ''}<div class="sl-row"><span>الباقي</span><b>${fmt(v.open)}</b></div><p class="muted">${hx(head?.notes)}</p>`);
    };
    const draw = () => {
      const q = norm($('pu-q').value.trim()), w = $('pu-w').value, from = $('pu-from').value, to = $('pu-to').value;
      const shown = list.filter(TABS[puTab]).filter((v) => (!w || v.lines[0].warehouseId === w) && (!from || v.date >= from) && (!to || v.date <= to)
        && (!q || norm([short(v.id), v.lines[0].supplierRef, nameIn(d.suppliers, v.supplierId)].join(' ')).includes(q)));
      const state = (v) => (v.open > 0 ? badge('bad', `عليك ${money(v.open)}`) : badge('ok', 'مدفوعة'));
      const actions = (v) => acts([session.isAdmin && v.open > 0 && d.dueOf(v.supplierId) > 0 && btn(`data-q="${v.id}"`, 'سدد', 'btn-small by-pay'), btn(`data-v="${v.id}"`, 'عرض'), btn(`data-pr="${v.id}"`, 'طباعة')]);
      $('pu-body').innerHTML = !shown.length ? empty('مفيش فواتير') : `<section class="dpanel">${both(['المستند', 'المورد والمخزن', 'التاريخ', 'الأصناف', 'الإجمالي', 'المدفوع', 'الحالة', ''],
        shown.map((v) => ({ v, cells: [`<b>${short(v.id)}</b>`, `<b>${hx(nameIn(d.suppliers, v.supplierId))}</b><br><small class="muted">${hx(nameIn(warehouses, v.lines[0].warehouseId))}</small>`, dmy(v.date), items(v), `<b>${money(v.total)}</b>`, `<span class="by-green">${money(paidOf(v))}</span>`, state(v), actions(v)] })),
        ({ v }) => `<span class="fx-top"><span class="fx-who"><b>${hx(nameIn(d.suppliers, v.supplierId))}</b><small>${short(v.id)} · ${hx(nameIn(warehouses, v.lines[0].warehouseId))} · ${dmy(v.date)}</small></span>${state(v)}</span><span>${items(v)}</span>
          <span class="st-mini"><span><small>الإجمالي</small><b>${money(v.total)}</b></span><span><small>المدفوع</small><b class="by-green">${money(paidOf(v))}</b></span><span><small>الباقي</small><b class="${v.open ? 'by-red' : ''}">${money(v.open)}</b></span></span>${actions(v)}`)}</section>`;
      const body = $('pu-body'), of = (id) => d.invoices.get(id);
      body.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => view(of(b.dataset.v)));
      body.querySelectorAll('[data-pr]').forEach((b) => b.onclick = () => printInvoice(of(b.dataset.pr)));
      body.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => quickPay(d, of(b.dataset.q), purchasesList));
    };
    onChips(viewEl, 'pu', (v) => { puTab = v; draw(); });
    ['pu-q', 'pu-w', 'pu-from', 'pu-to'].forEach((id) => $(id).oninput = draw);
    $('pu-more').onclick = () => viewEl.querySelector('.by-filters').classList.toggle('open');
    $('pu-new').onclick = () => { inv = null; purchaseInvoice(); };
    viewEl.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => purchaseInvoice(drafts.find((x) => x.id === b.dataset.d)));
    viewEl.querySelectorAll('[data-dd]').forEach((b) => b.onclick = async () => { if (!await askDelete('مسودة الفاتورة دي')) return; try { await ops.dropDraft('purchaseDrafts', b.dataset.dd); purchasesList(); } catch { tell('مش قادر أحذف'); } });
    draw();
    if (!session.isAdmin) return;
    const stuck = (await readAll('purchaseInvoices')).filter((v) => ['ready', 'posting'].includes(v.status));
    const box = $('pu-stuck');
    if (!stuck.length || !box) return;
    box.innerHTML = `<section class="dpanel"><h3>فواتير لم يكتمل ترحيلها</h3>${stuck.map((v) => `<div class="sl-row"><span>${hx(nameIn(d.suppliers, v.supplierId))} · اترحل ${v.postedLines} من ${v.lineCount}</span><span>${btn(`data-resume="${v.id}"`, 'استكمال', 'btn-small')} ${btn(`data-close="${v.id}"`, 'إغلاق')}</span></div>`).join('')}</section>`;
    const run = (b, fn) => async () => { b.disabled = true; try { await fn(); purchasesList(); } catch (err) { b.disabled = false; tell(msgOf(err, 'العملية ما تمتش')); } };
    box.querySelectorAll('[data-resume]').forEach((b) => b.onclick = run(b, () => ops.postInvoice(b.dataset.resume)));
    box.querySelectorAll('[data-close]').forEach((b) => b.onclick = run(b, async () => { const r = await askText('سبب إغلاق الفاتورة', 'إغلاق الفاتورة'); if (r !== null) await ops.closeInvoice(b.dataset.close, r); }));
  }

  // سداد سريع من قايمة المشتريات
  async function quickPay(d, v, done) {
    const accounts = await openAccounts();
    const max = Math.min(v.open, d.dueOf(v.supplierId));
    let account = accounts[0]?.id || '';
    const m = popup('سداد للمورد', `<p class="muted">${hx(nameIn(d.suppliers, v.supplierId))} · فاتورة ${short(v.id)} <b class="by-red">${money(v.open)}</b></p>
      <label>المبلغ<input data-f="amount" type="number" min="0" step="0.01" inputmode="decimal" value="${max / 100}"></label><div class="fx-lbl">من${accountCards(accounts, account)}</div><small class="ferr" data-msg></small>${btn('data-ok="post"', 'تأكيد السداد', 'btn-primary')}`);
    onAccounts(m, (id) => { account = id; });
    const ok = m.querySelector('[data-ok]'), msg = m.querySelector('[data-msg]');
    ok.onclick = async () => {
      const amount = piastres(m.querySelector('[data-f="amount"]').value);
      try { validateSupplierPayment(amount, max); if (!account) throw new Error('افتح الخزنة الأول'); } catch (err) { msg.textContent = err.message; return; }
      ok.disabled = true;
      try {
        const data = { supplierId: v.supplierId, amount, accountId: account, method: methodOf(accounts.find((a) => a.id === account)), ref: '', notes: '', allocations: { [v.id]: amount } };
        const id = await ops.paySupplier(data);
        m.remove();
        paid(d, { ...data, id, date: todayStr() }, d.dueOf(v.supplierId), done);
      } catch (err) { ok.disabled = false; msg.textContent = msgOf(err, 'مش قادر أسجل الدفعة دلوقتي'); }
    };
  }

  // ===== سند صرف المورد =====
  const voucherText = (x, p, after) => `السلام عليكم، ${x.name}\nتم سداد ${money(p.amount)} ج.م بتاريخ ${dmy(p.date)} (${METHODS[p.method] || 'نقدي'}).\nرقم السند: ${short(p.id)}${after === null ? '' : `\nالباقي لحضرتك: ${money(after)} ج.م`}`;
  function printVoucher(d, x, p, before) {
    const bills = Object.keys(p.allocations || {}).map((k) => `فاتورة ${short(k)}`).join('، ');
    const rows = [['صرفنا إلى السيد/ة', `${hx(x.name)}${x.phone ? ' · ' + hx(x.phone) : ''}`], ['مبلغ وقدره', `<b>${money(p.amount)} ج.م</b>`], ['المبلغ بالحروف', tafqeet(p.amount)],
      ['وذلك قيمة', 'سداد من حساب المشتريات' + (bills ? ' · ' + bills : '')], ['طريقة الدفع', `${METHODS[p.method] || 'نقدي'} · ${hx(nameIn(d.accounts, p.accountId))}${p.ref ? ' · مرجع ' + hx(p.ref) : ''}`],
      ...(before === null ? [] : [['الرصيد قبل الدفعة', money(before) + ' ج.م'], ['الباقي بعد الدفعة', `<b>${money(before - p.amount)} ج.م</b>`]])];
    ctx.printDoc({ title: 'سند صرف', sign: false }, `<div class="st-meta"><span>رقم: ${short(p.id)}</span><span>التاريخ: ${dmy(p.date)}</span></div><table><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</tbody></table><div class="fx-sign"><span>المحاسب: ..............</span><span>توقيع المستلم: ..............</span></div>`);
  }
  async function paid(d, p, before, done) {
    const x = d.suppliers.find((i) => i.id === p.supplierId) || { name: '—' }, after = before - p.amount, text = voucherText(x, p, after);
    await done(); // النافذة بتتفتح بعد ما الشاشة ترسم نفسها
    const m = popup('الدفعة اتسجلت', `<div class="by-done"><i>✓</i><p>${money(p.amount)} ج.م لـ${hx(x.name)} · الباقي ${money(after)}</p></div>
        <div class="by-two">${btn('data-print', '🖨️ طباعة السند', 'btn-primary')}${wa(x.phone, text, 'واتساب للمورد', 'btn-small by-pay')}</div><div class="fx-lbl">الرسالة اللي هتتبعت<pre class="by-msg">${hx(text)}</pre></div>`);
    m.querySelector('[data-print]').onclick = () => printVoucher(d, x, p, before);
  }

  // ===== فاتورة شراء جديدة =====
  let inv = null;
  async function purchaseInvoice(draft) {
    route('purchases.direct', 'new', draft?.id);
    loading();
    const [d, st, accounts] = await Promise.all([loadDues(), ctx.loadStock(), openAccounts()]);
    if (!here('purchases.direct')) return;
    const suppliers = d.suppliers.filter((x) => x.active !== false), warehouses = st.warehouses.filter((w) => w.active !== false), products = st.products.filter((p) => p.active !== false);
    const fresh = () => ({ draftId: '', supplierId: '', warehouseId: '', ref: '', notes: '', paid: '', discount: '', mode: 'amount', accountId: '', rows: [] });
    if (draft) {
      inv = { draftId: draft.id, supplierId: draft.supplierId, warehouseId: draft.warehouseId, ref: draft.ref || '', notes: draft.notes || '', paid: draft.paid || '', discount: draft.discount || '', mode: draft.discountType === 'percent' ? 'pct' : 'amount', accountId: draft.accountId || '', rows: draft.lines.map((l) => ({ product: l.product, qty: l.qty, cost: l.cost, serials: l.serials || '' })) };
    } else inv ||= fresh();
    if (!suppliers.some((x) => x.id === inv.supplierId)) inv.supplierId = suppliers[0]?.id || '';
    if (!warehouses.some((w) => w.id === inv.warehouseId)) inv.warehouseId = warehouses[0]?.id || '';
    if (!accounts.some((a) => a.id === inv.accountId)) inv.accountId = accounts[0]?.id || '';
    inv.rows = inv.rows.filter((r) => products.some((p) => p.id === r.product));
    if (!warehouses.length) { viewEl.innerHTML = pageHead('فاتورة شراء جديدة') + empty('لازم يكون عندك مخزن شغال الأول'); return; }
    const lastCost = (id) => [...d.purchases].filter((p) => p.productId === id && p.qty).sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();
    const opt = (list, cur) => list.map((x) => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${hx(x.name)}</option>`).join('');

    viewEl.innerHTML = pageHead('فاتورة شراء جديدة', 'المسودة مبتأثرش على المخزون ولا رصيد المورد غير بعد الاعتماد.', btn('data-home', 'رجوع للقائمة'))
      + `<div class="sl-cols"><div>
          <section class="dpanel"><h3>بيانات الفاتورة</h3><div class="by-head">
            <label><span class="by-lbl">المورد *<button type="button" class="rp-link" id="pi-newsup">+ مورد جديد</button></span><select id="pi-supplier">${opt(suppliers, inv.supplierId)}</select><small class="by-red" id="pi-owed"></small></label>
            <label>المخزن *<select id="pi-warehouse">${opt(warehouses, inv.warehouseId)}</select></label>
            <label>رقم فاتورة المورد<input id="pi-ref" placeholder="اختياري" value="${hx(inv.ref)}"></label>
            <label>تاريخ الفاتورة *<input type="date" id="pi-date" value="${todayStr()}" readonly></label>
            <label class="by-wide">ملاحظات<input id="pi-notes" placeholder="اختياري" value="${hx(inv.notes)}"></label></div></section>
          <section class="dpanel"><div class="sl-head"><h3>منتجات الفاتورة</h3><button type="button" class="rp-link" id="pi-newpr">+ منتج جديد</button></div>
            ${findBox('', 'دوّر على منتج بالاسم عشان تضيفه…', 'id="pi-find"')}<div id="pi-lines"></div></section>
        </div><div>
          <section class="dpanel sl-sum"><h3>ملخص الفاتورة</h3>
            <div class="sl-row"><span>الإجمالي</span><b id="pi-total">0</b></div>
            <label>الخصم<span class="sl-disc">${chips('mode', [['amount', 'مبلغ'], ['pct', '%']], inv.mode)}<input id="pi-disc" type="number" min="0" step="0.01" inputmode="decimal" value="${inv.discount}"></span></label>
            <div class="by-net"><span>صافي الفاتورة</span><b id="pi-net">0</b></div>
            <label><span class="by-lbl">المدفوع نقداً<button type="button" class="rp-link" id="pi-all">دفعت الكل</button></span><input id="pi-paid" type="number" min="0" step="0.01" inputmode="decimal" value="${inv.paid}"></label>
            <div class="by-due"><span>الآجل (الباقي عليك)</span><b id="pi-due">0</b></div>
            <div class="fx-lbl">المدفوع من خزنة${accountCards(accounts, inv.accountId)}</div>
            ${session.isAdmin ? btn('id="pi-save"', 'حفظ واعتماد', 'btn-primary') : '<small class="muted">اعتماد الفاتورة للمدير. احفظها كمسودة.</small>'}
            <div class="by-two">${btn('id="pi-draft"', 'حفظ كمسودة')}${btn('data-home', 'إلغاء')}</div><small id="pi-msg" class="ferr"></small></section>
        </div></div>`;

    const gross = () => inv.rows.map((r) => piastres(r.cost) * Number(r.qty || 0));
    const discountOf = (total) => (inv.mode === 'pct' ? Math.round(total * Number(inv.discount || 0) / 100) : piastres(inv.discount));
    const refresh = () => {
      const g = gross(), total = sum(g, (v) => v), net = total - discountOf(total);
      $('pi-total').textContent = money(total); $('pi-net').textContent = money(net); $('pi-due').textContent = money(net - piastres(inv.paid));
      viewEl.querySelectorAll('[data-sum]').forEach((e) => { e.textContent = money(g[Number(e.dataset.sum)]); });
      const owed = d.dueOf(inv.supplierId);
      $('pi-owed').textContent = owed > 0 ? `عليك له دلوقتي ${money(owed)}` : '';
    };
    const drawLines = () => {
      const wh = inv.warehouseId;
      $('pi-lines').innerHTML = inv.rows.length ? inv.rows.map((r, i) => {
        const p = products.find((x) => x.id === r.product), last = lastCost(p.id), count = parseSerials(r.serials).length;
        return `<div class="by-line" data-line="${i}"><div class="sl-head"><span class="fx-who"><b>${hx(p.name)}</b><small>المتاح في ${hx(nameIn(warehouses, wh))}: ${balance(st.movements, p.id, wh)}${last ? ` · آخر سعر شراء ${money(Math.round(last.total / last.qty))}` : ''}</small></span><button type="button" class="st-x" data-rm="${i}" aria-label="شيل ${hx(p.name)}">✕</button></div>
          <div class="by-grid"><label>الكمية *${stepper('data-l="qty"', i, r.qty)}</label><label>تكلفة الوحدة *<input data-l="cost" type="number" min="0" step="0.01" inputmode="decimal" value="${r.cost}"></label><label>إجمالي البند<b data-sum="${i}">0</b></label></div>
          ${p.trackSerial ? `<details ${count ? '' : 'open'}><summary>${count ? `✓ السيريالات ${count} من ${r.qty} · تعديل` : '+ السيريالات (سطر لكل جهاز)'}</summary><textarea data-l="serials" rows="3" aria-label="السيريالات">${hx(r.serials)}</textarea></details>` : ''}</div>`;
      }).join('') : empty('لسه ما ضفتش منتجات', 'دوّر على المنتج فوق ودوس عليه.');
      $('pi-lines').querySelectorAll('[data-line]').forEach((row) => {
        const i = Number(row.dataset.line), r = inv.rows[i];
        row.querySelectorAll('[data-l]').forEach((e) => e.oninput = () => { r[e.dataset.l] = e.value; refresh(); });
        row.querySelector('[data-plus]').onclick = () => { r.qty = Number(r.qty || 0) + 1; drawLines(); };
        row.querySelector('[data-minus]').onclick = () => { r.qty = Math.max(1, Number(r.qty || 1) - 1); drawLines(); };
        row.querySelector('[data-rm]').onclick = () => { inv.rows.splice(i, 1); drawLines(); };
      });
      refresh();
    };
    const addProduct = (id) => {
      const have = inv.rows.find((r) => r.product === id);
      if (have) have.qty = Number(have.qty || 0) + 1;
      else if (inv.rows.length < 100) { const last = lastCost(id); inv.rows.push({ product: id, qty: 1, cost: last ? Math.round(last.total / last.qty) / 100 : '', serials: '' }); }
      drawLines();
    };
    finder(viewEl, products, addProduct, hx);
    const bind = (id, key) => { $(id).oninput = () => { inv[key] = $(id).value; refresh(); }; };
    bind('pi-supplier', 'supplierId'); bind('pi-ref', 'ref'); bind('pi-notes', 'notes'); bind('pi-disc', 'discount'); bind('pi-paid', 'paid');
    $('pi-warehouse').onchange = () => { inv.warehouseId = $('pi-warehouse').value; drawLines(); };
    onChips(viewEl, 'mode', (v) => { inv.mode = v; refresh(); });
    onAccounts(viewEl, (id) => { inv.accountId = id; });
    $('pi-all').onclick = () => { const total = sum(gross(), (v) => v); inv.paid = (total - discountOf(total)) / 100; $('pi-paid').value = inv.paid; refresh(); };
    $('pi-newsup').onclick = () => supplierForm(null, (id) => { if (id) inv.supplierId = id; purchaseInvoice(); });
    $('pi-newpr').onclick = () => ctx.open('products.items');
    viewEl.querySelectorAll('[data-home]').forEach((b) => b.onclick = () => { inv = null; purchasesList(); });
    drawLines();

    $('pi-draft').onclick = async () => {
      const data = { supplierId: inv.supplierId, warehouseId: inv.warehouseId, date: todayStr(), ref: inv.ref, notes: inv.notes, paid: String(inv.paid), discount: String(inv.discount), discountType: inv.mode === 'pct' ? 'percent' : 'amount', accountId: inv.accountId || 'main',
        lines: inv.rows.map((r) => ({ product: r.product, qty: String(r.qty), cost: String(r.cost), serials: r.serials })), by: ctx.who() };
      if (!data.lines.length) { $('pi-msg').textContent = 'ضيف منتج الأول'; return; }
      $('pi-draft').disabled = true;
      try { await ops.saveDraft('purchaseDrafts', inv.draftId || undefined, data); inv = null; purchasesList(); } catch { $('pi-draft').disabled = false; $('pi-msg').textContent = 'مش قادر أحفظ المسودة دلوقتي'; }
    };
    if (!session.isAdmin) return;
    $('pi-save').onclick = async () => {
      const msg = $('pi-msg'); msg.textContent = '';
      let prepared;
      try {
        const { supplierId, warehouseId } = inv, date = todayStr();
        if (!supplierId) throw new Error('اختار المورد');
        if (!inv.rows.length) throw new Error('ضيف منتج واحد على الأقل');
        let paidLeft = piastres(inv.paid);
        const g = gross();
        const shares = splitDiscount(g, discountOf(sum(g, (v) => v)));
        const sup = suppliers.find((x) => x.id === supplierId), wh = warehouses.find((x) => x.id === warehouseId);
        if (sup?.branchId && wh?.branchId && sup.branchId !== wh.branchId) throw new Error('المورد ده مش متاح لفرع المخزن المختار');
        const sns = new Set();
        prepared = inv.rows.map((r, n) => {
          const productId = r.product, p = products.find((x) => x.id === productId);
          const qty = Number(r.qty), unitCost = piastres(r.cost);
          const serials = p?.trackSerial ? parseSerials(r.serials) : [];
          serials.forEach((sn) => { if (sns.has(sn)) throw new Error('سيريال متكرر: ' + sn); sns.add(sn); });
          // المدفوع بيتوزع على البنود بالترتيب
          const net = qty * unitCost - shares[n];
          const paidNow = Math.max(0, Math.min(paidLeft, net)); paidLeft -= paidNow;
          validatePurchase({ supplierId, productId, warehouseId, qty, unitCost, paidNow, serials, trackSerial: !!p?.trackSerial });
          return { data: { productId, warehouseId, qty, total: net, paidNow, date }, serials };
        });
        if (paidLeft !== 0) throw new Error('المدفوع لازم يكون بين صفر والإجمالي');
      } catch (err) { msg.textContent = err.message; return; }
      $('pi-save').disabled = true; msg.textContent = 'جاري الترحيل...';
      try {
        await ctx.guardStock('movement');
        // الصنف المتتبع: بند لكل سيريال، والقيمة والمدفوع موزعين بالقرش
        const lineList = prepared.flatMap(({ data, serials }) => {
          const base = { productId: data.productId, warehouseId: data.warehouseId };
          if (!serials.length) return [{ ...base, qty: data.qty, total: data.total, paidNow: data.paidNow }];
          let left = data.paidNow;
          return serials.map((serial, i) => {
            const total = Math.floor(data.total / serials.length) + (i < data.total % serials.length ? 1 : 0);
            const paidNow = Math.min(left, total); left -= paidNow;
            return { ...base, qty: 1, total, paidNow, serial };
          });
        });
        await ops.createPurchase({ supplierId: inv.supplierId, ref: inv.ref.trim(), notes: inv.notes.trim(), accountId: inv.accountId || 'main', lines: lineList }, inv.draftId || undefined);
        inv = null; purchasesList();
      } catch (err) {
        $('pi-save').disabled = false;
        msg.textContent = msgOf(err, 'الفاتورة ما اكتملتش. راجع «فواتير لم يكتمل ترحيلها» قبل ما تعيدها.');
      }
    };
  }

  // ===== دفعات الموردين =====
  let spTab = 'due';
  async function paymentForm(d, id, draft, done) {
    const accounts = await openAccounts(), inv = d.openInvoices(id), due = d.dueOf(id);
    let account = accounts.some((a) => a.id === draft?.accountId) ? draft.accountId : accounts[0]?.id || '';
    let method = draft?.method || 'cash';
    const m = popup('تسجيل دفعة: ' + hx(nameIn(d.suppliers, id)), `<div class="by-due"><span>المستحق الآن</span><b>${money(due)} ج.م</b></div>
      <label><span class="by-lbl">قيمة الدفعة<button type="button" class="rp-link" data-all>سدد الكل</button></span><input class="by-big" data-f="amount" type="number" min="0" step="0.01" inputmode="decimal" value="${draft ? draft.amount / 100 : ''}"></label>
      <div class="sl-row"><span>الباقي بعد الدفعة</span><b data-after></b></div>
      <div class="fx-lbl">الحساب المسحوب منه${accountCards(accounts, account)}</div>
      <div class="fx-lbl">طريقة الدفع${chips('method', Object.entries(METHODS), method)}</div>
      <div class="st-two"><label>تاريخ الدفع<input type="date" data-f="date" value="${todayStr()}" readonly></label><label>الرقم المرجعي<input data-f="ref" placeholder="اختياري" value="${hx(draft?.ref)}"></label></div>
      ${inv.length ? `<div class="by-line"><div class="sl-head"><b>توزيع الدفعة على الفواتير (اختياري)</b><button type="button" class="rp-link" data-oldest>وزّع على الأقدم</button></div>${inv.map((v) => `<div class="sl-row"><span>${short(v.id)} · ${dmy(v.date)}<br><small class="muted">المفتوح ${money(v.open)}</small></span><input type="number" min="0" step="0.01" data-al="${v.id}" aria-label="المبلغ على الفاتورة" value="${draft?.allocations?.[v.id] ? draft.allocations[v.id] / 100 : ''}"></div>`).join('')}</div>` : ''}
      <label>ملاحظات<input data-f="notes" placeholder="اختياري" value="${hx(draft?.notes)}"></label>
      <label class="by-check"><input type="checkbox" data-over> السماح بدفعة أكبر من المستحق (الزيادة رصيد للشركة)</label>
      <small class="ferr" data-msg></small><div class="by-two">${session.isAdmin ? btn('data-ok="post"', 'حفظ واعتماد', 'btn-primary') : ''}${btn('data-ok="draft"', 'حفظ كمسودة')}</div>`);
    const amountBox = m.querySelector('[data-f="amount"]');
    const after = () => { m.querySelector('[data-after]').textContent = money(due - piastres(amountBox.value)); };
    amountBox.oninput = after; after();
    m.querySelector('[data-all]').onclick = () => { amountBox.value = Math.max(0, due) / 100; after(); };
    const oldest = m.querySelector('[data-oldest]');
    if (oldest) oldest.onclick = () => {
      let left = piastres(amountBox.value);
      m.querySelectorAll('[data-al]').forEach((e) => { const take = Math.min(left, inv.find((v) => v.id === e.dataset.al).open); left -= take; e.value = take ? take / 100 : ''; });
    };
    onAccounts(m, (a) => { account = a; method = methodOf(accounts.find((x) => x.id === a)); m.querySelectorAll('[data-chips="method"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === method)); });
    onChips(m, 'method', (v) => { method = v; });
    m.querySelectorAll('[data-ok]').forEach((b) => b.onclick = async () => {
      const msg = m.querySelector('[data-msg]'), f = {};
      m.querySelectorAll('[data-f]').forEach((e) => f[e.dataset.f] = e.value.trim());
      const data = { ...f, method, accountId: account || 'main', supplierId: id, amount: piastres(f.amount), allocations: {}, by: ctx.who() };
      try {
        m.querySelectorAll('[data-al]').forEach((e) => {
          const v = piastres(e.value);
          if (v < 0 || v > inv.find((x) => x.id === e.dataset.al).open) throw new Error('التوزيع أكبر من المفتوح على الفاتورة');
          if (v) data.allocations[e.dataset.al] = v;
        });
        if (sum(Object.values(data.allocations), (v) => v) > data.amount) throw new Error('التوزيع أكبر من قيمة الدفعة');
        validateSupplierPayment(data.amount, m.querySelector('[data-over]').checked ? Infinity : due);
        if (b.dataset.ok === 'post' && !account) throw new Error('افتح الخزنة الأول');
      } catch (err) { msg.textContent = err.message; return; }
      b.disabled = true;
      try {
        if (b.dataset.ok === 'draft') { await ops.saveDraft('supplierPaymentDrafts', draft?.id, data); m.remove(); done(); return; }
        const opId = await ops.paySupplier(data, draft?.id);
        m.remove();
        paid(d, { ...data, id: opId }, due, done);
      } catch (err) { b.disabled = false; msg.textContent = msgOf(err, 'مش قادر أحفظ دلوقتي'); }
    });
  }

  async function paymentsPage() {
    loading();
    const [d, drafts] = await Promise.all([loadDues(), readAll('supplierPaymentDrafts')]);
    if (!here('purchases.payments')) return;
    const { suppliers, payments, allPayments, dueOf, openInvoices } = d;
    const owed = suppliers.filter((x) => dueOf(x.id) > 0);
    const month = todayStr().slice(0, 7);
    const inMonth = allPayments.filter((p) => p.date.slice(0, 7) === month);
    const paidMonth = sum(inMonth, (p) => p.amount) - sum(allPayments.filter((p) => p.reversal?.date.slice(0, 7) === month), (p) => p.amount);
    const loose = sum(payments, (p) => p.amount) - sum(payments, (p) => sum(Object.values(p.allocations || {}), (v) => v));
    const count = inMonth.filter((p) => !p.reversal).length;
    viewEl.innerHTML = pageHead('دفعات الموردين', 'المستحق لكل مورد وسجل الدفعات.', btn('id="sp-new"', '+ دفعة جديدة', 'btn-primary'))
      + kpis([['المستحق للموردين', money(sum(owed, (x) => dueOf(x.id))), '#3b82f6', `${owed.length} مورد`], ['المدفوع هذا الشهر', money(paidMonth), '#10b981', `${count} دفعة`],
        ['مسودات بانتظار الاعتماد', drafts.length, '#8b5cf6', drafts.length ? 'مستنية المدير' : 'مفيش حاجة مستنية'], ['مدفوع غير موزع على فواتير', money(loose), '#f59e0b', 'اتدفع ومش متحدد على فاتورة']])
      + `<div class="by-tabs"><div class="by-seg">${btn('data-tab="due"', `المستحق للموردين · ${owed.length}`)}${btn('data-tab="log"', 'سجل الدفعات')}</div><input id="sp-q" class="by-search" type="search" placeholder="🔍 ابحث باسم المورد أو رقم الهاتف"></div><div id="sp-table"></div>`;
    const match = (id) => { const q = norm($('sp-q').value.trim()), x = suppliers.find((i) => i.id === id); return !q || norm([x?.name, x?.phone].join(' ')).includes(q); };
    const days = (date) => Math.round((Date.parse(todayStr()) - Date.parse(date)) / 86400000);
    // الرصيد قبل وبعد دفعة قديمة مش محفوظ، فالسند المعاد طباعته من غيرهم
    const voucherOf = (p) => ({ x: suppliers.find((i) => i.id === p.supplierId) || { name: '—' }, p });
    const draw = () => {
      viewEl.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === spTab));
      const t = $('sp-table');
      if (spTab === 'due') {
        const list = owed.filter((x) => match(x.id)).map((x) => {
          const inv = openInvoices(x.id);
          return { x, inv, last: payments.filter((p) => p.supplierId === x.id).map((p) => p.date).sort().pop() };
        });
        const oldest = (r) => (r.inv[0] ? `${dmy(r.inv[0].date)} ${days(r.inv[0].date) > 0 ? badge('warn', `من ${days(r.inv[0].date)} يوم`) : ''}` : '—');
        const actions = (r) => acts([session.isAdmin ? btn(`data-pay="${r.x.id}"`, 'سداد', 'btn-small by-pay') : btn(`data-pay="${r.x.id}"`, 'مسودة دفعة'), btn(`data-st="${r.x.id}"`, 'كشف الحساب'), wa(r.x.phone, reminder(r.x, dueOf(r.x.id)))]);
        t.innerHTML = !list.length ? empty('مفيش مستحقات') : `<section class="dpanel">${both(['المورد', 'المستحق له', 'فواتير مفتوحة', 'أقدم فاتورة', 'آخر دفعة', ''],
          list.map((r) => ({ r, cells: [`<b>${hx(r.x.name)}</b><br><small class="muted">${hx(r.x.phone)}</small>`, `<b class="by-red">${money(dueOf(r.x.id))}</b>`, r.inv.length, oldest(r), r.last ? dmy(r.last) : 'لم يُدفع له بعد', actions(r)] })),
          ({ r }) => `<span class="fx-top"><span class="fx-who"><b>${hx(r.x.name)}</b><small>${[hx(r.x.phone), r.inv.length + ' فاتورة مفتوحة'].filter(Boolean).join(' · ')}</small></span><b class="by-red">${money(dueOf(r.x.id))}</b></span><span><small class="muted">أقدم فاتورة: </small>${oldest(r)}<br><small class="muted">آخر دفعة: ${r.last ? dmy(r.last) : 'لم يُدفع له بعد'}</small></span>${actions(r)}`)}</section>`;
      } else {
        const list = [...drafts.map((x) => ({ ...x, draft: true })), ...[...allPayments].sort((a, b) => b.date.localeCompare(a.date))].filter((p) => match(p.supplierId));
        const how = (p) => `${METHODS[p.method] || '—'} · ${hx(nameIn(d.accounts, p.accountId))}`;
        const state = (p) => (p.draft ? badge('warn', 'مسودة') : p.reversal ? `${badge('mute', 'معكوسة')}<br><small class="muted">${dmy(p.reversal.date)} · ${hx(p.reversal.reason)}</small>` : badge('ok', 'معتمدة'));
        const actions = (p) => acts(p.draft ? [btn(`data-open="${p.id}"`, 'فتح', 'btn-small by-pay'), btn(`data-drop="${p.id}"`, 'حذف')]
          : p.reversal ? [] : [btn(`data-print="${p.id}"`, 'طباعة'), wa(voucherOf(p).x.phone, voucherText(voucherOf(p).x, p, null)), session.isAdmin && p.opId && btn(`data-back="${p.id}"`, 'عكس الدفعة')]);
        t.innerHTML = !list.length ? empty('مفيش دفعات') : `<section class="dpanel">${both(['التاريخ', 'المورد', 'المبلغ', 'الطريقة والحساب', 'الحالة', ''],
          list.map((p) => ({ p, cells: [dmy(p.date), `<b>${hx(nameIn(suppliers, p.supplierId))}</b>`, `<b>${money(p.amount)}</b>`, how(p), state(p), actions(p)] })),
          ({ p }) => `<span class="fx-top"><span class="fx-who"><b>${hx(nameIn(suppliers, p.supplierId))}</b><small>${dmy(p.date)} · ${how(p)}</small></span><b>${money(p.amount)}</b></span><span>${state(p)}</span>${actions(p)}`)}</section>`;
      }
      t.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => paymentForm(d, b.dataset.pay, null, paymentsPage));
      t.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => statement(suppliers.find((x) => x.id === b.dataset.st), d));
      t.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { const x = drafts.find((i) => i.id === b.dataset.open); paymentForm(d, x.supplierId, x, paymentsPage); });
      t.querySelectorAll('[data-drop]').forEach((b) => b.onclick = async () => { if (!await askDelete('مسودة الدفعة دي')) return; try { await ops.dropDraft('supplierPaymentDrafts', b.dataset.drop); paymentsPage(); } catch { tell('مش قادر أحذف'); } });
      t.querySelectorAll('[data-print]').forEach((b) => b.onclick = () => { const v = voucherOf(allPayments.find((x) => x.id === b.dataset.print)); printVoucher(d, v.x, v.p, null); });
      t.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => { const p = allPayments.find((x) => x.id === b.dataset.back); askReverse(`دفعة ${hx(nameIn(suppliers, p.supplierId))} · ${fmt(p.amount)} ج.م`, 'المبلغ هيرجع لنفس الخزنة، ومديونية المورد هترجع.', (why) => ops.reverseSupplierPayment(p.id, why), paymentsPage); });
    };
    viewEl.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { spTab = b.dataset.tab; draw(); });
    $('sp-q').oninput = draw;
    $('sp-new').onclick = () => {
      const m = popup('دفعة جديدة', `<input type="search" class="by-search" data-q placeholder="🔍 اختر المورد…" aria-label="اختر المورد"><div data-list></div>`);
      const list = () => {
        const q = norm(m.querySelector('[data-q]').value.trim());
        m.querySelector('[data-list]').innerHTML = owed.filter((x) => !q || norm(x.name + ' ' + x.phone).includes(q)).map((x) => `<button type="button" class="by-pick" data-s="${x.id}"><span class="fx-who"><b>${hx(x.name)}</b><small>${[hx(x.phone), openInvoices(x.id).length + ' فاتورة مفتوحة'].filter(Boolean).join(' · ')}</small></span><b class="by-red">${money(dueOf(x.id))}</b></button>`).join('') || '<small class="muted">مفيش مورد له مستحقات</small>';
        m.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { m.remove(); paymentForm(d, b.dataset.s, null, paymentsPage); });
      };
      m.querySelector('[data-q]').oninput = list; list();
    };
    draw();
  }

  // ===== مرتجعات المشتريات =====
  const reasonOf = (r) => (r.reason && r.reason !== 'مرتجع مورد' ? r.reason : '');
  let prTab = 'all';
  async function returnsList() {
    route('purchases.returns');
    loading();
    const [d, st, drafts] = await Promise.all([loadDues(), ctx.loadStock(), readAll('returnDrafts')]);
    if (!here('purchases.returns')) return;
    // مسودات الشكل القديم (صنف واحد) بتتفتح في الشاشة الجديدة
    const mine = drafts.filter((x) => x.kind === 'prm' || x.kind === 'pr').map((x) => (x.kind === 'prm' ? x : { id: x.id, date: x.date, supplierId: x.fields?.['pr-supplier'], credit: piastres(x.fields?.['pr-credit']), lines: [{ product: x.fields?.['pr-product'], qty: Number(x.fields?.['pr-qty'] || 1), serials: x.fields?.['pr-serials'] || '' }] }));
    const invoiceOf = (r) => String(r.lineKey || '').replace(/_\d+$/, '');
    const rows = d.returns.sort((a, b) => (b.at?.seconds || 0) - (a.at?.seconds || 0) || String(b.date).localeCompare(String(a.date)));
    viewEl.innerHTML = pageHead('مرتجع مشتريات', 'رجوع بضاعة للمورد.', session.isAdmin ? btn('id="pr-new"', '+ مرتجع جديد', 'btn-primary') : '')
      + kpis([['قيمة المرتجعات', money(sum(rows, (r) => r.credit || 0)), '#8b5cf6'], ['اتخصم من دين الموردين', money(sum(rows, (r) => r.credit || 0)), '#10b981'], ['قطع رجعت', sum(rows, (r) => r.qty), '#f59e0b']])
      + `<input id="pr-q" class="by-search" type="search" placeholder="🔍 ابحث باسم المورد أو الصنف أو رقم المستند">`
      + chips('pr', [['all', `الكل ${rows.length + mine.length}`], ['draft', `مسودات ${mine.length}`]], prTab)
      + '<div id="pr-body"></div>';
    const textOf = (r) => `السلام عليكم، ${nameIn(d.suppliers, r.supplierId)}\nرجّعنا ${nameIn(st.products, r.productId)} × ${r.qty} بتاريخ ${dmy(r.date)} بقيمة ${money(r.credit)} ج.م\nرقم المرتجع: ${short(r.id)}`;
    const print = (r) => doc(`مرتجع مشتريات ${short(r.id)}`, [`المورد: ${hx(nameIn(d.suppliers, r.supplierId))}`, `التاريخ: ${dmy(r.date)}`], ['الصنف', 'الكمية', 'القيمة', 'من فاتورة'],
      [[hx(nameIn(st.products, r.productId)), r.qty, fmt(r.credit), short(invoiceOf(r))]], ['أمين المخزن', 'استلمه المورد'], reasonOf(r) ? `<p>السبب: ${hx(reasonOf(r))}</p>` : '');
    const draw = () => {
      const q = norm($('pr-q').value.trim());
      const all = [...mine.map((x) => ({ ...x, draft: true })), ...(prTab === 'draft' ? [] : rows)]
        .filter((r) => !q || norm([short(r.id), nameIn(d.suppliers, r.supplierId), ...(r.draft ? r.lines.map((l) => nameIn(st.products, l.product)) : [nameIn(st.products, r.productId)])].join(' ')).includes(q));
      const items = (r) => (r.draft ? r.lines.map((l) => `${hx(nameIn(st.products, l.product))} × ${l.qty}`).join('، ') : `${hx(nameIn(st.products, r.productId))} × ${r.qty}`);
      const from = (r) => (r.draft ? (r.invoiceId ? `من فاتورة ${short(r.invoiceId)}` : '') : `من فاتورة ${short(invoiceOf(r))}`);
      const value = (r) => money(r.draft ? r.credit || 0 : r.credit);
      const state = (r) => (r.draft ? badge('warn', 'مسودة') : badge('ok', 'مسجل'));
      const actions = (r) => acts(r.draft ? [btn(`data-o="${r.id}"`, 'فتح', 'btn-small by-pay'), btn(`data-r="${r.id}"`, 'حذف')]
        : [btn(`data-view="${r.id}"`, 'عرض'), btn(`data-print="${r.id}"`, 'طباعة'), wa(d.suppliers.find((x) => x.id === r.supplierId)?.phone, textOf(r))]);
      $('pr-body').innerHTML = !all.length ? empty('مفيش مرتجعات') : `<section class="dpanel">${both(['المستند', 'المورد', 'التاريخ', 'الأصناف', 'القيمة', 'الحالة', ''],
        all.map((r) => ({ r, cells: [`<b>${short(r.id)}</b><br><small class="muted">${from(r)}</small>`, `<b>${hx(nameIn(d.suppliers, r.supplierId))}</b>`, dmy(r.date), items(r), `<b>${value(r)}</b>`, state(r), actions(r)] })),
        ({ r }) => `<span class="fx-top"><span class="fx-who"><b>${hx(nameIn(d.suppliers, r.supplierId))}</b><small>${short(r.id)} · ${from(r)} · ${dmy(r.date)}</small></span><b>${value(r)}</b></span><span>${items(r)}</span><span>${state(r)}</span>${actions(r)}`)}</section>`;
      const body = $('pr-body'), of = (id) => rows.find((r) => r.id === id);
      body.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => {
        const r = of(b.dataset.view);
        popup('مرتجع ' + short(r.id), [['المورد', hx(nameIn(d.suppliers, r.supplierId))], ['الصنف', `${items(r)}`], ['القيمة', money(r.credit) + ' ج.م'], ['من فاتورة', short(invoiceOf(r))], ['التاريخ', dmy(r.date)], ['السيريال', r.serialId ? hx(r.serialId.slice(r.serialId.indexOf('_') + 1)) : '—'], ['السبب', hx(reasonOf(r)) || '—']]
          .map(([k, v]) => `<div class="sl-row"><span>${k}</span><b>${v}</b></div>`).join(''));
      });
      body.querySelectorAll('[data-print]').forEach((b) => b.onclick = () => print(of(b.dataset.print)));
      body.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => newReturn(mine.find((x) => x.id === b.dataset.o)));
      body.querySelectorAll('[data-r]').forEach((b) => b.onclick = async () => { if (!await askDelete('مسودة المرتجع دي')) return; try { await ops.dropDraft('returnDrafts', b.dataset.r); returnsList(); } catch { tell('مش قادر أحذف'); } });
    };
    onChips(viewEl, 'pr', (v) => { prTab = v; draw(); });
    $('pr-q').oninput = draw;
    if (session.isAdmin) $('pr-new').onclick = () => newReturn();
    draw();
  }

  async function newReturn(draft) {
    route('purchases.returns', 'new');
    loading();
    const [d, st, totals] = await Promise.all([loadDues(), ctx.loadStock(), readAll('purchaseReturnTotals')]);
    if (!here('purchases.returns')) return;
    const { products, warehouses, movements, serialEvents } = st;
    // الفواتير اللي لسه فيها كمية تترجع
    const posted = [...d.invoices.values()].filter((v) => v.lines[0].productId && v.lines.every((l) => l.status === 'posted'));
    const back = (l) => totals.find((t) => t.id === l.id)?.qty || 0;
    const usable = posted.filter((v) => v.lines.some((l) => l.qty > back(l)));
    const sups = d.suppliers.filter((x) => usable.some((v) => v.supplierId === x.id));
    const state = { draftId: draft?.id || '', supplierId: draft?.supplierId || sups[0]?.id || '', invoiceId: draft?.invoiceId || '', reason: draft?.reason || '', credit: draft ? draft.credit / 100 : null, rows: {} };
    (draft?.lines || []).forEach((l) => { state.rows[l.product] = { on: true, qty: Number(l.qty), serials: l.serials || '' }; });
    viewEl.innerHTML = `<button type="button" class="rp-link" id="pr-back">‹ رجوع للمرتجعات</button>` + pageHead('مرتجع مشتريات جديد', 'رجوع بضاعة للمورد.')
      + (!sups.length ? empty('مفيش فواتير شراء فيها بضاعة تترجع') : `<div class="sl-cols"><div>
          <section class="dpanel"><h3><span class="st-step">1</span> المورد والفاتورة</h3><label>المورد<select id="pr-supplier">${sups.map((x) => `<option value="${x.id}" ${x.id === state.supplierId ? 'selected' : ''}>${hx(x.name)}</option>`).join('')}</select></label><div id="pr-invoice"></div></section>
          <section class="dpanel"><h3><span class="st-step">2</span> الأصناف الراجعة (صنف أو أكتر)</h3><div id="pr-lines"></div></section>
        </div><div>
          <section class="dpanel sl-sum"><h3><span class="st-step">3</span> الحساب</h3><div class="by-value"><small id="pr-count"></small><b id="pr-value">0</b></div>
            <label>المخصوم من المستحق (ج.م) · محسوب من الفاتورة وتقدر تعدله<input id="pr-credit" type="number" min="0" step="0.01" inputmode="decimal"></label>
            <div class="sl-row"><span>عليك للمورد دلوقتي</span><b id="pr-now"></b></div><div class="sl-row"><span>يتخصم</span><b id="pr-less"></b></div><div class="sl-row by-after"><span>الباقي عليك بعد المرتجع</span><b id="pr-after"></b></div>
            <label>سبب المرتجع<input id="pr-reason" placeholder="اختياري" maxlength="300" value="${hx(state.reason)}"></label>
            <div class="by-warn">⚠ البضاعة هتخرج من المخزن ودين المورد هيقل.</div>
            ${btn('id="pr-save"', 'تسجيل المرتجع', 'btn-primary')}${session.flags.noReturnDraft ? '' : btn('id="pr-draft"', 'حفظ كمسودة')}<small class="ferr" id="pr-msg"></small></section>
        </div></div>`);
    $('pr-back').onclick = () => returnsList();
    if (!sups.length) return;
    // الأصناف المجمعة من بنود الفاتورة (الصنف المتتبع له بند لكل سيريال)
    const itemsOf = () => {
      const v = usable.find((x) => x.id === state.invoiceId);
      const m = new Map();
      (v?.lines || []).forEach((l) => {
        const k = m.get(l.productId) || { product: l.productId, warehouseId: l.warehouseId, bought: 0, left: 0, total: 0, ids: [] };
        k.bought += l.qty; k.left += l.qty - back(l); k.total += l.total; k.ids.push(l.id); m.set(l.productId, k);
      });
      return [...m.values()].map((k) => ({ ...k, unit: Math.round(k.total / k.bought), stock: balance(movements, k.product, k.warehouseId) }));
    };
    const picked = () => itemsOf().filter((k) => state.rows[k.product]?.on).map((k) => ({ ...k, ...state.rows[k.product] }));
    const totalsNow = () => {
      const list = picked(), value = sum(list, (k) => k.unit * Number(k.qty || 0));
      const credit = state.credit === null ? value : piastres(state.credit);
      return { list, value, credit };
    };
    const refresh = () => {
      const { list, value, credit } = totalsNow(), due = d.dueOf(state.supplierId);
      $('pr-count').textContent = `قيمة المرتجع · ${list.length} صنف`; $('pr-value').textContent = money(value);
      if (state.credit === null) $('pr-credit').value = value / 100;
      $('pr-now').textContent = money(due); $('pr-less').textContent = `− ${money(credit)}`; $('pr-after').textContent = money(due - credit);
    };
    const drawLines = () => {
      const items = itemsOf();
      $('pr-lines').innerHTML = items.map((k, i) => {
        const p = products.find((x) => x.id === k.product), r = state.rows[k.product] ||= { on: false, qty: 1, serials: '' }, max = Math.min(k.left, k.stock);
        return `<div class="sl-ret ${r.on ? 'on' : ''}" data-line="${i}"><button type="button" class="sl-pick" data-on ${max < 1 ? 'disabled' : ''}><span class="fx-who"><b>${hx(p?.name)}</b><small>اشتريت ${k.bought} · المتاح في المخزن ${k.stock} · سعر الشراء ${money(k.unit)}</small></span><i>${r.on ? '✓' : ''}</i></button>
          ${r.on ? `<div class="sl-ret-qty">${stepper('id="pr-qty' + (i ? '-' + i : '') + '" data-qty', i, r.qty)}<span><small class="muted">قيمة الصنف</small> <b>${money(k.unit * r.qty)}</b></span></div>${p?.trackSerial ? `<label>السيريالات<textarea data-serials rows="3">${hx(r.serials)}</textarea></label>` : ''}` : ''}</div>`;
      }).join('') || '<small class="muted">اختار الفاتورة الأول</small>';
      $('pr-lines').querySelectorAll('[data-line]').forEach((row) => {
        const k = items[Number(row.dataset.line)], r = state.rows[k.product], max = Math.min(k.left, k.stock);
        const set = (qty) => { r.qty = Math.min(max, Math.max(1, qty)); state.credit = null; drawLines(); };
        row.querySelector('[data-on]').onclick = () => { r.on = !r.on; state.credit = null; drawLines(); };
        const q = row.querySelector('[data-qty]');
        if (q) {
          q.oninput = () => { r.qty = Number(q.value); state.credit = null; refresh(); };
          q.onchange = () => set(Number(q.value) || 1);
          row.querySelector('[data-plus]').onclick = () => set(Number(r.qty) + 1);
          row.querySelector('[data-minus]').onclick = () => set(Number(r.qty) - 1);
        }
        const s = row.querySelector('[data-serials]');
        if (s) s.oninput = () => { r.serials = s.value; };
      });
      refresh();
    };
    const drawInvoice = () => {
      const list = usable.filter((v) => v.supplierId === state.supplierId).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const v = list.find((x) => x.id === state.invoiceId) || null;
      const info = (x) => `<span class="fx-who"><b>فاتورة ${short(x.id)}</b><small>${dmy(x.date)} · ${hx(nameIn(warehouses, x.lines[0].warehouseId))} · الإجمالي ${money(x.total)} · المفتوح ${money(x.open)}</small></span>`;
      $('pr-invoice').innerHTML = v ? `<div class="by-inv">${info(v)}<button type="button" class="rp-link" data-change>تغيير</button></div>` : list.map((x) => `<button type="button" class="by-pick" data-i="${x.id}">${info(x)}</button>`).join('');
      $('pr-invoice').querySelector('[data-change]')?.addEventListener('click', () => { state.invoiceId = ''; state.rows = {}; state.credit = null; drawInvoice(); drawLines(); });
      $('pr-invoice').querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { state.invoiceId = b.dataset.i; state.rows = {}; state.credit = null; drawInvoice(); drawLines(); });
    };
    const only = () => { const l = usable.filter((v) => v.supplierId === state.supplierId); if (l.length === 1) state.invoiceId = l[0].id; };
    if (!draft) only();
    $('pr-supplier').onchange = () => { state.supplierId = $('pr-supplier').value; state.invoiceId = ''; state.rows = {}; state.credit = null; only(); drawInvoice(); drawLines(); };
    $('pr-credit').oninput = () => { state.credit = $('pr-credit').value; refresh(); };
    $('pr-reason').oninput = () => { state.reason = $('pr-reason').value; };
    drawInvoice(); drawLines();
    if (state.credit !== null) $('pr-credit').value = state.credit;

    if ($('pr-draft')) $('pr-draft').onclick = async () => {
      const { list, credit } = totalsNow();
      if (!list.length) { $('pr-msg').textContent = 'اختار الأصناف الراجعة الأول'; return; }
      $('pr-draft').disabled = true;
      try {
        await ops.saveDraft('returnDrafts', state.draftId || undefined, { kind: 'prm', supplierId: state.supplierId, invoiceId: state.invoiceId, reason: state.reason, credit, date: todayStr(), by: ctx.who(), lines: list.map((k) => ({ product: k.product, qty: Number(k.qty), serials: k.serials })) });
        returnsList();
      } catch { $('pr-draft').disabled = false; $('pr-msg').textContent = 'مش قادر أحفظ المسودة'; }
    };
    $('pr-save').onclick = async () => {
      const msg = $('pr-msg'); msg.textContent = '';
      const { list, value, credit } = totalsNow();
      let shares;
      try {
        if (!list.length) throw new Error('اختار الأصناف الراجعة الأول');
        if (credit > value) throw new Error(`قيمة المرتجع أكبر من تكلفة الشراء (${money(value)})`);
        // القيمة اللي المستخدم كتبها بتتوزع على الأصناف بنسبة تكلفتها
        const cut = splitDiscount(list.map((k) => k.unit * Number(k.qty)), value - credit);
        shares = list.map((k, i) => k.unit * Number(k.qty) - cut[i]);
        list.forEach((k, i) => {
          const p = products.find((x) => x.id === k.product);
          if (Number(k.qty) > k.left) throw new Error(`${p.name}: المتاح للإرجاع من الفاتورة ${k.left}`);
          validatePurchaseReturn({ productId: k.product, warehouseId: k.warehouseId, qty: Number(k.qty), serials: p.trackSerial ? parseSerials(k.serials) : [], trackSerial: !!p.trackSerial, serialEvents, balanceNow: k.stock, credit: shares[i] });
        });
      } catch (err) { msg.textContent = err.message; return; }
      $('pr-save').disabled = true; msg.textContent = 'جاري التسجيل...';
      let done = 0;
      try {
        await ctx.guardStock('movement');
        for (const [i, k] of list.entries()) {
          const p = products.find((x) => x.id === k.product);
          await ops.returnPurchase({ supplierId: state.supplierId, productId: k.product, warehouseId: k.warehouseId, qty: Number(k.qty), credit: shares[i], serials: p.trackSerial ? parseSerials(k.serials) : [], lineIds: k.ids, ...(state.reason.trim() ? { reason: state.reason.trim() } : {}) });
          done++;
        }
        if (state.draftId) { try { await ops.dropDraft('returnDrafts', state.draftId); } catch { tell('المرتجع اتحفظ، بس المسودة لسه موجودة. احذفها ومتعتمدهاش تاني'); } }
        returnsList();
      } catch (err) {
        if (done) { tell(`اتسجل ${done} من ${list.length} أصناف بس. ${msgOf(err, '')} راجع قايمة المرتجعات قبل ما تعيد.`); return returnsList(); }
        $('pr-save').disabled = false;
        msg.textContent = msgOf(err, 'مش قادر أسجل المرتجع دلوقتي');
      }
    };
  }

  return { suppliersList, purchasesList, purchaseInvoice, paymentsPage, returnsList };
}
