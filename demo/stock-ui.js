// المخازن والمخزون: المخازن، الرصيد الافتتاحي، الصرف، المطابقة، التسويات، الجرد، التحويل، قفل المخزن، تتبع القطع
import { balance, parseSerials, serialState, eventTime } from './stock.js?v=629393f61049';
import { assertStockOpen } from './stock-control.js?v=629393f61049';
import { pageHead } from './page-head.js?v=629393f61049';
import { short, dm, dmy, sum, norm, piastres, chips, onChips, kpis, empty, both, findBox, finder as find, printTable } from './ui-kit.js?v=629393f61049';

export function createStock(ctx) {
  const { viewEl, fmt, hx, todayStr, repo, ops, popup, session } = ctx;
  const readAll = async (n) => { try { return (await repo.snap(n)).docs.map((d) => ({ id: d.id, ...d.data() })); } catch { return []; } };
  const here = (key) => document.body.dataset.page === key;
  const boss = () => session.isAdmin;
  const money = (v) => fmt(v).replace(/\.00$/, '');
  const msgOf = (err, fallback) => (err.constructor.name === 'OpError' || String(err.message).includes('متوقف') ? err.message : fallback);
  const loading = () => { viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>'; };
  const guard = async (kind = 'movement') => { const s = await repo.doc('settings', 'main'); assertStockOpen(s.exists() ? s.data() : {}, kind); };

  const icon = (p) => `<i class="st-ico">${p?.trackSerial ? '📱' : '📦'}</i>`;
  const item = (p, extra = '') => `<span class="fx-move">${icon(p)}<span class="fx-who"><b>${hx(p?.name || 'صنف')}</b>${extra}</span></span>`;
  const doc = printTable(ctx.printDoc);
  const finder = (root, products, onPick) => find(root, products, onPick, hx);

  async function load(extra = []) {
    const [ctxStock, balances, users, ...rest] = await Promise.all([ctx.loadStock(), readAll('stockBalances'), readAll('users'), ...extra.map(readAll)]);
    const bal = new Map(balances.map((b) => [b.id, b]));
    const pById = new Map(ctxStock.products.map((p) => [p.id, p])), wById = new Map(ctxStock.warehouses.map((w) => [w.id, w]));
    const who = new Map(users.map((u) => [u.id, u.name || u.email || 'موظف']));
    const qty = (w, p) => balance(ctxStock.movements, p, w);
    // متوسط تكلفة القطعة في المخزن (للمدير)
    const avg = (w, p) => { const b = bal.get(`${w}_${p}`); return b?.qty > 0 ? Math.round(b.value / b.qty) : 0; };
    const value = (w, p) => bal.get(`${w}_${p}`)?.value || 0;
    // أحداث العمليات فيها serialId بس (صنف_سيريال)
    ctxStock.serialEvents = ctxStock.serialEvents.map((e) => ({ ...e, serial: e.serial || String(e.serialId || '').slice(String(e.productId).length + 1) }))
      .sort((x, y) => eventTime(x.at) - eventTime(y.at) || String(x.at).localeCompare(String(y.at)));
    return { ...ctxStock, users, balances, bal, pById, wById, who, qty, avg, value, rest };
  }
  // السيريالات: آخر حالة لكل قطعة
  const serialsOf = (events) => {
    const map = new Map();
    for (const e of [...events].sort((a, b) => eventTime(a.at) - eventTime(b.at) || String(a.at).localeCompare(String(b.at)))) map.set(`${e.productId}_${e.serial}`, e);
    return [...map.values()];
  };

  // ===== المخازن =====
  let whFilter = '', whQ = '';
  async function warehouses() {
    loading();
    const d = await load();
    if (!here('stock.warehouses')) return;
    const reps = d.users.filter((u) => u.role !== 'admin' && u.active !== false);
    const rows = [];
    for (const p of d.products) for (const w of d.warehouses) { const q = d.qty(w.id, p.id); if (q !== 0) rows.push({ p, w, q }); }
    const low = rows.filter((r) => r.p.minStock > 0 && r.q <= r.p.minStock);
    const stat = (w) => { const mine = rows.filter((r) => r.w.id === w.id); return { kinds: mine.length, pieces: sum(mine, (r) => r.q), value: sum(mine, (r) => d.value(w.id, r.p.id)) }; };
    const vans = d.warehouses.filter((w) => w.repId).length;
    if (whFilter && whFilter !== 'low' && !d.wById.has(whFilter)) whFilter = '';
    viewEl.innerHTML = pageHead('المخازن', 'أضف المخازن وتابع أرصدتها.', '<button class="btn-primary" type="button" id="wh-new">+ مخزن جديد</button>')
      + kpis([['المخازن', d.warehouses.length, '#3b82f6', vans ? `منهم عربية مندوب: ${vans}` : ''], ['القطع في المخازن', sum(rows, (r) => r.q), '#22c55e', `${new Set(rows.map((r) => r.p.id)).size} صنف`],
        ...(boss() ? [['قيمة البضاعة بالتكلفة', money(sum(d.balances, (b) => b.value || 0)), '#f59e0b', 'بتظهر للمدير بس']] : [])])
      + (d.warehouses.length ? `<div class="st-cards">${d.warehouses.map((w) => { const s = stat(w), rep = w.repId ? `المندوب: ${hx(d.who.get(w.repId) || 'موظف')}` : 'مخزن عادي';
        return `<section class="dpanel st-wh ${whFilter === w.id ? 'on' : ''}" data-wh="${w.id}"><header><i class="st-ico">${w.repId ? '🚚' : '🏠'}</i><span><b>${hx(w.name)}</b><small>${rep}</small></span><span class="cbadge ${w.active === false ? 'mute' : 'ok'}">${w.active === false ? 'موقوف' : 'نشط'}</span></header>
          <div class="st-mini"><div><small>أصناف</small><b>${s.kinds}</b></div><div><small>قطع</small><b>${s.pieces}</b></div>${boss() ? `<div><small>القيمة</small><b>${money(s.value)}</b></div>` : ''}</div>
          <div class="st-acts"><button type="button" class="btn-small ghost" data-move="${w.id}">تحويل</button><button type="button" class="btn-small ghost" data-cnt="${w.id}">جرد</button><button type="button" class="btn-small ghost" data-edit-wh="${w.id}">تعديل</button>
          <details class="fx-more"><summary aria-label="المزيد">⋯</summary><div><button type="button" class="btn-small ghost" data-m="power" data-id="${w.id}">${w.active === false ? 'تشغيل المخزن' : 'إيقاف المخزن'}</button><button type="button" class="btn-small ghost ca-del" data-m="del" data-id="${w.id}">حذف</button></div></details></div></section>`; }).join('')}</div>`
        : empty('مفيش مخازن بعد', 'ضيف أول مخزن عشان تسجل بضاعتك.'))
      + `<h3 class="sec">الأرصدة الحالية</h3><div class="fx-filters"><input id="wh-q" type="search" placeholder="🔍 دوّر باسم الصنف أو الكود" value="${hx(whQ)}" aria-label="بحث"></div>
        <div class="fx-chiprow">${chips('wh', [['', 'كل المخازن'], ...d.warehouses.map((w) => [w.id, hx(w.name)]), ['low', `قرّب يخلص · ${low.length}`]], whFilter)}</div><div id="wh-body"></div>`;
    const draw = () => {
      const q = norm(whQ);
      const list = (whFilter === 'low' ? low : rows.filter((r) => !whFilter || r.w.id === whFilter)).filter((r) => !q || norm(`${r.p.name} ${r.p.sku} ${r.p.barcode}`).includes(q));
      const badge = (r) => (r.p.minStock > 0 && r.q <= r.p.minStock ? '<span class="cbadge warn">قرّب يخلص</span>' : '<span class="cbadge ok">متوفر</span>');
      document.getElementById('wh-body').innerHTML = !list.length ? empty('مفيش أرصدة', 'ابدأ بالرصيد الافتتاحي أو فاتورة شراء.')
        : both(['الصنف', 'المخزن', 'الرصيد', ...(boss() ? ['القيمة بالتكلفة'] : []), 'التنبيه'],
          list.map((r) => ({ r, cells: [item(r.p), hx(r.w.name), `<b>${r.q}</b> ${hx(r.p.unit || '')}`, ...(boss() ? [money(d.value(r.w.id, r.p.id))] : []), badge(r)] })),
          ({ r }) => `<span class="fx-top">${item(r.p, `<small>${hx(r.w.name)}</small>`)}${badge(r)}</span><span class="fx-sub"><span><b>${r.q}</b> ${hx(r.p.unit || '')}</span>${boss() ? `<span>القيمة ${money(d.value(r.w.id, r.p.id))}</span>` : ''}</span>`);
    };
    const pickWh = (v) => { whFilter = v; viewEl.querySelectorAll('[data-chips="wh"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); viewEl.querySelectorAll('[data-wh]').forEach((c) => c.classList.toggle('on', c.dataset.wh === v)); draw(); };
    onChips(viewEl, 'wh', pickWh);
    viewEl.querySelectorAll('[data-wh]').forEach((c) => c.onclick = (e) => { if (!e.target.closest('button, details')) pickWh(whFilter === c.dataset.wh ? '' : c.dataset.wh); });
    document.getElementById('wh-q').oninput = (e) => { whQ = e.target.value.trim(); draw(); };
    viewEl.querySelectorAll('[data-move]').forEach((b) => b.onclick = () => { move.from = b.dataset.move; ctx.open('stock.transfers'); });
    viewEl.querySelectorAll('[data-cnt]').forEach((b) => b.onclick = () => { counting.warehouse = b.dataset.cnt; ctx.open('stock.count'); });
    viewEl.querySelectorAll('[data-edit-wh]').forEach((b) => b.onclick = () => warehouseForm(reps, d.wById.get(b.dataset.editWh)));
    document.getElementById('wh-new').onclick = () => warehouseForm(reps);
    ctx.bindMasters('warehouses', d.warehouses, warehouses, () => {});
    draw();
  }

  function warehouseForm(reps, w = null) {
    const kind = w?.repId ? 'van' : 'normal';
    const m = popup(w ? 'تعديل مخزن' : 'مخزن جديد', `<label>اسم المخزن<input data-f="name" maxlength="80" placeholder="مثلاً: مخزن الفرع" value="${hx(w?.name || '')}"></label>
      <div class="fx-lbl">النوع${chips('kind', [['normal', 'مخزن عادي'], ['van', 'عربية مندوب']], kind)}</div>
      <label data-rep ${kind === 'van' ? '' : 'hidden'}>المندوب<select data-f="rep">${reps.map((u) => `<option value="${u.id}" ${w?.repId === u.id ? 'selected' : ''}>${hx(u.name || u.email || 'موظف')}</option>`).join('')}</select><small class="muted">القايمة فيها الموظفين النشطين</small></label>
      <small class="ferr" data-msg></small><div class="fx-acts"><button type="button" class="btn-primary" data-ok>حفظ المخزن</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>`);
    let type = kind;
    onChips(m, 'kind', (v) => { type = v; m.querySelector('[data-rep]').hidden = v !== 'van'; });
    m.querySelector('[data-cancel]').onclick = () => m.remove();
    m.querySelector('[data-ok]').onclick = async (e) => {
      const name = m.querySelector('[data-f="name"]').value.trim(), repId = type === 'van' ? m.querySelector('[data-f="rep"]').value : '', msg = m.querySelector('[data-msg]');
      if (name.length < 2) { msg.textContent = 'اكتب اسم المخزن'; return; }
      if (type === 'van' && !repId) { msg.textContent = 'اختار المندوب'; return; }
      e.target.disabled = true;
      try { await (w ? ops.saveMaster('warehouses', w.id, { name, repId }) : ops.addWarehouse(name, repId)); m.remove(); warehouses(); }
      catch (err) { e.target.disabled = false; msg.textContent = msgOf(err, 'مش قادر أحفظ دلوقتي'); }
    };
  }

  // نافذة سيريالات: سطر لكل جهاز
  function serialPopup(title, label, current, count, done) {
    const m = popup(title, `<label>${label}<textarea data-sn rows="4">${hx(current.join('\n'))}</textarea></label><small class="ferr" data-msg></small>
      <div class="fx-acts"><button type="button" class="btn-primary" data-ok>تمام</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>`);
    m.querySelector('[data-cancel]').onclick = () => m.remove();
    m.querySelector('[data-ok]').onclick = () => {
      const list = parseSerials(m.querySelector('[data-sn]').value);
      if (list.length !== count) { m.querySelector('[data-msg]').textContent = `لازم تكتب ${count} سيريال، ومكتوب ${list.length}`; return; }
      m.remove(); done(list);
    };
  }
  // ===== الرصيد الافتتاحي =====
  const opening = { warehouse: '', rows: [] };
  async function openingPage() {
    loading();
    const d = await load();
    if (!here('stock.openingBalances')) return;
    const usable = d.warehouses.filter((w) => w.active !== false), products = d.products.filter((p) => p.active !== false);
    if (!usable.some((w) => w.id === opening.warehouse)) opening.warehouse = usable[0]?.id || '';
    opening.rows = opening.rows.filter((r) => d.pById.has(r.product));
    const log = d.movements.filter((x) => x.type === 'opening').sort((a, b) => (b.date || '').localeCompare(a.date || '') || eventTime(b.at) - eventTime(a.at));
    viewEl.innerHTML = pageHead('رصيد افتتاحي', 'سجّل رصيد أول المدة لأصنافك مرة واحدة.')
      + (usable.length ? `<section class="dpanel st-form"><label>المخزن<select id="op-wh">${usable.map((w) => `<option value="${w.id}" ${w.id === opening.warehouse ? 'selected' : ''}>${hx(w.name)}</option>`).join('')}</select></label>
          ${findBox('ضيف أصناف', 'دوّر بالاسم أو الكود أو الباركود')}<div id="op-rows"></div></section>`
        : empty('مفيش مخازن', 'ضيف مخزن الأول.', '<button type="button" class="btn-primary" data-go-wh>+ مخزن جديد</button>'))
      + (log.length ? `<h3 class="sec">سجل الأرصدة الافتتاحية</h3>` + both(['التاريخ', 'الصنف', 'المخزن', 'الكمية', 'تكلفة الوحدة', 'الإجمالي'],
        log.map((x) => ({ x, cells: [dm(x.date), item(d.pById.get(x.productId)), hx(d.wById.get(x.warehouseId)?.name || '—'), `<b>${x.qty}</b>`, money(Math.round(x.valueDelta / (x.delta || 1))), money(x.valueDelta)] })),
        ({ x }) => `<span class="fx-top">${item(d.pById.get(x.productId), `<small>${hx(d.wById.get(x.warehouseId)?.name || '—')} · ${dm(x.date)}</small>`)}<b>${money(x.valueDelta)}</b></span><span class="fx-sub"><span>الكمية ${x.qty}</span><span>تكلفة الوحدة ${money(Math.round(x.valueDelta / (x.delta || 1)))}</span></span>`) : '');
    viewEl.querySelector('[data-go-wh]')?.addEventListener('click', () => ctx.open('stock.warehouses'));
    const draw = () => {
      const host = document.getElementById('op-rows'); if (!host) return;
      const rows = opening.rows, total = sum(rows, (r) => piastres(r.cost) * (Number(r.qty) || 0));
      const now = (r) => d.qty(opening.warehouse, r.product);
      const serialLink = (r, i) => (d.pById.get(r.product)?.trackSerial ? `<button type="button" class="rp-link" data-serials="${i}">اكتب السيريالات (${r.serials.length} من ${Number(r.qty) || 0})</button>` : '');
      const inQty = (r, i) => `<input type="number" min="1" step="1" inputmode="numeric" data-qty="${i}" value="${r.qty}" aria-label="الكمية الجديدة">`;
      const inCost = (r, i) => `<input type="number" min="0" step="0.01" inputmode="decimal" data-cost-in="${i}" value="${r.cost}" aria-label="تكلفة الوحدة">`;
      const line = (r) => `<b data-total>${money(piastres(r.cost) * (Number(r.qty) || 0))}</b>`;
      const after = (r) => `<b>${now(r)}</b><br><small class="st-warn" data-after>هيبقى ${now(r) + (Number(r.qty) || 0)}</small>`;
      const del = (i) => `<button type="button" class="st-x" data-del="${i}" aria-label="شيل الصنف">✕</button>`;
      host.innerHTML = !rows.length ? '<p class="muted">دوّر على صنف عشان تضيفه للقايمة.</p>'
        : both(['الصنف', 'الرصيد الحالي', 'الكمية الجديدة', 'تكلفة الوحدة', 'الإجمالي', ''],
          rows.map((r, i) => ({ r, i, attr: ` data-line="${i}"`, cells: [item(d.pById.get(r.product), serialLink(r, i)), after(r), inQty(r, i), inCost(r, i), line(r), del(i)] })),
          ({ r, i }) => `<span class="fx-top">${item(d.pById.get(r.product), serialLink(r, i))}${del(i)}</span><span class="fx-sub"><span>الرصيد الحالي ${now(r)}</span><span class="st-warn" data-after>هيبقى ${now(r) + (Number(r.qty) || 0)}</span></span>
            <span class="st-two"><label>الكمية الجديدة${inQty(r, i)}</label><label>تكلفة الوحدة${inCost(r, i)}</label></span><span class="fx-sub"><span>الإجمالي</span>${line(r)}</span>`)
        + (rows.some((r) => now(r) > 0) ? '<small class="st-warn">⚠ فيه أصناف عليها رصيد بالفعل. الكمية الجديدة هتتزود عليه، ولو عايز تصحّح الرصيد استخدم الجرد.</small>' : '')
        + `<div class="st-bar"><span><small>${rows.length} صنف · ${sum(rows, (r) => Number(r.qty) || 0)} قطعة</small><b id="op-total">${money(total)} ج.م</b></span><button type="button" class="btn-primary" id="op-save">حفظ الكل</button></div><small class="ferr" id="s-msg"></small>`;
      const refresh = (i) => {
        const r = rows[i];
        host.querySelectorAll(`[data-line="${i}"]`).forEach((el) => {
          el.querySelectorAll('[data-total]').forEach((x) => x.textContent = money(piastres(r.cost) * (Number(r.qty) || 0)));
          el.querySelectorAll('[data-after]').forEach((x) => x.textContent = `هيبقى ${now(r) + (Number(r.qty) || 0)}`);
          el.querySelectorAll('[data-serials]').forEach((x) => x.textContent = `اكتب السيريالات (${r.serials.length} من ${Number(r.qty) || 0})`);
        });
        document.getElementById('op-total').textContent = `${money(sum(rows, (x) => piastres(x.cost) * (Number(x.qty) || 0)))} ج.م`;
      };
      // النسختين (جدول وكارت) بيتحدثوا مع بعض
      const bind = (sel, key, attr) => host.querySelectorAll(sel).forEach((el) => el.oninput = () => { const i = el.dataset[attr]; rows[i][key] = el.value; host.querySelectorAll(sel).forEach((o) => { if (o !== el && o.dataset[attr] === i) o.value = el.value; }); refresh(i); });
      bind('[data-qty]', 'qty', 'qty'); bind('[data-cost-in]', 'cost', 'costIn');
      host.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { rows.splice(b.dataset.del, 1); draw(); });
      host.querySelectorAll('[data-serials]').forEach((b) => b.onclick = () => {
        const r = rows[b.dataset.serials], n = Number(r.qty) || 0;
        serialPopup(`سيريالات ${hx(d.pById.get(r.product).name)} · ${n}`, 'سطر لكل جهاز', r.serials, n, (list) => { r.serials = list; draw(); });
      });
      const save = document.getElementById('op-save');
      if (save) save.onclick = async () => {
        const msg = document.getElementById('s-msg');
        for (const r of rows) {
          const p = d.pById.get(r.product), q = Number(r.qty);
          if (!Number.isInteger(q) || q < 1) { msg.textContent = `اكتب كمية صحيحة لـ«${p.name}»`; return; }
          if (r.cost === '') { msg.textContent = `اكتب تكلفة الوحدة لـ«${p.name}»`; return; }
          if (p.trackSerial && r.serials.length !== q) { msg.textContent = `اكتب ${q} سيريال لـ«${p.name}»`; return; }
        }
        save.disabled = true; msg.textContent = 'جاري الحفظ...';
        const saved = [];
        try {
          await guard();
          // كل صنف (وكل سيريال) عملية مستقلة: اللي اتحفظ بيتشال من القايمة
          while (rows.length) {
            const r = rows[0], p = d.pById.get(r.product), cost = piastres(r.cost);
            if (p.trackSerial) {
              while (r.serials.length) {
                await ops.changeStock('stockOpening', { productId: p.id, warehouseId: opening.warehouse, delta: 1, unitCost: cost, serial: r.serials[0] });
                r.serials.shift(); r.qty = r.serials.length;
              }
            } else await ops.changeStock('stockOpening', { productId: p.id, warehouseId: opening.warehouse, delta: Number(r.qty), unitCost: cost, serial: '' });
            saved.push(p.name); rows.shift();
          }
          await openingPage();
          document.getElementById('op-rows')?.insertAdjacentHTML('afterbegin', `<p class="cbadge ok">اتحفظ ${saved.length} صنف ✓</p>`);
        } catch (err) {
          const text = msgOf(err, 'مش قادر أحفظ الحركة دلوقتي');
          draw();
          document.getElementById('s-msg').textContent = saved.length ? `اتحفظ: ${saved.join('، ')}. والباقي ماتحفظش: ${text}` : text;
        }
      };
    };
    const wh = document.getElementById('op-wh');
    if (wh) {
      wh.onchange = () => { opening.warehouse = wh.value; draw(); };
      finder(viewEl, products, (id) => {
        if (!opening.rows.some((r) => r.product === id)) {
          const c = d.products.find((p) => p.id === id)?.costPrice;
          opening.rows.push({ product: id, qty: 1, cost: c ? (c / 100).toFixed(2) : '', serials: [] });
        }
        draw();
      });
    }
    draw();
    if (boss()) ctx.drawCostApprovals(d.products, d.warehouses);
  }

  // ===== الجرد =====
  const counting = { warehouse: '', values: {}, costs: {}, serials: {}, tab: '', q: '' };
  async function countPage() {
    loading();
    const d = await load();
    if (!here('stock.count')) return;
    if (!d.wById.has(counting.warehouse)) counting.warehouse = d.warehouses[0]?.id || '';
    if (!counting.warehouse) { viewEl.innerHTML = pageHead('جرد المخزون', 'قارن الكمية الفعلية بالدفاتر.') + empty('مفيش مخازن', 'ضيف مخزن الأول.'); return; }
    viewEl.innerHTML = pageHead('جرد المخزون', 'قارن الكمية الفعلية بالدفاتر.', '<button type="button" class="btn-small ghost" id="ct-sheet">🖨 ورقة جرد</button>')
      + `<div id="ct-kpis"></div><section class="dpanel st-form"><div class="st-two"><label>المخزن<select id="ct-wh">${d.warehouses.map((w) => `<option value="${w.id}" ${w.id === counting.warehouse ? 'selected' : ''}>${hx(w.name)}</option>`).join('')}</select></label>
        ${findBox('ضيف صنف مش في القايمة', 'اسم الصنف أو الكود أو الباركود')}</div><div id="ct-chips"></div><div id="ct-body"></div><div id="ct-foot"></div></section>`;
    const added = new Set();
    const rowsNow = () => d.products.filter((p) => d.qty(counting.warehouse, p.id) !== 0 || added.has(p.id));
    const calc = (p) => {
      const book = d.qty(counting.warehouse, p.id), raw = counting.values[p.id];
      if (raw === undefined || raw === '') return { p, book, diff: null, value: 0 };
      const diff = Number(raw) - book, avg = d.avg(counting.warehouse, p.id);
      const cost = counting.costs[p.id] ?? ((avg || p.costPrice) ? ((avg || p.costPrice) / 100).toFixed(2) : '');
      return { p, book, diff, cost, value: diff > 0 ? piastres(cost) * diff : -(-diff === book ? d.value(counting.warehouse, p.id) : avg * -diff) };
    };
    const signed = (v) => `<bdi dir="ltr">${v > 0 ? '+' : ''}${money(v)}</bdi>`;
    const tone = (v) => (v > 0 ? '#16a36a' : v < 0 ? '#e11d48' : 'inherit');
    const diffBadge = (c) => (c.diff === null ? '<span class="cbadge mute">لسه ماتعدّش</span>' : c.diff === 0 ? '<span class="cbadge ok">مطابق</span>' : c.diff > 0 ? `<span class="cbadge ok">زيادة <bdi dir="ltr">+${c.diff}</bdi></span>` : `<span class="cbadge bad">عجز <bdi dir="ltr">${c.diff}</bdi></span>`);
    const summary = () => {
      const all = rowsNow().map(calc), done = all.filter((c) => c.diff !== null), less = done.filter((c) => c.diff < 0), more = done.filter((c) => c.diff > 0);
      document.getElementById('ct-kpis').innerHTML = kpis([['اتعدّ', `${done.length} من ${all.length}`, '#3b82f6', 'الباقي رصيده مش هيتغير'],
        ['العجز', `<bdi dir="ltr">${sum(less, (c) => c.diff)}</bdi>`, '#ef4444', boss() ? `قيمته ${money(Math.abs(sum(less, (c) => c.value)))} ج.م` : ''],
        ['الزيادة', `<bdi dir="ltr">+${sum(more, (c) => c.diff)}</bdi>`, '#22c55e', boss() ? `قيمتها ${money(sum(more, (c) => c.value))} ج.م` : '']]);
      const changed = [...less, ...more], net = sum(changed, (c) => c.value);
      document.getElementById('ct-foot').innerHTML = `<div class="st-bar"><span><small>${changed.length ? `فرق في ${changed.length} صنف · صافي القيمة` : 'مفيش فرق لسه'}</small><b style="color:${tone(net)}">${signed(net)} ج.م</b></span><button type="button" class="btn-primary" id="s-save">مراجعة وحفظ</button></div><small class="ferr" id="s-msg"></small>`;
      document.getElementById('s-save').onclick = () => review(changed);
      const counts = { all: all.length, diff: changed.length, none: all.length - done.length };
      document.querySelectorAll('[data-chips="ct"] button').forEach((b) => { b.textContent = `${{ '': 'الكل', diff: 'فيه فرق', none: 'لسه ماتعدّش' }[b.dataset.v]} · ${counts[b.dataset.v || 'all']}`; });
    };
    const rowCells = (c) => ({
      input: `<input type="number" min="0" step="1" inputmode="numeric" data-count="${c.p.id}" value="${hx(counting.values[c.p.id] ?? '')}" placeholder="اكتب العدد" aria-label="المعدود فعلياً">`,
      cost: c.diff > 0 ? `<input type="number" min="0" step="0.01" inputmode="decimal" data-unit="${c.p.id}" value="${hx(c.cost)}" aria-label="تكلفة الوحدة">` : '—',
      value: c.diff ? `<b style="color:${tone(c.value)}">${signed(c.value)}</b>` : '—',
    });
    const draw = () => {
      document.getElementById('ct-chips').innerHTML = `<div class="fx-chiprow">${chips('ct', [['', 'الكل'], ['diff', 'فيه فرق'], ['none', 'لسه ماتعدّش']], counting.tab)}</div>`;
      onChips(viewEl, 'ct', (v) => { counting.tab = v; draw(); });
      const list = rowsNow().map(calc).filter((c) => !counting.tab || (counting.tab === 'diff' ? c.diff : c.diff === null));
      document.getElementById('ct-body').innerHTML = !list.length ? '<p class="muted">مفيش أصناف هنا.</p>'
        : both(['الصنف', 'رصيد الدفاتر', 'المعدود فعلياً', 'الفرق', ...(boss() ? ['تكلفة الوحدة (للزيادة)', 'قيمة الفرق'] : [])],
          list.map((c) => { const x = rowCells(c); return { c, attr: ` data-row="${c.p.id}"`, cells: [item(c.p), c.book, x.input, `<span data-diff>${diffBadge(c)}</span>`, ...(boss() ? [`<span data-cost-cell>${x.cost}</span>`, `<span data-value>${x.value}</span>`] : [])] }; }),
          ({ c }) => { const x = rowCells(c); return `<span class="fx-top">${item(c.p, `<small>في الدفاتر ${c.book}</small>`)}<span data-diff>${diffBadge(c)}</span></span><label>المعدود فعلياً${x.input}</label>${boss() ? `<span class="fx-sub"><span data-cost-cell>${x.cost}</span><span data-value>${x.value}</span></span>` : ''}`; });
      bind(); summary();
    };
    const patch = (id) => {
      const c = calc(d.pById.get(id)), x = rowCells(c);
      viewEl.querySelectorAll(`[data-row="${id}"]`).forEach((el) => {
        el.querySelectorAll('[data-diff]').forEach((y) => y.innerHTML = diffBadge(c));
        el.querySelectorAll('[data-cost-cell]').forEach((y) => { if (!y.contains(document.activeElement)) y.innerHTML = x.cost; });
        el.querySelectorAll('[data-value]').forEach((y) => y.innerHTML = x.value);
      });
      bind(); summary();
    };
    const bind = () => {
      viewEl.querySelectorAll('[data-count]').forEach((el) => el.oninput = () => { counting.values[el.dataset.count] = el.value; delete counting.serials[el.dataset.count]; viewEl.querySelectorAll(`[data-count="${el.dataset.count}"]`).forEach((o) => { if (o !== el) o.value = el.value; }); patch(el.dataset.count); });
      viewEl.querySelectorAll('[data-unit]').forEach((el) => el.oninput = () => { counting.costs[el.dataset.unit] = el.value; patch(el.dataset.unit); });
    };
    const review = (changed) => {
      const msg = document.getElementById('s-msg');
      if (!changed.length) { msg.textContent = 'مفيش فرق بين الرصيد والجرد'; return; }
      for (const c of changed) {
        if (!Number.isInteger(c.diff)) { msg.textContent = `اكتب عدد صحيح لـ«${c.p.name}»`; return; }
        if (c.diff > 0 && c.cost === '') { msg.textContent = `اكتب تكلفة الوحدة لـ«${c.p.name}»`; return; }
      }
      // الأصناف اللي بسيريال: لازم سيريالات الفرق الأول
      const need = changed.find((c) => c.p.trackSerial && counting.serials[c.p.id]?.length !== Math.abs(c.diff));
      if (need) {
        serialPopup(`${hx(need.p.name)} فيه فرق · ${Math.abs(need.diff)}`, 'سيريال الجهاز الناقص أو الزايد (سطر لكل جهاز)', [], Math.abs(need.diff), (list) => { counting.serials[need.p.id] = list; review(changed); });
        return;
      }
      const m = popup('راجع قبل الحفظ', `${changed.map((c) => `<div class="st-review"><span><b>${hx(c.p.name)}</b><small>الدفاتر ${c.book} ← المعدود ${c.book + c.diff}</small></span>${boss() ? `<b style="color:${tone(c.value)}">${signed(c.value)}</b>` : ''}</div>`).join('')}
        <small class="st-warn">⚠ بعد الحفظ الرصيد هيتغير، ومفيش تعديل ولا حذف للتسوية.</small><small class="ferr" data-msg></small>
        <div class="fx-acts"><button type="button" class="btn-primary" data-ok>تأكيد وحفظ</button><button type="button" class="btn-small ghost" data-cancel>رجوع</button></div>`);
      m.querySelector('[data-cancel]').onclick = () => m.remove();
      m.querySelector('[data-ok]').onclick = async (e) => {
        e.target.disabled = true;
        const saved = [];
        try {
          await guard('count');
          for (const c of changed) {
            const base = { productId: c.p.id, warehouseId: counting.warehouse, unitCost: piastres(c.cost) };
            if (c.p.trackSerial) for (const serial of counting.serials[c.p.id]) await ops.changeStock('stockAdjust', { ...base, delta: Math.sign(c.diff), serial });
            else await ops.changeStock('stockAdjust', { ...base, delta: c.diff, serial: '' });
            saved.push(c.p.name); delete counting.values[c.p.id]; delete counting.costs[c.p.id]; delete counting.serials[c.p.id];
          }
          m.remove(); ctx.open('stock.adjustments');
        } catch (err) {
          const text = msgOf(err, 'مش قادر أحفظ الجرد دلوقتي');
          m.querySelector('[data-msg]').textContent = saved.length ? `اتحفظ: ${saved.join('، ')}. والباقي ماتحفظش: ${text}` : text;
          if (saved.length) { m.querySelector('[data-cancel]').onclick = () => { m.remove(); countPage(); }; } else e.target.disabled = false;
        }
      };
    };
    document.getElementById('ct-wh').onchange = (e) => { counting.warehouse = e.target.value; counting.values = {}; counting.costs = {}; counting.serials = {}; added.clear(); draw(); };
    finder(viewEl, d.products, (id) => { added.add(id); counting.tab = ''; draw(); });
    document.getElementById('ct-sheet').onclick = () => doc('ورقة جرد', [`المخزن: ${hx(d.wById.get(counting.warehouse).name)}`, 'التاريخ: ..............'], ['الصنف', 'الكود', 'العدد الفعلي', 'ملاحظات'],
      rowsNow().map((p) => [hx(p.name), hx(p.sku || '—'), '', '']), ['القائم بالجرد', 'المدير']);
    draw();
  }

  // ===== التسويات =====
  const adj = { q: '', warehouse: '', from: '', to: '', tab: '' };
  async function adjustments() {
    loading();
    const d = await load();
    if (!here('stock.adjustments')) return;
    const all = d.movements.filter((x) => x.type === 'adjust').sort((a, b) => (b.date || '').localeCompare(a.date || '') || eventTime(b.at) - eventTime(a.at));
    const diff = (x) => x.delta ?? x.qty;
    viewEl.innerHTML = pageHead('تسويات المخزون', 'فروق الجرد المسجلة. مفيش تعديل ولا حذف لها.', '<button type="button" class="btn-primary" data-count-new>+ جرد جديد</button>')
      + (all.length ? `<div id="ad-kpis"></div><section class="dpanel st-filters"><label>بحث<input id="ad-q" type="search" placeholder="اسم الصنف" value="${hx(adj.q)}"></label><label>المخزن<select id="ad-wh"><option value="">كل المخازن</option>${d.warehouses.map((w) => `<option value="${w.id}" ${w.id === adj.warehouse ? 'selected' : ''}>${hx(w.name)}</option>`).join('')}</select></label><label>من تاريخ<input id="ad-from" type="date" value="${adj.from}"></label><label>إلى تاريخ<input id="ad-to" type="date" value="${adj.to}"></label></section><div id="ad-chips"></div><div id="ad-body"></div>`
        : empty('مفيش تسويات لسه', 'التسوية بتتسجل لوحدها لما تعمل جرد ويطلع فرق عن رصيد الدفاتر.', '<button type="button" class="btn-primary" data-count-new>ابدأ جرد</button>'));
    viewEl.querySelectorAll('[data-count-new]').forEach((b) => b.onclick = () => ctx.open('stock.count'));
    if (!all.length) return;
    const draw = () => {
      const base = all.filter((x) => (!adj.warehouse || x.warehouseId === adj.warehouse) && (!adj.from || x.date >= adj.from) && (!adj.to || x.date <= adj.to) && (!adj.q || norm(d.pById.get(x.productId)?.name).includes(norm(adj.q))));
      const list = base.filter((x) => !adj.tab || (adj.tab === 'less') === (diff(x) < 0));
      const less = list.filter((x) => diff(x) < 0), more = list.filter((x) => diff(x) > 0), net = sum(list, (x) => x.valueDelta || 0);
      const signed = (v) => `<bdi dir="ltr">${v > 0 ? '+' : ''}${money(v)}</bdi>`;
      document.getElementById('ad-kpis').innerHTML = kpis([['العجز', `<bdi dir="ltr">${sum(less, diff)}</bdi> قطعة`, '#ef4444', boss() ? `قيمته ${money(Math.abs(sum(less, (x) => x.valueDelta || 0)))} ج.م` : ''],
        ['الزيادة', `<bdi dir="ltr">+${sum(more, diff)}</bdi> قطعة`, '#22c55e', boss() ? `قيمتها ${money(sum(more, (x) => x.valueDelta || 0))} ج.م` : ''],
        ...(boss() ? [['صافي الفرق بالقيمة', `<bdi style="color:${net < 0 ? '#e11d48' : '#16a36a'}">${signed(net)}</bdi>`, '#f59e0b', 'بيتغير مع الفلتر']] : [])]);
      document.getElementById('ad-chips').innerHTML = `<div class="fx-chiprow">${chips('ad', [['', 'الكل'], ['less', `عجز · ${base.filter((x) => diff(x) < 0).length}`], ['more', `زيادة · ${base.filter((x) => diff(x) > 0).length}`]], adj.tab)}</div>`;
      onChips(viewEl, 'ad', (v) => { adj.tab = v; draw(); });
      const badge = (x) => (diff(x) < 0 ? `<span class="cbadge bad">عجز <bdi dir="ltr">${diff(x)}</bdi></span>` : `<span class="cbadge ok">زيادة <bdi dir="ltr">+${diff(x)}</bdi></span>`);
      const val = (x) => `<b style="color:${x.valueDelta < 0 ? '#e11d48' : '#16a36a'}">${signed(x.valueDelta || 0)}</b>`;
      const print = (x) => `<button type="button" class="btn-small ghost" data-print="${x.id}">🖨 طباعة</button>`;
      document.getElementById('ad-body').innerHTML = !list.length ? empty('مفيش تسويات بالفلتر ده') : both(['التاريخ', 'الصنف', 'المخزن', 'الفرق', ...(boss() ? ['القيمة'] : []), 'بواسطة', 'الإجراء'],
        list.map((x) => ({ x, cells: [dm(x.date), item(d.pById.get(x.productId)), hx(d.wById.get(x.warehouseId)?.name || '—'), badge(x), ...(boss() ? [val(x)] : []), hx(d.who.get(x.by) || '—'), print(x)] })),
        ({ x }) => `<span class="fx-top">${item(d.pById.get(x.productId), `<small>${hx(d.wById.get(x.warehouseId)?.name || '—')} · ${dm(x.date)}</small>`)}${badge(x)}</span><span class="fx-sub"><span>${hx(d.who.get(x.by) || '—')}</span>${boss() ? val(x) : ''}${print(x)}</span>`);
      viewEl.querySelectorAll('[data-print]').forEach((b) => b.onclick = () => {
        const x = all.find((y) => y.id === b.dataset.print);
        doc('محضر تسوية مخزون', [`المخزن: ${hx(d.wById.get(x.warehouseId)?.name || '—')}`, `التاريخ: ${dmy(x.date)}`], ['الصنف', 'نوع الفرق', 'الكمية', 'القيمة (ج.م)'],
          [[hx(d.pById.get(x.productId)?.name || '—'), diff(x) < 0 ? 'عجز' : 'زيادة', Math.abs(diff(x)), money(Math.abs(x.valueDelta || 0))]], ['أمين المخزن', 'المدير']);
      });
    };
    for (const [id, k] of [['ad-q', 'q'], ['ad-wh', 'warehouse'], ['ad-from', 'from'], ['ad-to', 'to']]) document.getElementById(id).oninput = (e) => { adj[k] = e.target.value.trim(); draw(); };
    draw();
  }

  // ===== التحويل بين المخازن =====
  const move = { from: '', to: '', rows: [] };
  async function transfers(done = '') {
    loading();
    const d = await load();
    if (!here('stock.transfers')) return;
    const head = pageHead('تحويل بين المخازن', 'نقل كمية من مخزن لمخزن.');
    if (d.warehouses.length < 2) {
      viewEl.innerHTML = head + empty('عندك مخزن واحد بس', 'ضيف مخزن تاني الأول عشان تنقل له.', '<button type="button" class="btn-primary" data-go-wh>+ مخزن جديد</button>');
      viewEl.querySelector('[data-go-wh]').onclick = () => ctx.open('stock.warehouses');
      return;
    }
    if (!d.wById.has(move.from)) move.from = d.warehouses[0].id;
    if (!d.wById.has(move.to) || move.to === move.from) move.to = d.warehouses.find((w) => w.id !== move.from).id;
    move.rows = move.rows.filter((r) => d.qty(move.from, r.product) > 0);
    const opts = (cur) => d.warehouses.map((w) => `<option value="${w.id}" ${w.id === cur ? 'selected' : ''}>${hx(w.name)}</option>`).join('');
    // كل عملية نقل: حركة خارجة وحركة داخلة بنفس الطلب
    const history = d.movements.filter((x) => x.type === 'transfer_out').sort((a, b) => eventTime(b.at) - eventTime(a.at)).slice(0, 10)
      .map((x) => ({ x, to: d.movements.find((y) => y.type === 'transfer_in' && y.opId === x.opId)?.warehouseId }));
    viewEl.innerHTML = head + (done ? `<p class="cbadge ok" id="tr-done">${done}</p>` : '')
      + `<section class="dpanel st-form"><h3><i class="st-step">1</i> من فين لفين؟</h3><div class="st-two"><label>من مخزن (اللي هتاخد منه)<select id="s-from">${opts(move.from)}</select></label><label>إلى مخزن (اللي هتودّي له)<select id="s-to">${opts(move.to)}</select></label></div></section>
        <section class="dpanel st-form"><h3><i class="st-step">2</i> هتنقل إيه؟</h3>${findBox('', 'دوّر على الصنف اللي هتنقله')}<div id="tr-rows"></div></section>
        <button type="button" class="btn-primary st-go" id="s-save"></button><small class="ferr" id="s-msg"></small>`
      + (history.length ? `<h3 class="sec">اللي اتنقل قبل كده</h3>${history.map(({ x, to }) => `<div class="dpanel st-log">${item({ ...d.pById.get(x.productId), name: `اتنقل ${x.qty} ${d.pById.get(x.productId)?.name || 'صنف'} من ${d.wById.get(x.warehouseId)?.name || '—'} إلى ${d.wById.get(to)?.name || '—'}` }, `<small>${dm(x.date)} · ${hx(d.who.get(x.by) || '—')}</small>`)}<button type="button" class="btn-small ghost" data-slip="${x.id}">🖨 إذن</button></div>`).join('')}` : '');
    const name = (w) => d.wById.get(w)?.name || '—';
    const draw = () => {
      const host = document.getElementById('tr-rows');
      host.innerHTML = move.rows.map((r, i) => { const p = d.pById.get(r.product), have = d.qty(move.from, r.product), there = d.qty(move.to, r.product);
        return `<div class="st-move"><div class="fx-top">${item(p, `<small>عندك ${have} في ${hx(name(move.from))}</small>`)}<span class="st-stepper"><small>هتنقل</small><button type="button" data-plus="${i}" aria-label="زوّد">+</button><input type="number" min="1" max="${have}" data-n="${i}" value="${r.qty}" aria-label="الكمية"><button type="button" data-minus="${i}" aria-label="قلّل">−</button><button type="button" class="st-x" data-del="${i}" aria-label="شيل الصنف">✕</button></span></div>
          ${p.trackSerial ? `<button type="button" class="rp-link" data-serials="${i}">${r.serials.length ? `السيريالات: ${hx(r.serials.join('، '))}` : 'اكتب سيريال الجهاز اللي هتنقله'}</button>` : ''}
          <small class="st-after">بعد النقل: <b>${have - r.qty}</b> في ${hx(name(move.from))}، و<b>${there + r.qty}</b> في ${hx(name(move.to))}</small></div>`; }).join('');
      const total = sum(move.rows, (r) => r.qty), go = document.getElementById('s-save');
      go.textContent = total ? `انقل ${total} ${total >= 3 && total <= 10 ? 'قطع' : 'قطعة'} إلى ${name(move.to)}` : 'اختار الصنف الأول';
      const set = (i, v) => { const r = move.rows[i]; r.qty = Math.max(1, Math.min(d.qty(move.from, r.product), Math.trunc(v) || 1)); draw(); };
      host.querySelectorAll('[data-plus]').forEach((b) => b.onclick = () => set(b.dataset.plus, move.rows[b.dataset.plus].qty + 1));
      host.querySelectorAll('[data-minus]').forEach((b) => b.onclick = () => set(b.dataset.minus, move.rows[b.dataset.minus].qty - 1));
      host.querySelectorAll('[data-n]').forEach((el) => el.onchange = () => set(el.dataset.n, Number(el.value)));
      host.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { move.rows.splice(b.dataset.del, 1); draw(); });
      host.querySelectorAll('[data-serials]').forEach((b) => b.onclick = () => { const r = move.rows[b.dataset.serials]; serialPopup('سيريال الجهاز اللي هتنقله', 'سطر لكل جهاز', r.serials, r.qty, (list) => { r.serials = list; draw(); }); });
    };
    for (const id of ['s-from', 's-to']) document.getElementById(id).onchange = (e) => {
      move[id === 's-from' ? 'from' : 'to'] = e.target.value;
      if (move.from === move.to) move[id === 's-from' ? 'to' : 'from'] = d.warehouses.find((w) => w.id !== e.target.value).id;
      transfers();
    };
    finder(viewEl, d.products.filter((p) => d.qty(move.from, p.id) > 0), (id) => { if (!move.rows.some((r) => r.product === id)) move.rows.push({ product: id, qty: 1, serials: [] }); draw(); });
    viewEl.querySelectorAll('[data-slip]').forEach((b) => b.onclick = () => {
      const { x, to } = history.find((h) => h.x.id === b.dataset.slip);
      doc('إذن تحويل بضاعة', [`من: ${hx(name(x.warehouseId))}`, `إلى: ${hx(name(to))}`, `التاريخ: ${dmy(x.date)}`], ['الصنف', 'الكمية', 'السيريال'],
        [[hx(d.pById.get(x.productId)?.name || '—'), x.qty, hx(x.serialId ? x.serialId.slice(x.serialId.indexOf('_') + 1) : '—')]], ['المسلّم', 'المستلم']);
    });
    document.getElementById('s-save').onclick = async (e) => {
      const msg = document.getElementById('s-msg');
      if (!move.rows.length) { msg.textContent = 'اختار الصنف اللي هتنقله'; return; }
      const missing = move.rows.find((r) => d.pById.get(r.product).trackSerial && r.serials.length !== r.qty);
      if (missing) { msg.textContent = `اكتب ${missing.qty} سيريال لـ«${d.pById.get(missing.product).name}»`; return; }
      e.target.disabled = true; msg.textContent = 'جاري النقل...';
      const saved = [], to = name(move.to);
      try {
        await guard();
        while (move.rows.length) {
          const r = move.rows[0], p = d.pById.get(r.product), base = { productId: p.id, from: move.from, to: move.to };
          if (p.trackSerial) while (r.serials.length) { await ops.transferStock({ ...base, qty: 1, serial: r.serials[0] }); r.serials.shift(); r.qty = r.serials.length; }
          else await ops.transferStock({ ...base, qty: r.qty, serial: '' });
          saved.push(p.name); move.rows.shift();
        }
        transfers(`اتنقلت البضاعة إلى ${hx(to)} ✓`);
      } catch (err) {
        e.target.disabled = false;
        const text = msgOf(err, 'مش قادر أنقل دلوقتي');
        draw();
        msg.textContent = saved.length ? `اتنقل: ${saved.join('، ')}. والباقي ماتنقلش: ${text}` : text;
      }
    };
    draw();
  }

  // ===== المطابقة =====
  async function reconcile() {
    loading();
    const d = await load();
    if (!here('stock.reconcile')) return;
    const latest = serialsOf(d.serialEvents).filter((e) => e.status === 'in_stock');
    const rows = [], plain = [];
    for (const p of d.products) for (const w of d.warehouses) {
      const book = d.qty(w.id, p.id);
      if (p.trackSerial) {
        const here_ = latest.filter((e) => e.productId === p.id && e.warehouseId === w.id);
        if (book || here_.length) rows.push({ p, w, book, serials: here_.map((e) => e.serial), diff: here_.length - book });
      } else if (book) plain.push({ p, w, book });
    }
    const bad = rows.filter((r) => r.diff);
    viewEl.innerHTML = pageHead('مطابقة المخزون', 'بتقارن رصيد الدفاتر بسيريالات الأجهزة المسجلة. للعرض بس، والتصحيح بالجرد.')
      + kpis([['أصناف بسيريال اتراجعت', new Set(rows.map((r) => r.p.id)).size, '#3b82f6', 'اتحسبت دلوقتي'], ['فيها فرق', bad.length, bad.length ? '#f59e0b' : '#22c55e', bad.length ? 'محتاجة مراجعة' : 'كله مظبوط'], ['أصناف من غير سيريال', new Set(plain.map((r) => r.p.id)).size, '#8b5cf6', 'محتاجة جرد بالإيد']])
      + (bad.length ? '<div class="st-banner bad"><i>!</i><span><b>فيه صنف رصيده مش مطابق للسيريالات</b><small>راجع السيريالات على الرف وبعدين اعمل جرد.</small></span></div>'
        : '<div class="st-banner ok"><i>✓</i><span><b>الأصناف اللي لها سيريال متطابقة</b><small>الأصناف من غير سيريال مش داخلة في الفحص ده.</small></span></div>')
      + (rows.length ? both(['الصنف', 'المخزن', 'حسب الدفاتر', 'حسب السيريالات', 'الفرق', 'الحالة', 'الإجراء'],
        rows.map((r, i) => ({ r, i, cells: [item(r.p), hx(r.w.name), r.book, r.serials.length, `<bdi dir="ltr">${r.diff > 0 ? '+' : ''}${r.diff}</bdi>`, `<span class="cbadge ${r.diff ? 'bad' : 'ok'}">${r.diff ? 'فيه فرق' : 'متطابق'}</span>`, acts(r, i)] })),
        ({ r, i }) => `<span class="fx-top">${item(r.p, `<small>${hx(r.w.name)}</small>`)}<span class="cbadge ${r.diff ? 'bad' : 'ok'}">${r.diff ? 'فيه فرق' : 'متطابق'}</span></span><span class="fx-sub"><span>الدفاتر ${r.book} · السيريالات ${r.serials.length}</span><span>الفرق <bdi dir="ltr">${r.diff}</bdi></span></span>${acts(r, i)}`) : '')
      + (plain.length ? `<h3 class="sec">مش داخلة في الفحص (من غير سيريال)</h3>${plain.map((r) => `<div class="dpanel st-log">${item(r.p, `<small>${hx(r.w.name)} · الرصيد بالدفاتر ${r.book}</small>`)}<button type="button" class="btn-small ghost" data-count-wh="${r.w.id}">ابدأ جرد</button></div>`).join('')}` : '');
    function acts(r, i) { return `<span class="fx-row-acts"><button type="button" class="btn-small ghost" data-sns="${i}">السيريالات</button>${r.diff ? `<button type="button" class="btn-small btn-primary" data-count-wh="${r.w.id}">ابدأ جرد</button>` : ''}</span>`; }
    viewEl.querySelectorAll('[data-count-wh]').forEach((b) => b.onclick = () => { counting.warehouse = b.dataset.countWh; ctx.open('stock.count'); });
    viewEl.querySelectorAll('[data-sns]').forEach((b) => b.onclick = () => {
      const r = rows[b.dataset.sns];
      popup(`${hx(r.p.name)} · ${hx(r.w.name)}`, `<p class="muted">السيريالات المسجلة إنها في المخزن:</p><div class="fx-chips">${r.serials.map((s) => `<span class="tag">${hx(s)}</span>`).join('') || '<span class="muted">مفيش</span>'}</div>`);
    });
  }

  // ===== قفل المخزن =====
  const STOPS = ['البيع الكاش ومرتجعه', 'صرف بضاعة العقود', 'فاتورة شراء ومرتجع المشتريات', 'مرتجع المبيعات', 'التحويل بين المخازن', 'الرصيد الافتتاحي'];
  const KEEPS = ['الجرد', 'تحصيل الأقساط', 'دفعات الموردين والخزنة'];
  async function freeze() {
    loading();
    const snap = await repo.doc('settings', 'main');
    if (!here('stock.freeze')) return;
    const frozen = !!(snap.exists() && snap.data().stockFrozen);
    const list = (cls, title, items) => `<section class="dpanel st-list ${cls}"><h3>${title}</h3>${items.map((t) => `<div>${t}</div>`).join('')}</section>`;
    viewEl.innerHTML = pageHead('إيقاف حركات المخزون', 'اقفل المخزن مؤقتاً وإنت بتجرد.')
      + `<section class="st-lock ${frozen ? 'closed' : ''}"><i>${frozen ? '🔒' : '🔓'}</i><b>${frozen ? 'المخزن مقفول' : 'المخزن شغال'}</b><small>${frozen ? 'مفيش بضاعة تدخل أو تخرج لحد ما تفتحه.' : 'البيع والشراء والتحويل شغالين عادي.'}</small>
          <span><button type="button" class="btn-primary ${frozen ? 'st-open' : 'st-close'}" id="fz-toggle">${frozen ? 'افتح المخزن' : 'اقفل المخزن'}</button>${frozen ? '<button type="button" class="btn-primary" id="fz-count">ابدأ جرد</button>' : ''}</span><small class="ferr" id="fz-msg"></small></section>
        <div class="st-two">${list('bad', frozen ? '✕ واقف دلوقتي' : '✕ هيقف لما تقفل', STOPS)}${list('ok', '✓ هيفضل شغال', KEEPS)}</div>`;
    const set = async (value) => {
      try { await ops.saveSettings('main', { stockFrozen: value }); freeze(); }
      catch { document.getElementById('fz-msg').textContent = 'مش قادر أغيّر الحالة'; }
    };
    document.getElementById('fz-toggle').onclick = () => {
      if (frozen) { set(false); return; }
      const m = popup('تقفل المخزن؟', '<p>البيع والشراء والتحويل هيقفوا <b>لكل المستخدمين</b> لحد ما تفتحه تاني.</p><div class="fx-acts"><button type="button" class="btn-primary st-close" data-ok>أيوه، اقفل</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>');
      m.querySelector('[data-cancel]').onclick = () => m.remove();
      m.querySelector('[data-ok]').onclick = () => { m.remove(); set(true); };
    };
    const count = document.getElementById('fz-count');
    if (count) count.onclick = () => ctx.open('stock.count');
  }

  // ===== تتبع القطع =====
  const SN = { in_stock: ['في المخزن', 'ok'], sold: ['اتباع', 'info'], written_off: ['اتشال بتسوية', 'mute'], returned_to_supplier: ['رجع للمورد', 'warn'] };
  async function serialTrace() {
    loading();
    const [d, contracts, suppliers, purchases] = await Promise.all([load(), readAll('contracts'), readAll('suppliers'), readAll('purchases')]);
    if (!here('stock.serialTrace')) return;
    const all = serialsOf(d.serialEvents);
    const moveById = new Map(d.movements.map((x) => [x.id, x]));
    const contract = new Map(contracts.map((c) => [c.id, c])), supplier = new Map(suppliers.map((s) => [s.id, s.name])), buy = new Map(purchases.map((p) => [p.id, p]));
    const owner = (id) => contract.get(id)?.customerName || 'عقد ' + short(id);
    const supplierOf = (e) => { const m = moveById.get(e.id); return supplier.get(buy.get(m?.sourceId)?.supplierId) || 'مورد'; };
    const place = (e) => (e.status === 'sold' ? (e.contractId ? owner(e.contractId) : 'بيع') : e.status === 'returned_to_supplier' ? supplierOf(e) : e.status === 'in_stock' ? d.wById.get(e.warehouseId)?.name || '—' : '—');
    const badge = (s) => `<span class="cbadge ${SN[s]?.[1] || 'mute'}">${SN[s]?.[0] || s}</span>`;
    const group = (s) => (s === 'in_stock' ? 'in' : s === 'sold' ? 'sold' : 'gone');
    let tab = '';
    viewEl.innerHTML = pageHead('تتبع القطع بالرقم', 'اعرف تاريخ أي قطعة برقمها المسلسل.')
      + `<div class="st-search"><input id="sn-input" placeholder="🔍 اكتب السيريال أو آخر 4 أرقام" aria-label="السيريال"><button class="btn-primary" id="sn-go" type="button">بحث</button></div>
        <div id="sn-result"></div><div class="fx-chiprow">${chips('sn', [['', `الكل · ${all.length}`], ['in', `في المخزن · ${all.filter((e) => group(e.status) === 'in').length}`], ['sold', `اتباع · ${all.filter((e) => group(e.status) === 'sold').length}`], ['gone', `رجع أو اتشال · ${all.filter((e) => group(e.status) === 'gone').length}`]], tab)}</div><div id="sn-list"></div>`;
    const out = document.getElementById('sn-result');
    const show = (e) => {
      const st = serialState(d.serialEvents.filter((x) => x.productId === e.productId), e.serial), p = d.pById.get(e.productId);
      const steps = st.history.map((h, i) => {
        const m = moveById.get(h.id), when = `${h.date ? dm(h.date) : '—'}${d.who.get(h.by) ? ' · ' + hx(d.who.get(h.by)) : ''}`, w = hx(d.wById.get(h.warehouseId)?.name || '—');
        if (m?.type === 'transfer_in') { const from = st.history[i - 1]; return ['#f59e0b', `اتحوّل من ${hx(d.wById.get(from?.warehouseId)?.name || 'مخزن')} إلى ${w}`, when]; }
        if (h.status === 'sold') return ['#3b82f6', `اتسلّم للعميل: ${hx(h.contractId ? owner(h.contractId) : 'بيع كاش')}`, `${when} · صرف`];
        if (h.status === 'returned_to_supplier') return ['#8b5cf6', `رجع للمورد ${hx(supplierOf(h))}`, when];
        if (h.status === 'written_off') return ['#94a3b8', `اتشال بتسوية جرد من ${w}`, when];
        if (m?.sourceType === 'purchases') return ['#3b82f6', `اتشرى من ${hx(supplierOf(h))}`, `${when} · دخل ${w}`];
        if (h.contractId || m?.type === 'in') return ['#22c55e', `رجع ${w}`, when];
        return ['#3b82f6', m?.type === 'opening' ? `رصيد افتتاحي في ${w}` : `دخل ${w}`, when];
      }).reverse();
      if (st.status === 'in_stock') steps.unshift(['#22c55e', `موجود دلوقتي في ${hx(d.wById.get(st.warehouseId)?.name || '—')}`, '']);
      out.innerHTML = `<div class="dpanel st-piece">${item(p, `<small>${hx(e.serial)}</small>`)}<span>${badge(st.status)}<small>${hx(place(e))}</small></span></div>
        <div class="dpanel st-line">${steps.map(([c, a, b]) => `<div><i style="background:${c}"></i><b>${a}</b><small>${b}</small></div>`).join('')}</div>`;
    };
    const drawList = () => {
      const list = all.filter((e) => !tab || group(e.status) === tab);
      const view = (e) => `<button type="button" class="btn-small ghost" data-hist="${e.productId}_${hx(e.serial)}">عرض التاريخ</button>`;
      document.getElementById('sn-list').innerHTML = !list.length ? empty('مفيش قطع بسيريال', 'القطع بتظهر هنا لما تدخل صنف «له سيريال».') : both(['السيريال', 'الصنف', 'الحالة', 'فين / مع مين', ''],
        list.map((e) => ({ e, cells: [`<b>${hx(e.serial)}</b>`, item(d.pById.get(e.productId)), badge(e.status), hx(place(e)), view(e)] })),
        ({ e }) => `<span class="fx-top">${item(d.pById.get(e.productId), `<small>${hx(e.serial)}</small>`)}${badge(e.status)}</span><span class="fx-sub"><span>${hx(place(e))}</span>${view(e)}</span>`);
      viewEl.querySelectorAll('[data-hist]').forEach((b) => b.onclick = () => { const e = all.find((x) => `${x.productId}_${x.serial}` === b.dataset.hist); document.getElementById('sn-input').value = e.serial; show(e); out.scrollIntoView({ block: 'nearest' }); });
    };
    const go = () => {
      const q = document.getElementById('sn-input').value.trim();
      if (!q) { out.innerHTML = '<p class="muted">اكتب الرقم المسلسل الأول</p>'; document.getElementById('sn-input').focus(); return; }
      const exact = all.filter((e) => e.serial === q), found = exact.length ? exact : q.length >= 4 ? all.filter((e) => e.serial.endsWith(q)) : [];
      if (found.length === 1) show(found[0]);
      else out.innerHTML = found.length ? `<div class="fx-chips">${found.map((e) => `<button type="button" data-one="${e.productId}_${hx(e.serial)}">${hx(e.serial)}</button>`).join('')}</div>` : empty('السيريال ده مش موجود', 'راجع الرقم، أو اختار من القايمة.');
      out.querySelectorAll('[data-one]').forEach((b) => b.onclick = () => show(found.find((e) => `${e.productId}_${e.serial}` === b.dataset.one)));
    };
    onChips(viewEl, 'sn', (v) => { tab = v; drawList(); });
    document.getElementById('sn-go').onclick = go;
    document.getElementById('sn-input').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    drawList();
  }

  // ===== صرف مخزون العقود: الموظف يطلب، والمدير يعتمد وينفذ =====
  const issueView = { tab: 'wait', state: '' };
  const STATE = { pending: ['مستني الاعتماد', 'warn'], approved: ['معتمد ولسه ماتنفذش', 'warn'], executed: ['اتصرف', 'ok'], rejected: ['مرفوض', 'bad'], cancelled: ['ملغي', 'mute'] };
  async function contractIssue(preId = '') {
    loading();
    let reqs, contracts, products, warehousesList;
    try { [reqs, contracts, products, warehousesList] = await Promise.all(['requests', 'contracts', 'products', 'warehouses'].map((n) => repo.all(n))); }
    catch { viewEl.innerHTML = pageHead('صرف مخزون لعقد') + '<div class="empty">مش قادر أحمّل البيانات دلوقتي</div>'; return; }
    // الأرصدة والسيريالات للمدير بس (فيها التكلفة)
    const stock = boss() ? (await load()) : null;
    // الموظف مش بيقرأ قايمة المستخدمين
    const users = boss() ? stock.users : [{ id: session.uid, name: 'أنا' }];
    if (!here('stock.contractIssue')) return;
    const pById = new Map(products.map((p) => [p.id, p])), wname = (id) => warehousesList.find((w) => w.id === id)?.name || '—';
    const cById = new Map(contracts.map((c) => [c.id, c])), who = new Map(users.map((u) => [u.id, u.name || u.email || 'موظف']));
    const have = (l) => (stock ? balance(stock.movements, l.productId, l.warehouseId) : null);
    const active = contracts.filter((c) => c.schemaVersion === 2 && c.status === 'active');
    // البنود من طلب العقد (الموظف لا يقرأ بنود العقد لأن فيها التكلفة)
    const linesOf = (cid) => reqs.find((q) => q.id === cid)?.payload?.lines || [];
    const issues = reqs.filter((q) => q.type === 'issue').sort((a, b) => (b.requestedAt?.seconds || 0) - (a.requestedAt?.seconds || 0));
    const issuedQty = (cid, n) => sum(issues.filter((q) => q.status === 'executed' && q.payload.contractId === cid && q.payload.lineId === n), (q) => q.payload.qty);
    const open = (q) => ['pending', 'approved'].includes(q.status);
    const lines = (c) => linesOf(c.id).map((l, i) => ({ ...l, n: String(i + 1), left: l.qty - issuedQty(c.id, String(i + 1)), waiting: issues.some((q) => open(q) && q.payload.contractId === c.id && q.payload.lineId === String(i + 1)) }));
    const pending = active.map((c) => ({ c, lines: lines(c).filter((l) => l.left > 0) })).filter((x) => x.lines.length);
    const pname = (id) => pById.get(id)?.name || 'صنف';
    const lineOf = (q) => linesOf(q.payload.contractId)[Number(q.payload.lineId) - 1];
    const serialText = (q) => (q.payload.serialId ? q.payload.serialId.slice(q.payload.serialId.indexOf('_') + 1) : '');
    const isCancelled = (q) => cById.get(q.payload.contractId)?.status === 'cancelled';
    const day = (t) => (eventTime(t) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(eventTime(t))) : '');
    const delivered = sum(issues.filter((q) => q.status === 'executed'), (q) => q.payload.qty);
    viewEl.innerHTML = pageHead('صرف مخزون لعقد', 'تسليم بضاعة العقود المفعّلة من المخزن.')
      + kpis([['عقود مستنية تسليم', pending.length, '#f59e0b', `${sum(pending, (x) => sum(x.lines, (l) => l.left))} قطع`], ['طلبات مستنية اعتماد', issues.filter((q) => q.status === 'pending').length, '#8b5cf6', 'محتاجة المدير'], ['اتسلّم', delivered, '#22c55e', 'قطع على العقود']])
      + `<div class="fx-chiprow">${chips('is', [['wait', `مستنية تسليم · ${pending.length}`], ['req', `طلبات الصرف · ${issues.length}`]], issueView.tab)}</div><div id="ci-body"></div><small class="ferr" id="ci-msg"></small>`;
    const act = async (btn, fn) => {
      btn.disabled = true;
      try { await fn(); contractIssue(); }
      catch (err) { btn.disabled = false; document.getElementById('ci-msg').textContent = msgOf(err, 'العملية ما تمتش، جرّب تاني'); }
    };
    const deliver = (x) => {
      const free = x.lines.filter((l) => !l.waiting);
      const m = popup('تسليم بضاعة', `<div class="st-banner ok"><span><b>${hx(x.c.customerName)}</b></span>${stock ? '<b data-have></b>' : ''}</div>
        <label>البند<select data-line id="ci-line">${free.map((l) => `<option value="${l.n}">${hx(pname(l.productId))} — ${hx(wname(l.warehouseId))} (متبقي ${l.left})</option>`).join('')}</select></label>
        <label>الكمية<input id="ci-qty" type="number" min="1" step="1" value="1"></label>
        <label data-sn-box>السيريال<input id="ci-serial" list="ci-serials" placeholder="اختار أو اكتب السيريال"><datalist id="ci-serials"></datalist></label>
        <small class="ferr" data-msg></small><div class="fx-acts">${boss() ? '<button type="button" class="btn-primary" data-now>صرف على طول</button>' : ''}<button type="button" class="${boss() ? 'btn-small ghost' : 'btn-primary'}" id="ci-save">طلب بس</button></div>`);
      const line = () => free.find((l) => l.n === m.querySelector('#ci-line').value);
      const update = () => {
        const l = line(), tracked = !!pById.get(l.productId)?.trackSerial;
        m.querySelector('[data-sn-box]').hidden = !tracked;
        if (stock) {
          m.querySelector('[data-have]').textContent = `المتاح: ${have(l)}`;
          m.querySelector('#ci-serials').innerHTML = serialsOf(stock.serialEvents).filter((e) => e.productId === l.productId && e.warehouseId === l.warehouseId && e.status === 'in_stock').map((e) => `<option value="${hx(e.serial)}">`).join('');
        }
      };
      m.querySelector('#ci-line').onchange = update; update();
      const send = async (btn, now) => {
        const l = line(), tracked = !!pById.get(l.productId)?.trackSerial, serial = m.querySelector('#ci-serial').value.trim(), msg = m.querySelector('[data-msg]');
        const qty = Number(m.querySelector('#ci-qty').value);
        if (!Number.isInteger(qty) || qty < 1 || qty > l.left) { msg.textContent = `الكمية من 1 لـ${l.left}`; return; }
        if (tracked && !serial) { msg.textContent = 'اكتب السيريال'; return; }
        m.querySelectorAll('button').forEach((b) => b.disabled = true);
        let sent = false;
        try {
          await guard();
          const id = await ops.requestIssue({ clientId: x.c.clientId, contractId: x.c.id, lineId: l.n, qty, serial: tracked ? serial : '', productId: l.productId });
          sent = true;
          if (now) await ops.executeIssue(id);
          m.remove(); contractIssue();
        } catch (err) {
          const text = msgOf(err, 'مش قادر أبعت الطلب دلوقتي');
          if (sent) { m.remove(); issueView.tab = 'req'; await contractIssue(); document.getElementById('ci-msg').textContent = `الطلب اتسجل ومستني التنفيذ: ${text}`; return; }
          m.querySelectorAll('button').forEach((b) => b.disabled = false); msg.textContent = text;
        }
      };
      m.querySelector('#ci-save').onclick = (e) => send(e.target, false);
      const now = m.querySelector('[data-now]');
      if (now) now.onclick = (e) => send(e.target, true);
    };
    const drawWait = (host) => {
      host.innerHTML = !pending.length ? empty(active.length ? 'كل العقود المفعّلة اتصرفت' : 'مفيش عقود مفعّلة', 'العقد بيظهر هنا بعد ما يتعتمد ولحد ما بضاعته تتسلّم.') : `<div class="st-cards">${pending.map((x, i) => {
        const free = x.lines.filter((l) => !l.waiting), short_ = stock && free.length && free.every((l) => have(l) <= 0);
        return `<section class="dpanel st-wh" data-contract="${x.c.id}"><header><span><b>${hx(x.c.customerName)}</b><small>عقد بتاريخ ${dm(x.c.saleDate || x.c.startDate || day(x.c.createdAt))}</small></span><span class="cbadge warn">مستني تسليم</span></header>
          ${x.lines.map((l) => `<div class="st-item">${item(pById.get(l.productId), `<small>المتبقي ${l.left} من ${l.qty} · ${hx(wname(l.warehouseId))}</small>`)}${stock ? `<span class="${have(l) > 0 ? 'st-ok' : 'st-bad'}"><small>المتاح</small><b>${have(l)}</b></span>` : ''}</div>`).join('')}
          <button type="button" class="btn-primary" data-give="${i}" ${!free.length || short_ ? 'disabled' : ''}>${!free.length ? 'فيه طلب مستني الاعتماد' : short_ ? 'الرصيد مش كفاية' : 'سلّم البضاعة'}</button></section>`;
      }).join('')}</div>`;
      host.querySelectorAll('[data-give]').forEach((b) => b.onclick = () => deliver(pending[b.dataset.give]));
      if (preId) { const i = pending.findIndex((x) => x.c.id === preId); preId = ''; if (i >= 0 && !host.querySelector(`[data-give="${i}"]`).disabled) deliver(pending[i]); }
    };
    const slip = (q) => {
      const l = lineOf(q), c = cById.get(q.payload.contractId);
      doc('إذن تسليم بضاعة', [`العميل: ${hx(c?.customerName || '—')}`, `التاريخ: ${dmy(day(q.decidedAt || q.requestedAt))}`], ['الصنف', 'الكمية', 'السيريال', 'المخزن'],
        [[hx(pname(l?.productId)), q.payload.qty, hx(serialText(q) || '—'), hx(wname(l?.warehouseId))]], ['توقيع العميل', 'أمين المخزن'], '<p>استلمت البضاعة المذكورة بحالة سليمة.</p>');
    };
    const drawReqs = (host) => {
      const groups = { pending: (q) => open(q), executed: (q) => q.status === 'executed', closed: (q) => ['rejected', 'cancelled'].includes(q.status) };
      const list = issues.filter((q) => !issueView.state || groups[issueView.state](q));
      const count = (k) => issues.filter(groups[k]).length;
      const badge = (q) => `<span class="cbadge ${STATE[q.status]?.[1] || 'mute'}">${STATE[q.status]?.[0] || q.status}</span>`;
      const acts = (q) => `<span class="fx-row-acts">${boss() && open(q) && !isCancelled(q) ? `<button type="button" class="btn-small btn-primary" data-ok="${q.id}">اعتماد وصرف</button>` : ''}${boss() && q.status === 'pending' ? `<button type="button" class="btn-small ghost" data-no="${q.id}">رفض</button>` : ''}${q.requestedBy === session.uid && q.status === 'pending' && !boss() ? `<button type="button" class="btn-small ghost" data-cancel="${q.id}">إلغاء الطلب</button>` : ''}${q.status === 'executed' ? `<button type="button" class="btn-small ghost" data-slip="${q.id}">🖨 إذن تسليم</button>` : ''}${open(q) && isCancelled(q) ? '<small class="muted">العقد ملغي، مينفعش يتصرف</small>' : ''}</span>`;
      const what = (q) => `${hx(pname(lineOf(q)?.productId))}${serialText(q) ? `<br><small class="muted">سيريال ${hx(serialText(q))}</small>` : ''}`;
      host.innerHTML = `<div class="fx-chiprow">${chips('st', [['', 'الكل'], ['pending', `مستني الاعتماد · ${count('pending')}`], ['executed', `اتصرف · ${count('executed')}`], ['closed', `مرفوض وملغي · ${count('closed')}`]], issueView.state)}</div>`
        + (!list.length ? empty('مفيش طلبات') : both(['التاريخ', 'العميل', 'الصنف', 'الكمية', 'المخزن', 'بواسطة', 'الحالة', 'الإجراء'],
          list.map((q) => ({ q, attr: ` data-req="${q.id}"`, cells: [dm(day(q.requestedAt)), `<b>${hx(cById.get(q.payload.contractId)?.customerName || '—')}</b>`, what(q), q.payload.qty, hx(wname(lineOf(q)?.warehouseId)), hx(who.get(q.requestedBy) || '—'), badge(q), acts(q)] })),
          ({ q }) => `<span class="fx-top"><b>${hx(cById.get(q.payload.contractId)?.customerName || '—')}</b>${badge(q)}</span><span>${what(q)} × ${q.payload.qty}</span><span class="fx-sub"><span>${hx(wname(lineOf(q)?.warehouseId))} · ${hx(who.get(q.requestedBy) || '')}</span><span>${dm(day(q.requestedAt))}</span></span>${acts(q)}`));
      onChips(host, 'st', (v) => { issueView.state = v; drawReqs(host); });
      host.querySelectorAll('[data-ok]').forEach((b) => b.onclick = () => act(b, () => ops.executeIssue(b.dataset.ok)));
      host.querySelectorAll('[data-no]').forEach((b) => b.onclick = () => act(b, () => ops.decideRequest(b.dataset.no, false, '')));
      host.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = () => act(b, () => ops.cancelRequest(b.dataset.cancel)));
      host.querySelectorAll('[data-slip]').forEach((b) => b.onclick = () => slip(issues.find((q) => q.id === b.dataset.slip)));
    };
    const draw = () => (issueView.tab === 'req' ? drawReqs : drawWait)(document.getElementById('ci-body'));
    onChips(viewEl, 'is', (v) => { issueView.tab = v; draw(); });
    if (preId) issueView.tab = 'wait';
    draw();
  }

  return { warehouses, opening: openingPage, count: countPage, adjustments, transfers, reconcile, freeze, serialTrace, contractIssue };
}
