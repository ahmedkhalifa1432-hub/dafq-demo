// لوحة مالك النظام: الشركات والاشتراكات والباقات والمدفوعات.
// بتقرا وتكتب مستند الشركة ومؤشر المستخدم بس — مفيش وصول لبيانات عملاء أي شركة.
import { initializeApp, deleteApp } from './demo-firebase.js?v=629393f61049';
import { getAuth, onAuthStateChanged, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, deleteUser, initializeAuth, inMemoryPersistence } from './demo-firebase.js?v=629393f61049';
import { getFirestore, doc, getDoc, getDocs, collection, writeBatch, updateDoc, serverTimestamp } from './demo-firebase.js?v=629393f61049';
import { firebaseConfig } from './firebase-config.js?v=629393f61049';
import { PLANS, ADDONS, GRACE_DAYS, subState, limitsOf, monthlyPrice, addDays } from './subscription.js?v=629393f61049';
import { money as fmtMoney } from './money.js?v=629393f61049';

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

// ===== أيقونات وقطع الواجهة: نفس التصور المعتمد =====
const P = { home: 'M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', co: 'M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 21V9h5a1 1 0 0 1 1 1v11M3 21h18M7 8h3M7 12h3M7 16h3', box: 'M3 7.5 12 3l9 4.5-9 4.5zM3 12l9 4.5L21 12M3 16.5 12 21l9-4.5', cash: 'M2.5 5.5h19v13h-19zM2.5 10h19', plus: 'M12 5v14M5 12h14', ok: 'M5 12l5 5L20 7', clock: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l3 3', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4', warn: 'M12 3l10 18H2zM12 10v4M12 18h.01', gift: 'M4 11h16v10H4zM3 7h18v4H3zM12 7v14', users: 'M9 11a4 4 0 100-8 4 4 0 000 8M2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 000-6M18 15c3 .5 4 3 4 6', pause: 'M8 5v14M16 5v14', back: 'M15 5l-7 7 7 7', search: 'M11 4a7 7 0 100 14 7 7 0 000-14M20 20l-3.5-3.5', out: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h12', dots: 'M5 12h.01M12 12h.01M19 12h.01', copy: 'M8.5 8.5h12v12h-12zM15.5 5.5h-9a2 2 0 0 0-2 2v9' };
const i = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></svg>`;
const WA = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2m0 2a8 8 0 1 1-4.1 14.9l-.3-.2-2.6.7.7-2.5-.2-.3A8 8 0 0 1 12 4m-3 4c-.3 0-.7.1-1 .5s-1 1-1 2.4 1 2.8 1.2 3c.1.2 2 3.2 5 4.4 2.4.9 2.9.8 3.4.7.6 0 1.8-.7 2-1.4s.3-1.3.2-1.4l-1-.5-1.6-.8c-.2 0-.4-.1-.6.2l-.8 1c-.2.2-.3.2-.5.1a6.5 6.5 0 0 1-3.3-2.9c-.2-.4 0-.5.2-.7l.4-.5.3-.5v-.5l-.8-2c-.2-.5-.4-.4-.6-.4z"/></svg>';
const LABEL = { active: 'نشط', ok: 'نشط', soon: 'قرّب ينتهي', trial: 'تجربة', grace: 'مهلة', expired: 'انتهى', suspended: 'موقوف', missing: 'بلا اشتراك' };
const TONE = { active: 'ok', ok: 'ok', soon: 'warn', grace: 'warn', trial: 'trial', expired: 'err', suspended: 'err', missing: 'err' };
const DOT = { ok: 'var(--ok)', warn: 'var(--warn)', trial: 'var(--blue-2)', err: 'var(--err)' };
const pill = (st, text) => `<span class="st ${TONE[st] || 'err'}"><span class="dot"></span>${hx(text || LABEL[st] || st)}</span>`;
const addonRow = (k, n, act) => `<div class="addon"><div><b>${ADDONS[k].label}</b><small>${fmt(ADDONS[k].price)} ج.م / شهر</small></div>
  ${act ? `<span class="stp"><button type="button" data-addon="${k}" data-step="-1" aria-label="أقل">−</button><span class="num">${n}</span><button type="button" data-addon="${k}" data-step="1" aria-label="أكتر">+</button></span>`
    : `<b class="num">${n}</b>`}</div>`;

// الوضع الغامق: نفس مفتاح البرنامج، عشان يفضل زي ما اختاره
const THEME_KEY = 'sky-theme';
const curTheme = () => document.documentElement.dataset.theme || 'light';
const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem(THEME_KEY, t); } catch {} };
const toggleTheme = () => setTheme(curTheme() === 'dark' ? 'light' : 'dark');
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>';
const themeText = () => (curTheme() === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن');

// واتساب: الرقم المصري 01xxxxxxxxx بيتحول لـ 20
const waDigits = (p) => { let d = String(p || '').replace(/\D/g, ''); if (!d) return ''; if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '20' + d.slice(1); else if (!d.startsWith('20')) d = '20' + d; return d; };
const waLink = (p, text) => { const d = waDigits(p); return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : ''; };
// كلمة سر مؤقتة: حروف وأرقام واضحة من غير 0/O/1/I عشان ما تتقراش غلط
const tempPass = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ', N = '23456789';
  const pick = (s, n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => s[x % s.length]).join('');
  return `${pick(A, 2)}${pick(N, 2)}-${pick(N, 2)}${pick(A, 2)}`;
};
const initials = (n) => { const w = String(n || '').trim().replace(/^ال/, ''); return w.slice(0, 2) || '؟'; };
const plural = (n, one, two, few) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? few : one);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

const NAV = [['home', 'الرئيسية', 'home'], ['companies', 'الشركات', 'co'], ['payments', 'المدفوعات', 'cash'], ['plans', 'الباقات', 'box']];
let page = 'home', current = null, companies = [], msg = '', filter = 'all', modal = '', q = '', created = null;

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
  companies.sort((a, b) => String(a.endDate || '9999').localeCompare(String(b.endDate || '9999')));
}
const stOf = (co) => subState(co, today());
const needsMe = (s) => ['soon', 'grace', 'expired', 'suspended', 'trial'].includes(s.state);
const FILTERS = [['all', 'الكل', () => true], ['need', 'محتاجة متابعة', (s) => needsMe(s)], ['active', 'نشطة', (s) => s.state === 'active'],
  ['trial', 'تجربة', (s) => s.state === 'trial'], ['expired', 'منتهية', (s) => ['expired', 'suspended'].includes(s.state)]];
const rowsOf = () => companies.map((c) => ({ c, s: stOf(c) }));
const shown = () => {
  const f = FILTERS.find(([k]) => k === filter) || FILTERS[0];
  const needle = q.trim();
  return rowsOf().filter(({ c, s }) => f[2](s) && (!needle || `${c.name || ''} ${c.adminName || ''} ${c.adminPhone || ''} ${c.adminEmail || ''}`.includes(needle)));
};

// ===== الهيكل =====
function side() {
  return `<aside>
    <div class="brand"><img class="lg l" src="dafq-logo.png" alt="دفق"><img class="lg d" src="dafq-logo-dark.png" alt="دفق"></div>
    <div class="own">لوحة المالك</div>
    ${NAV.map(([k, label, ic]) => `<button type="button" class="nv ${page === k ? 'on' : ''}" data-go="${k}">${i(ic)}${label}</button>`).join('')}
    <div class="sp"></div>
    <button type="button" class="nv" data-theme-go>${MOON}${themeText()}</button>
    <button type="button" class="nv" data-logout>${i('out')}خروج</button></aside>`;
}
const tabbar = () => `<nav class="tabbar">${NAV.map(([k, label, ic]) => `<button type="button" class="tab ${page === k || (page === 'new' && k === 'companies') ? 'on' : ''}" data-go="${k}">${i(ic)}<span>${label}</span></button>`).join('')}</nav>`;
const searchBox = () => `<div class="search">${i('search')}<input id="q" value="${hx(q)}" placeholder="دوّر على شركة أو رقم تليفون"></div>`;
const shell = (title, sub, body, { search = false, btn = '' } = {}) => `<div class="shell">${side()}<main>
  <div class="hd"><div><h1>${hx(title)}</h1><p>${sub}</p></div>${search ? searchBox() : ''}${btn}</div>
  ${msg ? `<div class="note ok">${hx(msg)}</div>` : ''}
  ${body}</main></div>${tabbar()}${panelView()}${modalView()}`;

// ===== الرئيسية =====
function moneyCard() {
  const months = [...Array(6)].map((_, n) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (5 - n)); return d.toISOString().slice(0, 7); });
  const sums = months.map((m) => companies.flatMap((c) => c.bills).filter((b) => String(b.date).startsWith(m)).reduce((t, b) => t + (b.amount || 0), 0));
  const top = Math.max(1, ...sums);
  const paid = sums[5], count = companies.flatMap((c) => c.bills).filter((b) => String(b.date).startsWith(ym())).length;
  const late = companies.filter((c) => ['grace', 'expired'].includes(stOf(c).state)).reduce((t, c) => t + monthlyPrice(c), 0);
  const lateN = companies.filter((c) => ['grace', 'expired'].includes(stOf(c).state)).length;
  const expected = companies.filter((c) => stOf(c).state !== 'suspended' && c.planKey !== 'trial').reduce((t, c) => t + monthlyPrice(c), 0);
  return `<div class="card">
    <div class="big"><div><div class="lbl">دخل ${monthAr(ym())}</div><div class="v num">${fmt(paid)} <span>ج.م</span></div></div>
      <div class="spark">${sums.map((v, n) => `<i class="${n === 5 ? 'on' : ''}" style="height:${Math.max(8, Math.round((v / top) * 100))}%"></i>`).join('')}</div></div>
    <div class="splits">
      <div class="split"><b class="num">${count} ${count === 1 ? 'دفعة' : count === 2 ? 'دفعتين' : count <= 10 ? 'دفعات' : 'دفعة'}</b><small>اتحصّلت الشهر ده</small></div>
      <div class="split ${late ? 'bad' : ''}"><b class="num">${fmt(late)} ج.م</b><small>متأخر${lateN ? ` · ${lateN} ${plural(lateN, 'شركة', 'شركتين', 'شركات')}` : ''}</small></div>
      <div class="split"><b class="num">${fmt(expected)} ج.م</b><small>المتوقع الشهري</small></div>
    </div></div>`;
}
function dueCard() {
  const need = rowsOf().filter(({ s }) => needsMe(s)).slice(0, 5);
  const line = ({ c, s }) => `<button type="button" class="duerow" data-open="${c.id}"><span class="dot" style="background:${DOT[TONE[s.state]]}"></span>
    <b>${hx(c.name)}</b> <span class="mut">${hx(s.label || LABEL[s.state])}</span><small>${hx(dateAr(c.endDate))}</small></button>`;
  return `<div class="card due"><div class="lbl">محتاجة منك حاجة</div>
    ${need.length ? need.map(line).join('') : '<p class="mut" style="margin:6px 0">مفيش حاجة محتاجة منك دلوقتي. كله تمام.</p>'}</div>`;
}
const filterBar = () => `<div class="filters">
  ${FILTERS.map(([k, label, f]) => `<button type="button" class="chip ${filter === k ? 'on' : ''} ${k === 'need' ? 'alert' : ''}" data-filter="${k}">${label} <span class="cnt num">${rowsOf().filter(({ s }) => f(s)).length}</span></button>`).join('')}
  <div class="sortby">مرتبة بـ: أقرب انتهاء</div></div>`;

function home() {
  const d = new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return shell('أهلاً بيك', `${hx(d)} — <bdi>${companies.length} ${plural(companies.length, 'شركة', 'شركتين', 'شركات')} مشتركة</bdi>`,
    `<div class="money">${moneyCard()}${dueCard()}</div>${filterBar()}${table()}`,
    { search: true, btn: `<button type="button" class="btn pri" data-go="new">${i('plus')}شركة جديدة</button>` });
}

// ===== جدول الشركات =====
function actionOf(c, s) {
  if (s.state === 'trial') return ['حوّلها لمدفوعة', 'pay'];
  if (['expired', 'grace', 'suspended'].includes(s.state)) return [`حصّل ${fmt(monthlyPrice(c))}`, 'pay'];
  return ['جدد ودفع', 'pay'];
}
function table() {
  const list = shown();
  if (!companies.length) return '<div class="tbl"><p class="empty">مفيش شركات لسه. ابدأ بـ«شركة جديدة».</p></div>';
  if (!list.length) return '<div class="tbl"><p class="empty">مفيش شركة بالوصف ده.</p></div>';
  const waText = (c) => `أهلاً ${c.adminName || c.name || ''}، معاك دفق.`;
  const rows = list.map(({ c, s }) => {
    const lim = limitsOf(c), cnt = c.counter?.contracts || 0;
    const pct = lim.contracts > 0 ? Math.min(100, Math.round((cnt / lim.contracts) * 100)) : 0;
    const left = c.endDate ? daysBetween(today(), c.endDate) : null;
    const [label] = actionOf(c, s);
    const wa = waLink(c.adminPhone, waText(c));
    const sub = left === null ? '' : left >= 0 ? `باقي ${left} يوم` : `متأخر ${-left} يوم`;
    return `<tr>
      <td><button type="button" class="co" data-open="${c.id}"><span class="av ${TONE[s.state] === 'err' ? 'bad' : ''}">${hx(initials(c.name))}</span>
        <span><b>${hx(c.name)}</b><small><bdi>${hx(c.adminPhone || c.adminEmail || '')}</bdi></small></span></button></td>
      <td>${hx(PLANS[c.planKey]?.name || c.planName || '—')}${Number(c.addons?.contracts || 0) ? ` <small class="mut">+ ${c.addons.contracts} حزمة</small>` : ''}</td>
      <td class="use">${lim.contracts ? `<small><bdi>${cnt} عقد من ${lim.contracts}</bdi></small><span class="bar"><i class="${pct >= 85 ? 'hot' : ''}" style="width:${pct}%"></i></span>` : '<small class="mut">—</small>'}</td>
      <td class="num"><b>${fmt(monthlyPrice(c))}</b> ج.م</td>
      <td>${hx(dateAr(c.endDate))}<small class="${left !== null && left < 0 ? 'bad' : left !== null && left <= 7 ? 'warn' : 'mut'}">${sub}</small></td>
      <td>${pill(s.state, s.label)}</td>
      <td><div class="rowact">
        <button type="button" class="btn sm ${['expired', 'grace', 'suspended'].includes(s.state) ? 'pri' : ''}" data-pay="${c.id}">${hx(label)}</button>
        ${wa ? `<a class="ic wa" href="${wa}" target="_blank" rel="noopener" title="واتساب">${WA}</a>` : ''}
        <button type="button" class="ic" data-open="${c.id}" title="التفاصيل">${i('dots')}</button>
      </div></td></tr>`;
  }).join('');
  const cards = list.map(({ c, s }) => {
    const lim = limitsOf(c), cnt = c.counter?.contracts || 0;
    const left = c.endDate ? daysBetween(today(), c.endDate) : null;
    const [label] = actionOf(c, s);
    const wa = waLink(c.adminPhone, waText(c));
    return `<div class="cocard"><button type="button" class="t" data-open="${c.id}">
        <span class="av ${TONE[s.state] === 'err' ? 'bad' : ''}">${hx(initials(c.name))}</span>
        <span class="nm"><b>${hx(c.name)}</b><small class="${left !== null && left < 0 ? 'bad' : left !== null && left <= 7 ? 'warn' : 'mut'}">${left === null ? '' : left >= 0 ? `باقي ${left} يوم` : `متأخر ${-left} يوم`}</small></span>
        ${pill(s.state, s.label)}</button>
      <div class="m">${hx(PLANS[c.planKey]?.name || '—')} · <b class="num">${fmt(monthlyPrice(c))} ج.م</b> / شهر${lim.contracts ? ` · <bdi>${cnt} عقد من ${lim.contracts}</bdi>` : ''}</div>
      <div class="acts"><button type="button" class="btn sm pri" data-pay="${c.id}">${hx(label)}</button>
        <button type="button" class="btn sm" data-days="${c.id}">مدّ أيام</button>
        ${wa ? `<a class="ic wa" href="${wa}" target="_blank" rel="noopener">${WA}</a>` : '<span></span>'}</div></div>`;
  }).join('');
  return `<div class="tbl only-wide"><table>
      <thead><tr><th>الشركة</th><th>الباقة</th><th>استخدام ${monthAr(ym())}</th><th>الشهري</th><th>ينتهي في</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="cocards only-phone">${cards}</div>`;
}

const companiesPage = () => shell('الشركات', `<bdi>${companies.length} ${plural(companies.length, 'شركة', 'شركتين', 'شركات')}</bdi>`, `${filterBar()}${table()}`,
  { search: true, btn: `<button type="button" class="btn pri" data-go="new">${i('plus')}شركة جديدة</button>` });

// ===== لوحة الشركة الجانبية =====
function panelView() {
  if (!current) return '';
  const c = companies.find((x) => x.id === current);
  if (!c) return '';
  const s = stOf(c), lim = limitsOf(c), cnt = c.counter?.contracts || 0;
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const bills = [...c.bills].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
  const left = c.endDate ? daysBetween(today(), c.endDate) : null;
  const wa = waLink(c.adminPhone, `أهلاً ${c.adminName || c.name || ''}، معاك دفق.`);
  const bar = (l, a, b) => `<div class="urow"><span>${l}</span><div class="r"><span class="bar"><i class="${a >= b && b > 0 ? 'hot' : ''}" style="width:${pct(a, b)}%"></i></span><b class="num"><bdi>${a} من ${b}</bdi></b></div></div>`;
  return `<div class="scrim" data-close></div><section class="panel">
    <header><span class="av ${TONE[s.state] === 'err' ? 'bad' : ''}">${hx(initials(c.name))}</span>
      <div><b>${hx(c.name)}</b><small>${c.adminPhone ? `<bdi>${hx(c.adminPhone)}</bdi> · ` : ''}مشتركة من ${hx(dateAr(c.startDate))}</small></div>
      <button type="button" class="x" data-close aria-label="قفل">✕</button></header>
    <div class="pbody">
      <div class="plan">
        <div class="top">${pill(s.state, `${s.label || LABEL[s.state]} · ${PLANS[c.planKey]?.name || c.planName || '—'}`)}
          <span class="meta">${c.endDate ? (left >= 0 ? `ينتهي ${dateAr(c.endDate)} · باقي ${left} يوم` : `انتهى ${dateAr(c.endDate)}`) : 'من غير تاريخ انتهاء'}</span></div>
        <div class="price num">${fmt(monthlyPrice(c))} <span>ج.م / ${c.period === 'yearly' ? 'سنة' : 'شهر'}</span></div>
        <div class="acts">
          <button type="button" class="btn pri" data-pay="${c.id}">${i('cash')}سجّل دفعة وجدد</button>
          ${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">${WA}كلّمه واتساب</a>` : ''}
          <button type="button" class="btn" data-days="${c.id}">مدّ أيام مجانية</button>
          <button type="button" class="btn ${c.status === 'suspended' ? '' : 'dg'}" data-act="toggle">${i('pause')}${c.status === 'suspended' ? 'إعادة التشغيل' : 'إيقاف الاشتراك'}</button>
        </div>
      </div>
      <div class="sect"><h4>الباقة</h4>
        <div class="chips">${Object.entries(PLANS).map(([k, p]) => `<button type="button" class="chip ${c.planKey === k ? 'on' : ''}" data-plan="${k}">${p.name}</button>`).join('')}</div></div>
      <div class="sect"><h4>الاستخدام في ${monthAr(ym())}</h4>
        ${bar('عقود الشهر', cnt, lim.contracts)}
        <div class="urow"><span>حد المستخدمين</span><b class="num">${lim.users}</b></div>
        <div class="urow"><span>حد الفروع</span><b class="num">${lim.branches}</b></div>
        <div class="urow"><span>حد المخازن</span><b class="num">${lim.warehouses}</b></div>
        <p class="hint">العملاء والأقساط والفواتير بلا حدود · عدّاد العقود بيتصفّر أول كل شهر. بياناتهم نفسها مقفولة عليك — إنت بتشوف الاشتراك والعدادات بس.</p></div>
      <div class="sect"><h4>إضافات فوق الباقة <span class="mut">· الإجمالي الشهري ${fmt(monthlyPrice(c))} ج.م</span></h4>
        ${['contracts', 'users', 'branches'].map((k) => addonRow(k, Number(c.addons?.[k] || 0), true)).join('')}
        <p class="hint">أي زيادة بتفتح على طول وبتتحسب في الفاتورة الجاية.</p></div>
      <div class="sect"><h4>آخر المدفوعات</h4>
        ${bills.length ? bills.map((b) => `<div class="pay-row"><b class="num">${fmt(b.amount || 0)} ج.م</b><span class="mut">${hx(b.method || '')}</span>
            <small>${hx(dateAr(b.date))} · ${hx(dateAr(b.from))} – ${hx(dateAr(b.to))}</small></div>`).join('')
          : '<p class="hint">مفيش مدفوعات مسجلة.</p>'}</div>
    </div></section>`;
}

// ===== النوافذ =====
function modalView() {
  const c = companies.find((x) => x.id === current);
  if (!modal || !c) return '';
  if (modal === 'pay') return payModal(c);
  if (modal === 'days') return daysModal(c);
  if (modal === 'stop') return stopModal(c);
  return '';
}
const monthsChips = (v) => [[1, 'شهر'], [3, '3 شهور'], [12, 'سنة بسعر 10 شهور']].map(([n, l]) =>
  `<button type="button" class="chip ${v === n ? 'on' : ''}" data-months="${n}">${l}</button>`).join('');
let payMonths = 1;
const dueFor = (c, months) => Math.round(monthlyPrice(c) * (months === 12 ? 10 : months));
function payModal(c) {
  const from = c.endDate && c.endDate > today() ? c.endDate : today();
  const to = addMonths(from, payMonths);
  return `<div class="modal"><div class="box"><h3>تسجيل دفعة وتجديد — ${hx(c.name)}</h3>
    <div class="mb">
      <div class="kv"><span>الباقة</span><b>${hx(PLANS[c.planKey]?.name || '—')} · ${fmt(monthlyPrice(c))} ج.م / شهر</b></div>
      <div class="kv"><span>إضافات</span><b>${['contracts', 'users', 'branches'].filter((k) => Number(c.addons?.[k] || 0)).map((k) => `${ADDONS[k].label} ×${c.addons[k]}`).join(' · ') || 'مفيش'}</b></div>
      <div class="chips">${monthsChips(payMonths)}</div>
      <div class="kv"><span>المدة الجديدة</span><b>${hx(dateAr(from))} ← ${hx(dateAr(to))}</b></div>
      <div class="tot"><span>المبلغ المستحق</span><b class="num" id="p-total">${fmt(dueFor(c, payMonths))} ج.م</b></div>
      <div class="two">
        <label class="fld"><span>المبلغ المدفوع (ج.م)</span><input id="p-amount" type="number" min="0" step="0.01" value="${(dueFor(c, payMonths) / 100).toFixed(2)}"></label>
        <label class="fld"><span>طريقة الدفع</span><select id="p-method"><option>نقدي</option><option>إنستاباي</option><option>تحويل بنكي</option><option>محفظة</option></select></label>
      </div>
      <label class="fld"><span>تاريخ الدفع</span><input id="p-date" type="date" value="${today()}"></label>
      <label class="fld"><span>ملاحظة (اختياري)</span><input id="p-note" placeholder="رقم الإيصال أو أي ملاحظة"></label>
      ${waDigits(c.adminPhone) ? '<label class="chk"><input type="checkbox" id="p-wa" checked> ابعتله إيصال على واتساب بعد التسجيل</label>' : ''}
      <p class="hint err" id="p-msg"></p>
    </div>
    <div class="mfoot"><button type="button" class="btn" data-close>إلغاء</button><button type="button" class="btn pri" id="p-go">أكّد الدفع وجدد</button></div>
  </div></div>`;
}
function daysModal(c) {
  return `<div class="modal"><div class="box"><h3>مدّ أيام مجانية — ${hx(c.name)}</h3>
    <div class="mb">
      <p class="hint">بيتضاف على تاريخ الانتهاء الحالي من غير أي دفع.</p>
      <label class="fld"><span>عدد الأيام</span><input id="d-days" type="number" min="1" max="90" step="1" value="7"></label>
      <div class="kv"><span>ينتهي حالياً</span><b>${hx(dateAr(c.endDate))}</b></div>
      <p class="hint err" id="d-msg"></p>
    </div>
    <div class="mfoot"><button type="button" class="btn" data-close>إلغاء</button><button type="button" class="btn pri" id="d-go">مدّ الأيام</button></div>
  </div></div>`;
}
function stopModal(c) {
  return `<div class="modal"><div class="box"><h3>إيقاف ${hx(c.name)}</h3>
    <div class="mb"><p class="hint">الشغل هيقف عندهم على طول: هيبقوا قراءة فقط لحد ما تشغّلها تاني. بياناتهم كلها بتفضل زي ما هي.</p></div>
    <div class="mfoot"><button type="button" class="btn" data-close>إلغاء</button><button type="button" class="btn dg" id="s-go">أكّد الإيقاف</button></div>
  </div></div>`;
}

// ===== الباقات والمدفوعات وشركة جديدة =====
function plansPage() {
  const card = (k, p) => `<div class="planc ${k === 'pro' ? 'hot' : ''}">
    <div class="row"><h3>${p.name}</h3>${k === 'pro' ? '<span class="st trial"><span class="dot"></span>الأكتر طلباً</span>' : ''}</div>
    <div class="price num">${k === 'custom' ? '—' : fmt(p.price)} <span>${k === 'trial' ? '14 يوم' : k === 'custom' ? 'حسب الاتفاق' : 'ج.م / شهر'}</span></div>
    <ul>${k === 'custom' ? '<li>حدود إنت بتحددها</li><li>سعر لكل شركة</li>'
      : `<li>${i('ok')}<bdi>${p.contracts} عقد في الشهر</bdi></li><li>${i('ok')}<bdi>${p.users} مستخدمين</bdi></li><li>${i('ok')}<bdi>${p.branches} فرع و${p.warehouses} مخزن</bdi></li><li>${i('ok')}عملاء بلا حدود</li>`}</ul></div>`;
  return shell('الباقات والأسعار', 'كل الشاشات مفتوحة في كل الباقات · الفرق في الأعداد بس',
    `<div class="plans">${Object.entries(PLANS).map(([k, p]) => card(k, p)).join('')}</div>
     <div class="two2">
       <div class="card"><h4 class="sh">أسعار الزيادة فوق الباقة</h4>${['contracts', 'users', 'branches'].map((k) => addonRow(k, fmt(ADDONS[k].price) + ' ج.م', false)).join('')}</div>
       <div class="card"><h4 class="sh">مدة الدفع</h4>
         <div class="urow"><span>الأساسية سنوي</span><b class="num">${fmt(PLANS.basic.price * 10)} ج.م</b></div>
         <div class="urow"><span>المتقدمة سنوي</span><b class="num">${fmt(PLANS.pro.price * 10)} ج.م</b></div>
         <p class="hint">السنوي بسعر 10 شهور.</p></div>
     </div>`);
}

function paymentsPage() {
  const all = companies.flatMap((c) => c.bills.map((b) => ({ ...b, co: c.name }))).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const month = all.filter((b) => String(b.date).startsWith(ym())).reduce((t, b) => t + (b.amount || 0), 0);
  const expected = companies.filter((c) => stOf(c).state !== 'suspended' && c.planKey !== 'trial').reduce((t, c) => t + monthlyPrice(c), 0);
  const late = companies.filter((c) => ['grace', 'expired'].includes(stOf(c).state)).reduce((t, c) => t + monthlyPrice(c), 0);
  const tile = (l, v, s, cls = '') => `<div class="card tile ${cls}"><div class="lbl">${l}</div><div class="v num">${v} <span>ج.م</span></div><small>${s}</small></div>`;
  return shell('المدفوعات', 'تسجيل يدوي · من غير بوابة دفع',
    `<div class="tiles">${tile(`تحصيل ${monthAr(ym())}`, fmt(month), `${all.filter((b) => String(b.date).startsWith(ym())).length} ${plural(all.filter((b) => String(b.date).startsWith(ym())).length, 'دفعة', 'دفعتين', 'دفعات')}`)}
      ${tile('المتوقع الشهري', fmt(expected), 'لو الكل جدد')}${tile('متأخر', fmt(late), 'محتاج تحصيل', late ? 'bad' : '')}</div>
     <div class="tbl">${all.length ? `<table><thead><tr><th>التاريخ</th><th>الشركة</th><th>المبلغ</th><th>الطريقة</th><th>عن المدة</th></tr></thead><tbody>
       ${all.map((b) => `<tr><td>${hx(dateAr(b.date))}</td><td><b>${hx(b.co)}</b></td><td class="num"><b>${fmt(b.amount || 0)}</b> ج.م</td><td>${hx(b.method || '')}</td>
         <td>${hx(dateAr(b.from))} – ${hx(dateAr(b.to))}</td></tr>`).join('')}</tbody></table>`
      : '<p class="empty">مفيش مدفوعات مسجلة لسه.</p>'}</div>`);
}

const fld = (l, id, v = '', hint = '', type = 'text') => `<label class="fld"><span>${l}</span><input id="${id}" type="${type}" value="${hx(v)}">${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
function newPage() {
  const start = today();
  return shell('شركة جديدة', 'بيانات المدير والباقة وتبقى جاهزة',
    `<button type="button" class="btn" data-go="companies" style="margin-bottom:12px">${i('back')}رجوع</button>
     <div class="two2">
      <div class="card"><h4 class="sh">الشركة والمدير</h4>
        ${fld('اسم الشركة', 'f-name')}${fld('اسم المدير', 'f-admin')}${fld('رقم الموبايل', 'f-phone', '', 'بيتبعتله عليه الإيصالات والتنبيهات', 'tel')}
        ${fld('إيميل الدخول', 'f-email', '', 'النظام هيولّد كلمة سر مؤقتة ويوريهالك مرة واحدة بعد الإنشاء', 'email')}
      </div>
      <div class="card"><h4 class="sh">الباقة</h4>
        <div class="chips">${Object.entries(PLANS).map(([k, p]) => `<button type="button" class="chip ${k === 'trial' ? 'on' : ''}" data-newplan="${k}">${p.name}</button>`).join('')}</div>
        <div class="urow"><span>تبدأ</span><b>${dateAr(start)}</b></div>
        <div class="urow"><span>تنتهي</span><b id="f-end">${dateAr(addDays(start, 14))}</b></div>
        <div class="urow"><span>المطلوب دلوقتي</span><b id="f-due" class="num">0 ج.م</b></div>
        <button type="button" class="btn pri wide" id="f-save">${i('plus')}إنشاء الشركة</button>
        <p class="hint" id="f-msg">بعد الإنشاء ابعتله الإيميل وكلمة المرور على واتساب.</p>
      </div>
     </div>`);
}

function createdPage() {
  const c = created || {};
  const text = `أهلاً ${c.admin || ''}، تم تفعيل اشتراك ${c.name || ''} على دفق.\nرابط الدخول: ${location.origin}${location.pathname.replace(/owner\.html$/, 'login.html')}\nالإيميل: ${c.email}\nكلمة السر المؤقتة: ${c.pass}\nأول ما تدخل هيطلب منك تختار كلمة سر خاصة بيك.`;
  const wa = waLink(c.phone, text);
  return shell('الشركة اتعملت', hx(c.name || ''),
    `<div class="done">
      <div class="okline"><span>✓</span> ${hx(c.name || '')} اتعملت وجاهزة</div>
      <h3 class="sh">كلمة السر المؤقتة</h3>
      <p class="hint">دي أول وآخر مرة تشوفها. ابعتها للمدير، وأول ما يدخل هيختار كلمة سر خاصة بيه ومش هتبقى تعرفها.</p>
      <div class="passbox"><b id="tp">${hx(c.pass || '')}</b><button type="button" class="ic" id="cp-pass" title="نسخ">${i('copy')}</button></div>
      <div class="urow"><span>إيميل الدخول</span><b><bdi>${hx(c.email || '')}</bdi></b></div>
      <div class="acts">
        ${wa ? `<a class="btn pri" href="${wa}" target="_blank" rel="noopener">${WA}ابعتها واتساب</a>` : ''}
        <button type="button" class="btn" id="cp-all">انسخ البيانات كلها</button>
        <button type="button" class="btn" data-go="companies">تمام، رجّعني للشركات</button>
      </div>
      <p class="hint" id="cp-msg"></p>
    </div>`);
}

// ===== العمليات =====
const upd = (id, data) => updateDoc(doc(db, 'companies', id), data);
async function doPay(c) {
  const out = document.getElementById('p-msg');
  const amount = Math.round(Number(document.getElementById('p-amount').value || 0) * 100);
  const date = document.getElementById('p-date').value || today();
  const method = document.getElementById('p-method').value;
  const note = document.getElementById('p-note').value.trim();
  if (!(amount >= 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { out.textContent = 'اكتب مبلغ وتاريخ صح.'; return false; }
  const from = c.endDate && c.endDate > today() ? c.endDate : today();
  const to = addMonths(from, payMonths);
  const b = writeBatch(db);
  b.update(doc(db, 'companies', c.id), { endDate: to, graceEnd: addDays(to, GRACE_DAYS), status: 'active' });
  b.set(doc(db, 'companies', c.id, 'billing', newId()), { date, amount, method, note, from, to, at: serverTimestamp() });
  await b.commit();
  msg = `${c.name}: اتسجلت دفعة ${fmt(amount)} ج.م والاشتراك اتجدد لحد ${dateAr(to)}`;
  const send = document.getElementById('p-wa');
  if (send && send.checked) {
    const text = `إيصال دفعة — دفق\nالشركة: ${c.name}\nالمبلغ: ${fmt(amount)} ج.م\nالطريقة: ${method}\nالتاريخ: ${dateAr(date)}\nالاشتراك مجدد لحد: ${dateAr(to)}\nشكراً ليك.`;
    window.open(waLink(c.adminPhone, text), '_blank', 'noopener');
  }
  return true;
}
async function doDays(c) {
  const out = document.getElementById('d-msg');
  const days = Number(document.getElementById('d-days').value || 0);
  if (!(days > 0 && days <= 90)) { out.textContent = 'اكتب عدد أيام من 1 لـ 90.'; return false; }
  const from = c.endDate && c.endDate > today() ? c.endDate : today();
  const to = addDays(from, days);
  await upd(c.id, { endDate: to, graceEnd: addDays(to, GRACE_DAYS), status: 'active' });
  msg = `${c.name}: اتمدت ${days} يوم لحد ${dateAr(to)}`;
  return true;
}
async function doStop(c) {
  await upd(c.id, { status: 'suspended' });
  msg = `${c.name} اتوقفت`;
  return true;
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
  msg = `${c.name}: الباقة بقت ${PLANS[planKey].name}`;
}
async function setAddon(c, key, step) {
  const addons = { ...(c.addons || {}) };
  addons[key] = Math.max(0, Number(addons[key] || 0) + step);
  await upd(c.id, { addons, ...limitFields(c.planKey, addons) });
  msg = 'الحدود اتحدثت';
}
async function createCompany(planKey) {
  const get = (id) => document.getElementById(id).value.trim();
  const name = get('f-name'), admin = get('f-admin'), phone = get('f-phone'), email = get('f-email');
  const out = document.getElementById('f-msg');
  if (name.length < 2 || !email.includes('@')) { out.className = 'hint err'; out.textContent = 'اكتب اسم الشركة وإيميل صحيح.'; return; }
  out.className = 'hint'; out.textContent = 'جاري الإنشاء...';
  const pass = tempPass();
  const second = initializeApp(firebaseConfig, 'co-' + Date.now());
  const secondAuth = initializeAuth(second, { persistence: inMemoryPersistence });
  let made = null;
  try {
    ({ user: made } = await createUserWithEmailAndPassword(secondAuth, email, pass));
  } catch (e) {
    out.className = 'hint err';
    out.textContent = e?.code === 'auth/email-already-in-use' ? 'الإيميل ده متسجل قبل كده.' : 'مش قادر أعمل الحساب. راجع الإيميل.';
    await deleteApp(second); return;
  }
  const uid = made.uid, id = newId(), start = today();
  const end = planKey === 'trial' ? addDays(start, 14) : addMonths(start, 1);
  try {
    const b = writeBatch(db);
    b.set(doc(db, 'companies', id), { name, adminName: admin, adminEmail: email, adminPhone: phone, planKey, planName: PLANS[planKey].name,
      price: PLANS[planKey].price, period: 'monthly', status: 'active', startDate: start, endDate: end, graceEnd: addDays(end, GRACE_DAYS),
      addons: { contracts: 0, users: 0, branches: 0 }, ...limitFields(planKey, {}), createdAt: serverTimestamp() });
    b.set(doc(db, 'companies', id, 'users', uid), { name: admin || name, email, phone, role: 'admin', active: true, mustChange: true, createdAt: serverTimestamp() });
    b.set(doc(db, 'companies', id, 'seats', 'users'), { n: 1, last: uid });
    b.set(doc(db, 'userIndex', uid), { companyId: id });
    await b.commit();
  } catch (err) {
    // الشركة ما اتعملتش: نمسح حساب الدخول عشان ما يفضلش معلّق ويمنعك تعيد المحاولة بنفس الإيميل
    try { await deleteUser(made); } catch { /* الحساب هيتشال يدوي من فايربيز */ }
    await deleteApp(second);
    out.className = 'hint err';
    out.textContent = 'مش قادر أعمل الشركة دلوقتي (القواعد رفضت الكتابة). الحساب اتلغى، جرب تاني.';
    return;
  }
  await signOut(secondAuth).catch(() => {});
  await deleteApp(second);
  created = { name, admin, email, phone, pass };
  page = 'created';
  await refresh();
}

// ===== التشغيل =====
let newPlan = 'trial';
function draw() {
  root.innerHTML = page === 'companies' ? companiesPage() : page === 'plans' ? plansPage()
    : page === 'payments' ? paymentsPage() : page === 'new' ? newPage() : page === 'created' ? createdPage() : home();
  if (page === 'created' && created) {
    const say = (t) => { const m = document.getElementById('cp-msg'); if (m) m.textContent = t; };
    const copy = async (t) => { try { await navigator.clipboard.writeText(t); say('اتنسخ ✓'); } catch { say('مش قادر أنسخ، اكتبها بإيدك.'); } };
    document.getElementById('cp-pass').onclick = () => copy(created.pass);
    document.getElementById('cp-all').onclick = () => copy(`الإيميل: ${created.email}\nكلمة السر المؤقتة: ${created.pass}`);
  }
  msg = '';
  const box = document.getElementById('q');
  if (box) {
    box.oninput = () => { q = box.value; filterRows(); };
    if (q) { box.focus(); box.setSelectionRange(q.length, q.length); }
  }
}
// البحث بيفلتر الصفوف من غير ما يعيد رسم الصفحة، عشان الكتابة ما تتقطعش
function filterRows() {
  const keep = new Set(shown().map(({ c }) => c.id));
  let n = 0;
  root.querySelectorAll('tbody tr, .cocard').forEach((el) => {
    const id = el.querySelector('[data-open]')?.dataset.open;
    const on = !id || keep.has(id);
    el.hidden = !on;
    if (on && el.tagName === 'TR') n += 1;
  });
  const e = root.querySelector('.tbl .empty');
  if (e) e.hidden = n > 0;
}
async function refresh() { await load(); draw(); }

root.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-go],[data-open],[data-close],[data-filter],[data-pay],[data-days],[data-act],[data-plan],[data-addon],[data-months],[data-newplan],[data-logout],[data-theme-go],#f-save,#p-go,#d-go,#s-go');
  if (!el || el.tagName === 'A') return;
  if (el.dataset.themeGo !== undefined) { toggleTheme(); return draw(); }
  const c = companies.find((x) => x.id === current);
  try {
    if (el.dataset.logout !== undefined) return signOut(auth);
    if (el.dataset.go) { page = el.dataset.go; current = null; modal = ''; created = null; if (page === 'new') newPlan = 'trial'; return draw(); }
    if (el.dataset.close !== undefined) { if (modal) modal = ''; else current = null; return draw(); }
    if (el.dataset.filter) { filter = el.dataset.filter; return draw(); }
    if (el.dataset.open) { current = el.dataset.open; modal = ''; return draw(); }
    if (el.dataset.pay) { current = el.dataset.pay; payMonths = 1; modal = 'pay'; return draw(); }
    if (el.dataset.days) { current = el.dataset.days; modal = 'days'; return draw(); }
    if (el.dataset.months) { payMonths = Number(el.dataset.months); return draw(); }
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
    if (el.id === 'p-go') { el.disabled = true; if (!(await doPay(c))) { el.disabled = false; return; } modal = ''; }
    else if (el.id === 'd-go') { el.disabled = true; if (!(await doDays(c))) { el.disabled = false; return; } modal = ''; }
    else if (el.id === 's-go') { await doStop(c); modal = ''; }
    else if (el.dataset.act === 'toggle') {
      if (c.status === 'suspended') { await upd(c.id, { status: 'active' }); msg = `${c.name} اشتغلت تاني`; }
      else { modal = 'stop'; return draw(); }
    } else if (el.dataset.plan) await setPlan(c, el.dataset.plan);
    else if (el.dataset.addon) await setAddon(c, el.dataset.addon, Number(el.dataset.step));
    else return;
    await refresh();
  } catch (err) {
    msg = '';
    root.querySelector('main')?.insertAdjacentHTML('afterbegin', `<div class="note bad"><b>مش قادر أنفذ العملية</b> ${hx(err?.message || '')}</div>`);
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (modal || current)) { if (modal) modal = ''; else current = null; draw(); } });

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
