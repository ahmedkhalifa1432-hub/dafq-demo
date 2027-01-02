// الأصول الثابتة: صفحة واحدة، إضافة كاش أو آجل، تفاصيل، بيع أو استغناء
import { validateAsset, monthlyDepreciation, accumulatedDepreciation } from './fixed-assets.js?v=05df65c7b266';

export function createAssets(ctx) {
  const { viewEl, popup, fmt, hx, todayStr, session } = ctx;
  const money = (v) => fmt(v).replace(/\.00$/, '');
  const monthName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cents = (id, root) => Math.round(Number(root.querySelector(id).value || 0) * 100);
  const say = (err, fallback) => (err.constructor.name === 'OpError' || /اسم|أكبر|العمر|تاريخ|أقل|اختار|اكتب/.test(err.message) ? err.message : fallback);

  async function render() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const today = todayStr();
    const [assets, reversed, disposals, pc] = await Promise.all([ctx.repo.all('fixedAssets'), ctx.reversedIds(), ctx.repo.all('assetDisposals').catch(() => []), ctx.loadPurchasing()]);
    const supplier = new Map(pc.suppliers.map((s) => [s.id, s.name]));
    const gone = new Map(disposals.map((d) => [d.id, d]));
    const list = assets.map((a) => {
      const out = gone.get(a.id);
      const dep = accumulatedDepreciation(a, out ? out.date : today);
      const allocated = (pc.allPayments || pc.payments || []).filter((p) => !p.reversal).reduce((s, p) => s + (p.allocations?.[a.id] || 0), 0);
      return { ...a, dep, out, undone: reversed.has(a.id), owed: a.supplierId ? Math.max(0, a.cost - (a.paidNow || 0) - allocated) : 0 };
    }).sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
    const live = list.filter((a) => !a.undone && !a.out);
    const sum = (f) => live.reduce((s, a) => s + f(a), 0);
    const perMonth = sum((a) => (a.dep.fullyDepreciated ? 0 : monthlyDepreciation(a).perMonth));
    const state = (a) => (a.undone ? '<span class="mx-st">اتعكس</span>' : a.out ? `<span class="mx-st">${a.out.price ? 'اتباع' : 'استغنينا عنه'} ${a.out.date}</span>` : a.owed ? `<span class="mx-st bad">عليك للمورد ${money(a.owed)}</span>` : '');

    viewEl.innerHTML = `
      <div class="mx-top fa-top"><h2>الأصول الثابتة</h2></div>
      <div class="fa-sums"><div><span>التكلفة</span><b>${money(sum((a) => a.cost))}</b></div><div><span>الإهلاك</span><b class="mx-red">${money(sum((a) => a.dep.accumulated))}</b></div><div><span>قيمتها دلوقتي</span><b class="mx-green">${money(sum((a) => a.dep.netBook))}</b></div></div>
      <p class="muted">بينقص من قيمتها ${money(perMonth)} ج.م كل شهر</p>
      ${session.isAdmin ? '<button type="button" class="mx-btn p fa-add" id="fa-add">+ أصل</button>' : ''}
      <div class="fa-list">${list.length ? list.map((a) => `<button type="button" class="mx-card fa-card ${a.undone || a.out ? 'off' : ''}" data-asset="${a.id}">
          <span class="fa-h"><b>${hx(a.name)}</b><b>${a.undone || a.out ? '—' : money(a.dep.netBook)}</b></span>
          <small>${monthName(a.purchaseDate)} · ${money(a.cost)}</small>
          <span class="mx-bar"><i style="width:${a.undone ? 0 : Math.round((a.dep.accumulated / a.cost) * 100)}%"></i></span>
          <small>${a.undone ? '' : `اتهلك ${money(a.dep.accumulated)}`}</small>${state(a)}</button>`).join('') : '<div class="empty">مفيش أصول</div>'}</div>`;
    const add = viewEl.querySelector('#fa-add');
    if (add) add.onclick = () => addForm(pc.suppliers.filter((s) => s.active !== false));
    viewEl.querySelectorAll('[data-asset]').forEach((b) => b.onclick = () => details(list.find((a) => a.id === b.dataset.asset), supplier));
  }

  async function addForm(suppliers) {
    const accounts = await ctx.cashAccounts();
    const f = (id, label, attr) => `<label>${label}<input id="${id}" ${attr}></label>`;
    const m = popup('أصل جديد', `<div class="fu-texts">
      ${f('fa-name', 'اسم الأصل', 'placeholder="مثال: تكييف المحل"')}${f('fa-cost', 'التكلفة (ج.م)', 'type="number" min="0" step="0.01"')}${f('fa-date', 'تاريخ الشراء', `type="date" value="${todayStr()}" max="${todayStr()}"`)}
      <div class="mx-grid2">${f('fa-years', 'هيخدم كام سنة', 'type="number" min="1" max="50" value="5"')}${f('fa-salvage', 'قيمته في الآخر', 'type="number" min="0" step="0.01" value="0"')}</div>
      <label>الدفع</label><div class="mx-grid2"><button type="button" class="mx-btn p" data-pay="cash">كاش</button><button type="button" class="mx-btn" data-pay="credit">آجل / جزء</button></div>
      <div class="fu-texts" id="fa-credit" hidden><label>المورد<select id="fa-supplier"><option value="">اختار المورد</option>${suppliers.map((s) => `<option value="${s.id}">${hx(s.name)}</option>`).join('')}</select></label>${f('fa-paid', 'المدفوع دلوقتي', 'type="number" min="0" step="0.01" value="0"')}</div>
      <label>من خزنة<select id="fa-acc">${ctx.accountOptions(accounts)}</select></label>
      <button type="button" class="mx-btn p" id="fa-save">حفظ الأصل</button><small class="muted" id="fa-msg"></small></div>`);
    let credit = false;
    m.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => {
      credit = b.dataset.pay === 'credit';
      m.querySelectorAll('[data-pay]').forEach((x) => x.classList.toggle('p', x === b));
      m.querySelector('#fa-credit').hidden = !credit;
    });
    m.querySelector('#fa-save').onclick = async (e) => {
      const msg = m.querySelector('#fa-msg'), v = (id) => m.querySelector(id).value;
      try {
        if (v('#fa-date') > todayStr()) throw new Error('تاريخ الشراء غير صحيح');
        const a = validateAsset({ name: v('#fa-name'), cost: cents('#fa-cost', m), usefulYears: Number(v('#fa-years')), salvage: cents('#fa-salvage', m), purchaseDate: v('#fa-date') });
        const supplierId = credit ? v('#fa-supplier') : '', paidNow = credit ? cents('#fa-paid', m) : a.cost;
        if (credit && !supplierId) throw new Error('اختار المورد عشان تسجل آجل');
        e.target.disabled = true;
        await ctx.ops.addAsset(a, { supplierId, accountId: v('#fa-acc'), paidNow });
        m.remove(); render();
      } catch (err) { e.target.disabled = false; msg.textContent = say(err, 'مش قادر أحفظ الأصل دلوقتي'); }
    };
  }

  function details(a, supplier) {
    const kv = (k, v, cls = '') => `<div class="mx-ln"><span>${k}</span><b class="${cls}">${v}</b></div>`;
    const active = !a.undone && !a.out;
    const canReverse = active && a.opId && a.purchaseDate.slice(0, 7) >= todayStr().slice(0, 7);
    const m = popup(hx(a.name), `<div class="fu-texts">
      <div class="mx-card mx-rows">${kv('تاريخ الشراء', longDate(a.purchaseDate))}${kv('التكلفة', money(a.cost))}${kv('العمر', `${a.usefulYears} سنين`)}${kv('إهلاك الشهر', money(monthlyDepreciation(a).perMonth))}
        ${a.undone ? kv('الحالة', 'اتعكس') : kv('اتهلك لحد دلوقتي', money(a.dep.accumulated), 'mx-red') + kv(a.out ? 'قيمته وقت الخروج' : 'قيمتها دلوقتي', money(a.dep.netBook), 'mx-green')}
        ${a.out ? kv(a.out.price ? 'اتباع بـ' : 'استغنينا عنه', a.out.price ? money(a.out.price) : a.out.date) + kv('السبب', hx(a.out.reason)) : ''}</div>
      ${a.supplierId ? `<div class="mx-card mx-rows">${kv('المورد', hx(supplier.get(a.supplierId) || '—'))}${kv('المدفوع', money(a.cost - a.owed))}${kv('الباقي عليك', money(a.owed), 'mx-red')}</div>` : ''}
      ${session.isAdmin && active ? '<button type="button" class="mx-btn p" data-dispose>بيع / استغناء</button>' : ''}
      ${session.isAdmin ? '<button type="button" class="mx-btn" data-rename>تعديل الاسم</button>' : ''}
      ${session.isAdmin && canReverse ? `<button type="button" class="mx-btn r" data-asset-back="${a.id}">عكس الشراء</button>` : ''}</div>`);
    const on = (s, f) => { const b = m.querySelector(s); if (b) b.onclick = () => { m.remove(); f(); }; };
    on('[data-dispose]', () => dispose(a));
    on('[data-rename]', () => rename(a));
    on('[data-asset-back]', () => ctx.askReverse(`شراء ${hx(a.name)} · ${fmt(a.cost)} ج.م`, 'المدفوع بيرجع لنفس الخزنة، والآجل بيتشال من حساب المورد.', (why) => ctx.ops.reverseAsset(a.id, why), render));
  }

  function rename(a) {
    const m = popup('تعديل الاسم', `<div class="fu-texts"><label>اسم الأصل<input id="fa-new" maxlength="100" value="${hx(a.name)}"></label><button type="button" class="mx-btn p" id="fa-ren">حفظ</button><small class="muted" id="fa-msg"></small></div>`);
    m.querySelector('#fa-ren').onclick = async () => {
      try { await ctx.ops.renameAsset(a.id, m.querySelector('#fa-new').value); m.remove(); render(); }
      catch (err) { m.querySelector('#fa-msg').textContent = say(err, 'مقدرتش أحفظ'); }
    };
  }

  async function dispose(a) {
    const accounts = await ctx.cashAccounts();
    const net = a.dep.netBook;
    const m = popup(hx(a.name), `<div class="fu-texts">
      <div class="mx-grid2"><button type="button" class="mx-btn p" data-kind="sale">بعته</button><button type="button" class="mx-btn" data-kind="scrap">اتلف / استغنيت</button></div>
      <div class="fu-texts" id="fa-sale"><label>بعته بكام<input id="fa-price" type="number" min="0" step="0.01"></label><label>الفلوس تدخل<select id="fa-to">${ctx.accountOptions(accounts)}</select></label></div>
      <label>السبب<input id="fa-why" maxlength="300"></label>
      <div class="mx-card mx-rows" id="fa-calc"></div>
      <button type="button" class="mx-btn p" id="fa-go">تأكيد البيع</button>
      <small class="muted">الإهلاك بيقف من النهارده، والأصل بيفضل في السجل. العملية دي مش بتتعكس.</small><small class="muted" id="fa-msg"></small></div>`);
    let sale = true;
    const price = () => (sale ? cents('#fa-price', m) : 0);
    const calc = () => {
      const d = price() - net;
      m.querySelector('#fa-calc').innerHTML = `<div class="mx-ln"><span>قيمته دلوقتي</span><b>${money(net)}</b></div><div class="mx-ln"><span>سعر البيع</span><b>${money(price())}</b></div>
        <div class="mx-ln"><span>${d < 0 ? 'خسارة' : 'مكسب'}</span><b class="${d < 0 ? 'mx-red' : 'mx-green'}">${money(Math.abs(d))}</b></div>`;
    };
    m.querySelectorAll('[data-kind]').forEach((b) => b.onclick = () => {
      sale = b.dataset.kind === 'sale';
      m.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('p', x === b));
      m.querySelector('#fa-sale').hidden = !sale;
      m.querySelector('#fa-go').textContent = sale ? 'تأكيد البيع' : 'تأكيد الاستغناء';
      calc();
    });
    m.querySelector('#fa-price').oninput = calc;
    calc();
    m.querySelector('#fa-go').onclick = async (e) => {
      const msg = m.querySelector('#fa-msg');
      if (sale && !(price() > 0)) { msg.textContent = 'اكتب سعر البيع'; return; }
      e.target.disabled = true;
      try { await ctx.ops.disposeAsset(a.id, { price: price(), accountId: sale ? m.querySelector('#fa-to').value : '', reason: m.querySelector('#fa-why').value }); m.remove(); render(); }
      catch (err) { e.target.disabled = false; msg.textContent = say(err, 'مقدرتش أسجل'); }
    };
  }

  return { render };
}
