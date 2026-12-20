import type { Category, NewYearOfferConfig, Product, StoreSettings } from '../types';

export const OFFERS_2027_CATEGORY_KEY = 'cat-fpuv1';

export const DEFAULT_NEW_YEAR_OFFER: NewYearOfferConfig = {
  enabled: true,
  badgeText: 'عروض رأس السنة 2027',
  title: 'استقبل 2027 بأقوى أنظمة الصوت من New Tech',
  subtitle:
    'خصومات حصرية لفترة محدودة على الباقات المتكاملة والسماعات الاحترافية وأجهزة الأمبليفاير بضمان رسمي وتوصيل سريع لكل المحافظات.',
  primaryColor: '#E04550',
  accentColor: '#C99A2E',
  bgColor: '#FFF2F3',
  bannerImage: '/store-images/media-a517d89b0d8be81ebc5e.png',
  heroCtaLabel: 'الدخول لعروض 2027',
  heroCtaLink: '/shop?offers=2027',
  enterStoreLabel: 'دخول المتجر الكامل',
  enterStoreLink: '/shop',
  offersSectionTitle: 'عروض رأس السنة المختارة',
  offersSectionSubtitle: 'باقات ومنتجات بأسعار خاصة لفترة الحملة',
  bestSellersTitle: 'الأكثر مبيعًا في New Tech',
  bestSellersSubtitle: 'اختيارات عملائنا الأعلى تقييمًا',
  categoriesTitle: 'تسوّق حسب التصنيف',
  categoriesSubtitle: 'اختر ما يناسب احتياجك الصوتي',
  featuredProductIds: [
    'Nt-16',
    'NT-8',
    'NT-748',
    'NT-5PV896',
    'NT-4YCQ85',
    'NT-528MQQ',
    'NT-6A1I8Q',
    'NT-4WLL3Q',
  ],
  sections: {
    hero: true,
    offers: true,
    bestSellers: true,
    categories: true,
  },
  startDate: '',
  endDate: '',
};

export function resolveNewYearOffer(
  raw?: Partial<NewYearOfferConfig> | null,
  fallbackBanner?: string,
): NewYearOfferConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULT_NEW_YEAR_OFFER,
    ...src,
    bannerImage:
      (src.bannerImage || '').trim() ||
      (fallbackBanner || '').trim() ||
      DEFAULT_NEW_YEAR_OFFER.bannerImage,
    featuredProductIds: Array.isArray(src.featuredProductIds)
      ? src.featuredProductIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : DEFAULT_NEW_YEAR_OFFER.featuredProductIds,
    sections: {
      hero: src.sections?.hero !== false,
      offers: src.sections?.offers !== false,
      bestSellers: src.sections?.bestSellers !== false,
      categories: src.sections?.categories !== false,
    },
    startDate: typeof src.startDate === 'string' ? src.startDate : '',
    endDate: typeof src.endDate === 'string' ? src.endDate : '',
  };
}

export function getOffers2027Products(
  products: Product[],
  featuredProductIds: string[] = [],
  categories: Category[] = [],
): Product[] {
  const offerCategoryKeys = new Set<string>([OFFERS_2027_CATEGORY_KEY]);
  for (const c of categories) {
    const key = String(c.key || '').trim();
    const parent = String(c.parent || '').trim();
    if (parent === OFFERS_2027_CATEGORY_KEY && key) {
      offerCategoryKeys.add(key);
    }
  }

  const featuredRank = new Map<string, number>();
  featuredProductIds.forEach((rawId, idx) => {
    const clean = String(rawId || '').trim();
    if (clean && !featuredRank.has(clean)) {
      featuredRank.set(clean, idx);
    }
  });

  const seen = new Set<string>();
  const matched: Product[] = [];
  for (const p of products) {
    const pid = String(p.id || '').trim();
    const psku = String(p.sku || '').trim();
    const dedupKey = pid || psku;
    if (!dedupKey || seen.has(dedupKey)) continue;

    const inOfferCat = offerCategoryKeys.has(String(p.category || '').trim());
    const isFeatured =
      (pid && featuredRank.has(pid)) || (psku && featuredRank.has(psku));
    if (!inOfferCat && !isFeatured) continue;

    seen.add(dedupKey);
    matched.push(p);
  }

  return matched.sort((a, b) => {
    const rA = featuredRank.get(String(a.sku || '').trim()) ?? featuredRank.get(String(a.id || '').trim()) ?? 9999;
    const rB = featuredRank.get(String(b.sku || '').trim()) ?? featuredRank.get(String(b.id || '').trim()) ?? 9999;
    return rA - rB;
  });
}

export function isNewYearCampaignActive(settings?: Partial<StoreSettings> | null, now = new Date()): boolean {
  const offer = resolveNewYearOffer(settings?.newYearOffer, settings?.heroImage);
  if (!offer.enabled) return false;

  if (offer.startDate) {
    const startMs = Date.parse(offer.startDate.length === 10 ? `${offer.startDate}T00:00:00` : offer.startDate);
    if (Number.isFinite(startMs) && now.getTime() < startMs) return false;
  }

  if (offer.endDate) {
    const endMs = Date.parse(offer.endDate.length === 10 ? `${offer.endDate}T23:59:59` : offer.endDate);
    if (Number.isFinite(endMs) && now.getTime() > endMs) return false;
  }

  return true;
}

export function sanitizeCampaignLink(raw?: string, fallback = '/shop'): string {
  const val = String(raw || '').trim();
  if (!val) return fallback;
  if (val.startsWith('#')) return val;
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    // ignore invalid URL
  }
  return fallback;
}
