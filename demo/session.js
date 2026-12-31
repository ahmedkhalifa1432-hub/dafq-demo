// جلسة المستخدم من companies/{cid}/users/{uid}. الصلاحيات مغلقة افتراضياً، ولا دخول بلا مستند مفعّل.
// الشركة تتحدد من userIndex/{uid}: مؤشر بس، والصلاحية الحقيقية هي وجود مستند المستخدم جوه الشركة.
import { FLAGS } from './permissions.js?v=59c9e3ff3901';

export async function loadSession(fs, db, uid) {
  const idx = await fs.getDoc(fs.doc(db, 'userIndex', uid));
  const cid = idx.exists() ? idx.data().companyId : '';
  if (!cid) {
    throw Object.assign(new Error('الحساب ده مش متسجل على أي شركة. كلّم مالك النظام.'), { code: 'no-access' });
  }
  const snap = await fs.getDoc(fs.doc(db, 'companies', cid, 'users', uid));
  return sessionOf(uid, snap.exists() ? snap.data() : null, cid);
}

export function sessionOf(uid, u, cid) {
  if (!u || u.active !== true || !['admin', 'staff'].includes(u.role)) {
    throw Object.assign(new Error('الحساب غير مفعّل على النظام. راجع المدير.'), { code: 'no-access' });
  }
  if (!cid) {
    throw Object.assign(new Error('الحساب ده مش متسجل على أي شركة. كلّم مالك النظام.'), { code: 'no-access' });
  }
  const isAdmin = u.role === 'admin';
  return { uid, cid, role: u.role, isAdmin, name: u.name || '', mustChange: u.mustChange === true,
    flags: Object.fromEntries(FLAGS.map(f => [f, f.startsWith('no') ? !isAdmin && u[f] === true : isAdmin || u[f] === true])),
    pay: { commissionBps: u.commissionBps || 0, commissionBase: u.commissionBase || 'collections', commissionFixed: u.commissionFixed || 0, custodyAccountId: u.custodyAccountId || '' },
    hidden: isAdmin ? [] : (u.hiddenPages || []),
    hiddenItems: isAdmin ? [] : (u.hiddenItems || []), startPage: u.startPage || '', username: u.username || '' };
}
