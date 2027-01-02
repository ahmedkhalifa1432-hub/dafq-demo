// خط سير المندوب وتسجيل الزيارات. من غير نت: آخر خط سير محفوظ، والزيارات تستنى لحد ما النت يرجع
import { routeList, distanceKm, RESULTS, REASONS } from './rating.js?v=311f7f0b9a73';

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const where = () => new Promise((done) => {
  if (!navigator.geolocation) return done(null);
  navigator.geolocation.getCurrentPosition((p) => done({ lat: p.coords.latitude, lng: p.coords.longitude }), () => done(null), { timeout: 8000, maximumAge: 60000 });
});
const map = (p) => `https://maps.google.com/?q=${Number(p.lat)},${Number(p.lng)}`;
export const clearRouteCache = (uid) => { try { localStorage.removeItem('dafq-route-' + uid); } catch { /* التخزين مقفول */ } };

export function createRouteScreens(ctx) {
  const { viewEl, pageHead, popup, tell, fmt, hx, todayStr, session } = ctx;
  const QUEUE = 'dafq-visits-' + session.uid, CACHE = 'dafq-route-' + session.uid;
  let flushing = null, rep = session.uid, here = null;

  // رفع الزيارات المستنية. اللي القاعدة رفضته بيتشال ويتقال للمستخدم
  function flush() {
    flushing ||= (async () => {
      let rejected = 0;
      for (const v of store.get(QUEUE, [])) {
        if (!navigator.onLine) break;
        const { id, ...data } = v;
        try { await ctx.ops.addVisit(id, data); }
        catch (e) {
          if (e.code !== 'permission-denied') break;
          if (!(await ctx.repo.one('visits', id).catch(() => null))) rejected++;
        }
        store.set(QUEUE, store.get(QUEUE, []).filter((x) => x.id !== id));
      }
      if (rejected) tell(`${rejected} زيارة ما اترفعتش: العميل مبقاش مسند ليك.`);
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function load() {
    const today = todayStr();
    if (!navigator.onLine) {
      const c = store.get(CACHE, null);
      return c && { ...c, offline: true };
    }
    await flush();
    const [clients, contracts, installments, visits] = await Promise.all(['clients', 'contracts', 'installments', 'visits'].map((n) => ctx.repo.all(n)));
    let reps = [], mine = clients.filter((c) => c.mine !== false);
    if (session.isAdmin) {
      const [users, owners] = await Promise.all([ctx.repo.all('users'), ctx.repo.all('clientOwners')]);
      reps = users.filter((u) => u.active).map((u) => ({ id: u.id, name: u.name || u.email || 'موظف' }));
      const ids = new Set(owners.filter((o) => o.ownerId === rep).map((o) => o.id));
      mine = clients.filter((c) => ids.has(c.id));
    }
    const data = { list: routeList({ clients: mine, contracts, installments, visits, today }), today, reps,
      visits: visits.filter((v) => v.by === rep && v.date === today), names: Object.fromEntries(clients.map((c) => [c.id, c.name])) };
    if (!session.isAdmin) store.set(CACHE, data);
    return data;
  }

  async function renderRoute() {
    viewEl.innerHTML = '<p class="muted">جاري التحميل...</p>';
    let d;
    try { d = await load(); } catch { d = store.get(CACHE, null); if (d) d.offline = true; }
    if (!d) { viewEl.innerHTML = '<div class="empty">مفيش نت، ومفيش خط سير محفوظ على الجهاز ده.</div>'; return; }
    const queued = store.get(QUEUE, []), done = new Set(queued.map((v) => v.clientId));
    const list = d.list.map((x) => ({ ...x, visited: x.visited || done.has(x.id), km: here && x.loc ? distanceKm(here, x.loc) : null }));
    if (here) list.sort((a, b) => a.visited - b.visited || (a.km ?? 1e9) - (b.km ?? 1e9));
    const total = list.reduce((t, x) => t + x.overdue + x.due, 0), visited = list.filter((x) => x.visited).length;
    viewEl.innerHTML = `${pageHead('خط السير', `عملاء النهارده والمتأخرين. ${visited} من ${list.length} اتزاروا.`, '<button type="button" class="btn-small ghost" id="ro-near">رتب بالأقرب</button>')}
      ${d.offline ? `<div class="rt-warn rt-warn-late" role="status">مفيش نت. دي آخر نسخة محفوظة (${d.today})، والتحصيل محتاج نت.</div>` : ''}
      ${queued.length ? `<div class="rt-warn rt-warn-late" role="status">${queued.length} زيارة مستنية الرفع.</div>` : ''}
      ${session.isAdmin ? `<label class="ro-rep">المندوب<select id="ro-rep">${d.reps.map((u) => `<option value="${u.id}" ${u.id === rep ? 'selected' : ''}>${hx(u.name)}</option>`).join('')}</select></label>` : ''}
      <div class="rt-stats ro-stats"><div class="rt-card"><b>${list.length}</b><span class="muted">عميل</span></div><div class="rt-card ro-total"><b>${fmt(total)}</b><span class="muted">المطلوب ج.م</span></div></div>
      <div class="ro-list">${list.map((x) => `<section class="rt-card ro-item${x.visited ? ' done' : ''}">
        <div class="ro-head"><b>${hx(x.name)}</b>${x.visited ? '<span class="rt-b rt-excellent">اتزار</span>' : x.promise ? '<span class="rt-b rt-late">وعد يدفع</span>' : x.days ? `<span class="rt-b rt-bad">متأخر ${x.days} يوم</span>` : '<span class="rt-b rt-good">النهارده</span>'}</div>
        <div class="ro-money">${fmt(x.overdue + x.due)} ج.م${x.km === null ? '' : ` <small class="muted">· ${x.km.toFixed(1)} كم</small>`}</div>
        ${x.address ? `<small class="muted ro-address">${hx(x.address)}</small>` : ''}
        ${x.last ? `<small class="muted ro-last">آخر زيارة ${x.last.date}: ${RESULTS[x.last.result]}${x.last.note ? ' · ' + hx(x.last.note) : ''}</small>` : ''}
        <div class="ro-acts">${x.phone ? `<a class="btn-small ghost" href="tel:${String(x.phone).replace(/[^\d+]/g, '')}">اتصال</a>` : ''}${x.loc ? `<a class="btn-small ghost" target="_blank" rel="noopener" href="${map(x.loc)}">الموقع</a>` : ''}
          ${d.offline ? '' : `<button type="button" class="btn-small ghost" data-open="${x.contractId}">تحصيل</button>`}${rep === session.uid ? `<button type="button" class="btn-small" data-visit="${x.id}">تسجيل زيارة</button>` : ''}</div></section>`).join('') || '<div class="empty">مفيش حد عليه فلوس النهارده</div>'}</div>
      ${session.isAdmin ? `<h3 class="sec">زيارات النهارده</h3>${d.visits.length ? d.visits.map((v) => `<div class="rt-card ro-log"><b>${hx(d.names[v.clientId] || '—')}</b><span>${RESULTS[v.result]}${v.promiseDate ? ' · يوم ' + v.promiseDate : ''}${v.note ? ' · ' + hx(v.note) : ''}</span>${v.lat === null ? '<small class="muted">من غير موقع</small>' : `<a target="_blank" rel="noopener" href="${map(v)}">مكان التسجيل</a>`}</div>`).join('') : '<p class="muted">لسه مفيش زيارات</p>'}` : ''}`;
    const pick = document.getElementById('ro-rep');
    if (pick) pick.onchange = () => { rep = pick.value; renderRoute(); };
    document.getElementById('ro-near').onclick = async () => { here = await where(); if (!here) tell('مش قادر أحدد مكانك. اسمح للموقع من المتصفح.'); else renderRoute(); };
    viewEl.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => ctx.openContract(b.dataset.open));
    viewEl.querySelectorAll('[data-visit]').forEach((b) => b.onclick = () => visitForm(list.find((x) => x.id === b.dataset.visit)));
  }

  function visitForm(x) {
    const m = popup('زيارة: ' + hx(x.name), `<label>النتيجة<select data-res>${Object.entries(RESULTS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label data-rwrap hidden>سبب عدم الدفع<select data-reason><option value="">— اختار السبب —</option>${Object.entries(REASONS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label data-pwrap hidden>ميعاد الدفع<input data-promise type="date" min="${todayStr()}"></label><label>ملاحظة<input data-note maxlength="300"></label>
      <small class="muted">مكانك بيتسجل مع الزيارة.</small><small class="ferr" data-msg></small><button type="button" class="btn-primary" data-ok>حفظ الزيارة</button>`);
    const res = m.querySelector('[data-res]');
    const why = m.querySelector('[data-reason]');
    res.onchange = () => { m.querySelector('[data-pwrap]').hidden = res.value !== 'promise'; m.querySelector('[data-rwrap]').hidden = !['promise', 'refused', 'other'].includes(res.value); };
    m.querySelector('[data-ok]').onclick = async (e) => {
      const promiseDate = res.value === 'promise' ? m.querySelector('[data-promise]').value : '';
      const msg = m.querySelector('[data-msg]');
      if (res.value === 'promise' && !promiseDate) { msg.textContent = 'اختار ميعاد الدفع'; return; }
      if (['promise', 'refused'].includes(res.value) && !why.value) { msg.textContent = 'اختار سبب عدم الدفع'; return; }
      e.target.disabled = true;
      msg.textContent = 'بحدد المكان...';
      const at = await where();
      const visit = { id: ctx.newId(), clientId: x.id, date: todayStr(), madeAt: new Date().toISOString(), result: res.value, reason: m.querySelector('[data-rwrap]').hidden ? '' : why.value, note: m.querySelector('[data-note]').value.trim(), promiseDate, lat: at?.lat ?? null, lng: at?.lng ?? null };
      if (!store.set(QUEUE, [...store.get(QUEUE, []), visit])) { msg.textContent = 'التخزين على الجهاز مقفول'; e.target.disabled = false; return; }
      m.remove();
      await renderRoute();
    };
  }

  window.addEventListener('online', () => flush().then(() => { if (viewEl.querySelector('.ro-list')) renderRoute(); }));
  return { renderRoute, flush };
}
