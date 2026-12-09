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
  deleteAppwriteProduct,
  fetchAppwriteAdminOverview,
  fetchAppwriteCustomerOrders,
  fetchAppwritePublicCatalog,
  loginAppwriteAdminCredentials,
  logoutAppwriteSession,
  placeAppwriteOrder,
  removeAppwriteCredentialManager,
  resolveAppwriteSession,
  saveAppwriteCustomerProfile,
  saveAppwriteSettings,
  subscribeAppwriteCatalog,
  toggleAppwriteCredentialManager,
  trackAppwriteOrder,
  updateAppwriteOrder,
  updateAppwriteProductsOrder,
  upsertAppwriteCategory,
  upsertAppwriteProduct,
} from '../lib/appwriteStore';
import { checkCloudStorageAvailability, type CloudStorageStatus } from '../utils/cloudStorage';
import type {
  AdminUserRecord,
  AppwriteBackupMeta,
  CartItem,
  Category,
  CustomerProfile,
  ManagerRecord,
  Order,
  OrderStatus,
  OrderTrackingInfo,
  Product,
  PromoOfferSlide,
  StoreBackupMeta,
  StoreSettings,
} from '../types';

const SESSION_KEYS = {
  cart: 'newtech_session_cart_v1',
  favorites: 'newtech_session_favorites_v1',
  orders: 'newtech_session_orders_v1',
  profile: 'newtech_session_profile_v1',
};

const FAVORITES_STORAGE_KEY = 'newtech_store_favorites_v1';
const PUBLIC_CATALOG_CACHE_KEY = 'newtech_public_catalog_cache_v3';
const LOCAL_CATALOG_PEAK_BACKUP_KEY = 'newtech_local_catalog_backup_v1';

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

interface CachedPublicCatalog {
  ts: number;
  settings: StoreSettings | null;
  categories: Category[];
  products: Product[];
}

function readPublicCatalogCache(): CachedPublicCatalog | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PUBLIC_CATALOG_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedPublicCatalog;
  } catch {
    return null;
  }
}

function readPeakLocalCatalogBackup(): CachedPublicCatalog | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LOCAL_CATALOG_PEAK_BACKUP_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedPublicCatalog;
  } catch {
    return null;
  }
}

function preservePeakLocalCatalog(data: Omit<CachedPublicCatalog, 'ts'>) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!Array.isArray(data.products) || data.products.length === 0) return;
    const existing = readPeakLocalCatalogBackup();
    const existingCount = Array.isArray(existing?.products) ? existing.products.length : 0;
    if (data.products.length >= existingCount) {
      localStorage.setItem(
        LOCAL_CATALOG_PEAK_BACKUP_KEY,
        JSON.stringify({ ts: Date.now(), ...data }),
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

function writePublicCatalogCache(data: Omit<CachedPublicCatalog, 'ts'>) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      PUBLIC_CATALOG_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), ...data }),
    );
    preservePeakLocalCatalog(data);
  } catch {
    // Ignore storage quota errors
  }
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
  preparing: 'قيد التحضير',
  shipped: 'تم الشحن',
  done: 'مكتمل',
  cancelled: 'ملغي',
};

export const ORDER_STATUSES: OrderStatus[] = ['pending', 'new', 'preparing', 'shipped', 'done', 'cancelled'];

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
  trackOrderById: (orderNo: string) => Promise<OrderTrackingInfo | null>;
  updateOrder: (orderId: string, patch: Partial<Order>) => Promise<void>;
  cancelCustomerOrder: (order: Order) => Promise<void>;
  deleteOrder: (order: Order, actor?: 'customer' | 'owner') => Promise<void>;
  saveSettings: (patch: Partial<StoreSettings>) => Promise<void>;
  uploadPromoMedia: (dataUrl: string) => Promise<{ url: string; mediaType: 'image' | 'video' }>;
  upsertProduct: (product: Product) => Promise<void>;
  saveProductsOrder: (orderedProducts: Product[]) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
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
  getAdminAuthHeader: () => Promise<string | null>;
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
  return {
    id,
    sku,
    name: String(product.name || '').trim().slice(0, 240),
    category: String(product.category || 'headphones').trim().slice(0, 128) || 'headphones',
    price: Math.max(1, Number(product.price) || 1),
    oldPrice:
      product.oldPrice !== null && product.oldPrice !== undefined && Number(product.oldPrice) >= 0
        ? Number(product.oldPrice)
        : null,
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
  out.updatedAt = String(raw.updatedAt || new Date().toISOString()).slice(0, 64);
  return out as unknown as StoreSettings;
}

function sortProductsNewestFirst(list: Product[]): Product[] {
  return sortProductsForDisplay(list);
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const cachedCatalogInit = useMemo(() => readPublicCatalogCache(), []);

  const [settings, setSettings] = useState<StoreSettings>(() =>
    cachedCatalogInit?.settings ? { ...initialSettings, ...cachedCatalogInit.settings } : initialSettings,
  );
  const [categories, setCategories] = useState<Category[]>(() =>
    Array.isArray(cachedCatalogInit?.categories) ? cachedCatalogInit.categories : initialCategories,
  );
  const [products, setProducts] = useState<Product[]>(() =>
    Array.isArray(cachedCatalogInit?.products) ? sortProductsForDisplay(cachedCatalogInit.products) : initialProducts,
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
  useEffect(() => writeLocalStorageJson(SESSION_KEYS.orders, customerOrders), [customerOrders]);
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

  // Public catalog loader: instant /catalog-fallback.json when local cache is empty + live Appwrite Cloud sync + /api/store/public fallback
  useEffect(() => {
    let cancelled = false;
    let hasAppliedLiveCloud = false;

    const applyStaticFallbackIfEmpty = async (): Promise<boolean> => {
      try {
        const resp = await fetch('/catalog-fallback.json', { cache: 'no-cache' });
        if (!resp.ok || cancelled || hasAppliedLiveCloud) return false;
        const fb = (await resp.json()) as {
          settings?: Partial<StoreSettings>;
          categories?: Category[];
          products?: Product[];
        };
        if (cancelled || hasAppliedLiveCloud) return false;
        const fbSettings = fb.settings ? { ...initialSettings, ...fb.settings } : null;
        const fbCats = Array.isArray(fb.categories)
          ? [...fb.categories].sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
          : [];
        const fbProds = Array.isArray(fb.products) ? sortProductsNewestFirst(fb.products) : [];
        if (!fbProds.length && !fbCats.length && !fbSettings) return false;
        if (fbSettings && !hasCloudSettingsRef.current) {
          setSettings((prev) => ({ ...prev, ...fbSettings }));
        }
        if (fbCats.length) {
          setCategories((prev) => (prev.length > 0 ? prev : fbCats));
        }
        if (fbProds.length) {
          setProducts((prev) => (prev.length > 0 ? prev : fbProds));
        }
        setCloudSyncState((prev) => ({
          ...prev,
          cloudLoaded: true,
          hasCloudSettings: prev.hasCloudSettings || Boolean(fbSettings),
        }));
        return fbProds.length > 0;
      } catch {
        return false;
      }
    };

    const applyServerPublicFallback = async (): Promise<boolean> => {
      try {
        const resp = await fetch('/api/store/public', { cache: 'no-store' });
        if (!resp.ok || cancelled || hasAppliedLiveCloud) return false;
        const data = (await resp.json()) as {
          settings?: Partial<StoreSettings>;
          categories?: Category[];
          products?: Product[];
        };
        if (cancelled || hasAppliedLiveCloud) return false;
        const srvSettings = data.settings ? { ...initialSettings, ...data.settings } : null;
        const srvCats = Array.isArray(data.categories)
          ? [...data.categories].sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
          : [];
        const srvProds = Array.isArray(data.products) ? sortProductsNewestFirst(data.products) : [];
        if (!srvProds.length && !srvCats.length && !srvSettings) return false;
        if (srvSettings && !hasCloudSettingsRef.current) {
          hasCloudSettingsRef.current = true;
          setSettings(srvSettings);
        }
        if (srvCats.length) {
          setCategories((prev) => (prev.length > 0 && srvCats.length < prev.length ? prev : srvCats));
        }
        if (srvProds.length) {
          setProducts((prev) => (prev.length > 0 && srvProds.length < prev.length ? prev : srvProds));
        }
        const keepLargerCached = serverCatalogRef.current.products.length > srvProds.length;
        if (!keepLargerCached) {
          writePublicCatalogCache({
            settings: serverCatalogRef.current.settings || srvSettings,
            categories: serverCatalogRef.current.categories.length ? serverCatalogRef.current.categories : srvCats,
            products: srvProds,
          });
        }
        setCloudSyncState((prev) => ({
          ...prev,
          cloudLoaded: true,
          hasCloudSettings: Boolean(serverCatalogRef.current.settings || srvSettings),
          cloudProductsCount: Math.max(prev.cloudProductsCount, srvProds.length),
          cloudCategoriesCount: Math.max(prev.cloudCategoriesCount, srvCats.length),
          lastSyncedAt: new Date().toISOString(),
        }));
        return srvProds.length > 0;
      } catch {
        return false;
      }
    };

    const applyCloudCatalogResult = (res: {
      settings: Partial<StoreSettings> | null;
      categories: Category[];
      products: Product[];
    }) => {
      hasAppliedLiveCloud = true;
      const srvSettings = res.settings ? { ...initialSettings, ...res.settings } : null;
      if (srvSettings) {
        hasCloudSettingsRef.current = true;
        setSettings(srvSettings);
      }
      if (res.categories.length) setCategories(res.categories);
      if (res.products.length) setProducts(res.products);
      serverCatalogRef.current = {
        settings: srvSettings || serverCatalogRef.current.settings,
        categories: res.categories.length ? res.categories : serverCatalogRef.current.categories,
        products: res.products.length ? res.products : serverCatalogRef.current.products,
      };
      writePublicCatalogCache({
        settings: serverCatalogRef.current.settings,
        categories: serverCatalogRef.current.categories,
        products: serverCatalogRef.current.products,
      });
      setCloudSyncState((prev) => ({
        ...prev,
        cloudLoaded: true,
        hasCloudSettings: Boolean(srvSettings || serverCatalogRef.current.settings),
        cloudProductsCount: res.products.length || serverCatalogRef.current.products.length,
        cloudCategoriesCount: res.categories.length || serverCatalogRef.current.categories.length,
        lastSyncedAt: new Date().toISOString(),
      }));
    };

    // Load /catalog-fallback.json immediately if local cache has no products so slow/unreachable Appwrite never leaves an empty storefront
    const initialFallbackPromise = !cachedCatalogInit?.products?.length
      ? applyStaticFallbackIfEmpty()
      : null;

    let quotaBackoffUntil = 0;

    fetchAppwritePublicCatalog()
      .then(async (res) => {
        if (cancelled) return;
        quotaBackoffUntil = 0;
        if (res.products.length > 0 || res.categories.length > 0) {
          applyCloudCatalogResult(res);
          setCloudSyncState((prev) => ({ ...prev, quotaExceeded: false }));
          return;
        }
        const fallbackOk = initialFallbackPromise ? await initialFallbackPromise : await applyStaticFallbackIfEmpty();
        const recovered = await applyServerPublicFallback();
        if (!fallbackOk && !recovered && !cancelled) {
          await applyStaticFallbackIfEmpty();
        }
        if (!cancelled) {
          setCloudSyncState((prev) => ({ ...prev, cloudLoaded: true }));
        }
      })
      .catch(async (err) => {
        const quotaHit = isAppwriteBandwidthOrQuotaError(err);
        if (quotaHit) {
          quotaBackoffUntil = Date.now() + 15 * 60 * 1000;
        }
        const fallbackOk = initialFallbackPromise ? await initialFallbackPromise : await applyStaticFallbackIfEmpty();
        const serverOk = await applyServerPublicFallback();
        if (!fallbackOk && !serverOk) {
          await applyStaticFallbackIfEmpty();
        }
        if (!cancelled) {
          setCloudSyncState((prev) => ({
            ...prev,
            cloudLoaded: true,
            quotaExceeded: quotaHit || prev.quotaExceeded,
          }));
        }
      });

    const reloadFromAppwrite = () => {
      if (Date.now() < quotaBackoffUntil) return;
      void fetchAppwritePublicCatalog()
        .then((res) => {
          if (cancelled) return;
          quotaBackoffUntil = 0;
          applyCloudCatalogResult(res);
          setCloudSyncState((prev) => ({ ...prev, quotaExceeded: false }));
        })
        .catch((err) => {
          if (isAppwriteBandwidthOrQuotaError(err)) {
            quotaBackoffUntil = Date.now() + 15 * 60 * 1000;
            if (!cancelled) {
              setCloudSyncState((prev) => ({ ...prev, quotaExceeded: true }));
            }
          }
        });
    };

    const unsubRealtime = subscribeAppwriteCatalog({
      onSettingsChanged: reloadFromAppwrite,
      onCategoriesChanged: reloadFromAppwrite,
      onProductsChanged: reloadFromAppwrite,
    });

    return () => {
      cancelled = true;
      unsubRealtime();
    };
  }, []);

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

  const getAdminAuthHeader = useCallback(async (): Promise<string | null> => {
    try {
      const jwt = await createAppwriteJWT();
      return `Bearer aw:${jwt}`;
    } catch {
      return null;
    }
  }, []);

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
  }, [isCloudAdmin, adminSession?.role, getAdminAuthHeader]);

  useEffect(() => {
    if (!authReady || !isCloudAdmin || !adminSession) {
      setAdminOrders([]);
      setManagers([]);
      setCredentialManagers([]);
      setBackups([]);
      return;
    }

    void refreshAdminLists();

    const unsubAppwriteOrders = subscribeAppwriteCatalog({
      onSettingsChanged: () => {},
      onCategoriesChanged: () => {},
      onProductsChanged: () => {},
      onOrdersChanged: () => {
        void refreshAdminLists();
      },
    });
    return () => unsubAppwriteOrders();
  }, [authReady, isCloudAdmin, adminSession, refreshAdminLists]);

  useEffect(() => {
    if (!authReady || !cloudUser?.emailVerified || isCloudAdmin) return;
    let cancelled = false;
    fetchAppwriteCustomerOrders(cloudUser.uid)
      .then((list) => {
        if (cancelled || !list.length) return;
        setCustomerOrders((prev) => {
          const map = new Map<string, Order>();
          prev.forEach((o) => map.set(o.orderNo, o));
          list.forEach((o) => map.set(o.orderNo, o));
          return [...map.values()].sort(
            (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
          );
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authReady, cloudUser?.uid, cloudUser?.emailVerified, isCloudAdmin]);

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
    [notify],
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

      writePublicCatalogCache({
        settings: parsed?.settings ? sanitizeSettingsForCloud(parsed.settings) : serverCatalogRef.current.settings,
        categories: nextCats.length ? nextCats : categories,
        products: nextProds.length ? nextProds : products,
      });

      notify(`تمت استعادة ${nextProds.length} منتج و${nextCats.length} قسم إلى Appwrite Cloud بنجاح`);
      return { productsRestored: nextProds.length, categoriesRestored: nextCats.length };
    },
    [isCloudAdmin, categories, products, notify],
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
      writePublicCatalogCache({
        settings: srvSettings,
        categories: catalog.categories,
        products: catalog.products,
      });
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

  // --- Strict Appwrite Cloud Auth Admin Login ---
  const loginOwner = useCallback(async (username: string, password: string) => {
    try {
      const session = await loginAppwriteAdminCredentials(username, password);
      setIsCloudAdmin(true);
      setCloudSyncState((prev) => ({ ...prev, isCloudAdmin: true, emailPasswordEnabled: true }));
      setAdminSession(session);
      setCloudUser({
        uid: session.uid || '',
        email: session.email || '',
        displayName: session.username || session.email || '',
        emailVerified: true,
      });
    } catch (err) {
      throw new Error(formatAppwriteErrorForUser(err, 'تعذّر تسجيل الدخول إلى لوحة التحكم'));
    }
  }, []);

  const bootstrapOwner = useCallback(
    async (username: string, password: string) => {
      await loginOwner(username, password);
    },
    [loginOwner],
  );

  const updateOwnerCredentials = useCallback(
    async (currentPassword: string | undefined, newUsername: string, newPassword: string) => {
      if (adminSession?.role !== 'owner') {
        throw new Error('هذا الإجراء متاح لمالك المتجر فقط');
      }
      const cleanUser = newUsername.trim();
      const targetEmail = usernameToAppwriteAdminEmail(cleanUser);
      if (cleanUser.length < 3 || newPassword.length < 8 || !targetEmail) {
        throw new Error('اسم المستخدم 3 أحرف على الأقل وكلمة المرور 8 أحرف على الأقل');
      }
      if (adminSession.via === 'credentials' && currentPassword) {
        await appwriteAccount.updatePassword(newPassword, currentPassword);
        return;
      }
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) throw new Error('تعذّر التحقق من جلسة المالك');
      const resp = await fetch('/api/appwrite/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader },
        body: JSON.stringify({
          username: cleanUser,
          email: targetEmail,
          password: newPassword,
          name: cleanUser,
          role: 'owner',
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'تعذّر حفظ بيانات المالك في Appwrite');
      setAdminSession((prev) => (prev ? { ...prev, username: cleanUser } : prev));
    },
    [adminSession, getAdminAuthHeader],
  );

  const logoutAdmin = useCallback(async () => {
    clearRoleCache();
    await logoutAppwriteSession();
    setCloudUser(null);
    setIsCloudAdmin(false);
    setAdminSession(null);
  }, []);

  const placeOrder = useCallback(
    async (order: Order) => {
      const orderWithStatus: Order = {
        ...order,
        status: order.status || 'pending',
      };
      await placeAppwriteOrder(orderWithStatus);
      setCustomerOrders((prev) => [orderWithStatus, ...prev]);
    },
    [],
  );

  const trackOrderById = useCallback(
    async (rawOrderNo: string): Promise<OrderTrackingInfo | null> => {
      const orderNo = rawOrderNo.trim().toUpperCase();
      if (!orderNo) return null;

      const awTrack = await trackAppwriteOrder(orderNo);
      if (awTrack) return awTrack;

      const localMatch = customerOrders.find((o) => o.orderNo.toUpperCase() === orderNo);
      if (localMatch) {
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

      return null;
    },
    [customerOrders],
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
      if (order.status !== 'new' && order.status !== 'preparing') {
        throw new Error('لا يمكن إلغاء الطلب بعد شحنه أو إتمامه');
      }
      const orderNo = (order.orderNo || order.id).toUpperCase();
      const updatedAt = new Date().toISOString();

      if (cloudUser?.emailVerified && order.customerUid === cloudUser.uid) {
        await updateAppwriteOrder(orderNo, { status: 'cancelled' });
      } else {
        throw new Error('يرجى التواصل مع خدمة العملاء عبر واتساب لإلغاء الطلب');
      }

      setCustomerOrders((prev) =>
        prev.map((o) =>
          o.orderNo.toUpperCase() === orderNo || o.id === order.id
            ? { ...o, status: 'cancelled', updatedAt }
            : o,
        ),
      );
      setAdminOrders((prev) =>
        prev.map((o) =>
          o.orderNo.toUpperCase() === orderNo || o.id === order.id
            ? { ...o, status: 'cancelled', updatedAt }
            : o,
        ),
      );
      notify(`تم إلغاء الطلب ${orderNo}`);
    },
    [notify, cloudUser?.uid, cloudUser?.emailVerified],
  );

  const deleteOrder = useCallback(
    async (order: Order, actor: 'customer' | 'owner' = 'customer') => {
      const orderNo = (order.orderNo || order.id).toUpperCase();

      if (actor === 'owner') {
        if (!isCloudAdmin) throw new Error('يجب تسجيل الدخول كمالك سحابي لحذف الطلب');
        await deleteAppwriteOrder(orderNo);
      } else if (cloudUser?.emailVerified && order.customerUid === cloudUser.uid) {
        await deleteAppwriteOrder(orderNo);
      }

      setCustomerOrders((prev) =>
        prev.filter((o) => o.orderNo.toUpperCase() !== orderNo && o.id !== order.id),
      );
      setAdminOrders((prev) =>
        prev.filter((o) => o.orderNo.toUpperCase() !== orderNo && o.id !== order.id),
      );
      notify(`تم حذف الطلب ${orderNo} نهائيًا`);
    },
    [isCloudAdmin, notify, cloudUser?.uid, cloudUser?.emailVerified],
  );

  const saveSettings = useCallback(
    async (patch: Partial<StoreSettings>) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحفظ الإعدادات');
      }
      const merged = sanitizeSettingsForCloud({
        ...settings,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
      await saveAppwriteSettings(merged);
      setSettings(merged);
      writePublicCatalogCache({ settings: merged, categories, products });
      void createCloudBackup('auto').catch(() => {});
    },
    [settings, categories, products, isCloudAdmin],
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
      const applyLocalState = (prev: Product[]) => {
        const exists = prev.some((p) => p.id === clean.id || p.sku === clean.sku);
        if (exists) {
          return prev.map((p) => (p.id === clean.id || p.sku === clean.sku ? clean : p));
        }
        return [clean, ...prev];
      };

      await upsertAppwriteProduct(clean);
      setProducts((prev) => {
        const next = sortProductsForDisplay(applyLocalState(prev));
        writePublicCatalogCache({ settings, categories, products: next });
        return next;
      });
      void createCloudBackup('auto').catch(() => {});
    },
    [settings, categories, isCloudAdmin],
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

      const normalized = combined.map((p, idx) => ({
        ...p,
        sortOrder: idx,
      }));

      await updateAppwriteProductsOrder(normalized, prevOrderMap);

      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(PUBLIC_CATALOG_CACHE_KEY);
        }
      } catch {
        // ignore
      }

      serverCatalogRef.current = {
        ...serverCatalogRef.current,
        products: normalized,
      };
      setProducts(normalized);
      writePublicCatalogCache({ settings, categories, products: normalized });
      void createCloudBackup('auto').catch(() => {});
    },
    [products, settings, categories, isCloudAdmin],
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحذف المنتج');
      }
      const target = products.find((p) => p.id === id || p.sku === id);
      await deleteAppwriteProduct(target?.id || target?.sku || id);
      setProducts((prev) => {
        const next = prev.filter((p) => p.id !== id && p.sku !== id);
        writePublicCatalogCache({ settings, categories, products: next });
        return next;
      });
      void createCloudBackup('auto').catch(() => {});
    },
    [products, settings, categories, isCloudAdmin],
  );

  const upsertCategory = useCallback(
    async (category: Category) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحفظ التصنيف');
      }
      const clean = sanitizeCategoryForCloud(category);
      const applyLocalState = (prev: Category[]) => {
        const exists = prev.some((c) => c.id === clean.id || c.key === clean.key);
        if (exists) {
          return prev.map((c) => (c.id === clean.id || c.key === clean.key ? clean : c));
        }
        return [...prev, clean];
      };

      await upsertAppwriteCategory(clean);
      setCategories((prev) => {
        const next = applyLocalState(prev);
        writePublicCatalogCache({ settings, categories: next, products });
        return next;
      });
      void createCloudBackup('auto').catch(() => {});
    },
    [settings, products, isCloudAdmin],
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      if (!isCloudAdmin) {
        throw new Error('يجب تسجيل الدخول كمسؤول سحابي لحذف التصنيف');
      }
      const target = categories.find((c) => c.id === id || c.key === id);
      await deleteAppwriteCategory(target?.id || target?.key || id);
      setCategories((prev) => {
        const next = prev.filter((c) => c.id !== id && c.key !== id);
        writePublicCatalogCache({ settings, categories: next, products });
        return next;
      });
      void createCloudBackup('auto').catch(() => {});
    },
    [categories, settings, products, isCloudAdmin],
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
    writePublicCatalogCache({ settings: initialSettings, categories, products });
    notify('تمت استعادة الإعدادات الافتراضية على Appwrite بنجاح');
  }, [adminSession?.role, categories, products, notify]);

  const effectiveOrders = useMemo(() => {
    if (!adminSession) return customerOrders;
    const map = new Map<string, Order>();
    customerOrders.forEach((o) => map.set(o.orderNo, o));
    adminOrders.forEach((o) => map.set(o.orderNo, o));
    return [...map.values()].sort(
      (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
    );
  }, [adminSession, adminOrders, customerOrders]);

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
      orders: effectiveOrders,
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
      effectiveOrders,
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
