// شاشة متابعة الأقساط المدمجة مع تذكيرات واتساب
import { followRows, tabOf, soon, byClient, collectTarget, templatesOf, fillMessage, countText } from './followup.js?v=629393f61049';
import { dashboardStats, addDays } from './dashboard.js?v=629393f61049';
import { toCSV, validateTemplate } from './reports.js?v=629393f61049';

const VARS = ['{الاسم}', '{المبلغ}', '{التاريخ}', '{العدد}', '{الرابط}', '{الشركة}'];
const PHONE = '(max-width: 900px)';

export function createFollowUp(ctx) {
  const { viewEl, popup, tell, fmt, hx, todayStr, session } = ctx;
  const shortId = (id) => '#' + String(id).slice(0, 6).toUpperCase();
  const dm = (d) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
  const full = (d) => `${dm(d)}/${d.slice(0, 4)}`;
  const daysText = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوم`);
  const clock = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  const weekday = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('ar-EG', { weekday: 'long', timeZone: 'UTC' });
  const soft = (p, d = []) => p.catch(() => d);
  const settings = async () => (await ctx.repo.doc('settings', 'main').catch(() => null))?.data() || {};

  // روابط الحساب الشغالة لكل عميل: المدير بيقراها مرة، والموظف لعملائه بس
  async function linksFor(clientIds) {
    const list = session.isAdmin ? await soft(ctx.repo.all('shares'))
      : (await Promise.all(clientIds.map(async (c) => (await soft(ctx.repo.shares(c))).map((s) => ({ ...s, clientId: c }))))).flat();
    return new Map(list.filter((s) => !s.done).map((s) => [s.clientId, new URL('share.html#t=' + s.id, location.href).href]));
  }

  // رسالة عميل واحد: items أقساط (حالتها محسوبة)
  function sender({ cfg, phones, links, contracts, installments }) {
    const t = templatesOf(cfg), company = cfg.companyName || 'دفق';
    const href = (g, kind) => ctx.waLink(phones.get(g.clientId), fillMessage(t[kind], {
      'الاسم': g.name, 'المبلغ': `${fmt(g.items.reduce((s, r) => s + r.s.totalDue, 0))} ج.م`, 'العدد': countText(g.items.length),
      'التاريخ': full(g.items[0].i.dueDate), 'الشركة': company, 'الرابط': links.get(g.clientId) || '',
    }));
    // المدير بيعمل الرابط أول مرة يبعت؛ النافذة بتتفتح قبل الحفظ عشان المتصفح ما يقفلهاش
    const bind = (a, g, kind, sent) => {
      a.onclick = async (e) => {
        const template = t[kind];
        if (session.isAdmin && !links.has(g.clientId) && template.includes('{الرابط}')) {
          e.preventDefault();
          const w = window.open('about:blank', '_blank');
          if (w) w.opener = null;
          try {
            const mine = [...contracts.values()].filter((c) => c.clientId === g.clientId);
            const token = await ctx.ops.shareClient({ clientId: g.clientId, company, name: g.name, rows: ctx.shareRows(mine, installments), token: '' });
            links.set(g.clientId, new URL('share.html#t=' + token, location.href).href);
          } catch { /* من غير رابط */ }
          a.href = href(g, kind);
          if (w) w.location = a.href;
        }
        try { await ctx.ops.addReminder(g.clientId, kind); sent?.(); } catch { /* معاينة أو من غير اتصال: الرسالة بتتبعت عادي */ }
      };
    };
    return { t, href, bind };
  }

  async function editTexts(done) {
    const cfg = await settings(), t = templatesOf(cfg);
    const area = (id, label, v) => `<label>${label}<textarea id="${id}" rows="4">${hx(v)}</textarea></label>`;
    const m = popup('نصوص رسايل الواتساب', `<div class="fu-texts">${area('tx-late', 'متأخر', t.late)}${area('tx-today', 'النهارده', t.today)}${area('tx-before', 'قبل الميعاد', t.before)}
      <div class="set-chips">${VARS.map((v) => `<button type="button" data-v="${v}">${v}</button>`).join('')}</div>
      <label class="fu-days">ذكّر قبل الميعاد بـ<select id="tx-days">${[1, 2, 3, 5, 7, 10].map((n) => `<option value="${n}" ${n === t.days ? 'selected' : ''}>${daysText(n)}</option>`).join('')}</select></label>
      <button type="button" class="mx-btn p" id="tx-save">حفظ</button><small class="muted" id="tx-msg"></small></div>`);
    let area1 = m.querySelector('#tx-late');
    m.querySelectorAll('textarea').forEach((x) => { x.onfocus = () => { area1 = x; }; });
    m.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { area1.setRangeText(b.dataset.v, area1.selectionStart, area1.selectionEnd, 'end'); area1.focus(); });
    m.querySelector('#tx-save').onclick = async () => {
      const v = (id) => m.querySelector(id).value.trim().slice(0, 1000);
      try {
        await ctx.ops.saveSettings('main', { templateLate: validateTemplate(v('#tx-late')), templateToday: validateTemplate(v('#tx-today')),
          reminderTemplate: validateTemplate(v('#tx-before')), remindDays: Number(v('#tx-days')) });
        m.remove(); done?.();
      } catch (e) { m.querySelector('#tx-msg').textContent = /متغيرات|اكتب/.test(e.message) ? e.message : 'مقدرتش أحفظ'; }
    };
  }

  async function render(filter = '', keep = {}) {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    const today = todayStr();
    const [{ contracts, installments }, pays, cases, clients, visits, reminders, cfg, users] = await Promise.all([
      ctx.loadAll(), ctx.repo.all('payments'), soft(ctx.repo.all('legalCases')), ctx.repo.all('clients'),
      soft(ctx.repo.all('visits')), soft(ctx.repo.all('reminders')), settings(), session.isAdmin ? soft(ctx.repo.all('users')) : []]);
    const hideFuture = session.hiddenItems.includes('in.future');
    const rows = followRows(contracts, installments, today).filter((r) => !hideFuture || r.s.status === 'paid' || r.i.dueDate <= today);
    const live = { contracts: [...contracts.values()], installments, payments: pays };
    const st = dashboardStats(live, today);
    const prev = dashboardStats(live, addDays(today.slice(0, 8) + '01', -1)).collectedMonth;
    const diff = st.collectedMonth - prev;
    const trend = !prev ? 'مفيش تحصيل الشهر اللي فات للمقارنة' : diff === 0 ? 'زي الشهر اللي فات' : `${diff > 0 ? '↑ أكتر' : '↓ أقل'} من الشهر اللي فات بـ ${fmt(Math.abs(diff))} ج.م`;
    const legalIds = new Set(cases.filter((x) => (x.status || 'open') !== 'closed').map((x) => x.contractId));
    const phones = new Map(clients.map((c) => [c.id, c.phone]));
    const links = await linksFor([...new Set(rows.filter((r) => r.s.status !== 'paid').map((r) => r.c.clientId).filter(Boolean))]);
    const send = sender({ cfg, phones, links, contracts, installments });

    const lastPay = new Map();
    for (const p of [...pays].filter((p) => p.type === 'collection').sort((a, b) => String(a.date).localeCompare(String(b.date)))) lastPay.set(p.installmentId, p);
    const who = (p) => { const u = p && users.find((x) => x.id === p.by); return u ? u.name || u.email : '—'; };
    const paid = rows.filter((r) => r.s.status === 'paid' || r.i.paidAmount > 0)
      .map((r) => ({ ...r, date: lastPay.get(r.i.id)?.date || r.i.paidOn || '' })).sort((a, b) => b.date.localeCompare(a.date));

    const paidSince = (cid, date) => pays.some((p) => p.amount > 0 && p.date >= date && contracts.get(p.contractId)?.clientId === cid);
    const promise = new Map();
    for (const v of [...visits].sort((a, b) => String(a.date + a.madeAt).localeCompare(String(b.date + b.madeAt)))) {
      if (v.result === 'promise' && v.promiseDate) promise.set(v.clientId, v);
    }
    const sentLast = new Map();
    for (const m of [...reminders].sort((a, b) => String(a.madeAt).localeCompare(String(b.madeAt)))) sentLast.set(m.clientId, m);
    const tags = (g) => {
      const out = [], v = promise.get(g.clientId), m = sentLast.get(g.clientId);
      if (v && !paidSince(g.clientId, v.date)) out.push(v.promiseDate < today ? ['bad', `وعد فات ${dm(v.promiseDate)}`] : ['warn', v.promiseDate === today ? 'وعد يدفع النهارده' : `وعد يدفع ${weekday(v.promiseDate)} ${dm(v.promiseDate)}`]);
      if (m) {
        const ago = Math.round((Date.parse(today) - Date.parse(m.date)) / 86400000);
        out.push(['ok', ago <= 0 ? `✓ اتبعت النهارده ${clock(m.madeAt)}${m.byName ? ` · ${m.byName}` : ''}` : `✓ آخر رسالة من ${daysText(ago)}`]);
      }
      if (g.items.some((r) => legalIds.has(r.i.contractId))) out.push(['bad', 'في الشؤون القانونية']);
      if (g.items.some((r) => r.i.paidAmount > 0)) out.push(['warn', 'مدفوع جزء']);
      return out.map(([tone, text]) => `<span class="mx-st ${tone}">${hx(text)}</span>`).join('');
    };

    const unpaid = rows.filter((r) => r.s.status !== 'paid');
    const inTab = (tab) => unpaid.filter((r) => tabOf(r, today) === tab);
    const counts = { late: byClient(inTab('late')).length, today: byClient(inTab('today')).length, next: byClient(inTab('next')).length, paid: paid.length };
    const asked = { overdue: 'late', partial: 'late', legal: 'late', today: 'today', upcoming: 'next', paid: 'paid', paidToday: 'paid' }[filter] || filter;
    let tab = keep.tab || (asked in counts ? asked : ['late', 'today', 'next'].find((k) => counts[k]) || 'paid');
    let onlySoon = !!keep.soon, q = keep.q || '', from = keep.from || '', to = keep.to || '', picked = keep.picked || '';
    const again = () => render('', { tab, soon: onlySoon, q, from, to, picked });

    const kpi = (cls, label, value, note) => `<div class="fu-k ${cls}"><span>${label}</span><b>${fmt(value)}</b><small>${note}</small></div>`;
    const csvOk = !session.hiddenItems.includes('in.csv');
    viewEl.innerHTML = `
      <div class="mx-top fu-top"><h2>متابعة الأقساط</h2><div class="mx-only-wide fu-acts">
        ${session.isAdmin ? '<button type="button" class="mx-btn" id="in-texts">نصوص رسايل الواتساب</button>' : ''}
        <button type="button" class="mx-btn" id="in-range">فترة من / إلى</button><button type="button" class="mx-btn" id="in-export">تصدير Excel</button></div>
        <button type="button" class="mx-btn mx-only-phone" id="in-more" aria-label="خيارات">⋯</button></div>
      <div class="fu-kpis">
        ${kpi('bad big', 'المتأخرات', st.overdueAmount, `${st.overdueCount} قسط`)}
        ${kpi('warn big', 'أقساط اليوم', st.dueToday, `${st.dueTodayCount} قسط`)}
        ${kpi('ok', 'اتحصّل النهارده', st.collectedToday, 'حسب تاريخ السداد')}
        ${kpi('', 'أقساط الأسبوع', st.upcoming7, 'خلال 7 أيام')}
        ${kpi('ok', 'تحصيل الشهر', st.collectedMonth, trend)}
        <p class="fu-trend">${trend}</p>
      </div>
      <div class="fu-bar"><div class="mx-tabs mx-tabs4" id="in-tabs">${[['late', 'متأخر'], ['today', 'النهارده'], ['next', 'جاي'], ['paid', 'مدفوع']].map(([k, l]) => `<button type="button" data-f="${k}">${l}<b>${counts[k]}</b></button>`).join('')}</div>
        <input id="in-q" class="mx-search" placeholder="ابحث بالعميل أو رقم العقد..." value="${hx(q)}"></div>
      <div class="fu-range" id="in-dates" hidden><label>من<input type="date" id="in-from" value="${from}"></label><label>إلى<input type="date" id="in-to" value="${to}"></label><button type="button" class="mx-btn" id="in-clear">إلغاء الفترة</button></div>
      <button type="button" class="mx-btn fu-soon" id="in-soon">قبل الميعاد (${daysText(send.t.days)})</button>
      <div class="fu-cols"><div class="fu-main"><div id="in-body"></div></div><div id="in-side" class="mx-card"></div></div>
      <p class="muted" id="in-msg"></p>`;
    const el = (id) => document.getElementById(id);
    el('in-dates').hidden = !(from || to);

    const inRange = (d) => (!from || d >= from) && (!to || d <= to);
    const match = (r) => !q.trim() || (r.c.customerName || '').includes(q.trim()) || shortId(r.i.contractId).includes(q.trim().toUpperCase());
    const current = () => (tab === 'paid' ? paid.filter((r) => match(r) && inRange(r.date))
      : inTab(tab).filter((r) => match(r) && inRange(r.i.dueDate) && (tab !== 'next' || !onlySoon || soon(r, today, send.t.days))));
    const kindOf = (t) => ({ late: 'late', today: 'today', next: 'before' }[t]);

    const actions = (g) => {
      const target = collectTarget(g, rows), phone = ctx.phoneOf(phones.get(g.clientId)), wa = send.href(g, kindOf(tab));
      return `<button type="button" class="mx-btn p" data-collect="${target.i.id}" data-due="${target.s.totalDue}">تحصيل</button>
        ${wa ? `<a class="mx-btn wa in-wa" target="_blank" rel="noopener" data-wa="${g.id}" href="${hx(wa)}">واتساب</a>` : ''}
        ${phone ? `<a class="mx-btn" href="tel:${phone}">اتصال</a>` : ''}
        ${g.clientId ? `<button type="button" class="mx-btn" data-promise="${g.id}">وعد</button>` : ''}`;
    };
    const late = (r) => (r.s.daysLate ? ` · متأخر ${daysText(r.s.daysLate)}` : r.i.dueDate === today ? ' · النهارده' : '');
    const detail = (g) => {
      const per = new Map();
      for (const r of g.items) per.set(r.i.contractId, [...(per.get(r.i.contractId) || []), r]);
      return `<div class="fu-dhead"><b>${hx(g.name)}</b>${g.clientId ? `<button type="button" class="mx-btn" data-client="${g.clientId}">ملف العميل</button>` : ''}</div>
        ${[...per].map(([id, list]) => `<button type="button" class="fu-contract" data-contract="${id}"><span>${shortId(id)} · ${hx(list[0].c.device) || '—'}</span><b class="mx-red in-left">${fmt(list.reduce((s, r) => s + r.s.totalDue, 0))}</b></button>
          ${list.map((r) => `<div class="fu-inst"><span>قسط ${r.i.number} · ${dm(r.i.dueDate)}${late(r)}${r.s.fine ? `<em class="in-fine"> · غرامة ${fmt(r.s.fine)}</em>` : ''}${r.i.paidAmount > 0 ? `<em class="in-amt"> · من ${fmt(r.i.amount)}</em>` : ''}</span><b class="mx-red in-left">${fmt(r.s.totalDue)}</b></div>`).join('')}`).join('')}
        <small class="muted">التحصيل بيبدأ بالأقدم، والزيادة بتنزل على اللي بعده.</small>`;
    };

    const draw = () => {
      const list = current();
      el('in-tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.f === tab));
      el('in-soon').hidden = tab !== 'next';
      el('in-soon').classList.toggle('p', onlySoon);
      const body = el('in-body'), side = el('in-side');
      if (tab === 'paid') {
        side.hidden = true;
        el('in-body').closest('.fu-cols').classList.add('one');
        body.innerHTML = list.length ? list.slice(0, 200).map((r) => `<button type="button" class="mx-card fu-paid" data-contract="${r.i.contractId}">
            <span><b>${hx(r.c.customerName) || '—'}</b><small>${shortId(r.i.contractId)} · قسط ${r.i.number} · ${r.date ? full(r.date) : r.i.credited > 0 ? 'بمرتجع' : r.i.paidOn ? full(r.i.paidOn) : '—'}${session.isAdmin && lastPay.has(r.i.id) ? ` · ${hx(who(lastPay.get(r.i.id)))}` : ''}</small></span>
            <span><b class="mx-green in-amt">${fmt(r.i.paidAmount || 0)}</b><span class="mx-st ${r.s.status === 'paid' ? 'ok' : 'warn'}">${r.i.credited > 0 && r.s.status === 'paid' ? (r.i.paidAmount > 0 ? 'مسدد + مرتجع' : 'اتلغى بمرتجع') : r.s.status === 'paid' ? 'مدفوع' : 'مدفوع جزء'}</span></span></button>`).join('')
          : '<div class="empty">لا توجد أقساط في هذه القائمة</div>';
      } else {
        const groups = byClient(list);
        if (!groups.some((g) => g.id === picked)) picked = groups[0]?.id || '';
        side.hidden = !groups.length;
        body.closest('.fu-cols').classList.toggle('one', !groups.length);
        body.innerHTML = groups.length ? `<div class="fu-head"><span>العميل</span><span>الأقساط</span><span class="in-left">المستحق</span><span>أقدمها</span><span>التأخير</span><span>المتابعة</span><span></span></div>`
          + groups.map((g) => `<div class="fu-row ${g.id === picked ? 'on' : ''}" data-g="${g.id}">
              <button type="button" class="fu-name" data-open="${g.id}">${hx(g.name)}</button>
              <span class="fu-n">${g.items.length}</span><b class="fu-due mx-red in-left">${fmt(g.due)}</b><span class="fu-old">${dm(g.oldest)}</span><span class="fu-late">${g.daysLate ? daysText(g.daysLate) : '—'}</span>
              <span class="fu-meta">${countText(g.items.length)}${g.daysLate ? ` · ${g.items.length > 1 ? 'أقدمها من' : 'متأخر'} ${daysText(g.daysLate)}` : ` · ${dm(g.oldest)}`}</span>
              <span class="fu-tags">${tags(g)}</span><span class="fu-btns">${actions(g)}</span></div>`).join('')
          : '<div class="empty">لا توجد أقساط في هذه القائمة</div>';
        side.innerHTML = picked ? detail(groups.find((g) => g.id === picked)) : '';
        const find = (id) => groups.find((g) => g.id === id);
        body.querySelectorAll('.fu-row').forEach((row) => row.onclick = (e) => {
          if (e.target.closest('.fu-btns')) return;
          picked = row.dataset.g;
          if (!matchMedia(PHONE).matches) return draw();
          const g = find(picked), target = collectTarget(g, rows);
          const m = popup(hx(g.name), `<div class="mx-card fu-pop">${detail(g)}</div><button type="button" class="mx-btn p fu-wide" data-collect="${target.i.id}" data-due="${target.s.totalDue}">تحصيل</button>`);
          wire(m);
        });
        body.querySelectorAll('[data-wa]').forEach((a) => send.bind(a, find(a.dataset.wa), kindOf(tab), () => setTimeout(again, 300)));
        body.querySelectorAll('[data-promise]').forEach((b) => b.onclick = () => promiseForm(find(b.dataset.promise)));
      }
      wire(viewEl);
    };
    const wire = (root) => {
      root.querySelectorAll('[data-collect]').forEach((b) => b.onclick = () => {
        const r = rows.find((x) => x.i.id === b.dataset.collect);
        root.closest?.('.modal-bg')?.remove();
        ctx.collect(r.i, Number(b.dataset.due), again, el('in-msg'));
      });
      root.querySelectorAll('[data-contract]').forEach((b) => b.onclick = () => ctx.openContract(b.dataset.contract));
      root.querySelectorAll('[data-client]').forEach((b) => b.onclick = () => ctx.openClient(b.dataset.client));
    };

    function promiseForm(g) {
      const m = popup('وعد دفع · ' + hx(g.name), `<div class="fu-texts"><label>هيدفع يوم<input type="date" id="pr-date" min="${today}" value="${addDays(today, 1)}"></label>
        <label>كلام العميل<input id="pr-note" maxlength="300" placeholder="اختياري"></label><button type="button" class="mx-btn p" id="pr-save">حفظ الوعد</button><small class="muted" id="pr-msg"></small></div>`);
      m.querySelector('#pr-save').onclick = async (e) => {
        const date = m.querySelector('#pr-date').value;
        if (!date || date < today) { m.querySelector('#pr-msg').textContent = 'اختار يوم من النهارده أو بعده'; return; }
        e.target.disabled = true;
        try {
          await ctx.ops.addVisit(ctx.newId(), { clientId: g.clientId, date: today, madeAt: new Date().toISOString(), result: 'promise', reason: '', note: m.querySelector('#pr-note').value.trim(), promiseDate: date, lat: null, lng: null });
          m.remove(); again();
        } catch (err) { e.target.disabled = false; m.querySelector('#pr-msg').textContent = 'مقدرتش أسجل الوعد'; }
      };
    }

    el('in-tabs').querySelectorAll('button').forEach((b) => b.onclick = () => { tab = b.dataset.f; draw(); });
    el('in-q').oninput = (e) => { q = e.target.value; draw(); };
    el('in-soon').onclick = () => { onlySoon = !onlySoon; draw(); };
    el('in-range').onclick = () => { el('in-dates').hidden = !el('in-dates').hidden; };
    el('in-from').oninput = (e) => { from = e.target.value; draw(); };
    el('in-to').oninput = (e) => { to = e.target.value; draw(); };
    el('in-clear').onclick = () => { from = to = ''; el('in-from').value = el('in-to').value = ''; el('in-dates').hidden = true; draw(); };
    if (el('in-texts')) el('in-texts').onclick = () => editTexts(again);
    el('in-export').onclick = () => {
      const list = current();
      const csv = toCSV(list, [
        { label: 'العميل', get: (r) => r.c.customerName || '' }, { label: 'العقد', get: (r) => shortId(r.i.contractId) },
        { label: 'رقم القسط', get: (r) => r.i.number }, { label: 'تاريخ الاستحقاق', get: (r) => r.i.dueDate },
        { label: 'المبلغ', get: (r) => fmt(r.i.amount) }, { label: 'الغرامة', get: (r) => fmt(r.s.fine) }, { label: 'المتبقي', get: (r) => fmt(r.s.totalDue) },
      ]);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `dafq-installments-${today}.csv`;
      a.click();
    };
    el('in-more').onclick = () => {
      const items = [session.isAdmin && ['in-texts', 'نصوص رسايل الواتساب'], ['in-range', 'فترة من تاريخ لتاريخ'], csvOk && ['in-export', 'تصدير Excel']].filter(Boolean);
      const m = popup('خيارات', `<div class="fu-menu">${items.map(([id, l]) => `<button type="button" class="mx-btn" data-go="${id}">${l}</button>`).join('')}</div>`);
      m.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => { m.remove(); el(b.dataset.go).click(); });
    };
    draw();
  }

  // لتفاصيل العقد: نفس الرسايل والرابط والتسجيل
  async function forClient(clientId, contracts, installments, phone) {
    const [cfg, links] = await Promise.all([settings(), linksFor([clientId])]);
    return sender({ cfg, links, contracts, installments, phones: new Map([[clientId, phone]]) });
  }

  return { render, editTexts, forClient };
}
