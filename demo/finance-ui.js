// المالية: الخزينة والأرصدة، سندات القبض والصرف، المصروفات. جداول على الكمبيوتر وكروت على الموبايل
import { cashLedger, accountBalances, cashBalance, validateVoucher, validateExpense } from './finance.js?v=629393f61049';
import { toCSV } from './reports.js?v=629393f61049';
import { eventTime } from './stock.js?v=629393f61049';
import { tafqeet } from './print-docs.js?v=629393f61049';
import { pageHead } from './page-head.js?v=629393f61049';

const FIN = 'المالية والخزينة';
const short = (id) => '#' + String(id).slice(0, 6).toUpperCase();
const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');
const dmy = (d) => (d ? `${dm(d)}/${d.slice(0, 4)}` : '—');
const shift = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); };
const CARD_COLORS = ['#22c55e', '#8b5cf6', '#f59e0b', '#06b6d4', '#ec4899', '#14b8a6'];
const CAT_COLORS = { إيجار: '#fb923c', رواتب: '#60a5fa', مرافق: '#fbbf24', شحن: '#34d399', تسويق: '#ec4899', صيانة: '#38bdf8', عمولات: '#2dd4bf', إدارية: '#f87171', أخرى: '#a78bfa' };
// أيقونة ولون كل نوع حركة
const KINDS = { pay: ['💵', '#38bdf8'], unpay: ['↩', '#fb923c'], in: ['↓', '#34d399'], out: ['↑', '#fb7185'], supplier: ['🚚', '#a78bfa'], expense: ['🧾', '#fbbf24'], back: ['↩', '#fb923c'], cash: ['🛒', '#2dd4bf'], asset: ['🏢', '#06b6d4'], move: ['⇄', '#94a3b8'] };

export function createFinance(ctx) {
  const { viewEl, fmt, hx, todayStr, repo, ops, popup, session } = ctx;
  const readAll = async (n) => { try { return (await repo.snap(n)).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { return []; } };
  const money = (v) => `${fmt(v)} ج.م`;
  const piastres = (v) => Math.round(Number(v || 0) * 100);
  const here = (key) => document.body.dataset.page === key;
  // كل الفلاتر بتفضل زي ما هي لما الشاشة تترسم تاني
  const cash = { account: '', period: '', dir: '', q: '', from: '', to: '' };
  const vou = { tab: '', q: '', from: '', to: '' };
  const exp = { cat: '', q: '', from: '', to: '', more: false };

  const chips = (name, list, value) => `<div class="fx-chips" data-chips="${name}">${list.map(([v, l, cls = '']) => `<button type="button" data-v="${v}" class="${v === value ? 'on' : ''} ${cls}">${l}</button>`).join('')}</div>`;
  const onChips = (root, name, fn) => root.querySelectorAll(`[data-chips="${name}"] button`).forEach((b) => b.onclick = () => {
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    fn(b.dataset.v);
  });
  const stats = (items) => `<div class="fx-stats">${items.map(([t, v, c = '']) => `<div><span>${t}</span><b${c ? ` style="color:${c}"` : ''}>${v}</b></div>`).join('')}</div>`;
  const filters = (state, placeholder, csvId) => `<div class="fx-filters no-print"><input id="fn-q" type="search" placeholder="🔍 ${placeholder}" value="${hx(state.q)}" aria-label="بحث"><label>من <input id="fn-from" type="date" value="${state.from}"></label><label>إلى <input id="fn-to" type="date" value="${state.to}"></label><button type="button" class="btn-small ghost" id="${csvId}">تصدير CSV</button></div>`;
  const onFilters = (state, draw) => ['q', 'from', 'to'].forEach((k) => { document.getElementById('fn-' + k).oninput = (e) => { state[k] = e.target.value.trim(); draw(); }; });
  // على الموبايل زرار التصدير تحت القايمة
  const csvToEnd = () => { if (!matchMedia('(max-width:860px)').matches) return; const b = document.getElementById('fn-csv'); b.classList.add('fx-csv-end', 'no-print'); viewEl.append(b); };
  const inDates = (state, d) => (!state.from || d >= state.from) && (!state.to || d <= state.to);
  const more = (inner) => `<details class="fx-more"><summary aria-label="المزيد">⋯</summary><div>${inner}</div></details>`;
  const kvList = (rows) => `<div class="fx-kv">${rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
  const receipt = (title, rows) => ctx.printDoc({ title, sign: false }, `<table class="pr-kv"><tbody>${rows.map(([a, b]) => `<tr><th>${a}</th><td><b>${b}</b></td></tr>`).join('')}</tbody></table><div class="fx-sign"><span>المستلم: ..............</span><span>المدير: ..............</span></div>`);

  // ===== الخزينة =====
  async function cashbox() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const [src, all, transfers, balances, contracts, suppliers, users, installments, clients] = await Promise.all(
      [ctx.loadCash(), ctx.cashAccounts(true), readAll('cashTransfers'), readAll('cashBalances'), readAll('contracts'), readAll('suppliers'), readAll('users'), readAll('installments'), readAll('clients')]);
    if (!here('finance.cashbox')) return;
    const accounts = all.filter((a) => a.active !== false), stopped = all.filter((a) => a.active === false);
    const ledger = cashLedger(src), bal = accountBalances(ledger, transfers);
    // الحساب المفتوح رصيده الفعلي من cashBalances
    const opened = new Map(balances.map((x) => [x.id, x.balance]));
    const shown = (id) => (opened.has(id) ? opened.get(id) : bal[id] || 0);
    const names = new Map(all.map((a) => [a.id, a.name]));
    const contract = new Map(contracts.map((c) => [c.id, c])), supplier = new Map(suppliers.map((s) => [s.id, s.name])), who = new Map(users.map((u) => [u.id, u.name || u.email || 'موظف']));
    const inst = new Map(installments.map((i) => [i.id, i])), client = new Map(clients.map((c) => [c.id, c.name]));

    // كل حركة: صاحبها ونوعها وبيانها ومين سجلها
    const describe = (r) => {
      const x = r.rec || {};
      if (r.source === 'payments') {
        const c = contract.get(x.contractId), n = inst.get(x.installmentId)?.number;
        const type = x.type === 'down_refund' ? 'رد مقدم' : x.type === 'down' ? 'مقدم عقد' : r.sign < 0 ? 'عكس تحصيل' : 'تحصيل قسط';
        return { owner: c?.customerName || 'عميل', type, look: r.sign < 0 ? 'unpay' : 'pay', note: x.contractId ? `عقد ${short(x.contractId)}${n ? ` · قسط ${n}` : ''}` : '', contractId: x.contractId };
      }
      if (r.source === 'supplierPayments') return { owner: supplier.get(x.supplierId) || 'مورد', type: 'دفعة مورد', look: 'supplier', note: x.notes || x.ref || '' };
      if (r.source === 'purchases') return { owner: supplier.get(x.supplierId) || 'مورد', type: 'شراء نقدي', look: 'supplier', note: x.invoiceNo ? `فاتورة ${x.invoiceNo}` : '' };
      if (r.source === 'expenses') return { owner: x.name || x.category, type: r.kind, look: 'expense', note: x.note || '' };
      if (r.source === 'assets') return { owner: x.name || 'أصل ثابت', type: 'شراء أصل', look: 'asset', note: '' };
      if (r.kind === 'مرتجع مبيعات' || x.cashRefund) return { owner: contract.get(x.contractId)?.customerName || 'عميل', type: 'مرتجع مبيعات', look: 'back', note: 'رد كاش للعميل', contractId: x.contractId };
      if (r.kind === 'بيع كاش' || r.kind === 'مرتجع كاش') return { owner: x.customerName || 'عميل نقدي', type: r.kind, look: 'cash', note: x.invoiceId ? `فاتورة ${short(x.invoiceId)}` : '' };
      if (r.note === 'دفعة مقدمة' || r.note === 'رد دفعة مقدمة') return { owner: client.get(x.clientId) || 'عميل', type: r.note, look: r.sign > 0 ? 'in' : 'back', note: '' };
      if (r.kind === 'حركة عكسية' || r.kind === 'رد مقدم') return { owner: r.note || r.kind, type: r.kind, look: 'back', note: '' };
      return { owner: r.party || '—', type: r.kind, look: r.sign > 0 ? 'in' : 'out', note: r.note || '' };
    };
    const moves = [...ledger, ...transfers.flatMap((t) => [{ date: t.date, account: t.from, amount: t.amount, sign: -1, source: 'transfer', other: t.to, rec: t }, { date: t.date, account: t.to, amount: t.amount, sign: 1, source: 'transfer', other: t.from, rec: t }])]
      .map((r) => ({ ...r, ...(r.source === 'transfer' ? { owner: names.get(r.other) || 'حساب', type: r.sign > 0 ? 'تحويل وارد' : 'تحويل صادر', look: 'move', note: r.rec.note || '' } : describe(r)), by: who.get(r.rec?.by) || '—', time: eventTime(r.rec?.at) }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.time - a.time);
    // الرصيد بعد كل حركة: من الرصيد الحالي ورجوعاً لورا
    const running = new Map(all.map((a) => [a.id, shown(a.id)]));
    for (const r of moves) { const now = running.get(r.account) ?? 0; r.after = now; running.set(r.account, now - r.sign * r.amount); }
    if (cash.account && !names.has(cash.account)) cash.account = '';
    const total = opened.size ? accounts.reduce((t, a) => t + shown(a.id), 0) : cashBalance(src);
    const card = (id, title, value, color) => `<button type="button" class="fx-card ${cash.account === id ? 'on' : ''}" style="--dc:${color}" data-acc-card="${id}"><span>${title}</span><b>${fmt(value)} <small>ج.م</small></b><em>${cash.account === id ? '✓ معروض حركاتها' : id ? 'اضغط تشوف حركاتها' : 'كل الحسابات'}</em></button>`;

    viewEl.innerHTML = pageHead('الخزنة والأرصدة', 'السيولة النقدية والحسابات البنكية والمحافظ.', '<button class="btn-primary" type="button" id="cb-add">+ إضافة حساب/خزنة</button><button class="btn-small ghost" type="button" id="cb-manage">⚙ إدارة الحسابات</button><button class="btn-small ghost" type="button" id="cb-count">جرد الخزنة</button><button class="btn-small ghost" type="button" id="cb-move">⇄ تحويل رصيد</button>')
      + `<div class="fx-cards">${card('', 'صافي الرصيد الحالي', total, '#3b82f6')}${accounts.map((a, i) => card(a.id, `${hx(a.name)} · ${ctx.accTypes[a.type] || ''}`, shown(a.id), CARD_COLORS[i % CARD_COLORS.length])).join('')}</div>`
      + (accounts.some((a) => !opened.has(a.id)) ? `<div class="card-form" id="cash-open"><b>فتح الخزنة</b><p class="muted">لازم تفتح الحساب برصيده الفعلي قبل أي تحصيل أو مقدم عليه.</p>
          <div class="grid">${accounts.filter((a) => !opened.has(a.id)).map((a) => `<label>${hx(a.name)} — الرصيد الفعلي (ج.م)<input type="number" min="0" step="0.01" value="${(Math.max(0, bal[a.id] || 0) / 100).toFixed(2)}" data-open-amount="${a.id}"><button type="button" class="btn-primary" data-open-cash="${a.id}">فتح</button></label>`).join('')}</div>
          <small class="muted" id="co-msg"></small></div>` : '')
      + filters(cash, 'اسم، بيان، أو مبلغ', 'fn-csv')
      + `<div class="fx-chiprow no-print">${chips('period', [['', 'الكل'], ['today', 'النهارده'], ['week', 'الأسبوع'], ['month', 'الشهر']], cash.period)}${chips('dir', [['', 'داخل وخارج'], ['in', 'داخل'], ['out', 'خارج']], cash.dir)}</div>
        <div id="fn-stats"></div><div id="fn-body"></div>`;

    let list = [];
    const draw = () => {
      const today = todayStr(), from = { today, week: shift(today, -6), month: today.slice(0, 7) + '-01' }[cash.period] || '';
      list = moves.filter((r) => (!cash.account || r.account === cash.account) && (!cash.dir || (cash.dir === 'in') === (r.sign > 0)) && (!from || r.date >= from) && inDates(cash, r.date)
        && (!cash.q || [r.owner, r.type, r.note, r.party, fmt(r.amount), (r.amount / 100).toFixed(2)].join(' ').includes(cash.q)));
      const sum = (s) => list.filter((r) => r.sign === s).reduce((t, r) => t + r.amount, 0), got = sum(1), spent = sum(-1);
      document.getElementById('fn-stats').innerHTML = stats([['↓ دخل', fmt(got), '#16a36a'], ['↑ خرج', fmt(spent), '#e11d48'], ['الفرق', `<bdi dir="ltr">${got >= spent ? '+' : '−'}${fmt(Math.abs(got - spent))}</bdi>`]]);
      const one = !!cash.account;
      const icon = (r) => `<i class="fx-ico" style="color:${KINDS[r.look][1]};background:${KINDS[r.look][1]}26">${KINDS[r.look][0]}</i>`;
      const label = (r) => `<span class="fx-who"><b>${hx(r.owner)}</b><small style="color:${KINDS[r.look][1]}">${hx(r.type)}${one ? '' : ` · ${hx(names.get(r.account) || '—')}`}</small></span>`;
      const amount = (r) => `<b style="color:${r.sign > 0 ? '#16a36a' : '#e11d48'}"><bdi dir="ltr">${r.sign > 0 ? '+' : '−'} ${fmt(r.amount)}</bdi></b>`;
      document.getElementById('fn-body').innerHTML = !list.length ? '<div class="empty">مفيش حركات</div>'
        : `<div class="rt-d"><div class="table-wrap"><table><thead><tr>${['التاريخ', 'الحركة', 'البيان', 'سجّلها', 'المبلغ', ...(one ? ['الرصيد بعدها'] : [])].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${list.map((r, i) => `<tr data-row="${i}" tabindex="0"><td>${dm(r.date)}</td><td><span class="fx-move">${icon(r)}${label(r)}</span></td><td>${hx(r.note) || '—'}</td><td><small>${hx(r.by)}</small></td><td>${amount(r)}</td>${one ? `<td><b>${fmt(r.after)}</b></td>` : ''}</tr>`).join('')}</tbody></table></div></div>
          <div class="rt-m">${list.map((r, i) => `<button type="button" class="fx-item" data-row="${i}"><span class="fx-top"><span class="fx-move">${icon(r)}${label(r)}</span><span class="fx-amt">${amount(r)}${one ? `<small>بعدها ${fmt(r.after)}</small>` : ''}</span></span><span class="fx-sub"><span>${hx(r.note)}</span><span>${dm(r.date)} · ${hx(r.by)}</span></span></button>`).join('')}</div>`;
      document.querySelectorAll('#fn-body [data-row]').forEach((b) => b.onclick = () => detail(list[b.dataset.row]));
    };
    const detail = (r) => {
      const rows = [['العميل / الطرف', hx(r.owner)], ['البيان', hx(r.note) || '—'], ['الحساب', hx(names.get(r.account) || '—')], ['التاريخ', dmy(r.date)], ['سجّلها', hx(r.by)], ['الرصيد بعدها', money(r.after)]];
      const m = popup('تفاصيل الحركة', `<div class="fx-big"><span>${hx(r.type)}</span><b style="color:${r.sign > 0 ? '#16a36a' : '#e11d48'}"><bdi dir="ltr">${r.sign > 0 ? '+' : '−'} ${fmt(r.amount)}</bdi></b> ج.م</div>${kvList(rows)}
        <div class="fx-acts"><button type="button" class="btn-primary" data-print>🖨 طباعة</button>${r.contractId ? '<button type="button" class="btn-small ghost" data-contract>فتح العقد</button>' : ''}</div>`);
      m.querySelector('[data-print]').onclick = () => receipt(r.type, [...rows.slice(0, 1), ['المبلغ', money(r.amount)], ['فقط', tafqeet(r.amount)], ...rows.slice(1, 5)]);
      const open = m.querySelector('[data-contract]');
      if (open) open.onclick = () => { m.remove(); ctx.openContract(r.contractId); };
    };
    viewEl.querySelectorAll('[data-open-cash]').forEach((btn) => btn.onclick = async () => {
      const id = btn.dataset.openCash, a = accounts.find((x) => x.id === id), msg = document.getElementById('co-msg');
      const v = viewEl.querySelector(`[data-open-amount="${id}"]`).value;
      if (v === '') { msg.textContent = 'اكتب الرصيد الفعلي'; return; }
      btn.disabled = true; msg.textContent = 'جاري الفتح...';
      try { await ops.openCash({ accountId: id, type: a.type, balance: piastres(v), bookBalance: Math.max(0, bal[id] || 0) }); cashbox(); }
      catch (err) { btn.disabled = false; msg.textContent = err.constructor.name === 'OpError' ? err.message : 'مش قادر أفتح الخزنة دلوقتي'; }
    });
    viewEl.querySelectorAll('[data-acc-card]').forEach((b) => b.onclick = () => { cash.account = b.dataset.accCard; cashbox(); });
    onFilters(cash, draw);
    onChips(viewEl, 'period', (v) => { cash.period = v; draw(); });
    onChips(viewEl, 'dir', (v) => { cash.dir = v; draw(); });
    document.getElementById('fn-csv').onclick = () => download(`dafq-cashbox-${todayStr()}.csv`, toCSV(list, [
      { label: 'التاريخ', get: (r) => r.date }, { label: 'الحساب', get: (r) => names.get(r.account) || '' }, { label: 'النوع', get: (r) => r.type }, { label: 'الطرف', get: (r) => r.owner },
      { label: 'البيان', get: (r) => r.note }, { label: 'سجّلها', get: (r) => r.by }, { label: 'داخل', get: (r) => (r.sign > 0 ? fmt(r.amount) : '') }, { label: 'خارج', get: (r) => (r.sign < 0 ? fmt(r.amount) : '') }]));
    document.getElementById('cb-count').onclick = () => ctx.countCash(accounts, shown);
    document.getElementById('cb-add').onclick = () => ctx.newCashAccount(cashbox);
    document.getElementById('cb-manage').onclick = () => ctx.manageCashAccounts([...accounts, ...stopped].filter((a) => a.id !== 'main'), opened, cashbox);
    document.getElementById('cb-move').onclick = () => ctx.transferForm(accounts, cashbox);
    csvToEnd(); draw();
  }

  // ===== سندات القبض والصرف =====
  async function vouchers() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const [list, allAcc, { ACCOUNTS }, { VOUCHER_ACCOUNTS }, drafts, cfg, users, balances] = await Promise.all(
      [readAll('vouchers'), ctx.cashAccounts(true), import('./accounting.js?v=629393f61049'), import('./ops.js?v=629393f61049'), readAll('voucherDrafts'), readAll('settings'), readAll('users'), readAll('cashBalances')]);
    if (!here('finance.vouchers')) return;
    const accounts = allAcc.filter((a) => a.active !== false);
    if (!session.isAdmin) return ctx.voucherDraftsOnly(accounts, drafts);
    const twoStep = !!cfg.find((x) => x.id === 'main')?.voucherTwoStep;
    const names = new Map(allAcc.map((a) => [a.id, a.name])), who = new Map(users.map((u) => [u.id, u.name || u.email || 'موظف'])), held = new Map(balances.map((b) => [b.id, b.balance]));
    const reversed = new Set(list.map((v) => v.reversalOf).filter(Boolean));
    const labels = { '4300': 'إيرادات تانية', '5200': 'مدفوعات تانية', '3000': 'رأس المال', '2000': 'للموردين', '5100': 'المصروفات' };
    const counterList = ACCOUNTS.filter((x) => VOUCHER_ACCOUNTS.includes(x.code)).map((x) => `<option value="${x.code}">${x.code} — ${labels[x.code] || x.name}</option>`).join('');
    const suppliers = await readAll('suppliers').catch(() => []);
    const counterField = `<label>الحساب المقابل *<select data-f="counterAccount"><option value="">اختار الحساب</option>${counterList}</select></label>`
      + `<label data-sup hidden>المورد *<select data-f="supplierId"><option value="">اختار المورد</option>${suppliers.map((x) => `<option value="${x.id}">${hx(x.name)}</option>`).join('')}</select></label>`;
    // المورد بيتطلب بس لما الحساب المقابل «للموردين»
    const wireSupplier = (m) => {
      const acc = m.querySelector('[data-f="counterAccount"]'), box = m.querySelector('[data-sup]');
      acc.onchange = () => { box.hidden = acc.value !== '2000'; };
    };
    const supplierOf = (m) => (m.querySelector('[data-f="counterAccount"]').value === '2000' ? m.querySelector('[data-f="supplierId"]').value : '');
    const nameOf = (v) => (v.type === 'receipt' ? 'استلمنا من' : 'دفعنا إلى');
    const state = (v) => (v.reversalOf ? '<span class="tag">قيد عكسي</span>' : reversed.has(v.id) ? '<span class="tag">معكوس</span>' : '<span class="cbadge ok">مُرحّل</span>');
    const kind = (v) => (v.type === 'receipt' ? '<span class="cbadge ok">↓ قبض</span>' : '<span class="cbadge bad">↑ صرف</span>');
    const amount = (v) => `<b class="${reversed.has(v.id) ? 'fx-struck' : ''}" style="color:${v.type === 'receipt' ? '#16a36a' : '#e11d48'}">${fmt(v.amount)}</b>`;
    const acts = (v) => `<span class="fx-row-acts"><button type="button" class="btn-small ghost" data-print="${v.id}">🖨 طباعة</button><button type="button" class="btn-small ghost" data-wa="${v.id}">واتساب</button>${v.reversalOf || reversed.has(v.id) ? '' : more(`<button type="button" class="btn-small ghost ca-del" data-rev="${v.id}">↶ عكس السند</button>`)}</span>`;

    viewEl.innerHTML = pageHead('سندات القبض والصرف', `حركة السندات وأثرها على الخزنة · ${list.length} سند`, '<button class="btn-primary" type="button" data-new="receipt">+ سند قبض</button><button class="btn-small ghost" type="button" data-new="payment">+ سند صرف</button>')
      + '<div id="fn-stats"></div>' + filters(vou, 'رقم السند، اسم، أو ملاحظة', 'fn-csv')
      + `<div class="fx-chiprow no-print">${chips('tab', [['', 'الكل'], ['receipt', 'قبض'], ['payment', 'صرف'], ['draft', `مسودات · ${drafts.length}`]], vou.tab)}</div>
        ${drafts.map((d) => `<div class="fx-pending"><span><b>مسودة مستنية الاعتماد</b><small>${d.type === 'receipt' ? 'قبض' : 'صرف'} · ${hx(d.party)} · ${money(d.amount)} · كتبها ${hx(who.get(d.by) || 'مستخدم')}</small></span><span><button type="button" class="btn-small btn-primary" data-go="voucherDrafts:${d.id}">اعتماد</button> <button type="button" class="btn-small ghost" data-no="voucherDrafts:${d.id}">حذف</button></span></div>`).join('')}
        <div id="fn-body"></div>`;

    let rows = [];
    const draw = () => {
      rows = list.filter((v) => (!vou.tab || v.type === vou.tab) && inDates(vou, v.date) && (!vou.q || [short(v.id), v.party, v.reason, fmt(v.amount)].join(' ').includes(vou.q)))
        .sort((a, b) => b.date.localeCompare(a.date) || eventTime(b.at) - eventTime(a.at));
      // الإجماليات من غير المعكوس وسند العكس
      const real = rows.filter((v) => !v.reversalOf && !reversed.has(v.id));
      const sum = (t) => real.filter((v) => v.type === t).reduce((s, v) => s + v.amount, 0), got = sum('receipt'), spent = sum('payment');
      document.getElementById('fn-stats').innerHTML = stats([['↓ قبض', fmt(got), '#16a36a'], ['↑ صرف', fmt(spent), '#e11d48'], ['الصافي (من غير المعكوس)', `<bdi dir="ltr">${got >= spent ? '+' : '−'}${fmt(Math.abs(got - spent))}</bdi>`]]);
      document.getElementById('fn-body').innerHTML = vou.tab === 'draft' ? (drafts.length ? '' : '<div class="empty">مفيش مسودات</div>') : !rows.length ? '<div class="empty">مفيش سندات</div>'
        : `<div class="rt-d"><div class="table-wrap fx-open"><table><thead><tr>${['رقم السند', 'التاريخ', 'النوع', 'استلمت من / دفعت لمين', 'الحساب', 'المبلغ', 'الحالة', ''].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((v) => `<tr class="${reversed.has(v.id) ? 'fx-off' : ''}"><td>${short(v.id)}</td><td>${dm(v.date)}</td><td>${kind(v)}</td><td><b>${hx(v.party) || '—'}</b><br><small class="muted">${hx(v.reason)}</small></td><td>${hx(names.get(v.accountId || 'main') || '—')}</td><td>${amount(v)}</td><td>${state(v)}</td><td>${acts(v)}</td></tr>`).join('')}</tbody></table></div></div>
          <div class="rt-m">${rows.map((v) => `<div class="fx-item ${reversed.has(v.id) ? 'fx-off' : ''}"><span class="fx-top">${kind(v)}<small>${short(v.id)} · ${dm(v.date)}</small>${state(v)}</span><span class="fx-top"><span class="fx-who"><b>${hx(v.party) || '—'}</b><small>${hx(v.reason) || hx(names.get(v.accountId || 'main') || '')}</small></span>${amount(v)}</span>${acts(v)}</div>`).join('')}</div>`;
      bindRows();
    };
    const printRows = (v) => [['رقم السند', short(v.id)], ['التاريخ', dmy(v.date)], [nameOf(v), hx(v.party) || '—'], ['المبلغ', money(v.amount)], ['فقط', tafqeet(v.amount)], ['وذلك عن', hx(v.reason) || '—'], ['الحساب', hx(names.get(v.accountId || 'main') || '—')]];
    const bindRows = () => {
      const of = (id) => list.find((v) => v.id === id);
      document.querySelectorAll('#fn-body [data-print]').forEach((b) => b.onclick = () => { const v = of(b.dataset.print); receipt(v.type === 'receipt' ? 'سند قبض' : 'سند صرف', printRows(v)); });
      document.querySelectorAll('#fn-body [data-wa]').forEach((b) => b.onclick = () => {
        const v = of(b.dataset.wa);
        window.open('https://wa.me/?text=' + encodeURIComponent(`${v.type === 'receipt' ? 'سند قبض' : 'سند صرف'} ${short(v.id)}\nالتاريخ: ${dmy(v.date)}\n${nameOf(v)}: ${v.party || '—'}\nالمبلغ: ${money(v.amount)}${v.reason ? `\nوذلك عن: ${v.reason}` : ''}`), '_blank', 'noopener');
      });
      document.querySelectorAll('#fn-body [data-rev]').forEach((b) => b.onclick = () => {
        const v = of(b.dataset.rev);
        ctx.askReverse(`السند ${short(v.id)} · ${money(v.amount)}`, `هيتسجل سند ${v.type === 'receipt' ? 'صرف' : 'قبض'} عكسي بتاريخ النهارده، والمبلغ يرجع لنفس الخزنة.`, (why) => ops.reverseVoucher(v.id, why), vouchers);
      });
    };
    onFilters(vou, draw);
    onChips(viewEl, 'tab', (v) => { vou.tab = v; draw(); });
    document.getElementById('fn-csv').onclick = () => download(`dafq-vouchers-${todayStr()}.csv`, toCSV(rows, [
      { label: 'رقم السند', get: (v) => short(v.id) }, { label: 'التاريخ', get: (v) => v.date }, { label: 'النوع', get: (v) => (v.type === 'receipt' ? 'قبض' : 'صرف') }, { label: 'الطرف', get: (v) => v.party },
      { label: 'ملاحظات', get: (v) => v.reason }, { label: 'الحساب', get: (v) => names.get(v.accountId || 'main') || '' }, { label: 'المبلغ', get: (v) => fmt(v.amount) }, { label: 'الحالة', get: (v) => (v.reversalOf ? 'قيد عكسي' : reversed.has(v.id) ? 'معكوس' : 'مُرحّل') }]));
    viewEl.querySelectorAll('[data-no^="voucherDrafts:"]').forEach((b) => b.onclick = async () => {
      if (!await ctx.askDelete('المسودة دي')) return;
      try { await ops.dropDraft('voucherDrafts', b.dataset.no.split(':')[1]); vouchers(); } catch (err) { ctx.tell(err.constructor.name === 'OpError' ? err.message : 'مش قادر أحذف دلوقتي'); }
    });
    viewEl.querySelectorAll('[data-go^="voucherDrafts:"]').forEach((b) => b.onclick = () => {
      const d = drafts.find((x) => x.id === b.dataset.go.split(':')[1]);
      if (twoStep && d.by === session.uid) { ctx.tell('الإعداد «السند على خطوتين» شغال: لازم مدير تاني يعتمد المسودة دي.'); return; }
      // المدير يختار الحساب المقابل بنفسه وقت الاعتماد
      const m = popup('اعتماد مسودة السند', `${kvList([[d.type === 'receipt' ? 'قبض من' : 'صرف إلى', hx(d.party)], ['المبلغ', money(d.amount)]])}${counterField}<small class="ferr" data-msg></small><button type="button" class="btn-primary" data-ok>اعتماد وترحيل</button>`);
      wireSupplier(m);
      m.querySelector('[data-ok]').onclick = async (e) => {
        const counterAccount = m.querySelector('[data-f="counterAccount"]').value, msg = m.querySelector('[data-msg]');
        if (!counterAccount) { msg.textContent = 'اختار الحساب المقابل'; return; }
        const supplierId = supplierOf(m);
        if (counterAccount === '2000' && !supplierId) { msg.textContent = 'اختار المورد'; return; }
        e.target.disabled = true;
        try { await ops.addVoucher({ ...d, counterAccount, supplierId }, d.id); m.remove(); vouchers(); }
        catch (err) { e.target.disabled = false; msg.textContent = err.constructor.name === 'OpError' ? err.message : 'مش قادر أعتمد دلوقتي'; }
      };
    });
    viewEl.querySelectorAll('[data-new]').forEach((b) => b.onclick = () => voucherForm(b.dataset.new, accounts, held, counterField, twoStep, wireSupplier, supplierOf));
    csvToEnd(); draw();
  }

  function voucherForm(type, accounts, held, counterField, twoStep, wireSupplier, supplierOf) {
    const m = popup(type === 'receipt' ? 'سند قبض جديد' : 'سند صرف جديد', `${chips('type', [['receipt', '↓ قبض'], ['payment', '↑ صرف']], type)}<input type="hidden" data-f="type" value="${type}">
      <label><span data-party-label></span><input data-f="party" maxlength="120" placeholder="مثال: شركة الكهرباء"></label>
      <label>المبلغ (ج.م) *<input data-f="amount" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <div class="fx-lbl">حساب الخزنة *${chips('accountId', accounts.map((a) => [a.id, hx(a.name)]), accounts[0]?.id)}<input type="hidden" data-f="accountId" value="${accounts[0]?.id || ''}"><small class="muted" data-after></small></div>
      <label>ملاحظات<input data-f="reason" maxlength="200" placeholder="اكتب السبب"></label>
      <label>التاريخ<input type="date" value="${todayStr()}" readonly></label>
      ${counterField}<small class="ferr" data-msg></small>
      <div class="fx-acts"><button type="button" class="btn-primary" data-ok ${twoStep ? 'hidden' : ''}>حفظ وترحيل</button><button type="button" class="btn-small ghost" data-draft>حفظ كمسودة</button></div>`);
    const val = (k) => m.querySelector(`[data-f="${k}"]`).value.trim();
    const update = () => {
      const pay = val('type') === 'payment', acc = val('accountId'), v = piastres(val('amount'));
      m.querySelector('[data-party-label]').textContent = pay ? 'دفعت لمين *' : 'استلمت من *';
      m.querySelector('[data-after]').textContent = held.has(acc) ? `الرصيد بعد السند: ${money(held.get(acc) + (pay ? -v : v))}` : 'الحساب ده لسه ما اتفتحش';
    };
    for (const k of ['type', 'accountId']) onChips(m, k, (v) => { m.querySelector(`[data-f="${k}"]`).value = v; update(); });
    m.querySelector('[data-f="amount"]').oninput = update;
    update();
    const save = async (btn, draft) => {
      const msg = m.querySelector('[data-msg]');
      let data;
      try {
        data = { ...validateVoucher({ type: val('type'), amount: piastres(val('amount')), party: val('party'), reason: val('reason') }), date: todayStr(), accountId: val('accountId'), counterAccount: val('counterAccount'), ...(supplierOf(m) ? { supplierId: supplierOf(m) } : {}) };
        if (!draft && !data.counterAccount) throw new Error('اختار الحساب المقابل');
        if (!draft && data.counterAccount === '2000' && !data.supplierId) throw new Error('اختار المورد');
      } catch (err) { msg.textContent = err.message; return; }
      btn.disabled = true;
      try { await (draft ? ops.saveDraft('voucherDrafts', '', data) : ops.addVoucher(data)); m.remove(); vouchers(); }
      catch (err) { btn.disabled = false; msg.textContent = err.constructor.name === 'OpError' ? err.message : 'مش قادر أحفظ دلوقتي'; }
    };
    wireSupplier(m);
    m.querySelector('[data-ok]').onclick = (e) => save(e.target, false);
    m.querySelector('[data-draft]').onclick = (e) => save(e.target, true);
  }

  // ===== المصروفات =====
  async function expenses() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const [list, accounts, allAcc, pending, reversals, balances] = await Promise.all(
      [readAll('expenses'), ctx.cashAccounts(), ctx.cashAccounts(true), readAll('pendingExpenses'), readAll('reversals'), readAll('cashBalances')]);
    if (!here('finance.expenses')) return;
    const back = new Map(reversals.map((r) => [r.id, r])), live = list.filter((e) => !back.has(e.id));
    const names = new Map(allAcc.map((a) => [a.id, a.name])), held = new Map(balances.map((b) => [b.id, b.balance]));
    const sum = (l) => l.reduce((t, e) => t + e.amount, 0), month = todayStr().slice(0, 7);
    const tag = (c) => `<span class="fx-tag" style="color:${CAT_COLORS[c] || CAT_COLORS['أخرى']};background:${CAT_COLORS[c] || CAT_COLORS['أخرى']}26">${hx(c)}</span>`;
    const by = new Map();
    for (const e of live) by.set(e.category, (by.get(e.category) || 0) + e.amount);
    const spread = [...by].sort((a, b) => b[1] - a[1]), all = sum(live);
    const used = new Set(list.map((e) => e.category));

    viewEl.innerHTML = pageHead('المصروفات', 'كل الأموال الخارجة من النشاط في مكان واحد.', '<button class="btn-primary" type="button" id="ex-new">+ مصروف جديد</button>')
      + stats([['الشهر ده', fmt(sum(live.filter((e) => e.date.startsWith(month))))], [`إجمالي المصروفات · ${live.length} حركة`, fmt(all)], [`لسه ما اتدفعش · ${pending.length}`, fmt(sum(pending)), '#d97706']])
      + pending.map((p) => `<div class="fx-pending"><span><b>${hx(p.name)}</b><small>لسه ما اتدفعتش · ${hx(p.category)} · ${money(p.amount)}</small></span><span>${session.isAdmin ? `<button type="button" class="btn-small btn-primary" data-pay="${p.id}">سداد</button>` : '<span class="tag">مستني المدير</span>'}</span></div>`).join('')
      + (spread.length ? `<section class="dpanel fx-spread"><h3>الفلوس بتروح فين <small class="muted">· دوس على تصنيف يفلتر</small></h3>${spread.map(([c, v]) => `<button type="button" data-cat="${hx(c)}">${tag(c)}<span class="rp-tk"><i style="width:${(v * 100) / spread[0][1]}%;background:${CAT_COLORS[c] || CAT_COLORS['أخرى']}"></i></span><b>${fmt(v)}</b><small>${Math.round((v * 1000) / all) / 10}%</small></button>`).join('')}</section>` : '')
      + filters(exp, 'اسم المصروف أو ملاحظة', 'fn-csv')
      + `<div class="fx-chiprow no-print fx-cats ${exp.more ? 'all' : ''}">${chips('cat', [['', 'الكل'], ...ctx.categories.map((c) => [c, c, used.has(c) ? '' : 'fx-unused'])], exp.cat)}<button type="button" class="btn-small ghost fx-all">${exp.more ? 'أقل ▴' : 'المزيد ▾'}</button></div>
        <div id="fn-body"></div>`;

    let rows = [];
    const draw = () => {
      rows = list.filter((e) => (!exp.cat || e.category === exp.cat) && inDates(exp, e.date) && (!exp.q || [e.name, e.note, fmt(e.amount)].join(' ').includes(exp.q)))
        .sort((a, b) => b.date.localeCompare(a.date) || eventTime(b.at) - eventTime(a.at));
      const why = (e) => (back.has(e.id) ? `معكوس ${dm(back.get(e.id).date)} · السبب: ${hx(back.get(e.id).reason)}` : hx(e.note));
      const state = (e) => (back.has(e.id) ? '<span class="tag">معكوس</span>' : '<span class="cbadge ok">مدفوع</span>');
      const amount = (e) => `<b class="${back.has(e.id) ? 'fx-struck' : ''}" style="color:#e11d48">${fmt(e.amount)}</b>`;
      const acts = (e) => (back.has(e.id) ? '' : `<span class="fx-row-acts">${session.isAdmin ? `<button type="button" class="btn-small ghost" data-again="${e.id}">↻ كرّر</button>` : ''}<button type="button" class="btn-small ghost" data-print="${e.id}">🖨 طباعة</button>${session.isAdmin && e.opId ? more(`<button type="button" class="btn-small ghost ca-del" data-back="${e.id}">↶ عكس المصروف</button>`) : ''}</span>`);
      document.getElementById('fn-body').innerHTML = !rows.length ? '<div class="empty">مفيش مصروفات</div>'
        : `<div class="rt-d"><div class="table-wrap fx-open"><table><thead><tr>${['التاريخ', 'المصروف', 'التصنيف', 'اتدفع من', 'القيمة', 'الحالة', ''].map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((e) => `<tr class="${back.has(e.id) ? 'fx-off' : ''}"><td>${dm(e.date)}</td><td><b>${hx(e.name) || '—'}</b><br><small class="muted">${why(e)}</small></td><td>${tag(e.category)}</td><td>${hx(names.get(e.accountId || 'main') || '—')}</td><td>${amount(e)}</td><td>${state(e)}</td><td>${acts(e)}</td></tr>`).join('')}</tbody></table></div></div>
          <div class="rt-m">${rows.map((e) => `<div class="fx-item ${back.has(e.id) ? 'fx-off' : ''}"><span class="fx-top">${back.has(e.id) ? state(e) : tag(e.category)}<small>${dm(e.date)} · من ${hx(names.get(e.accountId || 'main') || '—')}</small></span><span class="fx-top"><span class="fx-who"><b>${hx(e.name) || '—'}</b><small>${why(e)}</small></span>${amount(e)}</span>${acts(e)}</div>`).join('')}</div>`;
      bindRows();
    };
    const of = (id) => list.find((e) => e.id === id);
    const bindRows = () => {
      document.querySelectorAll('#fn-body [data-again]').forEach((b) => b.onclick = () => expenseForm(accounts, held, of(b.dataset.again)));
      document.querySelectorAll('#fn-body [data-print]').forEach((b) => b.onclick = () => {
        const e = of(b.dataset.print);
        receipt('إيصال مصروف', [['التاريخ', dmy(e.date)], ['المصروف', hx(e.name)], ['التصنيف', hx(e.category)], ['المبلغ', money(e.amount)], ['فقط', tafqeet(e.amount)], ['اتدفع من', hx(names.get(e.accountId || 'main') || '—')]]);
      });
      document.querySelectorAll('#fn-body [data-back]').forEach((b) => b.onclick = () => {
        const e = of(b.dataset.back);
        ctx.askReverse(`${hx(e.name)} · ${money(e.amount)}`, 'المبلغ هيرجع لنفس الخزنة بتاريخ النهارده.', (why, backToPending) => ops.reverseExpense(e.id, why, { backToPending }), expenses, 'العكس', 'رجّعه لقايمة المصروفات اللي لسه ما اتدفعتش');
      });
    };
    const pickCat = (v) => { exp.cat = v; viewEl.querySelectorAll('[data-chips="cat"] button').forEach((x) => x.classList.toggle('on', x.dataset.v === v)); draw(); };
    onChips(viewEl, 'cat', pickCat);
    viewEl.querySelectorAll('.fx-spread [data-cat]').forEach((b) => b.onclick = () => pickCat(exp.cat === b.dataset.cat ? '' : b.dataset.cat));
    viewEl.querySelector('.fx-all').onclick = (e) => { exp.more = !exp.more; e.target.parentElement.classList.toggle('all', exp.more); e.target.textContent = exp.more ? 'أقل ▴' : 'المزيد ▾'; };
    onFilters(exp, draw);
    document.getElementById('fn-csv').onclick = () => download(`dafq-expenses-${todayStr()}.csv`, toCSV(rows, [
      { label: 'التاريخ', get: (e) => e.date }, { label: 'المصروف', get: (e) => e.name }, { label: 'التصنيف', get: (e) => e.category }, { label: 'اتدفع من', get: (e) => names.get(e.accountId || 'main') || '' },
      { label: 'القيمة', get: (e) => fmt(e.amount) }, { label: 'الحالة', get: (e) => (back.has(e.id) ? 'معكوس' : 'مدفوع') }, { label: 'ملاحظة', get: (e) => e.note }]));
    document.getElementById('ex-new').onclick = () => expenseForm(accounts, held);
    viewEl.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => payForm(pending.find((p) => p.id === b.dataset.pay), accounts, held));
    csvToEnd(); draw();
  }

  function expenseForm(accounts, held, again = null) {
    const first = again && accounts.some((a) => a.id === again.accountId) ? again.accountId : accounts[0]?.id;
    const account = session.isAdmin ? first : 'later';
    const payFrom = session.isAdmin ? [...accounts.map((a) => [a.id, hx(a.name)]), ['later', 'لا يُدفع الآن']] : [['later', 'يسجل ويستنى سداد المدير']];
    const category = again?.category || 'أخرى';
    const m = popup(again ? 'كرّر المصروف' : 'مصروف جديد', `${again ? `<p class="muted">متعبي من «${hx(again.name)}» بتاريخ النهارده. راجع وأكد.</p>` : ''}
      <label>اسم المصروف *<input data-f="name" maxlength="120" placeholder="مثال: إيجار المحل" value="${hx(again?.name || '')}"></label>
      <div class="fx-lbl">التصنيف *${chips('category', ctx.categories.map((c) => [c, c]), category)}<input type="hidden" data-f="category" value="${category}"></div>
      <label>القيمة (ج.م) *<input data-f="amount" type="number" min="0" step="0.01" inputmode="decimal" value="${again ? (again.amount / 100).toFixed(2) : ''}"></label>
      <div class="fx-lbl">يُدفع من الخزنة *${chips('accountId', payFrom, account)}<input type="hidden" data-f="accountId" value="${account}"><small class="muted" data-after></small></div>
      <label>تاريخ المصروف<input data-f="date" type="date" value="${todayStr()}" readonly></label>
      <label>ملاحظات (اختياري)<input data-f="note" maxlength="200" value="${hx(again?.note || '')}"></label>
      <small class="ferr" data-msg></small><div class="fx-acts"><button type="button" class="btn-primary" data-ok>${again ? 'تأكيد وحفظ' : 'حفظ المصروف'}</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>`);
    const val = (k) => m.querySelector(`[data-f="${k}"]`).value.trim();
    const update = () => {
      const acc = val('accountId');
      m.querySelector('[data-after]').textContent = acc === 'later' ? 'مش هيأثر على الخزنة لحد ما يتسدد' : held.has(acc) ? `الرصيد بعده: ${money(held.get(acc) - piastres(val('amount')))}` : 'الحساب ده لسه ما اتفتحش';
    };
    for (const k of ['category', 'accountId']) onChips(m, k, (v) => { m.querySelector(`[data-f="${k}"]`).value = v; update(); });
    m.querySelector('[data-f="amount"]').oninput = update;
    update();
    m.querySelector('[data-cancel]').onclick = () => m.remove();
    m.querySelector('[data-ok]').onclick = async (e) => {
      const msg = m.querySelector('[data-msg]'), later = val('accountId') === 'later';
      let data;
      try {
        if (val('name').length < 2) throw new Error('اكتب اسم المصروف');
        data = { ...validateExpense({ amount: piastres(val('amount')), category: val('category'), note: val('note') }), name: val('name'), date: todayStr(), accountId: later ? 'main' : val('accountId') };
      } catch (err) { msg.textContent = err.message; return; }
      e.target.disabled = true;
      try { await (later ? ops.savePendingExpense(data) : ops.addExpense(data)); m.remove(); expenses(); }
      catch (err) { e.target.disabled = false; msg.textContent = err.constructor.name === 'OpError' ? err.message : 'مش قادر أحفظ دلوقتي'; }
    };
  }

  function payForm(p, accounts, held) {
    const m = popup('سداد مصروف', `${kvList([[hx(p.name), money(p.amount)]])}<div class="fx-lbl">من خزنة${chips('acc', accounts.map((a) => [a.id, hx(a.name)]), accounts[0]?.id)}<input type="hidden" data-acc value="${accounts[0]?.id || ''}"><small class="muted" data-after></small></div>
      <small class="ferr" data-msg></small><div class="fx-acts"><button type="button" class="btn-primary" data-ok>تأكيد السداد</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>`);
    const input = m.querySelector('[data-acc]');
    const update = () => { m.querySelector('[data-after]').textContent = held.has(input.value) ? `الرصيد بعده: ${money(held.get(input.value) - p.amount)}` : 'الحساب ده لسه ما اتفتحش'; };
    onChips(m, 'acc', (v) => { input.value = v; update(); });
    update();
    m.querySelector('[data-cancel]').onclick = () => m.remove();
    m.querySelector('[data-ok]').onclick = async (e) => {
      e.target.disabled = true;
      try { await ops.addExpense({ name: p.name, category: p.category, amount: p.amount, note: p.note || '', accountId: input.value }, p.id); m.remove(); expenses(); }
      catch (err) { e.target.disabled = false; m.querySelector('[data-msg]').textContent = err.constructor.name === 'OpError' ? err.message : 'مش قادر أسجل السداد'; }
    };
  }

  return { cashbox, vouchers, expenses };
}
