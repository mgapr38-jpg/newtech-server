import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DATA_PROVIDER,
  appwriteAccount,
  formatAppwriteErrorForUser,
  isAppwriteBandwidthOrQuotaError,
  usernameToAppwriteAdminEmail,
} from '../lib/appwrite';
import {
  sortProductsForDisplay,
} from '../../shared/appwriteSchema';
import {
  createAppwriteJWT,
  deleteAppwriteCategory,
  deleteAppwriteOrder,
  fetchAppwriteAdminOverview,
  fetchAppwriteCustomerOrders,
  fetchAppwriteOrdersOnly,
  fetchAppwritePublicCatalog,
  loginAppwriteAdminCredentials,
  logoutAppwriteSession,
  removeAppwriteCredentialManager,
  resolveAppwriteSession,
  saveAppwriteCustomerProfile,
  saveAppwriteSettings,
  subscribeAppwriteCatalog,
  toggleAppwriteCredentialManager,
  updateAppwriteOrder,
  updateAppwriteProductsOrder,
  upsertAppwriteCategory,
  upsertAppwriteProduct,
} from '../lib/appwriteStore';
import { checkCloudStorageAvailability, type CloudStorageStatus } from '../utils/cloudStorage';
import { writeClientPaymentMethodsCache } from '../lib/paymentMethods';
import type {
  AdminUserRecord,
  AppwriteBackupMeta,
  CartItem,
  Category,
  CustomerProfile,
  ManagerRecord,
  NewYearOfferConfig,
  Order,
  OrderStatus,
  OrderTrackingInfo,
  PaymentMethod,
  Product,
  PromoOfferSlide,
  StoreBackupMeta,
  StoreSettings,
  TrashedProduct,
} from '../types';

import {
  CACHE_KEYS,
  CATALOG_CACHE_FORMAT,
  broadcastCatalogInvalidation,
  checkServerCacheVersion,
  evaluateCatalogFreshness,
  flushPendingVersionSync,
  markLocalCacheStale,
  notifyServerCacheInvalidation,
  preservePeakCatalogBackup,
  readCatalogMeta,
  readMultiLevelCatalogCache,
  readPeakCatalogBackup,
  readSyncCatalogCache,
  writeMultiLevelCatalogCache,
  type CacheInvalidationReason,
  type CatalogCachePayload,
} from '../lib/catalogCache';

const SESSION_KEYS = {
  cart: 'newtech_session_cart_v1',
  favorites: 'newtech_session_favorites_v1',
  orders: 'newtech_session_orders_v1',
  profile: 'newtech_session_profile_v1',
};

const FAVORITES_STORAGE_KEY = 'newtech_store_favorites_v1';
const PUBLIC_CATALOG_CACHE_KEY = CACHE_KEYS.publicCatalog;

function readLocalStorageJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalStorageJson<T>(key: string, value: T) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

interface CloudUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

type CachedPublicCatalog = Omit<CatalogCachePayload, 'version' | 'updatedAt'>;

function readPublicCatalogCache(): CachedPublicCatalog | null {
  return readSyncCatalogCache();
}

function readPeakLocalCatalogBackup(): CachedPublicCatalog | null {
  return readPeakCatalogBackup();
}

function preservePeakLocalCatalog(data: Omit<CachedPublicCatalog, 'ts'>) {
  preservePeakCatalogBackup(data);
}

function writePublicCatalogCache(
  data: Omit<CachedPublicCatalog, 'ts'>,
  options?: { reason?: CacheInvalidationReason; serverVersion?: number },
) {
  void writeMultiLevelCatalogCache(data, options);
}

function readSessionCache<T>(key: string, fallback: T): T {
  try {
    if (typeof sessionStorage === 'undefined') return fallback;
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeSessionCache<T>(key: string, value: T) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore session storage quota errors
  }
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'قيد الانتظار',
  new: 'جديد',
  pending_deposit: 'معلق دفع deposit',
  paid: 'مدفوع',
  preparing: 'قيد التحضير',
  shipped: 'تم الشحن',
  done: 'مكتمل',
  incomplete: 'غير مكتمل',
  cancelled: 'ملغي',
};

export const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'new',
  'pending_deposit',
  'paid',
  'preparing',
  'shipped',
  'done',
  'incomplete',
  'cancelled',
];

export function getRootCategories(categories: Category[]): Category[] {
  const keys = new Set(categories.map((c) => c.key).filter(Boolean));
  return categories.filter((c) => !c.parent || !keys.has(c.parent));
}

export function getChildCategories(categories: Category[], parentKey: string): Category[] {
  if (!parentKey) return [];
  return categories.filter((c) => c.parent === parentKey);
}

export function getScopeKeys(categories: Category[], rootKey: string): string[] {
  if (!rootKey) return [];
  const result: string[] = [];
  const walk = (key: string) => {
    if (!key || result.includes(key)) return;
    result.push(key);
    getChildCategories(categories, key).forEach((child) => walk(child.key));
  };
  walk(rootKey);
  return result;
}

export function formatMoney(amount: number, currency: string): string {
  return `${(Number(amount) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency || ''}`.trim();
}

export function generateOrderNo(): string {
  const d = new Date();
  const stamp =
    `${d.getFullYear()}`.slice(2) +
    String(d.getMonth() + 1).padStart(2, '0') +
    String(d.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `NT-${stamp}-${rand}`;
}

export interface AdminSession {
  role: 'owner' | 'manager';
  username?: string;
  email?: string;
  uid?: string;
  via: 'credentials';
}

const ROLE_CACHE_KEY = 'newtech_role_cache_v1';

function clearRoleCache() {
  try {
    sessionStorage.removeItem(ROLE_CACHE_KEY);
  } catch {
    // ignore
  }
}

export interface CloudSyncState {
  isCloudAdmin: boolean;
  cloudLoaded: boolean;
  hasCloudSettings: boolean;
  cloudProductsCount: number;
  cloudCategoriesCount: number;
  syncing: boolean;
  online: boolean;
  hasPendingWrites: boolean;
  fromCache: boolean;
  quotaExceeded: boolean;
  storageStatus: CloudStorageStatus;
  emailPasswordEnabled: boolean | null;
  lastSyncedAt: string | null;
  lastBackupAt: string | null;
  catalogSource?: 'appwrite-live' | 'appwrite-cache' | 'offline-fallback' | 'local-cache';
}

interface StoreContextValue {
  settings: StoreSettings;
  categories: Category[];
  topCategories: Category[];
  products: Product[];
  orders: Order[];
  managers: ManagerRecord[];
  credentialManagers: AdminUserRecord[];
  backups: StoreBackupMeta[];
  cart: CartItem[];
  cartCount: number;
  cartSubtotal: number;
  favorites: string[];
  favoriteProducts: Product[];
  favoritesCount: number;
  profile: CustomerProfile | null;
  authReady: boolean;
  adminSession: AdminSession | null;
  ownerStatus: { configured: boolean; envLocked: boolean; loaded: boolean };
  cloudSyncState: CloudSyncState;
  toast: string | null;
  categoriesDrawerOpen: boolean;
  setCategoriesDrawerOpen: (open: boolean) => void;
  accountModalOpen: boolean;
  setAccountModalOpen: (open: boolean) => void;
  sharingProduct: Product | null;
  setSharingProduct: (product: Product | null) => void;
  shareProduct: (product: Product) => Promise<void>;
  promoPreviewOpen: boolean;
  setPromoPreviewOpen: (open: boolean) => void;
  notify: (msg: string) => void;
  money: (amount: number) => string;
  catLabel: (key: string) => string;
  childrenOf: (parentKey: string) => Category[];
  scopeKeys: (key: string) => string[];
  addToCart: (product: Product, qty?: number) => void;
  updateCartQty: (sku: string, qty: number) => void;
  removeFromCart: (sku: string) => void;
  clearCart: () => void;
  isFavorite: (sku: string) => boolean;
  toggleFavorite: (product: Product) => void;
  clearFavorites: () => void;
  saveProfile: (profile: CustomerProfile | null) => Promise<void>;
  bootstrapOwner: (username: string, password: string) => Promise<void>;
  loginOwner: (username: string, password: string) => Promise<void>;
  refreshStorageStatus: () => Promise<CloudStorageStatus>;
  updateOwnerCredentials: (
    currentPassword: string | undefined,
    newUsername: string,
    newPassword: string,
  ) => Promise<void>;
  logoutAdmin: () => Promise<void>;
  placeOrder: (order: Order) => Promise<void>;
  trackOrderById: (orderNo: string, verificationPhone?: string) => Promise<OrderTrackingInfo | null>;
  updateOrder: (orderId: string, patch: Partial<Order>) => Promise<void>;
  cancelCustomerOrder: (order: Order) => Promise<void>;
  deleteOrder: (order: Order, actor?: 'customer' | 'owner') => Promise<void>;
  saveSettings: (patch: Partial<StoreSettings>) => Promise<void>;
  uploadPromoMedia: (dataUrl: string) => Promise<{ url: string; mediaType: 'image' | 'video' }>;
  upsertProduct: (product: Product) => Promise<void>;
  saveProductsOrder: (orderedProducts: Product[]) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  trashedProducts: TrashedProduct[];
  localImagesList: string[];
  saveNewYearOffer: (offer: NewYearOfferConfig) => Promise<void>;
  savePaymentMethodsLocal: (methods: PaymentMethod[]) => Promise<void>;
  restoreProductsFromTrash: (ids: string[] | 'all') => Promise<void>;
  permanentlyDeleteFromTrash: (id: string) => Promise<void>;
  toggleProductOutOfStock: (id: string, outOfStock: boolean) => Promise<void>;
  refreshLocalOverrides: () => Promise<void>;
  upsertCategory: (category: Category) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  addCredentialManager: (
    username: string,
    password: string,
    name: string,
    role?: 'manager' | 'owner',
  ) => Promise<void>;
  toggleCredentialManager: (uid: string, active: boolean) => Promise<void>;
  removeCredentialManager: (uid: string) => Promise<void>;
  createCloudBackup: (trigger?: 'auto' | 'manual', label?: string) => Promise<StoreBackupMeta>;
  restoreCloudBackup: (backupId: string) => Promise<{ productsRestored: number; categoriesRestored: number }>;
  importBackupPayload: (rawJson: unknown) => Promise<{ productsRestored: number; categoriesRestored: number }>;
  downloadCloudBackup: (backupId?: string) => Promise<void>;
  cachedCatalogBackupInfo: {
    productsCount: number;
    categoriesCount: number;
    cachedAt: string | null;
  };
  getAdminAuthHeader: (forceRefresh?: boolean) => Promise<string | null>;
  dataProvider: 'appwrite';
  resetAllData: () => Promise<void>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const initialSettings: StoreSettings = {
  storeName: 'New Tech',
  tagline: 'صوت نقي · جودة عالية',
  logo: '/store-images/77388404f5ea.jpg',
  announce: 'New Tech -نـيـو تـــيـــك',
  currency: 'ج.م',
  deliveryFee: 50,
  freeFrom: 0,
  heroBadge: 'مجموعة 2026',
  heroTitle: 'New Tech-نــيــو تيـك',
  heroAccent: 'أهلاً بك في نيو تك.. وجهتك المتكاملة لكل حلول الصوت',
  heroText:
    'سماعات، امبليفايرات ،مايكات، وإكسسوارات صوت بجودة احترافية — مع توصيل سريع لكل المحافظات.',
  heroImage: '/store-images/8e995203a8c0.png',
  heroCta: 'تسوّق الآن',
  heroCta2: 'أجهزة الأمبليفاير',
  catsTitle: 'تسوّق حسب التصنيف',
  catsSubtitle: 'اختر ما يناسب استماعك',
  bestTitle: 'الأكثر مبيعًا',
  bestSubtitle: 'اختيارات عملائنا هذا الشهر',
  allTitle: 'كل المنتجات',
  allSubtitle: 'كل ما تحتاجه لصوت أفضل',
  servicesTitle: 'الضمان والخدمات',
  servicesSubtitle: 'كل خدمات ما بعد البيع في مكان واحد',
  services: [],
  supportTitle: 'الدعم الفني',
  supportSubtitle: 'فريقنا جاهز يساعدك تختار الصح — اتصل أو راسلنا في أي وقت',
  supportNote: 'متاحون من علي مدار الأسبوع ، من 10 ص إلى 10 م',
  supportPhones: [],
  footerNote:
    'صور المنتجات من شركة New Tech — كل حلول الصوت والأنظمة الذكية في مكان واحد.. بجودة تستحق الثقة',
  phone: '01148858921',
  whatsapp: '201155776074',
  whatsappButton: true,
  whatsappMessage: 'مرحبًا! أريد الاستفسار عن منتجات {store}.',
  facebookUrl: 'https://www.facebook.com/share/1Cacfjre9W/?mibextid=wwXIfr',
  facebookButton: true,
  paymentMethods: [],
  deliveryMethods: [],
  promoPopupEnabled: false,
  promoPopupTitle: 'عروض وخصومات New Tech الحصرية',
  promoPopupSubtitle: 'استفد الآن من أقوى العروض والخصومات على أنظمة الصوت والسماعات والأمبليفايرات لفترة محدودة.',
  promoPopupBadge: 'عرض خاص',
  promoPopupMediaType: 'image',
  promoPopupMediaUrl: '',
  promoPopupCtaLabel: 'تسوّق العروض الآن',
  promoPopupCtaLink: '/shop',
  promoOffers: [],
};
const initialCategories: Category[] = [];
const initialProducts: Product[] = [];

function normalizeFavoritesList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
        if (out.length >= 100) break;
      }
    }
  }
  return out;
}

function clampStarRating(val: unknown, fallback = 0): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(5, num);
}

function sanitizeProductForCloud(product: Product): Product {
  const sku = String(product.sku || product.id || '').trim().slice(0, 128);
  const id = String(product.id || sku).trim().slice(0, 128) || sku;
  const images = Array.isArray(product.images)
    ? product.images.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 500000).slice(0, 12)
    : [];
  const features = Array.isArray(product.features)
    ? product.features.map((f) => String(f || '').trim()).filter(Boolean).slice(0, 100)
    : [];
  const price = Math.max(1, Number(product.price) || 1);
  const rawOld =
    product.oldPrice !== null && product.oldPrice !== undefined && String(product.oldPrice).trim() !== ''
      ? Number(product.oldPrice)
      : NaN;
  return {
    id,
    sku,
    name: String(product.name || '').trim().slice(0, 240),
    category: String(product.category || 'headphones').trim().slice(0, 128) || 'headphones',
    price,
    oldPrice: Number.isFinite(rawOld) && rawOld > price ? rawOld : null,
    badge: String(product.badge || '').trim().slice(0, 80),
    rating: clampStarRating(product.rating, 4.5),
    ownerRating: clampStarRating(product.ownerRating, 0),
    desc: String(product.desc || '').slice(0, 4000),
    features,
    image: String(product.image || images[0] || '').slice(0, 500000),
    images,
    credit: String(product.credit || 'New Tech').trim().slice(0, 120),
    ...(typeof product.sortOrder === 'number' && Number.isFinite(product.sortOrder)
      ? { sortOrder: Math.max(0, Math.round(product.sortOrder)) }
      : {}),
    createdAt: String(product.createdAt || new Date().toISOString()).slice(0, 64),
  };
}

function deduplicateProducts(list: Product[]): Product[] {
  if (!Array.isArray(list)) return [];
  const seenIds = new Set<string>();
  const uniqueById: Array<{ item: Product; id: string; rawSku: string }> = [];
  const skuCounts = new Map<string, number>();

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || item.sku || '').trim();
    const rawSku = String(item.sku || item.id || '').trim();
    if (!id && !rawSku) continue;
    const dedupId = id || rawSku;
    if (seenIds.has(dedupId)) continue;
    seenIds.add(dedupId);
    const effectiveSku = rawSku || dedupId;
    skuCounts.set(effectiveSku, (skuCounts.get(effectiveSku) || 0) + 1);
    uniqueById.push({ item, id: dedupId, rawSku: effectiveSku });
  }

  // Reserve SKUs for non-colliding items and for items whose id matches their SKU
  // so distinct products sharing a SKU (e.g. D-1018 vs NT-TD30OU) both remain visible
  // with unique storefront routes and cart keys regardless of sort order.
  const usedSkus = new Set<string>();
  const resolvedSkus = new Map<string, string>();
  for (const entry of uniqueById) {
    if ((skuCounts.get(entry.rawSku) || 0) === 1 || entry.id === entry.rawSku) {
      if (!usedSkus.has(entry.rawSku)) {
        resolvedSkus.set(entry.id, entry.rawSku);
        usedSkus.add(entry.rawSku);
      }
    }
  }

  const out: Product[] = [];
  for (const entry of uniqueById) {
    let finalSku = resolvedSkus.get(entry.id);
    if (!finalSku) {
      if (!usedSkus.has(entry.rawSku)) {
        finalSku = entry.rawSku;
      } else if (!usedSkus.has(entry.id)) {
        finalSku = entry.id;
      } else {
        let n = 2;
        while (usedSkus.has(`${entry.id}-${n}`)) n += 1;
        finalSku = `${entry.id}-${n}`;
      }
      usedSkus.add(finalSku);
    }

    const price = Number(entry.item.price) || 0;
    const rawOld =
      entry.item.oldPrice !== null &&
      entry.item.oldPrice !== undefined &&
      String(entry.item.oldPrice).trim() !== ''
        ? Number(entry.item.oldPrice)
        : NaN;
    out.push({
      ...entry.item,
      id: entry.id,
      sku: finalSku,
      category: String(entry.item.category || '').trim() || 'headphones',
      oldPrice: Number.isFinite(rawOld) && rawOld > price ? rawOld : null,
    });
  }
  return out;
}

function sanitizeCategoryForCloud(cat: Category): Category {
  const key = String(cat.key || cat.id || '').trim().slice(0, 128);
  const id = String(cat.id || key).trim().slice(0, 128) || key;
  return {
    id,
    key,
    label: String(cat.label || key).trim().slice(0, 160),
    blurb: String(cat.blurb || '').slice(0, 240),
    icon: String(cat.icon || 'other').slice(0, 60),
    iconImage: String(cat.iconImage || '').slice(0, 500000),
    order: Math.max(0, Math.min(1000, Number(cat.order) || 0)),
    parent: String(cat.parent || '').slice(0, 128),
  };
}

const ALLOWED_SETTINGS_KEYS: Array<keyof StoreSettings | 'updatedAt'> = [
  'storeName', 'tagline', 'logo', 'announce', 'currency',
  'deliveryFee', 'freeFrom', 'heroBadge', 'heroTitle', 'heroAccent',
  'heroText', 'heroImage', 'heroCta', 'heroCta2', 'catsTitle',
  'catsSubtitle', 'bestTitle', 'bestSubtitle', 'allTitle', 'allSubtitle',
  'servicesTitle', 'servicesSubtitle', 'services', 'supportTitle',
  'supportSubtitle', 'supportNote', 'supportPhones', 'footerNote',
  'phone', 'whatsapp', 'whatsappButton', 'whatsappMessage',
  'facebookUrl', 'facebookButton', 'paymentMethods', 'deliveryMethods',
  'androidPackageName', 'androidSha256',
  'promoPopupEnabled', 'promoPopupTitle', 'promoPopupSubtitle', 'promoPopupBadge',
  'promoPopupMediaType', 'promoPopupMediaUrl', 'promoPopupCtaLabel', 'promoPopupCtaLink',
  'promoOffers', 'updatedAt',
];

function sanitizePromoOffersForCloud(list: unknown): PromoOfferSlide[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is PromoOfferSlide => Boolean(item && typeof item === 'object'))
    .slice(0, 12)
    .map((item, idx) => ({
      id: String(item.id || `offer-${idx + 1}`).trim().slice(0, 80) || `offer-${idx + 1}`,
      enabled: item.enabled !== false,
      badge: String(item.badge || '').slice(0, 80),
      title: String(item.title || '').slice(0, 160),
      subtitle: String(item.subtitle || '').slice(0, 600),
      mediaType: item.mediaType === 'video' ? 'video' : 'image',
      mediaUrl: String(item.mediaUrl || '').slice(0, 500000),
      ctaLabel: String(item.ctaLabel || '').slice(0, 80),
      ctaLink: String(item.ctaLink || '').slice(0, 400),
    }));
}

function sanitizeSettingsForCloud(raw: StoreSettings): StoreSettings {
  const out: Record<string, unknown> = { ...initialSettings };
  const record = raw as unknown as Record<string, unknown>;
  for (const key of ALLOWED_SETTINGS_KEYS) {
    if (record[key] !== undefined) {
      out[key] = record[key];
    }
  }
  out.storeName = String(raw.storeName || 'New Tech').trim().slice(0, 120) || 'New Tech';
  if (raw.promoPopupEnabled !== undefined) out.promoPopupEnabled = Boolean(raw.promoPopupEnabled);
  if (raw.promoPopupTitle !== undefined) out.promoPopupTitle = String(raw.promoPopupTitle || '').slice(0, 160);
  if (raw.promoPopupSubtitle !== undefined) out.promoPopupSubtitle = String(raw.promoPopupSubtitle || '').slice(0, 600);
  if (raw.promoPopupBadge !== undefined) out.promoPopupBadge = String(raw.promoPopupBadge || '').slice(0, 80);
  if (raw.promoPopupMediaType !== undefined) {
    out.promoPopupMediaType = raw.promoPopupMediaType === 'video' ? 'video' : 'image';
  }
  if (raw.promoPopupMediaUrl !== undefined) {
    out.promoPopupMediaUrl = String(raw.promoPopupMediaUrl || '').slice(0, 600000);
  }
  if (raw.promoPopupCtaLabel !== undefined) out.promoPopupCtaLabel = String(raw.promoPopupCtaLabel || '').slice(0, 80);
  if (raw.promoPopupCtaLink !== undefined) out.promoPopupCtaLink = String(raw.promoPopupCtaLink || '').slice(0, 400);
  if (raw.promoOffers !== undefined) out.promoOffers = sanitizePromoOffersForCloud(raw.promoOffers);
  if (Array.isArray(raw.paymentMethods)) {
    // Store full extended payment method cards inside existing Appwrite store_settings.paymentMethodsJson (50KB string attribute).
    out.paymentMethods = raw.paymentMethods;
  }
  out.updatedAt = String(raw.updatedAt || new Date().toISOString()).slice(0, 64);
  return out as unknown as StoreSettings;
}

function sortProductsNewestFirst(list: Product[]): Product[] {
  return sortProductsForDisplay(list);
}

export function StoreProvider({
  children,
  mode = 'store',
}: {
  children: React.ReactNode;
  mode?: 'store' | 'admin';
}) {
  const cachedCatalogInit = useMemo(() => readPublicCatalogCache(), []);

  const [settings, setSettings] = useState<StoreSettings>(() =>
    cachedCatalogInit?.settings ? { ...initialSettings, ...cachedCatalogInit.settings } : initialSettings,
  );
  const [categories, setCategories] = useState<Category[]>(() =>
    Array.isArray(cachedCatalogInit?.categories) ? cachedCatalogInit.categories : initialCategories,
  );
  const [products, setProducts] = useState<Product[]>(() =>
    Array.isArray(cachedCatalogInit?.products)
      ? sortProductsForDisplay(deduplicateProducts(cachedCatalogInit.products))
      : initialProducts,
  );
  const [cart, setCart] = useState<CartItem[]>(() => readLocalStorageJson<CartItem[]>(SESSION_KEYS.cart, []));
  const [favorites, setFavorites] = useState<string[]>(() => {
    const localFavs = normalizeFavoritesList(readLocalStorageJson<string[]>(FAVORITES_STORAGE_KEY, []));
    const sessionFavs = normalizeFavoritesList(readSessionCache<string[]>(SESSION_KEYS.favorites, []));
    return normalizeFavoritesList([...localFavs, ...sessionFavs]);
  });
  const [customerOrders, setCustomerOrders] = useState<Order[]>(() =>
    readLocalStorageJson<Order[]>(SESSION_KEYS.orders, []),
  );
  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [trashedProducts, setTrashedProducts] = useState<TrashedProduct[]>([]);
  const [localImagesList, setLocalImagesList] = useState<string[]>([]);
  const localOverridesRef = useRef<{
    excludedIds: Set<string>;
    outOfStockIds: Set<string>;
    paymentMethods?: PaymentMethod[];
  }>({
    excludedIds: new Set<string>(),
    outOfStockIds: new Set<string>(),
  });
  const [managers, setManagers] = useState<ManagerRecord[]>([]);
  const [credentialManagers, setCredentialManagers] = useState<AdminUserRecord[]>([]);
  const [backups, setBackups] = useState<StoreBackupMeta[]>([]);
  const [profile, setProfile] = useState<CustomerProfile | null>(() =>
    readLocalStorageJson<CustomerProfile | null>(SESSION_KEYS.profile, null),
  );
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [isCloudAdmin, setIsCloudAdmin] = useState(false);

  // Active non-admin verified customer UID (empty for guests and admin sessions so
  // customer-facing "My Orders" never exposes another customer's or store-wide orders).
  const activeCustomerUid = useMemo(
    () => (!isCloudAdmin && !adminSession && cloudUser?.emailVerified && cloudUser?.uid ? cloudUser.uid : ''),
    [isCloudAdmin, adminSession, cloudUser?.emailVerified, cloudUser?.uid],
  );

  const scopedCustomerOrders = useMemo(() => {
    const byNo = new Map<string, Order>();
    for (const ord of customerOrders) {
      if (!ord || typeof ord !== 'object') continue;
      const orderUid = String(ord.customerUid || '').trim();
      if (orderUid) {
        if (!activeCustomerUid || orderUid !== activeCustomerUid) continue;
      }
      const key = String(ord.orderNo || ord.id || '').trim().toUpperCase();
      if (!key) continue;
      if (!byNo.has(key)) {
        byNo.set(key, ord);
      }
    }
    return [...byNo.values()].sort(
      (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
    );
  }, [customerOrders, activeCustomerUid]);

  const [ownerStatus] = useState<{
    configured: boolean;
    envLocked: boolean;
    loaded: boolean;
  }>({
    configured: true,
    envLocked: false,
    loaded: true,
  });

  const serverCatalogRef = useRef<{
    settings: StoreSettings | null;
    categories: Category[];
    products: Product[];
  }>({
    settings: cachedCatalogInit?.settings || null,
    categories: cachedCatalogInit?.categories || [],
    products: cachedCatalogInit?.products || [],
  });
  const hasCloudSettingsRef = useRef(false);
  const wasOfflineRef = useRef(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const serverSessionRef = useRef<{ token: string; expiresAt: number } | null>(null);
  const serverSessionInFlightRef = useRef<Promise<string | null> | null>(null);

  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>({
    isCloudAdmin: false,
    cloudLoaded: Boolean(cachedCatalogInit),
    hasCloudSettings: Boolean(cachedCatalogInit?.settings),
    cloudProductsCount: cachedCatalogInit?.products?.length || 0,
    cloudCategoriesCount: cachedCatalogInit?.categories?.length || 0,
    syncing: false,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    hasPendingWrites: false,
    fromCache: false,
    quotaExceeded: false,
    storageStatus: 'available',
    emailPasswordEnabled: true,
    lastSyncedAt: null,
    lastBackupAt: null,
    catalogSource: cachedCatalogInit ? 'local-cache' : undefined,
  });

  const [toast, setToast] = useState<string | null>(null);
  const [categoriesDrawerOpen, setCategoriesDrawerOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [sharingProduct, setSharingProduct] = useState<Product | null>(null);
  const [promoPreviewOpen, setPromoPreviewOpen] = useState(false);

  useEffect(() => writeLocalStorageJson(SESSION_KEYS.cart, cart), [cart]);
  useEffect(() => {
    writeLocalStorageJson(FAVORITES_STORAGE_KEY, favorites);
    writeSessionCache(SESSION_KEYS.favorites, favorites);
  }, [favorites]);
  useEffect(() => {
    if (!authReady) return;
    const sanitizedForStorage = scopedCustomerOrders.map((o) => ({
      ...o,
      paymentProof: '', // Never persist receipt images in browser localStorage
    }));
    writeLocalStorageJson(SESSION_KEYS.orders, sanitizedForStorage);
  }, [authReady, scopedCustomerOrders]);
  useEffect(() => writeLocalStorageJson(SESSION_KEYS.profile, profile), [profile]);

  // Lock in peak local catalog snapshot & clear legacy v1/v2 cache copies
  useEffect(() => {
    if (cachedCatalogInit?.products?.length) {
      preservePeakLocalCatalog({
        settings: cachedCatalogInit.settings,
        categories: cachedCatalogInit.categories || [],
        products: cachedCatalogInit.products,
      });
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('newtech_public_catalog_cache_v1');
        localStorage.removeItem('newtech_public_catalog_cache_v2');
      }
    } catch {
      // ignore
    }
  }, [cachedCatalogInit]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshStorageStatus = useCallback(async () => {
    const status = await checkCloudStorageAvailability(true);
    setCloudSyncState((prev) => ({ ...prev, storageStatus: status }));
    return status;
  }, []);

  // Network online/offline tracking
  useEffect(() => {
    const handleOnline = () => {
      setCloudSyncState((prev) => ({ ...prev, online: true }));
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        notify('عاد الاتصال بالإنترنت — جارٍ مزامنة البيانات مع Appwrite Cloud…');
      }
      void refreshStorageStatus();
    };
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setCloudSyncState((prev) => ({ ...prev, online: false }));
      notify('انقطع اتصال الإنترنت — التعديلات تُحفظ مؤقتًا حتى عودة الاتصال');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [notify, refreshStorageStatus]);

  // Public catalog loader: Multi-level Cache (L1 memory -> L2 IndexedDB -> L3 localStorage) + SWR + Appwrite primary source
  useEffect(() => {
    let cancelled = false;
    let hasAppliedLiveCloud = false;
    let quotaBackoffUntil = 0;

    let lastOfflineNoticeAt = 0;
    const notifyAppwriteUnavailable = () => {
      if (cancelled) return;
      const now = Date.now();
      if (now - lastOfflineNoticeAt < 30_000) return;
      lastOfflineNoticeAt = now;
      notify('تعذّر الاتصال بخادم Appwrite — يتم عرض آخر نسخة محفوظة للقراءة فقط');
    };

    const applyServerPublicFallback = async (force = false): Promise<boolean> => {
      try {
        const localMeta = readCatalogMeta();
        const formatUpgrading = (localMeta?.cacheFormat || 1) < CATALOG_CACHE_FORMAT;
        const headers: Record<string, string> = {};
        if (localMeta?.etag && !formatUpgrading) {
          headers['If-None-Match'] = localMeta.etag;
        }
        const resp = await fetch('/api/store/public', {
          cache: formatUpgrading ? 'no-cache' : 'default',
          headers,
        });
        if (resp.status === 304) {
          if (cancelled) return true;
          setCloudSyncState((prev) => ({
            ...prev,
            cloudLoaded: true,
            fromCache: false,
            syncing: false,
            catalogSource: 'appwrite-cache',
          }));
          return true;
        }
        if (!resp.ok || cancelled || (!force && hasAppliedLiveCloud)) return false;
        const responseEtag = resp.headers.get('ETag') || undefined;
        const data = (await resp.json()) as {
          source?: 'appwrite-live' | 'appwrite-cache' | 'offline-fallback';
          quotaExceeded?: boolean;
          lastSyncedAt?: string;
          updatedAt?: string;
          settings?: Partial<StoreSettings>;
          categories?: Category[];
          products?: Product[];
          cacheVersion?: number;
        };
        if (cancelled || (!force && hasAppliedLiveCloud)) return false;
        const srvSettings = data.settings ? { ...initialSettings, ...data.settings } : null;
        const srvCats = Array.isArray(data.categories)
          ? [...data.categories].sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
          : [];
        const srvProds = Array.isArray(data.products)
          ? sortProductsNewestFirst(deduplicateProducts(data.products))
          : [];
        if (!srvProds.length && !srvCats.length && !srvSettings) return false;
        const isAppwriteBacked = data.source === 'appwrite-live' || data.source === 'appwrite-cache';
        if (srvSettings) {
          hasCloudSettingsRef.current = true;
          setSettings(srvSettings);
        }
        if (srvCats.length) {
          setCategories(srvCats);
        }
        if (srvProds.length) {
          setProducts(srvProds);
        }
        serverCatalogRef.current = {
          settings: srvSettings || serverCatalogRef.current.settings,
          categories: srvCats.length ? srvCats : serverCatalogRef.current.categories,
          products: srvProds.length ? srvProds : serverCatalogRef.current.products,
        };
        const syncedAt = data.lastSyncedAt || data.updatedAt || new Date().toISOString();
        void writeMultiLevelCatalogCache(
          {
            settings: serverCatalogRef.current.settings,
            categories: serverCatalogRef.current.categories,
            products: serverCatalogRef.current.products,
          },
          {
            serverVersion: data.cacheVersion,
            etag: responseEtag,
            updatedAt: syncedAt,
          },
        );
        setCloudSyncState((prev) => ({
          ...prev,
          cloudLoaded: true,
          fromCache: !isAppwriteBacked,
          syncing: false,
          quotaExceeded: Boolean(data.quotaExceeded),
          catalogSource: data.source || 'appwrite-cache',
          hasCloudSettings: Boolean(serverCatalogRef.current.settings || srvSettings),
          cloudProductsCount: srvProds.length,
          cloudCategoriesCount: srvCats.length,
          lastSyncedAt: syncedAt,
        }));
        return srvProds.length > 0;
      } catch {
        return false;
      }
    };

    const applyCloudCatalogResult = (
      res: {
        settings: Partial<StoreSettings> | null;
        categories: Category[];
        products: Product[];
      },
      serverVersion?: number,
    ) => {
      hasAppliedLiveCloud = true;
      const excluded = localOverridesRef.current.excludedIds;
      const oos = localOverridesRef.current.outOfStockIds;
      const filteredProds = deduplicateProducts(res.products)
        .filter(
          (p) =>
            !excluded.has(String(p.id || '').trim()) &&
            !excluded.has(String(p.sku || '').trim()),
        )
        .map((p) => ({
          ...p,
          outOfStock:
            Boolean(p.outOfStock) ||
            oos.has(String(p.id || '').trim()) ||
            oos.has(String(p.sku || '').trim()),
        }));
      const srvSettings = res.settings ? { ...initialSettings, ...res.settings } : null;
      if (srvSettings) {
        hasCloudSettingsRef.current = true;
        setSettings((prev) => {
          const localPayments = localOverridesRef.current.paymentMethods;
          const prevHasExtended = Array.isArray(prev.paymentMethods)
            && prev.paymentMethods.some((m) => Boolean(m.logo || m.paymentUrl || m.checkoutUrl));
          return {
            ...srvSettings,
            // Always preserve local New Year 2027 config & local payment cards (never stored on Appwrite).
            newYearOffer: prev.newYearOffer || srvSettings.newYearOffer,
            paymentMethods: localPayments?.length
              ? localPayments
              : prevHasExtended
                ? prev.paymentMethods
                : srvSettings.paymentMethods,
          };
        });
      }
      if (res.categories.length) setCategories(res.categories);
      if (filteredProds.length || res.products.length > 0) setProducts(filteredProds);
      serverCatalogRef.current = {
        settings: srvSettings || serverCatalogRef.current.settings,
        categories: res.categories.length ? res.categories : serverCatalogRef.current.categories,
        products: filteredProds.length ? filteredProds : serverCatalogRef.current.products,
      };
      void writeMultiLevelCatalogCache(
        {
          settings: serverCatalogRef.current.settings,
          categories: serverCatalogRef.current.categories,
          products: serverCatalogRef.current.products,
        },
        {
          serverVersion,
          updatedAt: srvSettings?.updatedAt || new Date().toISOString(),
        },
      );
      setCloudSyncState((prev) => ({
        ...prev,
        cloudLoaded: true,
        fromCache: false,
        syncing: false,
        hasCloudSettings: Boolean(srvSettings || serverCatalogRef.current.settings),
        cloudProductsCount: res.products.length || serverCatalogRef.current.products.length,
        cloudCategoriesCount: res.categories.length || serverCatalogRef.current.categories.length,
        lastSyncedAt: new Date().toISOString(),
        catalogSource: 'appwrite-live',
      }));
    };

    const fetchLiveFromAppwrite = async (serverVersion?: number) => {
      if (Date.now() < quotaBackoffUntil || cancelled) return;
      if (!cancelled) {
        setCloudSyncState((prev) => ({ ...prev, syncing: true }));
      }
      try {
        const res = await fetchAppwritePublicCatalog();
        if (cancelled) return;
        quotaBackoffUntil = 0;
        if (res.products.length > 0 || res.categories.length > 0) {
          applyCloudCatalogResult(res, serverVersion);
          setCloudSyncState((prev) => ({ ...prev, quotaExceeded: false, syncing: false }));
          return;
        }
        // Appwrite returned empty — check Appwrite-backed server snapshot only (never static public fallback JSON)
        const serverOk = await applyServerPublicFallback();
        if (!serverOk && !cancelled) {
          notifyAppwriteUnavailable();
        }
        if (!cancelled) {
          setCloudSyncState((prev) => ({
            ...prev,
            cloudLoaded: true,
            fromCache: !serverOk,
            catalogSource: serverOk ? prev.catalogSource : 'offline-fallback',
            syncing: false,
          }));
        }
      } catch (err) {
        const quotaHit = isAppwriteBandwidthOrQuotaError(err);
        if (quotaHit) {
          quotaBackoffUntil = Date.now() + 15 * 60 * 1000;
        }
        // Keep existing L1/L2/L3 cached copy intact (read-only) when Appwrite errors or exceeds quota;
        // check Appwrite-backed server endpoint if we still have zero products displayed.
        let recovered = false;
        if (serverCatalogRef.current.products.length === 0) {
          recovered = await applyServerPublicFallback();
        }
        if (!recovered) {
          notifyAppwriteUnavailable();
        }
        if (!cancelled) {
          setCloudSyncState((prev) => ({
            ...prev,
            cloudLoaded: true,
            fromCache: true,
            catalogSource: 'offline-fallback',
            syncing: false,
            quotaExceeded: quotaHit || prev.quotaExceeded,
          }));
        }
      }
    };

    const bootstrapCatalog = async () => {
      // Public storefront: hydrate instantly from last valid L1/L2/L3 cache (read-only), then
      // always sync from Appwrite-backed /api/store/public (never /catalog-fallback.json).
      if (mode !== 'admin') {
        let localForceVer = 0;
        try {
          if (typeof localStorage !== 'undefined') {
            localForceVer = Number(localStorage.getItem('newtech_cache_version') || 0) || 0;
          }
        } catch {
          localForceVer = 0;
        }
        const cached = await readMultiLevelCatalogCache();
        if (cancelled) return;
        const cachedVer = Number(cached?.version || 0) || 0;
        const cacheIsFreshAgainstAdmin = !localForceVer || (cached?.updatedAt ? new Date(cached.updatedAt).getTime() >= localForceVer : cachedVer >= localForceVer);
        if (cacheIsFreshAgainstAdmin && cached && (cached.products.length > 0 || cached.categories.length > 0)) {
          if (cached.settings && !hasCloudSettingsRef.current) {
            setSettings((prev) => ({ ...prev, ...cached.settings }));
          }
          if (cached.categories.length) {
            setCategories((prev) => (prev.length >= cached.categories.length ? prev : cached.categories));
          }
          if (cached.products.length) {
            const sorted = sortProductsNewestFirst(deduplicateProducts(cached.products));
            setProducts((prev) => (prev.length >= sorted.length ? prev : sorted));
          }
          serverCatalogRef.current = {
            settings: cached.settings || serverCatalogRef.current.settings,
            categories: cached.categories.length ? cached.categories : serverCatalogRef.current.categories,
            products: cached.products.length ? cached.products : serverCatalogRef.current.products,
          };
          setCloudSyncState((prev) => ({
            ...prev,
            cloudLoaded: true,
            fromCache: true,
            catalogSource: 'local-cache',
            hasCloudSettings: prev.hasCloudSettings || Boolean(cached.settings),
            cloudProductsCount: Math.max(prev.cloudProductsCount, cached.products.length),
            cloudCategoriesCount: Math.max(prev.cloudCategoriesCount, cached.categories.length),
          }));

          // Check lightweight /api/store/cache-version first before downloading /api/store/public
          const localMeta = readCatalogMeta();
          const remoteVer = await checkServerCacheVersion(true);
          if (cancelled) return;
          const evalState = evaluateCatalogFreshness(cached, remoteVer?.version);
          if (
            remoteVer &&
            localMeta?.serverVersion &&
            remoteVer.version === localMeta.serverVersion &&
            evalState.state === 'fresh'
          ) {
            setCloudSyncState((prev) => ({
              ...prev,
              cloudLoaded: true,
              fromCache: false,
              syncing: false,
              catalogSource: 'appwrite-cache',
            }));
            return;
          }
        }
        const ok = await applyServerPublicFallback(true);
        if (!ok && !cancelled) {
          notifyAppwriteUnavailable();
          setCloudSyncState((prev) => ({
            ...prev,
            cloudLoaded: true,
            fromCache: true,
            syncing: false,
            catalogSource: 'offline-fallback',
          }));
        }
        return;
      }

      // Admin dashboard: hydrate from cache immediately, then always sync live with Appwrite.
      const cached = await readMultiLevelCatalogCache();
      if (cancelled) return;

      if (cached && (cached.products.length > 0 || cached.categories.length > 0)) {
        if (cached.settings && !hasCloudSettingsRef.current) {
          setSettings((prev) => ({ ...prev, ...cached.settings }));
        }
        if (cached.categories.length) {
          setCategories((prev) => (prev.length >= cached.categories.length ? prev : cached.categories));
        }
        if (cached.products.length) {
          const sorted = sortProductsNewestFirst(deduplicateProducts(cached.products));
          setProducts((prev) => (prev.length >= sorted.length ? prev : sorted));
        }
        serverCatalogRef.current = {
          settings: cached.settings || serverCatalogRef.current.settings,
          categories: cached.categories.length ? cached.categories : serverCatalogRef.current.categories,
          products: cached.products.length ? cached.products : serverCatalogRef.current.products,
        };
        setCloudSyncState((prev) => ({
          ...prev,
          cloudLoaded: true,
          fromCache: true,
          hasCloudSettings: prev.hasCloudSettings || Boolean(cached.settings),
          cloudProductsCount: Math.max(prev.cloudProductsCount, cached.products.length),
          cloudCategoriesCount: Math.max(prev.cloudCategoriesCount, cached.categories.length),
        }));
      }

      const remoteVer = await checkServerCacheVersion(true);
      if (cancelled) return;
      const localAdminMeta = readCatalogMeta();
      const adminEval = evaluateCatalogFreshness(cached, remoteVer?.version);
      if (
        cached &&
        cached.products.length > 0 &&
        remoteVer &&
        localAdminMeta?.serverVersion &&
        remoteVer.version === localAdminMeta.serverVersion &&
        adminEval.state === 'fresh'
      ) {
        // AdminPage already loads authoritative catalog via warm /api/admin/catalog; avoid duplicate full scan
        return;
      }
      await applyServerPublicFallback(true);
    };

    void bootstrapCatalog();

    if (mode !== 'admin') {
      const refreshStoreFromServer = async (_reason?: CacheInvalidationReason, _version?: number) => {
        if (cancelled) return;
        const ok = await applyServerPublicFallback(true);
        if (!ok && !cancelled) {
          notifyAppwriteUnavailable();
          setCloudSyncState((prev) => ({
            ...prev,
            fromCache: true,
            catalogSource: 'offline-fallback',
          }));
        }
      };
      const unsubStaticSync = subscribeAppwriteCatalog({
        onSettingsChanged: () => void refreshStoreFromServer('settings-updated'),
        onCategoriesChanged: () => void refreshStoreFromServer('category-updated'),
        onProductsChanged: () => void refreshStoreFromServer('product-updated'),
        onCacheInvalidated: (reason, version) => void refreshStoreFromServer(reason, version),
      });
      return () => {
        cancelled = true;
        unsubStaticSync();
      };
    }

    const reloadFromAppwrite = (reason?: CacheInvalidationReason, version?: number) => {
      if (reason) {
        markLocalCacheStale(reason);
      }
      // Pull from server warm cache / ETag instead of forcing a duplicate client-side Appwrite full scan
      void applyServerPublicFallback(true);
      void version;
    };

    const unsubRealtime = subscribeAppwriteCatalog({
      onSettingsChanged: () => reloadFromAppwrite('settings-updated'),
      onCategoriesChanged: () => reloadFromAppwrite('category-updated'),
      onProductsChanged: () => reloadFromAppwrite('product-updated'),
      onCacheInvalidated: (reason, version) => reloadFromAppwrite(reason || 'manual', version),
    });

    return () => {
      cancelled = true;
      unsubRealtime();
    };
  }, [mode]);

  // Appwrite Auth session resolver
  useEffect(() => {
    let cancelled = false;
    resolveAppwriteSession()
      .then((res) => {
        if (cancelled) return;
        setAuthReady(true);
        if (res.user) {
          setCloudUser({
            uid: res.user.uid,
            email: res.user.email,
            displayName: res.user.name,
            emailVerified: res.user.emailVerified,
          });
        } else {
          setCloudUser(null);
        }
        setIsCloudAdmin(Boolean(res.adminSession));
        setCloudSyncState((prev) => ({
          ...prev,
          isCloudAdmin: Boolean(res.adminSession),
          emailPasswordEnabled: true,
        }));
        setAdminSession(res.adminSession);
        if (res.profile) {
          const remoteFavs = normalizeFavoritesList(res.profile.favorites);
          if (remoteFavs.length) {
            setFavorites((prev) => normalizeFavoritesList([...remoteFavs, ...prev]));
          }
          setProfile(res.profile);
        }
      })
      .catch(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const clearServerSessionToken = useCallback(() => {
    serverSessionRef.current = null;
    serverSessionInFlightRef.current = null;
  }, []);

  const exchangeJwtForServerSession = useCallback(async (jwt: string): Promise<string | null> => {
    if (!jwt) return null;
    if (serverSessionInFlightRef.current) return serverSessionInFlightRef.current;
    const p = (async () => {
      try {
        const resp = await fetch('/api/auth/session', {
          method: 'POST',
          headers: {
            Authorization: `Bearer aw:${jwt}`,
          },
          cache: 'no-store',
        });
        if (!resp.ok) return null;
        const data = (await resp.json().catch(() => null)) as {
          token?: string;
          expiresAt?: number;
        } | null;
        if (!data?.token) return null;
        serverSessionRef.current = {
          token: data.token,
          expiresAt:
            typeof data.expiresAt === 'number' && data.expiresAt > Date.now()
              ? data.expiresAt - 60_000
              : Date.now() + 11 * 60 * 60 * 1000,
        };
        return data.token;
      } catch {
        return null;
      } finally {
        serverSessionInFlightRef.current = null;
      }
    })();
    serverSessionInFlightRef.current = p;
    return p;
  }, []);

  // Exchange active Appwrite admin session for an in-memory same-origin signed token
  useEffect(() => {
    if (!authReady || !isCloudAdmin || !adminSession) {
      return;
    }
    if (serverSessionRef.current && serverSessionRef.current.expiresAt > Date.now()) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const jwt = await createAppwriteJWT(false);
        if (!cancelled && jwt) {
          await exchangeJwtForServerSession(jwt);
        }
      } catch {
        // Handled lazily by getAdminAuthHeader on next admin request
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, isCloudAdmin, adminSession, exchangeJwtForServerSession]);

  const getAdminAuthHeader = useCallback(async (forceRefresh = false): Promise<string | null> => {
    if (!forceRefresh && serverSessionRef.current && serverSessionRef.current.expiresAt > Date.now()) {
      return `Bearer ${serverSessionRef.current.token}`;
    }
    if (forceRefresh) {
      clearServerSessionToken();
    }
    try {
      const jwt = await createAppwriteJWT(forceRefresh);
      const exchanged = await exchangeJwtForServerSession(jwt);
      if (exchanged) {
        return `Bearer ${exchanged}`;
      }
      return `Bearer aw:${jwt}`;
    } catch {
      return null;
    }
  }, [clearServerSessionToken, exchangeJwtForServerSession]);

  const applyLocalOverridesSnapshot = useCallback(
    (payload: {
      trashedProducts?: TrashedProduct[];
      permanentlyExcludedIds?: string[];
      outOfStockIds?: string[];
      newYearOffer?: NewYearOfferConfig | null;
      paymentMethods?: PaymentMethod[] | null;
      localImages?: string[];
    }) => {
      const nextTrash = Array.isArray(payload.trashedProducts) ? payload.trashedProducts : [];
      const permExcluded = Array.isArray(payload.permanentlyExcludedIds)
        ? payload.permanentlyExcludedIds.map((v) => String(v || '').trim()).filter(Boolean)
        : [];
      const oosIds = Array.isArray(payload.outOfStockIds)
        ? payload.outOfStockIds.map((v) => String(v || '').trim()).filter(Boolean)
        : [];
      const excludedSet = new Set<string>([
        ...permExcluded,
        ...nextTrash.flatMap((t) => [
          String(t.product?.id || '').trim(),
          String(t.product?.sku || '').trim(),
        ]),
      ]);
      const oosSet = new Set<string>(oosIds);
      const nextLocalPayments = Array.isArray(payload.paymentMethods) && payload.paymentMethods.length > 0
        ? payload.paymentMethods
        : localOverridesRef.current.paymentMethods;
      localOverridesRef.current = {
        excludedIds: excludedSet,
        outOfStockIds: oosSet,
        paymentMethods: nextLocalPayments,
      };
      setTrashedProducts(nextTrash);
      if (Array.isArray(payload.localImages)) {
        setLocalImagesList(payload.localImages);
      }
      if ((payload.newYearOffer && typeof payload.newYearOffer === 'object') || (Array.isArray(payload.paymentMethods) && payload.paymentMethods.length > 0)) {
        setSettings((prev) => ({
          ...prev,
          ...(payload.newYearOffer && typeof payload.newYearOffer === 'object'
            ? { newYearOffer: payload.newYearOffer || undefined }
            : {}),
          ...(Array.isArray(payload.paymentMethods) && payload.paymentMethods.length > 0
            ? { paymentMethods: payload.paymentMethods }
            : {}),
        }));
      }
      setProducts((prev) =>
        deduplicateProducts(prev)
          .filter(
            (p) =>
              !excludedSet.has(String(p.id || '').trim()) &&
              !excludedSet.has(String(p.sku || '').trim()),
          )
          .map((p) => ({
            ...p,
            outOfStock:
              oosSet.has(String(p.id || '').trim()) ||
              oosSet.has(String(p.sku || '').trim()),
          })),
      );
    },
    [],
  );

  const refreshLocalOverrides = useCallback(async () => {
    if (!isCloudAdmin) return;
    try {
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) return;
      const res = await fetch('/api/admin/local-overrides', {
        headers: { Authorization: authHeader },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        trashedProducts?: TrashedProduct[];
        permanentlyExcludedIds?: string[];
        outOfStockIds?: string[];
        newYearOffer?: NewYearOfferConfig | null;
        paymentMethods?: PaymentMethod[] | null;
        localImages?: string[];
      };
      applyLocalOverridesSnapshot(json);
    } catch {
      // ignore if offline
    }
  }, [isCloudAdmin, getAdminAuthHeader, applyLocalOverridesSnapshot]);

  const refreshAdminLists = useCallback(async () => {
    if (!isCloudAdmin) return;
    try {
      const overview = await fetchAppwriteAdminOverview();
      setAdminOrders(overview.orders);
      setManagers(overview.managers);
      setCredentialManagers(overview.credentialManagers);
    } catch {
      // ignore
    }

    if (adminSession?.role === 'owner') {
      try {
        const authHeader = await getAdminAuthHeader();
        if (authHeader) {
          const res = await fetch('/api/appwrite/backups', {
            headers: { Authorization: authHeader },
          });
          if (res.ok) {
            const json = (await res.json()) as { backups?: AppwriteBackupMeta[] };
            const mapped: StoreBackupMeta[] = (json.backups || []).map((b) => ({
              id: b.fileId,
              label: b.name,
              trigger: b.trigger === 'auto' ? 'auto' : 'manual',
              productsCount: b.productsCount,
              categoriesCount: b.categoriesCount,
              chunkCount: 1,
              totalBytes: b.sizeBytes,
              createdAt: b.createdAt,
            }));
            setBackups(mapped);
            if (mapped[0]?.createdAt) {
              setCloudSyncState((prev) => ({ ...prev, lastBackupAt: mapped[0].createdAt }));
            }
          }
        }
      } catch {
        // ignore if static hosting
      }
    }
  }, [isCloudAdmin, adminSession?.role, getAdminAuthHeader, refreshLocalOverrides]);

  const refreshAdminOrdersOnly = useCallback(async () => {
    if (!isCloudAdmin) return;
    try {
      const nextOrders = await fetchAppwriteOrdersOnly();
      setAdminOrders(nextOrders);
    } catch {
      // ignore transient network errors
    }
  }, [isCloudAdmin]);

  useEffect(() => {
    if (!authReady || !isCloudAdmin || !adminSession) {
      setAdminOrders([]);
      setManagers([]);
      setCredentialManagers([]);
      setBackups([]);
      setTrashedProducts([]);
      setLocalImagesList([]);
      return;
    }

    void refreshAdminLists();
    void getAdminAuthHeader().then((hdr) => flushPendingVersionSync(hdr));

    const unsubAppwriteOrders = subscribeAppwriteCatalog({
      onSettingsChanged: () => {},
      onCategoriesChanged: () => {},
      onProductsChanged: () => {},
      onOrdersChanged: () => {
        // Poll ONLY orders collection every 30s — avoids scanning manager_emails & admin_users
        void refreshAdminOrdersOnly();
      },
    });
    return () => unsubAppwriteOrders();
  }, [authReady, isCloudAdmin, adminSession, refreshAdminLists, refreshAdminOrdersOnly, getAdminAuthHeader]);

  useEffect(() => {
    if (!authReady || !activeCustomerUid) return;
    let cancelled = false;
    fetchAppwriteCustomerOrders(activeCustomerUid)
      .then((list) => {
        const verifiedMine = list.filter((o) => String(o.customerUid || '').trim() === activeCustomerUid);
        if (cancelled || !verifiedMine.length) return;
        setCustomerOrders((prev) => {
          const map = new Map<string, Order>();
          for (const o of prev) {
            const uid = String(o.customerUid || '').trim();
            if (!uid || uid === activeCustomerUid) {
              map.set(o.orderNo, o);
            }
          }
          verifiedMine.forEach((o) => map.set(o.orderNo, o));
          return [...map.values()].sort(
            (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
          );
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authReady, activeCustomerUid]);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
    [categories],
  );

  const topCategories = useMemo(() => getRootCategories(sortedCategories), [sortedCategories]);

  const childrenOf = useCallback(
    (parentKey: string) => getChildCategories(sortedCategories, parentKey),
    [sortedCategories],
  );

  const scopeKeys = useCallback(
    (key: string) => getScopeKeys(sortedCategories, key),
    [sortedCategories],
  );

  const catLabel = useCallback(
    (key: string) => sortedCategories.find((c) => c.key === key)?.label || 'منتجات',
    [sortedCategories],
  );

  const money = useCallback((amount: number) => formatMoney(amount, settings.currency), [settings.currency]);

  const addToCart = useCallback(
    (product: Product, qty = 1) => {
      const latestMatch =
        products.find((p) => p.id === product.id) ||
        products.find((p) => p.sku === product.sku);
      if (product.outOfStock || latestMatch?.outOfStock) {
        notify('نفد مخزون هذا المنتج حاليًا ولا يمكن إضافته إلى السلة');
        return;
      }
      const safeQty = Math.max(1, Math.min(99, qty));
      setCart((prev) => {
        const idx = prev.findIndex((item) => item.sku === product.sku);
        if (idx >= 0) {
          return prev.map((item, i) =>
            i === idx ? { ...item, qty: Math.min(99, item.qty + safeQty) } : item,
          );
        }
        return [
          ...prev,
          {
            sku: product.sku,
            name: product.name,
            price: product.price,
            image: product.image,
            qty: safeQty,
          },
        ];
      });
      notify(`تمت إضافة "${product.name}" إلى السلة`);
    },
    [notify, products],
  );

  const updateCartQty = useCallback((sku: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((item) => item.sku !== sku));
      return;
    }
    setCart((prev) =>
      prev.map((item) => (item.sku === sku ? { ...item, qty: Math.min(99, qty) } : item)),
    );
  }, []);

  const removeFromCart = useCallback((sku: string) => {
    setCart((prev) => prev.filter((item) => item.sku !== sku));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const syncFavoritesToCloud = useCallback(
    async (nextFavs: string[]) => {
      if (!cloudUser?.uid || !cloudUser?.emailVerified) return;
      await saveAppwriteCustomerProfile(cloudUser.uid, {
        uid: cloudUser.uid,
        email: profile?.email || cloudUser.email || '',
        name: profile?.name || cloudUser.displayName || '',
        phone: profile?.phone || '',
        city: profile?.city || '',
        address: profile?.address || '',
        favorites: nextFavs,
      }).catch(() => {});
    },
    [profile, cloudUser?.uid, cloudUser?.emailVerified, cloudUser?.email, cloudUser?.displayName],
  );

  const isFavorite = useCallback(
    (sku: string) => Boolean(sku && favorites.includes(sku)),
    [favorites],
  );

  const toggleFavorite = useCallback(
    (product: Product) => {
      const sku = (product.sku || product.id || '').trim();
      if (!sku) return;
      setFavorites((prev) => {
        const exists = prev.includes(sku);
        const next = exists
          ? prev.filter((item) => item !== sku)
          : normalizeFavoritesList([sku, ...prev]);
        notify(exists ? `تمت إزالة "${product.name}" من المفضلة` : `تمت إضافة "${product.name}" إلى المفضلة`);
        void syncFavoritesToCloud(next).catch(() => {});
        return next;
      });
    },
    [notify, syncFavoritesToCloud],
  );

  const clearFavorites = useCallback(() => {
    setFavorites([]);
    notify('تم مسح قائمة المفضلة');
    void syncFavoritesToCloud([]).catch(() => {});
  }, [notify, syncFavoritesToCloud]);

  const shareProduct = useCallback(
    async (product: Product) => {
      const sku = (product.sku || product.id || '').trim();
      const url =
        typeof window !== 'undefined'
          ? `${window.location.origin}/product/${encodeURIComponent(sku)}`
          : `/product/${encodeURIComponent(sku)}`;
      const title = `${product.name} | ${settings.storeName || 'New Tech'}`;
      const text = `${product.name} — ${formatMoney(product.price, settings.currency)}`;

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text, url });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
        }
      }
      setSharingProduct(product);
    },
    [settings.storeName, settings.currency],
  );

  const saveProfile = useCallback(
    async (next: CustomerProfile | null) => {
      setProfile(next);
      if (!next) return;
      if (cloudUser?.uid && cloudUser?.emailVerified) {
        await saveAppwriteCustomerProfile(cloudUser.uid, {
          ...next,
          uid: cloudUser.uid,
          email: next.email || cloudUser.email || '',
          favorites: normalizeFavoritesList(next.favorites ?? favorites),
        });
      }
    },
    [favorites, cloudUser?.uid, cloudUser?.emailVerified, cloudUser?.email],
  );

  // --- Cloud Backups (Appwrite Encrypted Storage + JSON import/export) ---
  const createCloudBackup = useCallback(
    async (trigger: 'auto' | 'manual' = 'manual', customLabel?: string): Promise<StoreBackupMeta> => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لإنشاء نسخة احتياطية');
      }
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) {
        throw new Error('تعذّر التحقق من الجلسة السحابية');
      }
      const res = await fetch('/api/appwrite/backups', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          label: customLabel || (trigger === 'auto' ? 'نسخة تلقائية' : 'نسخة يدوية'),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { backup?: AppwriteBackupMeta; error?: string };
      if (!res.ok || !data.backup) {
        throw new Error(data.error || 'تعذّر إنشاء النسخة الاحتياطية على Appwrite');
      }
      const meta: StoreBackupMeta = {
        id: data.backup.fileId,
        label: data.backup.name,
        trigger: data.backup.trigger === 'auto' ? 'auto' : 'manual',
        productsCount: data.backup.productsCount,
        categoriesCount: data.backup.categoriesCount,
        chunkCount: 1,
        totalBytes: data.backup.sizeBytes,
        createdAt: data.backup.createdAt,
      };
      setBackups((prev) => [meta, ...prev.filter((b) => b.id !== meta.id)].slice(0, 20));
      setCloudSyncState((prev) => ({ ...prev, lastBackupAt: meta.createdAt }));
      return meta;
    },
    [isCloudAdmin, adminSession?.role, getAdminAuthHeader],
  );

  const importBackupPayload = useCallback(
    async (rawJson: unknown) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لاستعادة النسخة الاحتياطية');
      }
      const parsed =
        typeof rawJson === 'string'
          ? (JSON.parse(rawJson) as {
              settings?: StoreSettings;
              categories?: Category[];
              products?: Product[];
            })
          : (rawJson as {
              settings?: StoreSettings;
              categories?: Category[];
              products?: Product[];
            });

      const nextCats = Array.isArray(parsed?.categories)
        ? parsed.categories.map(sanitizeCategoryForCloud)
        : [];
      const nextProds = Array.isArray(parsed?.products)
        ? parsed.products.map(sanitizeProductForCloud)
        : [];

      if (nextProds.length === 0 && nextCats.length === 0) {
        throw new Error('ملف النسخة الاحتياطية فارغ أو غير صالح');
      }

      if (parsed?.settings) {
        const cleanSettings = sanitizeSettingsForCloud(parsed.settings);
        await saveAppwriteSettings(cleanSettings);
        setSettings((prev) => ({ ...prev, ...cleanSettings }));
      }
      for (const cat of nextCats) {
        await upsertAppwriteCategory(cat);
      }
      for (const prod of nextProds) {
        await upsertAppwriteProduct(prod);
      }

      if (nextCats.length) setCategories(nextCats);
      if (nextProds.length) setProducts(sortProductsNewestFirst(nextProds));

      const nextSettingsSnapshot = parsed?.settings
        ? sanitizeSettingsForCloud(parsed.settings)
        : serverCatalogRef.current.settings;
      const nextCatsSnapshot = nextCats.length ? nextCats : categories;
      const nextProdsSnapshot = nextProds.length ? nextProds : products;
      const authHeader = await getAdminAuthHeader();
      const serverVer = await notifyServerCacheInvalidation('backup-restored', authHeader);
      const written = await writeMultiLevelCatalogCache(
        {
          settings: nextSettingsSnapshot,
          categories: nextCatsSnapshot,
          products: nextProdsSnapshot,
        },
        { reason: 'backup-restored', serverVersion: serverVer?.version },
      );
      broadcastCatalogInvalidation('backup-restored', written.version, 'products');

      notify(`تمت استعادة ${nextProds.length} منتج و${nextCats.length} قسم إلى Appwrite Cloud بنجاح`);
      return { productsRestored: nextProds.length, categoriesRestored: nextCats.length };
    },
    [isCloudAdmin, categories, products, notify, getAdminAuthHeader],
  );

  const restoreCloudBackup = useCallback(
    async (backupId: string) => {
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) throw new Error('تعذّر التحقق من الجلسة السحابية');
      const res = await fetch(`/api/appwrite/backups/${encodeURIComponent(backupId)}/restore`, {
        method: 'POST',
        headers: { Authorization: authHeader },
      });
      const json = (await res.json().catch(() => ({}))) as {
        productsRestored?: number;
        categoriesRestored?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'تعذّرت استعادة النسخة الاحتياطية من Appwrite');
      }
      const catalog = await fetchAppwritePublicCatalog();
      const srvSettings = catalog.settings ? { ...initialSettings, ...catalog.settings } : null;
      if (srvSettings) setSettings((prev) => ({ ...prev, ...srvSettings }));
      if (catalog.categories.length) setCategories(catalog.categories);
      if (catalog.products.length) setProducts(catalog.products);
      const serverVer = await notifyServerCacheInvalidation('backup-restored', authHeader);
      const written = await writeMultiLevelCatalogCache(
        {
          settings: srvSettings,
          categories: catalog.categories,
          products: catalog.products,
        },
        { reason: 'backup-restored', serverVersion: serverVer?.version },
      );
      broadcastCatalogInvalidation('backup-restored', written.version, 'products');
      notify(
        `تمت استعادة ${json.productsRestored || catalog.products.length} منتج و${json.categoriesRestored || catalog.categories.length} قسم من Appwrite بنجاح`,
      );
      return {
        productsRestored: json.productsRestored || catalog.products.length,
        categoriesRestored: json.categoriesRestored || catalog.categories.length,
      };
    },
    [getAdminAuthHeader, notify],
  );

  const resolveRichestLocalCatalog = useCallback(() => {
    const publicCache = readPublicCatalogCache();
    const peakCache = readPeakLocalCatalogBackup();

    const candidates: Array<{
      settings: StoreSettings | null;
      categories: Category[];
      products: Product[];
      ts: number | null;
    }> = [
      {
        settings,
        categories: sortedCategories,
        products,
        ts: Date.now(),
      },
      {
        settings: publicCache?.settings ? { ...initialSettings, ...publicCache.settings } : null,
        categories: Array.isArray(publicCache?.categories) ? publicCache.categories : [],
        products: Array.isArray(publicCache?.products) ? publicCache.products : [],
        ts: typeof publicCache?.ts === 'number' ? publicCache.ts : null,
      },
      {
        settings: peakCache?.settings ? { ...initialSettings, ...peakCache.settings } : null,
        categories: Array.isArray(peakCache?.categories) ? peakCache.categories : [],
        products: Array.isArray(peakCache?.products) ? peakCache.products : [],
        ts: typeof peakCache?.ts === 'number' ? peakCache.ts : null,
      },
    ];

    let bestProdSource = candidates[0];
    let bestCatSource = candidates[0];
    for (const c of candidates) {
      if (c.products.length > bestProdSource.products.length) {
        bestProdSource = c;
      }
      if (c.categories.length > bestCatSource.categories.length) {
        bestCatSource = c;
      }
    }

    const bestSettings =
      (hasCloudSettingsRef.current ? settings : null) ||
      bestProdSource.settings ||
      publicCache?.settings ||
      peakCache?.settings ||
      settings;

    return {
      settings: sanitizeSettingsForCloud(bestSettings),
      categories: [...bestCatSource.categories]
        .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
        .map(sanitizeCategoryForCloud),
      products: sortProductsForDisplay(bestProdSource.products).map(sanitizeProductForCloud),
      cachedAt: bestProdSource.ts ? new Date(bestProdSource.ts).toISOString() : null,
    };
  }, [settings, sortedCategories, products]);

  const cachedCatalogBackupInfo = useMemo(() => {
    const resolved = resolveRichestLocalCatalog();
    return {
      productsCount: resolved.products.length,
      categoriesCount: resolved.categories.length,
      cachedAt: resolved.cachedAt,
    };
  }, [resolveRichestLocalCatalog]);

  const downloadCloudBackup = useCallback(
    async (backupId?: string) => {
      const resolved = resolveRichestLocalCatalog();
      if (resolved.products.length === 0 && resolved.categories.length === 0) {
        notify('لا توجد منتجات محفوظة في كاش هذا المتصفح حاليًا');
        return;
      }

      const filenameStamp = backupId || new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const payload: Record<string, unknown> = {
        version: 3,
        provider: DATA_PROVIDER,
        source: 'browser-cache',
        exportedAt: new Date().toISOString(),
        cacheSavedAt: resolved.cachedAt,
        counts: {
          products: resolved.products.length,
          categories: resolved.categories.length,
        },
        settings: resolved.settings,
        categories: resolved.categories,
        products: resolved.products,
        ...(adminSession?.role === 'owner'
          ? {
              orders: adminOrders,
              managerEmails: managers,
              adminUsers: credentialManagers,
            }
          : {}),
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `newtech-backup-${resolved.products.length}-products-${filenameStamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(
        `تم تنزيل نسخة احتياطية تحتوي على ${resolved.products.length} منتج و${resolved.categories.length} قسم بصيغة JSON`,
      );
    },
    [
      resolveRichestLocalCatalog,
      adminSession?.role,
      adminOrders,
      managers,
      credentialManagers,
      notify,
    ],
  );

  // --- Unified Admin Login (Appwrite Cloud Auth primary + verified server session exchange) ---
  const loginOwner = useCallback(async (username: string, password: string) => {
    clearServerSessionToken();
    let appwriteErr: unknown = null;
    try {
      const session = await loginAppwriteAdminCredentials(username, password);
      try {
        const jwt = await createAppwriteJWT(true);
        if (jwt) {
          await exchangeJwtForServerSession(jwt);
        }
      } catch {
        // Retry lazily via getAdminAuthHeader if Appwrite JWT creation hiccups
      }
      setIsCloudAdmin(true);
      setCloudSyncState((prev) => ({ ...prev, isCloudAdmin: true, emailPasswordEnabled: true }));
      setAdminSession(session);
      setCloudUser({
        uid: session.uid || '',
        email: session.email || '',
        displayName: session.username || session.email || '',
        emailVerified: true,
      });
      return;
    } catch (err) {
      appwriteErr = err;
    }

    // Fallback strictly verifies OWNER_USERNAME / OWNER_PASSWORD on the server (rate-limited, constant-time)
    try {
      const resp = await fetch('/api/owner/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => null)) as {
          token?: string;
          username?: string;
          role?: 'owner' | 'manager';
        } | null;
        if (data?.token) {
          serverSessionRef.current = {
            token: data.token,
            expiresAt: Date.now() + 11 * 60 * 60 * 1000,
          };
          const resolvedRole = data.role === 'owner' ? 'owner' : 'manager';
          setIsCloudAdmin(true);
          setCloudSyncState((prev) => ({ ...prev, isCloudAdmin: true, emailPasswordEnabled: true }));
          setAdminSession({
            role: resolvedRole,
            username: data.username || username,
            email: username.includes('@') ? username : '',
            via: 'credentials',
          });
          setCloudUser({
            uid: '',
            email: username.includes('@') ? username : '',
            displayName: data.username || username,
            emailVerified: true,
          });
          return;
        }
      }
    } catch {
      // Fall through to report the original Appwrite error
    }

    throw new Error(formatAppwriteErrorForUser(appwriteErr, 'تعذّر تسجيل الدخول إلى لوحة التحكم'));
  }, [clearServerSessionToken, exchangeJwtForServerSession]);

  const bootstrapOwner = useCallback(
    async (username: string, password: string) => {
      await loginOwner(username, password);
    },
    [loginOwner],
  );

  const updateOwnerCredentials = useCallback(
    async (currentPassword: string | undefined, newUsername: string, newPassword: string) => {
      if (!adminSession) {
        throw new Error('يجب تسجيل الدخول كمسؤول أولًا');
      }
      const cleanUser = (newUsername || adminSession.username || adminSession.email || '').trim();
      const targetEmail = usernameToAppwriteAdminEmail(cleanUser);
      if (cleanUser.length < 3 || newPassword.length < 8 || !targetEmail) {
        throw new Error('اسم المستخدم 3 أحرف على الأقل وكلمة المرور 8 أحرف على الأقل');
      }

      if (adminSession.uid) {
        if (!currentPassword) {
          throw new Error('أدخل كلمة المرور الحالية لتأكيد تغيير كلمة المرور');
        }
        try {
          await appwriteAccount.updatePassword(newPassword, currentPassword);
        } catch (err) {
          throw new Error(formatAppwriteErrorForUser(err, 'كلمة المرور الحالية غير صحيحة أو تعذّر تحديث كلمة المرور'));
        }
        if (cleanUser && cleanUser !== adminSession.username) {
          await appwriteAccount.updateName(cleanUser).catch(() => {});
        }
        if (adminSession.role === 'owner') {
          try {
            const authHeader = await getAdminAuthHeader();
            if (authHeader) {
              const credResp = await fetch('/api/owner/credentials', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: authHeader },
                body: JSON.stringify({ currentPassword, newUsername: cleanUser, newPassword }),
              });
              const credData = (await credResp.json().catch(() => null)) as { token?: string; username?: string } | null;
              if (credResp.ok && credData?.token && serverSessionRef.current) {
                serverSessionRef.current = {
                  token: credData.token,
                  expiresAt: Date.now() + 11 * 60 * 60 * 1000,
                };
              }
            }
          } catch {
            // Appwrite password update already succeeded cleanly
          }
        }
        setAdminSession((prev) => (prev ? { ...prev, username: cleanUser } : prev));
        return;
      }

      if (adminSession.role !== 'owner') {
        throw new Error('هذا الإجراء متاح لمالك المتجر فقط');
      }
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) throw new Error('تعذّر التحقق من جلسة المالك');

      const credResp = await fetch('/api/owner/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({
          currentPassword: currentPassword || '',
          newUsername: cleanUser,
          newPassword,
        }),
      });
      const credData = (await credResp.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        username?: string;
        error?: string;
      };
      if (!credResp.ok) {
        throw new Error(credData.error || 'تعذّر تحديث كلمة مرور الدخول');
      }
      if (credData.token) {
        serverSessionRef.current = {
          token: credData.token,
          expiresAt: Date.now() + 11 * 60 * 60 * 1000,
        };
      }

      // Best-effort sync to Appwrite Admin user as well
      const freshAuth = credData.token ? `Bearer ${credData.token}` : authHeader;
      await fetch('/api/appwrite/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: freshAuth },
        body: JSON.stringify({
          username: cleanUser,
          email: targetEmail,
          password: newPassword,
          name: cleanUser,
          role: 'owner',
        }),
      }).catch(() => {});

      setAdminSession((prev) => (prev ? { ...prev, username: credData.username || cleanUser } : prev));
    },
    [adminSession, getAdminAuthHeader],
  );

  const logoutAdmin = useCallback(async () => {
    clearServerSessionToken();
    clearRoleCache();
    await logoutAppwriteSession();
    setCloudUser(null);
    setIsCloudAdmin(false);
    setAdminSession(null);
    setAdminOrders([]);
    setManagers([]);
    setCredentialManagers([]);
  }, [clearServerSessionToken]);

  const placeOrder = useCallback(
    async (order: Order) => {
      const verifiedUid = activeCustomerUid;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (verifiedUid) {
        try {
          const jwt = await createAppwriteJWT();
          if (jwt) headers.Authorization = `Bearer aw:${jwt}`;
        } catch {
          // Guest or expired JWT still places order cleanly; verifiedUid stays empty if JWT absent
        }
      }

      const resp = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          orderNo: order.orderNo,
          items: order.items.map((item) => ({
            sku: item.sku,
            qty: item.qty,
          })),
          deliveryKey: order.deliveryKey,
          deliveryLabel: order.deliveryLabel,
          deliveryDays: order.deliveryDays,
          customer: order.customer,
          payment: order.payment,
          paymentLabel: order.paymentLabel,
          paymentRef: order.paymentRef,
          paymentProof: order.paymentProof,
        }),
      });

      const data = (await resp.json().catch(() => null)) as {
        tracking?: OrderTrackingInfo;
        error?: string;
      } | null;

      if (!resp.ok || !data?.tracking) {
        throw new Error(data?.error || `تعذّر حفظ الطلب (${resp.status})`);
      }

      const orderWithStatus: Order = {
        ...order,
        orderNo: data.tracking.orderNo || order.orderNo,
        customerUid: verifiedUid,
        subtotal: Number(data.tracking.subtotal) || order.subtotal,
        delivery: Number(data.tracking.delivery) ?? order.delivery,
        total: Number(data.tracking.total) || order.total,
        deliveryLabel: data.tracking.deliveryLabel || order.deliveryLabel,
        deliveryDays: data.tracking.deliveryDays || order.deliveryDays,
        paymentVerified: Boolean(data.tracking.paymentVerified),
        status: data.tracking.status || 'pending',
        placedAt: data.tracking.placedAt || order.placedAt,
        updatedAt: data.tracking.updatedAt || order.updatedAt,
      };
      setCustomerOrders((prev) => [orderWithStatus, ...prev]);
    },
    [activeCustomerUid],
  );

  const trackOrderById = useCallback(
    async (rawOrderNo: string, verificationPhone?: string): Promise<OrderTrackingInfo | null> => {
      const orderNo = rawOrderNo.trim().toUpperCase();
      if (!orderNo) return null;

      const cleanPhone = String(verificationPhone || '').replace(/\D/g, '');
      const localMatch = scopedCustomerOrders.find((o) => o.orderNo.toUpperCase() === orderNo);
      const headerPhone = cleanPhone || String(localMatch?.customer?.phone || '').replace(/\D/g, '');

      try {
        const headers: Record<string, string> = {};
        if (activeCustomerUid) {
          try {
            const jwt = await createAppwriteJWT();
            if (jwt) headers.Authorization = `Bearer aw:${jwt}`;
          } catch {
            // Fall back to phone header verification for guest orders
          }
        }
        if (headerPhone) {
          headers['x-order-phone'] = headerPhone;
        }
        const res = await fetch(`/api/orders/track/${encodeURIComponent(orderNo)}`, {
          method: 'GET',
          headers,
        });
        if (res.ok) {
          const data = (await res.json()) as { tracking?: OrderTrackingInfo };
          if (data?.tracking) return data.tracking;
        }
        if (res.status === 404 || res.status === 401 || res.status === 403 || res.status === 400) {
          return null;
        }
      } catch {
        // Offline fallback: only allow viewing an order that already belongs to this device's own list.
      }

      if (localMatch) {
        const localPhone = String(localMatch.customer?.phone || '').replace(/\D/g, '');
        const ownsLocally =
          (activeCustomerUid !== '' && localMatch.customerUid === activeCustomerUid) ||
          !cleanPhone ||
          (localPhone.length >= 7 &&
            cleanPhone.length >= 7 &&
            (localPhone === cleanPhone || localPhone.slice(-9) === cleanPhone.slice(-9)));
        if (ownsLocally) {
          return {
            orderNo: localMatch.orderNo,
            status: localMatch.status,
            itemsCount: localMatch.itemsCount,
            subtotal: localMatch.subtotal,
            delivery: localMatch.delivery,
            total: localMatch.total,
            deliveryLabel: localMatch.deliveryLabel,
            deliveryDays: localMatch.deliveryDays,
            paymentLabel: localMatch.paymentLabel,
            paymentVerified: localMatch.paymentVerified,
            itemsSummary: localMatch.items.map((it) => ({
              name: it.name,
              qty: it.qty,
              price: it.price,
            })),
            placedAt: localMatch.placedAt,
            updatedAt: localMatch.updatedAt || localMatch.placedAt,
          };
        }
      }

      return null;
    },
    [scopedCustomerOrders, activeCustomerUid],
  );

  const updateOrder = useCallback(
    async (orderId: string, patch: Partial<Order>) => {
      if (!isCloudAdmin) {
        throw new Error('يرجى تسجيل الدخول في لوحة التحكم السحابية لتحديث الطلب');
      }
      const updatedAt = new Date().toISOString();

      setAdminOrders((prev) =>
        prev.map((o) => (o.id === orderId || o.orderNo === orderId ? { ...o, ...patch, updatedAt } : o)),
      );
      setCustomerOrders((prev) =>
        prev.map((o) => (o.id === orderId || o.orderNo === orderId ? { ...o, ...patch, updatedAt } : o)),
      );

      await updateAppwriteOrder(orderId, patch);
    },
    [isCloudAdmin],
  );

  const cancelCustomerOrder = useCallback(
    async (order: Order) => {
      if (order.status !== 'pending' && order.status !== 'new' && order.status !== 'preparing') {
        throw new Error('لا يمكن إلغاء الطلب بعد شحنه أو إتمامه');
      }
      const orderNo = (order.orderNo || order.id).toUpperCase();
      const updatedAt = new Date().toISOString();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeCustomerUid) {
        try {
          const jwt = await createAppwriteJWT();
          if (jwt) headers.Authorization = `Bearer aw:${jwt}`;
        } catch {
          // ignore
        }
      }
      const cleanPhone = String(order.customer?.phone || '').replace(/\D/g, '');
      if (cleanPhone) {
        headers['x-order-phone'] = cleanPhone;
      }

      const resp = await fetch(`/api/orders/${encodeURIComponent(orderNo)}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone: cleanPhone }),
      });
      const data = (await resp.json().catch(() => null)) as { error?: string } | null;
      if (!resp.ok) {
        throw new Error(data?.error || 'تعذّر إلغاء الطلب حاليًا');
      }

      setCustomerOrders((prev) =>
        prev.map((o) =>
          o.orderNo.toUpperCase() === orderNo || o.id === order.id
            ? { ...o, status: 'cancelled', updatedAt }
            : o,
        ),
      );
      if (isCloudAdmin) {
        setAdminOrders((prev) =>
          prev.map((o) =>
            o.orderNo.toUpperCase() === orderNo || o.id === order.id
              ? { ...o, status: 'cancelled', updatedAt }
              : o,
          ),
        );
      }
      notify(`تم إلغاء الطلب ${orderNo}`);
    },
    [notify, activeCustomerUid, isCloudAdmin],
  );

  const deleteOrder = useCallback(
    async (order: Order, actor: 'customer' | 'owner' = 'customer') => {
      const orderNo = (order.orderNo || order.id).toUpperCase();

      if (actor === 'owner') {
        if (!isCloudAdmin) throw new Error('يجب تسجيل الدخول كمالك سحابي لحذف الطلب');
        await deleteAppwriteOrder(orderNo);
        setAdminOrders((prev) =>
          prev.filter((o) => o.orderNo.toUpperCase() !== orderNo && o.id !== order.id),
        );
      } else if (activeCustomerUid && order.customerUid === activeCustomerUid) {
        await deleteAppwriteOrder(orderNo);
      }

      setCustomerOrders((prev) =>
        prev.filter((o) => o.orderNo.toUpperCase() !== orderNo && o.id !== order.id),
      );
      notify(`تم حذف الطلب ${orderNo} نهائيًا`);
    },
    [isCloudAdmin, notify, activeCustomerUid],
  );

  const invalidateRemoteAndLocalCache = useCallback(
    async (
      reason: CacheInvalidationReason,
      topic: 'settings' | 'categories' | 'products',
      nextSnapshot: { settings: StoreSettings | null; categories: Category[]; products: Product[] },
      knownServerVersion?: number,
    ) => {
      serverCatalogRef.current = {
        settings: nextSnapshot.settings || serverCatalogRef.current.settings,
        categories: nextSnapshot.categories,
        products: nextSnapshot.products,
      };
      let resolvedServerVer = knownServerVersion;
      if (!resolvedServerVer) {
        const authHeader = await getAdminAuthHeader();
        const serverVer = await notifyServerCacheInvalidation(reason, authHeader);
        resolvedServerVer = serverVer?.version;
      }
      const written = await writeMultiLevelCatalogCache(nextSnapshot, {
        reason,
        serverVersion: resolvedServerVer,
      });
      broadcastCatalogInvalidation(reason, resolvedServerVer ?? written.version, topic);
    },
    [getAdminAuthHeader],
  );

  const publishCatalogChange = useCallback(
    async (payload: Record<string, unknown>) => {
      try {
        const executePublish = async (forceRefresh: boolean) => {
          const authHeader = await getAdminAuthHeader(forceRefresh);
          if (!authHeader) {
            throw new Error('انتهت جلسة الإدارة — أعد تسجيل الدخول لنشر التحديثات إلى المتجر');
          }
          return fetch('/api/admin/publish-catalog', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: authHeader,
            },
            body: JSON.stringify(payload),
          });
        };
        let resp = await executePublish(false);
        if (resp.status === 401) {
          resp = await executePublish(true);
        }
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          cacheVersion?: number;
          trashedProducts?: TrashedProduct[];
          permanentlyExcludedIds?: string[];
          outOfStockIds?: string[];
          newYearOffer?: NewYearOfferConfig | null;
          paymentMethods?: PaymentMethod[] | null;
        } | null;
        if (!resp.ok || !json?.ok) {
          const err = new Error(json?.error || `تعذّر نشر التحديث إلى نسخة المتجر العامة (${resp.status})`) as Error & {
            status?: number;
          };
          err.status = resp.status;
          throw err;
        }
        applyLocalOverridesSnapshot(json);
        return json;
      } catch (err) {
        if (err instanceof Error) throw err;
        throw new Error('تعذّر الاتصال بالخادم لنشر الكتالوج');
      }
    },
    [getAdminAuthHeader, applyLocalOverridesSnapshot],
  );

  const saveSettings = useCallback(
    async (patch: Partial<StoreSettings>) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحفظ الإعدادات');
      }
      const cloudSafe = sanitizeSettingsForCloud({
        ...settings,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
      const localPaymentFallback = localOverridesRef.current.paymentMethods;
      const mergedLocal: StoreSettings = {
        ...cloudSafe,
        newYearOffer: patch.newYearOffer ?? settings.newYearOffer,
        paymentMethods:
          patch.paymentMethods &&
          patch.paymentMethods.some((m) => Boolean(m.logo || m.paymentUrl || m.checkoutUrl))
            ? patch.paymentMethods
            : localPaymentFallback?.length
              ? localPaymentFallback
              : settings.paymentMethods,
      };
      let pubRes: Awaited<ReturnType<typeof publishCatalogChange>> | null = null;
      try {
        pubRes = await publishCatalogChange({ action: 'update-settings', settings: cloudSafe });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          await saveAppwriteSettings(cloudSafe, { broadcast: false });
        } else {
          throw err;
        }
      }
      setSettings(mergedLocal);
      await invalidateRemoteAndLocalCache(
        'settings-updated',
        'settings',
        {
          settings: mergedLocal,
          categories,
          products,
        },
        pubRes?.cacheVersion,
      );
      void createCloudBackup('auto').catch(() => {});
    },
    [settings, categories, products, isCloudAdmin, publishCatalogChange, invalidateRemoteAndLocalCache, createCloudBackup],
  );

  const uploadPromoMedia = useCallback(
    async (dataUrl: string): Promise<{ url: string; mediaType: 'image' | 'video' }> => {
      if (!dataUrl || dataUrl.length > 600000) {
        throw new Error('حجم الملف كبير جدًا للتخزين المجاني (الحد الأقصى 500 كيلوبايت)');
      }
      const isVideo = dataUrl.startsWith('data:video/');
      return { url: dataUrl, mediaType: isVideo ? 'video' : 'image' };
    },
    [],
  );

  const upsertProduct = useCallback(
    async (product: Product) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحفظ المنتج');
      }
      const clean = sanitizeProductForCloud(product);
      const localClean: Product = { ...clean, outOfStock: Boolean(product.outOfStock) };
      const isExisting = products.some((p) => p.id === clean.id || p.sku === clean.sku);
      const applyLocalState = (prev: Product[]) => {
        const byId = prev.some((p) => p.id === clean.id);
        const exists = byId || prev.some((p) => p.sku === clean.sku);
        if (exists) {
          return prev.map((p) => ((byId ? p.id === clean.id : p.sku === clean.sku) ? localClean : p));
        }
        return [localClean, ...prev];
      };

      let pubRes: Awaited<ReturnType<typeof publishCatalogChange>> | null = null;
      try {
        pubRes = await publishCatalogChange({ action: 'upsert-product', product: localClean });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          await upsertAppwriteProduct(clean, !isExisting, { broadcast: false });
        } else {
          throw err;
        }
      }
      const nextProducts = sortProductsForDisplay(deduplicateProducts(applyLocalState(products)));
      setProducts(nextProducts);
      await invalidateRemoteAndLocalCache(
        isExisting ? 'product-updated' : 'product-added',
        'products',
        { settings, categories, products: nextProducts },
        pubRes?.cacheVersion,
      );
      void createCloudBackup('auto').catch(() => {});
    },
    [settings, categories, products, isCloudAdmin, publishCatalogChange, invalidateRemoteAndLocalCache, createCloudBackup],
  );

  const saveProductsOrder = useCallback(
    async (orderedProducts: Product[]) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحفظ ترتيب المنتجات');
      }
      const prevOrderMap = new Map<string, number | undefined>();
      products.forEach((p) => {
        prevOrderMap.set(p.id || p.sku, p.sortOrder);
      });

      const seenIds = new Set<string>();
      const combined: Product[] = [];
      for (const p of orderedProducts) {
        const key = p.id || p.sku;
        if (!key || seenIds.has(key)) continue;
        seenIds.add(key);
        combined.push(p);
      }
      for (const p of products) {
        const key = p.id || p.sku;
        if (!key || seenIds.has(key)) continue;
        seenIds.add(key);
        combined.push(p);
      }

      const normalized = deduplicateProducts(
        combined.map((p, idx) => ({
          ...p,
          sortOrder: idx,
        })),
      );

      let pubRes: Awaited<ReturnType<typeof publishCatalogChange>> | null = null;
      try {
        pubRes = await publishCatalogChange({
          action: 'reorder-products',
          orderIds: normalized.map((p) => p.id || p.sku),
        });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          await updateAppwriteProductsOrder(normalized, prevOrderMap, { broadcast: false });
        } else {
          throw err;
        }
      }

      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(PUBLIC_CATALOG_CACHE_KEY);
        }
      } catch {
        // ignore
      }

      setProducts(normalized);
      await invalidateRemoteAndLocalCache(
        'products-reordered',
        'products',
        {
          settings,
          categories,
          products: normalized,
        },
        pubRes?.cacheVersion,
      );
      void createCloudBackup('auto').catch(() => {});
    },
    [products, settings, categories, isCloudAdmin, publishCatalogChange, invalidateRemoteAndLocalCache, createCloudBackup],
  );

  // Local-only Soft Delete: moves product to server-side Trash Bin WITHOUT deleting from Appwrite.
  const deleteProduct = useCallback(
    async (id: string) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول لنقل المنتج إلى سلة المحذوفات');
      }
      const target = products.find((p) => p.id === id || p.sku === id);
      const targetId = target?.id || target?.sku || id;
      const pubRes = await publishCatalogChange({
        action: 'soft-delete-product',
        id: targetId,
        product: target || undefined,
      });
      const nextProducts = products.filter((p) => p.id !== id && p.sku !== id);
      setProducts(nextProducts);
      await invalidateRemoteAndLocalCache(
        'product-deleted',
        'products',
        {
          settings,
          categories,
          products: nextProducts,
        },
        pubRes?.cacheVersion,
      );
    },
    [products, settings, categories, isCloudAdmin, publishCatalogChange, invalidateRemoteAndLocalCache],
  );

  const restoreProductsFromTrash = useCallback(
    async (ids: string[] | 'all') => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول لاسترجاع المنتجات');
      }
      const toRestore =
        ids === 'all'
          ? trashedProducts.map((t) => t.product)
          : trashedProducts
              .filter((t) => ids.includes(t.product.id) || ids.includes(t.product.sku))
              .map((t) => t.product);
      const pubRes =
        ids === 'all'
          ? await publishCatalogChange({ action: 'restore-all-products' })
          : ids.length === 1
            ? await publishCatalogChange({ action: 'restore-product', id: ids[0] })
            : await publishCatalogChange({ action: 'restore-products', ids });
      const merged = new Map<string, Product>();
      toRestore.forEach((p) => merged.set(p.id || p.sku, p));
      products.forEach((p) => {
        const key = p.id || p.sku;
        if (!merged.has(key)) merged.set(key, p);
      });
      const nextProducts = sortProductsForDisplay([...merged.values()]);
      setProducts(nextProducts);
      await invalidateRemoteAndLocalCache(
        'product-added',
        'products',
        {
          settings,
          categories,
          products: nextProducts,
        },
        pubRes?.cacheVersion,
      );
    },
    [isCloudAdmin, trashedProducts, products, settings, categories, publishCatalogChange, invalidateRemoteAndLocalCache],
  );

  const permanentlyDeleteFromTrash = useCallback(
    async (id: string) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول للحذف النهائي المحلي');
      }
      await publishCatalogChange({ action: 'permanent-delete-product', id });
    },
    [isCloudAdmin, publishCatalogChange],
  );

  const toggleProductOutOfStock = useCallback(
    async (id: string, outOfStock: boolean) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول لتغيير حالة التوفر');
      }
      const pubRes = await publishCatalogChange({ action: 'set-out-of-stock', id, outOfStock });
      const nextProducts = products.map((p) =>
        p.id === id || p.sku === id ? { ...p, outOfStock } : p,
      );
      setProducts(nextProducts);
      await invalidateRemoteAndLocalCache(
        'product-updated',
        'products',
        {
          settings,
          categories,
          products: nextProducts,
        },
        pubRes?.cacheVersion,
      );
    },
    [isCloudAdmin, products, settings, categories, publishCatalogChange, invalidateRemoteAndLocalCache],
  );

  const saveNewYearOffer = useCallback(
    async (offer: NewYearOfferConfig) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول لحفظ إعدادات صفحة العروض');
      }
      const res = await publishCatalogChange({
        action: 'update-new-year-offer',
        newYearOffer: offer,
      });
      const savedOffer = res?.newYearOffer || offer;
      const nextSettings: StoreSettings = { ...settings, newYearOffer: savedOffer };
      setSettings(nextSettings);
      await invalidateRemoteAndLocalCache(
        'settings-updated',
        'settings',
        {
          settings: nextSettings,
          categories,
          products,
        },
        res?.cacheVersion,
      );
    },
    [isCloudAdmin, settings, categories, products, publishCatalogChange, invalidateRemoteAndLocalCache],
  );

  const savePaymentMethodsLocal = useCallback(
    async (methods: PaymentMethod[]) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول لحفظ طرق الدفع');
      }
      const normalizedMethods = methods.map((m) => ({
        ...m,
        proof: String(m.key || '').toLowerCase().trim() === 'cod' ? false : Boolean(m.proof),
      }));
      const authHeader = await getAdminAuthHeader();

      let savedMethods: PaymentMethod[] = normalizedMethods;
      let etag = '';
      let updatedAt = new Date().toISOString();
      let version: number | undefined;
      let catalogCacheVersion: number | undefined;
      let savedViaServer = false;

      if (authHeader) {
        try {
          const doSavePayment = (hdr: string) =>
            fetch('/api/admin/payment-methods', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: hdr,
              },
              body: JSON.stringify({ paymentMethods: normalizedMethods }),
            });
          let resp = await doSavePayment(authHeader);
          if (resp.status === 401) {
            const refreshedHeader = await getAdminAuthHeader(true);
            if (refreshedHeader) {
              resp = await doSavePayment(refreshedHeader);
            }
          }
          const json = (await resp.json().catch(() => null)) as {
            ok?: boolean;
            code?: string;
            error?: string;
            paymentMethods?: PaymentMethod[];
            updatedAt?: string;
            version?: number;
            catalogCacheVersion?: number;
          } | null;

          if (resp.ok && json?.ok) {
            savedViaServer = true;
            if (Array.isArray(json.paymentMethods) && json.paymentMethods.length > 0) {
              savedMethods = json.paymentMethods;
            }
            etag = resp.headers.get('ETag') || '';
            updatedAt = json.updatedAt || updatedAt;
            version = json.version;
            catalogCacheVersion = json.catalogCacheVersion;
          } else if (resp.status !== 503 && json?.code !== 'APPWRITE_SERVER_NOT_CONFIGURED') {
            throw new Error(json?.error || 'تعذّر حفظ طرق الدفع في Appwrite');
          }
        } catch (err) {
          // Only rethrow explicit server validation/auth/write errors; otherwise fall back to client Appwrite session.
          if (err instanceof Error && !/Failed to fetch|NetworkError/i.test(err.message)) {
            throw err;
          }
        }
      }

      if (!savedViaServer) {
        const cloudSafe = sanitizeSettingsForCloud({
          ...settings,
          paymentMethods: normalizedMethods,
          updatedAt,
        });
        await saveAppwriteSettings(cloudSafe, { broadcast: false });

        // Immediately refresh Server Cache, ETag, disk cache & catalog mirror if server accepts Admin JWT.
        if (authHeader) {
          try {
            const syncResp = await fetch('/api/admin/payment-methods/sync', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: authHeader,
              },
              body: JSON.stringify({ paymentMethods: normalizedMethods }),
            });
            const syncJson = (await syncResp.json().catch(() => null)) as {
              ok?: boolean;
              error?: string;
              paymentMethods?: PaymentMethod[];
              updatedAt?: string;
              version?: number;
              catalogCacheVersion?: number;
            } | null;
            if (syncResp.ok && syncJson?.ok) {
              if (Array.isArray(syncJson.paymentMethods) && syncJson.paymentMethods.length > 0) {
                savedMethods = syncJson.paymentMethods;
              }
              etag = syncResp.headers.get('ETag') || '';
              updatedAt = syncJson.updatedAt || updatedAt;
              version = syncJson.version;
              catalogCacheVersion = syncJson.catalogCacheVersion;
            } else if (syncResp.status === 400 || syncResp.status === 401 || syncResp.status === 403) {
              throw new Error(syncJson?.error || 'تعذّر تحديث كاش طرق الدفع على الخادم');
            }
          } catch (err) {
            if (err instanceof Error && !/Failed to fetch|NetworkError/i.test(err.message)) {
              throw err;
            }
          }
        }
      }

      writeClientPaymentMethodsCache(savedMethods, {
        etag,
        updatedAt,
        version,
      });
      localOverridesRef.current = {
        ...localOverridesRef.current,
        paymentMethods: savedMethods,
      };
      const nextSettings: StoreSettings = { ...settings, paymentMethods: savedMethods, updatedAt };
      setSettings(nextSettings);
      await invalidateRemoteAndLocalCache(
        'settings-updated',
        'settings',
        {
          settings: nextSettings,
          categories,
          products,
        },
        catalogCacheVersion,
      );
    },
    [isCloudAdmin, getAdminAuthHeader, settings, categories, products, invalidateRemoteAndLocalCache],
  );

  const upsertCategory = useCallback(
    async (category: Category) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحفظ التصنيف');
      }
      const clean = sanitizeCategoryForCloud(category);
      const applyLocalState = (prev: Category[]) => {
        const exists = prev.some((c) => c.id === clean.id || c.key === clean.key);
        const next = exists
          ? prev.map((c) => (c.id === clean.id || c.key === clean.key ? clean : c))
          : [...prev, clean];
        return [...next].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
      };

      let pubRes: Awaited<ReturnType<typeof publishCatalogChange>> | null = null;
      try {
        pubRes = await publishCatalogChange({ action: 'upsert-category', category: clean });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          await upsertAppwriteCategory(clean, { broadcast: false });
        } else {
          throw err;
        }
      }
      const nextCategories = applyLocalState(categories);
      setCategories(nextCategories);
      await invalidateRemoteAndLocalCache(
        'category-updated',
        'categories',
        {
          settings,
          categories: nextCategories,
          products,
        },
        pubRes?.cacheVersion,
      );
      void createCloudBackup('auto').catch(() => {});
    },
    [settings, categories, products, isCloudAdmin, publishCatalogChange, invalidateRemoteAndLocalCache, createCloudBackup],
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحذف التصنيف');
      }
      const target = categories.find((c) => c.id === id || c.key === id);
      const targetId = target?.id || target?.key || id;
      let pubRes: Awaited<ReturnType<typeof publishCatalogChange>> | null = null;
      try {
        pubRes = await publishCatalogChange({ action: 'delete-category', id: targetId });
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          await deleteAppwriteCategory(targetId, { broadcast: false });
        } else {
          throw err;
        }
      }
      const nextCategories = categories.filter((c) => c.id !== id && c.key !== id);
      setCategories(nextCategories);
      await invalidateRemoteAndLocalCache(
        'category-deleted',
        'categories',
        {
          settings,
          categories: nextCategories,
          products,
        },
        pubRes?.cacheVersion,
      );
      void createCloudBackup('auto').catch(() => {});
    },
    [categories, settings, products, isCloudAdmin, publishCatalogChange, invalidateRemoteAndLocalCache, createCloudBackup],
  );

  const addCredentialManager = useCallback(
    async (
      username: string,
      password: string,
      name: string,
      role: 'manager' | 'owner' = 'manager',
    ) => {
      if (adminSession?.role !== 'owner') {
        throw new Error('إضافة المديرين متاحة لمالك المتجر فقط');
      }
      const cleanUser = username.trim();
      const email = usernameToAppwriteAdminEmail(cleanUser);
      if (cleanUser.length < 3 || password.length < 8 || !email) {
        throw new Error('اسم المستخدم 3 أحرف على الأقل وكلمة المرور 8 أحرف على الأقل');
      }
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) throw new Error('تعذّر التحقق من جلسة المالك');
      const resp = await fetch('/api/appwrite/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({ username: cleanUser, email, password, name: name.trim() || cleanUser, role }),
      });
      const data = (await resp.json().catch(() => ({}))) as { user?: AdminUserRecord; error?: string };
      if (!resp.ok || !data.user) throw new Error(data.error || 'تعذّر إنشاء حساب المدير في Appwrite');
      if (role === 'manager') {
        setCredentialManagers((prev) => [data.user!, ...prev.filter((u) => u.uid !== data.user!.uid)]);
      }
    },
    [adminSession?.role, getAdminAuthHeader],
  );

  const toggleCredentialManager = useCallback(
    async (uid: string, active: boolean) => {
      if (adminSession?.role !== 'owner') {
        throw new Error('هذا الإجراء متاح لمالك المتجر فقط');
      }
      const updatedAt = new Date().toISOString();
      await toggleAppwriteCredentialManager(uid, active);
      setCredentialManagers((prev) => prev.map((u) => (u.uid === uid ? { ...u, active, updatedAt } : u)));
    },
    [adminSession?.role],
  );

  const removeCredentialManager = useCallback(
    async (uid: string) => {
      if (adminSession?.role !== 'owner') {
        throw new Error('هذا الإجراء متاح لمالك المتجر فقط');
      }
      await removeAppwriteCredentialManager(uid);
      setCredentialManagers((prev) => prev.filter((u) => u.uid !== uid));
    },
    [adminSession?.role],
  );

  const resetAllData = useCallback(async () => {
    if (adminSession?.role !== 'owner') {
      throw new Error('هذا الإجراء متاح لمالك المتجر فقط');
    }
    await saveAppwriteSettings(initialSettings);
    setSettings(initialSettings);
    const authHeader = await getAdminAuthHeader();
    const serverVer = await notifyServerCacheInvalidation('settings-updated', authHeader);
    const written = await writeMultiLevelCatalogCache(
      { settings: initialSettings, categories, products },
      { reason: 'settings-updated', serverVersion: serverVer?.version },
    );
    broadcastCatalogInvalidation('settings-updated', written.version, 'settings');
    notify('تمت استعادة الإعدادات الافتراضية على Appwrite بنجاح');
  }, [adminSession?.role, categories, products, notify, getAdminAuthHeader]);

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.qty, 0), [cart]);
  const cartSubtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart],
  );

  const favoriteProducts = useMemo(() => {
    const skuSet = new Set(favorites);
    return products.filter((p) => skuSet.has(p.sku) || skuSet.has(p.id));
  }, [products, favorites]);

  const favoritesCount = useMemo(() => favoriteProducts.length, [favoriteProducts]);

  const value = useMemo(
    () => ({
      settings,
      categories: sortedCategories,
      topCategories,
      products,
      orders: scopedCustomerOrders,
      managers,
      credentialManagers,
      backups,
      cart,
      cartCount,
      cartSubtotal,
      favorites,
      favoriteProducts,
      favoritesCount,
      profile,
      authReady,
      adminSession,
      ownerStatus,
      cloudSyncState,
      toast,
      categoriesDrawerOpen,
      setCategoriesDrawerOpen,
      accountModalOpen,
      setAccountModalOpen,
      sharingProduct,
      setSharingProduct,
      shareProduct,
      promoPreviewOpen,
      setPromoPreviewOpen,
      notify,
      money,
      catLabel,
      childrenOf,
      scopeKeys,
      addToCart,
      updateCartQty,
      removeFromCart,
      clearCart,
      isFavorite,
      toggleFavorite,
      clearFavorites,
      saveProfile,
      bootstrapOwner,
      loginOwner,
      refreshStorageStatus,
      updateOwnerCredentials,
      logoutAdmin,
      placeOrder,
      trackOrderById,
      updateOrder,
      cancelCustomerOrder,
      deleteOrder,
      saveSettings,
      uploadPromoMedia,
      upsertProduct,
      saveProductsOrder,
      deleteProduct,
      trashedProducts,
      localImagesList,
      saveNewYearOffer,
      savePaymentMethodsLocal,
      restoreProductsFromTrash,
      permanentlyDeleteFromTrash,
      toggleProductOutOfStock,
      refreshLocalOverrides,
      upsertCategory,
      deleteCategory,
      addCredentialManager,
      toggleCredentialManager,
      removeCredentialManager,
      createCloudBackup,
      restoreCloudBackup,
      importBackupPayload,
      downloadCloudBackup,
      cachedCatalogBackupInfo,
      getAdminAuthHeader,
      dataProvider: DATA_PROVIDER,
      resetAllData,
    }),
    [
      settings,
      sortedCategories,
      topCategories,
      products,
      scopedCustomerOrders,
      managers,
      credentialManagers,
      backups,
      cart,
      cartCount,
      cartSubtotal,
      favorites,
      favoriteProducts,
      favoritesCount,
      profile,
      authReady,
      adminSession,
      ownerStatus,
      cloudSyncState,
      toast,
      categoriesDrawerOpen,
      accountModalOpen,
      sharingProduct,
      shareProduct,
      promoPreviewOpen,
      notify,
      money,
      catLabel,
      childrenOf,
      scopeKeys,
      addToCart,
      updateCartQty,
      removeFromCart,
      clearCart,
      isFavorite,
      toggleFavorite,
      clearFavorites,
      saveProfile,
      bootstrapOwner,
      loginOwner,
      refreshStorageStatus,
      updateOwnerCredentials,
      logoutAdmin,
      placeOrder,
      trackOrderById,
      updateOrder,
      cancelCustomerOrder,
      deleteOrder,
      saveSettings,
      uploadPromoMedia,
      upsertProduct,
      saveProductsOrder,
      deleteProduct,
      trashedProducts,
      localImagesList,
      saveNewYearOffer,
      savePaymentMethodsLocal,
      restoreProductsFromTrash,
      permanentlyDeleteFromTrash,
      toggleProductOutOfStock,
      refreshLocalOverrides,
      upsertCategory,
      deleteCategory,
      addCredentialManager,
      toggleCredentialManager,
      removeCredentialManager,
      createCloudBackup,
      restoreCloudBackup,
      importBackupPayload,
      downloadCloudBackup,
      cachedCatalogBackupInfo,
      getAdminAuthHeader,
      resetAllData,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
