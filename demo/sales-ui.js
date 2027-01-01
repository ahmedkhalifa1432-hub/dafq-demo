// المبيعات: البيع الكاش، ومرتجعات المبيعات ومرتجع جديد
import { balance, parseSerials } from './stock.js?v=629393f61049';
import { applyDiscount } from './discount.js?v=629393f61049';
import { priceOptions } from './products.js?v=629393f61049';
import { saleReturnMath } from './ops.js?v=629393f61049';
import { pageHead } from './page-head.js?v=629393f61049';
import { short, dm, dmy, sum, norm, piastres, chips, onChips, kpis, empty, both, findBox, finder, printTable } from './ui-kit.js?v=629393f61049';

const cashNet = (r) => r.amount - (r.returnedAmount || 0);

export function createSales(ctx) {
  const { viewEl, fmt, hx, todayStr, repo, ops, popup, session, ask, askDelete, tell, route } = ctx;
  const readAll = async (n) => { try { return (await repo.snap(n)).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { return []; } };
  const money = (v) => fmt(v).replace(/\.00$/, '');
  const msgOf = (err, fallback) => (err.constructor.name === 'OpError' || String(err.message).includes('متوقف') ? err.message : fallback);
  const loading = () => { viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>'; };
  const here = (key) => document.body.dataset.page === key;
  const doc = printTable(ctx.printDoc);
  const accountCards = (accounts, cur) => `<div class="sl-accs">${accounts.map((a) => `<button type="button" data-acc="${a.id}" class="${a.id === cur ? 'on' : ''}"><i>${a.type === 'bank' ? '🏦' : '💵'}</i><span>${hx(a.name)}</span></button>`).join('')}</div>`;
  const stepper = (attr, i, value) => `<span class="st-stepper"><button type="button" data-plus="${i}" aria-label="زوّد">+</button><input type="number" min="1" step="1" ${attr} value="${value}" aria-label="الكمية"><button type="button" data-minus="${i}" aria-label="قلّل">−</button></span>`;
  const openAccounts = async () => {
    const [accounts, opened] = await Promise.all([ctx.cashAccounts(), readAll('cashBalances')]);
    return accounts.filter((a) => opened.some((o) => o.id === a.id));
  };

  // ===== البيع الكاش =====
  const sale = { warehouse: '', rows: [], disc: '', mode: 'amount', name: '', phone: '', account: '', paid: '' };
  async function cashSale(openId = '') {
    route('sales.cash', openId ? 'inv' : '', openId);
    loading();
    const [rows, st, accounts, balances] = await Promise.all([readAll('cashSales'), ctx.loadStock(), openAccounts(), readAll('stockBalances')]);
    if (!here('sales.cash')) return;
    const products = st.products.filter((p) => p.active !== false), warehouses = st.warehouses.filter((w) => w.active !== false);
    const pById = new Map(st.products.map((p) => [p.id, p]));
    const pname = (id) => pById.get(id)?.name || 'صنف';
    const invoices = new Map();
    rows.filter((r) => r.kind === 'sale').sort((a, b) => (a.lineNo || 0) - (b.lineNo || 0)).forEach((r) => {
      if (!invoices.has(r.invoiceId)) invoices.set(r.invoiceId, []);
      invoices.get(r.invoiceId).push(r);
    });
    const list = [...invoices.entries()].sort((a, b) => (b[1][0].at?.seconds || 0) - (a[1][0].at?.seconds || 0));
    const serialOf = (l) => (l.serialId ? l.serialId.slice(l.serialId.indexOf('_') + 1) : '');
    const printInvoice = (id, ls) => doc(`فاتورة كاش ${short(id)}`, [`العميل: ${hx(ls[0].customerName || 'عميل نقدي')}`, `التاريخ: ${dmy(ls[0].date)}`], ['الصنف', 'الكمية', 'سعر الوحدة', 'الإجمالي'],
      ls.map((l) => [hx(pname(l.productId)) + (l.serialId ? `<br>سيريال ${hx(serialOf(l))}` : ''), l.qty, fmt(Math.round(l.amount / l.qty)), fmt(l.amount)]), [], `<p><b>الصافي: ${fmt(sum(ls, cashNet))} ج.م</b></p>`);
    if (openId && invoices.has(openId)) return showInvoice(openId, invoices.get(openId));

    if (!warehouses.some((w) => w.id === sale.warehouse)) sale.warehouse = warehouses[0]?.id || '';
    if (!accounts.some((a) => a.id === sale.account)) sale.account = accounts[0]?.id || '';
    sale.rows = sale.rows.filter((r) => products.some((p) => p.id === r.product));
    const today = list.filter(([, ls]) => ls[0].date === todayStr());
    viewEl.innerHTML = pageHead('البيع الكاش', 'بيع فوري: البضاعة تخرج من المخزن والفلوس تدخل الخزنة.')
      + `<div class="sl-cols sl-cash">
          <section class="dpanel sl-items"><div class="sl-head"><h3>الأصناف</h3><label>المخزن<select id="cs-wh">${warehouses.map((w) => `<option value="${w.id}" ${w.id === sale.warehouse ? 'selected' : ''}>${hx(w.name)}</option>`).join('')}</select></label></div>
            ${findBox('', 'ابحث باسم الصنف وضيفه…', 'id="cs-find"')}<div id="cs-lines"></div><button type="button" class="sl-add" id="cs-add">+ صنف تاني</button></section>
        <section class="dpanel sl-sum"><div class="sl-head"><h3>ملخص الفاتورة</h3><small id="cs-count"></small></div>
          <div class="sl-row"><span>الإجمالي قبل الخصم</span><b id="cs-gross">0</b></div>
          <label>الخصم<span class="sl-disc"><input id="cs-disc" type="number" min="0" step="0.01" inputmode="decimal" value="${sale.disc}">${chips('mode', [['amount', 'مبلغ'], ['pct', '%']], sale.mode)}</span></label>
          <div class="sl-total"><small>المطلوب من العميل</small><b id="cs-total">0 ج.م</b></div>
          <div class="st-two"><label>اسم العميل (اختياري)<input id="cs-name" maxlength="80" placeholder="عميل نقدي" value="${hx(sale.name)}"></label><label>الموبايل (اختياري)<input id="cs-phone" type="tel" dir="ltr" maxlength="20" placeholder="01…" value="${hx(sale.phone)}"></label></div>
          <div class="fx-lbl">الفلوس تدخل فين؟${accounts.length ? accountCards(accounts, sale.account) : '<small class="ferr">افتح الخزنة الأول</small>'}</div>
          <label>المدفوع من العميل<input id="cs-paid" type="number" min="0" step="0.01" inputmode="decimal" value="${sale.paid}"></label>
          <div class="sl-change" id="cs-change" hidden><span></span><b></b></div>
          <button type="button" class="btn-primary" id="cs-saveprint">تسجيل البيع وطباعة</button>
          <button type="button" class="btn-small ghost" id="cs-save">تسجيل من غير طباعة</button>
          <small class="ferr" id="cs-msg"></small></section>
        <section class="dpanel sl-inv"><div class="sl-head"><h3>فواتير الكاش</h3><small>النهارده: ${today.length} فاتورة · ${money(sum(today, ([, ls]) => sum(ls, cashNet)))} ج.م</small></div>
          ${!list.length ? empty('لسه مفيش بيع كاش.') : both(['الفاتورة', 'العميل', 'الأصناف', 'الصافي', 'التاريخ', ''],
            list.map(([id, ls]) => ({ id, ls, cells: [short(id), `<b>${hx(ls[0].customerName) || 'عميل نقدي'}</b>`, ls.map((l) => `${hx(pname(l.productId))} ×${l.qty}`).join('، '), `<b>${money(sum(ls, cashNet))}</b>`, dm(ls[0].date), acts(id)] })),
            ({ id, ls }) => `<span class="fx-top"><span class="fx-who"><b>${hx(ls[0].customerName) || 'عميل نقدي'}</b><small>${ls.map((l) => `${hx(pname(l.productId))} ×${l.qty}`).join('، ')}</small></span><span class="fx-who"><b>${money(sum(ls, cashNet))}</b><small>${short(id)} · ${dm(ls[0].date)}</small></span></span>${acts(id)}`)}
        </section></div>`;
    function acts(id) { return `<span class="fx-row-acts"><button type="button" class="btn-small ghost" data-inv="${id}">عرض</button><button type="button" class="btn-small ghost" data-printinv="${id}">طباعة</button></span>`; }
    viewEl.querySelectorAll('[data-inv]').forEach((b) => b.onclick = () => cashSale(b.dataset.inv));
    viewEl.querySelectorAll('[data-printinv]').forEach((b) => b.onclick = () => printInvoice(b.dataset.printinv, invoices.get(b.dataset.printinv)));

    const $ = (id) => document.getElementById(id);
    const have = (p) => balances.find((b) => b.id === `${sale.warehouse}_${p}`)?.qty || 0;
    const priced = () => applyDiscount(sale.rows.map((r) => ({ qty: Number(r.qty) || 0, price: piastres(r.price) })), Number(sale.disc), sale.mode);
    const total = () => {
      const gross = sum(sale.rows, (r) => (Number(r.qty) || 0) * piastres(r.price));
      $('cs-gross').textContent = money(gross);
      $('cs-count').textContent = `${sale.rows.length} صنف · ${sum(sale.rows, (r) => Number(r.qty) || 0)} قطعة`;
      let due = gross;
      try { due = priced().total; $('cs-msg').textContent = ''; } catch (e) { $('cs-msg').textContent = e.message; }
      $('cs-total').textContent = `${money(due)} ج.م`;
      const change = $('cs-change'), diff = piastres(sale.paid) - due;
      change.hidden = sale.paid === '';
      change.classList.toggle('bad', diff < 0);
      change.querySelector('span').textContent = diff < 0 ? 'لسه على العميل' : 'الباقي للعميل';
      change.querySelector('b').textContent = `${money(Math.abs(diff))} ج.م`;
    };
    const draw = () => {
      const host = $('cs-lines');
      host.innerHTML = !sale.rows.length ? '<p class="muted">دوّر على الصنف عشان تضيفه للفاتورة.</p>' : sale.rows.map((r, i) => {
        const p = pById.get(r.product), q = have(r.product);
        return `<div class="sl-line" data-line="${i}"><span class="fx-who"><b>${hx(p.name)}</b><small class="${q <= Math.max(p.minStock || 0, 2) ? 'st-warn' : 'st-ok'}" data-avail>المتاح: ${q}</small></span>
          ${p.trackSerial ? '<span></span>' : stepper('data-q', i, r.qty)}<input type="number" min="0" step="0.01" inputmode="decimal" data-price value="${r.price}" aria-label="سعر الوحدة">
          <b data-sum>${money((Number(r.qty) || 0) * piastres(r.price))}</b><button type="button" class="st-x" data-del="${i}" aria-label="شيل الصنف">✕</button>
          ${p.trackSerial ? `<label class="sl-sn">السيريال<input data-serial value="${hx(r.serial)}"></label>` : ''}</div>`;
      }).join('');
      host.querySelectorAll('[data-line]').forEach((row) => {
        const i = Number(row.dataset.line), r = sale.rows[i], p = pById.get(r.product);
        const refresh = () => { row.querySelector('[data-sum]').textContent = money((Number(r.qty) || 0) * piastres(r.price)); total(); };
        const q = row.querySelector('[data-q]'), price = row.querySelector('[data-price]');
        if (q) q.oninput = () => { r.qty = q.value; refresh(); };
        price.oninput = () => { r.price = price.value; refresh(); };
        const sn = row.querySelector('[data-serial]'); if (sn) sn.oninput = () => { r.serial = sn.value; };
        priceChips(row, p, r, () => { price.value = r.price; if (q) q.value = r.qty; refresh(); });
        row.querySelector('[data-plus]')?.addEventListener('click', () => { r.qty = (Number(r.qty) || 0) + 1; q.value = r.qty; refresh(); });
        row.querySelector('[data-minus]')?.addEventListener('click', () => { r.qty = Math.max(1, (Number(r.qty) || 1) - 1); q.value = r.qty; refresh(); });
        row.querySelector('[data-del]').onclick = () => { sale.rows.splice(i, 1); draw(); };
      });
      total();
    };
    // أسعار الجملة والعبوة لو متسجلة للصنف
    const priceChips = (row, product, r, changed) => {
      const options = priceOptions(product);
      if (options.length < 2) return;
      const bar = document.createElement('div'); bar.className = 'price-chips';
      bar.innerHTML = options.map((o) => `<button type="button" class="btn-small ghost ${piastres(r.price) === o.price ? 'on' : ''}" data-k="${o.key}">${o.label} · ${fmt(o.price)}</button>`).join('');
      row.appendChild(bar);
      bar.querySelectorAll('button').forEach((b) => b.onclick = () => {
        const o = options.find((x) => x.key === b.dataset.k);
        r.price = (o.price / 100).toFixed(2);
        if (o.key === 'pack' && !product.trackSerial) r.qty = o.qty;
        bar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        changed();
      });
    };
    finder(viewEl, products, (id) => {
      const p = pById.get(id), old = sale.rows.find((r) => r.product === id);
      if (old && !p.trackSerial) old.qty = (Number(old.qty) || 0) + 1;
      else sale.rows.push({ product: id, qty: 1, price: p.sellPrice ? (p.sellPrice / 100).toFixed(2) : '', serial: '' });
      draw();
    }, hx);
    $('cs-add').onclick = () => $('cs-find').focus();
    $('cs-wh').onchange = (e) => { sale.warehouse = e.target.value; draw(); };
    $('cs-disc').oninput = (e) => { sale.disc = e.target.value; total(); };
    onChips(viewEl, 'mode', (v) => { sale.mode = v; total(); });
    for (const k of ['name', 'phone', 'paid']) $(`cs-${k}`).oninput = (e) => { sale[k] = e.target.value; total(); };
    viewEl.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => { sale.account = b.dataset.acc; viewEl.querySelectorAll('[data-acc]').forEach((x) => x.classList.toggle('on', x === b)); });
    const save = async (print) => {
      const msg = $('cs-msg'), buttons = [$('cs-save'), $('cs-saveprint')];
      const items = sale.rows.map((r) => ({ productId: r.product, warehouseId: sale.warehouse, qty: Number(r.qty), price: piastres(r.price), serial: r.serial }));
      if (!items.length) { msg.textContent = 'اختار الصنف'; return; }
      if (items.some((x) => !(x.price > 0))) { msg.textContent = 'اكتب سعر البيع'; return; }
      if (!sale.account) { msg.textContent = 'افتح الخزنة الأول'; return; }
      try { priced().prices.forEach((v, i) => { items[i].price = v; }); } catch (e) { msg.textContent = e.message; return; }
      buttons.forEach((b) => b.disabled = true); msg.textContent = 'جاري التسجيل...';
      try {
        await ctx.guardStock('movement');
        const id = await ops.createCashSale({ items, accountId: sale.account, customerName: sale.name.trim(), phone: sale.phone.trim() });
        Object.assign(sale, { rows: [], disc: '', name: '', phone: '', paid: '' });
        await cashSale(id);
        if (print) document.getElementById('cs-print')?.click();
      } catch (err) { buttons.forEach((b) => b.disabled = false); msg.textContent = msgOf(err, 'مش قادر أسجل البيع دلوقتي'); }
    };
    $('cs-save').onclick = () => save(false);
    $('cs-saveprint').onclick = () => save(true);
    draw();

    function showInvoice(id, ls) {
      const back = rows.filter((r) => r.kind === 'return' && r.invoiceId === id);
      viewEl.innerHTML = pageHead(`فاتورة كاش ${short(id)}`, `${hx(ls[0].customerName) || 'عميل نقدي'}${ls[0].phone ? ' · ' + hx(ls[0].phone) : ''} · ${ls[0].date}`,
        '<button type="button" class="btn-small ghost" id="cs-list">رجوع</button> <button type="button" class="btn-primary" id="cs-print">طباعة</button>')
        + `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية</th><th>المبلغ</th><th>المرتجع</th><th></th></tr></thead><tbody>
          ${ls.map((l) => `<tr><td>${hx(pname(l.productId))}${l.serialId ? `<br><small class="muted">سيريال ${hx(serialOf(l))}</small>` : ''}</td><td>${l.qty}</td><td>${fmt(l.amount)} ج.م</td>
            <td>${l.returnedQty ? `${l.returnedQty} (${fmt(l.returnedAmount)} ج.م)` : '—'}</td>
            <td>${l.returnedQty < l.qty ? `<button type="button" class="btn-small ghost" data-ret="${l.id}">مرتجع</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="card-form"><b>صافي الفاتورة: ${fmt(sum(ls, cashNet))} ج.م</b>
          ${back.map((r) => `<p class="muted">مرتجع ${r.date}: ${hx(pname(r.productId))} × ${r.qty} · ${fmt(r.amount)} ج.م · ${hx(r.note)}</p>`).join('')}</div>`;
      document.getElementById('cs-list').onclick = () => cashSale();
      document.getElementById('cs-print').onclick = () => printInvoice(id, ls);
      viewEl.querySelectorAll('[data-ret]').forEach((b) => b.onclick = () => {
        const l = ls.find((x) => x.id === b.dataset.ret), left = l.qty - l.returnedQty;
        const m = popup('مرتجع بيع كاش', `<p class="muted">البضاعة ترجع المخزن والفلوس تخرج من نفس الخزنة.</p><label>الكمية (المتاح ${left})<input data-q type="number" min="1" max="${left}" step="1" value="${left}"></label><label>سبب المرتجع<textarea data-why rows="2" maxlength="300"></textarea></label><small class="ferr" data-msg></small><button type="button" class="btn-primary" data-ok>تأكيد المرتجع</button>`);
        m.querySelector('[data-ok]').onclick = async (e) => {
          e.target.disabled = true;
          try { await ctx.guardStock('movement'); await ops.returnCashSale(l.id, Number(m.querySelector('[data-q]').value), m.querySelector('[data-why]').value); m.remove(); await cashSale(id); }
          catch (err) { e.target.disabled = false; m.querySelector('[data-msg]').textContent = msgOf(err, 'مش قادر أسجل المرتجع دلوقتي'); }
        };
      });
    }
  }

  // ===== قايمة مرتجعات المبيعات =====
  const rets = { q: '', tab: '', from: '', to: '', dates: false };
  async function returnsList() {
    route('sales.returns');
    loading();
    const [list, contracts, products, cash] = await Promise.all([readAll('salesReturns'), readAll('contracts'), readAll('products'), session.isAdmin ? readAll('cashSales') : []]);
    if (!here('sales.returns')) return;
    const cById = new Map(contracts.map((c) => [c.id, c])), pById = new Map(products.map((p) => [p.id, p]));
    const rows = [...list.map((r) => ({ ...r, kind_: ctx.isDeferred(cById.get(r.contractId) || {}) ? 'deferred' : 'plan', value: r.value || 0, debt: (r.principalSettled || 0) + (r.interestSettled || 0), cashOut: r.cashRefund ?? r.refund ?? 0,
      who: cById.get(r.contractId)?.customerName || '—', ref_: `عقد ${short(r.contractId)}` })),
      ...cash.filter((r) => r.kind === 'return').map((r) => ({ ...r, kind_: 'cash', value: r.amount, debt: 0, cashOut: r.amount, who: r.customerName || 'عميل نقدي', ref_: `فاتورة ${short(r.invoiceId)}` }))]
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.at?.seconds || 0) - (a.at?.seconds || 0));
    const what = (r) => `${hx(pById.get(r.productId)?.name || 'صنف')} × ${r.qty}`;
    viewEl.innerHTML = pageHead('مرتجعات المبيعات', `مرتجعات الكاش والأجل والتقسيط مع قرار مالي موثق لكل مستند. <span class="cbadge info" id="rt-count">${rows.length} مستند</span>`, '<button class="btn-primary" id="rt-new" type="button">+ مرتجع جديد</button>')
      + `<div id="rt-kpis"></div><div class="fx-filters"><input id="rt-q" type="search" placeholder="رقم المرتجع أو العقد أو اسم العميل" value="${hx(rets.q)}" aria-label="بحث"></div><div id="rt-chips"></div>
        <div class="st-two" id="rt-range" ${rets.dates ? '' : 'hidden'}><label>من تاريخ<input id="rt-from" type="date" value="${rets.from}"></label><label>لتاريخ<input id="rt-to" type="date" value="${rets.to}"></label></div><div id="rt-list"></div>`;
    const detail = (r) => [['العميل', hx(r.who)], ['المستند', r.ref_], ['الأصناف', what(r)], ['التاريخ', dmy(r.date)], ['قيمة المرتجع', fmt(r.value)], ['اتخصم من الدين', r.debt ? fmt(r.debt) : 'بدون'], ['الرد النقدي', r.cashOut ? fmt(r.cashOut) : 'بدون'], ...(r.note || r.reason ? [['السبب', hx(r.note || r.reason)]] : [])];
    const print = (r) => doc(`مرتجع مبيعات ${short(r.id)}`, [`العميل: ${hx(r.who)}`, r.ref_, `التاريخ: ${dmy(r.date)}`], ['الصنف', 'قيمة المرتجع', 'اتخصم من الدين', 'الرد النقدي'],
      [[what(r), fmt(r.value), fmt(r.debt), fmt(r.cashOut)]], ['العميل', 'المسؤول']);
    const draw = () => {
      const q = norm(rets.q.trim());
      const base = rows.filter((r) => (!q || norm(`${short(r.id)} ${r.ref_} ${r.who}`).includes(q)) && (!rets.from || r.date >= rets.from) && (!rets.to || r.date <= rets.to));
      const shown = base.filter((r) => !rets.tab || r.kind_ === rets.tab);
      const count = (k) => base.filter((r) => r.kind_ === k).length;
      document.getElementById('rt-count').textContent = `${shown.length} مستند`;
      document.getElementById('rt-kpis').innerHTML = kpis([['قيمة المرتجعات', money(sum(shown, (r) => r.value)), '#3b82f6'], ['اتخصم من الدين', money(sum(shown, (r) => r.debt)), '#f59e0b'], ['اترد كاش', money(sum(shown, (r) => r.cashOut)), '#ef4444']]);
      document.getElementById('rt-chips').innerHTML = `<div class="fx-chiprow">${chips('rt', [['', `الكل ${base.length}`], ['cash', `كاش ${count('cash')}`], ['deferred', `آجل ${count('deferred')}`], ['plan', `تقسيط ${count('plan')}`]], rets.tab)}<button type="button" class="btn-small ghost" id="rt-dates">من تاريخ لتاريخ ▾</button></div>`;
      onChips(viewEl, 'rt', (v) => { rets.tab = v; draw(); });
      document.getElementById('rt-dates').onclick = () => {
        rets.dates = !rets.dates;
        document.getElementById('rt-range').hidden = !rets.dates;
        if (!rets.dates) { rets.from = ''; rets.to = ''; document.getElementById('rt-from').value = ''; document.getElementById('rt-to').value = ''; draw(); }
      };
      const acts = (r) => `<span class="fx-row-acts"><button type="button" class="btn-small ghost" data-view="${r.id}">عرض</button><button type="button" class="btn-small ghost" data-print="${r.id}">طباعة</button></span>`;
      const red = (v) => (v ? `<span class="st-bad">${fmt(v)}</span>` : 'بدون');
      document.getElementById('rt-list').innerHTML = !shown.length ? empty('لا توجد مرتجعات مبيعات حتى الآن.') : both(['المرتجع', 'العقد والعميل', 'الأصناف', 'قيمة المرتجع', 'اتخصم من الدين', 'الرد النقدي', 'التاريخ', ''],
        shown.map((r) => ({ r, cells: [`<b>${short(r.id)}</b>`, `<b>${hx(r.who)}</b><br><small class="muted">${r.ref_}</small>`, what(r), `<b>${fmt(r.value)}</b>`, r.debt ? `<span class="st-warn">${fmt(r.debt)}</span>` : '—', red(r.cashOut), dmy(r.date), acts(r)] })),
        ({ r }) => `<span class="fx-top"><span class="fx-who"><b>${hx(r.who)}</b><small>${short(r.id)} · ${r.ref_}</small></span><small class="muted">${dmy(r.date)}</small></span><span>${what(r)}</span>
          <span class="st-mini"><div><small>القيمة</small><b>${money(r.value)}</b></div><div><small>من الدين</small><b class="st-warn">${money(r.debt)}</b></div><div><small>رد كاش</small><b class="st-bad">${r.cashOut ? money(r.cashOut) : 'بدون'}</b></div></span>${acts(r)}`, 'rt-body');
      viewEl.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { const r = rows.find((x) => x.id === b.dataset.view); popup(`مرتجع ${short(r.id)}`, detail(r).map(([k, v]) => `<div class="sl-row"><span>${k}</span><b>${v}</b></div>`).join('')); });
      viewEl.querySelectorAll('[data-print]').forEach((b) => b.onclick = () => print(rows.find((x) => x.id === b.dataset.print)));
    };
    document.getElementById('rt-new').onclick = () => salesReturn();
    document.getElementById('rt-q').oninput = (e) => { rets.q = e.target.value; draw(); };
    for (const k of ['from', 'to']) document.getElementById(`rt-${k}`).oninput = (e) => { rets[k] = e.target.value; draw(); };
    draw();
  }

  // ===== مرتجع جديد: العقد ← الأصناف ← الفلوس =====
  async function salesReturn(preId = '', draft = null) {
    route('sales.returns', 'new');
    loading();
    const [contracts, requests, products, warehouses, moves, accounts, drafts] = await Promise.all([
      ...['contracts', 'requests', 'products', 'warehouses', 'stockMovements'].map((n) => repo.all(n)), openAccounts(), readAll('returnDrafts')]);
    if (!here('sales.returns')) return;
    const returnable = (cid, line) => -moves.filter((m) => m.contractId === cid && (!line || m.lineId === line)).reduce((s, m) => s + (m.delta || 0), 0);
    const list = contracts.filter((c) => c.schemaVersion === 2 && c.status === 'active' && returnable(c.id) > 0);
    const back = '<button type="button" class="rp-link" id="sr-back">› رجوع للمرتجعات</button>';
    if (!list.length) {
      viewEl.innerHTML = back + pageHead('مرتجع مبيعات', 'رجوع بضاعة من عقد مفعّل.') + empty('مفيش عقد فيه بضاعة مصروفة ترجع.');
      document.getElementById('sr-back').onclick = returnsList;
      return;
    }
    const pById = new Map(products.map((p) => [p.id, p])), wname = (id) => warehouses.find((w) => w.id === id)?.name || '—';
    const linesOf = (cid) => requests.find((q) => q.id === cid)?.payload?.lines || [];
    const f = draft?.fields || {};
    const want = preId || f['sr-contract'];
    let cid = list.some((c) => c.id === want) ? want : list[0].id;
    let account = accounts.some((a) => a.id === f['sr-account']) ? f['sr-account'] : accounts[0]?.id || '';
    let draftId = draft?.id || null, own = [], picked = new Map();
    const mine = drafts.filter((d) => d.kind === 'sr');
    viewEl.innerHTML = back + pageHead('مرتجع مبيعات', 'رجوع بضاعة من عقد مفعّل.')
      + `<div class="sl-cols"><div>
          <section class="dpanel"><h3><i class="st-step">1</i> العقد</h3>${findBox('', 'ابحث باسم العميل أو رقم العقد…', 'id="sr-find"')}<div id="sr-card"></div></section>
          <section class="dpanel"><h3><i class="st-step">2</i> الأصناف الراجعة</h3><div id="sr-lines"></div></section></div>
        <section class="dpanel sl-sum"><h3><i class="st-step">3</i> الفلوس</h3><div id="sr-money"></div>
          <div class="fx-lbl">الرد الكاش يطلع من${accounts.length ? accountCards(accounts, account) : '<small class="ferr">افتح الخزنة الأول</small>'}</div>
          <div class="info-banner warn-banner"><b>المرتجع بيعيد الصنف للمخزن، والرد النقدي بيخرج من الخزنة.</b><small>مفيش تعديل أو إلغاء بعد التسجيل.</small></div>
          <button type="button" class="btn-primary" id="sr-save">تسجيل المرتجع</button>
          ${session.flags.noReturnDraft ? '' : '<button type="button" class="btn-small ghost" id="sr-draft">حفظ كمسودة</button>'}
          <small class="ferr" id="sr-msg"></small></section></div>
        ${mine.length ? `<section class="dpanel"><h3>المسودات</h3>${mine.map((d) => `<div class="st-log"><span><b>${hx(list.find((c) => c.id === d.fields?.['sr-contract'])?.customerName || 'مسودة')}</b><small class="muted"> · ${d.date}</small></span><span class="fx-row-acts"><button type="button" class="btn-small" data-o="${d.id}">فتح</button><button type="button" class="btn-small ghost" data-r="${d.id}">حذف</button></span></div>`).join('')}</section>` : ''}`;
    const $ = (id) => document.getElementById(id);
    const contract = () => list.find((c) => c.id === cid);
    const lineName = (l) => pById.get(l.productId)?.name || 'صنف';
    // حساب الفلوس بند ورا بند على نسخة من رصيد العقد
    const preview = () => {
      let k = contract(); const total = { value: 0, debt: 0, refund: 0, cancelled: 0 };
      for (const l of own) {
        const x = picked.get(l.id); if (!x) continue;
        const q = Number(x.qty), left = l.issuedQty - l.returnedQty;
        if (!Number.isInteger(q) || q < 1 || q > left) continue;
        const m = saleReturnMath(k, l, q), b = k.balance;
        total.value += m.value; total.debt += m.principal + m.interest; total.refund += m.refund; total.cancelled += m.cancelled;
        k = { ...k, balance: { ...b, principalDue: b.principalDue - m.principal, interestDue: b.interestDue - m.cancelled - m.interest, returnedValue: b.returnedValue + m.value } };
      }
      return { ...total, left: k.balance.principalDue + k.balance.interestDue };
    };
    const drawMoney = () => {
      const x = preview();
      $('sr-money').innerHTML = `<div class="sl-total"><small>قيمة المرتجع</small><b>${money(x.value)} ج.م</b></div>
        <div class="sl-row"><span>اتخصم من الدين</span><b class="st-warn">${money(x.debt)}</b></div><div class="sl-row"><span>يترد كاش للعميل</span><b class="st-bad">${money(x.refund)}</b></div>
        ${x.cancelled ? `<div class="sl-row"><span>فايدة بتتلغي</span><b>${money(x.cancelled)}</b></div>` : ''}<div class="sl-row"><span>المتبقي على العقد بعدها</span><b class="st-ok">${money(x.left)}</b></div>`;
    };
    const drawLines = () => {
      $('sr-lines').innerHTML = own.map((l, i) => {
        const left = l.issuedQty - l.returnedQty, x = picked.get(l.id), tracked = pById.get(l.productId)?.trackSerial;
        return `<div class="sl-ret ${x ? 'on' : ''}"><button type="button" class="sl-pick" data-toggle="${i}" aria-pressed="${!!x}"><span class="fx-who"><b>${hx(lineName(l))}</b><small>المتاح للمرتجع ${left} · سعر القطعة ${money(Math.round(l.issuedRevenue / l.issuedQty))} · ${hx(wname(l.warehouseId))}</small></span><i>${x ? '✓' : '+'}</i></button>
          ${x ? `<div class="sl-ret-qty">${stepper(`id="${i ? `sr-qty-${i}` : 'sr-qty'}" data-n="${i}"`, i, x.qty)}<b data-v>${money(saleReturnMath(contract(), l, Math.max(1, Math.min(left, Number(x.qty) || 1))).value)}</b></div>
          ${tracked ? `<label>السيريالات (سطر لكل جهاز)<textarea data-sn="${i}" id="${i ? `sr-serials-${i}` : 'sr-serials'}" rows="2">${hx(x.serials)}</textarea></label>` : ''}` : ''}</div>`;
      }).join('') || '<p class="muted">مفيش بنود مصروفة ترجع.</p>';
      const host = $('sr-lines');
      const setQty = (i, v) => { const l = own[i]; picked.get(l.id).qty = Math.max(1, Math.min(l.issuedQty - l.returnedQty, Math.trunc(v) || 1)); drawLines(); };
      host.querySelectorAll('[data-toggle]').forEach((b) => b.onclick = () => { const l = own[b.dataset.toggle]; if (picked.has(l.id)) picked.delete(l.id); else picked.set(l.id, { qty: 1, serials: '' }); drawLines(); });
      host.querySelectorAll('[data-n]').forEach((el) => { el.oninput = () => { picked.get(own[el.dataset.n].id).qty = el.value; drawMoney(); }; el.onchange = () => setQty(el.dataset.n, Number(el.value)); });
      host.querySelectorAll('[data-plus]').forEach((b) => b.onclick = () => setQty(b.dataset.plus, Number(picked.get(own[b.dataset.plus].id).qty) + 1));
      host.querySelectorAll('[data-minus]').forEach((b) => b.onclick = () => setQty(b.dataset.minus, Number(picked.get(own[b.dataset.minus].id).qty) - 1));
      host.querySelectorAll('[data-sn]').forEach((el) => el.oninput = () => { picked.get(own[el.dataset.sn].id).serials = el.value; });
      drawMoney();
    };
    const choose = async (id, fields = {}) => {
      cid = id;
      const c = contract(), b = c.balance, remaining = b.principalDue + b.interestDue;
      $('sr-card').innerHTML = `<div class="sl-contract" data-sr="${c.id}"><span class="fx-who"><b>${hx(c.customerName)}</b><small>عقد ${short(c.id)} · ${hx(c.device || '')}</small></span><button type="button" class="btn-small ghost" id="sr-change">تغيير</button>
        <div class="st-mini"><div><small>إجمالي العقد</small><b>${money(c.netTotal + (c.totals?.interest || 0))}</b></div><div><small>المدفوع</small><b class="st-ok">${money((c.downPayment || 0) + b.paidTotal)}</b></div><div><small>المتبقي</small><b class="st-warn">${money(remaining)}</b></div></div></div>`;
      $('sr-change').onclick = () => $('sr-find').focus();
      own = []; picked = new Map(); $('sr-lines').innerHTML = '<p class="muted">جاري التحميل...</p>';
      const lines = await ctx.contractLines(id);
      if (cid !== id || !$('sr-lines')) return;
      own = lines.filter((l) => l.issuedQty - l.returnedQty > 0 && returnable(id, l.id) > 0);
      own.forEach((l, i) => {
        const q = fields[i ? `sr-qty-${i}` : 'sr-qty'];
        if (q || (!i && !Object.keys(fields).some((k) => k.startsWith('sr-qty')))) picked.set(l.id, { qty: q || 1, serials: fields[i ? `sr-serials-${i}` : 'sr-serials'] || '' });
      });
      drawLines();
    };
    finder(viewEl, list, (id) => choose(id), hx, (c) => `${c.customerName} ${short(c.id)} ${c.id} ${c.device || ''}`, (c) => `${hx(c.customerName)} <small>${short(c.id)} · ${hx(c.device || '')}</small>`);
    $('sr-back').onclick = returnsList;
    viewEl.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => { account = b.dataset.acc; viewEl.querySelectorAll('[data-acc]').forEach((x) => x.classList.toggle('on', x === b)); });
    viewEl.querySelectorAll('[data-o]').forEach((b) => b.onclick = () => salesReturn('', mine.find((d) => d.id === b.dataset.o)));
    viewEl.querySelectorAll('[data-r]').forEach((b) => b.onclick = async () => { if (!await askDelete('مسودة المرتجع دي')) return; try { await ops.dropDraft('returnDrafts', b.dataset.r); salesReturn(); } catch { tell('مش قادر أحذف'); } });
    if ($('sr-draft')) $('sr-draft').onclick = async (e) => {
      const fields = { 'sr-contract': cid, 'sr-account': account };
      own.forEach((l, i) => { const x = picked.get(l.id); if (x) { fields[i ? `sr-qty-${i}` : 'sr-qty'] = String(x.qty); if (x.serials) fields[i ? `sr-serials-${i}` : 'sr-serials'] = x.serials; } });
      e.target.disabled = true;
      try { await ops.saveDraft('returnDrafts', draftId, { kind: 'sr', fields, date: todayStr(), by: ctx.who() }); salesReturn(); }
      catch { e.target.disabled = false; tell('مش قادر أحفظ المسودة'); }
    };
    $('sr-save').onclick = () => {
      const msg = $('sr-msg'), chosen = own.filter((l) => picked.has(l.id));
      if (!chosen.length) { msg.textContent = 'اختار الصنف الراجع'; return; }
      for (const l of chosen) {
        const x = picked.get(l.id), q = Number(x.qty), left = l.issuedQty - l.returnedQty;
        if (!Number.isInteger(q) || q < 1 || q > left) { msg.textContent = `كمية «${lineName(l)}» من 1 لـ${left}`; return; }
        if (pById.get(l.productId)?.trackSerial && parseSerials(x.serials).length !== q) { msg.textContent = `اكتب ${q} سيريال لـ«${lineName(l)}»`; return; }
      }
      if (!account) { msg.textContent = 'افتح الخزنة الأول'; return; }
      msg.textContent = '';
      const p = preview();
      const rows = [['العميل', hx(contract().customerName)], ['الأصناف', chosen.map((l) => `${hx(lineName(l))} × ${picked.get(l.id).qty}`).join('، ')], ['قيمة المرتجع', money(p.value)], ['اتخصم من الدين', money(p.debt)], ['الرد النقدي', p.refund ? money(p.refund) : 'بدون'], ...(p.cancelled ? [['فايدة بتتلغي', money(p.cancelled)]] : [])];
      const m = popup('تأكيد المرتجع', `${rows.map(([k, v]) => `<div class="sl-row"><span>${k}</span><b>${v}</b></div>`).join('')}
        <div class="info-banner warn-banner"><b>المرتجع بيعيد الصنف للمخزن، والرد النقدي بيخرج من الخزنة.</b><small>بيتسجل نهائياً ومفيش تعديل أو إلغاء بعد الحفظ.</small></div>
        <small class="ferr" data-msg></small><button type="button" class="btn-primary" data-ok>تأكيد وحفظ المرتجع</button>`);
      m.querySelector('[data-ok]').onclick = async (e) => {
        e.target.disabled = true;
        const saved = [];
        try {
          await ctx.guardStock('movement');
          // كل بند عملية مستقلة
          for (const l of chosen) {
            const x = picked.get(l.id);
            await ops.returnSale({ contractId: cid, lineId: l.id, qty: Number(x.qty), serials: pById.get(l.productId)?.trackSerial ? parseSerials(x.serials) : [], accountId: account });
            saved.push(lineName(l)); picked.delete(l.id);
          }
          if (draftId) await ops.dropDraft('returnDrafts', draftId);
          m.remove(); await returnsList();
        } catch (err) {
          const text = msgOf(err, 'مش قادر أسجل المرتجع دلوقتي');
          m.querySelector('[data-msg]').textContent = saved.length ? `اترجع: ${saved.join('، ')}. والباقي ما اتسجلش: ${text}` : text;
          if (saved.length) await choose(cid); else e.target.disabled = false;
        }
      };
    };
    await choose(cid, f);
  }

  return { cashSale, returnsList, salesReturn };
}
