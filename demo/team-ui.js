// شاشة الصلاحيات الكاملة وشاشة الحساب الجديد
import { PAGES, TEMPLATES, itemOn, pageOn, setItem, setPageOn, applyTemplate, permsOf } from './access.js?v=05df65c7b266';
import { loginName, toEmail, isUsername, validUsername, genPassword } from './account.js?v=05df65c7b266';

const clone = (o) => ({ ...o, hiddenPages: [...(o.hiddenPages || [])], hiddenItems: [...(o.hiddenItems || [])] });

export function createTeamScreens({ viewEl, pageHead, popup, hx, ops, cashAccounts, accountOptions, findLabel, createStaff, back, startPreview, waLink }) {
  const sw = (on, attrs, label) => `<input type="checkbox" role="switch" class="pm-sw" aria-label="${hx(label)}" ${on ? 'checked' : ''} ${attrs}>`;

  async function renderPermissions(user, users) {
    let u = clone(user), tpl = 'custom', q = '', sel = 'customers.list';
    const accounts = (await cashAccounts()).filter(a => a.type !== 'bank');
    const others = users.filter(x => x.role !== 'admin' && x.id !== user.id);
    const phone = () => matchMedia('(max-width: 820px)').matches;
    let open = null;
    viewEl.innerHTML = pageHead('صلاحيات ' + hx(user.name || loginName(user.email) || 'الموظف'), 'كل حاجة بتظهر له ليها مفتاح.',
      '<button class="btn-small ghost" type="button" id="pm-back">← الفريق</button><button class="btn-small ghost" type="button" id="pm-preview">معاينة زي ما هيظهر له</button><button class="btn-primary" type="button" data-save>حفظ</button>')
      + `<div class="pm-tools"><div class="ftabs" id="pm-tpl">${Object.entries(TEMPLATES).map(([k, t]) => `<button type="button" data-tpl="${k}">${t}</button>`).join('')}</div>
        <label>انسخ من موظف<select id="pm-copy"><option value="">اختار...</option>${others.map(x => `<option value="${x.id}">${hx(x.name || loginName(x.email))}</option>`).join('')}</select></label>
        <label>أول صفحة تفتح له<select id="pm-start"></select></label></div>
      <input id="pm-q" class="pm-q" placeholder="دوّر على أي حاجة: موبايل، تحصيل، مرتجع..." autocomplete="off">
      <div id="pm-body"></div>
      <div class="card-form pm-pay"><b>العهدة والعمولة</b><div class="grid">
        <label>خزنة العهدة (تحصيله بينزل فيها بس)<select id="sp-custody"><option value="">من غير عهدة</option>${accountOptions(accounts, user.custodyAccountId)}</select></label>
        <label>طريقة العمولة<select id="sp-base">${[['collections', 'نسبة من التحصيل'], ['sales', 'نسبة من المبيعات'], ['fixed', 'مبلغ ثابت كل شهر']].map(([k, t]) => `<option value="${k}" ${(user.commissionBase || 'collections') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>المبلغ الثابت (ج.م)<input id="sp-fixed" type="number" min="0" step="0.01" value="${(user.commissionFixed || 0) / 100}"></label>
        <label>نسبة العمولة %<input id="sp-pct" type="number" min="0" max="100" step="0.01" value="${(user.commissionBps || 0) / 100}"></label></div></div>
      <p class="muted">أقسام المدير (الحسابات، المستثمرين، فريق العمل، التقارير، متابعة الزيارات) مقفولة على أي موظف. قفل الأفعال بيتمنع من قاعدة البيانات، وإخفاء المعلومة إخفاء من العرض.</p>
      <div class="actions"><button class="btn-primary" type="button" data-save>حفظ</button><small class="muted" data-msg role="status"></small></div>`;
    const $ = (s) => viewEl.querySelector(s);
    const msg = () => $('[data-msg]');

    const count = (p) => {
      if (!p.items.length) return pageOn(u, p) ? 'مفتوحة' : 'مقفولة';
      if (!pageOn(u, p)) return 'مقفولة';
      return `${p.items.filter(i => itemOn(u, i)).length} من ${p.items.length}`;
    };
    const match = (p) => !q || p.label.includes(q) || p.items.some(i => i.t.includes(q));
    const rows = (p) => {
      const hit = (i) => !q || p.label.includes(q) || i.t.includes(q);
      const col = (title, list) => list.length ? `<div class="pm-col"><div class="pm-h"><b>${title}</b><span class="muted">${list.filter(i => itemOn(u, i)).length} من ${list.length}</span></div>
        ${list.filter(hit).map(i => `<label class="pm-row"><span>${i.t}</span>${sw(itemOn(u, i), `data-item="${p.items.indexOf(i)}" data-page="${p.key}"`, i.t)}</label>`).join('')}</div>` : '';
      return p.items.length ? `<div class="pm-cols">${col('يشوف إيه', p.items.filter(i => i.see))}${col('يعمل إيه', p.items.filter(i => !i.see))}</div>`
        : '<p class="muted">الصفحة دي بمفتاح واحد: ظاهرة أو لأ.</p>';
    };
    const tools = (p) => `<div class="pm-bulk"><button type="button" class="btn-small ghost" data-all="1" data-page="${p.key}">افتح الكل</button><button type="button" class="btn-small ghost" data-all="0" data-page="${p.key}">اقفل الكل</button></div>`;
    const head = (p) => `<div class="pm-item ${p.key === sel && !phone() ? 'on' : ''}"><button type="button" class="pm-open" data-open="${p.key}"><b>${p.label}</b><span class="muted">${count(p)}</span></button>${p.fixed ? '' : sw(pageOn(u, p), `data-pg="${p.key}"`, p.label)}</div>`;

    const draw = () => {
      const list = PAGES.filter(match);
      if (!list.some(p => p.key === sel) && list[0]) sel = list[0].key;
      const cur = PAGES.find(p => p.key === sel);
      $('#pm-body').innerHTML = !list.length ? '<div class="empty">مفيش حاجة بالاسم ده</div>'
        : phone() ? `<div class="pm-list">${list.map(p => `<div class="pm-card">${head(p)}${open === p.key || q ? tools(p) + rows(p) : ''}</div>`).join('')}</div>`
          : `<div class="pm-split"><div class="pm-card pm-side">${list.map(head).join('')}</div><div class="pm-card pm-main"><div class="pm-title"><h3>صفحة ${cur.label}</h3><div class="pm-title-acts">${tools(cur)}${cur.fixed ? '' : `<label class="pm-vis">الصفحة ظاهرة ${sw(pageOn(u, cur), `data-pg="${cur.key}"`, 'الصفحة ظاهرة')}</label>`}</div></div>${rows(cur)}</div></div>`;
      viewEl.querySelectorAll('[data-tpl]').forEach(b => b.classList.toggle('on', b.dataset.tpl === tpl));
      const start = PAGES.filter(p => !p.fixed && pageOn(u, p));
      $('#pm-start').innerHTML = start.map(p => `<option value="${p.key}" ${u.startPage === p.key ? 'selected' : ''}>${findLabel(p.key) || p.label}</option>`).join('') || '<option value="">مفيش صفحة مفتوحة</option>';
    };
    const changed = () => { tpl = 'custom'; msg().textContent = 'فيه تعديلات لسه ما اتحفظتش'; draw(); };

    $('#pm-body').onclick = (e) => {
      const o = e.target.closest('[data-open]'), all = e.target.closest('[data-all]');
      if (o) { sel = o.dataset.open; open = open === sel ? null : sel; draw(); }
      if (all) {
        const p = PAGES.find(x => x.key === all.dataset.page), on = all.dataset.all === '1';
        setPageOn(u, p, on);
        p.items.forEach(i => setItem(u, i, on));
        changed();
      }
    };
    $('#pm-body').onchange = (e) => {
      const t = e.target;
      if (t.dataset.pg) setPageOn(u, PAGES.find(p => p.key === t.dataset.pg), t.checked);
      else if (t.dataset.item !== undefined) setItem(u, PAGES.find(p => p.key === t.dataset.page).items[Number(t.dataset.item)], t.checked);
      else return;
      changed();
    };
    $('#pm-q').oninput = (e) => { q = e.target.value.trim(); draw(); };
    $('#pm-tpl').onclick = (e) => {
      const b = e.target.closest('[data-tpl]');
      if (!b) return;
      applyTemplate(u, b.dataset.tpl); tpl = b.dataset.tpl;
      msg().textContent = b.dataset.tpl === 'custom' ? '' : 'اتطبق القالب، دوس حفظ'; draw();
    };
    $('#pm-copy').onchange = (e) => {
      const from = others.find(x => x.id === e.target.value);
      if (!from) return;
      Object.assign(u, permsOf(from)); tpl = 'custom';
      msg().textContent = 'اتنسخت الصلاحيات، دوس حفظ'; draw();
    };
    $('#pm-start').onchange = (e) => { u.startPage = e.target.value; changed(); };
    const payData = () => {
      const pct = Number($('#sp-pct').value || 0);
      if (!(pct >= 0 && pct <= 100)) return null;
      return { custodyAccountId: $('#sp-custody').value, commissionBps: Math.round(pct * 100), commissionBase: $('#sp-base').value, commissionFixed: Math.max(0, Math.round(Number($('#sp-fixed').value || 0) * 100)) };
    };
    viewEl.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
      const pay = payData();
      if (!pay) { msg().textContent = 'العمولة من 0 لـ 100'; return; }
      b.disabled = true;
      try {
        u.startPage = $('#pm-start').value || 'dashboard';
        await ops.updateUser(user.id, { ...permsOf(u), ...pay });
        Object.assign(user, permsOf(u), pay);
        msg().textContent = 'اتحفظ ✓';
        msg().scrollIntoView({ block: 'nearest' });
      } catch { msg().textContent = 'مش قادر أحفظ دلوقتي'; }
      b.disabled = false;
    });
    $('#pm-back').onclick = back;
    $('#pm-preview').onclick = () => startPreview({ uid: user.id, user: { ...user, ...permsOf(u), ...(payData() || {}) } });
    draw();
  }

  async function newAccount() {
    const accounts = (await cashAccounts()).filter(a => a.type !== 'bank' && a.id !== 'main');
    let job = 'collector', tpl = 'collector';
    const bg = popup('حساب جديد', `<form class="card-form ac-form" novalidate>
      <b>نوعه إيه؟</b><div class="ac-kinds"><button type="button" data-job="collector" class="on"><b>مندوب</b><small>بيلف ويحصّل</small></button><button type="button" data-job="sales"><b>موظف</b><small>شغل المكتب والبيع</small></button></div>
      <div class="grid">
        <label>الاسم *<input data-u="name" autocomplete="off"></label>
        <label>رقم الموبايل<input data-u="phone" type="tel" dir="ltr" autocomplete="off"></label>
        <label>اسم المستخدم (أو إيميل) *<input data-u="login" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="mohamed"></label>
        <label><span>كلمة المرور * · <button type="button" class="link-btn" data-gen>ولّد واحدة</button></span><input data-u="password" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
        <label>خزنة العهدة<select data-u="custody"><option value="">من غير عهدة</option><option value="new">عهدة جديدة باسمه</option>${accountOptions(accounts, '')}</select></label>
        <label>العمولة: نسبة من التحصيل %<input data-u="pct" type="number" min="0" max="100" step="0.01" value="0"></label>
      </div>
      <p class="muted">الصلاحيات: <b data-tplname>قالب مندوب تحصيل</b>. تقدر تعدلها بعد ما الحساب يتعمل.</p>
      <p class="muted">لو دخل باسم مستخدم ونسي كلمة المرور، مفيش رابط استعادة: هتعمل له حساب جديد.</p>
      <div class="actions"><button class="btn-primary" type="submit">اعمل الحساب</button><small class="ferr" data-msg role="status"></small></div></form>`);
    const form = bg.querySelector('form'), f = (k) => form.querySelector(`[data-u="${k}"]`), msg = form.querySelector('[data-msg]');
    const setJob = (j) => {
      job = tpl = j;
      form.querySelectorAll('[data-job]').forEach(b => b.classList.toggle('on', b.dataset.job === j));
      form.querySelector('[data-tplname]').textContent = 'قالب ' + TEMPLATES[tpl];
      if (!accounts.length || f('custody').value === '' || f('custody').value === 'new') f('custody').value = j === 'collector' ? 'new' : '';
    };
    form.querySelectorAll('[data-job]').forEach(b => b.onclick = () => setJob(b.dataset.job));
    setJob('collector');
    form.querySelector('[data-gen]').onclick = (e) => { e.preventDefault(); f('password').value = genPassword(); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries([...form.querySelectorAll('[data-u]')].map(x => [x.dataset.u, x.dataset.u === 'password' ? x.value : x.value.trim()]));
      const pct = Number(v.pct || 0);
      if (v.name.length < 2) { msg.textContent = 'اكتب الاسم'; return; }
      if (isUsername(v.login) ? !validUsername(v.login) : !/^\S+@\S+\.\S+$/.test(v.login)) { msg.textContent = 'اسم المستخدم 3 حروف أو أكتر: إنجليزي وأرقام من غير مسافات (أو إيميل صحيح)'; return; }
      if (v.password.length < 6) { msg.textContent = 'كلمة المرور 6 حروف على الأقل'; return; }
      if (!(pct >= 0 && pct <= 100)) { msg.textContent = 'العمولة من 0 لـ 100'; return; }
      const btn = form.querySelector('[type="submit"]'); btn.disabled = true; msg.textContent = 'جاري الإضافة...';
      try {
        const extra = { ...permsOf(applyTemplate({}, tpl)), jobType: job, phone: v.phone, username: isUsername(v.login) ? v.login.toLowerCase() : '',
          commissionBps: Math.round(pct * 100), commissionBase: 'collections', commissionFixed: 0 };
        const { custodyFailed } = await createStaff({ name: v.name, email: toEmail(v.login), password: v.password, custody: v.custody, extra });
        done(bg, { ...v, login: isUsername(v.login) ? v.login.toLowerCase() : v.login, job, custodyFailed });
      } catch (err) {
        btn.disabled = false;
        msg.textContent = err.code === 'auth/email-already-in-use' ? (isUsername(v.login) ? 'اسم المستخدم ده مستخدم قبل كده' : 'الإيميل ده ليه حساب دخول قبل كده')
          : err.code === 'auth/weak-password' ? 'كلمة المرور ضعيفة' : err.code === 'auth/invalid-email' ? 'اسم المستخدم أو الإيميل مش مقبول' : 'مش قادر أعمل الحساب دلوقتي';
      }
    };
  }

  function done(bg, v) {
    const kind = v.job === 'collector' ? 'مندوب' : 'موظف';
    const text = `حسابك على دفق\nالرابط: ${new URL('./login.html', location.href)}\nاسم المستخدم: ${v.login}\nكلمة المرور: ${v.password}`;
    const wa = v.phone && waLink(v.phone, text);
    bg.querySelector('form').outerHTML = `<div class="ac-done"><h3 class="green">✓ الحساب اتعمل</h3>
      <div class="pf-row"><span class="muted">الاسم</span><b>${hx(v.name)} (${kind})</b></div>
      <div class="pf-row"><span class="muted">اسم المستخدم</span><b dir="ltr">${hx(v.login)}</b></div>
      <div class="pf-row"><span class="muted">كلمة المرور</span><b dir="ltr">${hx(v.password)}</b></div>
      ${v.note ? `<p class="ferr">${hx(v.note)}</p>` : ''}
      ${v.custodyFailed ? '<p class="ferr">الحساب اتعمل بس العهدة ما اتفتحتش. اختارها من شاشة الصلاحيات.</p>' : ''}
      ${wa ? `<a class="btn-primary" target="_blank" rel="noopener" href="${wa}">ابعتها له واتساب</a>` : ''}
      <button type="button" class="btn-small ghost" data-copy>انسخ البيانات</button>
      <small class="muted">كلمة المرور بتظهر هنا مرة واحدة بس.</small></div>`;
    bg.querySelector('[data-copy]').onclick = async (e) => {
      try { await navigator.clipboard.writeText(text); e.target.textContent = 'اتنسخت ✓'; } catch { e.target.textContent = 'المتصفح منع النسخ'; }
    };
    bg.querySelector('[data-x]').onclick = () => { bg.remove(); back(); };
  }

  // حساب دخول جديد لنفس الموظف (لو نسي كلمة المرور): بنفس الصلاحيات والعهدة والعملاء
  function newLogin(old) {
    const base = old.username || loginName(old.email).split('@')[0];
    const bg = popup('حساب دخول جديد', `<form class="card-form ac-form" novalidate>
      <p>هيتعمل حساب جديد لـ <b>${hx(old.name || base)}</b> بنفس صلاحياته وعهدته وعملاءه، والقديم هيتوقف.</p>
      <p class="muted">لازم اسم مستخدم جديد، وسجل أدائه القديم هيفضل على الحساب القديم.</p>
      <div class="grid">
        <label>اسم المستخدم الجديد (أو إيميل) *<input data-u="login" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" value="${hx(base + '2')}"></label>
        <label><span>كلمة المرور * · <button type="button" class="link-btn" data-gen>ولّد واحدة</button></span><input data-u="password" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      </div>
      <div class="actions"><button class="btn-primary" type="submit">اعمل الحساب</button><small class="ferr" data-msg role="status"></small></div></form>`);
    const form = bg.querySelector('form'), f = (k) => form.querySelector(`[data-u="${k}"]`), msg = form.querySelector('[data-msg]');
    bg.querySelector('[data-x]').onclick = () => bg.remove();
    form.querySelector('[data-gen]').onclick = (e) => { e.preventDefault(); f('password').value = genPassword(); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const login = f('login').value.trim(), password = f('password').value;
      if (isUsername(login) ? !validUsername(login) : !/^\S+@\S+\.\S+$/.test(login)) { msg.textContent = 'اسم المستخدم 3 حروف أو أكتر: إنجليزي وأرقام من غير مسافات (أو إيميل صحيح)'; return; }
      if (password.length < 6) { msg.textContent = 'كلمة المرور 6 حروف على الأقل'; return; }
      const btn = form.querySelector('[type="submit"]'); btn.disabled = true; msg.textContent = 'جاري الإضافة...';
      const { id, name, email, username, createdAt, createdBy, updatedAt, active, role, custodyAccountId, ...extra } = old;
      let newId;
      try {
        ({ uid: newId } = await createStaff({ name: name || base, email: toEmail(login), password, custody: custodyAccountId || '',
          extra: { ...extra, username: isUsername(login) ? login.toLowerCase() : '' } }));
      } catch (err) {
        btn.disabled = false;
        msg.textContent = err.code === 'auth/email-already-in-use' ? 'اسم المستخدم ده مستخدم قبل كده' : err.code === 'auth/weak-password' ? 'كلمة المرور ضعيفة' : 'مش قادر أعمل الحساب دلوقتي';
        return;
      }
      let failed = -1;
      try { ({ failed } = await ops.moveStaff(old.id, newId)); } catch { /* يتقال للمدير تحت */ }
      done(bg, { name: name || base, phone: old.phone || '', login: isUsername(login) ? login.toLowerCase() : login, password, job: old.jobType,
        note: failed === 0 ? '' : 'الحساب اتعمل، بس نقل العملاء ما كملش. انقلهم من شاشة العملاء ووقّف الحساب القديم.' });
    };
  }

  return { renderPermissions, newAccount, newLogin };
}
