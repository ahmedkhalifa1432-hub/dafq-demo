// تأجيل مواعيد الأقساط: نفس اليوم بعد عدد شهور، ولو اليوم مش موجود في الشهر بناخد آخر يوم
export function shiftMonths(date, months) {
  const [y, m, d] = date.split('-').map(Number);
  const total = y * 12 + (m - 1) + months, ny = Math.floor(total / 12), nm = total % 12 + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

// ميعاد القسط الجديد بعد الأخير حسب دورية العقد
export function nextDue(date, frequency) {
  const days = { daily: 1, weekly: 7 }[frequency];
  if (days) return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  return shiftMonths(date, { quarterly: 3, semiannual: 6, annual: 12 }[frequency] || 1);
}
