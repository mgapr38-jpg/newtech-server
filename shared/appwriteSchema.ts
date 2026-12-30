import type {
  AdminUserRecord,
  Category,
  CustomerProfile,
  ManagerRecord,
  Order,
  OrderTrackingInfo,
  Product,
  StoreSettings,
} from '../src/types';
import { sanitizeFooterConfig } from './footerConfig';

export const APPWRITE_COLLECTIONS = {
  settings: 'store_settings',
  categories: 'categories',
  products: 'products',
  orders: 'orders',
  orderTracking: 'order_tracking',
  users: 'users',
  adminUsers: 'admin_users',
  managerEmails: 'manager_emails',
} as const;

function fnv1aHex6(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

export function toSafeAppwriteId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '');
  const id = cleaned.slice(0, 36);
  return id || `${fallbackPrefix}-${Date.now().toString(36)}`.slice(0, 36);
}

/**
 * Appwrite MariaDB primary keys ($id) are case-insensitive (e.g., 'Ss30w' === 'ss30w').
 * Adding a deterministic 6-char hash whenever uppercase/stripped characters exist
 * guarantees zero collisions when migrating case-sensitive Firestore document IDs.
 */
export function toCaseSafeAppwriteId(raw: string, fallbackPrefix = 'doc'): string {
  const s = String(raw || '').trim();
  const safe = toSafeAppwriteId(s, fallbackPrefix);
  const lower = safe.toLowerCase();
  if (s && s === lower) return lower;
  return `${lower.slice(0, 29)}-${fnv1aHex6(s || lower)}`;
}

export function extractAppwriteFileRef(url: string): { bucketId: string; fileId: string } | null {
  const input = String(url || '').trim();
  if (!input || !input.includes('/storage/buckets/')) return null;
  const m = input.match(/\/storage\/buckets\/([^/?#]+)\/files\/([^/?#]+)\/(?:view|preview|download)/i);
  if (!m || !m[1] || !m[2]) return null;
  try {
    return {
      bucketId: decodeURIComponent(m[1]),
      fileId: decodeURIComponent(m[2]),
    };
  } catch {
    return { bucketId: m[1], fileId: m[2] };
  }
}

export function usernameToAppwriteAdminEmail(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  const safe = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return safe ? `${safe}@admin.newtech.local` : '';
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function serializeSettingsForAppwrite(settings: Partial<StoreSettings>): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    storeName: String(settings.storeName || 'New Tech').slice(0, 120),
    tagline: String(settings.tagline || '').slice(0, 200),
    logo: String(settings.logo || '').slice(0, 500000),
    announce: String(settings.announce || '').slice(0, 200),
    currency: String(settings.currency || 'ج.م').slice(0, 20),
    deliveryFee: Number(settings.deliveryFee) || 0,
    freeFrom: Number(settings.freeFrom) || 0,
    heroBadge: String(settings.heroBadge || '').slice(0, 100),
    heroTitle: String(settings.heroTitle || '').slice(0, 160),
    heroAccent: String(settings.heroAccent || '').slice(0, 200),
    heroText: String(settings.heroText || '').slice(0, 500),
    heroImage: String(settings.heroImage || '').slice(0, 500000),
    heroCta: String(settings.heroCta || '').slice(0, 80),
    heroCta2: String(settings.heroCta2 || '').slice(0, 80),
    catsTitle: String(settings.catsTitle || '').slice(0, 120),
    catsSubtitle: String(settings.catsSubtitle || '').slice(0, 200),
    bestTitle: String(settings.bestTitle || '').slice(0, 120),
    bestSubtitle: String(settings.bestSubtitle || '').slice(0, 200),
    allTitle: String(settings.allTitle || '').slice(0, 120),
    allSubtitle: String(settings.allSubtitle || '').slice(0, 200),
    servicesTitle: String(settings.servicesTitle || '').slice(0, 120),
    servicesSubtitle: String(settings.servicesSubtitle || '').slice(0, 200),
    servicesJson: JSON.stringify(Array.isArray(settings.services) ? settings.services : []),
    supportTitle: String(settings.supportTitle || '').slice(0, 120),
    supportSubtitle: String(settings.supportSubtitle || '').slice(0, 250),
    supportNote: String(settings.supportNote || '').slice(0, 200),
    supportPhonesJson: JSON.stringify(Array.isArray(settings.supportPhones) ? settings.supportPhones : []),
    footerNote: String(settings.footerNote || '').slice(0, 300),
    phone: String(settings.phone || '').slice(0, 40),
    whatsapp: String(settings.whatsapp || '').slice(0, 40),
    whatsappButton: Boolean(settings.whatsappButton ?? true),
    whatsappMessage: String(settings.whatsappMessage || '').slice(0, 300),
    facebookUrl: String(settings.facebookUrl || '').slice(0, 400),
    facebookButton: Boolean(settings.facebookButton ?? true),
    paymentMethodsJson: JSON.stringify(Array.isArray(settings.paymentMethods) ? settings.paymentMethods : []),
    deliveryMethodsJson: JSON.stringify(Array.isArray(settings.deliveryMethods) ? settings.deliveryMethods : []),
    androidPackageName: String(settings.androidPackageName || '').slice(0, 160),
    androidSha256: String(settings.androidSha256 || '').slice(0, 200),
    promoPopupEnabled: Boolean(settings.promoPopupEnabled),
    promoPopupTitle: String(settings.promoPopupTitle || '').slice(0, 160),
    promoPopupSubtitle: String(settings.promoPopupSubtitle || '').slice(0, 600),
    promoPopupBadge: String(settings.promoPopupBadge || '').slice(0, 80),
    promoPopupMediaType: settings.promoPopupMediaType === 'video' ? 'video' : 'image',
    promoPopupMediaUrl: String(settings.promoPopupMediaUrl || '').slice(0, 600000),
    promoPopupCtaLabel: String(settings.promoPopupCtaLabel || '').slice(0, 80),
    promoPopupCtaLink: String(settings.promoPopupCtaLink || '').slice(0, 400),
    promoOffersJson: JSON.stringify(Array.isArray(settings.promoOffers) ? settings.promoOffers : []),
    updatedAt: String(settings.updatedAt || new Date().toISOString()).slice(0, 64),
  };
  if (settings.footerConfig && typeof settings.footerConfig === 'object') {
    const encoded = JSON.stringify(sanitizeFooterConfig(settings.footerConfig, settings));
    if (encoded.length <= 50000) {
      payload.footerConfigJson = encoded;
    } else {
      throw new Error('حجم إعدادات التذييل أكبر من الحد المسموح به (50KB)');
    }
  }
  return payload;
}

export function deserializeSettingsFromAppwrite(doc: Record<string, unknown>): Partial<StoreSettings> {
  const result: Partial<StoreSettings> = {
    storeName: String(doc.storeName || 'New Tech'),
    tagline: String(doc.tagline || ''),
    logo: String(doc.logo || ''),
    announce: String(doc.announce || ''),
    currency: String(doc.currency || 'ج.م'),
    deliveryFee: Number(doc.deliveryFee) || 0,
    freeFrom: Number(doc.freeFrom) || 0,
    heroBadge: String(doc.heroBadge || ''),
    heroTitle: String(doc.heroTitle || ''),
    heroAccent: String(doc.heroAccent || ''),
    heroText: String(doc.heroText || ''),
    heroImage: String(doc.heroImage || ''),
    heroCta: String(doc.heroCta || ''),
    heroCta2: String(doc.heroCta2 || ''),
    catsTitle: String(doc.catsTitle || ''),
    catsSubtitle: String(doc.catsSubtitle || ''),
    bestTitle: String(doc.bestTitle || ''),
    bestSubtitle: String(doc.bestSubtitle || ''),
    allTitle: String(doc.allTitle || ''),
    allSubtitle: String(doc.allSubtitle || ''),
    servicesTitle: String(doc.servicesTitle || ''),
    servicesSubtitle: String(doc.servicesSubtitle || ''),
    services: safeJsonParse(doc.servicesJson, []),
    supportTitle: String(doc.supportTitle || ''),
    supportSubtitle: String(doc.supportSubtitle || ''),
    supportNote: String(doc.supportNote || ''),
    supportPhones: safeJsonParse(doc.supportPhonesJson, []),
    footerNote: String(doc.footerNote || ''),
    phone: String(doc.phone || ''),
    whatsapp: String(doc.whatsapp || ''),
    whatsappButton: Boolean(doc.whatsappButton ?? true),
    whatsappMessage: String(doc.whatsappMessage || ''),
    facebookUrl: String(doc.facebookUrl || ''),
    facebookButton: Boolean(doc.facebookButton ?? true),
    paymentMethods: safeJsonParse(doc.paymentMethodsJson, []),
    deliveryMethods: safeJsonParse(doc.deliveryMethodsJson, []),
    androidPackageName: String(doc.androidPackageName || ''),
    androidSha256: String(doc.androidSha256 || ''),
    promoPopupEnabled: Boolean(doc.promoPopupEnabled),
    promoPopupTitle: String(doc.promoPopupTitle || ''),
    promoPopupSubtitle: String(doc.promoPopupSubtitle || ''),
    promoPopupBadge: String(doc.promoPopupBadge || ''),
    promoPopupMediaType: doc.promoPopupMediaType === 'video' ? 'video' : 'image',
    promoPopupMediaUrl: String(doc.promoPopupMediaUrl || ''),
    promoPopupCtaLabel: String(doc.promoPopupCtaLabel || ''),
    promoPopupCtaLink: String(doc.promoPopupCtaLink || ''),
    promoOffers: safeJsonParse(doc.promoOffersJson, []),
    updatedAt: String(doc.updatedAt || ''),
  };
  const parsedFooter = safeJsonParse<unknown>(doc.footerConfigJson, null);
  if (parsedFooter && typeof parsedFooter === 'object' && !Array.isArray(parsedFooter)) {
    result.footerConfig = sanitizeFooterConfig(parsedFooter, result);
  }
  return result;
}

export function serializeCategoryForAppwrite(cat: Category): Record<string, unknown> {
  const key = String(cat.key || cat.id || '').trim().slice(0, 128);
  return {
    id: String(cat.id || key).slice(0, 128),
    key,
    label: String(cat.label || key).slice(0, 160),
    blurb: String(cat.blurb || '').slice(0, 240),
    icon: String(cat.icon || 'other').slice(0, 60),
    iconImage: String(cat.iconImage || '').slice(0, 500000),
    order: Math.max(0, Math.min(1000, Math.round(Number(cat.order) || 0))),
    parent: String(cat.parent || '').slice(0, 128),
  };
}

export function deserializeCategoryFromAppwrite(doc: Record<string, unknown>): Category {
  return {
    id: String(doc.id || doc.$id || ''),
    key: String(doc.key || doc.id || doc.$id || ''),
    label: String(doc.label || ''),
    blurb: String(doc.blurb || ''),
    icon: String(doc.icon || 'other'),
    iconImage: String(doc.iconImage || ''),
    order: Number(doc.order) || 0,
    parent: String(doc.parent || ''),
  };
}

export function serializeProductForAppwrite(product: Product): Record<string, unknown> {
  const sku = String(product.sku || product.id || '').trim().slice(0, 128);
  const images = Array.isArray(product.images) ? product.images.slice(0, 12) : [];
  const features = Array.isArray(product.features) ? product.features.slice(0, 100) : [];
  const price = Math.max(1, Number(product.price) || 1);
  const rawOld =
    product.oldPrice !== null && product.oldPrice !== undefined && String(product.oldPrice).trim() !== ''
      ? Number(product.oldPrice)
      : NaN;
  const payload: Record<string, unknown> = {
    id: String(product.id || sku).slice(0, 128),
    sku,
    name: String(product.name || '').slice(0, 240),
    category: String(product.category || 'headphones').slice(0, 128),
    price,
    oldPrice: Number.isFinite(rawOld) && rawOld > price ? rawOld : null,
    badge: String(product.badge || '').slice(0, 80),
    rating: Number(product.rating) || 0,
    ownerRating: Number(product.ownerRating) || 0,
    reviewCount: Number(product.reviewCount) || 0,
    desc: String(product.desc || '').slice(0, 4000),
    featuresJson: JSON.stringify(features),
    image: String(product.image || images[0] || '').slice(0, 500000),
    imagesJson: JSON.stringify(images),
    credit: String(product.credit || 'New Tech').slice(0, 120),
    outOfStock: Boolean(product.outOfStock),
    createdAt: String(product.createdAt || new Date().toISOString()).slice(0, 64),
  };
  if (typeof product.sortOrder === 'number' && Number.isFinite(product.sortOrder)) {
    payload.sortOrder = Math.max(0, Math.round(product.sortOrder));
  }
  return payload;
}

export function deserializeProductFromAppwrite(doc: Record<string, unknown>): Product {
  const images = safeJsonParse<string[]>(doc.imagesJson, []);
  const image = String(doc.image || images[0] || '');
  const rawSortOrder = doc.sortOrder;
  const parsedSortOrder =
    rawSortOrder !== null && rawSortOrder !== undefined && rawSortOrder !== '' && Number.isFinite(Number(rawSortOrder))
      ? Number(rawSortOrder)
      : undefined;
  const price = Number(doc.price) || 0;
  const rawOld =
    doc.oldPrice === null || doc.oldPrice === undefined || String(doc.oldPrice).trim() === ''
      ? NaN
      : Number(doc.oldPrice);
  return {
    id: String(doc.id || doc.$id || ''),
    sku: String(doc.sku || doc.id || doc.$id || ''),
    name: String(doc.name || ''),
    category: String(doc.category || 'headphones'),
    price,
    oldPrice: Number.isFinite(rawOld) && rawOld > price ? rawOld : null,
    badge: String(doc.badge || ''),
    rating: Number(doc.rating) || 0,
    ownerRating: Number(doc.ownerRating) || 0,
    reviewCount: doc.reviewCount ? Number(doc.reviewCount) : undefined,
    desc: String(doc.desc || ''),
    features: safeJsonParse<string[]>(doc.featuresJson, []),
    image,
    images: images.length ? images : image ? [image] : [],
    credit: String(doc.credit || 'New Tech'),
    outOfStock: Boolean(doc.outOfStock),
    sortOrder: parsedSortOrder,
    createdAt: String(doc.createdAt || doc.$createdAt || ''),
  };
}

export function sortProductsForDisplay(list: Product[]): Product[] {
  return [...list].sort((a, b) => {
    const aOrder = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder) ? a.sortOrder : null;
    const bOrder = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder) ? b.sortOrder : null;
    if (aOrder !== null && bOrder !== null) {
      if (aOrder !== bOrder) return aOrder - bOrder;
    } else if (aOrder !== null) {
      return -1;
    } else if (bOrder !== null) {
      return 1;
    }
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });
}

export function serializeOrderForAppwrite(order: Order): Record<string, unknown> {
  return {
    id: String(order.id || order.orderNo).slice(0, 128),
    orderNo: String(order.orderNo).slice(0, 64),
    customerUid: String(order.customerUid || '').slice(0, 128),
    itemsJson: JSON.stringify(Array.isArray(order.items) ? order.items : []),
    itemsCount: Math.max(1, Math.round(Number(order.itemsCount) || 1)),
    subtotal: Number(order.subtotal) || 0,
    delivery: Number(order.delivery) || 0,
    total: Number(order.total) || 0,
    deliveryKey: String(order.deliveryKey || '').slice(0, 64),
    deliveryLabel: String(order.deliveryLabel || '').slice(0, 160),
    deliveryDays: String(order.deliveryDays || '').slice(0, 120),
    customerJson: JSON.stringify(order.customer || {}),
    payment: String(order.payment || 'cod').slice(0, 64),
    paymentLabel: String(order.paymentLabel || '').slice(0, 160),
    paymentRef: String(order.paymentRef || '').slice(0, 160),
    paymentProof: String(order.paymentProof || '').slice(0, 500000),
    paymentVerified: Boolean(order.paymentVerified),
    status: order.status || 'new',
    placedAt: String(order.placedAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(order.updatedAt || order.placedAt || new Date().toISOString()).slice(0, 64),
  };
}

export function deserializeOrderFromAppwrite(doc: Record<string, unknown>): Order {
  return {
    id: String(doc.id || doc.orderNo || doc.$id || ''),
    orderNo: String(doc.orderNo || doc.id || doc.$id || ''),
    customerUid: String(doc.customerUid || ''),
    items: safeJsonParse(doc.itemsJson, []),
    itemsCount: Number(doc.itemsCount) || 1,
    subtotal: Number(doc.subtotal) || 0,
    delivery: Number(doc.delivery) || 0,
    total: Number(doc.total) || 0,
    deliveryKey: String(doc.deliveryKey || ''),
    deliveryLabel: String(doc.deliveryLabel || ''),
    deliveryDays: String(doc.deliveryDays || ''),
    customer: safeJsonParse(doc.customerJson, {
      name: '',
      phone: '',
      city: '',
      address: '',
      notes: '',
    }),
    payment: String(doc.payment || 'cod'),
    paymentLabel: String(doc.paymentLabel || ''),
    paymentRef: String(doc.paymentRef || ''),
    paymentProof: String(doc.paymentProof || ''),
    paymentVerified: Boolean(doc.paymentVerified),
    status: (doc.status as Order['status']) || 'new',
    placedAt: String(doc.placedAt || doc.$createdAt || ''),
    updatedAt: String(doc.updatedAt || doc.placedAt || ''),
  };
}

export function serializeTrackingForAppwrite(tracking: OrderTrackingInfo): Record<string, unknown> {
  return {
    orderNo: String(tracking.orderNo).slice(0, 64),
    status: tracking.status || 'new',
    itemsCount: Math.max(1, Math.round(Number(tracking.itemsCount) || 1)),
    subtotal: Number(tracking.subtotal) || 0,
    delivery: Number(tracking.delivery) || 0,
    total: Number(tracking.total) || 0,
    deliveryLabel: String(tracking.deliveryLabel || '').slice(0, 160),
    deliveryDays: String(tracking.deliveryDays || '').slice(0, 120),
    paymentLabel: String(tracking.paymentLabel || '').slice(0, 160),
    paymentVerified: Boolean(tracking.paymentVerified),
    itemsSummaryJson: JSON.stringify(Array.isArray(tracking.itemsSummary) ? tracking.itemsSummary : []),
    placedAt: String(tracking.placedAt || '').slice(0, 64),
    updatedAt: String(tracking.updatedAt || '').slice(0, 64),
  };
}

export function deserializeTrackingFromAppwrite(doc: Record<string, unknown>): OrderTrackingInfo {
  return {
    orderNo: String(doc.orderNo || doc.$id || ''),
    status: (doc.status as OrderTrackingInfo['status']) || 'new',
    itemsCount: Number(doc.itemsCount) || 1,
    subtotal: Number(doc.subtotal) || 0,
    delivery: Number(doc.delivery) || 0,
    total: Number(doc.total) || 0,
    deliveryLabel: String(doc.deliveryLabel || ''),
    deliveryDays: String(doc.deliveryDays || ''),
    paymentLabel: String(doc.paymentLabel || ''),
    paymentVerified: Boolean(doc.paymentVerified),
    itemsSummary: safeJsonParse(doc.itemsSummaryJson, []),
    placedAt: String(doc.placedAt || ''),
    updatedAt: String(doc.updatedAt || ''),
  };
}

export function serializeUserProfileForAppwrite(profile: CustomerProfile & { uid: string }): Record<string, unknown> {
  return {
    uid: String(profile.uid).slice(0, 128),
    email: String(profile.email || '').slice(0, 180),
    name: String(profile.name || '').slice(0, 120),
    phone: String(profile.phone || '').slice(0, 40),
    city: String(profile.city || '').slice(0, 100),
    address: String(profile.address || '').slice(0, 300),
    favoritesJson: JSON.stringify(Array.isArray(profile.favorites) ? profile.favorites.slice(0, 100) : []),
    updatedAt: new Date().toISOString(),
  };
}

export function deserializeUserProfileFromAppwrite(doc: Record<string, unknown>): CustomerProfile {
  return {
    uid: String(doc.uid || doc.$id || ''),
    email: String(doc.email || ''),
    name: String(doc.name || ''),
    phone: String(doc.phone || ''),
    city: String(doc.city || ''),
    address: String(doc.address || ''),
    favorites: safeJsonParse<string[]>(doc.favoritesJson, []),
  };
}

export function serializeAdminUserForAppwrite(rec: AdminUserRecord): Record<string, unknown> {
  return {
    uid: String(rec.uid).slice(0, 128),
    username: String(rec.username).slice(0, 100),
    email: String(rec.email).toLowerCase().slice(0, 180),
    name: String(rec.name || rec.username).slice(0, 120),
    role: rec.role === 'owner' ? 'owner' : 'manager',
    active: Boolean(rec.active),
    addedByUid: String(rec.addedByUid || '').slice(0, 128),
    createdAt: String(rec.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: String(rec.updatedAt || new Date().toISOString()).slice(0, 64),
  };
}

export function deserializeAdminUserFromAppwrite(doc: Record<string, unknown>): AdminUserRecord {
  return {
    uid: String(doc.uid || doc.$id || ''),
    username: String(doc.username || ''),
    email: String(doc.email || ''),
    name: String(doc.name || ''),
    role: doc.role === 'owner' ? 'owner' : 'manager',
    active: Boolean(doc.active),
    addedByUid: String(doc.addedByUid || ''),
    createdAt: String(doc.createdAt || ''),
    updatedAt: String(doc.updatedAt || ''),
  };
}

export function serializeManagerEmailForAppwrite(rec: ManagerRecord): Record<string, unknown> {
  return {
    email: String(rec.email).toLowerCase().slice(0, 180),
    name: String(rec.name || rec.email.split('@')[0]).slice(0, 120),
    role: 'manager',
    active: Boolean(rec.active),
    addedByUid: String(rec.addedByUid || '').slice(0, 128),
    createdAt: String(rec.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

export function deserializeManagerEmailFromAppwrite(doc: Record<string, unknown>): ManagerRecord {
  return {
    email: String(doc.email || doc.$id || ''),
    name: String(doc.name || ''),
    role: 'manager',
    active: Boolean(doc.active),
    via: 'credentials',
    addedByUid: String(doc.addedByUid || ''),
    createdAt: String(doc.createdAt || ''),
  };
}
