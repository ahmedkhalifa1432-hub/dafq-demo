// الدخول باسم مستخدم: Firebase بيشتغل بالإيميل بس، فاسم المستخدم بيتحول لعنوان داخلي.
// النطاق .invalid محجوز ومفيش بريد بيوصله، فرابط استعادة كلمة المرور ما ينفعش للحسابات دي.
export const USER_DOMAIN = 'users.dafq.invalid';
const NAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/;

export const isUsername = (v) => { const s = String(v || '').trim(); return !!s && !s.includes('@'); };
export const validUsername = (v) => NAME_RE.test(String(v || '').trim().toLowerCase());
export const toEmail = (v) => isUsername(v) ? `${String(v).trim().toLowerCase()}@${USER_DOMAIN}` : String(v || '').trim();
export const isInternal = (email) => String(email || '').endsWith('@' + USER_DOMAIN);
export const loginName = (email) => isInternal(email) ? email.slice(0, -USER_DOMAIN.length - 1) : String(email || '');

// حروف وأرقام من غير المتشابهين (0 و O و 1 و l)
export function genPassword(random = (n) => crypto.getRandomValues(new Uint32Array(n))) {
  const set = 'abcdefghjkmnpqrstuvwxyz23456789';
  return [...random(8)].map(x => set[x % set.length]).join('');
}
