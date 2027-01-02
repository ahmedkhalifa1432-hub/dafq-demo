// الشؤون القانونية: قايمة الملفات، ملف كل قضية، المتابعة، وملف المحامي
import { STATUSES, PRIORITIES, statusOf, eligibleContracts, newCase, caseUpdate } from './legal.js?v=05df65c7b266';
import { contractSummary } from './contract-summary.js?v=05df65c7b266';

const PHONE = '(max-width: 900px)';
const TABS = [['all', 'الكل'], ['due', 'مستحق متابعة'], ['open', 'مفتوح'], ['court', 'بالمحكمة'], ['judgment', 'صدر حكم'], ['settlement', 'تسوية'], ['closed', 'مغلق']];
const SHORT = { ...STATUSES, court: 'بالمحكمة' };

export function createLegal(ctx) {
  const { viewEl, popup, tell, fmt, hx, todayStr, session } = ctx;
  const dm = (d) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const full = (d) => (d ? `${dm(d)}/${d.slice(0, 4)}` : '—');
  const money = (v) => fmt(v).replace(/\.00$/, '');

  async function render(preId = '', keep = {}) {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    let data, cases;
    try { [data, cases] = await Promise.all([ctx.loadData(), ctx.repo.all('legalCases')]); }
    catch { viewEl.innerHTML = '<div class="empty">مش قادر أحمّل البيانات. تأكد إن firestore.rules منشورة.</div>'; return; }
    // الموظف مش مسموح له يقرأ كل المستخدمين، فبيظهر له نفسه بس
    let users;
    try { users = (await ctx.repo.all('users')).filter((u) => u.active); } catch { users = []; }
    if (!users.length) users = [{ id: session.uid, email: ctx.email() }];
    const uname = (id) => { const u = users.find((x) => x.id === id); return u ? u.name || u.email || 'مستخدم' : 'مستخدم'; };
    const contract = new Map(data.contracts.map((k) => [k.id, k]));
    const client = new Map(data.clients.map((c) => [c.id, c]));
    const today = todayStr();
    const info = (id) => {
      const k = contract.get(id) || {}, c = client.get(k.clientId) || {};
      const sum = contractSummary({ ...k, id }, data.installments, today);
      return { k, c, clientId: k.clientId || '', name: c.name || k.customerName || '—', phone: c.phone || '', no: id.slice(0, 6).toUpperCase(), device: k.device || '',
        late: sum.rows.filter((r) => r.status === 'overdue').reduce((s, r) => s + r.totalDue, 0), left: sum.totalDue, sum };
    };
    const infos = new Map(cases.map((c) => [c.contractId, info(c.contractId)]));
    const isDue = (c) => statusOf(c) !== 'closed' && !!c.nextDate && c.nextDate <= today;
    const inTab = (c, t) => (t === 'all' ? true : t === 'due' ? isDue(c) : statusOf(c) === t);
    let tab = keep.tab || 'all', q = keep.q || '', prio = keep.prio || '', picked = keep.picked || '';
    const again = () => render('', { tab, q, prio, picked });

    const pill = (c, short) => {
      const court = statusOf(c) === 'court', what = court ? 'الجلسة' : 'متابعة';
      if (!c.nextDate || statusOf(c) === 'closed') return short ? '—' : '';
      const [tone, text] = c.nextDate === today ? ['bad', short ? 'النهارده' : `${what} النهارده`]
        : c.nextDate < today ? ['bad', short ? `فات ${dm(c.nextDate)}` : `${what} فاتت ${dm(c.nextDate)}`] : ['warn', short ? dm(c.nextDate) : `${what} ${dm(c.nextDate)}`];
      return `<span class="mx-st ${tone}">${text}</span>`;
    };
    const tags = (c) => `<span class="mx-st">${SHORT[statusOf(c)]}</span>${c.priority === 'urgent' ? '<span class="mx-st bad">عاجلة</span>' : c.priority === 'low' ? '<span class="mx-st">منخفضة</span>' : ''}`;
    const last = (c) => (c.history || []).at(-1)?.note || '';
    const call = (phone, cls = '') => {
      const p = ctx.phoneOf(phone), wa = ctx.waLink(phone, '');
      return `${p ? `<a class="mx-btn lg-phone ${cls}" href="tel:${p}">اتصال</a>` : ''}${wa ? `<a class="mx-btn wa lg-phone ${cls}" target="_blank" rel="noopener" href="${hx(wa)}">واتساب</a>` : ''}`;
    };
    const guarantors = (c) => [[c.guarantorName, c.guarantorPhone], [c.guarantor2Name, c.guarantor2Phone], ...(c.extraGuarantors || []).map((g) => [g.name, g.phone])].filter(([n, p]) => n || p);
    const kv = (label, v) => `<div class="mx-ln"><span>${label}</span><b>${hx(v || '—')}</b></div>`;
    const history = (c) => `<div class="mx-card lgx-log"><b>سجل المتابعة</b>${(c.history || []).slice().reverse().map((h) => `<div><small class="muted">${h.date ? dm(h.date) : ''} · ${SHORT[statusOf(h)] || ''}</small><br>${hx(h.note)}</div>`).join('')}</div>`;

    const file = (c) => {
      const i = infos.get(c.contractId);
      return `<div class="lgx-file">
        <div class="mx-card">
          <b class="lgx-title">${hx(i.name)}</b><div class="mx-ln">${tags(c)}</div>
          <div class="mx-grid2"><div class="lgx-box"><small>متأخر</small><b class="mx-red">${money(i.late)}</b></div><div class="lgx-box"><small>المتبقي</small><b>${money(i.left)}</b></div></div>
          <div class="mx-rows">${kv('الموعد الجاي', full(c.nextDate))}${kv('رقم القضية', c.caseNumber)}${kv('المحامي', c.lawyer)}${kv('المسؤولون', (c.assignees || []).map(uname).join('، ') || 'بدون')}${kv('تاريخ الفتح', full(c.openDate))}</div>
          <div class="lgx-acts"><button type="button" class="mx-btn p" data-case="${c.id}">+ متابعة</button><button type="button" class="mx-btn" data-print="${c.id}">طباعة للمحامي</button></div>
        </div>
        <div class="mx-card"><b>العميل</b><div class="lgx-acts">${call(i.phone)}</div>
          ${guarantors(i.c).map(([n, p]) => `<b>الضامن · ${hx(n || '—')}</b><div class="lgx-acts">${call(p)}</div>`).join('')}
          <div class="lgx-acts">${i.clientId ? `<button type="button" class="mx-btn" data-client="${i.clientId}">ملف العميل</button><button type="button" class="mx-btn" data-files="${i.clientId}">المرفقات</button>` : ''}
            <button type="button" class="mx-btn" data-contract="${c.contractId}">العقد</button>${session.isAdmin ? `<button type="button" class="mx-btn" data-settle="${c.contractId}">تسوية (خصم سداد)</button>` : ''}</div></div>
        ${history(c)}</div>`;
    };

    viewEl.innerHTML = `
      <div class="mx-top lgx-top"><h2>الشؤون القانونية</h2><button type="button" class="mx-btn p" data-new><span class="mx-only-wide">+ فتح ملف قانوني</span><span class="mx-only-phone">+ ملف</span></button></div>
      <div class="mx-tabs mx-tabs4 lgx-tabs">${TABS.map(([k, l]) => `<button type="button" data-t="${k}">${l}<b>${cases.filter((c) => inTab(c, k)).length}</b></button>`).join('')}</div>
      <div class="lgx-search"><input id="lg-q" class="mx-search" placeholder="عميل، موبايل، رقم عقد أو قضية..." value="${hx(q)}">
        <select id="lg-p" class="mx-btn" aria-label="الأولوية"><option value="">الأولوية</option>${Object.entries(PRIORITIES).map(([k, l]) => `<option value="${k}" ${prio === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="lgx-cols"><div id="lg-list"></div><div id="lg-side"></div></div>`;
    const el = (id) => document.getElementById(id);

    const draw = () => {
      const s = q.trim().toUpperCase();
      const rows = cases.filter((c) => { const i = infos.get(c.contractId);
        return inTab(c, tab) && (!prio || (c.priority || 'normal') === prio) && (!s || [i.name, i.phone, i.no, c.caseNumber].join(' ').toUpperCase().includes(s)); })
        .sort((a, b) => (statusOf(a) === 'closed') - (statusOf(b) === 'closed') || (a.nextDate || '9999').localeCompare(b.nextDate || '9999'));
      viewEl.querySelectorAll('.lgx-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
      if (!rows.some((c) => c.id === picked)) picked = rows[0]?.id || '';
      const list = el('lg-list'), side = el('lg-side');
      list.closest('.lgx-cols').classList.toggle('one', !rows.length);
      list.innerHTML = rows.length ? `<div class="lgx-head"><span>العميل</span><span>الحالة</span><span>متأخر</span><span>المتبقي</span><span>آخر إجراء</span><span>الموعد الجاي</span></div>`
        + rows.map((c) => { const i = infos.get(c.contractId); return `<div class="lgx-row ${c.id === picked ? 'on' : ''}" data-open-case="${c.id}">
            <span class="lgx-name"><b>${hx(i.name)}</b><small>${hx(i.device)} · #${i.no}</small></span>
            <span class="lgx-pill">${pill(c)}</span><span class="lgx-tags">${tags(c)}</span>
            <span class="lgx-late"><small>متأخر</small><b class="mx-red">${money(i.late)}</b></span><span class="lgx-left"><small>المتبقي</small><b>${money(i.left)}</b></span>
            <span class="lgx-last"><em>آخر إجراء: </em>${hx(last(c)) || '—'}</span><span class="lgx-next">${pill(c, true)}</span>
            <span class="lgx-btns">${call(i.phone)}<button type="button" class="mx-btn p" data-case="${c.id}">+ متابعة</button></span></div>`; }).join('')
        : `<div class="empty">${cases.length ? 'مفيش ملفات مطابقة' : 'لا توجد ملفات قانونية حتى الآن. افتح أول ملف من عقد متعثر.'}</div>`;
      side.innerHTML = picked ? file(cases.find((c) => c.id === picked)) : '';
      list.querySelectorAll('.lgx-row').forEach((row) => row.onclick = (e) => {
        if (e.target.closest('a, button')) return;
        picked = row.dataset.openCase;
        if (!matchMedia(PHONE).matches) return draw();
        const c = cases.find((x) => x.id === picked);
        const m = popup(hx(infos.get(c.contractId).name), file(c));
        wire(m);
      });
      wire(viewEl);
    };

    const byId = (id) => cases.find((c) => c.id === id);
    const wire = (root) => {
      root.querySelectorAll('[data-case]').forEach((b) => b.onclick = () => { root.closest?.('.modal-bg')?.remove(); openFollow(byId(b.dataset.case)); });
      root.querySelectorAll('[data-print]').forEach((b) => b.onclick = () => lawyerFile(byId(b.dataset.print)));
      root.querySelectorAll('[data-client]').forEach((b) => b.onclick = () => ctx.openClient(b.dataset.client));
      root.querySelectorAll('[data-contract]').forEach((b) => b.onclick = () => ctx.openContract(b.dataset.contract));
      root.querySelectorAll('[data-settle]').forEach((b) => b.onclick = () => ctx.settle(b.dataset.settle));
      root.querySelectorAll('[data-files]').forEach((b) => b.onclick = async () => {
        const list = await ctx.repo.attachments(b.dataset.files).catch(() => []);
        popup('المرفقات', list.length ? `<div class="lgx-files">${list.map((a) => `<figure><img alt="${hx(a.label)}" src="${/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(a.data) ? a.data : ''}"><figcaption>${hx(a.label)}</figcaption></figure>`).join('')}</div>` : '<p class="muted">مفيش مرفقات للعميل ده.</p>');
      });
    };

    function lawyerFile(c) {
      const i = infos.get(c.contractId), t = (heads, rows) => `<table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${hx(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      const unpaid = i.sum.rows.filter((r) => r.status !== 'paid');
      ctx.print({ title: 'ملف للمحامي', sub: i.name }, `
        <h3>بيانات العميل</h3>${t(['الاسم', 'الموبايل', 'الرقم القومي', 'العنوان'], [[i.name, i.phone, i.c.nationalId || '—', i.c.address || '—']])}
        ${guarantors(i.c).length ? `<h3>الضامنين</h3>${t(['الاسم', 'الموبايل'], guarantors(i.c).map(([n, p]) => [n || '—', p || '—']))}` : ''}
        <h3>العقد والملف</h3>${t(['العقد', 'السلعة', 'متأخر', 'المتبقي', 'الحالة', 'رقم القضية', 'المحامي'], [['#' + i.no, i.device, money(i.late), money(i.left), SHORT[statusOf(c)], c.caseNumber || '—', c.lawyer || '—']])}
        <h3>الأقساط غير المسددة</h3>${t(['القسط', 'الاستحقاق', 'المبلغ', 'المطلوب'], unpaid.map((r) => [r.number, full(r.dueDate), money(r.amount), money(r.totalDue)]))}
        <h3>سجل المتابعة</h3>${t(['التاريخ', 'الحالة', 'التفاصيل'], (c.history || []).map((h) => [full(h.date), SHORT[statusOf(h)] || '', h.note]))}`);
    }

    const submit = (m, build, write) => {
      const ok = m.querySelector('[data-ok]');
      ok.onclick = async () => {
        const msg = (t) => { m.querySelector('[data-msg]').textContent = t; };
        let payload; try { payload = build(); } catch (err) { return msg(err.message); }
        ok.disabled = true;
        try { await write(payload); again(); } catch { ok.disabled = false; msg('مش قادر أحفظ دلوقتي'); }
      };
    };

    function openNew(pre = '') {
      const list = eligibleContracts(data.contracts, data.installments, cases, today);
      const of = (id) => info(id);
      const m = popup('فتح ملف قانوني', `<div class="fu-texts">
        <label>العقد *<input data-find placeholder="ابحث باسم العميل أو رقم العقد أو الموبايل"><input type="hidden" data-f="contractId"><div class="pick-list" data-contracts></div><small class="muted">العقود غير المنتهية اللي مالهاش ملف مفتوح، المتأخرة الأول.</small></label>
        <div class="pick-box"><span>المسؤولون</span><input data-ufind placeholder="ابحث بالاسم أو الإيميل"><div class="pick-list lg-users">${users.map((u) => `<label><input type="checkbox" value="${u.id}"><span><b>${hx(uname(u.id))}</b><small dir="ltr">${hx(u.email)}</small></span><em>${u.role === 'admin' ? 'مدير' : u.role ? 'موظف' : ''}</em></label>`).join('')}</div></div>
        <div class="counts"><label>الأولوية<select data-f="priority">${Object.entries(PRIORITIES).map(([k, l]) => `<option value="${k}" ${k === 'normal' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>تاريخ الفتح<input type="date" data-f="openDate" value="${today}" max="${today}"></label></div>
        <label>ملاحظات أولية<textarea data-f="note" rows="3" placeholder="سبب التحويل، ملخص التواصل، أو أي بيانات مهمة..."></textarea></label>
        <button type="button" class="mx-btn p" data-ok>فتح الملف</button><small class="ferr" data-msg></small></div>`);
      const q1 = (s) => m.querySelector(s);
      const fill = (word) => {
        const chosen = q1('[data-f="contractId"]');
        q1('[data-contracts]').innerHTML = list.map((x) => ({ x, i: of(x.contract.id) }))
          .filter(({ i }) => !word || [i.name, i.phone, i.no].join(' ').includes(word) || i.no.includes(word.toUpperCase()))
          .map(({ x, i }) => `<label><input type="radio" name="lg-k" value="${x.contract.id}" ${chosen.value === x.contract.id ? 'checked' : ''}><span><b>${hx(i.name)}</b><small>#${i.no} · ${hx(i.device)}${x.summary.overdueCount ? ` · متأخر ${x.summary.overdueCount}` : ''}</small></span><em>${fmt(x.summary.outstanding)} ج.م</em></label>`).join('') || '<small class="muted">مفيش عقود مطابقة</small>';
        q1('[data-contracts]').onchange = (e) => { chosen.value = e.target.value; };
      };
      if (pre && list.some((x) => x.contract.id === pre)) q1('[data-f="contractId"]').value = pre;
      fill('');
      q1('[data-ufind]').oninput = (e) => { const w = e.target.value.trim().toLowerCase(); m.querySelectorAll('.lg-users label').forEach((l) => { l.style.display = l.textContent.toLowerCase().includes(w) ? '' : 'none'; }); };
      q1('[data-find]').oninput = (e) => fill(e.target.value.trim());
      submit(m, () => {
        const f = { assignees: [...m.querySelectorAll('.lg-users input:checked')].map((x) => x.value) };
        m.querySelectorAll('[data-f]').forEach((x) => { f[x.dataset.f] = x.value; });
        return newCase(f, today, session.uid);
      }, (p) => ctx.ops.addCase(p));
    }

    function openFollow(c) {
      const i = infos.get(c.contractId);
      const m = popup(`متابعة جديدة · ${hx(i.name)}`, `<div class="fu-texts">
        <label>الحالة<select data-f="stage">${Object.entries(STATUSES).map(([k, l]) => `<option value="${k}" ${statusOf(c) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>تفاصيل المتابعة *<textarea data-f="note" rows="3" placeholder="اللي حصل..."></textarea></label>
        <label>الموعد الجاي<input type="date" data-f="nextDate" value="${c.nextDate >= today ? c.nextDate : ''}"></label>
        <label>رقم القضية<input data-f="caseNumber" value="${hx(c.caseNumber)}"></label>
        <label>المحامي<input data-f="lawyer" value="${hx(c.lawyer)}"></label>
        <button type="button" class="mx-btn p" data-ok>حفظ المتابعة</button><small class="ferr" data-msg></small></div>`);
      submit(m, () => { const f = {}; m.querySelectorAll('[data-f]').forEach((x) => { f[x.dataset.f] = x.value; }); return caseUpdate(c, f, today, session.uid); },
        (p) => ctx.ops.updateCase(c.id, p));
    }

    viewEl.querySelectorAll('.lgx-tabs button').forEach((b) => b.onclick = () => { tab = b.dataset.t; draw(); });
    el('lg-q').oninput = (e) => { q = e.target.value; draw(); };
    el('lg-p').onchange = (e) => { prio = e.target.value; draw(); };
    viewEl.querySelector('[data-new]').onclick = () => openNew();
    draw();
    if (preId) { const has = cases.find((c) => c.contractId === preId && statusOf(c) !== 'closed'); if (has) openFollow(has); else openNew(preId); }
  }

  return { render };
}
