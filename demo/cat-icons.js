// أيقونات التصنيفات. بتتخمّن من الاسم، وتقدر تتغير من شاشة التصنيف
const P = {
  phone: ['موبايل', '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', /موبا|محمول|هاتف|تليفون|ايفون|phone/],
  washer: ['غسالة', '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="14" r="5"/><path d="M7 6h.01M10 6h.01"/>', /غسال|مجفف/],
  fridge: ['تلاجة', '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M5 10h14M8 6v1M8 13v3"/>', /تلاج|ثلاج|ديب|فريز/],
  tv: ['شاشة', '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>', /شاش|تلفز|تليفز/],
  ac: ['تكييف', '<rect x="2" y="5" width="20" height="8" rx="2"/><path d="M6 9h12M7 16l-1 3M12 16v3M17 16l1 3"/>', /تكييف|تكيف|مكيف/],
  cooker: ['بوتاجاز', '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M8 6h.01M12 6h.01M16 6h.01"/><rect x="8" y="12" width="8" height="5"/>', /بوتاج|فرن|ميكرو|موقد/],
  laptop: ['لابتوب', '<rect x="5" y="5" width="14" height="10" rx="1"/><path d="M2 19h20"/>', /لابتوب|كمبيوتر|حاسب/],
  sofa: ['أثاث', '<path d="M5 11V8a3 3 0 013-3h8a3 3 0 013 3v3"/><path d="M3 13a2 2 0 014 0v2h10v-2a2 2 0 014 0v5H3zM6 18v2M18 18v2"/>', /اثاث|أثاث|انتريه|أنتريه|صالون|سرير|دولاب|كنب/],
  bike: ['موتوسيكل', '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17l4-7h5l3 7M10 10H7M15 10l-1-4h3"/>', /موتو|دراج|توك|عجل/],
  fan: ['مروحة', '<circle cx="12" cy="10" r="8"/><circle cx="12" cy="10" r="1.5"/><path d="M12 8.5c0-4 4-4 4-1s-3 3-4 2.5M11 11c-3.5 2-5.5-1.500-3-3s3 1 3 3M13 11c3.500 2 1.500 5.500-1 4s-1-3.500 1-4M12 18v3M8 21h8"/>', /مروح|شفاط/],
  blender: ['خلاط', '<path d="M7 3h10l-2 11H9zM8 14h8l1 7H7z"/><path d="M12 18h.01"/>', /خلاط|مطبخ|عصار|كبة|محضر/],
  box: ['تانية', '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>', null],
};
export const CAT_ICONS = Object.entries(P).map(([key, [label]]) => ({ key, label }));
export const guessIcon = (name) => Object.entries(P).find(([, [, , re]]) => re && re.test(String(name || '').toLowerCase()))?.[0] || 'box';
export const iconSvg = (key) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(P[key] || P.box)[1]}</svg>`;
