// خصم الفاتورة بيتوزع على أسعار الوحدة (بالقرش) من غير أي خانة جديدة في القاعدة
export function applyDiscount(lines, value, mode = 'amount') {
  const total = lines.reduce((s, l) => s + (l.qty > 0 && l.price > 0 ? l.qty * l.price : 0), 0);
  const want = !(value > 0) ? 0 : mode === 'pct' ? Math.round(total * Math.min(value, 100) / 100) : Math.round(value * 100);
  if (!total || !want) return { prices: lines.map((l) => l.price), total, discount: 0 };
  if (want >= total) throw new Error('الخصم لازم يكون أقل من الإجمالي');
  const prices = lines.map((l) => (l.price > 0 ? Math.max(1, Math.round(l.price * (total - want) / total)) : l.price));
  const sum = () => lines.reduce((s, l, i) => s + (l.qty > 0 && prices[i] > 0 ? l.qty * prices[i] : 0), 0);
  // فرق التقريب بيتظبط على بند كميته 1 لو موجود
  const one = lines.findIndex((l, i) => l.qty === 1 && prices[i] > 0);
  if (one >= 0) prices[one] = Math.max(1, prices[one] + (total - want - sum()));
  return { prices, total: sum(), discount: total - sum() };
}
