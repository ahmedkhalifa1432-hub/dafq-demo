// شاشات المنتجات والتصنيفات والماركات. الكتابة كلها من خلال ops، والقراءة من repo.
import { validateProduct, marginOf, UNITS, findDuplicate } from './products.js?v=05df65c7b266';
import { balance } from './stock.js?v=05df65c7b266';
import { ask, askDelete, tell } from './dialogs.js?v=05df65c7b266';

import { pageHead } from './page-head.js?v=05df65c7b266';
import { CAT_ICONS, guessIcon, iconSvg } from './cat-icons.js?v=05df65c7b266';
import { dmy, sum, chips, onChips, both, empty } from './ui-kit.js?v=05df65c7b266';
export function createCatalog({ viewEl, getRepo, getOps, getSession, popup, hx, fmt }) {
  const load = async (name) => (await getRepo().snap(name)).docs.map(d => ({ id: d.id, ...d.data() }));
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ar');
  const failText = (err, fallback) => (err.constructor.name === 'OpError' ? err.message : fallback);
  const head = (title, sub, btn) => pageHead(title, sub, btn);
  const kpi = (label, value, cls = '') => `<div class="kpi ${cls}"><span>${label}</span><b>${value}</b></div>`;
  const options = (values, all) => `<option value="">${all}</option>` + values.map(v => `<option value="${hx(v)}">${hx(v)}</option>`).join('');
  const act = (a, id, label) => `<button type="button" class="btn-small ghost" data-a="${a}" data-id="${id}">${label}</button>`;
  const uniq = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));

  const money0 = (v) => fmt(v).replace(/\.00$/, '');
  const catIcon = (cats, name, fallback = name) => cats.find(c => c.name === name)?.icon || guessIcon(name || fallback);
  const ico = (key) => `<i class="pr-ico">${iconSvg(key)}</i>`;
  const MOVE = { purchases: 'شراء', purchaseReturns: 'مرتجع مشتريات', cashSales: 'بيع كاش', salesReturns: 'مرتجع مبيعات', contractLines: 'صرف عقد', requests: 'صرف', payments: 'صرف', advances: 'صرف' };
  const TYPE = { transfer_in: 'تحويل وارد', transfer_out: 'تحويل صادر', adjust: 'تسوية جرد', opening: 'رصيد افتتاحي' };

  async function renderProducts(flash = '') {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const admin = getSession().isAdmin;
    const [products, cats, brands, moves, warehouses, balances] = await Promise.all(['products', 'categories', 'brands', 'stockMovements', 'warehouses', 'stockBalances'].map((n) => load(n).catch(() => [])));
    if (document.body.dataset.page !== 'products.items') return;
    products.sort(byName);
    const whIds = uniq(moves.map(m => m.warehouseId));
    const stockOf = (p) => whIds.reduce((s, w) => s + balance(moves, p.id, w), 0);
    const low = (p) => p.active !== false && p.minStock > 0 && stockOf(p) <= p.minStock;
    const catNames = uniq([...cats.filter(c => c.active !== false).map(c => c.name), ...products.map(p => p.category)]);
    const brandNames = uniq([...brands.filter(c => c.active !== false).map(c => c.name), ...products.map(p => p.brand)]);
    const active = products.filter(p => p.active !== false), stopped = products.length - active.length;
    const kp = (label, value, note, color, attr = '') => `<div class="kpi" style="--dc:${color}" ${attr}><span>${label}</span><b>${value}</b><small>${note}</small></div>`;
    const value = sum(balances, (b) => b.value || 0);

    viewEl.innerHTML = head('المنتجات', 'كل الأصناف بتصنيفها وماركتها وأسعارها ورصيدها.', admin ? '<button class="btn-primary" id="pr-new" type="button">+ صنف جديد</button>' : '')
      + `<div class="kpis st-kpis">${kp('عدد الأصناف', products.length, admin ? `${sum(products, stockOf)} قطع في المخازن` : '', '#3b82f6')}
        ${kp('النشطة', active.length, stopped ? `${stopped} موقوف` : 'مفيش موقوف', '#22c55e')}
        ${admin ? kp('تحت حد التنبيه', products.filter(low).length, `خلصان: ${active.filter(p => stockOf(p) <= 0).length} · دوس للفلترة`, '#8b5cf6', 'id="pr-low" role="button" tabindex="0"')
          + kp('قيمة المخزون بالتكلفة', money0(value), `قيمته بالبيع ${money0(sum(products, (p) => Math.max(0, stockOf(p)) * (p.sellPrice || 0)))}`, '#f59e0b') : ''}</div>
      <section class="dpanel pr-filters">
        <label>بحث<input id="pr-search" placeholder="اسم، كود، باركود، موديل"></label>
        <label>التصنيف<select id="pr-cat">${options(catNames, 'كل التصنيفات')}</select></label>
        <label>الماركة<select id="pr-brand">${options(brandNames, 'كل الماركات')}</select></label>
        <label>الحالة<select id="pr-status"><option value="">الكل</option><option value="on">نشط</option><option value="off">موقوف</option>${admin ? '<option value="low">تحت حد التنبيه</option>' : ''}</select></label>
      </section>
      <p class="muted" id="pr-msg">${hx(flash)}</p>
      <div id="pr-body"></div>`;

    const $ = (id) => viewEl.querySelector('#' + id);
    const state = (p) => `<span class="cbadge ${p.active === false ? 'mute' : 'ok'}">${p.active === false ? 'موقوف' : 'نشط'}</span>`;
    const margin = (p) => `<span class="${marginOf(p) < 0 ? 'by-red' : 'by-green'}"><bdi dir="ltr">${money0(marginOf(p))}</bdi></span>${p.costPrice ? ` <span class="cbadge ${marginOf(p) < 0 ? 'bad' : 'ok'}">${Math.round(marginOf(p) / p.costPrice * 1000) / 10}%</span>` : ''}`;
    const stock = (p) => `<b>${stockOf(p)} ${hx(p.unit)}</b>${low(p) ? ' <span class="cbadge bad">قرب يخلص</span>' : ''}`;
    const acts = (p) => `<span class="fx-row-acts"><button type="button" class="btn-small ghost" data-a="view" data-id="${p.id}">عرض</button>${admin ? `<button type="button" class="btn-small ghost" data-a="edit" data-id="${p.id}">تعديل</button><details class="fx-more"><summary aria-label="المزيد">⋯</summary><div>${act('power', p.id, p.active === false ? 'تفعيل الصنف' : 'إيقاف الصنف')}<button type="button" class="btn-small ghost ca-del" data-a="del" data-id="${p.id}">حذف</button></div></details>` : ''}</span>`;
    const draw = () => {
      const q = $('pr-search').value.trim().toLowerCase(), cat = $('pr-cat').value, brand = $('pr-brand').value, st = $('pr-status').value;
      const list = products.filter(p => (!q || [p.name, p.sku, p.barcode, p.model].join(' ').toLowerCase().includes(q))
        && (!cat || p.category === cat) && (!brand || p.brand === brand)
        && (!st || (st === 'low' ? low(p) : (st === 'off') === (p.active === false))));
      const name = (p) => `<span class="pr-name">${ico(catIcon(cats, p.category, p.name))}<span class="fx-who"><b>${hx(p.name)}</b>${p.model ? `<small>${hx(p.model)}</small>` : ''}</span></span>`;
      $('pr-body').innerHTML = !list.length ? empty('مفيش أصناف') : `<section class="dpanel">${both(['الصنف', 'الكود', 'التصنيف', 'الماركة', ...(admin ? ['التكلفة'] : []), 'البيع', ...(admin ? ['الهامش', 'الرصيد'] : []), 'الحالة', 'الإجراء'],
        list.map((p) => ({ p, attr: ` data-row="${p.id}"`, cells: [name(p), hx(p.sku) || '—', hx(p.category) || '—', hx(p.brand) || '—', ...(admin ? [money0(p.costPrice)] : []), `<b>${money0(p.sellPrice)}</b>`, ...(admin ? [margin(p), stock(p)] : []), state(p), acts(p)] })),
        ({ p }) => `<span class="fx-top">${name(p)}${state(p)}</span><small class="muted">${[hx(p.sku), hx(p.category), hx(p.brand)].filter(Boolean).join(' · ')}</small>
          <span class="st-mini">${admin ? `<span><small>التكلفة</small><b>${money0(p.costPrice)}</b></span>` : ''}<span class="pr-price"><small>البيع</small><b>${money0(p.sellPrice)}</b></span>${admin ? `<span><small>الهامش</small><b>${margin(p)}</b></span><span><small>الرصيد</small>${stock(p)}</span>` : ''}</span>${acts(p)}`)}</section>`;
    };
    ['pr-search', 'pr-cat', 'pr-brand', 'pr-status'].forEach(id => $(id).oninput = draw);
    draw();
    const view = (p) => {
      const whName = (id) => warehouses.find(w => w.id === id)?.name || 'مخزن';
      const have = whIds.map(w => [w, balance(moves, p.id, w)]).filter(([, q]) => q);
      const last = moves.filter(m => m.productId === p.id && m.delta).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.at?.seconds || 0) - (a.at?.seconds || 0)).slice(0, 8);
      popup(hx(p.name), admin ? `<p class="muted">الرصيد في كل مخزن</p>${have.map(([w, q]) => `<div class="sl-row"><span>${hx(whName(w))}</span><b>${q} ${hx(p.unit)}</b></div>`).join('') || '<small class="muted">مفيش رصيد</small>'}
        <p class="muted">آخر الحركات</p>${last.map(m => `<div class="sl-row"><span>${TYPE[m.type] || MOVE[m.sourceType] || 'حركة'} · ${dmy(m.date)}</span><b class="${m.delta > 0 ? 'by-green' : 'by-red'}"><bdi dir="ltr">${m.delta > 0 ? '+' : '−'}${Math.abs(m.delta)}</bdi></b></div>`).join('') || '<small class="muted">مفيش حركات</small>'}`
        : [['الكود', hx(p.sku) || '—'], ['التصنيف', hx(p.category) || '—'], ['الماركة', hx(p.brand) || '—'], ['الموديل', hx(p.model) || '—']].map(([k, v]) => `<div class="sl-row"><span>${k}</span><b>${v}</b></div>`).join(''));
    };
    const form = (p) => openForm(p, { products, catNames, brandNames });
    if (admin) {
      $('pr-new').onclick = () => form(null);
      $('pr-low').onclick = () => { $('pr-status').value = $('pr-status').value === 'low' ? '' : 'low'; draw(); };
    }
    $('pr-body').onclick = async (e) => {
      const btn = e.target.closest('[data-a]');
      if (!btn) return;
      const p = products.find(x => x.id === btn.dataset.id);
      if (btn.dataset.a === 'view') return view(p);
      if (btn.dataset.a === 'edit') return form(p);
      if (btn.dataset.a === 'del' && !await askDelete(`المنتج «${p.name}»`)) return;
      btn.disabled = true;
      try {
        if (btn.dataset.a === 'del') await getOps().deleteProduct(p.id);
        else await getOps().setProductActive(p.id, p.active === false);
        renderProducts();
      } catch (err) { btn.disabled = false; tell(failText(err, 'مش قادر أنفذ دلوقتي')); }
    };
  }

  function openForm(p, { products, catNames, brandNames }) {
    const money = (v) => (v == null ? '' : (v / 100).toFixed(2));
    const field = (k, label, value, attr = '') => `<label>${label}<input data-f="${k}" value="${hx(value)}" ${attr}><small class="ferr" data-e="${k}"></small></label>`;
    const num = 'type="number" step="0.01" min="0" inputmode="decimal"';
    const list = (id, values) => `<datalist id="${id}">${values.map(v => `<option value="${hx(v)}">`).join('')}</datalist>`;
    const hint = (k, label, value, attr, note) => `<label>${label}<input data-f="${k}" value="${hx(value)}" ${attr}><small class="muted">${note}</small><small class="ferr" data-e="${k}"></small></label>`;
    const composed = (c, br, m) => (br || m ? [c, br, m].filter(Boolean).join(' ').trim().replace(/\s+/g, ' ') : '');
    const custom = !!p && p.name !== composed(p.category, p.brand, p.model);
    const open = p && (p.barcode || p.minPrice || p.wholesalePrice || p.packQty || p.minStock || p.trackSerial || p.notes);
    const bg = popup(p ? 'تعديل صنف' : 'صنف جديد',
      `<div class="pr-form"><div class="pr-three">${hint('category', 'التصنيف · نوع الحاجة', p?.category, 'list="dl-cat" placeholder="اختار أو اكتب"', 'موبايلات، غسالات، تلاجات…')}
        ${hint('brand', 'الماركة · الشركة', p?.brand, 'list="dl-brand" placeholder="اختار أو اكتب"', 'أبل، سامسونج، توشيبا…')}
        ${hint('model', 'الموديل · الطراز', p?.model, '', 'زي ما مكتوب على العلبة')}</div>
      <div class="pr-auto" hidden><span><small>اسم الصنف (بيتركب لوحده)</small><b></b></span><button type="button" class="rp-link" data-edit-name>تعديل</button></div>
      <div class="pr-nm">${field('name', 'اسم الصنف', custom ? p.name : '', 'placeholder="اكتب الاسم، أو سيبه يتركب من اللي فوق"')}</div>
      <div class="pr-two">${field('costPrice', 'سعر التكلفة (ج.م)', money(p?.costPrice), num)}${field('sellPrice', 'سعر البيع (ج.م)', money(p?.sellPrice), num)}</div>
      <div class="pr-profit" hidden><span>الربح في القطعة</span><b></b></div>
      <details class="pr-more" ${open ? 'open' : ''}><summary>تفاصيل أكتر <small>الكود · الجملة · العبوة · التنبيه · السيريال</small></summary>
        <div class="pr-three">${field('sku', 'كود الصنف', p?.sku, 'placeholder="تلقائي لو سبته فاضي"')}${field('barcode', 'الباركود', p?.barcode, 'inputmode="numeric" placeholder="اختياري"')}
          <label>الوحدة<select data-f="unit">${UNITS.map(u => `<option ${u === p?.unit ? 'selected' : ''}>${u}</option>`).join('')}</select><small class="ferr" data-e="unit"></small></label></div>
        <div class="pr-two">${field('minPrice', 'أقل سعر بيع', money(p?.minPrice || undefined), num + ' placeholder="اختياري"')}${field('wholesalePrice', 'سعر الجملة', money(p?.wholesalePrice || undefined), num + ' placeholder="اختياري"')}</div>
        <div class="pr-three">${field('packQty', 'عدد القطع في العبوة', p?.packQty || '', 'type="number" min="0" step="1" inputmode="numeric" placeholder="اختياري"')}${field('packPrice', 'سعر العبوة', money(p?.packPrice || undefined), num + ' placeholder="اختياري"')}${field('minStock', 'نبهني لما الرصيد يوصل', p?.minStock || '', 'type="number" min="0" step="1" inputmode="numeric" placeholder="اختياري"')}</div>
        <label class="by-check"><input type="checkbox" data-f="trackSerial" ${p?.trackSerial ? 'checked' : ''}> يتتبع بالرقم التسلسلي (سيريال)</label>
        <label>ملاحظات<textarea data-f="notes" rows="2" placeholder="اختياري">${hx(p?.notes)}</textarea></label></details></div>`
      + list('dl-cat', catNames) + list('dl-brand', brandNames)
      + `<small class="ferr" data-msg></small><div class="by-two pr-save"><button type="button" class="btn-primary" data-ok>${p ? 'حفظ التعديل' : 'حفظ الصنف'}</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>`);
    const at = (k) => bg.querySelector(`[data-f="${k}"]`);
    let typing = custom;
    const live = () => {
      const auto = composed(at('category').value.trim(), at('brand').value.trim(), at('model').value.trim());
      const card = bg.querySelector('.pr-auto');
      card.hidden = typing || !auto; card.querySelector('b').textContent = auto;
      bg.querySelector('.pr-nm').hidden = !card.hidden;
      const cost = Number(at('costPrice').value), price = Number(at('sellPrice').value), box = bg.querySelector('.pr-profit');
      box.hidden = !(at('costPrice').value && at('sellPrice').value);
      box.classList.toggle('bad', price < cost);
      box.querySelector('b').textContent = `${money0(Math.round((price - cost) * 100))} ج.م${cost ? ` · ${Math.round((price - cost) / cost * 1000) / 10}%` : ''}`;
    };
    ['category', 'brand', 'model', 'costPrice', 'sellPrice'].forEach(k => at(k).addEventListener('input', live));
    bg.querySelector('[data-edit-name]').onclick = () => { typing = true; at('name').value = bg.querySelector('.pr-auto b').textContent; live(); at('name').focus(); };
    bg.querySelector('[data-cancel]').onclick = () => bg.remove();
    live();
    const ok = bg.querySelector('[data-ok]'), msg = bg.querySelector('[data-msg]');
    ok.onclick = async () => {
      const f = {};
      bg.querySelectorAll('[data-f]').forEach(x => f[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value);
      bg.querySelectorAll('[data-e]').forEach(x => x.textContent = '');
      msg.textContent = '';
      const r = validateProduct({ ...f, allowBelowCost: true });
      if (!r.ok) { for (const k in r.errors) bg.querySelector(`[data-e="${k}"]`).textContent = r.errors[k]; msg.textContent = 'راجع الخانات المعلّمة'; if (['unit', 'minStock', 'minPrice', 'wholesalePrice', 'packQty', 'packPrice'].some(k => r.errors[k])) bg.querySelector('.pr-more').open = true; return; }
      const duplicate = findDuplicate(r.product, products, p?.id);
      if (duplicate) { msg.textContent = duplicate; return; }
      if (r.product.sellPrice < r.product.costPrice && !await ask('سعر البيع أقل من التكلفة', 'تحفظ المنتج بالسعر ده؟', 'حفظ')) return;
      ok.disabled = true;
      msg.textContent = 'جاري الحفظ...';
      try {
        const ops = getOps();
        if (p) await ops.updateProduct(p.id, r.product);
        else await ops.addProduct(r.product);
        await ops.ensureTag('categories', r.product.category);
        await ops.ensureTag('brands', r.product.brand);
        renderProducts('تم الحفظ ✓');
      } catch (err) { ok.disabled = false; msg.textContent = failText(err, 'مش قادر أحفظ الصنف دلوقتي'); }
    };
  }

  // التصنيفات والماركات: صفحة واحدة بتابين
  const KIND = { categories: { field: 'category', one: 'تصنيف', many: 'التصنيفات', new: 'تصنيف جديد', save: 'حفظ التصنيف' }, brands: { field: 'brand', one: 'ماركة', many: 'الماركات', new: 'ماركة جديدة', save: 'حفظ الماركة' } };
  const hue = (name) => [...String(name)].reduce((t, c) => t + c.charCodeAt(0), 0) % 360;
  const letter = (name) => `<i class="pr-ico pr-letter" style="--h:${hue(name)}">${hx(String(name).trim().charAt(0))}</i>`;

  function tagForm(col, tag, name, done) {
    const k = KIND[col], cat = col === 'categories';
    let icon = tag?.icon || guessIcon(tag?.name || name), chosen = !!tag?.icon;
    const bg = popup(tag ? `تعديل ${k.one}` : k.new, `<label>اسم ${cat ? 'التصنيف' : 'الماركة'}<input data-new value="${hx(tag?.name ?? name)}"></label>
      ${cat ? `<p class="muted">الأيقونة · اتختارت لوحدها من الاسم وتقدر تغيرها</p><div class="pr-icons">${CAT_ICONS.map(x => `<button type="button" data-icon="${x.key}">${iconSvg(x.key)}<small>${x.label}</small></button>`).join('')}</div>` : ''}
      <div class="pr-preview"></div>${tag ? '<small class="muted">الاسم الجديد هيتغير على كل الأصناف اللي تحته.</small>' : ''}<small class="ferr" data-msg></small>
      <div class="by-two pr-save"><button type="button" class="btn-primary" data-ok>${k.save}</button><button type="button" class="btn-small ghost" data-cancel>إلغاء</button></div>`);
    const input = bg.querySelector('[data-new]');
    const live = () => {
      const n = input.value.trim();
      if (!chosen) icon = guessIcon(n);
      bg.querySelectorAll('[data-icon]').forEach(b => b.classList.toggle('on', b.dataset.icon === icon));
      bg.querySelector('.pr-preview').innerHTML = `${cat ? ico(icon) : letter(n || '؟')}<span class="fx-who"><b>${hx(n)}</b><small>${cat ? 'كده هتظهر جنب أصناف التصنيف' : 'كده هتظهر في القايمة'}</small></span>`;
    };
    input.oninput = live;
    bg.querySelectorAll('[data-icon]').forEach(b => b.onclick = () => { icon = b.dataset.icon; chosen = true; live(); });
    bg.querySelector('[data-cancel]').onclick = () => bg.remove();
    live();
    bg.querySelector('[data-ok]').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const left = await getOps().saveTag(col, tag?.id || '', input.value, tag?.name || '', cat ? icon : '');
        bg.remove(); done(left ? `تم، بس ${left} صنف قديم محتاج تفتحه وتحفظه من «تعديل»` : 'تم ✓');
      } catch (err) { e.target.disabled = false; bg.querySelector('[data-msg]').textContent = failText(err, 'مش قادر أحفظ دلوقتي'); }
    };
  }

  async function renderTags(col = 'categories', flash = '') {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const [cats, brands, products, moves] = await Promise.all(['categories', 'brands', 'products', 'stockMovements'].map((n) => load(n).catch(() => [])));
    if (!['products.categories', 'products.brands'].includes(document.body.dataset.page)) return;
    // أسماء مكتوبة على أصناف ومش متسجلة في القائمة
    const rowsOf = (tags, field) => {
      const rows = [...tags];
      for (const name of uniq(products.map(p => p[field]))) if (!rows.some(t => t.name === name)) rows.push({ id: '', name, active: true });
      return rows.sort(byName);
    };
    const all = { categories: rowsOf(cats, 'category'), brands: rowsOf(brands, 'brand') };
    const k = KIND[col], rows = all[col], cat = col === 'categories';
    const under = (t) => products.filter(p => p[k.field] === t.name);
    const again = (text) => renderTags(col, text);
    viewEl.innerHTML = head('التصنيفات والماركات', 'سجّلها مرة واحدة واختارها وإنت بتضيف الصنف.', '')
      + `<div class="pr-tabs">${chips('tab', Object.entries(KIND).map(([key, v]) => [key, `${v.many} · ${all[key].length}`]), col)}</div>
      <div class="pr-add"><input id="tg-name" placeholder="اسم ${k.one} جديد"><button class="btn-primary" id="tg-add" type="button">إضافة</button></div><small id="tg-msg" class="muted">${hx(flash)}</small>
      <div id="tg-body">${!rows.length ? empty(`مفيش ${k.many} بعد`) : `<section class="dpanel">${both(['الاسم', 'عدد الأصناف', 'الحالة', 'الإجراء'],
        rows.map((t, i) => {
          const name = `<span class="pr-name">${cat ? ico(t.icon || guessIcon(t.name)) : letter(t.name)}<b>${hx(t.name)}</b></span>`;
          const count = `<button type="button" class="rp-link" data-a="items" data-id="${i}">${under(t).length}</button>`;
          const state = `<span class="cbadge ${t.active === false ? 'mute' : 'ok'}">${t.active === false ? 'موقوف' : 'نشط'}</span>`;
          const acts = `<span class="fx-row-acts">${act('edit', i, 'تعديل')}${t.id ? `${act('power', i, t.active === false ? 'تفعيل' : 'إيقاف')}${act('del', i, 'حذف')}` : ''}</span>`;
          return { name, count, state, acts, cells: [name, count, state, acts] };
        }), (r) => `<span class="fx-top">${r.name}${r.state}</span><span><small class="muted">عدد الأصناف:</small> ${r.count}</span>${r.acts}`)}</section>`}</div>`;
    const msg = viewEl.querySelector('#tg-msg');
    onChips(viewEl, 'tab', (v) => renderTags(v));
    viewEl.querySelector('#tg-add').onclick = () => tagForm(col, null, viewEl.querySelector('#tg-name').value.trim(), again);
    viewEl.querySelectorAll('[data-a]').forEach(btn => btn.onclick = async () => {
      const t = rows[Number(btn.dataset.id)];
      if (btn.dataset.a === 'edit') return tagForm(col, t, t.name, again);
      if (btn.dataset.a === 'items') {
        const list = under(t), whs = uniq(moves.map(m => m.warehouseId));
        popup(`أصناف ${hx(t.name)} · ${list.length}`, list.map(p => `<div class="sl-row"><span class="pr-name">${ico(catIcon(cats, p.category, p.name))}<span class="fx-who"><b>${hx(p.name)}</b><small>${[hx(p.category), hx(p.sku)].filter(Boolean).join(' · ')}</small></span></span>${getSession().isAdmin ? `<b>${whs.reduce((n, w) => n + balance(moves, p.id, w), 0)} ${hx(p.unit)}</b>` : ''}</div>`).join('') || '<small class="muted">مفيش أصناف</small>');
        return;
      }
      if (btn.dataset.a === 'del' && !await askDelete(`«${t.name}»`)) return;
      btn.disabled = true;
      try {
        if (btn.dataset.a === 'del') await getOps().deleteTag(col, t.id);
        else await getOps().setTagActive(col, t.id, t.active === false);
        again('تم ✓');
      } catch (err) { btn.disabled = false; msg.textContent = failText(err, 'مش قادر أنفذ دلوقتي'); }
    });
  }

  return {
    renderProducts,
    renderCategories: () => renderTags('categories'),
    renderBrands: () => renderTags('brands'),
  };
}
