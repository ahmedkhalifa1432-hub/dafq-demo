// بديل محلي لـ Firebase لنسخة التجربة فقط: البيانات في متصفحك (localStorage) ومفيش أي اتصال بسيرفر.
// قواعد الأمان مش متطبقة هنا — الصلاحيات من الشاشات وطبقة التطبيق بس.
import { SEED, SEED_VERSION } from './demo-seed.js?v=311f7f0b9a73';

const KEY = 'dafq-demo-db', AUTH = 'dafq-demo-user', VER = 'dafq-demo-ver';
const USERS = { 'admin@demo.test': 'admin', 'staff@demo.test': 'staff', 'owner@demo.test': 'owner' };
const PASSWORD = 'demo123456';

export const initializeApp = (config, name) => ({ options: config, name });
export const deleteApp = async () => {};
export const inMemoryPersistence = 'none';
export async function deleteUser(user) {
  const all = JSON.parse(localStorage.getItem('dafq-demo-accounts') || '{}');
  for (const [k, v] of Object.entries(all)) if (v.uid === user?.uid) delete all[k];
  localStorage.setItem('dafq-demo-accounts', JSON.stringify(all));
}
export const initializeAuth = (app) => ({ app, persistence: 'none' });
// الحسابات المضافة من شاشة الفريق (للتجربة بس)
const ADDED = 'dafq-demo-accounts';
const added = () => JSON.parse(localStorage.getItem(ADDED) || '{}');
export async function createUserWithEmailAndPassword(a, email, password) {
  const key = String(email).trim().toLowerCase(), all = added();
  if (USERS[key] || all[key]) throw Object.assign(new Error('used'), { code: 'auth/email-already-in-use' });
  all[key] = { uid: 'u' + Date.now(), password };
  localStorage.setItem(ADDED, JSON.stringify(all));
  return { user: { uid: all[key].uid } };
}

// ===== تسجيل الدخول =====
const CHANGED = 'dafq-demo-passwords';
const changed = () => JSON.parse(localStorage.getItem(CHANGED) || '{}');
const passOf = (email, extra) => changed()[email] || (extra ? extra.password : PASSWORD);
export const updatePassword = async (u, password) => localStorage.setItem(CHANGED, JSON.stringify({ ...changed(), [u.email]: password }));
export const browserLocalPersistence = 'local';
export const browserSessionPersistence = 'session';
const current = () => {
  const uid = sessionStorage.getItem(AUTH) || localStorage.getItem(AUTH);
  return uid ? { uid, email: `${uid}@demo.test`, emailVerified: true, reload: async () => {} } : null;
};
const auth = { persistence: 'session', get currentUser() { return current(); } };
export const getAuth = () => auth;
export const setPersistence = async (a, p) => { a.persistence = p; };
export async function signInWithEmailAndPassword(a, email, password) {
  const key = String(email).trim().toLowerCase(), extra = added()[key];
  const uid = USERS[key] || extra?.uid;
  if (!uid || password !== passOf(key, extra)) throw Object.assign(new Error('invalid'), { code: 'auth/invalid-credential' });
  sessionStorage.removeItem(AUTH); localStorage.removeItem(AUTH);
  (a.persistence === 'local' ? localStorage : sessionStorage).setItem(AUTH, uid);
  return { user: current() };
}
// النسخة التانية (إضافة موظف) خروجها ما يخرجش المدير
export async function signOut(a) { if (a?.persistence === 'none') return; sessionStorage.removeItem(AUTH); localStorage.removeItem(AUTH); }
export const onAuthStateChanged = (a, cb) => { setTimeout(() => cb(current()), 0); return () => {}; };
export const sendPasswordResetEmail = async () => {};
export const sendEmailVerification = async () => {};
export const EmailAuthProvider = { credential: (email, password) => ({ email, password }) };
export const reauthenticateWithCredential = async (u, c) => {
  if (c.password !== passOf(u.email, added()[u.email])) throw Object.assign(new Error('invalid'), { code: 'auth/invalid-credential' });
};

// ===== قاعدة البيانات =====
const clone = (x) => JSON.parse(JSON.stringify(x));
const coOf = (k) => (/^companies\/([^/]+)/.exec(k) || [])[1];
function load() {
  const raw = localStorage.getItem(KEY);
  // نسخة تجربة جديدة؟ نبدأ من بياناتها، عشان بيانات قديمة الشكل ما تكسرش الدخول
  if (raw && localStorage.getItem(VER) === SEED_VERSION) return JSON.parse(raw);
  const db = clone(SEED);
  // بس بنحافظ على الشركات اللي المستخدم عملها بنفسه من لوحة المالك، وحساباتها
  try {
    const old = raw ? JSON.parse(raw) : {};
    const seeded = new Set(Object.keys(SEED).map(coOf).filter(Boolean));
    const mine = new Set(Object.keys(old).map(coOf).filter((c) => c && !seeded.has(c)));
    for (const [k, v] of Object.entries(old)) {
      if (mine.has(coOf(k)) || (k.startsWith('userIndex/') && mine.has(v?.companyId))) db[k] = v;
    }
  } catch { /* بيانات قديمة شكلها غريب: نبدأ من الأول */ }
  save(db);
  localStorage.setItem(VER, SEED_VERSION);
  sessionStorage.removeItem(AUTH); localStorage.removeItem(AUTH);
  return db;
}
function save(db) { localStorage.setItem(KEY, JSON.stringify(db)); }

const stamp = (seconds) => ({ __ts: true, seconds, nanoseconds: 0 });
function revive(v) {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    if (v.__ts) return { ...v, toDate: () => new Date(v.seconds * 1000), toMillis: () => v.seconds * 1000 };
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  }
  return v;
}
function resolve(value, old) {
  if (value && value.__op === 'ts') return stamp(Math.floor(Date.now() / 1000));
  if (value && value.__op === 'inc') return (typeof old === 'number' ? old : 0) + value.n;
  if (value && value.__ts) return stamp(value.seconds);
  if (Array.isArray(value)) return value.map((x) => resolve(x));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, x]) => x !== undefined).map(([k, x]) => [k, resolve(x, old?.[k])]));
  }
  return value;
}
export const serverTimestamp = () => ({ __op: 'ts' });
export const increment = (n) => ({ __op: 'inc', n });

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
export const getFirestore = () => ({ type: 'db' });
export const collection = (base, ...parts) => ({ kind: 'col', path: [base?.path, ...parts].filter(Boolean).join('/') });
export function doc(base, ...parts) {
  let path = [base?.path, ...parts].filter(Boolean).join('/');
  if (base?.kind === 'col' && !parts.length) path = `${base.path}/${newId()}`;
  return { kind: 'doc', path, id: path.split('/').pop() };
}
export const where = (field, op, value) => ({ field, op, value });
export const query = (col, ...filters) => ({ kind: 'col', path: col.path, filters: [...(col.filters || []), ...filters] });

const snapOf = (ref, data) => ({ id: ref.id, ref, exists: () => data !== undefined, data: () => (data === undefined ? undefined : revive(data)) });
export async function getDoc(ref) { return snapOf(ref, load()[ref.path]); }
const get = (obj, field) => field.split('.').reduce((o, k) => o?.[k], obj);
const test = (v, op, x) => ({ '==': v === x, '!=': v !== undefined && v !== x, '<': v < x, '<=': v <= x, '>': v > x, '>=': v >= x,
  in: Array.isArray(x) && x.includes(v), 'array-contains': Array.isArray(v) && v.includes(x) })[op];
export async function getDocs(q) {
  const db = load(), depth = q.path.split('/').length + 1;
  const docs = Object.keys(db).filter((p) => p.startsWith(q.path + '/') && p.split('/').length === depth)
    .filter((p) => (q.filters || []).every((f) => test(get(db[p], f.field), f.op, f.value)))
    .sort().map((p) => snapOf(doc(null, p), db[p]));
  return { docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f) };
}

function apply(db, w) {
  const p = w.ref.path;
  if (w.type === 'delete') { delete db[p]; return; }
  if (w.type === 'set') { db[p] = w.merge ? { ...db[p], ...resolve(w.data, db[p]) } : resolve(w.data, db[p]); return; }
  if (db[p] === undefined) throw Object.assign(new Error('المستند غير موجود'), { code: 'not-found' });
  const next = clone(db[p]);
  for (const [field, value] of Object.entries(w.data)) {
    const keys = field.split('.'), last = keys.pop();
    let o = next;
    for (const k of keys) o = o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {};
    if (value !== undefined) o[last] = resolve(value, o[last]);
  }
  db[p] = next;
}
function commit(writes) { const db = load(); writes.forEach((w) => apply(db, w)); save(db); }
const writer = (writes) => ({
  set(ref, data, opt) { writes.push({ type: 'set', ref, data, merge: opt?.merge }); return this; },
  update(ref, data) { writes.push({ type: 'update', ref, data }); return this; },
  delete(ref) { writes.push({ type: 'delete', ref }); return this; },
});
export async function setDoc(ref, data, opt) { commit([{ type: 'set', ref, data, merge: opt?.merge }]); }
export async function updateDoc(ref, data) { commit([{ type: 'update', ref, data }]); }
export async function deleteDoc(ref) { commit([{ type: 'delete', ref }]); }
export async function addDoc(col, data) { const ref = doc(col); commit([{ type: 'set', ref, data }]); return ref; }
export function writeBatch() { const writes = []; return { ...writer(writes), commit: async () => commit(writes) }; }
let queue = Promise.resolve();
export function runTransaction(db, fn) {
  const run = queue.then(async () => {
    const writes = [];
    const out = await fn({ ...writer(writes), get: getDoc });
    commit(writes);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}
