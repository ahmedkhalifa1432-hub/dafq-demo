// الأصناف والمنتجات: تحقق من البيانات قبل الحفظ (كل الأسعار بالقروش)
const UNITS = ['قطعة', 'كرتونة', 'متر', 'كيلو', 'لتر', 'جهاز', 'علبة', 'طقم'];

const text = (v) => String(v || '').trim().replace(/\s+/g, ' ');
// للمقارنة فقط: الهمزات والتاء المربوطة والألف المقصورة والأرقام العربي ومسافات زيادة مش بتفرق
export const normName = (v) => text(v).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[ـ\u064B-\u0652]/g, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

// نفس الاسم والماركة والموديل = نفس الصنف. الكود والباركود مينفعش يتكرروا.
export function findDuplicate(product, list, selfId = '') {
  const key = (p) => [p.name, p.brand, p.model].map(normName).join('|');
  for (const p of list) {
    if (p.id === selfId) continue;
    if (key(p) === key(product)) return 'فيه صنف بنفس الاسم والماركة والموديل';
    if (product.sku && normName(p.sku) === normName(product.sku)) return `الكود مستخدم للصنف «${p.name}»`;
    if (product.barcode && normName(p.barcode) === normName(product.barcode)) return `الباركود مستخدم للصنف «${p.name}»`;
  }
  return '';
}

export function nextSku(list) {
  const max = list.reduce((m, p) => Math.max(m, Number(/^P-(\d+)$/.exec(p.sku || '')?.[1] || 0)), 0);
  return `P-${String(max + 1).padStart(4, '0')}`;
}

export function validateProduct(f) {
  const errors = {};
  const category = text(f.category), brand = text(f.brand), model = text(f.model);
  // الاسم الفاضي بيتركب من التصنيف والماركة والموديل
  const name = text(f.name) || (brand || model ? text(`${category} ${brand} ${model}`) : '');
  const minStock = f.minStock === '' || f.minStock == null ? 0 : Number(f.minStock);
  const cost = f.costPrice === '' || f.costPrice == null ? NaN : Number(f.costPrice);
  const price = f.sellPrice === '' || f.sellPrice == null ? NaN : Number(f.sellPrice);
  const unit = UNITS.includes(f.unit) ? f.unit : null;

  if (name.length < 2) errors.name = 'اكتب اسم الصنف';
  if (!unit) errors.unit = 'اختار الوحدة';
  if (!(cost >= 0)) errors.costPrice = 'سعر التكلفة لازم يكون صفر أو أكتر';
  if (!(price >= 0)) errors.sellPrice = 'سعر البيع لازم يكون صفر أو أكتر';
  if (!errors.costPrice && !errors.sellPrice && price < cost && !f.allowBelowCost) errors.sellPrice = 'سعر البيع أقل من التكلفة';
  if (!Number.isInteger(minStock) || minStock < 0) errors.minStock = 'حد التنبيه رقم صحيح صفر أو أكتر';
  // أقل سعر بيع (اختياري): صفر يعني من غير حد
  const min = f.minPrice === '' || f.minPrice == null ? 0 : Number(f.minPrice);
  if (!(min >= 0)) errors.minPrice = 'أقل سعر لازم يكون صفر أو أكتر';
  else if (min && !errors.sellPrice && min > price) errors.minPrice = 'أقل سعر ما ينفعش يزيد عن سعر البيع';
  // سعر الجملة وسعر العبوة (اختياري)
  const opt = (v) => (v === '' || v == null ? 0 : Number(v));
  const wholesale = opt(f.wholesalePrice), packQty = opt(f.packQty), packPrice = opt(f.packPrice);
  if (!(wholesale >= 0)) errors.wholesalePrice = 'سعر الجملة لازم يكون صفر أو أكتر';
  if (!Number.isInteger(packQty) || packQty < 0 || packQty === 1) errors.packQty = 'عدد القطع في العبوة رقم صحيح من 2';
  else if (!(packPrice >= 0) || (packQty > 0) !== (packPrice > 0)) errors.packPrice = 'اكتب عدد القطع وسعر العبوة مع بعض';
  if (Object.keys(errors).length) return { ok: false, errors };

  return {
    ok: true,
    errors: {},
    product: {
      name,
      category,
      brand,
      model,
      sku: text(f.sku),
      barcode: text(f.barcode),
      minStock,
      notes: String(f.notes || '').trim(),
      unit,
      costPrice: Math.round(cost * 100),
      sellPrice: Math.round(price * 100),
      ...(f.minPrice !== undefined ? { minPrice: Math.round(min * 100) } : {}),
      ...(f.wholesalePrice !== undefined ? { wholesalePrice: Math.round(wholesale * 100) } : {}),
      ...(f.packQty !== undefined ? { packQty, packPrice: Math.round(packPrice * 100) } : {}),
      trackSerial: !!f.trackSerial,
      active: true,
    },
  };
}

export function marginOf(product) {
  if (!product.sellPrice) return 0;
  return product.sellPrice - product.costPrice;
}

export { UNITS };

// أسعار البيع المتاحة للصنف: قطاعي، جملة، عبوة (سعر القطعة جوه العبوة)
export function priceOptions(p) {
  const list = [['retail', 'قطاعي', p.sellPrice || 0, 1]];
  if (p.wholesalePrice) list.push(['wholesale', 'جملة', p.wholesalePrice, 1]);
  if (p.packQty > 1 && p.packPrice) list.push(['pack', `عبوة ${p.packQty}`, Math.floor(p.packPrice / p.packQty), p.packQty]);
  return list.map(([key, label, price, qty]) => ({ key, label, price, qty }));
}
