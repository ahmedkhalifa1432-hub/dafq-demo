// كل كتابات التطبيق تمر من هنا. العملية المركبة داخل runTransaction أو writeBatch واحد، والقواعد هي الحكم الأخير.
const CONTACT = ['phone', 'email', 'address', 'mapsUrl'];

import { maxLockDate } from './accounting-control.js?v=311f7f0b9a73';
import { monthEnd } from './accounting-book.js?v=311f7f0b9a73';
import { accumulatedDepreciation } from './fixed-assets.js?v=311f7f0b9a73';
import { shiftMonths, nextDue } from './contract-tools.js?v=311f7f0b9a73';
import { money as fmtMoney } from './money.js?v=311f7f0b9a73';
import { findDuplicate, nextSku, normName } from './products.js?v=311f7f0b9a73';
import { clean } from './safe.js?v=311f7f0b9a73';
export class OpError extends Error {}
const fail = (m) => { throw new OpError(m); };

// التاريخ المحاسبي بتوقيت القاهرة (القواعد تقارنه بوقت السيرفر)
export const cairoDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

// يحول فورم العقد + البنود إلى payload طلب الاعتماد. المبالغ بالقروش.
export function contractPayload(c, lines, advance = null) {
  if (!lines.length || lines.length > 20) fail('العقد من بند واحد إلى 20 بند');
  const out = lines.map((l) => {
    if (!l.productId || !l.warehouseId) fail('اختار المنتج والمخزن لكل بند');
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 10000) fail('كمية البند غير صحيحة');
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 1) fail('سعر البند غير صحيح');
    return { productId: l.productId, warehouseId: l.warehouseId, qty: l.qty, unitPrice: l.unitPrice, lineDiscount: 0, contractDiscountShare: 0, netTotal: l.qty * l.unitPrice };
  });
  const t = c.totals, netTotal = out.reduce((s, l) => s + l.netTotal, 0);
  if (netTotal !== t.cashPrice) fail('سعر العقد لا يساوي مجموع البنود');
  const schedule = c.schedule.map((x) => ({ amount: x.amount, dueDate: x.dueDate }));
  if (schedule.length < 1 || schedule.length > 36 || schedule.some((x) => !(x.amount > 0) || !x.dueDate)) fail('جدول الأقساط غير صحيح (أقصى عدد 36 قسط)');
  if (schedule.reduce((s, x) => s + x.amount, 0) !== netTotal - t.downPayment + t.interest) fail('مجموع الأقساط لا يساوي المتبقي');
  const downAdvance = advance ? advance.amount : 0;
  if (downAdvance > t.downPayment) fail(`المقدم لازم يكون على الأقل قيمة الإيصال (${fmtMoney(downAdvance)})`);
  return { clientId: c.clientId, customerName: c.customerName, device: c.device, startDate: c.startDate,
    terms: { frequency: c.frequency, ...c.terms }, netTotal, discount: 0, downPayment: t.downPayment, downCash: t.downPayment - downAdvance,
    downAdvance, interest: t.interest, advanceId: advance ? advance.id : '', lines: out, schedule };
}

// حسابات مسموح بها كمقابل للسند، وفي القيد اليدوي (1000 و1100 و1200 تتحرك من العمليات فقط)
export const VOUCHER_ACCOUNTS = ['2000', '3000', '4300', '5100', '5200'];
export const JOURNAL_ACCOUNTS = ['1500', '1550', '2000', '2200', '2210', '2300', '3000', '4000', '4050', '4100', '4200', '4300', '5000', '5100', '5200', '5300', '5400'];

// تسوية مرتجع المبيعات: الدين أولاً ثم الرد النقدي، والفائدة غير المحصلة تُلغى بالتناسب
// أقساط رابط العميل: نفس اللي التطبيق بيعرضه (المرتجع بيقلل المطلوب، والعقد الملغي مبيظهرش)
export function shareRows(contracts, installments) {
  const byId = new Map(contracts.map((k) => [k.id, k]));
  return installments.flatMap((i) => {
    const k = byId.get(i.contractId);
    if (!k || k.status === 'draft' || k.status === 'cancelled') return [];
    // أقساط الشاشة جاية مخصوم منها المرتجع ومعاها originalAmount: نحسب من الأصل عشان ما يتخصمش مرتين
    let amount = i.originalAmount ?? i.amount;
    if (k.schemaVersion === 2) amount -= Math.max(0, Math.min(k.balance.creditedTotal - (k.balance.scheduleTotal - i.cumEnd), amount));
    if (!(amount > 0)) return [];
    return [{ contract: i.contractId, device: k.device || 'عقد', number: i.number, dueDate: i.dueDate, amount, paid: i.paidAmount || 0 }];
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 500);
}
const shareDone = (rows) => rows.length > 0 && rows.every((r) => r.paid >= r.amount);

export function saleReturnMath(contract, line, qty) {
  const fdiv = (a, b) => Number(BigInt(a) / BigInt(b));
  const b = contract.balance, rq = line.returnedQty + qty, left = line.issuedQty - line.returnedQty;
  const part = (total, done) => (rq === line.issuedQty ? total - done : fdiv(BigInt(total - done) * BigInt(qty), left));
  const value = part(line.issuedRevenue, line.returnedValue), cost = part(line.issuedCost, line.returnedCost);
  const lf = contract.netTotal - b.returnedValue;
  const cancelled = fdiv(BigInt(b.interestDue) * BigInt(value) * 2n + BigInt(lf), 2n * BigInt(lf));
  const principal = Math.min(value, b.principalDue), interest = Math.min(value - principal, b.interestDue - cancelled);
  return { value, cost, cancelled, principal, interest, refund: value - principal - interest, returnedQty: rq };
}

export function createOps(fs, db, session) {
  const { uid, isAdmin, cid } = session;
  // كل مستندات الشركة تحت companies/{cid}: مفيش طريقة نكتب لشركة تانية من هنا
  const ccol = (...p) => fs.collection(db, 'companies', cid, ...p);
  const cdoc = (...p) => fs.doc(db, 'companies', cid, ...p);
  const ref = (c, id) => cdoc(c, id);
  const newRef = (c) => fs.doc(ccol(c));
  const now = () => fs.serverTimestamp();
  // حدود الباقة: عدّاد «مقعد» لكل نوع، بيتكتب مع المستند نفسه في نفس الدفعة (القاعدة بترفض غير كده)
  const seatW = (b, kind, id, step) => b.set(ref('seats', kind), { n: fs.increment(step), last: id }, { merge: true });
  const LIMIT_LABEL = { users: ['userLimit', 'مستخدمين'], branches: ['branchLimit', 'فروع'], warehouses: ['warehouseLimit', 'مخازن'] };
  async function seatGuard(kind) {
    const [limitKey, label] = LIMIT_LABEL[kind];
    const [co, seat] = await Promise.all([fs.getDoc(fs.doc(db, 'companies', cid)), fs.getDoc(ref('seats', kind))]);
    const limit = Number(co.data()?.[limitKey] || 0), n = Number(seat.data()?.n || 0);
    if (limit > 0 && n >= limit) fail(`وصلت لحد الباقة (${limit} ${label}). رقّي الباقة أو زوّد من مقدم الخدمة.`);
  }
  const admin = () => { if (!isAdmin) fail('العملية دي للمدير فقط'); };
  const read = async (c, id) => { const d = await fs.getDoc(ref(c, id)); return d.exists() ? d.data() : null; };

  // موظف «يشوف كل العملاء»: يتفرج على الكل، ويتعامل مع المسندين ليه بس (القواعد بتمنع برضه)
  async function mineOnly(clientId) {
    if (isAdmin || !session.flags?.canViewAllClients) return;
    const o = clientId ? await read('clientOwners', clientId).catch(() => null) : null;
    if (o?.ownerId !== uid) fail('العميل ده مش مسند ليك. تقدر تشوفه بس.');
  }
  const contractOwnerCheck = async (contractId) => { if (!isAdmin && session.flags?.canViewAllClients) await mineOnly((await read('contracts', contractId))?.clientId); };

  // ===== العملاء =====
  async function addClient(client) {
    const r = newRef('clients'), b = fs.writeBatch(db);
    if (!isAdmin && session.flags?.canOwnNew) {
      const log = newRef('ownershipLog');
      b.set(ref('clientOwners', r.id), { ownerId: uid, transferId: log.id, by: uid, at: now() });
      b.set(log, { clientId: r.id, fromOwner: '', toOwner: uid, reason: 'إسناد تلقائي', by: uid, at: now() });
    }
    const code = isAdmin ? client.code ?? null : null; // الموظف لا يحدد كود
    b.set(r, { ...client, code, ...(isAdmin ? {} : { creditLimit: null }), createdBy: uid, createdAt: now() });
    if (code !== null) b.set(ref('clientCodes', String(code)), { clientId: r.id });
    try { await b.commit(); } catch (e) {
      if (e.code === 'permission-denied' && code !== null) fail('الكود مستخدم لعميل تاني');
      throw e;
    }
    return r.id;
  }

  // تغيير الكود داخل transaction: قفل جديد وتحرير القديم
  async function codeWrites(tx, id, oldCode, code) {
    if (code === (oldCode ?? null)) return () => {};
    const lock = code === null ? null : await tx.get(ref('clientCodes', String(code)));
    if (lock?.exists() && lock.data().clientId !== id) fail('الكود مستخدم لعميل تاني');
    const old = oldCode == null ? null : await tx.get(ref('clientCodes', String(oldCode)));
    return () => {
      if (code !== null) tx.set(ref('clientCodes', String(code)), { clientId: id });
      if (old?.exists()) tx.delete(ref('clientCodes', String(oldCode)));
    };
  }

  async function updateClient(id, client) {
    const stamp = { updatedBy: uid, updatedAt: now() };
    await mineOnly(id);
    if (!isAdmin) return fs.updateDoc(ref('clients', id), { ...Object.fromEntries(CONTACT.map((k) => [k, client[k] ?? ''])), ...stamp });
    return fs.runTransaction(db, async (tx) => {
      const cur = (await tx.get(ref('clients', id))).data();
      const code = client.code ?? null, lock = await codeWrites(tx, id, cur.code, code);
      lock();
      tx.update(ref('clients', id), { ...client, code, ...stamp });
    });
  }

  async function deleteClient(id) {
    admin();
    return fs.runTransaction(db, async (tx) => {
      const cur = (await tx.get(ref('clients', id))).data();
      const lock = cur?.code != null && (await tx.get(ref('clientCodes', String(cur.code)))).exists();
      tx.delete(ref('clients', id));
      if (lock) tx.delete(ref('clientCodes', String(cur.code)));
    });
  }

  const setLocation = (id, location) => fs.updateDoc(ref('clients', id), { location, updatedBy: uid, updatedAt: now() });

  // الإسناد والكود معاً: العميل والقفل والملكية وسجلها في transaction واحدة
  async function assignClient({ clientId, to, code, reason }) {
    admin();
    if (code !== null && (!Number.isInteger(code) || code < 1)) fail('الكود لازم يكون رقم صحيح أكبر من صفر');
    return fs.runTransaction(db, async (tx) => {
      const cur = await tx.get(ref('clients', clientId)); if (!cur.exists()) fail('العميل مش موجود');
      const owner = await tx.get(ref('clientOwners', clientId));
      const from = owner.exists() ? owner.data().ownerId : '';
      const oldCode = cur.data().code ?? null;
      if (from === to && oldCode === code) fail('مفيش تغيير');
      if (to && code === null && !from) fail('لازم كود للعميل قبل الإسناد');
      if (from !== to && (reason || '').trim().length < 3) fail('اكتب سبب الإسناد');
      const lock = await codeWrites(tx, clientId, oldCode, code);
      lock();
      if (oldCode !== code) tx.update(ref('clients', clientId), { code, updatedBy: uid, updatedAt: now() });
      if (from !== to) {
        const log = newRef('ownershipLog');
        tx.set(ref('clientOwners', clientId), { ownerId: to, transferId: log.id, by: uid, at: now() });
        tx.set(log, { clientId, fromOwner: from, toOwner: to, reason: reason.trim(), by: uid, at: now() });
      }
    });
  }

  // ===== الأرصدة الافتتاحية =====
  const addOpening = (data) => fs.setDoc(newRef('clientOpeningBalances'), { ...data, createdBy: uid, createdAt: now() });
  const dropOpening = (id) => fs.deleteDoc(ref('clientOpeningBalances', id));
  async function postOpening(id) {
    admin();
    const opRef = newRef('operations'), date = cairoDate();
    return runOp(async (tx) => {
      const o = (await tx.get(ref('clientOpeningBalances', id))).data();
      if (o?.status !== 'draft') fail('الرصيد اتعتمد قبل كده');
      const meta = { opId: opRef.id, by: uid, at: now(), date };
      tx.set(opRef, { type: 'openingBalance', by: uid, at: now(), date, requestId: '', createdBy: uid, approvedBy: '', reversalOf: '', target: '', note: '', clientId: '' });
      tx.update(ref('clientOpeningBalances', id), { status: 'posted', postedBy: uid, opId: opRef.id });
      tx.set(ref('ledger', opRef.id), { ...meta, type: 'openingBalance', sourceId: id,
        lines: [o.type === 'debit' ? { dr: '1100', cr: '3000', amt: o.amount } : { dr: '3000', cr: '1100', amt: o.amount }] });
    });
  }

  // ===== الشؤون القانونية =====
  const addCase = async (data) => { await contractOwnerCheck(data.contractId); return fs.setDoc(newRef('legalCases'), { ...data, createdBy: uid, createdAt: now() }); };
  const updateCase = async (id, patch) => {
    if (!isAdmin && session.flags?.canViewAllClients) await contractOwnerCheck((await read('legalCases', id))?.contractId);
    return fs.updateDoc(ref('legalCases', id), patch);
  };

  // ===== المنتجات: التكلفة في مستند منفصل لا يقرأه الموظف =====
  // ===== المنتجات والتصنيفات والماركات =====
  const list = async (c, ...where) => {
    const r = ccol(c);
    const q = where.length ? fs.query(r, ...where.map(([f, v]) => fs.where(f, '==', v))) : r;
    return (await fs.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
  };
  const FIELDS = ['name', 'category', 'brand', 'model', 'sku', 'barcode', 'unit', 'sellPrice', 'minPrice', 'wholesalePrice', 'packQty', 'packPrice', 'minStock', 'notes', 'trackSerial', 'active'];
  const publicFields = (p) => Object.fromEntries(FIELDS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
  async function checkDuplicate(product, selfId) {
    const problem = findDuplicate(product, await list('products'), selfId);
    if (problem) fail(problem);
  }
  async function productUsed(id) {
    for (const c of ['stockMovements', 'purchases', 'serialStates']) if ((await list(c, ['productId', id])).length) return true;
    return (await list('requests')).some((q) => (q.lines || []).some((l) => l.productId === id) || q.payload?.productId === id);
  }

  async function addProduct(product) {
    admin();
    const data = { ...product, sku: product.sku || nextSku(await list('products')) };
    await checkDuplicate(data, '');
    const r = newRef('products'), b = fs.writeBatch(db);
    b.set(r, { ...publicFields(data), costFree: true, createdBy: uid, createdAt: now() });
    b.set(ref('productCosts', r.id), { costPrice: data.costPrice, updatedBy: uid, updatedAt: now() });
    await b.commit();
    return r.id;
  }

  async function updateProduct(id, product) {
    admin();
    const cur = await read('products', id);
    if (!cur) fail('الصنف مش موجود');
    const data = { ...product, sku: product.sku || cur.sku || nextSku(await list('products')), active: cur.active !== false };
    await checkDuplicate(data, id);
    if (!!cur.trackSerial !== !!data.trackSerial && await productUsed(id)) fail('الصنف عليه حركات، مينفعش تغير تتبع السيريال');
    const b = fs.writeBatch(db);
    b.set(ref('products', id), { ...publicFields(data), costFree: true, createdBy: cur.createdBy || uid, createdAt: cur.createdAt || now(), updatedBy: uid, updatedAt: now() });
    b.set(ref('productCosts', id), { costPrice: data.costPrice, updatedBy: uid, updatedAt: now() });
    await b.commit();
  }

  const setProductActive = async (id, active) => { admin(); await fs.updateDoc(ref('products', id), { active, updatedBy: uid, updatedAt: now() }); };

  async function deleteProduct(id) {
    admin();
    if (await productUsed(id)) fail('الصنف عليه حركات أو طلبات. وقّفه بدل ما تحذفه');
    const b = fs.writeBatch(db);
    b.delete(ref('products', id));
    b.delete(ref('productCosts', id));
    await b.commit();
  }

  // التصنيف أو الماركة: المنتج بيحفظ الاسم نفسه، فتغيير الاسم بيتعدل على الأصناف كمان
  const TAGS = { categories: 'category', brands: 'brand' };
  const sameName = (a, b) => normName(clean(a || '')) === normName(clean(b || ''));
  async function saveTag(col, id, name, oldName = '', icon = '') {
    admin();
    const field = TAGS[col] || fail('نوع غير معروف');
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (name.length < 2) fail('اكتب الاسم');
    if ((await list(col)).some((x) => x.id !== id && sameName(x.name, name) && !(oldName && sameName(x.name, oldName)))) fail('الاسم ده موجود قبل كده');
    const extra = col === 'categories' && icon ? { icon } : {};
    if (id) await fs.updateDoc(ref(col, id), { name, ...extra, updatedBy: uid, updatedAt: now() });
    else await fs.setDoc(newRef(col), { name, ...extra, active: true, createdBy: uid, createdAt: now() });
    if (!oldName || oldName === name) return 0;
    const used = (await list('products')).filter((p) => sameName(p[field], oldName));
    const ok = used.filter((p) => p.costFree === true);
    for (let i = 0; i < ok.length; i += 400) {
      const b = fs.writeBatch(db);
      for (const p of ok.slice(i, i + 400)) b.update(ref('products', p.id), { [field]: name, updatedBy: uid, updatedAt: now() });
      await b.commit();
    }
    return used.length - ok.length; // أصناف قديمة محتاجة تتحفظ من شاشة التعديل
  }
  async function ensureTag(col, name) {
    if (name && !(await list(col)).some((x) => sameName(x.name, name))) await saveTag(col, '', name);
  }
  const setTagActive = async (col, id, active) => { admin(); if (!TAGS[col]) fail('نوع غير معروف'); await fs.updateDoc(ref(col, id), { active, updatedBy: uid, updatedAt: now() }); };
  async function deleteTag(col, id) {
    admin();
    const field = TAGS[col] || fail('نوع غير معروف');
    const tag = await read(col, id);
    if (!tag) return;
    if ((await list('products')).some((p) => sameName(p[field], tag.name))) fail('عليه أصناف. انقلها الأول أو وقّفه');
    await fs.deleteDoc(ref(col, id));
  }

  // ===== المخازن والفروع والمناديب والشركاء: تعديل وإيقاف وحذف =====
  const EDITABLE = ['warehouses', 'branches', 'reps', 'partners'];
  const masterCol = (col) => { admin(); if (!EDITABLE.includes(col)) fail('نوع غير معروف'); return col; };
  const saveMaster = async (col, id, data) => { await fs.updateDoc(ref(masterCol(col), id), data); };
  const setMasterActive = (col, id, active) => saveMaster(col, id, { active });
  async function deleteMaster(col, id) {
    masterCol(col);
    if (col === 'warehouses') {
      for (const c of ['stockMovements', 'purchases']) if ((await list(c, ['warehouseId', id])).length) fail('المخزن عليه حركات. وقّفه بدل ما تحذفه');
      if ((await list('requests')).some((q) => (q.lines || []).some((l) => l.warehouseId === id))) fail('المخزن عليه طلبات. وقّفه بدل ما تحذفه');
    }
    if (col === 'branches' && (await list('suppliers', ['branchId', id])).length) fail('الفرع مربوط بموردين. وقّفه بدل ما تحذفه');
    if (col === 'branches' || col === 'warehouses') {
      const b = fs.writeBatch(db);
      b.delete(ref(col, id));
      seatW(b, col, id, -1);
      await b.commit();
      return;
    }
    await fs.deleteDoc(ref(col, id));
  }

  // عكس قيد يدوي: قيد جديد بنفس السطور معكوسة، والأصلي بيفضل زي ما هو
  async function reverseJournal(id, reason = '') {
    admin();
    const why = String(reason).trim();
    if (!why) fail('اكتب سبب العكس');
    const op = newRef('operations'), date = cairoDate();
    await runOp(async (tx) => {
      const e = await snapData(tx, ref('journalEntries', id));
      if (!e || e.schema !== 2) fail('القيد القديم ما ينفعش يتعكس من هنا');
      if (e.reversalOf) fail('القيد العكسي ما يتعكسش');
      if (await snapData(tx, ref('reversals', id))) fail('القيد ده اتعكس قبل كده');
      const meta = { opId: op.id, by: uid, at: now(), date };
      tx.set(op, opDoc('journal', meta, { reversalOf: id }));
      tx.set(ref('journalEntries', op.id), { schema: 2, ...meta, lines: e.lines.map((l) => ({ account: l.account, debit: l.credit, credit: l.debit })), reversalOf: id, note: 'عكس قيد #' + id.slice(0, 6).toUpperCase() + ' — ' + why.slice(0, 200), ...(e.supplierId ? { supplierId: e.supplierId } : {}) });
      supplierAdjust(tx, meta, e.supplierId, e.lines.filter((l) => l.account === '2000').reduce((t, l) => t + l.debit - l.credit, 0), 'journalEntries', 'عكس قيد');
      tx.set(ref('reversals', id), { opId: op.id, by: uid, at: now() });
    });
    return op.id;
  }

  // المقدم يُقبض عند الاعتماد، فلا اعتماد لعقد بمقدم والخزنة الرئيسية غير مفتوحة
  async function approveContract(id) {
    admin();
    const q = await read('requests', id);
    if (q?.payload?.downCash > 0 && !(await read('cashBalances', 'main'))) fail('الخزنة الرئيسية لسه مش مفتوحة، مينفعش اعتماد عقد بمقدم');
    if (q?.status === 'pending') await decideRequest(id, true);
  }

  // ===== الخزنة: فتح الحساب برصيده الفعلي، والفرق عن الدفتري يتسجل بقيد =====
  // حسابات الخزنة: إضافة برصيد، تعديل الاسم، إيقاف وتشغيل، وحذف اللي لسه ما اتفتحش
  async function createCashAccount({ name, type, balance = null }) {
    const id = await addMaster('cashAccounts', { name, type });
    if (balance !== null) await openCash({ accountId: id, type, balance, bookBalance: 0 });
    return id;
  }
  async function accountFree(id) {
    if ((await list('users', ['custodyAccountId', id])).length) fail('الحساب ده عهدة موظف. افصلها عنه الأول');
  }
  async function renameCashAccount(id, name) {
    admin();
    const n = String(name || '').trim();
    if (n.length < 2 || n.length > 80) fail('اكتب اسم الحساب');
    await fs.updateDoc(ref('cashAccounts', id), { name: n });
  }
  async function setCashAccountActive(id, active) {
    admin();
    if (!active) {
      const bal = await read('cashBalances', id);
      if (!bal) fail('الحساب لسه ما اتفتحش، تقدر تحذفه');
      if (bal.balance !== 0) fail('حوّل رصيد الحساب لحساب تاني الأول');
      await accountFree(id);
    }
    await fs.updateDoc(ref('cashAccounts', id), { active: !!active });
  }
  async function deleteCashAccount(id) {
    admin();
    if (await read('cashBalances', id)) fail('الحساب عليه حركات. وقّفه بدل ما تحذفه');
    await accountFree(id);
    await fs.deleteDoc(ref('cashAccounts', id));
  }

  async function openCash({ accountId, type, balance, bookBalance }) {
    admin();
    for (const v of [balance, bookBalance]) if (!Number.isInteger(v) || v < 0) fail('الرصيد لازم يكون صفر أو أكتر');
    if (await read('cashBalances', accountId)) fail('الخزنة دي مفتوحة قبل كده');
    const r = newRef('requests');
    await fs.setDoc(r, { type: 'cashOpening', status: 'pending', requestedBy: uid, requestedAt: now(), note: '', clientId: '', payload: { accountId, balance, bookBalance } });
    await decideRequest(r.id, true);
    const op = newRef('operations'), date = cairoDate(), move = `${op.id}_0`;
    await runOp(async (tx) => {
      if ((await tx.get(ref('cashBalances', accountId))).exists()) fail('الخزنة دي مفتوحة قبل كده');
      const meta = { opId: op.id, by: uid, at: now(), date };
      tx.set(op, { type: 'cashOpening', by: uid, at: now(), date, requestId: r.id, createdBy: uid, approvedBy: uid, reversalOf: '', target: accountId, note: '', clientId: '' });
      tx.update(r, { status: 'executed', opId: op.id });
      tx.set(ref('cashBalances', accountId), { type: type === 'bank' ? 'bank' : 'cash', balance, overdraftLimit: 0, lastMoveId: balance ? move : '', requestId: r.id, opId: op.id });
      if (balance) tx.set(ref('cashMovements', move), { ...meta, accountId, delta: balance, sourceType: 'requests', sourceId: r.id });
      tx.set(ref('ledger', op.id), { ...meta, type: 'cashOpening', sourceId: r.id, lines: [
        { dr: '1000', cr: '3000', amt: Math.max(0, balance - bookBalance) }, { dr: '3000', cr: '1000', amt: Math.max(0, bookBalance - balance) }] });
    });
  }

  // ===== تحصيل قسط: الدفعة والخزنة والقيد والقسط والعقد معاً =====
  async function collect({ installmentId, amount, fine = 0, accountId, note = '' }) {
    if (!Number.isInteger(amount) || amount <= 0) fail('المبلغ لازم يكون أكبر من صفر');
    if (!Number.isInteger(fine) || fine < 0) fail('الغرامة غير صحيحة');
    if (fine && !isAdmin) fail('الغرامة بيحصلها المدير');
    if (!isAdmin && session.flags?.canViewAllClients) await contractOwnerCheck((await read('installments', installmentId))?.contractId);
    const op = newRef('operations'), date = cairoDate(), move = `${op.id}_0`;
    try {
      await runOp(async (tx) => {
        const i = (await tx.get(ref('installments', installmentId))).data();
        if (!i) fail('القسط مش موجود');
        const kRef = ref('contracts', i.contractId), k = (await tx.get(kRef)).data();
        const v2 = k.schemaVersion === 2, b = k.balance;
        let credited = 0, interest = 0;
        if (v2) {
          if (k.status !== 'active') fail('العقد مش مفعّل');
          if (i.number !== b.nextIdx) fail(`حصّل القسط رقم ${b.nextIdx} الأول`);
          credited = Math.max(0, Math.min(b.creditedTotal - (b.scheduleTotal - i.cumEnd), i.amount));
        }
        if (amount > i.amount - (i.paidAmount || 0) - credited) fail('المبلغ أكبر من المستحق على القسط');
        if (v2) interest = Number(BigInt(b.interestDue) * BigInt(amount) / BigInt(b.principalDue + b.interestDue));
        const paid = (i.paidAmount || 0) + amount, full = paid + credited === i.amount, total = amount + fine;
        const meta = { opId: op.id, by: uid, at: now(), date };
        tx.set(op, { type: 'collection', by: uid, at: now(), date, requestId: '', createdBy: uid, approvedBy: '', reversalOf: '', target: '', note: isAdmin ? String(note).slice(0, 300) : '', clientId: k.clientId || '' });
        tx.set(ref('payments', op.id), { ...meta, type: 'collection', prevOpId: k.lastOpId || '', contractId: i.contractId, installmentId, amount: total, appliedAmount: amount, principalPart: amount - interest, interestPart: interest, finePart: fine, accountId });
        tx.set(ref('cashMovements', move), { ...meta, accountId, delta: total, sourceType: 'payments', sourceId: op.id });
        tx.update(ref('cashBalances', accountId), { balance: fs.increment(total), lastMoveId: move });
        tx.set(ref('ledger', op.id), { ...meta, type: 'collection', sourceId: op.id, lines: [
          { dr: '1000', cr: '1100', amt: amount }, { dr: '2210', cr: '4100', amt: interest }, { dr: '1000', cr: '4200', amt: fine }] });
        tx.update(ref('installments', installmentId), v2
          ? { paidAmount: paid, paidOn: full ? date : null, lastOpId: op.id }
          : { paidAmount: paid, status: full ? 'paid' : 'partial', paidOn: full ? date : null, lastOpId: op.id });
        tx.update(kRef, v2
          ? { balance: { ...b, principalDue: b.principalDue - (amount - interest), interestDue: b.interestDue - interest, paidTotal: b.paidTotal + amount, nextIdx: full ? b.nextIdx + 1 : b.nextIdx }, lastOpId: op.id }
          : { legacyPaidTotal: (k.legacyPaidTotal || 0) + amount, lastOpId: op.id });
      });
    } catch (e) {
      // الموظف لا يقرأ رصيد الخزنة: الرفض هنا غالباً لأنها لم تُفتح
      if (e.code === 'permission-denied' || e.code === 'not-found') fail('التحصيل اترفض. اتأكد إن المدير فتح الخزنة دي.');
      throw e;
    }
  }

  // توزيع مبلغ على القسط الحالي ثم الأقساط التالية بالترتيب. قراءة فقط.
  async function planCollect(installmentId, amount) {
    if (!Number.isInteger(amount) || amount <= 0) fail('المبلغ لازم يكون أكبر من صفر');
    const i = await read('installments', installmentId);
    if (!i) fail('القسط مش موجود');
    const k = await read('contracts', i.contractId);
    if (k.schemaVersion !== 2) {
      if (amount > i.amount - (i.paidAmount || 0)) fail('المبلغ أكبر من المستحق على القسط (العقود القديمة من غير ترحيل للزيادة)');
      return [{ id: installmentId, number: i.number, amount }];
    }
    const b = k.balance, total = b.principalDue + b.interestDue;
    if (i.number !== b.nextIdx) fail(`حصّل القسط رقم ${b.nextIdx} الأول`);
    if (amount > total) fail(`المبلغ أكبر من كل المتبقي على العقد (${fmtMoney(total)})`);
    const parts = [];
    let rest = amount;
    for (let n = i.number; rest > 0 && n <= k.installmentCount; n++) {
      const x = n === i.number ? i : await read('installments', `${i.contractId}_${n}`);
      const credited = Math.max(0, Math.min(b.creditedTotal - (b.scheduleTotal - x.cumEnd), x.amount));
      const take = Math.min(rest, x.amount - (x.paidAmount || 0) - credited);
      if (take > 0) { parts.push({ id: `${i.contractId}_${n}`, number: n, amount: take }); rest -= take; }
    }
    if (rest > 0) fail('المبلغ أكبر من المستحق على الأقساط');
    return parts;
  }
  // كل قسط حركة مستقلة (القواعد: دفعة واحدة لكل قسط). لو وقف في النص بنقول اتسجل كام.
  async function collectSpread({ installmentId, amount, fine = 0, accountId, note = '' }) {
    const parts = await planCollect(installmentId, amount);
    let done = 0;
    for (const p of parts) {
      try { await collect({ installmentId: p.id, amount: p.amount, fine: done ? 0 : fine, accountId, note }); } catch (e) {
        if (!done) throw e;
        fail(`اتسجل ${done} من ${parts.length} أقساط بس، والباقي لأ. راجع العقد قبل ما تحصّل تاني.`);
      }
      done++;
    }
    return parts;
  }

  // ===== إيصال دفعة مقدمة (قبل اعتماد العقد) =====
  async function addAdvance({ clientId, amount, accountId }) {
    money(amount);
    if (!amount) fail('المبلغ لازم يكون أكبر من صفر');
    if (!clientId) fail('اختار العميل');
    await mineOnly(clientId);
    const op = newRef('operations'), date = cairoDate(), move = `${op.id}_0`;
    try {
      await runOp(async (tx) => {
        const meta = { opId: op.id, by: uid, at: now(), date };
        tx.set(op, { type: 'advance', by: uid, at: now(), date, requestId: '', createdBy: uid, approvedBy: '', reversalOf: '', target: '', note: '', clientId });
        tx.set(ref('advances', op.id), { ...meta, clientId, requestId: '', amount, accountId, status: 'open' });
        tx.set(ref('cashMovements', move), { ...meta, accountId, delta: amount, sourceType: 'advances', sourceId: op.id });
        tx.update(ref('cashBalances', accountId), { balance: fs.increment(amount), lastMoveId: move });
        tx.set(ref('ledger', op.id), { ...meta, type: 'advance', sourceId: op.id, lines: [{ dr: '1000', cr: '2300', amt: amount }] });
      });
    } catch (e) {
      if (e.code === 'permission-denied' || e.code === 'not-found') fail('الإيصال اترفض. اتأكد إن المدير فتح الخزنة دي.');
      throw e;
    }
    return op.id;
  }
  async function refundAdvance(id) {
    admin();
    return operation(async (tx, meta) => {
      const a = await snapData(tx, ref('advances', id));
      if (a?.status !== 'open') fail('الإيصال ده اتستخدم أو اترد قبل كده');
      const acc = await snapData(tx, ref('cashBalances', a.accountId));
      cashCheck(acc, a.amount);
      return { type: 'advanceRefund', write: () => {
        tx.update(ref('advances', id), { status: 'refunded', appliedOpId: meta.opId });
        cashOut(tx, meta, a.accountId, acc, a.amount, 'advances', id);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'advanceRefund', sourceId: id, lines: [{ dr: '2300', cr: '1000', amt: a.amount }] });
      } };
    });
  }

  // ===== المخزون =====
  const fdiv = (a, b) => Number(BigInt(a) / BigInt(b));
  const balId = (w, p) => `${w}_${p}`;
  const addWarehouse = async (name, repId = '') => {
    admin();
    await seatGuard('warehouses');
    const r = newRef('warehouses'), b = fs.writeBatch(db);
    b.set(r, { name, active: true, createdBy: uid, createdAt: now(), ...(repId ? { repId } : {}) });
    seatW(b, 'warehouses', r.id, 1);
    return b.commit();
  };
  const serialKey = (p, sn) => {
    if (!sn) return '';
    if (sn.includes('/')) fail('السيريال ما ينفعش يحتوي على /');
    return `${p}_${sn}`;
  };
  const approvedBalance = (b) => {
    if (!b) fail('مفيش رصيد للصنف في المخزن ده');
    if (b.costStatus !== 'approved') fail('تكلفة الرصيد مش معتمدة. اعتمدها الأول.');
    return b;
  };

  // رصيد صفري معتمد قبل أول حركة على صنف/مخزن
  async function ensureBalance(w, p) {
    const id = balId(w, p);
    if (await read('stockBalances', id)) return id;
    const op = newRef('operations'), date = cairoDate(), b = fs.writeBatch(db);
    b.set(op, { type: 'zeroStock', by: uid, at: now(), date, requestId: '', createdBy: uid, approvedBy: '', reversalOf: '', target: id, note: '', clientId: '' });
    b.set(ref('stockBalances', id), { qty: 0, value: 0, costStatus: 'approved', lastMoveId: '', approval: {}, requestId: '', opId: op.id });
    b.set(ref('adminAudit', op.id), { opId: op.id, by: uid, at: now(), date, kind: 'zeroStock', target: id, before: 0, after: 0, reason: 'صنف جديد' });
    await b.commit();
    return id;
  }

  // المدير: طلب مسجل ← اعتماد ← تنفيذ. build(tx) يقرأ ثم يعيد دالة الكتابة
  async function runApproved(type, payload, target, build) {
    const r = newRef('requests');
    await fs.setDoc(r, { type, status: 'pending', requestedBy: uid, requestedAt: now(), note: '', clientId: '', payload });
    await decideRequest(r.id, true);
    const op = newRef('operations'), date = cairoDate();
    await runOp(async (tx) => {
      const meta = { opId: op.id, by: uid, at: now(), date };
      const write = await build(tx, { op: op.id, meta, date, requestId: r.id });
      tx.set(op, { type, by: uid, at: now(), date, requestId: r.id, createdBy: uid, approvedBy: uid, reversalOf: '', target, note: '', clientId: '' });
      tx.update(r, { status: 'executed', opId: op.id });
      write();
    });
  }

  const move = (meta, x) => ({ ...meta, type: 'out', sourceType: 'requests', sourceId: '', balanceId: '', productId: '', warehouseId: '', qty: 1, delta: -1, valueDelta: 0, revenue: 0, contractId: '', lineId: '', serialId: '', ...x });
  function serialWrites(tx, meta, moveId, old, st) {
    const serialId = `${st.productId}_${st.serial}`;
    tx.set(ref('serialStates', serialId), { productId: st.productId, serial: st.serial, status: st.status, warehouseId: st.warehouseId, contractId: st.contractId || '', purchaseLine: st.purchaseLine || old?.purchaseLine || '', lastMoveId: moveId });
    tx.set(ref('serialEvents', moveId), { ...meta, serialId, status: st.status, warehouseId: st.warehouseId, productId: st.productId, contractId: st.contractId || '' });
  }
  const readSerial = async (tx, id) => { if (!id) return null; const d = await tx.get(ref('serialStates', id)); return d.exists() ? d.data() : null; };

  // افتتاحي (type=stockOpening) أو تسوية جرد (stockAdjust). unitCost يُستخدم للزيادة فقط
  async function changeStock(type, { productId, warehouseId, delta, unitCost = 0, serial = '' }) {
    admin();
    if (!Number.isInteger(delta) || delta === 0) fail('الكمية لازم تكون رقم صحيح');
    if (delta > 0 && (!Number.isInteger(unitCost) || unitCost < 0)) fail('اكتب تكلفة الوحدة');
    const serialId = serialKey(productId, serial);
    if (serialId && Math.abs(delta) !== 1) fail('السيريال لجهاز واحد');
    const id = await ensureBalance(warehouseId, productId);
    const seen = approvedBalance(await read('stockBalances', id));
    if (seen.qty + delta < 0) fail(`الرصيد مش كفاية (المتاح ${seen.qty})`);
    const valueDelta = delta > 0 ? unitCost * delta : -(-delta === seen.qty ? seen.value : fdiv(BigInt(seen.value) * BigInt(-delta), seen.qty));
    await runApproved(type, { productId, warehouseId, delta, valueDelta, serialId }, '', async (tx, c) => {
      const b = approvedBalance((await tx.get(ref('stockBalances', id))).data());
      if (b.qty !== seen.qty || b.value !== seen.value) fail('الرصيد اتغير، جرّب تاني');
      const st = await readSerial(tx, serialId), m = `${c.op}_0`;
      if (serialId && delta > 0 && st && st.status !== 'written_off') fail(`السيريال ${serial} موجود قبل كده`);
      if (serialId && delta < 0 && (st?.status !== 'in_stock' || st.warehouseId !== warehouseId)) fail(`السيريال ${serial} مش موجود في المخزن ده`);
      return () => {
        tx.set(ref('stockMovements', m), move(c.meta, { type: type === 'stockOpening' ? 'opening' : 'adjust', sourceId: c.requestId, balanceId: id, productId, warehouseId, serialId, qty: Math.abs(delta), delta, valueDelta }));
        tx.update(ref('stockBalances', id), { qty: b.qty + delta, value: b.value + valueDelta, lastMoveId: m });
        if (serialId) serialWrites(tx, c.meta, m, st, { productId, serial, status: delta < 0 ? 'written_off' : 'in_stock', warehouseId });
        tx.set(ref('ledger', c.op), { ...c.meta, type, sourceId: m, lines: [valueDelta >= 0 ? { dr: '1200', cr: type === 'stockOpening' ? '3000' : '5400', amt: valueDelta } : { dr: '5400', cr: '1200', amt: -valueDelta }] });
      };
    });
  }

  async function transferStock({ productId, from, to, qty, serial = '' }) {
    admin();
    if (from === to) fail('المخزن المصدر والمستلم لازم يكونوا مختلفين');
    if (!Number.isInteger(qty) || qty < 1) fail('الكمية لازم تكون رقم صحيح');
    const serialId = serialKey(productId, serial);
    const a = balId(from, productId);
    approvedBalance(await read('stockBalances', a));
    const z = await ensureBalance(to, productId);
    await runApproved('stockTransfer', { productId, from, to, qty, serialId }, '', async (tx, c) => {
      const s = approvedBalance((await tx.get(ref('stockBalances', a))).data());
      const d = approvedBalance((await tx.get(ref('stockBalances', z))).data());
      if (qty > s.qty) fail(`الرصيد مش كفاية (المتاح ${s.qty})`);
      const st = await readSerial(tx, serialId);
      if (serialId && (st?.status !== 'in_stock' || st.warehouseId !== from)) fail(`السيريال ${serial} مش موجود في المخزن ده`);
      const v = qty === s.qty ? s.value : fdiv(BigInt(s.value) * BigInt(qty), s.qty);
      return () => {
        const out = `${c.op}_0`, into = `${c.op}_1`;
        const x = { sourceId: c.requestId, productId, serialId, qty };
        tx.set(ref('stockMovements', out), move(c.meta, { ...x, type: 'transfer_out', balanceId: a, warehouseId: from, delta: -qty, valueDelta: -v }));
        tx.set(ref('stockMovements', into), move(c.meta, { ...x, type: 'transfer_in', balanceId: z, warehouseId: to, delta: qty, valueDelta: v }));
        tx.update(ref('stockBalances', a), { qty: s.qty - qty, value: s.value - v, lastMoveId: out });
        tx.update(ref('stockBalances', z), { qty: d.qty + qty, value: d.value + v, lastMoveId: into });
        if (serialId) serialWrites(tx, c.meta, into, st, { productId, serial, status: 'in_stock', warehouseId: to });
      };
    });
  }

  // اعتماد تكلفة رصيد محظور (بيانات قديمة)
  async function approveCost({ balanceId, value, bookValue }) {
    admin();
    for (const v of [value, bookValue]) if (!Number.isInteger(v) || v < 0) fail('القيمة لازم تكون صفر أو أكتر');
    const seen = await read('stockBalances', balanceId);
    if (seen?.costStatus !== 'blocked') fail('الرصيد ده مش محتاج اعتماد');
    const at = balanceId.indexOf('_'), warehouseId = balanceId.slice(0, at), productId = balanceId.slice(at + 1);
    await runApproved('costApproval', { balanceId, qty: seen.qty, value, bookValue }, balanceId, async (tx, c) => {
      const b = (await tx.get(ref('stockBalances', balanceId))).data();
      if (b.costStatus !== 'blocked') fail('الرصيد اتعتمد قبل كده');
      return () => {
        const diff = value - b.value, m = `${c.op}_0`;
        if (diff) tx.set(ref('stockMovements', m), move(c.meta, { type: 'revalue', sourceId: c.requestId, balanceId, productId, warehouseId, qty: 0, delta: 0, valueDelta: diff }));
        tx.update(ref('stockBalances', balanceId), { costStatus: 'approved', value, approval: { document: 'اعتماد المدير' }, requestId: c.requestId, opId: c.op, lastMoveId: diff ? m : b.lastMoveId });
        tx.set(ref('ledger', c.op), { ...c.meta, type: 'costApproval', sourceId: c.requestId, lines: [
          { dr: '1200', cr: '3000', amt: Math.max(0, value - bookValue) }, { dr: '3000', cr: '1200', amt: Math.max(0, bookValue - value) }] });
      };
    });
  }

  // ===== صرف العقد: طلب (مع قفل للبند) ثم اعتماد وتنفيذ المدير =====
  async function requestIssue({ clientId, contractId, lineId, qty, serial = '', productId }) {
    if (!Number.isInteger(qty) || qty < 1) fail('الكمية لازم تكون رقم صحيح');
    await mineOnly(clientId);
    const serialId = serialKey(productId, serial);
    if (serialId && qty !== 1) fail('طلب السيريال لجهاز واحد');
    const r = newRef('requests'), b = fs.writeBatch(db);
    b.set(r, { type: 'issue', status: 'pending', requestedBy: uid, requestedAt: now(), note: '', clientId, payload: { clientId, contractId, lineId, qty, serialId } });
    b.set(ref('issueLocks', `${contractId}_${lineId}`), { contractId, lineId, requestId: r.id });
    try { await b.commit(); } catch (e) {
      if (e.code === 'permission-denied') fail('الطلب اترفض. ممكن يكون فيه طلب تاني مستني على نفس البند.');
      throw e;
    }
    return r.id;
  }

  async function executeIssue(id) {
    admin();
    let q = await read('requests', id);
    if (q?.type !== 'issue' || !['pending', 'approved'].includes(q.status)) fail('الطلب اتنفذ أو اتقفل');
    const p = q.payload, lineRef = cdoc('contracts', p.contractId, 'lines', p.lineId);
    // فحص قبل الاعتماد حتى لا يبقى طلب معتمد لا يمكن تنفيذه
    const check = (line, bal, st) => {
      if (!line) fail('البند مش موجود');
      if (p.qty > line.qty - line.issuedQty) fail(`المتبقي في البند ${line.qty - line.issuedQty}`);
      approvedBalance(bal);
      if (p.qty > bal.qty) fail(`الرصيد مش كفاية (المتاح ${bal.qty})`);
      if (p.serialId && (st?.status !== 'in_stock' || st.warehouseId !== line.warehouseId)) fail('السيريال المطلوب مش موجود في مخزن البند');
    };
    const l0 = (await fs.getDoc(lineRef)).data();
    const product = l0 && await read('products', l0.productId);
    if (product?.trackSerial && !p.serialId) fail('الصنف ده محتاج سيريال. ارفض الطلب واطلبه بالسيريال.');
    check(l0, l0 && await read('stockBalances', balId(l0.warehouseId, l0.productId)), p.serialId ? await read('serialStates', p.serialId) : null);
    if (q.status === 'pending') await decideRequest(id, true);
    const op = newRef('operations'), date = cairoDate();
    await runOp(async (tx) => {
      q = (await tx.get(ref('requests', id))).data();
      if (q.status !== 'approved') fail('الطلب اتنفذ قبل كده');
      const line = (await tx.get(lineRef)).data(), bid = balId(line.warehouseId, line.productId);
      const b = (await tx.get(ref('stockBalances', bid))).data(), st = await readSerial(tx, p.serialId);
      check(line, b, st);
      const m = `${op.id}_0`, iq = line.issuedQty + p.qty;
      tx.update(ref('contracts', p.contractId), { lastIssueOp: op.id });
      const rev = iq === line.qty ? line.netTotal - line.issuedRevenue : fdiv(BigInt(line.netTotal) * BigInt(p.qty), line.qty);
      const cost = p.qty === b.qty ? b.value : fdiv(BigInt(b.value) * BigInt(p.qty), b.qty);
      const meta = { opId: op.id, by: uid, at: now(), date };
      tx.set(op, { type: 'issue', by: uid, at: now(), date, requestId: id, createdBy: q.requestedBy, approvedBy: q.decidedBy, reversalOf: '', target: '', note: '', clientId: p.clientId });
      tx.update(ref('requests', id), { status: 'executed', opId: op.id });
      tx.set(ref('stockMovements', m), move(meta, { sourceType: 'contractLines', balanceId: bid, productId: line.productId, warehouseId: line.warehouseId, serialId: p.serialId, qty: p.qty, delta: -p.qty, valueDelta: -cost, revenue: rev, contractId: p.contractId, lineId: p.lineId }));
      tx.update(ref('stockBalances', bid), { qty: b.qty - p.qty, value: b.value - cost, lastMoveId: m });
      if (p.serialId) serialWrites(tx, meta, m, st, { productId: line.productId, serial: st.serial, status: 'sold', warehouseId: line.warehouseId, contractId: p.contractId });
      tx.update(lineRef, { issuedQty: iq, issuedRevenue: line.issuedRevenue + rev, issuedCost: line.issuedCost + cost, lastMoveId: m });
      tx.set(ref('ledger', op.id), { ...meta, type: 'issue', sourceId: m, lines: [{ dr: '2200', cr: '4000', amt: rev }, { dr: '5000', cr: '1200', amt: cost }] });
    });
  }

  // ===== المشتريات والموردون والمصروفات =====
  // الفترة المقفولة: رسالة واضحة قبل المحاولة (القواعد هي اللي بترفض فعلياً)
  async function assertPeriodOpen() {
    const s = await fs.getDoc(cdoc('settings', 'main'));
    const lock = s.exists() ? (s.data().lockDate || '') : '';
    if (lock && cairoDate() <= lock) throw new OpError(`الفترة مقفولة لحد ${lock}`);
  }
  const runOp = async (fn) => { await assertPeriodOpen(); return fs.runTransaction(db, fn); };
  const opDoc = (type, meta, extra = {}) => ({ type, by: uid, at: meta.at, date: meta.date, requestId: '', createdBy: uid, approvedBy: '', reversalOf: '', target: '', note: '', clientId: '', ...extra });
  const money = (v, what = 'المبلغ') => { if (!Number.isInteger(v) || v < 0) fail(`${what} غير صحيح`); };
  const snapData = async (tx, r) => { const d = await tx.get(r); return d.exists() ? d.data() : null; };
  const cashCheck = (acc, amount) => {
    if (!acc) fail('الخزنة دي لسه ما اتفتحتش. افتحها من شاشة الخزنة.');
    if (acc.balance < amount) fail(`رصيد الخزنة مش كفاية (المتاح ${fmtMoney(acc.balance)})`);
  };
  function cashOut(tx, meta, accountId, acc, amount, sourceType, sourceId) {
    const id = `${meta.opId}_0`;
    tx.set(ref('cashMovements', id), { ...meta, accountId, delta: -amount, sourceType, sourceId });
    tx.update(ref('cashBalances', accountId), { balance: acc.balance - amount, lastMoveId: id });
  }
  // عملية مالية واحدة: build يقرأ ثم يعيد دالة الكتابة
  async function operation(build) {
    const op = newRef('operations'), date = cairoDate();
    await runOp(async (tx) => {
      const meta = { opId: op.id, by: uid, at: now(), date };
      const { type, write, extra } = await build(tx, meta);
      tx.set(op, opDoc(type, meta, extra));
      write();
    });
    return op.id;
  }

  async function addExpense({ name, category, amount, note = '', accountId }, pendingId = '', commission = null) {
    admin(); money(amount);
    if (!amount) fail('المبلغ لازم يكون أكبر من صفر');
    return operation(async (tx, meta) => {
      const acc = await snapData(tx, ref('cashBalances', accountId));
      cashCheck(acc, amount);
      if (pendingId && !await snapData(tx, ref('pendingExpenses', pendingId))) fail('المصروف ده اتسدد قبل كده');
      const cid = commission ? `${commission.month}_${commission.userId}` : '';
      if (cid) {
        const old = await snapData(tx, ref('commissions', cid));
        if (old && !await snapData(tx, ref('reversals', old.opId))) fail('عمولة الشهر ده اتصرفت قبل كده');
      }
      return { type: 'expense', write: () => {
        tx.set(ref('expenses', meta.opId), { ...meta, name, category, amount, accountId, note });
        cashOut(tx, meta, accountId, acc, amount, 'expenses', meta.opId);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'expense', sourceId: meta.opId, lines: [{ dr: '5100', cr: '1000', amt: amount }] });
        if (pendingId) tx.delete(ref('pendingExpenses', pendingId));
        if (cid) tx.set(ref('commissions', cid), { opId: meta.opId, by: meta.by, at: meta.at, date: meta.date, userId: commission.userId, month: commission.month, amount });
      } };
    });
  }
  // مصروف لم يُدفع (أو سجله الموظف): بلا أثر مالي حتى يسدده المدير
  const savePendingExpense = ({ name, category, amount, note = '' }) =>
    fs.setDoc(newRef('pendingExpenses'), { name, category, amount, note, date: cairoDate(), by: uid, createdAt: now() });

  async function paySupplier({ supplierId, amount, accountId, method = 'cash', ref: reference = '', notes = '', allocations = {} }, draftId = '') {
    admin(); money(amount);
    if (!amount) fail('المبلغ لازم يكون أكبر من صفر');
    return operation(async (tx, meta) => {
      const acc = await snapData(tx, ref('cashBalances', accountId));
      cashCheck(acc, amount);
      return { type: 'supplierPayment', write: () => {
        tx.set(ref('supplierPayments', meta.opId), { ...meta, supplierId, amount, accountId, method, ref: reference, notes, allocations });
        cashOut(tx, meta, accountId, acc, amount, 'supplierPayments', meta.opId);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'supplierPayment', sourceId: meta.opId, lines: [{ dr: '2000', cr: '1000', amt: amount }] });
        if (draftId) tx.delete(ref('supplierPaymentDrafts', draftId));
      } };
    });
  }

  // عكس المصروف ودفعة المورد: حركة جديدة بتاريخ النهارده، على نفس الخزنة، والأصلي ما يتلمسش
  async function reverseMoney(col, type, contra, id, reason, backToPending = false) {
    admin();
    const why = String(reason ?? '').trim();
    if (why.length < 3) fail('اكتب سبب العكس (3 حروف على الأقل)');
    if (why.length > 300) fail('سبب العكس طويل (300 حرف كحد أقصى)');
    return operation(async (tx, meta) => {
      const src = await snapData(tx, ref(col, id));
      if (!src || src.opId !== id) fail('الحركة دي قديمة أو مش موجودة وما ينفعش تتعكس من هنا');
      if (await snapData(tx, ref('reversals', id))) fail('الحركة دي اتعكست قبل كده');
      const acc = cashIn(await snapData(tx, ref('cashBalances', src.accountId)));
      return { type, extra: { reversalOf: id }, write: () => {
        tx.set(ref('reversals', id), { ...meta, type: col === 'expenses' ? 'expense' : 'supplierPayment', amount: src.amount, accountId: src.accountId, reason: why });
        cashMove(tx, meta, 0, src.accountId, acc, src.amount, 'reversals', id);
        // المصروف يرجع معلّق (من غير أثر مالي) لو المدير طلب كده
        if (backToPending) tx.set(newRef('pendingExpenses'), { name: src.name, category: src.category, amount: src.amount, note: src.note || '', date: meta.date, by: uid, createdAt: now() });
        tx.set(ref('ledger', meta.opId), { ...meta, type, sourceId: id, lines: [{ dr: '1000', cr: contra, amt: src.amount }] });
      } };
    });
  }
  const reverseExpense = (id, reason, { backToPending = false } = {}) => reverseMoney('expenses', 'expenseReversal', '5100', id, reason, backToPending);
  const reverseSupplierPayment = (id, reason) => reverseMoney('supplierPayments', 'supplierPaymentReversal', '2000', id, reason);

  // عكس تحصيل قسط: آخر تحصيل على العقد الأول، وبالتتابع للأقدم. الدفعة الأصلية ما تتلمسش.
  function reasonOf(reason, what) {
    const why = String(reason ?? '').trim();
    if (why.length < 3) fail(`اكتب سبب ${what} (3 حروف على الأقل)`);
    if (why.length > 300) fail(`سبب ${what} طويل (300 حرف كحد أقصى)`);
    return why;
  }
  async function reverseCollection(id, reason) {
    admin();
    const why = reasonOf(reason, 'العكس');
    return operation(async (tx, meta) => {
      const p = await snapData(tx, ref('payments', id));
      if (!p || p.type !== 'collection' || p.opId !== id) fail('ده مش تحصيل قسط يتعكس من هنا');
      if (await snapData(tx, ref('reversals', id))) fail('التحصيل ده اتعكس قبل كده');
      const k = await snapData(tx, ref('contracts', p.contractId));
      if (k.lastOpId !== id) fail('اعكس الأحدث الأول. ولو حصل مرتجع على العقد بعد التحصيل ده، مينفعش يتعكس');
      const v2 = k.schemaVersion === 2;
      if (v2 && k.status !== 'active') fail('العقد مش مفعّل');
      const i = await snapData(tx, ref('installments', p.installmentId));
      const acc = cashIn(await snapData(tx, ref('cashBalances', p.accountId)));
      cashCheck(acc, p.amount);
      const paid = i.paidAmount - p.appliedAmount, b = k.balance;
      return { type: 'collectionReversal', extra: { reversalOf: id }, write: () => {
        tx.set(ref('reversals', id), { ...meta, type: 'collection', amount: p.amount, accountId: p.accountId, reason: why });
        tx.set(ref('payments', meta.opId), { ...meta, type: 'collectionReversal', reversalOf: id, contractId: p.contractId, installmentId: p.installmentId,
          amount: -p.amount, appliedAmount: -p.appliedAmount, principalPart: -p.principalPart, interestPart: -p.interestPart, finePart: -p.finePart, accountId: p.accountId });
        cashMove(tx, meta, 0, p.accountId, acc, -p.amount, 'reversals', id);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'collectionReversal', sourceId: id, lines: [
          { dr: '1100', cr: '1000', amt: p.appliedAmount }, { dr: '4100', cr: '2210', amt: p.interestPart }, { dr: '4200', cr: '1000', amt: p.finePart }] });
        tx.update(ref('installments', p.installmentId), v2
          ? { paidAmount: paid, paidOn: null, lastOpId: meta.opId }
          : { paidAmount: paid, status: paid ? 'partial' : 'upcoming', paidOn: null, lastOpId: meta.opId });
        tx.update(ref('contracts', p.contractId), v2
          ? { balance: { ...b, principalDue: b.principalDue + p.principalPart, interestDue: b.interestDue + p.interestPart, paidTotal: b.paidTotal - p.appliedAmount, nextIdx: i.number },
              lastOpId: p.prevOpId || '', lastReversalOp: meta.opId }
          : { legacyPaidTotal: k.legacyPaidTotal - p.appliedAmount, lastOpId: p.prevOpId || '', lastReversalOp: meta.opId });
      } };
    });
  }

  // إلغاء عقد: بشرط مفيش صرف بضاعة ولا تحصيل أقساط. المقدم بيرجع، ومفيش أي مستند بيتمسح
  async function cancelContract(id, reason) {
    admin();
    const why = reasonOf(reason, 'الإلغاء');
    const k0 = await read('contracts', id);
    if (k0?.schemaVersion !== 2 || k0.status !== 'active') fail('العقد ده مش عقد مفعّل ينفع يتلغي');
    for (let n = 1; n <= k0.lineCount; n++) {
      const l = (await fs.getDoc(cdoc('contracts', id, 'lines', String(n)))).data();
      if (l?.issuedQty > 0) fail('اتصرف بضاعة على العقد ده، مينفعش يتلغي. استخدم مرتجع المبيعات');
    }
    return operation(async (tx, meta) => {
      const k = await snapData(tx, ref('contracts', id));
      if (k.status !== 'active') fail('العقد اتلغى قبل كده');
      if (k.lastIssueOp) fail('اتصرف بضاعة على العقد ده، مينفعش يتلغي. استخدم مرتجع المبيعات');
      if (k.balance.paidTotal > 0 || k.balance.returnedValue > 0 || k.balance.creditedTotal > 0) fail('العقد عليه تحصيل أو خصم أو مرتجع. اعكس التحصيل الأول');
      const downCash = k.downCash || 0, downAdvance = k.downAdvance || 0;
      const cashAcc = downCash ? (await snapData(tx, ref('payments', k.opId))).accountId : '';
      const advAcc = downAdvance ? (await snapData(tx, ref('advances', k.advanceId))).accountId : '';
      const accountId = cashAcc || advAcc, advanceAccountId = advAcc || accountId;
      const moves = [];
      const first = downCash + (advanceAccountId === accountId ? downAdvance : 0);
      if (first) moves.push([0, accountId, first]);
      if (downAdvance && advanceAccountId !== accountId) moves.push([1, advanceAccountId, downAdvance]);
      const accounts = [];
      for (const [, a, x] of moves) { const acc = cashIn(await snapData(tx, ref('cashBalances', a))); cashCheck(acc, x); accounts.push(acc); }
      return { type: 'contractCancel', extra: { reversalOf: id }, write: () => {
        tx.set(ref('reversals', id), { ...meta, type: 'contract', amount: downCash + downAdvance, accountId, advanceAccountId, downCash, downAdvance, netTotal: k.netTotal, interest: k.interest, reason: why });
        moves.forEach(([n, a, x], j) => cashMove(tx, meta, n, a, accounts[j], -x, 'reversals', id));
        if (downCash) tx.set(ref('payments', meta.opId), { ...meta, type: 'down_refund', reversalOf: k.opId, contractId: id, installmentId: '',
          amount: -downCash, appliedAmount: -downCash, principalPart: -downCash, interestPart: 0, finePart: 0, accountId });
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'contractCancel', sourceId: id, lines: [
          { dr: '2200', cr: '1100', amt: k.netTotal }, { dr: '2210', cr: '1100', amt: k.interest }, { dr: '1100', cr: '1000', amt: downCash + downAdvance }] });
        tx.update(ref('contracts', id), { status: 'cancelled', cancelOpId: meta.opId });
      } };
    });
  }

  // عكس أصل ثابت: يترفض لو اتحسب عليه إهلاك أو فيه دفعات مورد مربوطة بيه
  async function reverseAsset(id, reason) {
    admin();
    const why = reasonOf(reason, 'العكس');
    const a0 = await read('fixedAssets', id);
    if (!a0 || a0.opId !== id) fail('الأصل ده قديم أو مش موجود وما ينفعش يتعكس من هنا');
    if (a0.supplierId && a0.cost > a0.paidNow) {
      const rows = (await fs.getDocs(fs.query(ccol('supplierPayments'), fs.where('supplierId', '==', a0.supplierId)))).docs;
      for (const d of rows) {
        const p = d.data();
        if (await read('reversals', d.id)) continue;
        if (p.allocations?.[id] > 0) fail('فيه دفعة مورد متوزعة على الأصل ده. اعكس الدفعة الأولى');
        if (!Object.keys(p.allocations || {}).length && d.data().date >= a0.date) fail('فيه دفعة للمورد من غير توزيع بعد شراء الأصل، وممكن تكون ليه. اعكسها الأول');
      }
    }
    return operation(async (tx, meta) => {
      const a = await snapData(tx, ref('fixedAssets', id));
      if (await snapData(tx, ref('reversals', id))) fail('الأصل ده اتعكس قبل كده');
      if (meta.date.slice(0, 7) > a.purchaseDate.slice(0, 7)) fail('الأصل اتحسب عليه إهلاك (تاريخ شرائه في شهر سابق)، مينفعش يتعكس');
      const acc = a.paidNow ? cashIn(await snapData(tx, ref('cashBalances', a.accountId))) : null;
      return { type: 'assetReversal', extra: { reversalOf: id }, write: () => {
        tx.set(ref('reversals', id), { ...meta, type: 'asset', amount: a.paidNow, accountId: a.accountId, cost: a.cost, reason: why });
        if (a.paidNow) cashMove(tx, meta, 0, a.accountId, acc, a.paidNow, 'reversals', id);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'assetReversal', sourceId: id, lines: [{ dr: '1000', cr: '1500', amt: a.paidNow }, { dr: '2000', cr: '1500', amt: a.cost - a.paidNow }] });
      } };
    });
  }

  const SUP_CONTACT = ['phone', 'address', 'contact', 'email', 'notes'];
  async function saveSupplier(id, data) {
    if (id) return fs.updateDoc(ref('suppliers', id), isAdmin ? data : Object.fromEntries(SUP_CONTACT.map((k) => [k, data[k] ?? ''])));
    const created = newRef('suppliers');
    await fs.setDoc(created, { ...data, ...(isAdmin ? {} : { branchId: '', active: true }), createdBy: uid, createdAt: now() });
    return created.id;
  }
  const setSupplierActive = (id, active) => { admin(); return fs.updateDoc(ref('suppliers', id), { active }); };

  const DRAFTS = ['purchaseDrafts', 'supplierPaymentDrafts', 'voucherDrafts', 'returnDrafts', 'journalDrafts'];
  const saveDraft = (col, id, data) => {
    if (!DRAFTS.includes(col)) fail('نوع مسودة غير معروف');
    return id ? fs.updateDoc(ref(col, id), { ...data, by: data.by ?? uid }) : fs.setDoc(newRef(col), { ...data, by: uid });
  };
  const dropDraft = (col, id) => { if (![...DRAFTS, 'pendingExpenses'].includes(col)) fail('نوع مسودة غير معروف'); return fs.deleteDoc(ref(col, id)); };

  // فاتورة شراء: رأس ← بنود ← ترحيل بند بند. الصنف المتتبع بند لكل سيريال.
  async function createPurchase({ supplierId, ref: reference = '', notes = '', accountId, lines }, draftId = '') {
    admin();
    if (!lines.length || lines.length > 500) fail('الفاتورة من بند واحد إلى 500 بند');
    const serials = {}, seen = new Set(), cache = {};
    const product = async (p) => (cache[p] ||= await read('products', p) || fail('المنتج مش موجود'));
    let total = 0, paid = 0;
    for (const [i, l] of lines.entries()) {
      money(l.total, 'إجمالي البند'); money(l.paidNow, 'المدفوع');
      if (l.paidNow > l.total) fail('المدفوع أكبر من إجمالي البند');
      if (!Number.isInteger(l.qty) || l.qty < 1) fail('كمية غير صحيحة');
      total += l.total; paid += l.paidNow;
      if ((await product(l.productId)).trackSerial) {
        if (l.qty !== 1 || !l.serial) fail('الصنف المتتبع: بند لكل سيريال');
        const id = serialKey(l.productId, l.serial);
        if (seen.has(id)) fail(`سيريال متكرر: ${l.serial}`);
        seen.add(id);
        const st = await read('serialStates', id);
        if (st && st.status !== 'returned_to_supplier') fail(`السيريال ${l.serial} موجود قبل كده`);
        serials[i + 1] = l.serial;
      }
    }
    if (paid) cashCheck(await read('cashBalances', accountId), paid);
    for (const l of lines) approvedBalance(await read('stockBalances', await ensureBalance(l.warehouseId, l.productId)));
    const head = newRef('purchaseInvoices'), v = head.id;
    await fs.setDoc(head, { supplierId, lineCount: lines.length, total, paidNow: paid, builtLines: 0, builtTotal: 0, builtPaid: 0, postedLines: 0, status: 'draft', createdBy: uid, createdAt: now(), ref: reference, notes, serials });
    let builtTotal = 0, builtPaid = 0;
    for (const [i, l] of lines.entries()) {
      builtTotal += l.total; builtPaid += l.paidNow;
      const b = fs.writeBatch(db);
      b.set(ref('purchases', `${v}_${i + 1}`), { invoiceId: v, supplierId, productId: l.productId, warehouseId: l.warehouseId, qty: l.qty, total: l.total, paidNow: l.paidNow, accountId, status: 'draft' });
      b.update(head, { builtLines: i + 1, builtTotal, builtPaid });
      await b.commit();
    }
    await fs.updateDoc(head, { status: 'ready' });
    if (draftId) await fs.deleteDoc(ref('purchaseDrafts', draftId));
    await postInvoice(v);
    return v;
  }

  // ترحيل البنود المتبقية (يُستخدم أيضاً لاستكمال فاتورة توقفت)
  async function postInvoice(v) {
    admin();
    for (;;) {
      const h0 = await read('purchaseInvoices', v);
      if (!h0 || !['ready', 'posting'].includes(h0.status)) return;
      const k = h0.postedLines + 1, key = `${v}_${k}`, serial = h0.serials?.[k] || '';
      await operation(async (tx, meta) => {
        const h = await snapData(tx, ref('purchaseInvoices', v)), l = await snapData(tx, ref('purchases', key));
        if (h.postedLines !== k - 1 || l?.status !== 'draft') fail('الفاتورة اتغيرت، افتحها تاني');
        const bid = balId(l.warehouseId, l.productId), bal = approvedBalance(await snapData(tx, ref('stockBalances', bid)));
        const serialId = serialKey(l.productId, serial), st = await readSerial(tx, serialId);
        if (st && st.status !== 'returned_to_supplier') fail(`السيريال ${serial} موجود قبل كده`);
        const acc = l.paidNow ? await snapData(tx, ref('cashBalances', l.accountId)) : null;
        if (l.paidNow) cashCheck(acc, l.paidNow);
        return { type: 'purchaseLine', write: () => {
          const m = `${meta.opId}_0`;
          tx.update(ref('purchases', key), { status: 'posted', opId: meta.opId, by: uid, at: meta.at, date: meta.date });
          tx.update(ref('purchaseInvoices', v), { status: k === h.lineCount ? 'posted' : 'posting', postedLines: k, lastLine: key });
          tx.set(ref('stockMovements', m), move(meta, { type: 'in', sourceType: 'purchases', sourceId: key, balanceId: bid, productId: l.productId, warehouseId: l.warehouseId, serialId, qty: l.qty, delta: l.qty, valueDelta: l.total }));
          tx.update(ref('stockBalances', bid), { qty: bal.qty + l.qty, value: bal.value + l.total, lastMoveId: m });
          if (serialId) serialWrites(tx, meta, m, st, { productId: l.productId, serial, status: 'in_stock', warehouseId: l.warehouseId, purchaseLine: key });
          if (l.paidNow) cashOut(tx, meta, l.accountId, acc, l.paidNow, 'purchases', key);
          tx.set(ref('ledger', meta.opId), { ...meta, type: 'purchaseLine', sourceId: key, lines: [{ dr: '1200', cr: '1000', amt: l.paidNow }, { dr: '1200', cr: '2000', amt: l.total - l.paidNow }] });
        } };
      });
    }
  }
  // إغلاق فاتورة متوقفة: المرحَّل يبقى، والباقي لا يُرحَّل
  const closeInvoice = (v, reason) => {
    admin();
    if ((reason || '').trim().length < 10) fail('اكتب سبب من 10 حروف على الأقل');
    return fs.updateDoc(ref('purchaseInvoices', v), { status: 'closedPartial', closedReason: reason.trim() });
  };

  // مرتجع المورد: على بنود الشراء المرحَّلة فقط. lineIds = بنود المورد لنفس الصنف (الأقدم أولاً)
  async function returnPurchase({ supplierId, productId, warehouseId, qty, credit, serials = [], lineIds = [], reason = 'مرتجع مورد' }) {
    admin(); money(credit, 'قيمة المرتجع');
    if (!Number.isInteger(qty) || qty < 1) fail('الكمية لازم تكون رقم صحيح');
    const bal = approvedBalance(await read('stockBalances', balId(warehouseId, productId)));
    if (qty > bal.qty) fail(`الرصيد مش كفاية (المتاح ${bal.qty})`);
    const room = async (key, take) => {
      const l = await read('purchases', key), t = await read('purchaseReturnTotals', key) || { qty: 0, credit: 0 };
      if (l?.status !== 'posted' || l.supplierId !== supplierId || l.productId !== productId) return null;
      const q = Math.min(take, l.qty - t.qty);
      return q > 0 ? { key, qty: q, cap: fdiv(BigInt(l.total) * BigInt(t.qty + q), l.qty) - t.credit } : null;
    };
    const parts = [];
    if (serials.length) {
      if (serials.length !== qty) fail(`لازم تكتب ${qty} سيريال`);
      for (const sn of serials) {
        const serialId = serialKey(productId, sn), st = await read('serialStates', serialId);
        if (st?.status !== 'in_stock' || st.warehouseId !== warehouseId) fail(`السيريال ${sn} مش موجود في المخزن ده`);
        const part = st.purchaseLine && await room(st.purchaseLine, 1);
        if (!part) fail(`السيريال ${sn} مش من فاتورة شراء لنفس المورد`);
        parts.push({ ...part, serialId, serial: sn });
      }
      // سيريالان من نفس البند مستحيل (بند لكل سيريال)
    } else {
      let left = qty;
      for (const key of lineIds) {
        if (!left) break;
        const part = await room(key, left);
        if (part) { parts.push({ ...part, serialId: '', serial: '' }); left -= part.qty; }
      }
      if (left) fail(`المتاح للإرجاع من فواتير المورد ده ${qty - left} فقط`);
    }
    const caps = parts.reduce((s, p) => s + p.cap, 0);
    if (credit > caps) fail(`قيمة المرتجع أكبر من تكلفة الشراء (${fmtMoney(caps)})`);
    let rest = credit;
    for (const p of parts) { p.credit = caps ? fdiv(BigInt(credit) * BigInt(p.cap), caps) : 0; rest -= p.credit; }
    for (const p of parts) { const add = Math.min(rest, p.cap - p.credit); p.credit += add; rest -= add; }

    let done = 0;
    for (const p of parts) {
      try {
        await operation(async (tx, meta) => {
          const bid = balId(warehouseId, productId), b = approvedBalance(await snapData(tx, ref('stockBalances', bid)));
          const prev = await snapData(tx, ref('purchaseReturnTotals', p.key)), st = await readSerial(tx, p.serialId);
          if (p.qty > b.qty) fail(`الرصيد مش كفاية (المتاح ${b.qty})`);
          const cost = p.qty === b.qty ? b.value : fdiv(BigInt(b.value) * BigInt(p.qty), b.qty), c = Math.min(p.credit, cost);
          return { type: 'purchaseReturn', write: () => {
            const m = `${meta.opId}_0`;
            tx.set(ref('purchaseReturns', meta.opId), { ...meta, lineKey: p.key, supplierId, productId, warehouseId, qty: p.qty, credit: p.credit, serialId: p.serialId, reason });
            tx.set(ref('purchaseReturnTotals', p.key), { qty: (prev?.qty || 0) + p.qty, credit: (prev?.credit || 0) + p.credit, lastOpId: meta.opId });
            tx.set(ref('stockMovements', m), move(meta, { sourceType: 'purchaseReturns', sourceId: meta.opId, balanceId: bid, productId, warehouseId, serialId: p.serialId, qty: p.qty, delta: -p.qty, valueDelta: -cost }));
            tx.update(ref('stockBalances', bid), { qty: b.qty - p.qty, value: b.value - cost, lastMoveId: m });
            if (p.serialId) serialWrites(tx, meta, m, st, { productId, serial: p.serial, status: 'returned_to_supplier', warehouseId });
            tx.set(ref('ledger', meta.opId), { ...meta, type: 'purchaseReturn', sourceId: meta.opId, lines: [{ dr: '2000', cr: '1200', amt: c }, { dr: '2000', cr: '5400', amt: p.credit - c }, { dr: '5400', cr: '1200', amt: cost - c }] });
          } };
        });
        done += p.qty;
      } catch (e) {
        if (done) fail(`اترجع ${done} من ${qty} بس. ${e instanceof OpError ? e.message : 'الباقي ما اتسجلش'}`);
        throw e;
      }
    }
  }

  // ===== الخزنة والسندات والأصول والقيود =====
  const cashIn = (acc) => { if (!acc) fail('الخزنة دي لسه ما اتفتحتش. افتحها من شاشة الخزنة.'); return acc; };
  // دلتا موقعة على حساب مفتوح
  function cashMove(tx, meta, i, accountId, acc, delta, sourceType, sourceId) {
    const id = `${meta.opId}_${i}`;
    tx.set(ref('cashMovements', id), { ...meta, accountId, delta, sourceType, sourceId });
    tx.update(ref('cashBalances', accountId), { balance: acc.balance + delta, lastMoveId: id });
  }
  const positive = (v) => { money(v); if (!v) fail('المبلغ لازم يكون أكبر من صفر'); };

  async function transferCash({ from, to, amount, note = '' }) {
    admin(); positive(amount);
    if (from === to) fail('اختار حسابين مختلفين');
    return operation(async (tx, meta) => {
      const a = await snapData(tx, ref('cashBalances', from)), b = cashIn(await snapData(tx, ref('cashBalances', to)));
      cashCheck(a, amount);
      return { type: 'cashTransfer', write: () => {
        tx.set(ref('cashTransfers', meta.opId), { ...meta, from, to, amount, note });
        cashMove(tx, meta, 0, from, a, -amount, 'cashTransfers', meta.opId);
        cashMove(tx, meta, 1, to, b, amount, 'cashTransfers', meta.opId);
      } };
    });
  }

  // سند أو قيد على مورد: سطر في supplierAdjustments في نفس العملية عشان رصيد المورد يتحدث
  const supplierAdjust = (tx, meta, supplierId, amount, source, note) => {
    if (supplierId && amount) tx.set(ref('supplierAdjustments', meta.opId), { opId: meta.opId, supplierId, amount, date: meta.date, source, note: String(note || '').slice(0, 200), by: meta.by, at: meta.at });
  };

  async function voucherOp(data, { reversalOf = '', draftId = '', also = null } = {}) {
    admin(); positive(data.amount);
    const { type, amount, accountId, counterAccount, party = '', reason = '' } = data;
    const supplierId = counterAccount === '2000' ? data.supplierId || '' : '';
    if (counterAccount === '2000' && !supplierId && !reversalOf) fail('اختار المورد');
    if (!VOUCHER_ACCOUNTS.includes(counterAccount)) fail('الحساب المقابل ده مش مسموح في السندات');
    const op = newRef('operations'), date = cairoDate();
    await runOp(async (tx) => {
      const meta = { opId: op.id, by: uid, at: now(), date };
      const acc = cashIn(await snapData(tx, ref('cashBalances', accountId)));
      if (type === 'payment') cashCheck(acc, amount);
      if (reversalOf && await snapData(tx, ref('reversals', reversalOf))) fail('السند ده اتعكس قبل كده');
      tx.set(op, opDoc('voucher', meta, { reversalOf }));
      tx.set(ref('vouchers', op.id), { ...meta, type, amount, accountId, counterAccount, party, reason, reversalOf, ...(supplierId ? { supplierId } : {}), ...(draftId ? { draftId } : {}) });
      supplierAdjust(tx, meta, supplierId, type === 'receipt' ? amount : -amount, 'vouchers', reason || party);
      cashMove(tx, meta, 0, accountId, acc, type === 'receipt' ? amount : -amount, 'vouchers', op.id);
      tx.set(ref('ledger', op.id), { ...meta, type: 'voucher', sourceId: op.id, lines: [type === 'receipt' ? { dr: '1000', cr: counterAccount, amt: amount } : { dr: counterAccount, cr: '1000', amt: amount }] });
      if (reversalOf) tx.set(ref('reversals', reversalOf), { opId: op.id, by: uid, at: now() });
      if (draftId) tx.delete(ref('voucherDrafts', draftId));
      also?.(tx, meta);
    });
    return op.id;
  }
  const addVoucher = (data, draftId = '') => voucherOp(data, { draftId });
  async function reverseVoucher(id, reason = '') {
    admin();
    const why = String(reason).trim();
    if (!why) fail('اكتب سبب العكس');
    const v = await read('vouchers', id);
    if (!v?.counterAccount || !v.opId) fail('السند القديم ما ينفعش يتعكس من هنا. سجل سند جديد بالمبلغ.');
    if (v.reversalOf) fail('القيد العكسي ما يتعكسش');
    return voucherOp({ ...v, type: v.type === 'receipt' ? 'payment' : 'receipt', reason: 'عكس سند #' + id.slice(0, 6).toUpperCase() + ' — ' + why.slice(0, 200) }, { reversalOf: id });
  }

  // ===== المستثمرين: الحركة والسند يتكتبوا مع بعض أو ولا واحد =====
  const saveInvestor = async (id, data) => {
    admin();
    const r = id ? ref('investors', id) : newRef('investors');
    if (id) await fs.updateDoc(r, { ...data, updatedBy: uid, updatedAt: now() });
    else await fs.setDoc(r, { ...data, createdBy: uid, createdAt: now() });
    return r.id;
  };
  // accountId = الخزنة/البنك. من غير accountId الحركة دفترية (رأس مال من قبل، ضم أرباح، خروج من غير صرف)
  async function investorMove({ investorId, type, amount, accountId = '', date = '', note = '', party = '', capitalDelta = 0, retainedDelta = 0, deferredDelta = 0, extra = 0, requestId = '' }) {
    admin(); positive(amount);
    // «+ 0» مهم: ‎-0 بيتحفظ في Firestore رقم عشري، والقواعد بترفضه
    const data = (meta, voucherId) => ({ investorId, type, amount, capitalDelta: capitalDelta + 0, retainedDelta: retainedDelta + 0, deferredDelta: deferredDelta + 0, extra: extra + 0, note: note.trim(), voucherId, accountId: voucherId ? accountId : '', date: date || meta.date, by: uid, at: meta.at });
    if (accountId) {
      const receipt = type === 'deposit';
      return voucherOp({ type: receipt ? 'receipt' : 'payment', amount, accountId, counterAccount: '3000', party, reason: note.trim() || (receipt ? 'إيداع رأس مال' : 'صرف لمستثمر') },
        { also: (tx, meta) => {
          tx.set(ref('investorMoves', meta.opId), data(meta, meta.opId));
          if (requestId) tx.update(ref('investorRequests', requestId), { status: 'paid', moveId: meta.opId, by: uid, at: meta.at });
        } });
    }
    if (!['opening', 'reinvest'].includes(type)) fail('اختار الخزنة أو البنك');
    const r = newRef('investorMoves');
    await fs.setDoc(r, data({ date: cairoDate(), at: now() }, ''));
    return r.id;
  }
  // طلب سحب أو خروج مستني ميعاده: مفيش فلوس بتتحرك لحد الصرف
  const requestInvestor = async ({ investorId, type, amount = 0, dueDate }) => {
    admin(); if (type !== 'exit') positive(amount);
    const r = newRef('investorRequests');
    await fs.setDoc(r, { investorId, type, amount, requestDate: cairoDate(), dueDate, status: 'pending', moveId: '', by: uid, at: now() });
    return r.id;
  };
  const cancelInvestorRequest = (id) => { admin(); return fs.updateDoc(ref('investorRequests', id), { status: 'cancelled', moveId: '', by: uid, at: now() }); };
  const saveInvestorProof = (moveId, data) => {
    admin();
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 500000) fail('الصورة كبيرة أو صيغتها مش مدعومة');
    return fs.setDoc(ref('investorProofs', moveId), { data, by: uid, at: now() });
  };
  // زيارة المندوب. المعرف من الجهاز عشان إعادة الرفع ما تكررهاش
  const addVisit = (id, v) => fs.setDoc(ref('visits', id), { reason: '', ...v, by: uid, at: now() });
  // «اتبعت»: معناها إن زرار الواتساب اتداس، مش إن الرسالة وصلت
  const addReminder = (clientId, kind) => fs.setDoc(newRef('reminders'), { clientId, kind, date: cairoDate(), madeAt: new Date().toISOString(), by: uid, byName: session.name || '', at: now() });
  async function closeInvestorMonth(month, data) {
    admin();
    if (month >= cairoDate().slice(0, 7)) fail('الشهر لسه ما خلصش');
    return fs.runTransaction(db, async (tx) => {
      const r = ref('investorMonths', month);
      if ((await tx.get(r)).exists()) fail('الشهر ده متقفل قبل كده');
      tx.set(r, { month, ...data, closedOn: cairoDate(), by: uid, at: now() });
    });
  }

  async function addAsset({ name, cost, usefulYears, salvage, purchaseDate }, { supplierId = '', accountId, paidNow }) {
    admin(); positive(cost); money(paidNow, 'المدفوع');
    if (paidNow > cost) fail('المدفوع أكبر من التكلفة');
    if (!supplierId && paidNow !== cost) fail('اختار المورد عشان تسجل آجل');
    return operation(async (tx, meta) => {
      const acc = paidNow ? await snapData(tx, ref('cashBalances', accountId)) : null;
      if (paidNow) cashCheck(acc, paidNow);
      return { type: 'asset', write: () => {
        tx.set(ref('fixedAssets', meta.opId), { ...meta, name, cost, usefulYears, salvage, purchaseDate, supplierId, accountId: paidNow ? accountId : '', paidNow });
        if (paidNow) cashMove(tx, meta, 0, accountId, acc, -paidNow, 'fixedAssets', meta.opId);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'asset', sourceId: meta.opId, lines: [{ dr: '1500', cr: '1000', amt: paidNow }, { dr: '1500', cr: '2000', amt: cost - paidNow }] });
      } };
    });
  }

  // بيع أو استغناء: مرة واحدة لكل أصل، والإهلاك بيقف من يومها
  async function disposeAsset(id, { price, accountId = '', reason }) {
    admin(); money(price, 'سعر البيع');
    const why = reasonOf(reason, 'البيع أو الاستغناء');
    return operation(async (tx, meta) => {
      const a = await snapData(tx, ref('fixedAssets', id));
      if (!a) fail('الأصل ده مش موجود');
      if (await snapData(tx, ref('reversals', id))) fail('شراء الأصل ده اتعكس');
      if (await snapData(tx, ref('assetDisposals', id))) fail('الأصل ده خرج من قبل كده');
      const accumulated = accumulatedDepreciation(a, meta.date).accumulated, net = a.cost - accumulated;
      const acc = price ? cashIn(await snapData(tx, ref('cashBalances', accountId))) : null;
      return { type: 'assetDisposal', write: () => {
        tx.set(ref('assetDisposals', id), { ...meta, cost: a.cost, price, accumulated, accountId: price ? accountId : '', reason: why });
        if (price) cashMove(tx, meta, 0, accountId, acc, price, 'assetDisposals', id);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'assetDisposal', sourceId: id, lines: [{ dr: '1000', cr: '1500', amt: Math.min(price, net) }, { dr: '1550', cr: '1500', amt: accumulated },
          { dr: '5200', cr: '1500', amt: Math.max(0, net - price) }, { dr: '1000', cr: '4300', amt: Math.max(0, price - net) }] });
      } };
    });
  }
  const renameAsset = (id, name) => {
    admin();
    const v = String(name || '').trim();
    if (v.length < 2 || v.length > 100) fail('اكتب اسم الأصل');
    return fs.updateDoc(ref('fixedAssets', id), { name: v });
  };

  async function addJournal({ debit, credit, amount, lines, note = '', draftId = '', supplierId = '' }) {
    admin();
    if (!lines) { positive(amount); lines = [{ account: debit, debit: amount, credit: 0 }, { account: credit, debit: 0, credit: amount }]; }
    if (lines.length < 2 || lines.length > 6) fail('القيد من سطرين لستة');
    for (const l of lines) {
      if (!JOURNAL_ACCOUNTS.includes(l.account)) fail('حساب الخزينة والعملاء والمخزون بيتحركوا من العمليات بس');
      money(l.debit); money(l.credit);
      if (!l.debit === !l.credit) fail('كل سطر ليه مبلغ مدين أو دائن');
    }
    const dr = lines.reduce((t, l) => t + l.debit, 0);
    if (dr !== lines.reduce((t, l) => t + l.credit, 0)) fail('القيد مش متوازن');
    positive(dr);
    if (new Set(lines.map((l) => l.account)).size !== lines.length) fail('اختار حسابات مختلفة');
    const owed = lines.filter((l) => l.account === '2000').reduce((t, l) => t + l.credit - l.debit, 0);
    if (owed && !supplierId) fail('اختار المورد');
    const supplier = owed ? supplierId : '';
    return operation(async (tx, meta) => ({ type: 'journal', write: () => {
      tx.set(ref('journalEntries', meta.opId), { schema: 2, ...meta, lines: lines.map(({ account, debit, credit }) => ({ account, debit, credit })), reversalOf: '', note: String(note).trim().slice(0, 200), ...(supplier ? { supplierId: supplier } : {}) });
      supplierAdjust(tx, meta, supplier, owed, 'journalEntries', note);
      if (draftId) tx.delete(ref('journalDrafts', draftId));
    } }));
  }

  // ===== مرتجع المبيعات =====
  async function returnSale({ contractId, lineId, qty, serials = [], accountId, reason = 'مرتجع مبيعات' }) {
    admin();
    if (!Number.isInteger(qty) || qty < 1) fail('الكمية لازم تكون رقم صحيح');
    const lineRef = cdoc('contracts', contractId, 'lines', lineId);
    const k0 = await read('contracts', contractId), l0 = (await fs.getDoc(lineRef)).data();
    if (k0?.schemaVersion !== 2) fail('العقود القديمة للتحصيل فقط');
    if (k0.status !== 'active') fail('العقد مش مفعّل');
    if (!l0) fail('البند مش موجود');
    if (qty > l0.issuedQty - l0.returnedQty) fail(`المتاح للإرجاع من البند ${l0.issuedQty - l0.returnedQty}`);
    const tracked = (await read('products', l0.productId))?.trackSerial;
    if (tracked && serials.length !== qty) fail(`لازم تكتب ${qty} سيريال`);
    if (!tracked && serials.length) fail('الصنف ده مش بيتتبع بالسيريال');
    const bid = balId(l0.warehouseId, l0.productId);
    approvedBalance(await read('stockBalances', bid));
    cashIn(await read('cashBalances', accountId));
    // فحص كل السيريالات قبل أول عملية
    for (const sn of serials) {
      const st = await read('serialStates', serialKey(l0.productId, sn));
      if (st?.status !== 'sold' || st.contractId !== contractId) fail(`السيريال ${sn} مش متباع في العقد ده`);
    }
    const parts = tracked ? serials.map((sn) => ({ qty: 1, serial: sn })) : [{ qty, serial: '' }];
    let done = 0;
    for (const p of parts) {
      try {
        await operation(async (tx, meta) => {
          const k = await snapData(tx, ref('contracts', contractId)), line = await snapData(tx, lineRef);
          const b = approvedBalance(await snapData(tx, ref('stockBalances', bid)));
          const serialId = serialKey(line.productId, p.serial), st = await readSerial(tx, serialId);
          if (p.qty > line.issuedQty - line.returnedQty) fail('البند اترجع قبل كده');
          if (serialId && (st?.status !== 'sold' || st.contractId !== contractId)) fail(`السيريال ${p.serial} مش متباع في العقد ده`);
          const x = saleReturnMath(k, line, p.qty);
          const acc = cashIn(await snapData(tx, ref('cashBalances', accountId)));
          if (x.refund) cashCheck(acc, x.refund);
          return { type: 'salesReturn', write: () => {
            const m = `${meta.opId}_0`, bal = k.balance;
            tx.set(ref('salesReturns', meta.opId), { ...meta, contractId, lineId, productId: line.productId, warehouseId: line.warehouseId, qty: p.qty, value: x.value, principalSettled: x.principal, interestSettled: x.interest, cashRefund: x.refund, interestCancelled: x.cancelled, cost: x.cost, accountId, serialId, reason });
            tx.set(ref('stockMovements', m), move(meta, { type: 'in', sourceType: 'salesReturns', sourceId: meta.opId, balanceId: bid, productId: line.productId, warehouseId: line.warehouseId, serialId, qty: p.qty, delta: p.qty, valueDelta: x.cost, contractId, lineId }));
            tx.update(ref('stockBalances', bid), { qty: b.qty + p.qty, value: b.value + x.cost, lastMoveId: m });
            if (serialId) serialWrites(tx, meta, m, st, { productId: line.productId, serial: p.serial, status: 'in_stock', warehouseId: line.warehouseId });
            tx.update(lineRef, { returnedQty: x.returnedQty, returnedValue: line.returnedValue + x.value, returnedCost: line.returnedCost + x.cost, lastReturnId: meta.opId });
            tx.update(ref('contracts', contractId), { balance: { ...bal, principalDue: bal.principalDue - x.principal, interestDue: bal.interestDue - x.cancelled - x.interest, creditedTotal: bal.creditedTotal + x.principal + x.cancelled + x.interest, returnedValue: bal.returnedValue + x.value }, lastOpId: meta.opId });
            if (x.refund) cashMove(tx, meta, 0, accountId, acc, -x.refund, 'salesReturns', meta.opId);
            tx.set(ref('ledger', meta.opId), { ...meta, type: 'salesReturn', sourceId: meta.opId, lines: [{ dr: '4050', cr: '1100', amt: x.principal }, { dr: '4050', cr: '1100', amt: x.interest }, { dr: '2210', cr: '4100', amt: x.interest }, { dr: '4050', cr: '1000', amt: x.refund }, { dr: '2210', cr: '1100', amt: x.cancelled }, { dr: '1200', cr: '5000', amt: x.cost }] });
          } };
        });
        done += p.qty;
      } catch (e) {
        if (done) fail(`اترجع ${done} من ${qty} بس. ${e instanceof OpError ? e.message : 'الباقي ما اتسجلش'}`);
        throw e;
      }
    }
  }

  // ===== أدوات العقد (للمدير) =====
  const why = (reason) => { const r = String(reason || '').trim(); if (r.length < 3) fail('اكتب السبب'); return r.slice(0, 300); };
  const liveContract = (k) => { if (!k) fail('العقد مش موجود'); if (k.schemaVersion !== 2) fail('العقود القديمة للتحصيل فقط'); if (k.status !== 'active') fail('العقد مش مفعّل'); return k; };

  // خصم سداد مبكر من الفوايد المتبقية. مفيش فلوس بتتحرك: المطلوب بيقل من آخر الأقساط
  async function settleDiscount(contractId, amount, reason) {
    admin();
    const r = why(reason);
    if (!Number.isInteger(amount) || amount <= 0) fail('اكتب مبلغ الخصم');
    return operation(async (tx, meta) => {
      const k = liveContract(await snapData(tx, ref('contracts', contractId))), b = k.balance;
      if (b.principalDue <= 0) fail('العقد متبقيش عليه أصل');
      if (amount > b.interestDue) fail(`أقصى خصم هو الفوايد المتبقية (${fmtMoney(b.interestDue)})`);
      return { type: 'earlyDiscount', write: () => {
        tx.set(ref('discounts', meta.opId), { ...meta, contractId, amount, reason: r });
        tx.update(ref('contracts', contractId), { balance: { ...b, interestDue: b.interestDue - amount, creditedTotal: b.creditedTotal + amount }, lastOpId: meta.opId });
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'earlyDiscount', sourceId: meta.opId, lines: [{ dr: '2210', cr: '1100', amt: amount }] });
      } };
    });
  }

  // تأجيل القسط الحالي وكل اللي بعده بعدد شهور. المبالغ مبتتغيرش، والمواعيد القديمة بتتحفظ في السجل
  async function postponeInstallments(contractId, months, reason) {
    admin();
    const r = why(reason);
    if (!Number.isInteger(months) || months < 1 || months > 12) fail('عدد الشهور من 1 لـ 12');
    const k0 = liveContract(await read('contracts', contractId));
    return operation(async (tx, meta) => {
      const k = liveContract(await snapData(tx, ref('contracts', contractId)));
      const open = [];
      for (let n = k.balance.nextIdx; n <= k0.installmentCount; n++) {
        const i = await snapData(tx, ref('installments', `${contractId}_${n}`));
        if (i && (i.paidAmount || 0) < i.amount) open.push(i);
      }
      if (!open.length) fail('مفيش أقساط مفتوحة');
      const changes = open.map((i) => ({ number: i.number, from: i.dueDate, to: shiftMonths(i.dueDate, months) }));
      return { type: 'reschedule', write: () => {
        tx.set(ref('reschedules', meta.opId), { ...meta, contractId, months, fromNumber: changes[0].number, changes, reason: r });
        for (const c of changes) tx.update(ref('installments', `${contractId}_${c.number}`), { dueDate: c.to, rescheduleOp: meta.opId });
      } };
    });
  }

  // ترحيل قسط لآخر الجدول: العميل يعدي ميعاده، وهو وكل اللي بعده ياخدوا ميعاد اللي بعدهم، والأخير ياخد ميعاد جديد
  async function moveToEnd(contractId, number, reason) {
    admin();
    const r = why(reason);
    const k0 = liveContract(await read('contracts', contractId));
    if (!Number.isInteger(number) || number < k0.balance.nextIdx || number > k0.installmentCount) fail('اختار قسط لسه ما اتدفعش');
    return operation(async (tx, meta) => {
      const k = liveContract(await snapData(tx, ref('contracts', contractId)));
      const open = [];
      for (let n = number; n <= k0.installmentCount; n++) {
        const i = await snapData(tx, ref('installments', `${contractId}_${n}`));
        if (i && (i.paidAmount || 0) < i.amount) open.push(i);
      }
      if (open.length < 2 || open[0].number !== number) fail('القسط ده آخر الجدول أو اتدفع خلاص');
      const last = open.at(-1).dueDate;
      const changes = open.map((i, x) => ({ number: i.number, from: i.dueDate, to: open[x + 1]?.dueDate || nextDue(last, k.terms?.frequency || 'monthly') }));
      return { type: 'reschedule', write: () => {
        tx.set(ref('reschedules', meta.opId), { ...meta, contractId, months: 1, fromNumber: number, changes, reason: r });
        for (const c of changes) tx.update(ref('installments', `${contractId}_${c.number}`), { dueDate: c.to, rescheduleOp: meta.opId });
      } };
    });
  }

  // إعادة توزيع المتبقي من القسط الحالي: نفس المجموع، وممكن عدد أقساط أقل أو أكتر (لحد 12)
  async function redistributeInstallments(contractId, amounts, reason) {
    admin();
    const r = why(reason);
    if (!Array.isArray(amounts) || amounts.length < 1 || amounts.length > 12) fail('عدد الأقساط من 1 لـ 12');
    if (amounts.some((a) => !Number.isInteger(a) || a <= 0)) fail('كل قسط لازم يكون أكبر من صفر');
    return operation(async (tx, meta) => {
      const k = liveContract(await snapData(tx, ref('contracts', contractId))), b = k.balance;
      if (b.creditedTotal > 0) fail('العقد عليه خصم أو مرتجع، فمبالغ الأقساط مبتتغيرش');
      const from = b.nextIdx, m = amounts.length, list = [];
      // الأقساط المفتوحة الحالية (الصفرية في الآخر خانات فاضية ممكن تتملا تاني)
      for (let n = from; n <= k.installmentCount && list.length < 13; n++) list.push(await snapData(tx, ref('installments', `${contractId}_${n}`)));
      const open = list.filter((i) => i.amount > 0).length, all = list.length < 13;
      if (m !== open && !all) fail('تغيير العدد متاح لما الأقساط المتبقية تبقى 12 أو أقل');
      if (m < 2 && open < 2) fail('مفيش حاجة تتغير');
      const touched = all ? list : list.slice(0, m);
      const total = touched.reduce((s, i) => s + i.amount, 0), sum = amounts.reduce((s, a) => s + a, 0);
      if (sum !== total) fail(`مجموع الأقساط لازم يفضل ${fmtMoney(total)}`);
      if (amounts[0] <= (touched[0].paidAmount || 0)) fail('القسط الحالي لازم يكون أكبر من المدفوع منه');
      const count = Math.max(touched.length, m), to = from + count - 1;
      const freq = k.terms?.frequency || 'monthly';
      let end = touched[0].cumEnd - touched[0].amount, date = '';
      const changes = [], writes = [];
      for (let x = 0; x < count; x++) {
        const i = touched[x], n = from + x, amount = amounts[x] || 0;
        end += amount;
        // القسط اللي ما اتغيرش ما يتكتبش (أقل كتابة = قواعد أخف)
        if (i && i.amount === amount && i.cumEnd === end) { date = i.dueDate; continue; }
        changes.push({ number: n, from: i?.amount || 0, to: amount });
        if (i) {
          const patch = { amount, cumEnd: end, rescheduleOp: meta.opId };
          // خانة فاضية بترجع تتملا: ميعادها لازم ييجي بعد اللي قبلها
          if (i.amount === 0 && amount && i.dueDate <= date) patch.dueDate = nextDue(date, freq);
          date = patch.dueDate || i.dueDate;
          writes.push(['update', n, patch]);
        } else {
          date = nextDue(date, freq);
          writes.push(['set', n, { contractId, number: n, amount, dueDate: date, cumEnd: end, paidAmount: 0, paidOn: null, rescheduleOp: meta.opId }]);
        }
      }
      if (changes.length < 2) fail('مفيش حاجة تتغير');
      return { type: 'reschedule', write: () => {
        tx.set(ref('reschedules', meta.opId), { ...meta, contractId, kind: 'amounts', fromNumber: changes[0].number, toNumber: changes.at(-1).number, changes, reason: r });
        for (const [how, n, data] of writes) tx[how](ref('installments', `${contractId}_${n}`), data);
        if (to > k.installmentCount) tx.update(ref('contracts', contractId), { installmentCount: to, lastReschedOp: meta.opId });
      } };
    });
  }

  // ترحيل الناقص: القسط الحالي المدفوع جزئياً يقفل، وباقيه يتضاف على اللي بعده
  async function rolloverShortfall(contractId, reason) {
    admin();
    const r = why(reason);
    return operation(async (tx, meta) => {
      const k = liveContract(await snapData(tx, ref('contracts', contractId))), b = k.balance;
      if (b.creditedTotal > 0) fail('العقد عليه خصم أو مرتجع، فمبالغ الأقساط مبتتغيرش');
      const n = b.nextIdx;
      const cur = await snapData(tx, ref('installments', `${contractId}_${n}`));
      const next = await snapData(tx, ref('installments', `${contractId}_${n + 1}`));
      const paid = cur?.paidAmount || 0, rest = (cur?.amount || 0) - paid;
      if (!paid || rest <= 0) fail('القسط الحالي مش مدفوع جزئياً');
      if (!next || !next.amount) fail('مفيش قسط بعده يترحل عليه');
      const changes = [{ number: n, from: cur.amount, to: paid }, { number: n + 1, from: next.amount, to: next.amount + rest }];
      return { type: 'reschedule', write: () => {
        tx.set(ref('reschedules', meta.opId), { ...meta, contractId, kind: 'rollover', fromNumber: n, toNumber: n + 1, changes, reason: r });
        tx.update(ref('installments', `${contractId}_${n}`), { amount: paid, cumEnd: cur.cumEnd - rest, paidOn: meta.date, rescheduleOp: meta.opId });
        tx.update(ref('installments', `${contractId}_${n + 1}`), { amount: next.amount + rest, rescheduleOp: meta.opId });
        tx.update(ref('contracts', contractId), { balance: { ...b, nextIdx: n + 1 }, lastReschedOp: meta.opId });
      } };
    });
  }

  // ===== رابط حساب العميل (للمدير) =====
  // رابط العميل شغال لحد ما يخلص كل أقساطه أو المدير يوقفه
  const shareEnd = () => new Date(Date.now() + 3650 * 86400000);
  async function shareClient({ clientId, company, name, rows, token = '' }) {
    admin();
    if (shareDone(rows)) fail('العميل خلص كل أقساطه، مفيش حاجة يتابعها');
    const bytes = crypto.getRandomValues(new Uint8Array(32)), abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const id = token || Array.from(bytes, (x) => abc[x % abc.length]).join('');
    await fs.setDoc(ref('shares', id), { clientId, company, name, rows: rows.slice(0, 500), createdBy: uid, createdAt: now(), updatedAt: now(), expiresAt: shareEnd(), done: false });
    return id;
  }
  // بعد أي حركة على أقساط العميل: نحدّث رابطه لو عنده واحد. الموظف بيحدّث رابط عميله بس.
  async function refreshShare(clientId) {
    const links = await list('shares', ['clientId', clientId]);
    if (!links.length) return;
    const contracts = await list('contracts', ['clientId', clientId]);
    const installments = (await Promise.all(contracts.map((k) => list('installments', ['contractId', k.id])))).flat();
    const rows = shareRows(contracts, installments), done = shareDone(rows);
    const name = isAdmin ? (await read('clients', clientId))?.name : null;
    for (const l of links) {
      const ended = l.done === true;
      // الرابط اللي خلص بيرجع يشتغل لو المدير عكس تحصيل. الموظف مبيرجعش رابط منتهي
      if (!isAdmin && ended) continue;
      await fs.updateDoc(ref('shares', l.id), { rows, updatedAt: now(), done,
        ...(done && !ended ? { expiresAt: now() } : {}), ...(!done && ended ? { expiresAt: shareEnd() } : {}), ...(name ? { name } : {}) });
    }
  }
  const unshareClient = (token) => { admin(); return fs.deleteDoc(ref('shares', token)); };
  const addAttachment = async (clientId, label, data) => {
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 500000) fail('الصورة كبيرة أو صيغتها مش مدعومة');
    await mineOnly(clientId);
    await fs.setDoc(newRef('attachments'), { clientId, label: String(label).slice(0, 80), data, by: uid, at: now() });
  };
  const dropAttachment = (id) => { admin(); return fs.deleteDoc(ref('attachments', id)); };

  // ===== البيع الكاش (للمدير) =====
  // كل سطر عملية كاملة: فلوس ومخزون وقيد مع بعض. السيريال سطر لكل جهاز.
  // المخزن متجمد (جرد): لا بيع كاش ولا مرتجع، حتى للمدير
  const stockOpen = async () => { if ((await read('settings', 'main'))?.stockFrozen) fail('حركات المخزون متوقفة مؤقتاً من الإعدادات'); };

  async function createCashSale({ items, accountId, customerName = '', phone = '' }) {
    admin();
    await stockOpen();
    if (!items?.length || items.length > 30) fail('الفاتورة من سطر واحد إلى 30 سطر');
    const lines = items.map((x) => ({ productId: x.productId, warehouseId: x.warehouseId, qty: x.qty, price: x.price, serial: String(x.serial ?? '').trim() }));
    const need = new Map(), seen = new Set();
    cashIn(await read('cashBalances', accountId));
    // فحص الفاتورة كلها قبل أول سطر
    for (const l of lines) {
      if (!Number.isInteger(l.qty) || l.qty < 1) fail('الكمية لازم تكون رقم صحيح');
      positive(l.price);
      const product = await read('products', l.productId);
      if (!product || product.active === false) fail('الصنف مش موجود أو موقوف');
      if (product.trackSerial && (!l.serial || l.qty !== 1)) fail(`«${product.name}» بيتباع بالسيريال: سطر لكل جهاز`);
      if (!product.trackSerial && l.serial) fail(`«${product.name}» مش بيتتبع بالسيريال`);
      const bid = balId(l.warehouseId, l.productId), bal = approvedBalance(await read('stockBalances', bid));
      need.set(bid, (need.get(bid) || 0) + l.qty);
      if (need.get(bid) > bal.qty) fail(`رصيد «${product.name}» مش كفاية (المتاح ${bal.qty})`);
      if (l.serial) {
        const key = serialKey(l.productId, l.serial), st = await read('serialStates', key);
        if (seen.has(key)) fail(`السيريال ${l.serial} متكرر في الفاتورة`);
        seen.add(key);
        if (st?.status !== 'in_stock' || st.warehouseId !== l.warehouseId) fail(`السيريال ${l.serial} مش موجود في المخزن ده`);
      }
    }
    const invoiceId = newRef('cashSales').id;
    let done = 0;
    for (const l of lines) {
      try {
        await operation(async (tx, meta) => {
          const bid = balId(l.warehouseId, l.productId), serialId = serialKey(l.productId, l.serial);
          const b = approvedBalance(await snapData(tx, ref('stockBalances', bid))), st = await readSerial(tx, serialId);
          const acc = cashIn(await snapData(tx, ref('cashBalances', accountId)));
          if (l.qty > b.qty) fail(`الرصيد مش كفاية (المتاح ${b.qty})`);
          if (serialId && st?.status !== 'in_stock') fail(`السيريال ${l.serial} مش متاح`);
          const amount = l.qty * l.price, cost = l.qty === b.qty ? b.value : fdiv(BigInt(b.value) * BigInt(l.qty), b.qty);
          money(amount);
          return { type: 'cashSale', write: () => {
            const m = `${meta.opId}_0`;
            tx.set(ref('cashSales', meta.opId), { ...meta, kind: 'sale', invoiceId, lineNo: done + 1, customerName, phone, productId: l.productId, warehouseId: l.warehouseId, serialId,
              qty: l.qty, amount, cost, accountId, note: '', returnOf: '', returnedQty: 0, returnedAmount: 0, returnedCost: 0, lastReturnOp: '' });
            tx.set(ref('stockMovements', m), move(meta, { sourceType: 'cashSales', sourceId: meta.opId, balanceId: bid, productId: l.productId, warehouseId: l.warehouseId, serialId, qty: l.qty, delta: -l.qty, valueDelta: -cost }));
            tx.update(ref('stockBalances', bid), { qty: b.qty - l.qty, value: b.value - cost, lastMoveId: m });
            if (serialId) serialWrites(tx, meta, m, st, { productId: l.productId, serial: l.serial, status: 'sold', warehouseId: l.warehouseId });
            cashMove(tx, meta, 0, accountId, acc, amount, 'cashSales', meta.opId);
            tx.set(ref('ledger', meta.opId), { ...meta, type: 'cashSale', sourceId: meta.opId, lines: [{ dr: '1000', cr: '4000', amt: amount }, { dr: '5000', cr: '1200', amt: cost }] });
          } };
        });
        done++;
      } catch (e) {
        if (done) fail(`اتسجل ${done} سطر من ${lines.length} بس. ${e instanceof OpError ? e.message : 'الباقي ما اتسجلش'}`);
        throw e;
      }
    }
    return invoiceId;
  }

  // مرتجع من سطر بيع كاش: الفلوس من نفس الحساب، والبضاعة ترجع نفس المخزن بتكلفتها
  async function returnCashSale(id, qty, reason) {
    admin();
    await stockOpen();
    const why = String(reason ?? '').trim();
    if (why.length < 3 || why.length > 300) fail('اكتب سبب المرتجع (3 حروف على الأقل)');
    if (!Number.isInteger(qty) || qty < 1) fail('الكمية لازم تكون رقم صحيح');
    return operation(async (tx, meta) => {
      const s = await snapData(tx, ref('cashSales', id));
      if (s?.kind !== 'sale') fail('فاتورة البيع مش موجودة');
      const left = s.qty - s.returnedQty;
      if (qty > left) fail(left ? `المتاح للإرجاع ${left}` : 'السطر ده اترجع كله');
      const part = (total, done) => (qty === left ? total - done : fdiv(BigInt(total - done) * BigInt(qty), left));
      const amount = part(s.amount, s.returnedAmount), cost = part(s.cost, s.returnedCost);
      const bid = balId(s.warehouseId, s.productId), b = approvedBalance(await snapData(tx, ref('stockBalances', bid)));
      const st = await readSerial(tx, s.serialId);
      if (s.serialId && st?.status !== 'sold') fail('السيريال مش متسجل متباع');
      const acc = cashIn(await snapData(tx, ref('cashBalances', s.accountId)));
      cashCheck(acc, amount);
      return { type: 'cashSaleReturn', write: () => {
        const m = `${meta.opId}_0`;
        tx.set(ref('cashSales', meta.opId), { ...meta, kind: 'return', invoiceId: s.invoiceId, lineNo: s.lineNo, customerName: s.customerName, phone: s.phone, productId: s.productId, warehouseId: s.warehouseId, serialId: s.serialId,
          qty, amount, cost, accountId: s.accountId, note: why, returnOf: id, returnedQty: 0, returnedAmount: 0, returnedCost: 0, lastReturnOp: '' });
        tx.update(ref('cashSales', id), { returnedQty: s.returnedQty + qty, returnedAmount: s.returnedAmount + amount, returnedCost: s.returnedCost + cost, lastReturnOp: meta.opId });
        tx.set(ref('stockMovements', m), move(meta, { type: 'in', sourceType: 'cashSales', sourceId: meta.opId, balanceId: bid, productId: s.productId, warehouseId: s.warehouseId, serialId: s.serialId, qty, delta: qty, valueDelta: cost }));
        tx.update(ref('stockBalances', bid), { qty: b.qty + qty, value: b.value + cost, lastMoveId: m });
        if (s.serialId) serialWrites(tx, meta, m, st, { productId: s.productId, serial: st.serial, status: 'in_stock', warehouseId: s.warehouseId });
        cashMove(tx, meta, 0, s.accountId, acc, -amount, 'cashSales', meta.opId);
        tx.set(ref('ledger', meta.opId), { ...meta, type: 'cashSaleReturn', sourceId: meta.opId, lines: [{ dr: '4050', cr: '1000', amt: amount }, { dr: '1200', cr: '5000', amt: cost }] });
      } };
    });
  }

  // ===== بيانات أساسية وإعدادات =====
  const MASTERS = ['cashAccounts', 'branches', 'reps', 'partners'];
  const addMaster = async (col, data) => {
    if (!MASTERS.includes(col)) fail('نوع بيانات غير معروف');
    admin();
    const r = newRef(col), body = { ...data, createdBy: uid, createdAt: now() };
    if (col !== 'branches') { await fs.setDoc(r, body); return r.id; }
    await seatGuard('branches');
    const b = fs.writeBatch(db);
    b.set(r, body);
    seatW(b, 'branches', r.id, 1);
    await b.commit();
    return r.id;
  };
  // قفل وفتح الشهور: المبدئي المدير يفتحه بسبب، والنهائي مبيتفتحش. كل حركة بتتسجل في periodLog
  async function changeLock(action, month, kind, reason) {
    admin();
    if (!/^\d{4}-\d{2}$/.test(month)) fail('الشهر غير صحيح');
    const log = newRef('periodLog'), today = cairoDate();
    await fs.runTransaction(db, async (tx) => {
      const s = await tx.get(ref('settings', 'main')), cur = s.exists() ? s.data() : {};
      const was = cur.lockDate || '', hard = cur.hardLockDate || '';
      let to = monthEnd(month), nextHard = hard;
      if (action === 'lock') {
        if (to > maxLockDate(today)) fail('الشهر الحالي واللي جاي مش بيتقفلوا');
        if (to <= was) fail('الشهر ده مقفول فعلاً');
        if (kind === 'hard') nextHard = to;
      } else {
        if (to > was) fail('الشهر ده مش مقفول');
        const before = maxLockDate(month + '-01');
        if (before < hard) fail('الشهر ده مقفول قفل نهائي');
        to = before;
      }
      tx.set(ref('settings', 'main'), { ...cur, lockDate: to, hardLockDate: nextHard, lockLog: log.id, updatedBy: uid, updatedAt: now() });
      tx.set(log, { action, kind: action === 'lock' ? kind : '', month, from: was, to, reason, by: uid, at: now() });
    });
  }
  const lockPeriod = (month, kind) => changeLock('lock', month, kind === 'hard' ? 'hard' : 'soft', '');
  const reopenPeriod = (month, reason) => {
    const why = String(reason || '').trim();
    if (why.length < 3) fail('اكتب سبب إعادة الفتح');
    return changeLock('reopen', month, '', why.slice(0, 200));
  };
  // ===== مطلوب للعملاء =====
  // طلب الزبون لصنف مش متوفر. مفيش أي أثر محاسبي هنا — مجرد تسجيل ومتابعة.
  const addRequest = (data) => fs.setDoc(newRef('itemRequests'), { ...data, createdAt: now(), updatedAt: now() });
  const updateRequest = (id, data) => fs.updateDoc(ref('itemRequests', id), { ...data, updatedBy: uid, updatedAt: now() });
  // «اتبعت» معناها إن زرار الواتساب اتداس، مش إن الرسالة وصلت للمورد
  async function sendToSupplier(ids, supplierId) {
    const list = [...new Set(ids)].filter(Boolean);
    if (!list.length) fail('مفيش طلبات متعلّمة');
    if (list.length > 60) fail('اقسمهم على دفعات أصغر');
    const b = fs.writeBatch(db), at = now(), date = cairoDate();
    for (const id of list) b.update(ref('itemRequests', id), { status: 'ordered', supplierId: String(supplierId || ''), sentAt: date, sentBy: uid, updatedBy: uid, updatedAt: at });
    await b.commit();
    return list.length;
  }
  const saveReconciliation = (results) => {
    admin();
    return fs.setDoc(newRef('reconciliations'), { asOf: cairoDate(), results: results.map(({ key, book, real, diff }) => ({ key, book, real, diff })), by: uid, at: now() });
  };
  const saveSettings = (id, data) => { admin(); return fs.setDoc(ref('settings', id), { ...data, updatedBy: uid, updatedAt: now() }, { merge: true }); };
  const updateUser = (id, data) => { admin(); return fs.updateDoc(ref('users', id), { ...data, updatedAt: now() }); };

  // موظف جديد: دايماً بصلاحية موظف ومن غير أي صلاحيات إضافية، والمدير يغيّرها بعدين
  const addUser = async (id, { name, email, ...extra }) => {
    admin();
    await seatGuard('users');
    // مستند الموظف ومؤشر شركته وعدّاد المقاعد في دفعة واحدة: القاعدة مش بتقبل واحد من غير التاني
    const b = fs.writeBatch(db);
    b.set(ref('users', id), { ...extra, name, email, role: 'staff', active: true, createdBy: uid, createdAt: now() });
    b.set(fs.doc(db, 'userIndex', id), { companyId: cid });
    seatW(b, 'users', id, 1);
    return b.commit();
  };

  // حذف حساب موظف: بس لو مالوش أي شغل مسجل، وإلا يتوقف
  const WORK = [['operations', 'by'], ['payments', 'by'], ['cashSales', 'by'], ['requests', 'requestedBy'], ['visits', 'by'], ['reminders', 'by'],
    ['clientOwners', 'ownerId'], ['ownershipLog', 'to'], ['ownershipLog', 'from'], ['clients', 'createdBy']];
  async function deleteUser(id) {
    admin();
    if (id === uid) fail('مينفعش تحذف حسابك');
    const u = await read('users', id);
    if (!u) fail('الحساب مش موجود');
    for (const [c, f] of WORK) if ((await list(c, [f, id])).length) fail('الحساب ده عليه شغل مسجل. وقّفه بدل ما تحذفه');
    if (u.custodyAccountId && (await read('cashBalances', u.custodyAccountId))?.balance) fail('لسه في عهدته فلوس. ورّدها الأول');
    for (const w of await list('warehouses', ['repId', id])) await fs.updateDoc(ref('warehouses', w.id), { repId: '' });
    const b = fs.writeBatch(db);
    b.delete(ref('users', id));
    b.delete(fs.doc(db, 'userIndex', id));
    seatW(b, 'users', id, -1);
    await b.commit();
  }
  // حساب دخول جديد لنفس الموظف: ننقل عملاءه وعربيته ونوقف القديم
  async function moveStaff(from, to) {
    admin();
    let failed = 0;
    for (const o of await list('clientOwners', ['ownerId', from])) {
      try { await assignClient({ clientId: o.id, to, code: (await read('clients', o.id))?.code ?? null, reason: 'حساب دخول جديد' }); }
      catch { failed++; }
    }
    for (const w of await list('warehouses', ['repId', from])) await fs.updateDoc(ref('warehouses', w.id), { repId: to });
    await updateUser(from, { active: false, custodyAccountId: '' });
    return { failed };
  }

  // ===== طلبات الاعتماد =====
  async function requestContract(payload) {
    const r = newRef('requests');
    await mineOnly(payload.clientId);
    await fs.setDoc(r, { type: 'contract', status: 'pending', requestedBy: uid, requestedAt: now(), note: '', clientId: payload.clientId, payload });
    return r.id;
  }
  async function decideRequest(id, approve, note = '') {
    admin();
    return fs.updateDoc(ref('requests', id), { status: approve ? 'approved' : 'rejected', decidedBy: uid, decidedAt: now(), note });
  }
  const cancelRequest = (id) => fs.updateDoc(ref('requests', id), { status: 'cancelled' });

  // ===== تنفيذ عقد معتمد: مسودة ← بنود ← أقساط ← تفعيل. يكمل من حيث توقف. =====
  async function executeContract(id, onProgress = () => {}) {
    admin();
    const q = await read('requests', id);
    if (q?.type !== 'contract' || q.status !== 'approved') fail('الطلب مش معتمد أو اتنفذ قبل كده');
    const p = q.payload, k = ref('contracts', id);
    if (p.downCash > 0 && !(await read('cashBalances', 'main'))) fail('الخزنة الرئيسية لسه مش مفتوحة، مينفعش تحصيل مقدم');
    let c = await read('contracts', id);
    if (!c) {
      c = { schemaVersion: 2, status: 'draft', requestId: id, clientId: p.clientId, customerName: p.customerName, device: p.device, terms: p.terms, startDate: p.startDate,
        netTotal: p.netTotal, discount: p.discount, downPayment: p.downPayment, downCash: p.downCash, downAdvance: p.downAdvance, interest: p.interest, advanceId: p.advanceId,
        lineCount: p.lines.length, installmentCount: p.schedule.length, builtLines: 0, builtNet: 0, builtShare: 0, builtCount: 0, builtAmount: 0 };
      await fs.setDoc(k, { ...c, createdBy: uid, createdAt: now() });
    }
    if (c.status !== 'draft') fail('حالة العقد لا تسمح بالتنفيذ');
    const total = p.lines.length + p.schedule.length;
    let { builtLines, builtNet, builtShare, builtCount, builtAmount } = c;
    while (builtLines < p.lines.length) {
      const l = p.lines[builtLines++]; builtNet += l.netTotal; builtShare += l.contractDiscountShare;
      const b = fs.writeBatch(db);
      b.set(cdoc('contracts', id, 'lines', String(builtLines)), { ...l, costAtContract: 0, issuedQty: 0, issuedRevenue: 0, issuedCost: 0, returnedQty: 0, returnedValue: 0, returnedCost: 0 });
      b.update(k, { builtLines, builtNet, builtShare });
      await b.commit(); onProgress(builtLines, total);
    }
    while (builtCount < p.schedule.length) {
      const s = p.schedule[builtCount++]; builtAmount += s.amount;
      const b = fs.writeBatch(db);
      b.set(ref('installments', `${id}_${builtCount}`), { contractId: id, number: builtCount, amount: s.amount, dueDate: s.dueDate, cumEnd: builtAmount, paidAmount: 0, paidOn: null });
      b.update(k, { builtCount, builtAmount });
      await b.commit(); onProgress(p.lines.length + builtCount, total);
    }
    const op = newRef('operations'), date = cairoDate();
    await runOp(async (tx) => {
      const req = (await tx.get(ref('requests', id))).data();
      if (req.status !== 'approved' || (await tx.get(k)).data().status !== 'draft') fail('الطلب اتنفذ قبل كده');
      if (p.advanceId) {
        const a = (await tx.get(ref('advances', p.advanceId))).data();
        if (a?.status !== 'open' || a.clientId !== p.clientId || a.amount !== p.downAdvance) fail('إيصال الدفعة المقدمة مش متاح (اتستخدم أو اترد). ارفض الطلب واعمل طلب جديد.');
      }
      const meta = { opId: op.id, by: uid, at: now(), date };
      tx.set(op, { type: 'contract', by: uid, at: now(), date, requestId: id, createdBy: req.requestedBy, approvedBy: req.decidedBy, reversalOf: '', target: '', note: '', clientId: '' });
      tx.update(k, { status: 'active', opId: op.id, lastOpId: op.id, balance: { principalDue: p.netTotal - p.downPayment, interestDue: p.interest, paidTotal: 0, creditedTotal: 0, scheduleTotal: builtAmount, nextIdx: 1, returnedValue: 0 } });
      tx.update(ref('requests', id), { status: 'executed', opId: op.id });
      if (p.advanceId) tx.update(ref('advances', p.advanceId), { status: 'applied', appliedOpId: op.id, contractId: id });
      if (p.downCash > 0) {
        tx.set(ref('payments', op.id), { ...meta, type: 'down_payment', contractId: id, installmentId: '', amount: p.downCash, appliedAmount: p.downCash, principalPart: p.downCash, interestPart: 0, finePart: 0, accountId: 'main' });
        tx.set(ref('cashMovements', `${op.id}_0`), { ...meta, accountId: 'main', delta: p.downCash, sourceType: 'payments', sourceId: op.id });
        tx.update(ref('cashBalances', 'main'), { balance: fs.increment(p.downCash), lastMoveId: `${op.id}_0` });
      }
      // عدّاد عقود الشهر للاشتراك: بيزيد في نفس العملية، والقاعدة بتتحقق إنه تحت الحد
      tx.set(ref('counters', date.slice(0, 7)), { contracts: fs.increment(1), lastOpId: op.id }, { merge: true });
      tx.set(ref('ledger', op.id), { ...meta, type: 'contract', sourceId: id, lines: [
        { dr: '1100', cr: '2200', amt: p.netTotal }, { dr: '1100', cr: '2210', amt: p.interest },
        { dr: '1000', cr: '1100', amt: p.downCash }, { dr: '2300', cr: '1100', amt: p.downAdvance }] });
    });
  }

  const editContract = (id, patch) => fs.updateDoc(ref('contracts', id), patch);

  const api = { addRequest, updateRequest, sendToSupplier, lockPeriod, reopenPeriod, saveReconciliation, deleteUser, moveStaff, createCashAccount, renameCashAccount, setCashAccountActive, deleteCashAccount, addVisit, addReminder, requestInvestor, cancelInvestorRequest, saveInvestorProof, saveInvestor, investorMove, closeInvestorMonth, moveToEnd, rolloverShortfall, redistributeInstallments, shareClient, unshareClient, addAttachment, dropAttachment, settleDiscount, postponeInstallments, createCashSale, returnCashSale, addUser, cancelContract, reverseAsset, disposeAsset, renameAsset, reverseCollection, updateProduct, setProductActive, deleteProduct, saveTag, ensureTag, setTagActive, deleteTag, saveMaster, setMasterActive, deleteMaster, reverseJournal, transferCash, addVoucher, reverseVoucher, addAsset, addJournal, returnSale, addMaster, saveSettings, updateUser, addExpense, savePendingExpense, reverseExpense, reverseSupplierPayment, paySupplier, saveSupplier, setSupplierActive, saveDraft, dropDraft, createPurchase, postInvoice, closeInvoice, returnPurchase, addWarehouse, changeStock, transferStock, approveCost, requestIssue, executeIssue, OpError, openCash, collect, addProduct, approveContract, addClient, updateClient, deleteClient, setLocation, assignClient, addOpening, dropOpening, postOpening, addCase, updateCase,
    requestContract, decideRequest, cancelRequest, executeContract, editContract, planCollect, collectSpread, addAdvance, refundAdvance };

  const ofContract = async (id) => (await read('contracts', id))?.clientId;
  const ofInstallment = async (id) => ofContract((await read('installments', id))?.contractId);
  // العمليات اللي بتغيّر الأقساط، وإزاي نعرف العميل من مدخلاتها
  const touches = {
    collect: (x) => ofInstallment(x.installmentId), collectSpread: (x) => ofInstallment(x.installmentId),
    reverseCollection: async (id) => ofContract((await read('payments', id))?.contractId),
    cancelContract: ofContract, settleDiscount: ofContract, postponeInstallments: ofContract, moveToEnd: ofContract,
    redistributeInstallments: ofContract, rolloverShortfall: ofContract, executeContract: ofContract,
    returnSale: (x) => ofContract(x.contractId), updateClient: async (id) => id,
    postOpening: async (id) => (await read('clientOpeningBalances', id))?.clientId,
  };
  for (const [op, clientOf] of Object.entries(touches)) {
    const run = api[op];
    api[op] = async (...args) => {
      const clientId = await clientOf(...args).catch(() => null);
      // finally: حتى لو التوزيع وقف في النص، اللي اتسجل يظهر. وفشل تحديث الرابط مبيلغيش العملية
      try { return await run(...args); } finally { if (clientId) await refreshShare(clientId).catch((e) => console.warn('share refresh', e?.code || e?.message)); }
    };
  }
  return api;
}
