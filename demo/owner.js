// لوحة مالك النظام: الشركات والاشتراكات والباقات والمدفوعات.
// بتقرا وتكتب مستند الشركة ومؤشر المستخدم بس — مفيش وصول لبيانات عملاء أي شركة.
import { initializeApp, deleteApp } from './demo-firebase.js';
import { getAuth, onAuthStateChanged, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, initializeAuth, inMemoryPersistence } from './demo-firebase.js';
import { getFirestore, doc, getDoc, getDocs, collection, writeBatch, updateDoc, serverTimestamp } from './demo-firebase.js';
import { firebaseConfig } from './firebase-config.js';
import { PLANS, ADDONS, GRACE_DAYS, subState, limitsOf, monthlyPrice, addDays } from './subscription.js';
import { money as fmtMoney } from './money.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const root = document.getElementById('root');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const ym = (d = today()) => d.slice(0, 7);
const fmt = (p) => fmtMoney(p).replace(/\.00$/, '');
const hx = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
// 2027-01-25 → 25 يناير 2027
const dateAr = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? `${Number(m[3])} ${AR_MONTHS[Number(m[2]) - 1]} ${m[1]}` : (s || '—'); };
const monthAr = (s) => { const m = /^(\d{4})-(\d{2})$/.exec(String(s || '')); return m ? `${AR_MONTHS[Number(m[2]) - 1]} ${m[1]}` : s; };
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join('');
const addMonths = (d, n) => {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

// ===== أيقونات وقطع الواجهة: نفس شكل التصور =====
const P = { home: 'M3 11l9-8 9 8M5 10v10h14V10', co: 'M4 21V5l8-2v18M12 9l8 2v10M2 21h20M7 8h2M7 12h2M7 16h2', box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8', cash: 'M3 6h18v12H3zM12 9a3 3 0 100 6 3 3 0 000-6', plus: 'M12 5v14M5 12h14', ok: 'M5 12l5 5L20 7', clock: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 3', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4', warn: 'M12 3l10 18H2zM12 10v4M12 18h.01', gift: 'M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7c-5 0-5-5-2-4l2 4c0 0 1-5 3-4s1 4-3 4', users: 'M9 11a4 4 0 100-8 4 4 0 000 8M2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 000-6M18 15c3 .5 4 3 4 6', pause: 'M8 5v14M16 5v14', back: 'M15 5l-7 7 7 7' };
const i = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></svg>`;
const BADGE = { active: ['ok', 'نشط'], ok: ['ok', 'نشط'], soon: ['clock', 'قرّب ينتهي'], trial: ['gift', 'تجربة'], grace: ['warn', 'مهلة'], expired: ['lock', 'قراءة فقط'], suspended: ['pause', 'موقوف'], missing: ['warn', 'بلا اشتراك'] };
const CLS = { active: 'ok', ok: 'ok', soon: 'soon', trial: 'trial', grace: 'soon', expired: 'ro', suspended: 'off', missing: 'off' };
const badge = (st, text) => `<span class="bd ${CLS[st] || 'off'}">${i(BADGE[st]?.[0] || 'warn')}${hx(text || BADGE[st]?.[1] || st)}</span>`;
const kpi = (c, ic, l, v, s) => `<div class="kpi" style="--c:${c}"><span class="ki">${i(ic)}</span><small>${l}</small><b>${v}</b><em>${s}</em></div>`;
const use = (l, a, b, p, full) => `<div class="use"><div><span>${l}</span><b><bdi>${a} / ${b}</bdi></b></div><i><u style="width:${p}%;background:${full ? 'var(--err)' : 'var(--blue)'}"></u></i></div>`;
const addonRow = (k, n, act) => `<div class="ad"><span class="ki">${i(k === 'contracts' ? 'box' : k === 'users' ? 'users' : 'home')}</span>
  <div><b>${ADDONS[k].label}</b><small>${fmt(ADDONS[k].price)} ج.م / شهر</small></div>
  ${act ? `<span class="qty"><button type="button" class="qb" data-addon="${k}" data-step="-1">−</button><b>${n}</b><button type="button" class="qb" data-addon="${k}" data-step="1">+</button></span>`
    : `<b>${n}</b>`}</div>`;

// الوضع الغامق: نفس مفتاح البرنامج، عشان يفضل زي ما اختاره
const THEME_KEY = 'sky-theme';
const curTheme = () => document.documentElement.dataset.theme || 'light';
const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem(THEME_KEY, t); } catch {} };
const toggleTheme = () => setTheme(curTheme() === 'dark' ? 'light' : 'dark');
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>';
const themeText = () => (curTheme() === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن');

const NAV = [['home', 'الرئيسية', 'home'], ['companies', 'الشركات', 'co'], ['plans', 'الباقات', 'box'], ['payments', 'المدفوعات', 'cash']];
let page = 'home', current = null, companies = [], msg = '';

function side() {
  return `<aside><img class="lg l" src="dafq-logo.png" alt="دفق"><img class="lg d" src="dafq-logo-dark.png" alt="دفق">
    <div class="own">لوحة المالك</div>
    ${NAV.map(([k, label, ic]) => `<button type="button" class="nv ${page === k ? 'on' : ''}" data-go="${k}">${i(ic)}${label}</button>`).join('')}
    <button type="button" class="nv nvtheme" data-theme-go>${MOON}${themeText()}</button>
    <button type="button" class="nv" data-logout>${i('lock')}خروج</button></aside>`;
}
const win = (title, sub, body, btn = '') => `<div class="win">${side()}<main>
  <header><div><h2>${hx(title)}</h2><p>${hx(sub)}</p></div>${btn}</header>
  ${msg ? `<div class="al ok" style="--c:#16a36a;margin-bottom:12px"><div><b>${hx(msg)}</b></div></div>` : ''}
  ${body}</main></div>`;

// ===== البيانات =====
async function load() {
  const snap = await getDocs(collection(db, 'companies'));
  companies = await Promise.all(snap.docs.map(async (d) => {
    const co = { id: d.id, ...d.data() };
    const [cnt, bills] = await Promise.all([
      getDoc(doc(db, 'companies', co.id, 'counters', ym())).then((x) => (x.exists() ? x.data() : null)).catch(() => null),
      getDocs(collection(db, 'companies', co.id, 'billing')).then((s) => s.docs.map((b) => ({ id: b.id, ...b.data() }))).catch(() => []),
    ]);
    return { ...co, counter: cnt, bills };
  }));
  companies.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
}
const stOf = (co) => subState(co, today());

// ===== الشاشات =====
function home() {
  const rows = companies.map((c) => ({ c, s: stOf(c) }));
  const n = (f) => rows.filter(f).length;
  const paidThisMonth = companies.flatMap((c) => c.bills).filter((b) => String(b.date).startsWith(ym())).reduce((t, b) => t + (b.amount || 0), 0);
  const kpis = [
    kpi('#16a36a', 'ok', 'شركات نشطة', n((x) => x.s.state === 'active'), 'بتدفع ومنتظمة'),
    kpi('#e9a23b', 'clock', 'قرّبت تنتهي', n((x) => x.s.state === 'soon' || x.s.state === 'grace'), 'خلال 7 أيام'),
    kpi('#8b5cf6', 'gift', 'تجربة مجانية', n((x) => x.s.state === 'trial'), 'لسه بتجرب'),
    kpi('#c93636', 'lock', 'منتهية', n((x) => x.s.state === 'expired' || x.s.state === 'suspended'), 'قراءة فقط'),
    kpi('#087bee', 'cash', `تحصيل ${monthAr(ym())}`, fmt(paidThisMonth), 'ج.م'),
  ].join('');
  const need = rows.filter((x) => ['soon', 'grace', 'expired', 'trial', 'suspended'].includes(x.s.state));
  const alerts = need.length ? need.map(({ c, s }) => `<div class="al ${CLS[s.state]}" style="--c:${s.tone === 'bad' ? '#c93636' : s.tone === 'trial' ? '#8b5cf6' : '#e9a23b'}">
      <span class="ki">${i(BADGE[s.state][0])}</span><div><b>${hx(c.name)}</b><small>${hx(s.label)}${c.endDate ? ' · ' + dateAr(c.endDate) : ''}</small></div>
      <button type="button" class="btn sm" data-open="${c.id}">فتح</button></div>`).join('')
    : '<div class="card pad muted">مفيش حاجة محتاجة منك دلوقتي.</div>';
  return win('أهلاً بيك', `${new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${companies.length} شركة`,
    `<div class="kpis">${kpis}</div><h3>محتاجين منك حاجة</h3><div class="als">${alerts}</div>
     <h3>كل الشركات</h3><div class="card">${table()}</div>`,
    `<button type="button" class="btn" data-go="new">${i('plus')}شركة جديدة</button>`);
}

function table() {
  if (!companies.length) return '<div class="pad muted">مفيش شركات لسه. ابدأ بـ«شركة جديدة».</div>';
  const r = companies.map((c) => {
    const s = stOf(c), lim = limitsOf(c);
    return `<tr><td><b>${hx(c.name)}</b></td><td>${hx(PLANS[c.planKey]?.name || c.planName || '—')}</td>
      <td><bdi>${c.counter?.contracts || 0} / ${lim.contracts || '—'}</bdi></td>
      <td><bdi>${fmt(monthlyPrice(c))}</bdi> ج.م</td><td>${hx(dateAr(c.endDate))}</td><td>${badge(s.state, s.label)}</td>
      <td><button type="button" class="btn sm ghost" data-open="${c.id}">فتح</button></td></tr>`;
  }).join('');
  // على الموبايل كروت بدل الجدول، زي التصور
  const cards = companies.map((c) => {
    const s = stOf(c), lim = limitsOf(c);
    return `<button type="button" class="co-card" data-open="${c.id}"><div class="row sp"><b>${hx(c.name)}</b>${badge(s.state, s.label)}</div>
      <div class="row sp mut"><span>${hx(PLANS[c.planKey]?.name || '—')} · <bdi>${c.counter?.contracts || 0} / ${lim.contracts || '—'}</bdi> عقد</span>
      <span>${hx(dateAr(c.endDate))}</span></div></button>`;
  }).join('');
  return `<div class="table-wrap only-wide"><table><tr><th>الشركة</th><th>الباقة</th><th>عقود الشهر</th><th>الشهري</th><th>ينتهي في</th><th>الحالة</th><th></th></tr>${r}</table></div>
    <div class="co-cards only-phone">${cards}</div>`;
}

const companiesPage = () => win('الشركات', `${companies.length} شركة`, `<div class="card">${table()}</div>`,
  `<button type="button" class="btn" data-go="new">${i('plus')}شركة جديدة</button>`);

function detail() {
  const c = companies.find((x) => x.id === current);
  if (!c) return companiesPage();
  const s = stOf(c), lim = limitsOf(c), cnt = c.counter?.contracts || 0;
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const bills = [...c.bills].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const planChips = Object.entries(PLANS).map(([k, p]) => `<button type="button" class="chip ${c.planKey === k ? 'on' : ''}" data-plan="${k}">${p.name}</button>`).join('');
  return win(c.name || '—', `${c.adminEmail ? `<bdi dir="ltr">${hx(c.adminEmail)}</bdi> · ` : ''}مشتركة من ${hx(c.startDate || '—')}`,
    `<button type="button" class="btn ghost" data-go="companies" style="margin-bottom:12px">${i('back')}رجوع للشركات</button>
     <div class="two">
      <div class="card pad"><h3>الاشتراك</h3>
        <div class="row">${badge(s.state, s.label)}<span class="tag">${hx(PLANS[c.planKey]?.name || '—')}</span></div>
        <div class="big">${fmt(monthlyPrice(c))} <small>ج.م / ${c.period === 'yearly' ? 'سنة' : 'شهر'}</small></div>
        <p class="mut">${c.endDate ? (s.daysLeft >= 0 ? `ينتهي ${dateAr(c.endDate)} · باقي ${s.daysLeft} يوم` : `انتهى ${dateAr(c.endDate)}`) : 'من غير تاريخ انتهاء'}</p>
        <div class="acts">
          <button type="button" class="btn" data-act="renew">${i('cash')}تسجيل دفعة وتجديد</button>
          <button type="button" class="btn ghost" data-act="free">مدّ أيام مجانية</button>
          <button type="button" class="btn ghost ${c.status === 'suspended' ? '' : 'red'}" data-act="toggle">${i('pause')}${c.status === 'suspended' ? 'إعادة التشغيل' : 'إيقاف'}</button>
        </div>
        <h3>الباقة</h3><div class="row">${planChips}</div>
      </div>
      <div class="card pad"><h3>الاستخدام الشهر ده</h3>
        ${use('عقود ' + monthAr(ym()), cnt, lim.contracts, pct(cnt, lim.contracts), cnt >= lim.contracts)}
        <div class="sum"><div><span>حد المستخدمين</span><b>${lim.users}</b></div>
          <div><span>حد الفروع</span><b>${lim.branches}</b></div>
          <div><span>حد المخازن</span><b>${lim.warehouses}</b></div></div>
        <p class="mut">العملاء والأقساط والفواتير بلا حدود · عدّاد العقود بيتصفّر أول كل شهر.
          بياناتهم نفسها مقفولة عليك: إنت بتشوف الاشتراك والعدادات بس.</p>
      </div>
     </div>
     <div class="card pad" style="margin-top:16px"><div class="row sp"><h3 style="margin:0">زوّد لها من غير ما تغيّر الباقة</h3>
        <span class="mut">الإجمالي الشهري <b>${fmt(monthlyPrice(c))} ج.م</b></span></div>
       <div class="addons three-ad">${['contracts', 'users', 'branches'].map((k) => addonRow(k, Number(c.addons?.[k] || 0), true)).join('')}</div>
       <p class="mut">أي زيادة بتفتح على طول وبتتحسب في الفاتورة الجاية.</p></div>
     <h3>سجل المدفوعات</h3>
     <div class="card">${bills.length ? `<div class="table-wrap"><table><tr><th>التاريخ</th><th>المبلغ</th><th>الطريقة</th><th>عن المدة</th></tr>
       ${bills.map((b) => `<tr><td>${hx(dateAr(b.date))}</td><td><b>${fmt(b.amount || 0)} ج.م</b></td><td>${hx(b.method || '')}</td><td>${hx(dateAr(b.from))} – ${hx(dateAr(b.to))}</td></tr>`).join('')}</table></div>`
      : '<div class="pad muted">مفيش مدفوعات مسجلة.</div>'}</div>`);
}

function plansPage() {
  const card = (k, p) => `<div class="plan ${k === 'pro' ? 'hot' : ''}" style="--c:${{ trial: '#8b5cf6', basic: '#087bee', pro: '#16a36a', custom: '#e9a23b' }[k]}">
    <h3>${p.name}</h3><div class="big">${k === 'custom' ? '—' : fmt(p.price)} <small>${k === 'trial' ? '14 يوم' : k === 'custom' ? 'حسب الاتفاق' : 'ج.م / شهر'}</small></div>
    <ul>${k === 'custom' ? '<li>حدود إنت بتحددها</li><li>سعر لكل شركة</li>'
      : `<li>${i('ok')}${p.contracts} عقد في الشهر</li><li>${i('ok')}${p.users} مستخدمين</li><li>${i('ok')}${p.branches} فرع و${p.warehouses} مخزن</li><li>${i('ok')}عملاء بلا حدود</li>`}</ul></div>`;
  return win('الباقات والأسعار', 'كل الشاشات مفتوحة في كل الباقات · الفرق في الأعداد بس',
    `<div class="plans">${Object.entries(PLANS).map(([k, p]) => card(k, p)).join('')}</div>
     <div class="two" style="margin-top:16px">
       <div class="card pad"><h3>أسعار الزيادة فوق الباقة</h3><div class="addons">${['contracts', 'users', 'branches'].map((k) => addonRow(k, '', false)).join('')}</div></div>
       <div class="card pad"><h3>مدة الدفع</h3><div class="sum">
         <div><span>الأساسية سنوي</span><b>${fmt(PLANS.basic.price * 10)} ج.م</b></div>
         <div><span>المتقدمة سنوي</span><b>${fmt(PLANS.pro.price * 10)} ج.م</b></div></div>
         <p class="mut">السنوي بسعر 10 شهور.</p></div>
     </div>`);
}

function paymentsPage() {
  const all = companies.flatMap((c) => c.bills.map((b) => ({ ...b, co: c.name }))).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const month = all.filter((b) => String(b.date).startsWith(ym())).reduce((t, b) => t + (b.amount || 0), 0);
  const expected = companies.filter((c) => stOf(c).state !== 'suspended' && c.planKey !== 'trial').reduce((t, c) => t + monthlyPrice(c), 0);
  const late = companies.filter((c) => ['grace', 'expired'].includes(stOf(c).state)).reduce((t, c) => t + monthlyPrice(c), 0);
  return win('المدفوعات', 'تسجيل يدوي · من غير بوابة دفع',
    `<div class="kpis k3">${kpi('#16a36a', 'cash', `تحصيل ${monthAr(ym())}`, fmt(month), `ج.م · ${all.filter((b) => String(b.date).startsWith(ym())).length} دفعة`)}
      ${kpi('#087bee', 'box', 'المتوقع الشهري', fmt(expected), 'ج.م')}${kpi('#c93636', 'warn', 'متأخر', fmt(late), 'ج.م')}</div>
     <div class="card" style="margin-top:16px">${all.length ? `<div class="table-wrap"><table><tr><th>التاريخ</th><th>الشركة</th><th>المبلغ</th><th>الطريقة</th><th>عن المدة</th></tr>
       ${all.map((b) => `<tr><td>${hx(dateAr(b.date))}</td><td><b>${hx(b.co)}</b></td><td>${fmt(b.amount || 0)} ج.م</td><td>${hx(b.method || '')}</td><td>${hx(b.from || '')} – ${hx(b.to || '')}</td></tr>`).join('')}</table></div>`
      : '<div class="pad muted">مفيش مدفوعات مسجلة لسه.</div>'}</div>`);
}

const fld = (l, id, v = '', hint = '', type = 'text') => `<label><span>${l}</span><div class="in"><input id="${id}" type="${type}" value="${hx(v)}"></div>${hint ? `<small>${hint}</small>` : ''}</label>`;
function newPage() {
  const start = today();
  return win('شركة جديدة', '3 بيانات وتبقى جاهزة',
    `<button type="button" class="btn ghost" data-go="companies" style="margin-bottom:12px">${i('back')}رجوع</button>
     <div class="two">
      <div class="card pad"><h3>الشركة والمدير</h3>
        ${fld('اسم الشركة', 'f-name')}${fld('اسم المدير', 'f-admin')}${fld('رقم الموبايل', 'f-phone', '', '', 'tel')}
        ${fld('إيميل الدخول', 'f-email', '', '', 'email')}${fld('كلمة مرور مؤقتة', 'f-pass', '', 'المدير يغيّرها من الإعدادات', 'password')}
      </div>
      <div class="card pad"><h3>الباقة</h3>
        <div class="row">${Object.entries(PLANS).map(([k, p]) => `<button type="button" class="chip ${k === 'trial' ? 'on' : ''}" data-newplan="${k}">${p.name}</button>`).join('')}</div>
        <div class="sum"><div><span>تبدأ</span><b>${dateAr(start)}</b></div><div><span>تنتهي</span><b id="f-end">${dateAr(addDays(start, 14))}</b></div>
          <div><span>المطلوب دلوقتي</span><b id="f-due">0 ج.م</b></div></div>
        <button type="button" class="btn wide" id="f-save">${i('plus')}إنشاء الشركة</button>
        <p class="mut" id="f-msg">بعد الإنشاء ابعتله الإيميل وكلمة المرور على واتساب.</p>
      </div>
     </div>`);
}

// ===== العمليات =====
const upd = (id, data) => updateDoc(doc(db, 'companies', id), data);
async function renew(c) {
  const months = Number(prompt('تجديد كام شهر؟', c.period === 'yearly' ? '12' : '1') || 0);
  if (!(months > 0)) return;
  const amount = Math.round(Number(prompt('المبلغ المدفوع (ج.م)', String(monthlyPrice(c) * months / 100)) || 0) * 100);
  if (!(amount >= 0)) return;
  const method = prompt('طريقة الدفع (إنستاباي / تحويل بنكي / نقدي)', 'إنستاباي') || '—';
  const from = c.endDate && c.endDate > today() ? c.endDate : today();
  const to = addMonths(from, months);
  const b = writeBatch(db);
  b.update(doc(db, 'companies', c.id), { endDate: to, graceEnd: addDays(to, GRACE_DAYS), status: 'active' });
  b.set(doc(db, 'companies', c.id, 'billing', newId()), { date: today(), amount, method, from, to, at: serverTimestamp() });
  await b.commit();
  msg = `اتجدد لحد ${to} واتسجلت دفعة ${fmt(amount)} ج.م`;
}
async function freeDays(c) {
  const days = Number(prompt('كام يوم مجاني؟', '7') || 0);
  if (!(days > 0)) return;
  const from = c.endDate && c.endDate > today() ? c.endDate : today();
  const to = addDays(from, days);
  await upd(c.id, { endDate: to, graceEnd: addDays(to, GRACE_DAYS), status: 'active' });
  msg = `اتمدت ${days} يوم لحد ${to}`;
}
async function toggle(c) {
  const off = c.status !== 'suspended';
  if (off && !confirm(`إيقاف ${c.name}؟ الشغل هيقف عندهم لحد ما تشغّلها تاني.`)) return;
  await upd(c.id, { status: off ? 'suspended' : 'active' });
  msg = off ? 'الشركة اتوقفت' : 'الشركة اشتغلت تاني';
}
const limitFields = (planKey, addons) => {
  const p = PLANS[planKey] || PLANS.custom, a = addons || {};
  return {
    contractLimit: p.contracts + Number(a.contracts || 0) * ADDONS.contracts.step,
    userLimit: p.users + Number(a.users || 0),
    branchLimit: p.branches + Number(a.branches || 0),
    warehouseLimit: p.warehouses + Number(a.branches || 0),
  };
};
async function setPlan(c, planKey) {
  await upd(c.id, { planKey, planName: PLANS[planKey].name, price: PLANS[planKey].price, ...limitFields(planKey, c.addons) });
  msg = `الباقة بقت ${PLANS[planKey].name}`;
}
async function setAddon(c, key, step) {
  const addons = { ...(c.addons || {}) };
  addons[key] = Math.max(0, Number(addons[key] || 0) + step);
  await upd(c.id, { addons, ...limitFields(c.planKey, addons) });
  msg = 'الحدود اتحدثت';
}
async function createCompany(planKey) {
  const get = (id) => document.getElementById(id).value.trim();
  const name = get('f-name'), admin = get('f-admin'), phone = get('f-phone'), email = get('f-email'), pass = get('f-pass');
  const out = document.getElementById('f-msg');
  if (name.length < 2 || !email.includes('@') || pass.length < 6) { out.className = 'err'; out.textContent = 'اكتب اسم الشركة وإيميل صحيح وكلمة مرور 6 حروف على الأقل.'; return; }
  out.className = 'mut'; out.textContent = 'جاري الإنشاء...';
  const second = initializeApp(firebaseConfig, 'co-' + Date.now());
  let uid;
  try {
    const secondAuth = initializeAuth(second, { persistence: inMemoryPersistence });
    ({ user: { uid } } = await createUserWithEmailAndPassword(secondAuth, email, pass));
    await signOut(secondAuth);
  } catch (e) {
    out.className = 'err';
    out.textContent = e?.code === 'auth/email-already-in-use' ? 'الإيميل ده متسجل قبل كده.' : 'مش قادر أعمل الحساب. راجع الإيميل وكلمة المرور.';
    await deleteApp(second); return;
  }
  await deleteApp(second);
  const id = newId(), start = today();
  const end = planKey === 'trial' ? addDays(start, 14) : addMonths(start, 1);
  const b = writeBatch(db);
  b.set(doc(db, 'companies', id), { name, adminName: admin, adminEmail: email, adminPhone: phone, planKey, planName: PLANS[planKey].name,
    price: PLANS[planKey].price, period: 'monthly', status: 'active', startDate: start, endDate: end, graceEnd: addDays(end, GRACE_DAYS),
    addons: { contracts: 0, users: 0, branches: 0 }, ...limitFields(planKey, {}), createdAt: serverTimestamp() });
  b.set(doc(db, 'companies', id, 'users', uid), { name: admin || name, email, phone, role: 'admin', active: true, createdAt: serverTimestamp() });
  b.set(doc(db, 'userIndex', uid), { companyId: id });
  await b.commit();
  msg = `${name} اتعملت ✓ ابعتله الإيميل وكلمة المرور`;
  page = 'companies';
  await refresh();
}

// ===== التشغيل =====
let newPlan = 'trial';
function draw() {
  root.innerHTML = page === 'companies' ? companiesPage() : page === 'detail' ? detail()
    : page === 'plans' ? plansPage() : page === 'payments' ? paymentsPage() : page === 'new' ? newPage() : home();
  msg = '';
}
async function refresh() { await load(); draw(); }

root.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-go],[data-open],[data-act],[data-plan],[data-addon],[data-newplan],[data-logout],[data-theme-go],#f-save');
  if (!el) return;
  if (el.dataset.themeGo !== undefined) { toggleTheme(); return draw(); }
  const c = companies.find((x) => x.id === current);
  try {
    if (el.dataset.logout !== undefined) return signOut(auth);
    if (el.dataset.go) { page = el.dataset.go; if (page === 'new') newPlan = 'trial'; return draw(); }
    if (el.dataset.open) { current = el.dataset.open; page = 'detail'; return draw(); }
    if (el.dataset.newplan) {
      newPlan = el.dataset.newplan;
      root.querySelectorAll('[data-newplan]').forEach((b) => b.classList.toggle('on', b.dataset.newplan === newPlan));
      const end = newPlan === 'trial' ? addDays(today(), 14) : addMonths(today(), 1);
      document.getElementById('f-end').textContent = dateAr(end);
      document.getElementById('f-due').textContent = `${fmt(PLANS[newPlan].price)} ج.م`;
      return;
    }
    if (el.id === 'f-save') return createCompany(newPlan);
    if (!c) return;
    if (el.dataset.act === 'renew') await renew(c);
    else if (el.dataset.act === 'free') await freeDays(c);
    else if (el.dataset.act === 'toggle') await toggle(c);
    else if (el.dataset.plan) await setPlan(c, el.dataset.plan);
    else if (el.dataset.addon) await setAddon(c, el.dataset.addon, Number(el.dataset.step));
    else return;
    await refresh();
  } catch (err) {
    msg = '';
    root.querySelector('main')?.insertAdjacentHTML('afterbegin', `<div class="al ro" style="--c:#c93636;margin-bottom:12px"><div><b>مش قادر أنفذ العملية</b><small>${hx(err?.message || '')}</small></div></div>`);
  }
});

// صفحة الدخول ما بتعرضش أي بيانات: لا أسماء شركات ولا أرقام. وصف للي بتعمله اللوحة بس.
const OWN_FEATURES = [['co', 'الشركات والاشتراكات', 'كل شركة وباقتها وميعاد تجديدها'],
  ['cash', 'التجديد وتسجيل الدفعات', 'تجدد وتسجل الدفعة في خطوة'],
  ['box', 'الباقات والحدود', 'تغيّر الباقة وتزوّد الحدود وقت ما تحب'],
  ['lock', 'إيقاف وتشغيل', 'توقف الخدمة وترجّعها بضغطة']];
function loginBox(error = '') {
  root.innerHTML = `<div class="lgx">
    <aside class="story">
      <div class="plate"><img src="dafq-logo.png" alt="دفق DAFQ"></div>
      <div>
        <span class="ownchip">${i('lock')}لصاحب النظام بس</span>
        <h2>شركاتك واشتراكاتك في مكان واحد</h2>
        <p>تتابع كل شركة مشتركة في دفق: باقتها واستخدامها وميعاد تجديدها، وتجدد وتوقف بضغطة.</p>
      </div>
      <div class="cos">${OWN_FEATURES.map(([ic, t, s]) => `<div><span class="fic">${i(ic)}</span><span>${t}<br><small>${s}</small></span></div>`).join('')}</div>
      <p class="tiny">البيانات بتبان بعد الدخول بس.</p>
    </aside>
    <main class="access">
      <a class="tosite" href="../"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>الصفحة الرئيسية</a>
      <button type="button" class="themebtn" data-theme-go>${MOON}${themeText()}</button>
      <div class="card">
        <img class="cardlogo l" src="dafq-logo.png" alt="دفق DAFQ">
        <h1>لوحة المالك</h1>
        <p class="sub">سجّل الدخول بحسابك كصاحب النظام.</p>
        <div class="fld"><label for="lg-email">الإيميل</label><input id="lg-email" type="email" dir="ltr" autocomplete="username" placeholder="owner@dafq.app"></div>
        <div class="fld"><label for="lg-pass">كلمة المرور</label>
          <div class="pw"><input id="lg-pass" type="password" autocomplete="current-password">
            <button type="button" class="eye" id="lg-eye" aria-label="إظهار كلمة المرور"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div>
        <div class="err" role="alert">${hx(error)}</div>
        <button type="button" class="submit" id="lg-go">دخول</button>
        <div class="foot">مش صاحب النظام؟ <a href="login.html">ادخل على البرنامج</a></div>
      </div>
    </main></div>`;
  const pw = document.getElementById('lg-pass');
  document.getElementById('lg-eye').onclick = (ev) => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    ev.currentTarget.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
  };
  for (const el of [document.getElementById('lg-email'), pw]) el.onkeydown = (ev) => { if (ev.key === 'Enter') document.getElementById('lg-go').click(); };
  document.getElementById('lg-go').onclick = async (ev) => {
    ev.currentTarget.disabled = true;
    try {
      const { user } = await signInWithEmailAndPassword(auth, document.getElementById('lg-email').value.trim(), document.getElementById('lg-pass').value);
      await start(user);
    } catch { loginBox('الإيميل أو كلمة المرور غلط.'); }
  };
}

async function start(user) {
  if (!user) return loginBox();
  root.innerHTML = '<p style="padding:24px">جاري التحميل...</p>';
  const isOwner = await getDoc(doc(db, 'owners', user.uid)).then((d) => d.exists()).catch(() => false);
  if (!isOwner) {
    root.innerHTML = `<div class="win"><main style="padding-top:60px"><h2>الحساب ده مش حساب مالك</h2>
      <p class="mut">${hx(user.email || '')}</p><button type="button" class="btn" data-logout>خروج</button>
      <p class="mut"><a href="app.html">روح للبرنامج</a></p></main></div>`;
    return;
  }
  await refresh();
}

onAuthStateChanged(auth, (user) => { start(user); });
