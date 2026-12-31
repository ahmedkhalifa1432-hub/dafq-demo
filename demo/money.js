// عرض المبالغ (بالقرش) بفواصل الآلاف. للعرض بس: خانات الإدخال بتفضل من غير فواصل
const F = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (piastres) => F.format(piastres / 100);
