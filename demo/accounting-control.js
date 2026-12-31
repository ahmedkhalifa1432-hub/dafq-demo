// الفترات والمطابقة المحاسبية
export const COMPANY_TYPES = { retail: 'محل تجاري', installment: 'شركة تقسيط', both: 'بيع نقدي وتقسيط' };

// آخر تاريخ ينفع يتقفل: آخر يوم في الشهر اللي فات (قفل تاريخ حالي أو جاي بيوقف كل العمليات)
export function maxLockDate(today) {
  const d = new Date(today.slice(0, 7) + '-01T00:00:00Z');
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

export function setLockDate(current, next, today) {
  if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new Error('تاريخ القفل غير صحيح');
  if (next && today && next > maxLockDate(today)) throw new Error(`آخر تاريخ ينفع تقفله ${maxLockDate(today)}`);
  // قفل غلط في المستقبل (من قبل التعديل) ينفع يتصلح لورا
  const bad = today && current > maxLockDate(today);
  if (current && next && next < current && !bad) throw new Error('مينفعش نرجّع تاريخ القفل لورا');
  return next || '';
}

// مطابقة الخزينة: رصيد سجل النقدية لازم يساوي رصيد حساب الخزينة في ميزان المراجعة
export function reconcileCash(treasuryLedgerBalance, trialBalanceCashBalance) {
  const diff = treasuryLedgerBalance - trialBalanceCashBalance;
  return { matched: diff === 0, diff };
}
