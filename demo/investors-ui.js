// شاشة «الشركاء والمستثمرون»: القايمة، كشف الحساب، السحب، الخروج، تقفيل الشهر. للمدير فقط.
import { balanceOf, ownerBalance, liveMoves, distributeMonth, statementOf, exitPlan, marginOf, monthProfit, validateInvestor, monthEnd, capitalDays, dueAfter } from './investors.js?v=629393f61049';

const KIND = { payout: 'سحب من الأرباح', withdraw: 'سحب من رأس المال', exit: 'خروج' };

const piastres = (v) => Math.round(Number(v || 0) * 100);
const pct = (bps) => Math.round(bps / 10) / 10 + '%';
const nextMonth = (m) => { const [y, mm] = m.split('-').map(Number); return mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`; };
const msgOf = (e) => (e.constructor.name === 'OpError' || /[\u0600-\u06FF]/.test(e.message) ? e.message : 'مش قادر أحفظ دلوقتي');

export function createInvestorScreens(ctx) {
  const { viewEl, pageHead, popup, tell, ask, fmt, hx, todayStr, cashAccounts, printSheet, session } = ctx;
  const egp = (p) => `<bdi dir="ltr">${fmt(p)}</bdi>`;
  const kpis = (items) => `<div class="kpis">${items.map(([t, v]) => `<div class="kpi"><span>${t}</span><b>${v}</b></div>`).join('')}</div>`;
  const table = (heads, rows, empty) => `<div class="table-wrap"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${heads.length}" class="muted">${empty}</td></tr>`}</tbody></table></div>`;
  const lines = (rows) => `<div class="card-form">${rows.map(([a, b]) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:4px 0"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;

  async function load() {
    const [investors, rawMoves, months, reversals, partners, cfg] = await Promise.all([
      ctx.repo.all('investors'), ctx.repo.all('investorMoves'), ctx.repo.all('investorMonths'), ctx.repo.all('reversals'), ctx.repo.all('partners'), ctx.repo.doc('settings', 'investors')]);
    const reversedIds = new Set(reversals.map(r => r.id));
    investors.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    months.sort((a, b) => a.month.localeCompare(b.month));
    return { investors, months, partners, reversedIds, moves: liveMoves(rawMoves, reversedIds), cfg: cfg.exists() ? cfg.data() : {} };
  }
  const totalCapital = (s) => s.investors.reduce((t, v) => t + balanceOf(v.id, s.moves, []).capital, 0);

  // اختيار الخزنة أو البنك ورصيد كل واحد، ورقم العملية للتحويل
  async function accountFields(label) {
    const [accounts, balances] = await Promise.all([cashAccounts(), ctx.repo.all('cashBalances')]);
    const bal = new Map(balances.map(b => [b.id, b.balance]));
    return `<label>${label}<select data-acc><option value="">— اختار —</option>${accounts.map(a => `<option value="${hx(a.id)}" data-type="${a.type}">${hx(a.name)} · ${bal.has(a.id) ? 'رصيده ' + fmt(bal.get(a.id)) : 'لسه ما اتفتحش'}</option>`).join('')}</select></label>
      <label>رقم العملية (للتحويل البنكي)<input data-ref maxlength="60"></label><label>صورة التحويل (اختياري)<input data-proof type="file" accept="image/*"></label>`;
  }
  const account = (m) => {
    // الصفحات: كروت اختيار. النوافذ: قايمة
    const sel = m.querySelector('select[data-acc]');
    const picked = sel ? sel.selectedOptions[0] : m.querySelector('input[name="iv-acc"]:checked');
    if (!picked?.value) throw new Error('اختار الخزنة أو البنك');
    const ref = m.querySelector('[data-ref]').value.trim();
    if (picked.dataset.type === 'bank' && !ref) throw new Error('اكتب رقم عملية التحويل');
    return { accountId: picked.value, note: ref ? 'رقم العملية ' + ref : '', file: m.querySelector('[data-proof]')?.files[0] };
  };
  // الحركة، وبعدها صورة التحويل لو اتختارت. الصورة بتتجهز الأول عشان لو فيها مشكلة ما يتصرفش حاجة
  async function send({ file, ...args }) {
    const data = file ? await ctx.shrinkImage(file) : '';
    const id = await ctx.ops.investorMove(args);
    if (data) { try { await ctx.ops.saveInvestorProof(id, data); } catch { tell('الحركة اتسجلت بس الصورة لأ. ارفعها من كشف الحساب.'); } }
    return id;
  }
  async function proof(moveId) {
    const have = await ctx.repo.one('investorProofs', moveId);
    const m = popup('صورة التحويل', `${have ? `<img class="iv-proof" alt="صورة التحويل" src="${hx(have.data)}">` : '<p class="muted">مفيش صورة للحركة دي.</p>'}
      <label>${have ? 'تغيير الصورة' : 'رفع صورة'}<input data-proof type="file" accept="image/*"></label><small class="ferr" data-msg></small>`);
    m.querySelector('[data-proof]').onchange = async (e) => {
      const msg = m.querySelector('[data-msg]');
      try { await ctx.ops.saveInvestorProof(moveId, await ctx.shrinkImage(e.target.files[0])); m.remove(); proof(moveId); } catch (err) { msg.textContent = msgOf(err); }
    };
  }
  const reqRows = (list, name) => list.map(r => `<div class="iv-row iv-req"><span>${name ? hx(name(r.investorId)) + ' · ' : ''}${KIND[r.type]}${r.amount ? ' ' + egp(r.amount) : ''}<small class="iv-muted"> · طلب <bdi dir="ltr">${r.requestDate}</bdi> · الصرف <bdi dir="ltr">${r.dueDate}</bdi></small> ${r.dueDate <= todayStr() ? '<em class="iv-badge">جه ميعاده</em>' : ''}</span>
    <span class="iv-btns"><button type="button" class="btn-small" data-pay="${r.id}">صرف</button><button type="button" class="btn-small ghost" data-cancel="${r.id}">إلغاء</button></span></div>`).join('');
  // وقت الصرف: لو فيه مهلة، الافتراضي تسجيل طلب
  const whenChoice = (months) => `<div class="iv-opts">${choice('iv-when', 'later', 'بعد المهلة', `تسجيل طلب · الصرف <bdi dir="ltr">${dueAfter(todayStr(), months)}</bdi>`, true)}${choice('iv-when', 'now', 'دلوقتي', 'صرف فوري')}</div>`;
  function bindWhen(el, months, okLater, okNow) {
    const apply = () => {
      const later = el.querySelector('[name="iv-when"]:checked')?.value === 'later';
      el.querySelector('[data-cash]').style.display = later ? 'none' : '';
      const due = el.querySelector('[data-due]'); if (due) due.textContent = later ? dueAfter(todayStr(), months) : todayStr();
      el.querySelector('[data-ok]').textContent = later ? okLater : okNow;
    };
    el.querySelectorAll('[name="iv-when"]').forEach(x => x.onchange = apply); apply();
  }
  async function loadRequests() {
    return (await ctx.repo.all('investorRequests')).filter(r => r.status === 'pending').sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }
  function bindRequests(s, pending, back) {
    viewEl.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => {
      if (!await ask('إلغاء الطلب ده؟')) return;
      try { await ctx.ops.cancelInvestorRequest(b.dataset.cancel); await back(); } catch (e) { tell(msgOf(e)); }
    });
    viewEl.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
      const r = pending.find(x => x.id === b.dataset.pay), v = s.investors.find(x => x.id === r.investorId), bal = balanceOf(v.id, s.moves, s.months);
      if (r.dueDate > todayStr() && !await ask(`ميعاد الصرف ${r.dueDate} ولسه ما جاش. تصرف دلوقتي؟`)) return;
      if (r.type === 'exit') exit(s, v, bal, back, r); else withdraw(s, v, bal, back, r);
    });
  }

  // ===== مكونات الصفحات (زي التصور) =====
  const row = (a, b, cls = '') => `<div class="iv-row ${cls}"><span>${a}</span><b>${b}</b></div>`;
  const inRow = (label, input) => `<label class="iv-row">${`<span>${label}</span>`}${input}</label>`;
  const choice = (name, value, title, sub, checked = false, data = '') => `<label class="iv-opt"><input type="radio" name="${name}" value="${hx(value)}" ${data} ${checked ? 'checked' : ''}><span>${title}</span><b>${sub}</b></label>`;
  async function accountCard(title) {
    const [accounts, balances] = await Promise.all([cashAccounts(), ctx.repo.all('cashBalances')]);
    const bal = new Map(balances.map(b => [b.id, b.balance]));
    return `<section class="iv-card"><h3>${title}</h3><div class="iv-opts">${accounts.map(a => choice('iv-acc', a.id, hx(a.name), bal.has(a.id) ? 'رصيده ' + egp(bal.get(a.id)) : 'لسه ما اتفتحش', false, `data-type="${a.type}"`)).join('')}</div>
      ${inRow('رقم العملية (للتحويل البنكي)', '<input data-ref maxlength="60">')}${inRow('صورة التحويل (اختياري)', '<input data-proof type="file" accept="image/*">')}</section>`;
  }
  const headRow = (title, backText) => `<div class="iv-head"><h2>${title}</h2><button type="button" class="btn-small ghost iv-back-top" data-back>${backText}</button></div>`;
  // صفحة فيها زرار اعتماد و«رجوع»
  function page(html, okText, run, done, back) {
    viewEl.innerHTML = `<div class="iv-page">${html}<small class="ferr" data-msg></small><button type="button" class="btn-primary iv-ok" data-ok>${okText}</button><button type="button" class="btn-small ghost iv-back-bottom" data-back>رجوع</button></div>`;
    const el = viewEl.firstElementChild;
    el.querySelectorAll('[data-back]').forEach(b => b.onclick = back);
    el.querySelector('[data-ok]').onclick = async (e) => {
      const msg = el.querySelector('[data-msg]');
      msg.textContent = ''; e.target.disabled = true;
      try { if (await run(el) === false) { e.target.disabled = false; return; } await done(); } catch (err) { msg.textContent = msgOf(err); e.target.disabled = false; }
    };
    window.scrollTo(0, 0);
    return el;
  }
  // السند على خطوتين بيقفل الصرف المباشر
  async function twoStep() {
    const s = await ctx.repo.doc('settings', 'main');
    if (s.data()?.voucherTwoStep) throw new Error('«السند على خطوتين» شغال، فالصرف من هنا مقفول. اقفله من الإعدادات.');
  }
  function confirmBox(title, body, okText, run, done) {
    const m = popup(title, `${body}<small class="ferr" data-msg></small><button type="button" class="btn-primary" data-ok>${okText}</button>`);
    m.querySelector('[data-ok]').onclick = async (e) => {
      const msg = m.querySelector('[data-msg]');
      msg.textContent = ''; e.target.disabled = true;
      try { if (await run(m) === false) { e.target.disabled = false; return; } m.remove(); await done(); } catch (err) { msg.textContent = msgOf(err); e.target.disabled = false; }
    };
    return m;
  }

  async function renderList() {
    if (!session.isAdmin) { viewEl.innerHTML = '<p class="muted">الشاشة دي للمدير فقط.</p>'; return; }
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const [s, pending] = await Promise.all([load(), loadRequests()]), total = totalCapital(s), owner = ownerBalance(s.moves, s.months), last = s.months.at(-1);
    const rowFor = (id) => last?.rows.find(r => r.investorId === id);
    const weights = last ? last.rows.reduce((t, r) => t + r.gross, 0) : 0;
    const list = s.investors.map(v => {
      const b = balanceOf(v.id, s.moves, s.months), r = rowFor(v.id);
      const since = s.moves.filter(x => x.investorId === v.id).map(x => x.date).sort()[0];
      return { v, b, r, since: since ? since.slice(0, 7) : '—', share: total ? pct(Math.round(b.capital * 10000 / total)) : '—',
        gone: !b.capital && s.moves.some(x => x.investorId === v.id && x.type === 'exit') };
    });
    const gross = (x) => (x.r ? egp(x.r.gross) : '—'), takes = (x) => (x.r ? `<span class="iv-good">${egp(x.r.investorAmount)}</span>` : '—');
    const name = (x) => `<b>${hx(x.v.name)}</b>${x.gone ? ' <span class="cbadge">خرج</span>' : ''}`;
    const buttons = (x) => `<button type="button" class="btn-small ghost" data-st="${x.v.id}">كشف الحساب</button><button type="button" class="btn-small ghost" data-ed="${x.v.id}">تعديل</button>`;
    const monthName = last ? `ربح شهر ${last.month} المحصّل` : 'آخر ربح متقفل';
    const forInv = last ? egp(last.profit - last.ownerTotal) : '—', forOwner = last ? egp(last.ownerTotal) : '—';
    viewEl.innerHTML = `${pageHead('الشركاء والمستثمرون', 'رأس مال الشركة وأرباح كل مستثمر ونصيبك.')}
      <div class="iv-actions no-print"><button type="button" class="btn-primary" id="iv-add">+ مستثمر</button><button type="button" class="btn-small ghost" id="iv-close">تقفيل الشهر</button></div>
      <section class="iv-card iv-m">${`<span class="iv-muted">${monthName}</span><strong>${last ? egp(last.profit) + ' ج.م' : '—'}</strong>`}${row('للمستثمرين', forInv)}${row('للشركة (نصيبك)', forOwner)}${row('إجمالي رأس المال', egp(total))}</section>
      <div class="iv-stats iv-d">${[['إجمالي رأس المال', egp(total)], [monthName, last ? egp(last.profit) : '—'], ['للمستثمرين', forInv], ['للشركة (نصيبك)', forOwner]].map(([t, v]) => `<div class="iv-card"><span class="iv-muted">${t}</span><strong>${v}</strong></div>`).join('')}</div>
      <div class="iv-m iv-list">${list.map(x => `<section class="iv-card"><div class="iv-row">${`<span>${name(x)}</span>`}<em class="iv-badge">نسبته ${pct(x.v.shareBps)}</em></div><span class="iv-muted">دخل ${x.since}</span>
        ${row('رأس ماله', egp(x.b.capital))}${row(`نصيب فلوسه من الربح${x.r && weights ? ` (${pct(Math.round(x.r.gross * 10000 / weights))})` : ''}`, gross(x))}${row('ياخد منه', takes(x))}<div class="iv-btns">${buttons(x)}</div></section>`).join('') || '<section class="iv-card iv-muted">مفيش مستثمرين لسه</section>'}</div>
      <div class="iv-d iv-card iv-tbl"><table><thead><tr>${['المستثمر', 'تاريخ الدخول', 'رأس المال', 'حصته من رأس المال', 'نسبته', 'نصيب فلوسه', 'ياخد منه', ''].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${list.map(x => `<tr>${[name(x), x.since, egp(x.b.capital), x.share, pct(x.v.shareBps), gross(x), takes(x), `<div class="iv-btns">${buttons(x)}</div>`].map(c => `<td>${c}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="8">مفيش مستثمرين لسه</td></tr>'}</tbody></table></div>
      <div class="iv-owner no-print"><span>نصيبك المتاح للصرف: <b>${egp(owner.due)}</b></span>${owner.due > 0 ? '<button type="button" class="btn-small" id="iv-owner">صرف من نصيبك</button>' : ''}<button type="button" class="btn-small ghost" id="iv-cfg">شروط السحب والخروج</button></div>
      ${pending.length ? `<section class="iv-card no-print"><h3>طلبات مستنية الصرف</h3>${reqRows(pending, (id) => s.investors.find(v => v.id === id)?.name || '—')}</section>` : ''}
      <h3 class="sec">الشهور المتقفلة</h3>
      ${table(['الشهر', 'الربح', 'للمستثمرين', 'ليك', 'ملاحظة'], [...s.months].reverse().map(m => [m.month, egp(m.profit), egp(m.profit - m.ownerTotal), egp(m.ownerTotal), hx(m.note || '—')]), 'مفيش شهور متقفلة')}
      ${s.partners.length ? `<p class="muted">بيانات الشركاء القديمة محفوظة: ${s.partners.map(p => `${hx(p.name)} ${pct(p.shareBps || 0)}`).join('، ')}. التوزيع بقى من «تقفيل الشهر».</p>` : ''}`;
    document.getElementById('iv-add').onclick = () => addInvestor();
    document.getElementById('iv-close').onclick = () => closeMonth(s);
    document.getElementById('iv-cfg').onclick = () => settings(s);
    document.getElementById('iv-owner')?.addEventListener('click', () => ownerPay(owner));
    viewEl.querySelectorAll('[data-st]').forEach(b => b.onclick = () => renderStatement(b.dataset.st));
    viewEl.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => edit(s.investors.find(v => v.id === b.dataset.ed)));
    bindRequests(s, pending, renderList);
  }

  const investorFields = (v = {}) => `<label>الاسم<input data-name value="${hx(v.name || '')}"></label><label>الموبايل<input data-phone type="tel" value="${hx(v.phone || '')}"></label>
    <label>نسبته من ربح فلوسه %<input data-pct type="number" min="0.01" max="100" step="0.01" value="${v.shareBps ? v.shareBps / 100 : 50}"></label>`;
  const readInvestor = (m) => validateInvestor({ name: m.querySelector('[data-name]').value, phone: m.querySelector('[data-phone]').value, sharePct: m.querySelector('[data-pct]').value });

  function edit(v) {
    confirmBox('تعديل ' + hx(v.name), investorFields(v) + '<small class="muted">النسبة الجديدة تمشي على الشهور اللي لسه ما اتقفلتش بس.</small>', 'حفظ التعديل',
      (m) => ctx.ops.saveInvestor(v.id, readInvestor(m)), renderList);
  }

  async function addInvestor() {
    const acc = await accountCard('الفلوس دخلت فين');
    const el = page(`${headRow('مستثمر جديد', 'رجوع للمستثمرين')}<div class="iv-cols"><section class="iv-card">
      ${inRow('الاسم', '<input data-name>')}${inRow('الموبايل', '<input data-phone type="tel">')}${inRow('رأس المال (ج.م)', '<input data-amount type="number" min="0.01" step="0.01">')}
      ${inRow('تاريخ الدخول', `<input data-since type="date" max="${todayStr()}" value="${todayStr()}" disabled>`)}${inRow('نسبته من ربح فلوسه %', '<input data-pct type="number" min="0.01" max="100" step="0.01" value="50">')}
      ${inRow('الفلوس دي', '<select data-kind><option value="deposit">داخلة دلوقتي (سند قبض)</option><option value="opening">موجودة في الشركة من قبل</option></select>')}</section><div data-cash>${acc}</div></div>`,
    'مراجعة واعتماد الإيداع', async (m) => {
      const data = readInvestor(m), amount = piastres(m.querySelector('[data-amount]').value), kind = m.querySelector('[data-kind]').value;
      if (!(amount > 0)) throw new Error('اكتب رأس المال');
      const move = kind === 'deposit' ? account(m) : { date: m.querySelector('[data-since]').value };
      if (kind === 'opening' && !move.date) throw new Error('اختار تاريخ الدخول');
      if (kind === 'deposit') await twoStep();
      if (!await ask(`تسجيل ${data.name} برأس مال ${fmt(amount)} ج.م؟`)) return false;
      const id = await ctx.ops.saveInvestor('', data);
      try { await send({ investorId: id, type: kind, amount, capitalDelta: amount, party: data.name, ...move }); }
      catch (e) { throw new Error(`المستثمر اتسجل بس رأس المال لأ: ${msgOf(e)}. افتح كشف حسابه وسجل «إيداع».`); }
    }, renderList, renderList);
    el.querySelector('[data-kind]').onchange = (e) => {
      const old = e.target.value === 'opening', since = el.querySelector('[data-since]');
      since.disabled = !old; if (!old) since.value = todayStr();
      el.querySelector('[data-cash]').style.display = old ? 'none' : '';
    };
  }

  function settings(s) {
    const c = s.cfg;
    confirmBox('شروط السحب والخروج', `<label>أقل رأس مال يفضل (ج.م، صفر = من غير حد)<input data-min type="number" min="0" value="${(c.minCapital || 0) / 100}"></label>
      <label>مهلة الصرف (شهور، للتذكير)<input data-notice type="number" min="0" max="24" value="${c.noticeMonths || 0}"></label>
      <label>خصم التصفية على غير المحصّل %<input data-disc type="number" min="0" max="100" step="0.01" value="${(c.discountBps || 0) / 100}"></label>`, 'حفظ',
    (m) => ctx.ops.saveSettings('investors', { minCapital: piastres(m.querySelector('[data-min]').value), noticeMonths: Number(m.querySelector('[data-notice]').value || 0), discountBps: Math.round(Number(m.querySelector('[data-disc]').value || 0) * 100) }), renderList);
  }

  async function ownerPay(owner) {
    const acc = await accountFields('الفلوس خارجة من');
    confirmBox('صرف من نصيبك', `<label>المبلغ (المتاح ${fmt(owner.due)})<input data-amount type="number" min="0.01" step="0.01"></label>${acc}`, 'اعتماد الصرف', async (m) => {
      const amount = piastres(m.querySelector('[data-amount]').value);
      if (!(amount > 0) || amount > owner.due) throw new Error(`اكتب مبلغ لحد ${fmt(owner.due)}`);
      const move = account(m); await twoStep();
      await send({ investorId: 'owner', type: 'ownerPayout', amount, party: 'نصيب صاحب الشركة', ...move });
    }, renderList);
  }

  async function renderStatement(id, from, to) {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const [s, allPending] = await Promise.all([load(), loadRequests()]), v = s.investors.find(x => x.id === id), pending = allPending.filter(r => r.investorId === id);
    const first = s.moves.filter(x => x.investorId === id).map(x => x.date).sort()[0] || todayStr();
    from ||= first; to ||= todayStr();
    const st = statementOf(id, s.moves, s.months, from, to), b = balanceOf(id, s.moves, s.months);
    const again = () => renderStatement(id, from, to > todayStr() ? to : undefined);
    const btn = (i, text, cls = 'btn-small ghost') => `<button type="button" class="${cls}" id="${i}">${text}</button>`;
    const amount = (r) => `<span class="${r.type === 'month' ? (r.delta < 0 ? 'iv-bad' : 'iv-good') : ''}"><bdi dir="ltr">${r.delta > 0 && r.type === 'month' ? '+' : r.delta < 0 ? '−' : ''}${fmt(Math.abs(r.delta))}</bdi></span>`;
    const stats = [['رأس المال', egp(b.capital)], ['أرباح على جنب', egp(b.retained)], ['ليه عندنا', egp(b.due)], ...(b.deferred ? [['مؤجل مع التحصيل', egp(b.deferred)]] : [])];
    const proofBtn = (r) => (r.cash ? ` <button type="button" class="btn-small ghost no-print iv-proofbtn" data-proofof="${r.id}">صورة التحويل</button>` : '');
    viewEl.innerHTML = `<div class="iv-page iv-statement">${headRow('كشف حساب: ' + hx(v.name), 'رجوع للمستثمرين')}
      <div class="iv-dates"><label>من <input type="date" id="iv-from" value="${from}"></label><label>إلى <input type="date" id="iv-to" value="${to}"></label></div>
      <div class="iv-stats iv-d">${stats.map(([t, x]) => `<div class="iv-card"><span class="iv-muted">${t}</span><strong>${x}</strong></div>`).join('')}</div>
      <section class="iv-card iv-m iv-lines">${row('رصيد أول المدة', egp(st.opening))}${st.rows.map(r => row(hx(r.text) + proofBtn(r), amount(r))).join('') || '<span class="iv-muted">مفيش حركات</span>'}</section>
      <div class="iv-d iv-card iv-tbl"><table><thead><tr>${['التاريخ', 'البيان', 'له', 'عليه', 'الرصيد'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr><td></td><td>رصيد أول المدة</td><td></td><td></td><td>${egp(st.opening)}</td></tr>${st.rows.map(r => `<tr>${[r.date, hx(r.text) + proofBtn(r), r.delta > 0 ? `<span class="iv-good">${egp(r.delta)}</span>` : '—', r.delta < 0 ? `<span class="iv-bad">${egp(-r.delta)}</span>` : '—', egp(r.balance)].map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <section class="iv-card iv-sum iv-m">${row('رأس المال', egp(b.capital))}${row('أرباح على جنب (ما سحبهاش)', egp(b.retained))}${b.deferred ? row('مؤجل مع التحصيل', egp(b.deferred)) : ''}${row('ليه عندنا', egp(b.due), 'iv-big')}</section>
      ${pending.length ? `<section class="iv-card no-print"><h3>طلبات مستنية الصرف</h3>${reqRows(pending)}</section>` : ''}
      <div class="iv-stbtns no-print">${btn('iv-print', 'طباعة / PDF', 'btn-primary iv-print')}${b.due > 0 ? btn('iv-wd', 'سحب') : ''}${b.retained > 0 && b.capital > 0 ? btn('iv-re', 'ضم لرأس المال') : ''}${btn('iv-dep', 'إيداع')}${b.deferred > 0 ? btn('iv-def', 'صرف من المؤجل') : ''}${b.capital > 0 ? btn('iv-exit', 'خروج المستثمر', 'btn-small ghost iv-danger') : ''}</div></div>`;
    viewEl.querySelector('[data-back]').onclick = renderList;
    viewEl.querySelectorAll('[data-proofof]').forEach(b => b.onclick = () => proof(b.dataset.proofof));
    bindRequests(s, pending, again);
    const on = (i, fn) => { const el = document.getElementById(i); if (el) el.onclick = fn; };
    on('iv-print', () => printSheet({ title: 'كشف حساب مستثمر: ' + v.name, sub: `من ${from} إلى ${to}`, sign: false }));
    for (const i of ['iv-from', 'iv-to']) document.getElementById(i).onchange = () => renderStatement(id, document.getElementById('iv-from').value, document.getElementById('iv-to').value);
    on('iv-dep', () => deposit(v, again));
    on('iv-wd', () => withdraw(s, v, b, again));
    on('iv-re', () => confirmBox('ضم لرأس المال', `<p>${egp(b.retained)} ج.م من أرباحه هتتضاف لرأس ماله من النهارده. مفيش فلوس بتتحرك.</p>`, 'تأكيد الضم',
      () => ctx.ops.investorMove({ investorId: id, type: 'reinvest', amount: b.retained, capitalDelta: b.retained, retainedDelta: -b.retained }), again));
    on('iv-exit', () => exit(s, v, b, again));
    on('iv-def', () => deferredPay(v, b, again));
  }

  async function deposit(v, done) {
    const acc = await accountFields('الفلوس دخلت فين');
    confirmBox('إيداع رأس مال: ' + hx(v.name), `<label>المبلغ (ج.م)<input data-amount type="number" min="0.01" step="0.01"></label>${acc}`, 'اعتماد الإيداع', async (m) => {
      const amount = piastres(m.querySelector('[data-amount]').value);
      if (!(amount > 0)) throw new Error('اكتب المبلغ');
      const move = account(m); await twoStep();
      await send({ investorId: v.id, type: 'deposit', amount, capitalDelta: amount, party: v.name, ...move });
    }, done);
  }

  async function withdraw(s, v, b, done, req = null) {
    const acc = await accountCard('الفلوس خارجة من'), min = s.cfg.minCapital || 0, total = totalCapital(s), last = s.months.at(-1);
    // لو الأرباح بالسالب (خسارة) فالمتاح من رأس المال بيقل بيها
    const freeProfit = Math.max(0, b.retained), freeCapital = Math.max(0, Math.min(b.capital - min, b.due));
    const months = req ? 0 : s.cfg.noticeMonths || 0;
    const notice = s.cfg.noticeMonths ? row('مهلة الصرف المتفق عليها', s.cfg.noticeMonths + ' شهر') : '';
    const source = req ? req.type : freeProfit > 0 ? 'payout' : 'withdraw';
    const m = page(`${headRow('سحب: ' + hx(v.name), 'رجوع لكشف الحساب')}<div class="iv-cols"><div class="iv-stack">
      <div class="iv-opts">${choice('iv-src', 'payout', 'من أرباحه', 'متاح ' + egp(freeProfit), source === 'payout')}${choice('iv-src', 'withdraw', 'من رأس ماله', 'متاح ' + egp(freeCapital), source === 'withdraw')}</div>
      <section class="iv-card">${inRow('المبلغ (ج.م)', '<input data-amount type="number" min="0.01" step="0.01">')}${row('تاريخ الطلب', req ? req.requestDate : todayStr())}${row('تاريخ الصرف', `<span data-due>${req ? req.dueDate : todayStr()}</span>`)}${notice}</section>
      ${months ? whenChoice(months) : ''}<div data-cash>${acc}</div></div><section class="iv-card" data-effect></section></div>`, 'مراجعة واعتماد السحب', async (m) => {
      const type = m.querySelector('[name="iv-src"]:checked').value, amount = piastres(m.querySelector('[data-amount]').value), max = type === 'payout' ? freeProfit : freeCapital;
      if (!(amount > 0)) throw new Error('اكتب المبلغ');
      if (amount > max) throw new Error(type === 'withdraw' && min ? `المتاح ${fmt(max)}. أقل رأس مال يفضل ${fmt(min)}، وأقل من كده يبقى «خروج المستثمر».` : `المتاح ${fmt(max)} بس`);
      if (months && m.querySelector('[name="iv-when"]:checked').value === 'later') {
        const dueDate = dueAfter(todayStr(), months);
        if (!await ask(`تسجيل طلب سحب ${fmt(amount)} ج.م لـ ${v.name}، الصرف ${dueDate}؟`)) return false;
        await ctx.ops.requestInvestor({ investorId: v.id, type, amount, dueDate });
        return true;
      }
      const move = account(m); await twoStep();
      if (!await ask(`صرف ${fmt(amount)} ج.م لـ ${v.name}؟`)) return false;
      await send({ investorId: v.id, type, amount, party: v.name, requestId: req?.id || '', ...move, ...(type === 'payout' ? { retainedDelta: -amount } : { capitalDelta: -amount }) });
    }, done, done);
    const arrow = (a, c) => `${a} <span aria-label="يبقى">←</span> ${c}`;
    const effect = () => {
      const typed = piastres(m.querySelector('[data-amount]').value), capital = m.querySelector('[name="iv-src"]:checked').value === 'withdraw';
      const amount = typed > 0 && typed <= (capital ? freeCapital : freeProfit) ? typed : 0;
      const cap = b.capital - (capital ? amount : 0), sum = total - (capital ? amount : 0);
      const share = (c, t) => (t > 0 ? c / t : 0);
      let body = row('رأس ماله', arrow(egp(b.capital), egp(cap))) + row('حصته من رأس المال', arrow(pct(Math.round(share(b.capital, total) * 10000)), pct(Math.round(share(cap, sum) * 10000))));
      if (last && last.profit) {
        const g0 = Math.round(last.profit * share(b.capital, total)), g1 = Math.round(last.profit * share(cap, sum));
        body += row(`نصيب فلوسه لو الربح ${egp(last.profit)}`, arrow(egp(g0), egp(g1))) + row(`ياخد منه (${pct(v.shareBps)})`, arrow(egp(Math.round(g0 * v.shareBps / 10000)), egp(Math.round(g1 * v.shareBps / 10000))));
      }
      if (!capital) body += row('أرباح على جنب', arrow(egp(b.retained), egp(b.retained - amount)));
      m.querySelector('[data-effect]').innerHTML = `<h3>هيحصل إيه بعد السحب</h3>${body}${min ? `<small class="iv-muted">أقل رأس مال يفضل: ${egp(min)}. أقل من كده يبقى خروج كامل.</small>` : ''}`;
    };
    if (req) { m.querySelector('[data-amount]').value = req.amount / 100; m.querySelectorAll('[name="iv-src"]').forEach(x => x.disabled = true); }
    m.querySelector('[data-amount]').oninput = effect; m.querySelectorAll('[name="iv-src"]').forEach(x => x.onchange = effect); effect();
    if (months) bindWhen(m, months, 'تسجيل طلب السحب', 'مراجعة واعتماد السحب');
  }

  // نسبة الربح لكل عقد من بنوده
  async function marginsFor(ids) {
    const out = new Map();
    await Promise.all([...new Set(ids)].map(async (id) => out.set(id, marginOf(await ctx.repo.lines(id)))));
    return out;
  }

  async function exit(s, v, b, done, req = null) {
    // اقتراح نصيبه من ربح لسه ما اتحصّلش: الربح الباقي على العقود × حصته × نسبته
    const contracts = (await ctx.repo.all('contracts')).filter(c => c.schemaVersion === 2 && c.status === 'active' && c.balance);
    const margins = await marginsFor(contracts.map(c => c.id));
    const pending = contracts.reduce((t, c) => t + (c.balance.principalDue || 0) * (margins.get(c.id) || 0) + (c.balance.interestDue || 0), 0);
    const total = totalCapital(s), suggested = total ? Math.max(0, Math.round(pending * b.capital / total * v.shareBps / 10000)) : 0;
    const acc = await accountCard('الفلوس خارجة من'), notice = s.cfg.noticeMonths, months = req ? 0 : notice || 0;
    const m = page(`${headRow('خروج: ' + hx(v.name), 'رجوع لكشف الحساب')}
      <section class="iv-card iv-info">${row('تاريخ الخروج', todayStr())}${row('رأس المال + أرباح على جنب', egp(b.due))}${inRow('نصيبه من ربح لسه ما اتحصّلش', `<input data-unc type="number" min="0" step="0.01" value="${suggested / 100}">`)}${notice ? row('مهلة الصرف', notice + ' شهر') : ''}</section>
      <h3 class="iv-title">تختار طريقة الخروج</h3><div class="iv-cols">
      <label class="iv-card iv-way"><input type="radio" name="iv-mode" value="later" checked><b>١. المحصّل دلوقتي والباقي بعدين</b><div data-later></div><small class="iv-muted">لو عميل ما دفعش، نصيبه من ربحه ما يتصرفش.</small></label>
      <label class="iv-card iv-way"><input type="radio" name="iv-mode" value="settle"><b>٢. تصفية مرة واحدة</b>${inRow('خصم على غير المحصّل %', `<input data-disc type="number" min="0" max="100" step="0.01" value="${(s.cfg.discountBps || 0) / 100}">`)}<div data-settle></div><small class="iv-muted">الشركة هي اللي بتشيل مخاطرة الأقساط اللي لسه.</small></label></div>
      ${months ? whenChoice(months) : ''}<div data-cash>${acc}</div><small class="iv-muted">لو الشهر الحالي لسه ما اتقفلش، نصيبه من ربح أيامه فيه يتضاف له وقت التقفيل.</small>`, 'مراجعة واعتماد الخروج', async (m) => {
      if (months && m.querySelector('[name="iv-when"]:checked').value === 'later') {
        const dueDate = dueAfter(todayStr(), months);
        if (!await ask(`تسجيل طلب خروج ${v.name}، الصرف ${dueDate}؟ المبلغ بيتحسب يوم الصرف.`)) return false;
        await ctx.ops.requestInvestor({ investorId: v.id, type: 'exit', dueDate });
        return true;
      }
      const p = plan(m, m.querySelector('[name="iv-mode"]:checked').value);
      if (!(p.pay > 0)) throw new Error('مفيش مستحق يتصرف له');
      const move = account(m); await twoStep();
      if (!await ask(`خروج ${v.name} وصرف ${fmt(p.pay)} ج.م؟ الخطوة دي ما بتتعدلش.`)) return false;
      await send({ investorId: v.id, type: 'exit', amount: p.pay, party: v.name, requestId: req?.id || '', ...move, capitalDelta: -b.capital, retainedDelta: -b.retained, deferredDelta: p.deferred, extra: p.extra });
    }, done, done);
    function plan(m, mode) {
      return exitPlan({ balance: b, uncollected: piastres(m.querySelector('[data-unc]').value), mode, discountBps: Math.round(Number(m.querySelector('[data-disc]').value || 0) * 100) });
    }
    const sum = () => {
      const a = plan(m, 'later'), c = plan(m, 'settle');
      m.querySelector('[data-later]').innerHTML = row('يتصرف دلوقتي', egp(a.pay)) + row('بعدين، مع التحصيل', 'لحد ' + egp(a.deferred));
      m.querySelector('[data-settle]').innerHTML = row('غير المحصّل بعد الخصم', egp(c.extra)) + row('الإجمالي', egp(c.pay), 'iv-big');
    };
    m.querySelectorAll('[data-unc],[data-disc]').forEach(el => el.oninput = sum); sum();
    if (months) bindWhen(m, months, 'تسجيل طلب الخروج', 'مراجعة واعتماد الخروج');
  }

  async function deferredPay(v, b, done) {
    const acc = await accountFields('الفلوس خارجة من');
    confirmBox('صرف من المؤجل: ' + hx(v.name), `<label>المبلغ (المؤجل ${fmt(b.deferred)})<input data-amount type="number" min="0.01" step="0.01"></label>${acc}`, 'اعتماد الصرف', async (m) => {
      const amount = piastres(m.querySelector('[data-amount]').value);
      if (!(amount > 0) || amount > b.deferred) throw new Error(`اكتب مبلغ لحد ${fmt(b.deferred)}`);
      const move = account(m); await twoStep();
      await send({ investorId: v.id, type: 'deferredPay', amount, party: v.name, ...move, deferredDelta: -amount });
    }, done);
  }

  async function closeMonth(s) {
    const first = s.moves.filter(x => x.capitalDelta > 0).map(x => x.date.slice(0, 7)).sort()[0];
    const closed = new Set(s.months.map(m => m.month)), open = [];
    if (first) for (let m = first; m < todayStr().slice(0, 7); m = nextMonth(m)) if (!closed.has(m)) open.push(m);
    if (!open.length) return tell('مفيش شهر خلص ولسه ما اتقفلش.');
    const [payments, contracts, salesReturns, cashSales, expenses] = await Promise.all(['payments', 'contracts', 'salesReturns', 'cashSales', 'expenses'].map(n => ctx.repo.all(n)));
    let calc, seq = 0;
    const m = confirmBox('تقفيل الشهر', `<label>الشهر<select data-month>${open.map(x => `<option>${x}</option>`).join('')}</select></label><div data-calc class="muted">جاري الحساب...</div>
      <label>ربح الشهر المعتمد (ج.م) — بالسالب لو خسارة<input data-profit type="number" step="0.01"></label><label>ملاحظة (لازمة لو غيرت المقترح)<input data-note maxlength="200"></label><div data-prev></div>`, 'اعتماد وتقفيل', async (m) => {
      const month = m.querySelector('[data-month]').value, note = m.querySelector('[data-note]').value.trim(), raw = m.querySelector('[data-profit]').value;
      if (!calc || calc.month !== month) throw new Error('استنى الحساب يخلص');
      if (raw === '') throw new Error('اكتب ربح الشهر');
      const profit = piastres(raw);
      if (profit !== calc.profit && note.length < 3) throw new Error('اكتب سبب تغيير الربح المقترح');
      const d = distributeMonth({ month, profit, investors: s.investors, moves: s.moves });
      if (!await ask(`تقفيل شهر ${month} على ${fmt(profit)} ج.م؟ مش هينفع يتعدل بعد كده.`)) return false;
      await ctx.ops.closeInvestorMonth(month, { profit, suggested: calc.profit, note, ownerTotal: d.ownerTotal, rows: d.rows });
    }, renderList);
    const preview = () => {
      const month = m.querySelector('[data-month]').value, raw = m.querySelector('[data-profit]').value, box = m.querySelector('[data-prev]');
      if (raw === '') { box.innerHTML = ''; return; }
      try {
        const d = distributeMonth({ month, profit: piastres(raw), investors: s.investors, moves: s.moves });
        box.innerHTML = table(['المستثمر', 'نصيب فلوسه', 'ياخد', 'ليك'], d.rows.map(r => [hx(r.name), egp(r.gross), egp(r.investorAmount), egp(r.ownerAmount)]), '') + `<p><b>ليك من الشهر: ${egp(d.ownerTotal)} ج.م</b></p>`;
      } catch (e) { box.innerHTML = `<small class="ferr">${e.message}</small>`; }
    };
    const compute = async () => {
      const month = m.querySelector('[data-month]').value, mine = ++seq;
      calc = null; m.querySelector('[data-calc]').textContent = 'جاري الحساب...';
      const ids = [...payments, ...salesReturns].filter(p => (p.date || '').startsWith(month) && p.contractId).map(p => p.contractId)
        .concat(contracts.filter(c => (c.saleDate || '').startsWith(month) && c.downAdvance).map(c => c.id));
      const r = monthProfit({ month, payments, contracts, margins: await marginsFor(ids), salesReturns, cashSales, expenses, reversedIds: s.reversedIds, moves: s.moves });
      if (mine !== seq) return;
      calc = { ...r, month };
      m.querySelector('[data-calc]').innerHTML = lines([['ربح الأقساط المحصّلة (والغرامات)', egp(r.installments)], ['ربح البيع الكاش', egp(r.cash)], ['ناقص المصروفات', egp(r.expenses)], ...(r.early ? [['ناقص اللي اتصرف مقدم لمستثمرين خرجوا', egp(r.early)]] : []), ['الربح المقترح', egp(r.profit)]])
        + (r.unknown ? `<small class="ferr">${r.unknown} عقد تكلفته مش معروفة، فربح أصل السعر بتاعه مش محسوب. راجع الرقم.</small>` : '')
        + '<small>المقترح من غير إهلاك الأصول. راجعه قبل الاعتماد.</small>';
      m.querySelector('[data-profit]').value = r.profit / 100;
      preview();
    };
    m.querySelector('[data-month]').onchange = compute;
    m.querySelector('[data-profit]').oninput = preview;
    await compute();
  }

  return { renderList };
}
