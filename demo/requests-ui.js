// شاشة «مطلوب للعملاء»: الزبون عايز صنف مش متوفر → نسجله → نطلبه من المورد → يوصل → يبقى عقد
import { STATUSES, newRequest, moveRequest, movesFor, canApprove, groupBySupplier, supplierMessage, requestStats, topWanted, payBehavior, behaviorText, lastPurchase, DEFAULT_OPENING, DEFAULT_CLOSING } from './requests.js?v=311f7f0b9a73';

const TABS = [['all', 'الكل'], ['pending', 'مستني اعتماد'], ['new', 'جديد'], ['ordered', 'من المورد'], ['arrived', 'وصل'], ['delivered', 'اتسلم'], ['cancelled', 'اتلغى'], ['rejected', 'اترفض']];
const WHO = [['', 'كل العملاء'], ['good', 'المنتظمين بس'], ['late', 'اللي عليهم متأخرات'], ['none', 'مش عملاء']];

export function createRequests(ctx) {
  const { viewEl, popup, tell, ask, fmt, hx, todayStr, session, repo, ops } = ctx;
  const isAdmin = () => !!session.isAdmin;
  const mayApprove = () => canApprove(session);
  const say = (err, fallback) => (err?.constructor?.name === 'OpError' ? err.message : fallback);
  const money = (v) => fmt(v).replace(/\.00$/, '');
  const bd = (v) => `<bdi>${hx(v)}</bdi>`;
  const num = (v) => bd(Number(v || 0).toLocaleString('en-US'));

  const ago = (d, today) => {
    if (!d) return '—';
    const days = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000);
    if (days <= 0) return 'النهارده';
    if (days === 1) return 'إمبارح';
    if (days < 11) return `من ${bd(days)} ${days === 2 ? 'يومين' : 'أيام'}`;
    if (days < 30) return `من ${bd(days)} يوم`;
    const m = Math.round(days / 30);
    return m === 1 ? 'من شهر' : m === 2 ? 'من شهرين' : `من ${bd(m)} شهور`;
  };

  let state = { tab: 'new', q: '', who: '', picked: new Set(), view: 'list' };
  let d = null; // البيانات المحمّلة

  async function load() {
    const nope = () => [];
    const [reqs, clients, products, suppliers, contracts, installments, invoices, balances] = await Promise.all([
      repo.all('itemRequests'), repo.all('clients'), repo.all('products'),
      repo.all('suppliers').catch(nope), repo.all('contracts'), repo.all('installments'),
      isAdmin() ? repo.all('purchaseInvoices').catch(nope) : Promise.resolve([]),
      repo.all('stockBalances').catch(nope),
    ]);
    const today = todayStr();
    // الرصيد مخزّن لكل مخزن على حدة بمفتاح «مخزن_منتج»، فبنجمعه على مستوى المنتج
    const stock = new Map();
    for (const b of balances) {
      const pid = String(b.id || '').split('_').slice(1).join('_');
      if (pid) stock.set(pid, (stock.get(pid) || 0) + Number(b.qty || 0));
    }
    d = {
      today, reqs, invoices, stock,
      client: new Map(clients.map((c) => [c.id, c])),
      product: new Map(products.map((p) => [p.id, p.name || ''])),
      supplier: new Map(suppliers.map((s) => [s.id, s])),
      behavior: payBehavior(contracts, installments, today),
    };
  }

  // اسم العميل ورقمه: من ملف العميل لو مسجل، وإلا من الطلب نفسه
  const whoOf = (r) => {
    const c = r.clientId ? d.client.get(r.clientId) : null;
    return { id: r.clientId, name: c ? c.name : r.name, phone: c ? c.phone : r.phone, known: !!c };
  };
  const itemOf = (r) => (r.productId ? d.product.get(r.productId) || r.item || '—' : r.item || '—');
  const behOf = (r) => behaviorText(r.clientId ? d.behavior.get(r.clientId) : undefined);

  const rows = () => {
    const q = state.q.trim().toLowerCase();
    return d.reqs
      .filter((r) => (state.tab === 'all' ? true : (r.status || 'new') === state.tab))
      .filter((r) => {
        if (!state.who) return true;
        const t = behOf(r).tone;
        return state.who === 'late' ? t === 'late' || t === 'soso' : t === state.who;
      })
      .filter((r) => {
        if (!q) return true;
        const w = whoOf(r);
        return [itemOf(r), w.name, w.phone].some((v) => String(v || '').toLowerCase().includes(q));
      })
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  };

  const payChip = (r) => { const b = behOf(r); return `<span class="rq-pay ${b.tone}"><i></i>${hx(b.text)}</span>`; };
  const stChip = (r) => {
    const s = r.status || 'new';
    const tone = s === 'arrived' ? 'ok' : s === 'ordered' || s === 'pending' ? 'warn' : s === 'rejected' ? 'bad' : '';
    const label = s === 'arrived' ? 'وصل — كلّمه' : STATUSES[s] || s;
    return `<span class="mx-st ${tone}">${hx(label)}</span>`;
  };
  // رصيد المخزن بيتقرا للمدير بس، فللموظف بنكتفي بإن الصنف مسجل
  const stockNote = (r) => {
    if (!r.productId) return 'اسم حر · مش مسجل في المنتجات';
    if (!d.stock.size) return 'مسجل في المنتجات';
    const q = d.stock.get(r.productId) || 0;
    return q > 0 ? `مسجل في المنتجات · <b style="color:var(--ok)">متوفر ${num(q)}</b>` : 'مسجل في المنتجات · مش متوفر';
  };
  // الطلب اللي سجله موظف أو مندوب بيستنى اعتماد
  const approveBtns = (r) => (r.status === 'pending' && mayApprove()
    ? `<button type="button" class="mx-btn p" data-ok="${hx(r.id)}">اعتمد</button><button type="button" class="mx-btn r" data-no="${hx(r.id)}">ارفض</button>`
    : '');
  const waBtn = (r, cls = '') => {
    const w = whoOf(r);
    const link = ctx.waLink(w.phone, r.status === 'arrived' ? `أهلاً ${w.name || ''}، ${itemOf(r)} وصل عندنا. تحب تعدي المعرض؟` : '');
    return link ? `<a class="mx-btn wa ${cls}" target="_blank" rel="noopener" href="${hx(link)}">واتساب</a>` : '';
  };

  // ===== القايمة =====
  function renderList() {
    state.view = 'list';
    const list = rows(), st = requestStats(d.reqs);
    const wanted = topWanted(d.reqs, { products: d.product });
    const pick = isAdmin() && state.tab === 'new';
    const counts = { all: d.reqs.length, ...Object.fromEntries(Object.keys(STATUSES).map((k) => [k, d.reqs.filter((r) => (r.status || 'new') === k).length])) };

    const hint = wanted.length ? `<div class="rq-hint"><p><b>${bd(wanted[0].count)} عملاء</b> مستنيين «${hx(wanted[0].label)}»${wanted.length > 1 ? ` و<b>${bd(wanted.length - 1)}</b> صنف تاني عليه طلبات` : ''}.</p>${isAdmin() ? '<button type="button" class="mx-btn p" id="rq-buy">اعمل فاتورة شراء</button>' : ''}</div>` : '';

    const head = pick
      ? `<tr><th class="pick"></th><th>الصنف المطلوب</th><th>العميل</th><th>انتظامه</th><th>آخر سعر اشتريت بيه</th><th>من إمتى</th></tr>`
      : `<tr><th>الصنف المطلوب</th><th>العميل</th><th>انتظامه</th><th>الحالة</th><th>من إمتى</th><th></th></tr>`;

    const price = (r) => {
      if (!isAdmin()) return '—';
      const last = r.productId ? lastPurchase(r.productId, d.invoices) : null;
      if (!last) return '<span class="mx-st warn">أول مرة — تختار المورد</span>';
      const s = d.supplier.get(last.supplierId);
      return `<b>${num(last.unit)}</b><small class="rq-sub">من ${hx(s ? s.name : 'مورد')} · ${ago(last.date, d.today)}</small>`;
    };

    const body = list.map((r) => {
      const w = whoOf(r), on = state.picked.has(r.id);
      const cells = pick
        ? `<td class="pick"><input type="checkbox" class="rq-chk" data-pick="${hx(r.id)}" ${on ? 'checked' : ''}></td>
           <td class="rq-item">${hx(itemOf(r))}<small>${stockNote(r)}</small></td>
           <td class="rq-who">${hx(w.name || '—')}<small>${bd(w.phone || '')}</small></td>
           <td>${payChip(r)}</td><td>${price(r)}</td><td>${ago(r.date, d.today)}</td>`
        : `<td class="rq-item">${hx(itemOf(r))}<small>${stockNote(r)}</small></td>
           <td class="rq-who">${hx(w.name || '—')}<small>${bd(w.phone || '')}${r.byName ? ` · سجّله: ${hx(r.byName)}` : ''}</small></td>
           <td>${payChip(r)}</td><td>${stChip(r)}</td><td>${ago(r.date, d.today)}</td>
           <td><div class="rq-acts">${approveBtns(r)}<button type="button" class="mx-btn" data-more="${hx(r.id)}">⋯</button>${r.status === 'pending' ? '' : waBtn(r)}${r.status === 'arrived' && r.clientId ? `<button type="button" class="mx-btn p" data-deal="${hx(r.id)}">اعمله عقد</button>` : ''}</div></td>`;
      return `<tr class="${on ? 'on' : ''}">${cells}</tr>`;
    }).join('');

    const cards = list.map((r) => {
      const w = whoOf(r), b = behOf(r), on = state.picked.has(r.id);
      return `<div class="mx-card ${on ? 'on' : ''}">
        <div class="rq-ch">${pick ? `<input type="checkbox" class="rq-chk" data-pick="${hx(r.id)}" ${on ? 'checked' : ''}>` : ''}<div><b>${hx(itemOf(r))}</b><small>${hx(w.name || '—')}${w.phone ? ` · ${bd(w.phone)}` : ''}</small></div>${pick ? '' : stChip(r)}</div>
        <div class="rq-cmeta"><span class="rq-pay ${b.tone}"><i></i>${hx(b.text)}</span><span class="when">${ago(r.date, d.today)}</span></div>
        ${pick ? '' : `<div class="rq-cacts">${approveBtns(r)}${r.status === 'pending' ? '' : waBtn(r)}${r.status === 'arrived' && r.clientId ? `<button type="button" class="mx-btn p" data-deal="${hx(r.id)}">اعمله عقد</button>` : ''}<button type="button" class="mx-btn" data-more="${hx(r.id)}">⋯</button></div>`}
      </div>`;
    }).join('');

    const bar = pick && state.picked.size
      ? `<div class="rq-actbar"><div><b>${bd(state.picked.size)} ${state.picked.size === 1 ? 'طلب متعلّم' : 'طلبات متعلّمة'}</b><small>هيتقسموا على ${bd(groupsNow().length)} ${groupsNow().length === 1 ? 'مورد' : 'موردين'}</small></div><button type="button" class="mx-btn p" id="rq-go">اطلب من الموردين ←</button></div>`
      : '';

    viewEl.innerHTML = `<div class="rq-wrap">
      <div class="mx-top"><h2>مطلوب للعملاء</h2><button type="button" class="mx-btn p" id="rq-new"><span class="mx-only-wide">+ طلب جديد</span><span class="mx-only-phone">+ طلب</span></button></div>
      <div class="rq-sum">
        ${mayApprove() && st.pending ? `<div class="t-warn"><small>مستني اعتمادك</small><b>${bd(st.pending)}</b></div>` : `<div><small>مستني تشوفه</small><b>${bd(st.new)}</b></div>`}
        <div class="t-ok"><small>متاح دلوقتي</small><b>${bd(st.arrived)}</b></div>
        <div class="t-warn"><small>طلبته من المورد</small><b>${bd(st.ordered)}</b></div>
      </div>
      ${hint}
      <div class="mx-tabs">${TABS.filter(([k]) => k !== 'rejected' || counts.rejected).map(([k, t]) => `<button type="button" data-tab="${k}" class="${state.tab === k ? 'on' : ''}">${t}${counts[k] ? ` <b>${bd(counts[k])}</b>` : ''}</button>`).join('')}</div>
      <div class="rq-bar">
        <input type="search" id="rq-q" placeholder="دور بالصنف أو اسم العميل أو رقمه" value="${hx(state.q)}">
        <select id="rq-who">${WHO.map(([k, t]) => `<option value="${k}" ${state.who === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </div>
      ${pick && list.length ? `<div class="rq-pickbar"><label><input type="checkbox" class="rq-chk" id="rq-all" ${state.picked.size === list.length ? 'checked' : ''}><span>اختار الكل</span></label><small>${bd(state.picked.size)} من ${bd(list.length)}</small></div>` : ''}
      ${list.length ? `<table class="rq-tbl"><thead>${head}</thead><tbody>${body}</tbody></table><div class="rq-cards">${cards}</div>` : '<div class="empty">مفيش طلبات هنا.</div>'}
      ${bar}
    </div>`;

    const $ = (s) => viewEl.querySelector(s);
    viewEl.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { state.tab = b.dataset.tab; state.picked.clear(); renderList(); });
    $('#rq-new').onclick = () => renderForm();
    const q = $('#rq-q');
    q.oninput = () => { state.q = q.value; const at = q.selectionStart; renderList(); const n = viewEl.querySelector('#rq-q'); n.focus(); n.setSelectionRange(at, at); };
    $('#rq-who').onchange = (e) => { state.who = e.target.value; renderList(); };
    $('#rq-buy') && ($('#rq-buy').onclick = () => ctx.openPurchase());
    viewEl.querySelectorAll('[data-pick]').forEach((c) => c.onchange = () => { c.checked ? state.picked.add(c.dataset.pick) : state.picked.delete(c.dataset.pick); renderList(); });
    $('#rq-all') && ($('#rq-all').onclick = () => { const all = $('#rq-all').checked; state.picked = new Set(all ? list.map((r) => r.id) : []); renderList(); });
    $('#rq-go') && ($('#rq-go').onclick = () => renderSuppliers());
    viewEl.querySelectorAll('[data-more]').forEach((b) => b.onclick = () => moreMenu(b.dataset.more));
    const decide = async (b, id, to) => {
      const r = d.reqs.find((x) => x.id === id); if (!r) return;
      if (to === 'rejected' && !await ask('ترفض الطلب ده؟', 'مش هيتضاف للطلبات، وتقدر ترجّعه بعدين من تابة «اترفض».', 'رفض', true)) return;
      b.disabled = true;
      try { await ops.updateRequest(id, moveRequest(r, to, d.today, session)); await refresh(); }
      catch (err) { b.disabled = false; tell(say(err, 'مش قادر أحدّث الطلب')); }
    };
    viewEl.querySelectorAll('[data-ok]').forEach((b) => b.onclick = () => decide(b, b.dataset.ok, 'new'));
    viewEl.querySelectorAll('[data-no]').forEach((b) => b.onclick = () => decide(b, b.dataset.no, 'rejected'));
    viewEl.querySelectorAll('[data-deal]').forEach((b) => b.onclick = () => {
      const r = d.reqs.find((x) => x.id === b.dataset.deal);
      ctx.openContractFor(r.clientId, itemOf(r));
    });
  }

  const groupsNow = () => groupBySupplier(d.reqs.filter((r) => state.picked.has(r.id)), d.invoices, { products: d.product });

  // ===== «⋯»: تغيير الحالة، تعديل، إلغاء =====
  function moreMenu(id) {
    const r = d.reqs.find((x) => x.id === id); if (!r) return;
    const from = r.status || 'new';
    const moves = movesFor(from, session);
    const w = whoOf(r);
    const bg = popup(hx(itemOf(r)), `<div class="pf-body rq-modal">
      <p class="muted">${hx(w.name || '')}${w.phone ? ` · ${bd(w.phone)}` : ''} · الحالة دلوقتي: <b>${hx(STATUSES[from])}</b></p>
      ${r.note ? `<p class="rq-note">${hx(r.note)}</p>` : ''}
      <div class="rq-moves">${moves.length ? moves.map((to) => `<button type="button" class="mx-btn ${to === 'cancelled' ? 'r' : ''}" data-to="${to}">${hx(STATUSES[to])}</button>`).join('') : '<span class="muted">الطلب ده خلص، مفيش خطوة بعده.</span>'}</div></div>`);
    bg.querySelectorAll('[data-to]').forEach((b) => b.onclick = async () => {
      const to = b.dataset.to;
      if (to === 'cancelled' && !await ask('تلغي الطلب ده؟', 'هيتنقل لتابة «اتلغى» وتقدر ترجعه بعدين.', 'إلغاء الطلب', true)) return;
      bg.querySelectorAll('[data-to]').forEach((x) => x.disabled = true);
      try { await ops.updateRequest(id, moveRequest(r, to, d.today, session)); bg.remove(); await refresh(); }
      catch (err) { bg.querySelectorAll('[data-to]').forEach((x) => x.disabled = false); tell(say(err, 'مش قادر أحدّث الطلب')); }
    });
  }

  // ===== طلب جديد =====
  const pickHtml = (id) => {
    const c = id ? d.client.get(id) : null;
    if (!c) return '';
    const b = behaviorText(d.behavior.get(id));
    return `<div class="rq-pick"><div><b>${hx(c.name)}</b><small>${bd(c.phone || '')}${c.code ? ` · كود ${bd(c.code)}` : ''}</small></div><span class="rq-pay ${b.tone}"><i></i>${hx(b.text)}</span></div>`;
  };

  function renderForm() {
    state.view = 'form';
    let mode = 'client', clientId = '', productId = '', busy = false;
    const draw = () => {
      const c = clientId ? d.client.get(clientId) : null;
      const p = productId ? d.product.get(productId) : '';
      const stock = productId ? (d.stock.get(productId) || 0) : 0;
      viewEl.innerHTML = `<div class="rq-wrap">
        <div class="mx-top"><h2>طلب جديد</h2><button type="button" class="mx-btn" id="rq-back">رجوع</button></div>
        <div class="rq-form">
          <div class="mx-card">
            <div class="rq-f" style="margin-bottom:8px"><label>مين بيطلب؟</label></div>
            <div class="rq-seg"><button type="button" data-mode="client" class="${mode === 'client' ? 'on' : ''}">عميل عندي</button><button type="button" data-mode="new" class="${mode === 'new' ? 'on' : ''}">زبون جديد</button></div>
            ${mode === 'client' ? `
              <div class="rq-f"><input type="search" id="f-cq" list="rq-clients" placeholder="دور بالاسم أو رقم الموبايل أو كود العميل" value="${hx(c ? c.name : '')}">
                <datalist id="rq-clients">${[...d.client.values()].slice(0, 400).map((x) => `<option value="${hx(x.name)}">${hx(x.phone || '')}</option>`).join('')}</datalist></div>
              <div id="f-pick">${pickHtml(clientId)}</div>
              <span class="rq-hintline">لو مش عميل عندك، اضغط «زبون جديد» واكتب الاسم والرقم بس — ولو اشترى بعدين يتحوّل عميل.</span>`
            : `<div class="rq-two"><div class="rq-f"><label>اسم الزبون</label><input id="f-name" maxlength="80"></div>
               <div class="rq-f"><label>الموبايل</label><input id="f-phone" type="tel" inputmode="tel" maxlength="20"></div></div>`}
          </div>
          <div class="mx-card">
            <div class="rq-f"><label>عايز إيه؟</label>
              <input type="search" id="f-item" list="rq-products" placeholder="اكتب اسم الصنف — هيدوّر في منتجاتك الأول" value="${hx(p)}">
              <datalist id="rq-products">${[...d.product.values()].slice(0, 500).map((n) => `<option value="${hx(n)}"></option>`).join('')}</datalist>
              <span class="rq-hintline" id="f-found">${productId ? (stock > 0 ? `✓ لقيته في منتجاتك — <b style="color:var(--ok)">متوفر ${num(stock)} في المخزن</b>` : '✓ لقيته في منتجاتك — <b>مش متوفر في المخزن دلوقتي</b>') : 'لو مش مسجل، هيتسجل باسمه بس وتربطه بعدين.'}</span>
            </div>
            <div class="rq-two">
              <div class="rq-f"><label>الكمية</label><input id="f-qty" type="number" value="1" min="1" max="999"></div>
              <div class="rq-f"><label>مستعجل؟</label><select id="f-urgent"><option value="">عادي</option><option value="1">مستعجل</option></select></div>
            </div>
            <div class="rq-f"><label>ملاحظة (اختياري)</label><textarea id="f-note" maxlength="300" placeholder="أي تفصيلة تفكّرك: اللون، الماركة، الميزانية، وعدته بإيه"></textarea></div>
          </div>
          <div class="rq-save"><button type="button" class="mx-btn p" id="f-save" ${busy ? 'disabled' : ''}>حفظ الطلب</button><button type="button" class="mx-btn" id="f-cancel">إلغاء</button></div>
          <small class="ferr" id="f-msg"></small>
        </div></div>`;

      const $ = (s) => viewEl.querySelector(s);
      viewEl.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { mode = b.dataset.mode; clientId = ''; draw(); });
      $('#rq-back').onclick = $('#f-cancel').onclick = () => renderList();
      const cq = $('#f-cq');
      // الـ change بيوصل كمان وقت الخروج من الخانة (blur)، فممنوع نعيد رسم الشاشة كلها من هنا
      if (cq) cq.onchange = () => {
        const hit = [...d.client.values()].find((x) => x.name === cq.value || (x.phone && x.phone === cq.value) || String(x.code || '') === cq.value);
        clientId = hit ? hit.id : '';
        const box = $('#f-pick'); if (box) box.innerHTML = pickHtml(clientId);
      };
      const item = $('#f-item');
      item.onchange = () => {
        if (!viewEl.contains(item)) return;
        const hit = [...d.product.entries()].find(([, n]) => n === item.value);
        productId = hit ? hit[0] : '';
        const s = productId ? (d.stock.get(productId) || 0) : 0;
        const found = $('#f-found'); if (!found) return;
        found.innerHTML = productId ? (s > 0 ? `✓ لقيته في منتجاتك — <b style="color:var(--ok)">متوفر ${num(s)} في المخزن</b>` : '✓ لقيته في منتجاتك — <b>مش متوفر في المخزن دلوقتي</b>') : 'مش مسجل في منتجاتك — هيتسجل باسمه بس وتربطه بعدين.';
      };
      $('#f-save').onclick = async (e) => {
        const msg = $('#f-msg'); msg.textContent = '';
        const f = {
          clientId: mode === 'client' ? clientId : '',
          name: mode === 'client' ? '' : ($('#f-name')?.value || ''),
          phone: mode === 'client' ? '' : ($('#f-phone')?.value || ''),
          productId, item: productId ? '' : item.value,
          qty: $('#f-qty').value, urgent: $('#f-urgent').value === '1', note: $('#f-note').value, isAdmin: isAdmin(),
        };
        let data;
        try { data = newRequest(f, d.today, session.uid); }
        catch (err) { msg.textContent = err.message; return; }
        e.target.disabled = true; busy = true;
        try {
          await ops.addRequest({ ...data, byName: session.name || '' });
          // بنرجع للقايمة على التابة اللي الطلب نزل فيها، فالمستخدم يشوفه بعينه من غير نافذة تنبيه
          state.tab = data.status; await refresh();
        }
        catch (err) { busy = false; e.target.disabled = false; msg.textContent = say(err, 'مش قادر أحفظ الطلب'); }
      };
    };
    draw();
  }

  // ===== اطلب من الموردين =====
  function renderSuppliers() {
    state.view = 'suppliers';
    const picked = d.reqs.filter((r) => state.picked.has(r.id));
    if (!picked.length) return renderList();
    const groups = groupBySupplier(picked, d.invoices, { products: d.product });
    const chosen = new Map(); // مجموعة مالهاش مورد → المورد اللي المستخدم اختاره
    const sent = new Set();
    const company = (ctx.companyName && ctx.companyName()) || '';

    const draw = () => {
      const cards = groups.map((g, n) => {
        const sid = g.supplierId || chosen.get(n) || '';
        const s = sid ? d.supplier.get(sid) : null;
        const done = sent.has(n);
        const prices = g.items.filter((i) => i.lastPrice > 0);
        const msg = supplierMessage(g.items, { company });
        const link = s ? ctx.waLink(s.phone, msg) : '';
        return `<div class="sup-card ${done ? 'done' : ''}" data-g="${n}">
          <div class="sup-head">
            <span class="av">${hx(s ? (s.name || '؟').replace(/^ال/, '').slice(0, 2) : '؟')}</span>
            <div><b>${hx(s ? s.name : 'صنف لسه مالوش مورد')}</b><small>${s ? `${bd(s.phone || '')}` : 'عمرك ما اشتريته — اختار مين تطلب منه'}</small></div>
            ${done ? '<span class="mx-st ok">✓ اتبعت</span>' : s ? '' : '<span class="mx-st warn">محتاج اختيار</span>'}
          </div>
          <div class="sup-items">${g.items.map((i) => `<div class="sup-it">
            <div class="nm">${hx(i.label)}<small>${hx(i.clients.filter(Boolean).join(' · '))}</small></div>
            ${s ? '' : `<select data-pickup="${n}"><option value="">اختار المورد…</option>${[...d.supplier.values()].map((x) => `<option value="${hx(x.id)}">${hx(x.name)}</option>`).join('')}</select>`}
            <span class="qty">عدد ${bd(i.qty)}</span></div>`).join('')}</div>
          ${prices.length ? `<div class="sup-priv"><span class="lbl">🔒 آخر أسعارك</span>${prices.map((i) => `<span>${hx(i.label)} ${num(i.lastPrice)}</span>`).join('')}<span>— ليك إنت، مش بتروح في الرسالة</span></div>` : ''}
          ${done ? '' : `<div class="sup-msg"><label>الرسالة اللي هتتبعت</label><textarea data-msg="${n}">${hx(msg)}</textarea></div>
          <div class="sup-send">
            ${s && link ? `<a class="mx-btn wa" data-send="${n}" target="_blank" rel="noopener" href="${hx(link)}">ابعت على واتساب</a>`
                        : `<button type="button" class="mx-btn wa" disabled>${s ? 'رقم المورد مش مظبوط' : 'ابعت على واتساب'}</button>`}
            ${s && s.phone ? `<a class="mx-btn narrow" href="tel:${hx(ctx.phoneOf(s.phone))}">☎</a>` : ''}
          </div>`}
        </div>`;
      }).join('');

      viewEl.innerHTML = `<div class="rq-wrap">
        <div class="mx-top"><h2>اطلب من الموردين</h2><button type="button" class="mx-btn" id="sup-back">رجوع</button></div>
        <div class="rq-hint"><p>${bd(picked.length)} طلبات اتقسموا لوحدهم على <b>${bd(groups.length)} ${groups.length === 1 ? 'مورد' : 'موردين'}</b> — كل مورد ليه رسالته. ابعت واحد ورا التاني.</p></div>
        ${cards}
        <div class="rq-actbar"><div><b>اتبعت ${bd(sent.size)} من ${bd(groups.length)}</b><small>المبعوت بيبقى «طلبته من المورد» لوحده</small></div><button type="button" class="mx-btn" id="sup-done">خلصت</button></div>
      </div>`;

      const $ = (s) => viewEl.querySelector(s);
      $('#sup-back').onclick = $('#sup-done').onclick = async () => { state.picked.clear(); await refresh(); };
      viewEl.querySelectorAll('[data-pickup]').forEach((sel) => sel.onchange = () => { chosen.set(Number(sel.dataset.pickup), sel.value); draw(); });
      // الواتساب بيفتح من اللينك نفسه (عشان المتصفح ما يمنعش النافذة)، والتسجيل بيحصل بعده
      viewEl.querySelectorAll('[data-send]').forEach((a) => a.onclick = () => {
        const n = Number(a.dataset.send), g = groups[n];
        const sid = g.supplierId || chosen.get(n) || '';
        const text = viewEl.querySelector(`[data-msg="${n}"]`)?.value || '';
        a.href = ctx.waLink(d.supplier.get(sid)?.phone, text) || a.href;
        ops.sendToSupplier(g.requestIds, sid)
          .then(() => { sent.add(n); for (const id of g.requestIds) { const r = d.reqs.find((x) => x.id === id); if (r) { r.status = 'ordered'; r.supplierId = sid; } } draw(); })
          .catch((err) => tell(say(err, 'الرسالة اتفتحت بس مقدرتش أسجلها — جرب تاني')));
      });
    };
    draw();
  }

  async function refresh() { await load(); renderList(); }

  return {
    async render() {
      viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
      try { await load(); } catch { viewEl.innerHTML = '<div class="empty">مش قادر أحمّل الطلبات. تأكد إن firestore.rules منشورة.</div>'; return; }
      state.picked.clear();
      // نفتح على اللي محتاج نظرة: المستني اعتمادك، وإلا الجديد، وإلا الكل
      state.tab = mayApprove() && d.reqs.some((r) => r.status === 'pending') ? 'pending'
        : d.reqs.some((r) => (r.status || 'new') === 'new') || !d.reqs.length ? 'new' : 'all';
      renderList();
    },
  };
}
