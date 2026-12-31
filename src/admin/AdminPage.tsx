import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  GripVertical,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Loader2,
  LogOut,
  Package,
  PanelBottom,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Link } from '../context/RouterContext';
import { ORDER_STATUSES, ORDER_STATUS_LABELS, useStore } from '../context/StoreContext';
import { ProductImage, StoreLogo } from '../components/StoreUI';
import { getAppwriteFileViewUrl } from '../lib/appwrite';
import { broadcastCatalogInvalidation, markLocalCacheStale } from '../lib/catalogCache';
import { uploadImageForCloudStore } from '../utils/cloudStorage';
import { useSeo } from '../utils/seo';
import AdminTrashPanel from './AdminTrashPanel';
import AdminSettingsSections from './AdminSettingsSections';
import AdminFooterSettings from './AdminFooterSettings';
import AdminAppwriteStats from './AdminAppwriteStats';
import type { Category, Order, OrderStatus, Product, StoreSettings, TrashedProduct } from '../types';

type AdminTab = 'products' | 'trash' | 'categories' | 'orders' | 'footer' | 'appwrite' | 'settings';

const CACHE_VERSION_STORAGE_KEY = 'newtech_cache_version';

function bumpClientCacheTimestamp(
  topic: 'products' | 'categories' | 'settings',
  reason:
    | 'product-added'
    | 'product-updated'
    | 'product-deleted'
    | 'products-reordered'
    | 'category-updated'
    | 'category-deleted'
    | 'settings-updated',
  serverVersion?: number,
) {
  const ver = typeof serverVersion === 'number' && serverVersion > 0 ? serverVersion : Date.now();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CACHE_VERSION_STORAGE_KEY, String(Date.now()));
    }
  } catch {
    // ignore storage quota errors
  }
  markLocalCacheStale(reason);
  broadcastCatalogInvalidation(reason, ver, topic);
}

function generateSku(): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ts = Date.now().toString(36).slice(-3).toUpperCase();
  return `NT-${ts}${rand}`;
}

function slugifyCategoryKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `cat-${Date.now().toString(36)}`;
}

function safeReceiptUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(val)) return val;
  if (val.startsWith('//')) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    // ignore invalid URL
  }
  return '';
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

const INPUT_CLS =
  'w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 text-[14px] font-medium text-[#1A1818] placeholder:text-[#9C8A88] transition focus:border-[#E04550] focus:outline-none focus:ring-2 focus:ring-[#E04550]/15';

const LABEL_CLS = 'mb-1 block text-[12px] font-bold text-[#5B5150]';

function AdminLogin() {
  const { settings, loginOwner } = useStore();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('أدخل البريد الإلكتروني أو اسم المستخدم وكلمة المرور');
      return;
    }
    setBusy(true);
    try {
      await loginOwner(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الدخول — تحقق من البيانات');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="warm-wash flex min-h-dvh items-center justify-center bg-[#FAF3F2] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-6 shadow-xl shadow-black/[0.04] md:p-8">
        <div className="flex flex-col items-center text-center">
          <StoreLogo logo={settings.logo} alt={settings.storeName} className="h-14 w-14" iconSize={24} />
          <h1 className="font-display mt-4 text-xl font-extrabold text-[#1A1818]">لوحة تحكم {settings.storeName || 'New Tech'}</h1>
          <p className="mt-1 text-[13px] font-medium text-[#7A6C6A]">
            سجّل الدخول بحساب الإدارة لإدارة المنتجات والتصنيفات مباشرة على Appwrite
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] font-bold text-red-700"
          >
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className={LABEL_CLS}>البريد الإلكتروني أو اسم المستخدم</label>
            <input
              required
              autoComplete="username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError(null);
              }}
              placeholder="admin@example.com"
              dir="ltr"
              className={`${INPUT_CLS} text-right`}
            />
          </div>
          <div>
            <label className={LABEL_CLS}>كلمة المرور</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="••••••••"
                dir="ltr"
                className={`${INPUT_CLS} pl-11 text-right`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-[#7A6C6A] transition hover:bg-black/[0.05] hover:text-[#1A1818]"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#E04550] px-5 text-[14px] font-extrabold text-white shadow-lg shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-60"
          >
            {busy ? <Loader2 size={18} className="animate-spin" /> : <KeyRound size={18} />}
            <span>{busy ? 'جارٍ تسجيل الدخول...' : 'دخول لوحة التحكم'}</span>
          </button>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#7A6C6A] transition hover:text-[#E04550]"
          >
            <ArrowRight size={15} />
            <span>العودة إلى المتجر</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

interface ProductFormState {
  isNew: boolean;
  id: string;
  sku: string;
  name: string;
  category: string;
  price: string;
  oldPrice: string;
  badge: string;
  desc: string;
  featuresText: string;
  outOfStock: boolean;
  images: string[];
  sortOrder?: number;
  rating?: number;
  ownerRating?: number;
  reviewCount?: number;
  createdAt: string;
}

function makeProductForm(categories: Category[], product?: Product): ProductFormState {
  if (product) {
    const imgs = Array.from(
      new Set([product.image, ...(Array.isArray(product.images) ? product.images : [])].filter(Boolean)),
    );
    return {
      isNew: false,
      id: product.id || product.sku,
      sku: product.sku || product.id,
      name: product.name || '',
      category: product.category || categories[0]?.key || 'headphones',
      price: String(product.price ?? ''),
      oldPrice: product.oldPrice && product.oldPrice > 0 ? String(product.oldPrice) : '',
      badge: product.badge || '',
      desc: product.desc || '',
      featuresText: Array.isArray(product.features) ? product.features.join('\n') : '',
      outOfStock: Boolean(product.outOfStock),
      images: imgs,
      sortOrder: typeof product.sortOrder === 'number' ? product.sortOrder : undefined,
      rating: typeof product.rating === 'number' ? product.rating : undefined,
      ownerRating: typeof product.ownerRating === 'number' ? product.ownerRating : undefined,
      reviewCount: typeof product.reviewCount === 'number' ? product.reviewCount : undefined,
      createdAt: product.createdAt || new Date().toISOString(),
    };
  }
  const sku = generateSku();
  return {
    isNew: true,
    id: sku,
    sku,
    name: '',
    category: categories[0]?.key || 'headphones',
    price: '',
    oldPrice: '',
    badge: '',
    desc: '',
    featuresText: '',
    outOfStock: false,
    images: [],
    createdAt: new Date().toISOString(),
  };
}

interface CategoryFormState {
  isNew: boolean;
  id: string;
  key: string;
  label: string;
  blurb: string;
  iconImage: string;
  order: string;
  parent: string;
}

function makeCategoryForm(categories: Category[], category?: Category): CategoryFormState {
  if (category) {
    return {
      isNew: false,
      id: category.id || category.key,
      key: category.key || category.id,
      label: category.label || '',
      blurb: category.blurb || '',
      iconImage: category.iconImage || '',
      order: String(category.order ?? 1),
      parent: category.parent || '',
    };
  }
  const nextOrder = categories.length ? Math.max(...categories.map((c) => Number(c.order) || 0)) + 1 : 1;
  return {
    isNew: true,
    id: '',
    key: '',
    label: '',
    blurb: '',
    iconImage: '',
    order: String(nextOrder),
    parent: '',
  };
}

export default function AdminPage() {
  const {
    settings: storeSettings,
    categories: storeCategories,
    products: storeProducts,
    adminSession,
    authReady,
    money,
    logoutAdmin,
    getAdminAuthHeader,
    updateOwnerCredentials,
  } = useStore();

  useSeo({
    title: `لوحة التحكم | ${storeSettings.storeName || 'New Tech'}`,
    description: 'لوحة إدارة متجر New Tech المرتبطة مباشرة بـ Appwrite.',
    canonicalPath: '/admin',
    robots: 'noindex, nofollow, noarchive',
    jsonLd: null,
  });

  const [tab, setTab] = useState<AdminTab>('products');
  const [products, setProducts] = useState<Product[]>(storeProducts);
  const [trashedProducts, setTrashedProducts] = useState<TrashedProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>(storeCategories);
  const [settings, setSettings] = useState<StoreSettings>(storeSettings);
  const [orders, setOrders] = useState<Order[]>([]);

  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Products filters, quick inline edits & drag/drop ordering
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);
  const [orderDirty, setOrderDirty] = useState(false);
  const storeSettingsRef = useRef<StoreSettings>(storeSettings);
  const orderDirtyRef = useRef<boolean>(orderDirty);
  useEffect(() => {
    storeSettingsRef.current = storeSettings;
  }, [storeSettings]);
  useEffect(() => {
    orderDirtyRef.current = orderDirty;
  }, [orderDirty]);
  const [savingOrder, setSavingOrder] = useState(false);
  const [draggedProdKey, setDraggedProdKey] = useState<string | null>(null);
  const [dragOverProdKey, setDragOverProdKey] = useState<string | null>(null);

  // Product modal state
  const [prodModal, setProdModal] = useState<ProductFormState | null>(null);
  const [prodImageUrlInput, setProdImageUrlInput] = useState('');
  const [uploadingProdImage, setUploadingProdImage] = useState(false);
  const [savingProd, setSavingProd] = useState(false);
  const [prodModalError, setProdModalError] = useState<string | null>(null);
  const prodFileInputRef = useRef<HTMLInputElement | null>(null);

  // Category modal state
  const [catModal, setCatModal] = useState<CategoryFormState | null>(null);
  const [uploadingCatImage, setUploadingCatImage] = useState(false);
  const [savingCat, setSavingCat] = useState(false);
  const [catModalError, setCatModalError] = useState<string | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [busyCatId, setBusyCatId] = useState<string | null>(null);
  const catFileInputRef = useRef<HTMLInputElement | null>(null);

  // Orders state
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);

  const isOwner = adminSession?.role === 'owner';

  const showSuccess = useCallback((text: string) => {
    setBanner({ type: 'success', text });
  }, []);

  const showError = useCallback((text: string) => {
    setBanner({ type: 'error', text });
  }, []);

  useEffect(() => {
    if (!banner || banner.type !== 'success') return;
    const t = setTimeout(() => setBanner(null), 5000);
    return () => clearTimeout(t);
  }, [banner]);

  const adminFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const execute = async (forceRefresh: boolean) => {
        const authHeader = await getAdminAuthHeader(forceRefresh);
        if (!authHeader) {
          throw new Error('انتهت جلسة التحقق — يرجى إعادة تسجيل الدخول');
        }
        const headers = new Headers(init.headers);
        headers.set('Authorization', authHeader);
        if (init.body && !headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        return fetch(url, { ...init, headers, cache: 'no-store' });
      };
      let resp = await execute(false);
      if (resp.status === 401) {
        resp = await execute(true);
      }
      return resp;
    },
    [getAdminAuthHeader],
  );

  const fetchLiveCatalog = useCallback(
    async (silent = false, forceRefresh = false) => {
      if (!adminSession) return;
      setLoadingCatalog(true);
      try {
        const resp = await adminFetch(forceRefresh ? '/api/admin/catalog?refresh=1' : '/api/admin/catalog');
        const data = (await resp.json().catch(() => null)) as {
          products?: Product[];
          trashedProducts?: TrashedProduct[];
          categories?: Category[];
          settings?: Partial<StoreSettings>;
          syncedAt?: string;
          error?: string;
        } | null;
        if (!resp.ok || !data) {
          throw new Error(data?.error || `تعذّر جلب البيانات من Appwrite (${resp.status})`);
        }
        if (Array.isArray(data.products) && !orderDirtyRef.current) {
          setProducts(data.products);
        }
        if (Array.isArray(data.trashedProducts)) {
          setTrashedProducts(data.trashedProducts);
        }
        if (Array.isArray(data.categories)) {
          setCategories(
            [...data.categories].sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
          );
        }
        if (data.settings) {
          const merged = { ...storeSettingsRef.current, ...data.settings } as StoreSettings;
          setSettings(merged);
        }
        setLastSyncedAt(data.syncedAt || new Date().toISOString());
        if (!silent) {
          showSuccess(
            `تم تحديث البيانات من Appwrite (${data.products?.length ?? 0} منتج · ${data.categories?.length ?? 0} تصنيف)`,
          );
        }
      } catch (err) {
        showError(err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite');
      } finally {
        setLoadingCatalog(false);
      }
    },
    [adminSession, adminFetch, showSuccess, showError],
  );

  const fetchOrders = useCallback(async () => {
    if (!adminSession) return;
    setLoadingOrders(true);
    try {
      const resp = await adminFetch('/api/orders');
      const data = (await resp.json().catch(() => null)) as { orders?: Order[]; error?: string } | null;
      if (!resp.ok || !data) {
        throw new Error(data?.error || `تعذّر جلب الطلبات (${resp.status})`);
      }
      setOrders(Array.isArray(data.orders) ? data.orders : []);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'تعذّر تحميل الطلبات');
    } finally {
      setLoadingOrders(false);
    }
  }, [adminSession, adminFetch, showError]);

  useEffect(() => {
    if (!adminSession) return;
    void fetchLiveCatalog(true);
    void fetchOrders();
  }, [adminSession, fetchLiveCatalog, fetchOrders]);

  // Helper to save a product directly to Appwrite via server route
  const persistProductToAppwrite = useCallback(
    async (payload: Product, reason: 'product-added' | 'product-updated') => {
      const resp = await adminFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = (await resp.json().catch(() => null)) as {
        product?: Product;
        cacheVersion?: number;
        persistedToAppwrite?: boolean;
        error?: string;
      } | null;
      if (!resp.ok || !json?.product) {
        throw new Error(json?.error || `فشل حفظ المنتج في Appwrite (${resp.status})`);
      }
      const saved = json.product;
      setProducts((prev) => {
        const byId = prev.some((p) => p.id === saved.id);
        const exists = byId || prev.some((p) => p.sku === saved.sku);
        if (exists) {
          return prev.map((p) => ((byId ? p.id === saved.id : p.sku === saved.sku) ? saved : p));
        }
        return [saved, ...prev];
      });
      bumpClientCacheTimestamp('products', reason, json.cacheVersion);
      return saved;
    },
    [adminFetch],
  );

  // Quick inline price save
  const handleQuickPriceSave = async (product: Product) => {
    const key = product.id || product.sku;
    const raw = quickPrices[key];
    const nextPrice = Number(raw);
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      showError('أدخل سعرًا صحيحًا أكبر من صفر');
      return;
    }
    setBusyProductId(key);
    try {
      const updated: Product = {
        ...product,
        price: nextPrice,
        oldPrice: product.oldPrice && product.oldPrice > nextPrice ? product.oldPrice : null,
      };
      const saved = await persistProductToAppwrite(updated, 'product-updated');
      setQuickPrices((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      showSuccess(`تم تحديث سعر «${saved.name}» إلى ${money(saved.price)} في Appwrite`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل تحديث السعر');
    } finally {
      setBusyProductId(null);
    }
  };

  // Quick stock toggle
  const handleQuickToggleStock = async (product: Product) => {
    const key = product.id || product.sku;
    const nextOut = !Boolean(product.outOfStock);
    setBusyProductId(key);
    try {
      const updated: Product = { ...product, outOfStock: nextOut };
      const saved = await persistProductToAppwrite(updated, 'product-updated');
      showSuccess(
        nextOut
          ? `تم تحويل «${saved.name}» إلى: نفذت الكمية`
          : `تم تحويل «${saved.name}» إلى: متوفر`,
      );
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل تحديث حالة التوفر');
    } finally {
      setBusyProductId(null);
    }
  };

  // Soft-delete product -> moves into Trash Bin (recoverable anytime or permanently deleted from Trash tab)
  const handleSoftDeleteProduct = async (product: Product) => {
    const targetId = product.id || product.sku;
    setBusyProductId(targetId);
    try {
      const resp = await adminFetch('/api/admin/publish-catalog', {
        method: 'POST',
        body: JSON.stringify({
          action: 'soft-delete-product',
          id: targetId,
          product,
        }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        trashedProducts?: TrashedProduct[];
        cacheVersion?: number;
        error?: string;
      } | null;
      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `فشل نقل المنتج إلى سلة المحذوفات (${resp.status})`);
      }
      setProducts((prev) => prev.filter((p) => p.id !== product.id && p.sku !== product.sku));
      if (Array.isArray(json.trashedProducts)) {
        setTrashedProducts(json.trashedProducts);
      }
      setConfirmDeleteProdId(null);
      bumpClientCacheTimestamp('products', 'product-deleted', json.cacheVersion);
      showSuccess(`تم نقل «${product.name}» إلى سلة المحذوفات وتحديث المتجر`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل نقل المنتج إلى سلة المحذوفات');
    } finally {
      setBusyProductId(null);
    }
  };

  // Drag-and-drop & step reordering of products (works globally or inside filtered category)
  const reorderProductsByKey = useCallback(
    (fromKey: string, toKey: string) => {
      if (!fromKey || !toKey || fromKey === toKey || searchQuery.trim()) return;
      setProducts((prev) => {
        const keyOf = (p: Product) => p.id || p.sku;
        if (categoryFilter === 'all') {
          const fromIdx = prev.findIndex((p) => keyOf(p) === fromKey);
          const toIdx = prev.findIndex((p) => keyOf(p) === toKey);
          if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
          const next = [...prev];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          return next.map((p, idx) => ({ ...p, sortOrder: idx }));
        }
        // Filtered category: preserve global positions of other categories while reordering slots inside this category
        const slotIndices: number[] = [];
        const subset: Product[] = [];
        prev.forEach((p, idx) => {
          if (p.category === categoryFilter) {
            slotIndices.push(idx);
            subset.push(p);
          }
        });
        const fromSub = subset.findIndex((p) => keyOf(p) === fromKey);
        const toSub = subset.findIndex((p) => keyOf(p) === toKey);
        if (fromSub < 0 || toSub < 0 || fromSub === toSub) return prev;
        const [moved] = subset.splice(fromSub, 1);
        subset.splice(toSub, 0, moved);
        const next = [...prev];
        slotIndices.forEach((globalIdx, sIdx) => {
          next[globalIdx] = subset[sIdx];
        });
        return next.map((p, idx) => ({ ...p, sortOrder: idx }));
      });
      setOrderDirty(true);
    },
    [searchQuery, categoryFilter],
  );

  const moveProductStep = useCallback(
    (key: string, delta: -1 | 1) => {
      if (searchQuery.trim()) return;
      const list = categoryFilter === 'all' ? products : products.filter((p) => p.category === categoryFilter);
      const idx = list.findIndex((p) => (p.id || p.sku) === key);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
      const targetKey = list[targetIdx].id || list[targetIdx].sku;
      reorderProductsByKey(key, targetKey);
    },
    [products, categoryFilter, searchQuery, reorderProductsByKey],
  );

  const handleSaveProductsOrder = async () => {
    if (!orderDirty || savingOrder) return;
    setSavingOrder(true);
    try {
      const orderIds = products.map((p) => p.id || p.sku).filter(Boolean);
      const resp = await adminFetch('/api/admin/publish-catalog', {
        method: 'POST',
        body: JSON.stringify({ action: 'reorder-products', orderIds }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        cacheVersion?: number;
        error?: string;
      } | null;
      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `فشل حفظ ترتيب المنتجات (${resp.status})`);
      }
      setOrderDirty(false);
      bumpClientCacheTimestamp('products', 'products-reordered', json.cacheVersion);
      showSuccess('تم حفظ ترتيب المنتجات الجديد في Appwrite وتحديث المتجر بنجاح');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل حفظ ترتيب المنتجات');
    } finally {
      setSavingOrder(false);
    }
  };

  // Product modal WebP upload
  const handleProductImageUpload = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length || !prodModal) return;
    setProdModalError(null);
    setUploadingProdImage(true);
    try {
      const files = Array.from(fileList);
      const uploadedUrls: string[] = [];
      for (const file of files) {
        const res = await uploadImageForCloudStore(file, 'products', {
          maxWidth: 900,
          quality: 0.78,
          productId: prodModal.sku || prodModal.id,
          authHeaderProvider: getAdminAuthHeader,
        });
        uploadedUrls.push(getAppwriteFileViewUrl(res.url));
      }
      setProdModal((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          images: Array.from(new Set([...prev.images, ...uploadedUrls])),
        };
      });
      showSuccess(`تم ضغط ورفع ${uploadedUrls.length} صورة إلى Appwrite Storage بنجاح`);
    } catch (err) {
      setProdModalError(err instanceof Error ? err.message : 'فشل رفع الصورة إلى Appwrite Storage');
    } finally {
      setUploadingProdImage(false);
      if (prodFileInputRef.current) prodFileInputRef.current.value = '';
    }
  };

  // Save product modal
  const handleSaveProductModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodModal || uploadingProdImage) return;
    setProdModalError(null);

    const name = prodModal.name.trim();
    const sku = prodModal.sku.trim() || generateSku();
    const price = Number(prodModal.price);
    const oldPriceNum = prodModal.oldPrice.trim() ? Number(prodModal.oldPrice) : NaN;

    if (!name) {
      setProdModalError('اسم المنتج مطلوب');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setProdModalError('السعر يجب أن يكون رقمًا أكبر من صفر');
      return;
    }

    const features = prodModal.featuresText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanImages = prodModal.images.map((u) => getAppwriteFileViewUrl(u)).filter(Boolean);

    const productRecord: Product = {
      id: prodModal.isNew ? sku : prodModal.id || sku,
      sku,
      name,
      category: prodModal.category || categories[0]?.key || 'headphones',
      price,
      oldPrice: Number.isFinite(oldPriceNum) && oldPriceNum > price ? oldPriceNum : null,
      badge: prodModal.badge.trim(),
      rating: prodModal.rating ?? 0,
      ownerRating: prodModal.ownerRating,
      reviewCount: prodModal.reviewCount,
      desc: prodModal.desc.trim(),
      features,
      image: cleanImages[0] || '',
      images: cleanImages,
      credit: settings.storeName || 'New Tech',
      outOfStock: Boolean(prodModal.outOfStock),
      sortOrder: prodModal.sortOrder,
      createdAt: prodModal.createdAt || new Date().toISOString(),
    };

    setSavingProd(true);
    try {
      const saved = await persistProductToAppwrite(
        productRecord,
        prodModal.isNew ? 'product-added' : 'product-updated',
      );
      setProdModal(null);
      showSuccess(
        prodModal.isNew
          ? `تمت إضافة المنتج «${saved.name}» في Appwrite وتحديث المتجر بنجاح`
          : `تم تعديل المنتج «${saved.name}» في Appwrite وتحديث المتجر بنجاح`,
      );
    } catch (err) {
      setProdModalError(err instanceof Error ? err.message : 'فشل حفظ المنتج في Appwrite');
    } finally {
      setSavingProd(false);
    }
  };

  // Category modal WebP upload
  const handleCategoryImageUpload = async (file: File | null) => {
    if (!file || !catModal) return;
    setCatModalError(null);
    setUploadingCatImage(true);
    try {
      const res = await uploadImageForCloudStore(file, 'categories', {
        maxWidth: 600,
        quality: 0.8,
        authHeaderProvider: getAdminAuthHeader,
      });
      setCatModal((prev) => (prev ? { ...prev, iconImage: getAppwriteFileViewUrl(res.url) } : prev));
    } catch (err) {
      setCatModalError(err instanceof Error ? err.message : 'فشل رفع صورة التصنيف');
    } finally {
      setUploadingCatImage(false);
      if (catFileInputRef.current) catFileInputRef.current.value = '';
    }
  };

  // Save category modal
  const handleSaveCategoryModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catModal || uploadingCatImage) return;
    setCatModalError(null);

    const label = catModal.label.trim();
    const key = slugifyCategoryKey(catModal.key || label);
    if (!label) {
      setCatModalError('اسم التصنيف مطلوب');
      return;
    }

    const payload: Category = {
      id: catModal.isNew ? key : catModal.id || key,
      key,
      label,
      blurb: catModal.blurb.trim(),
      icon: 'other',
      iconImage: getAppwriteFileViewUrl(catModal.iconImage.trim()),
      order: Number(catModal.order) || 1,
      parent: catModal.parent.trim(),
    };

    setSavingCat(true);
    try {
      const resp = await adminFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = (await resp.json().catch(() => null)) as {
        category?: Category;
        cacheVersion?: number;
        error?: string;
      } | null;
      if (!resp.ok || !json?.category) {
        throw new Error(json?.error || `فشل حفظ التصنيف في Appwrite (${resp.status})`);
      }
      const saved = json.category;
      setCategories((prev) => {
        const exists = prev.some((c) => c.id === saved.id || c.key === saved.key);
        const next = exists
          ? prev.map((c) => (c.id === saved.id || c.key === saved.key ? saved : c))
          : [...prev, saved];
        return next.sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
      });
      setCatModal(null);
      bumpClientCacheTimestamp('categories', 'category-updated', json.cacheVersion);
      showSuccess(`تم حفظ التصنيف «${saved.label}» في Appwrite وتحديث المتجر بنجاح`);
    } catch (err) {
      setCatModalError(err instanceof Error ? err.message : 'فشل حفظ التصنيف');
    } finally {
      setSavingCat(false);
    }
  };

  // Delete category
  const handleDeleteCategory = async (category: Category) => {
    const targetId = category.id || category.key;
    setBusyCatId(targetId);
    try {
      const resp = await adminFetch(`/api/admin/categories/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        cacheVersion?: number;
        error?: string;
      } | null;
      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `فشل حذف التصنيف (${resp.status})`);
      }
      setCategories((prev) => prev.filter((c) => c.id !== category.id && c.key !== category.key));
      setConfirmDeleteCatId(null);
      bumpClientCacheTimestamp('categories', 'category-deleted', json.cacheVersion);
      showSuccess(`تم حذف التصنيف «${category.label}» من Appwrite`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل حذف التصنيف');
    } finally {
      setBusyCatId(null);
    }
  };

  // Order status update
  const handleUpdateOrderStatus = async (order: Order, nextStatus: OrderStatus) => {
    const targetId = order.id || order.orderNo;
    setBusyOrderId(targetId);
    try {
      const resp = await adminFetch(`/api/admin/orders/${encodeURIComponent(targetId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = (await resp.json().catch(() => null)) as { order?: Order; error?: string } | null;
      if (!resp.ok) {
        throw new Error(json?.error || `فشل تحديث حالة الطلب (${resp.status})`);
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id || o.orderNo === order.orderNo ? { ...o, status: nextStatus } : o,
        ),
      );
      showSuccess(`تم تحديث حالة الطلب ${order.orderNo} إلى «${ORDER_STATUS_LABELS[nextStatus]}»`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل تحديث حالة الطلب');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: Order) => {
    const targetId = order.id || order.orderNo;
    setBusyOrderId(targetId);
    try {
      const resp = await adminFetch(`/api/admin/orders/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      const json = (await resp.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `فشل حذف الطلب (${resp.status})`);
      }
      setOrders((prev) => prev.filter((o) => o.id !== order.id && o.orderNo !== order.orderNo));
      setConfirmDeleteOrderId(null);
      showSuccess(`تم حذف الطلب ${order.orderNo}`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'فشل حذف الطلب');
    } finally {
      setBusyOrderId(null);
    }
  };

  const categoryLabelMap = useMemo(() => {
    const m = new Map<string, string>();
    categories.forEach((c) => {
      m.set(c.key, c.label);
      m.set(c.id, c.label);
    });
    return m;
  }, [categories]);

  const categoryProductCounts = useMemo(() => {
    const m = new Map<string, number>();
    products.forEach((p) => {
      m.set(p.category, (m.get(p.category) || 0) + 1);
    });
    return m;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      const catText = (categoryLabelMap.get(p.category) || '').toLowerCase();
      return (
        (p.name || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.id || '').toLowerCase().includes(q) ||
        catText.includes(q)
      );
    });
  }, [products, searchQuery, categoryFilter, categoryLabelMap]);

  if (!authReady) {
    return (
      <div dir="rtl" className="flex min-h-dvh items-center justify-center bg-[#FAF3F2] px-4">
        <div className="flex items-center gap-2.5 rounded-2xl border border-black/[0.08] bg-white px-5 py-4 shadow-sm">
          <Loader2 size={20} className="animate-spin text-[#E04550]" />
          <span className="text-[13.5px] font-bold text-[#1A1818]">جارٍ التحقق من الجلسة...</span>
        </div>
      </div>
    );
  }

  if (!adminSession) {
    return <AdminLogin />;
  }

  const tabs: { id: AdminTab; label: string; count?: number; icon: React.ComponentType<{ size?: number }> }[] = [
    { id: 'products', label: 'المنتجات', count: products.length, icon: ShoppingBag },
    { id: 'trash', label: 'سلة المحذوفات', count: trashedProducts.length, icon: Trash2 },
    { id: 'categories', label: 'التصنيفات', count: categories.length, icon: LayoutGrid },
    { id: 'orders', label: 'الطلبات', count: orders.length, icon: Package },
    { id: 'footer', label: 'إعدادات التذييل', icon: PanelBottom },
    { id: 'appwrite', label: 'تحليل Appwrite', icon: Activity },
    { id: 'settings', label: 'الإعدادات', icon: Settings },
  ];

  const canReorder = !searchQuery.trim();

  return (
    <div dir="rtl" className="min-h-dvh bg-[#FAF3F2] text-[#1A1818]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-black/[0.07] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <StoreLogo logo={settings.logo} alt={settings.storeName} className="h-9 w-9 shrink-0" iconSize={18} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display truncate text-[15px] font-extrabold text-[#1A1818] md:text-[17px]">
                  لوحة التحكم
                </h1>
                <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 sm:inline-flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Appwrite
                </span>
              </div>
              <p className="truncate text-[11px] font-medium text-[#7A6C6A]">
                {adminSession.email || adminSession.username}
                {lastSyncedAt ? ` · آخر تحديث ${new Date(lastSyncedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}` : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              to="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E04550]/25 bg-[#E04550]/10 px-2.5 text-[12px] font-extrabold text-[#E04550] transition hover:bg-[#E04550] hover:text-white sm:px-3"
            >
              <ExternalLink size={14} />
              <span>المتجر</span>
            </Link>
            <button
              type="button"
              onClick={() => void logoutAdmin()}
              title="تسجيل الخروج"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.08] bg-white px-2.5 text-[12px] font-bold text-[#5B5150] transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:px-3"
            >
              <LogOut size={15} />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>

        {/* Simple Tab Bar */}
        <div className="mx-auto max-w-6xl px-4 pb-2 md:px-6">
          <nav className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    if (t.id === 'orders') void fetchOrders();
                  }}
                  className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[13px] font-extrabold transition ${
                    active
                      ? 'bg-[#E04550] text-white shadow-md shadow-[#E04550]/25'
                      : 'bg-[#FAF3F2] text-[#5B5150] hover:bg-black/[0.05] hover:text-[#1A1818]'
                  }`}
                >
                  <Icon size={16} />
                  <span>{t.label}</span>
                  {typeof t.count === 'number' && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                        active ? 'bg-white/25 text-white' : 'bg-white text-[#7A6C6A]'
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 pb-16 md:px-6">
        {/* Global Success / Error Banner */}
        {banner && (
          <div
            role={banner.type === 'error' ? 'alert' : 'status'}
            className={`mb-4 flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-[13.5px] font-bold shadow-sm ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <div className="flex items-start gap-2">
              {banner.type === 'success' ? (
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="إغلاق"
              className="rounded-lg p-1 opacity-70 transition hover:opacity-100"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* ==================== PRODUCTS TAB ==================== */}
        {tab === 'products' && (
          <section className="space-y-4">
            <div className="flex flex-col gap-2.5 rounded-2xl border border-black/[0.07] bg-white p-3.5 shadow-sm sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search size={17} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#9C8A88]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم أو الكود (SKU)..."
                  className={`${INPUT_CLS} pr-10`}
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className={`${INPUT_CLS} sm:w-48`}
              >
                <option value="all">كل التصنيفات ({products.length})</option>
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} ({categoryProductCounts.get(c.key) || 0})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setProdModalError(null);
                  setProdImageUrlInput('');
                  setProdModal(makeProductForm(categories));
                }}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#E04550] px-5 text-[14px] font-extrabold text-white shadow-md shadow-[#E04550]/25 transition hover:bg-[#C93A45]"
              >
                <Plus size={18} />
                <span>إضافة منتج</span>
              </button>
            </div>

            {/* Reorder Tip & Unsaved Order Action Bar */}
            {products.length > 1 && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-4 py-2.5 text-[12.5px] font-bold ${
                  orderDirty
                    ? 'border-[#E04550]/35 bg-[#FFF5F5] text-[#1A1818] shadow-sm'
                    : 'border-black/[0.06] bg-white/80 text-[#7A6C6A]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <GripVertical size={16} className={orderDirty ? 'text-[#E04550]' : 'text-[#9C8A88]'} />
                  <span>
                    {orderDirty
                      ? 'تم تعديل أماكن المنتجات — اضغط «حفظ الترتيب الجديد» لاعتماد الترتيب في المتجر'
                      : canReorder
                        ? 'اسحب أي منتج وأفلته أو استخدم أسهم الصعود والنزول لإعادة ترتيب المنتجات'
                        : 'امسح نص البحث لتفعيل السحب والإفلات وإعادة ترتيب المنتجات'}
                  </span>
                </div>
                {orderDirty ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingOrder}
                      onClick={() => void handleSaveProductsOrder()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#E04550] px-4 text-[12.5px] font-extrabold text-white shadow-sm hover:bg-[#C93A45] disabled:opacity-60"
                    >
                      {savingOrder ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                      <span>{savingOrder ? 'جارٍ الحفظ...' : 'حفظ الترتيب الجديد'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingOrder}
                      onClick={() => {
                        setOrderDirty(false);
                        void fetchLiveCatalog(true);
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-3 text-[12px] font-bold text-[#5B5150]"
                    >
                      <RotateCcw size={13} />
                      <span>تراجع</span>
                    </button>
                  </div>
                ) : searchQuery.trim() ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11.5px] font-bold text-[#1A1818]"
                  >
                    مسح البحث
                  </button>
                ) : null}
              </div>
            )}

            {loadingCatalog && products.length === 0 ? (
              <div className="flex items-center justify-center rounded-2xl border border-black/[0.07] bg-white py-14">
                <Loader2 size={24} className="animate-spin text-[#E04550]" />
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-black/[0.07] bg-white px-4 py-12 text-center">
                <ShoppingBag size={30} className="mx-auto text-[#C7B7B5]" />
                <p className="mt-2 text-[14px] font-bold text-[#5B5150]">لا توجد منتجات مطابقة للبحث</p>
              </div>
            ) : (
              <>
                {/* Mobile Cards */}
                <div className="space-y-3 md:hidden">
                  {filteredProducts.map((p, idx) => {
                    const key = p.id || p.sku;
                    const priceVal = quickPrices[key] ?? String(p.price);
                    const priceChanged = quickPrices[key] !== undefined && Number(quickPrices[key]) !== p.price;
                    const isBusy = busyProductId === key;
                    const isDragTarget = dragOverProdKey === key && draggedProdKey !== key;
                    return (
                      <div
                        key={key}
                        draggable={canReorder}
                        onDragStart={() => setDraggedProdKey(key)}
                        onDragOver={(e) => {
                          if (!canReorder) return;
                          e.preventDefault();
                          if (dragOverProdKey !== key) setDragOverProdKey(key);
                        }}
                        onDrop={(e) => {
                          if (!canReorder) return;
                          e.preventDefault();
                          if (draggedProdKey) reorderProductsByKey(draggedProdKey, key);
                          setDraggedProdKey(null);
                          setDragOverProdKey(null);
                        }}
                        onDragEnd={() => {
                          setDraggedProdKey(null);
                          setDragOverProdKey(null);
                        }}
                        className={`rounded-2xl border bg-white p-3.5 shadow-sm transition ${
                          isDragTarget
                            ? 'border-[#E04550] ring-2 ring-[#E04550]/20'
                            : draggedProdKey === key
                              ? 'border-[#E04550]/40 opacity-60'
                              : 'border-black/[0.07]'
                        }`}
                      >
                        <div className="flex gap-3">
                          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-black/[0.06] bg-[#FAF3F2]">
                            <ProductImage src={p.image} alt={p.name} className="h-full w-full object-contain" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="truncate text-[14px] font-extrabold text-[#1A1818]">{p.name}</p>
                              {canReorder && (
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveProductStep(key, -1)}
                                    aria-label="تحريك للأعلى"
                                    className="grid h-7 w-7 place-items-center rounded-lg border border-black/[0.1] bg-[#FAF3F2] text-[#1A1818] disabled:opacity-35"
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === filteredProducts.length - 1}
                                    onClick={() => moveProductStep(key, 1)}
                                    aria-label="تحريك للأسفل"
                                    className="grid h-7 w-7 place-items-center rounded-lg border border-black/[0.1] bg-[#FAF3F2] text-[#1A1818] disabled:opacity-35"
                                  >
                                    <ArrowDown size={13} />
                                  </button>
                                </div>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11.5px] font-medium text-[#7A6C6A]">
                              {categoryLabelMap.get(p.category) || p.category} · <span dir="ltr">{p.sku}</span>
                            </p>
                            <div className="mt-2 flex items-center gap-1.5">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                value={priceVal}
                                onChange={(e) => setQuickPrices((prev) => ({ ...prev, [key]: e.target.value }))}
                                className="h-9 w-24 rounded-lg border border-black/[0.12] bg-[#FAF3F2] px-2.5 text-[13px] font-extrabold text-[#1A1818] tabular-nums focus:border-[#E04550] focus:bg-white focus:outline-none"
                              />
                              <span className="text-[11px] font-bold text-[#7A6C6A]">{settings.currency || 'ج.م'}</span>
                              {priceChanged && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleQuickPriceSave(p)}
                                  className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11.5px] font-extrabold text-white disabled:opacity-50"
                                >
                                  {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                                  <span>حفظ</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleQuickToggleStock(p)}
                            className={`h-9 flex-1 rounded-xl px-3 text-[12px] font-extrabold transition disabled:opacity-50 ${
                              p.outOfStock
                                ? 'border border-amber-300 bg-amber-50 text-amber-800'
                                : 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {p.outOfStock ? 'نفذت الكمية' : 'متوفر بالمخزون'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProdModalError(null);
                              setProdImageUrlInput('');
                              setProdModal(makeProductForm(categories, p));
                            }}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 text-[12px] font-bold text-[#1A1818]"
                          >
                            <Pencil size={14} />
                            <span>تعديل</span>
                          </button>
                          {confirmDeleteProdId === key ? (
                            <div className="flex w-full items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSoftDeleteProduct(p)}
                                className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-red-600 text-[12px] font-extrabold text-white disabled:opacity-50"
                              >
                                {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                                <span>نقل لسلة المحذوفات</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProdId(null)}
                                className="h-9 rounded-xl border border-black/[0.1] bg-white px-3 text-[12px] font-bold text-[#5B5150]"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProdId(key)}
                              className="inline-flex h-9 items-center justify-center rounded-xl border border-red-200 bg-red-50 px-3 text-red-700"
                              aria-label="نقل لسلة المحذوفات"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-sm md:block">
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-[13.5px]">
                      <thead className="border-b border-black/[0.07] bg-[#FAF3F2] text-[12px] font-extrabold text-[#5B5150]">
                        <tr>
                          <th className="w-24 px-3 py-3 text-center">الترتيب</th>
                          <th className="px-4 py-3">المنتج</th>
                          <th className="px-4 py-3">التصنيف</th>
                          <th className="px-4 py-3">السعر ({settings.currency || 'ج.م'})</th>
                          <th className="px-4 py-3">الحالة</th>
                          <th className="px-4 py-3 text-left">إجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.05]">
                        {filteredProducts.map((p, idx) => {
                          const key = p.id || p.sku;
                          const priceVal = quickPrices[key] ?? String(p.price);
                          const priceChanged = quickPrices[key] !== undefined && Number(quickPrices[key]) !== p.price;
                          const isBusy = busyProductId === key;
                          const isDragTarget = dragOverProdKey === key && draggedProdKey !== key;
                          return (
                            <tr
                              key={key}
                              draggable={canReorder}
                              onDragStart={() => setDraggedProdKey(key)}
                              onDragOver={(e) => {
                                if (!canReorder) return;
                                e.preventDefault();
                                if (dragOverProdKey !== key) setDragOverProdKey(key);
                              }}
                              onDrop={(e) => {
                                if (!canReorder) return;
                                e.preventDefault();
                                if (draggedProdKey) reorderProductsByKey(draggedProdKey, key);
                                setDraggedProdKey(null);
                                setDragOverProdKey(null);
                              }}
                              onDragEnd={() => {
                                setDraggedProdKey(null);
                                setDragOverProdKey(null);
                              }}
                              className={`transition ${
                                isDragTarget
                                  ? 'bg-[#FFF0F1] ring-1 ring-inset ring-[#E04550]/50'
                                  : draggedProdKey === key
                                    ? 'bg-[#FAF3F2] opacity-50'
                                    : 'hover:bg-[#FAF3F2]/50'
                              }`}
                            >
                              <td className="px-3 py-3 text-center">
                                <div className="inline-flex items-center gap-1">
                                  <span
                                    title={canReorder ? 'اسحب لتغيير الترتيب' : 'امسح البحث للترتيب'}
                                    className={`grid h-7 w-7 place-items-center rounded-lg ${
                                      canReorder ? 'cursor-grab text-[#7A6C6A] hover:bg-black/[0.05]' : 'text-[#D3C7C5]'
                                    }`}
                                  >
                                    <GripVertical size={15} />
                                  </span>
                                  {canReorder && (
                                    <div className="flex flex-col gap-0.5">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => moveProductStep(key, -1)}
                                        aria-label="صعود"
                                        className="grid h-4 w-5 place-items-center rounded text-[#7A6C6A] hover:bg-black/[0.06] disabled:opacity-25"
                                      >
                                        <ArrowUp size={11} />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === filteredProducts.length - 1}
                                        onClick={() => moveProductStep(key, 1)}
                                        aria-label="نزول"
                                        className="grid h-4 w-5 place-items-center rounded text-[#7A6C6A] hover:bg-black/[0.06] disabled:opacity-25"
                                      >
                                        <ArrowDown size={11} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3">
                                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-black/[0.06] bg-[#FAF3F2]">
                                    <ProductImage src={p.image} alt={p.name} className="h-full w-full object-contain" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="max-w-[240px] truncate font-extrabold text-[#1A1818]">{p.name}</p>
                                    <p className="text-[11.5px] font-medium text-[#7A6C6A]" dir="ltr">
                                      {p.sku}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-[12.5px] font-bold text-[#5B5150]">
                                {categoryLabelMap.get(p.category) || p.category}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min="1"
                                    step="any"
                                    value={priceVal}
                                    onChange={(e) => setQuickPrices((prev) => ({ ...prev, [key]: e.target.value }))}
                                    className="h-9 w-24 rounded-lg border border-black/[0.12] bg-white px-2.5 text-[13px] font-extrabold text-[#1A1818] tabular-nums focus:border-[#E04550] focus:outline-none"
                                  />
                                  {priceChanged && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleQuickPriceSave(p)}
                                      className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11.5px] font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                      {isBusy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                                      <span>حفظ</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleQuickToggleStock(p)}
                                  className={`h-8 rounded-full px-3 text-[12px] font-extrabold transition disabled:opacity-50 ${
                                    p.outOfStock
                                      ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                      : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  }`}
                                >
                                  {p.outOfStock ? 'نفذت الكمية' : 'متوفر'}
                                </button>
                              </td>
                              <td className="px-4 py-3 text-left">
                                {confirmDeleteProdId === key ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleSoftDeleteProduct(p)}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-[12px] font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
                                    >
                                      {isBusy ? <Loader2 size={12} className="animate-spin" /> : null}
                                      <span>نقل للسلة</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteProdId(null)}
                                      className="h-8 rounded-lg border border-black/[0.1] bg-white px-2.5 text-[12px] font-bold text-[#5B5150]"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setProdModalError(null);
                                        setProdImageUrlInput('');
                                        setProdModal(makeProductForm(categories, p));
                                      }}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 text-[12px] font-bold text-[#1A1818] hover:border-[#E04550]/40 hover:text-[#E04550]"
                                    >
                                      <Pencil size={13} />
                                      <span>تعديل</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteProdId(key)}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                                      title="نقل إلى سلة المحذوفات"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* ==================== TRASH BIN TAB ==================== */}
        {tab === 'trash' && (
          <AdminTrashPanel
            trashedProducts={trashedProducts}
            money={money}
            adminFetch={adminFetch}
            onRestored={(nextTrashed, cacheVer, msg) => {
              setTrashedProducts(nextTrashed);
              bumpClientCacheTimestamp('products', 'product-added', cacheVer);
              void fetchLiveCatalog(true, false);
              showSuccess(msg);
            }}
            onPermanentDeleted={(nextTrashed, cacheVer, msg) => {
              setTrashedProducts(nextTrashed);
              bumpClientCacheTimestamp('products', 'product-deleted', cacheVer);
              showSuccess(msg);
            }}
            onError={showError}
          />
        )}

        {/* ==================== CATEGORIES TAB ==================== */}
        {tab === 'categories' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
              <div>
                <h2 className="font-display text-[16px] font-extrabold text-[#1A1818]">تصنيفات المتجر</h2>
                <p className="text-[12px] font-medium text-[#7A6C6A]">إجمالي التصنيفات المسجلة في Appwrite: {categories.length}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCatModalError(null);
                  setCatModal(makeCategoryForm(categories));
                }}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#E04550] px-5 text-[13.5px] font-extrabold text-white shadow-md shadow-[#E04550]/25 transition hover:bg-[#C93A45]"
              >
                <FolderPlus size={18} />
                <span>إضافة تصنيف</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map((cat) => {
                const key = cat.id || cat.key;
                const count = categoryProductCounts.get(cat.key) || 0;
                const isBusy = busyCatId === key;
                return (
                  <div key={key} className="flex flex-col justify-between rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
                    <div className="flex items-start gap-3">
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/[0.06] bg-[#FAF3F2] flex items-center justify-center">
                        {cat.iconImage ? (
                          <img
                            src={getAppwriteFileViewUrl(cat.iconImage)}
                            alt={cat.label}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <LayoutGrid size={22} className="text-[#B4A2A0]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[14.5px] font-extrabold text-[#1A1818]">{cat.label}</h3>
                        <p className="text-[11.5px] font-medium text-[#7A6C6A]" dir="ltr">
                          {cat.key}
                        </p>
                        <p className="mt-1 text-[11.5px] font-bold text-[#E04550]">
                          {count} منتج · ترتيب {cat.order || 1}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2 border-t border-black/[0.06] pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setCatModalError(null);
                          setCatModal(makeCategoryForm(categories, cat));
                        }}
                        className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-black/[0.1] bg-white text-[12.5px] font-bold text-[#1A1818] hover:border-[#E04550]/40 hover:text-[#E04550]"
                      >
                        <Pencil size={14} />
                        <span>تعديل</span>
                      </button>
                      {confirmDeleteCatId === key ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteCategory(cat)}
                            className="inline-flex h-9 items-center gap-1 rounded-xl bg-red-600 px-3 text-[12px] font-extrabold text-white disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 size={13} className="animate-spin" /> : null}
                            <span>تأكيد</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCatId(null)}
                            className="h-9 rounded-xl border border-black/[0.1] px-2.5 text-[12px] font-bold text-[#5B5150]"
                          >
                            إلغاء
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(key)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                          aria-label="حذف"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ==================== ORDERS TAB ==================== */}
        {tab === 'orders' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
              <div>
                <h2 className="font-display text-[16px] font-extrabold text-[#1A1818]">الطلبات الواردة</h2>
                <p className="text-[12px] font-medium text-[#7A6C6A]">إجمالي الطلبات: {orders.length}</p>
              </div>
              <button
                type="button"
                onClick={() => void fetchOrders()}
                disabled={loadingOrders}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 text-[12.5px] font-bold text-[#1A1818] hover:bg-[#FAF3F2]"
              >
                <RefreshCw size={15} className={loadingOrders ? 'animate-spin text-[#E04550]' : ''} />
                <span>تحديث</span>
              </button>
            </div>

            {loadingOrders && orders.length === 0 ? (
              <div className="flex items-center justify-center rounded-2xl border border-black/[0.07] bg-white py-14">
                <Loader2 size={24} className="animate-spin text-[#E04550]" />
              </div>
            ) : orders.length === 0 ? (
              <div className="rounded-2xl border border-black/[0.07] bg-white px-4 py-12 text-center">
                <Package size={30} className="mx-auto text-[#C7B7B5]" />
                <p className="mt-2 text-[14px] font-bold text-[#5B5150]">لا توجد طلبات مسجلة حاليًا</p>
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => {
                  const key = order.id || order.orderNo;
                  const isBusy = busyOrderId === key;
                  const receipt = safeReceiptUrl(order.paymentProof);
                  return (
                    <div key={key} className="rounded-2xl border border-black/[0.07] bg-white p-4 shadow-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-display text-[15px] font-extrabold text-[#1A1818]" dir="ltr">
                            {order.orderNo}
                          </p>
                          <p className="text-[12px] font-medium text-[#7A6C6A]">{formatDate(order.placedAt)}</p>
                        </div>
                        <p className="text-[16px] font-extrabold text-[#E04550] tabular-nums">{money(order.total)}</p>
                      </div>

                      <div className="mt-2.5 grid gap-1 text-[13px] font-medium text-[#5B5150] sm:grid-cols-2">
                        <p>
                          <span className="font-bold text-[#1A1818]">العميل:</span> {order.customer?.name || '—'}
                        </p>
                        <p>
                          <span className="font-bold text-[#1A1818]">الهاتف:</span>{' '}
                          <span dir="ltr">{order.customer?.phone || '—'}</span>
                        </p>
                        <p>
                          <span className="font-bold text-[#1A1818]">العنوان:</span> {order.customer?.city || ''}{' '}
                          {order.customer?.address || ''}
                        </p>
                        <p>
                          <span className="font-bold text-[#1A1818]">الدفع:</span> {order.paymentLabel || order.payment}
                        </p>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3">
                        <select
                          disabled={isBusy}
                          value={order.status}
                          onChange={(e) => void handleUpdateOrderStatus(order, e.target.value as OrderStatus)}
                          className="h-9 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-3 text-[12.5px] font-bold text-[#1A1818] focus:border-[#E04550] focus:outline-none"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {ORDER_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>

                        {receipt && (
                          <button
                            type="button"
                            onClick={() => setReceiptPreviewUrl(receipt)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 text-[12px] font-bold text-[#1A1818]"
                          >
                            <CreditCard size={14} />
                            <span>إيصال الدفع</span>
                          </button>
                        )}

                        {isOwner &&
                          (confirmDeleteOrderId === key ? (
                            <div className="mr-auto flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteOrder(order)}
                                className="h-9 rounded-xl bg-red-600 px-3 text-[12px] font-extrabold text-white"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderId(null)}
                                className="h-9 rounded-xl border border-black/[0.1] px-2.5 text-[12px] font-bold"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(key)}
                              className="mr-auto inline-flex h-9 items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-[12px] font-bold text-red-700"
                            >
                              <Trash2 size={14} />
                              <span>حذف</span>
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ==================== FOOTER TAB ==================== */}
        {tab === 'footer' && (
          <AdminFooterSettings
            settings={settings}
            adminFetch={adminFetch}
            onSettingsSaved={(nextSettings, cacheVer, msg) => {
              setSettings(nextSettings);
              bumpClientCacheTimestamp('settings', 'settings-updated', cacheVer);
              showSuccess(msg);
            }}
            onError={showError}
          />
        )}

        {/* ==================== APPWRITE STATS TAB ==================== */}
        {tab === 'appwrite' && (
          <AdminAppwriteStats adminFetch={adminFetch} onError={showError} />
        )}

        {/* ==================== SETTINGS TAB ==================== */}
        {tab === 'settings' && (
          <AdminSettingsSections
            settings={settings}
            adminSession={adminSession}
            adminFetch={adminFetch}
            getAdminAuthHeader={getAdminAuthHeader}
            updateOwnerCredentials={updateOwnerCredentials}
            onSettingsSaved={(nextSettings, cacheVer, msg) => {
              setSettings(nextSettings);
              bumpClientCacheTimestamp('settings', 'settings-updated', cacheVer);
              showSuccess(msg);
            }}
            onError={showError}
            onSuccess={showSuccess}
          />
        )}
      </main>

      {/* ==================== PRODUCT ADD / EDIT MODAL ==================== */}
      {prodModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingProd && !uploadingProdImage) setProdModal(null);
          }}
        >
          <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-4">
              <h2 className="font-display text-[17px] font-extrabold text-[#1A1818]">
                {prodModal.isNew ? 'إضافة منتج جديد' : 'تعديل المنتج'}
              </h2>
              <button
                type="button"
                disabled={savingProd || uploadingProdImage}
                onClick={() => setProdModal(null)}
                aria-label="إغلاق"
                className="grid h-9 w-9 place-items-center rounded-xl text-[#7A6C6A] hover:bg-black/[0.05] disabled:opacity-40"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveProductModal} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {prodModalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] font-bold text-red-700"
                >
                  <AlertCircle size={17} className="mt-0.5 shrink-0" />
                  <span>{prodModalError}</span>
                </div>
              )}

              <div>
                <label className={LABEL_CLS}>اسم المنتج *</label>
                <input
                  required
                  value={prodModal.name}
                  onChange={(e) => setProdModal((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
                  placeholder="مثال: سماعة سقف JBL 6 بوصة"
                  className={INPUT_CLS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>السعر ({settings.currency || 'ج.م'}) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    step="any"
                    value={prodModal.price}
                    onChange={(e) => setProdModal((prev) => (prev ? { ...prev, price: e.target.value } : prev))}
                    placeholder="1500"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>السعر قبل الخصم</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={prodModal.oldPrice}
                    onChange={(e) => setProdModal((prev) => (prev ? { ...prev, oldPrice: e.target.value } : prev))}
                    placeholder="اختياري"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLS}>التصنيف *</label>
                  <select
                    value={prodModal.category}
                    onChange={(e) => setProdModal((prev) => (prev ? { ...prev, category: e.target.value } : prev))}
                    className={INPUT_CLS}
                  >
                    {categories.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLS}>كود المنتج (SKU)</label>
                  <input
                    dir="ltr"
                    value={prodModal.sku}
                    onChange={(e) => setProdModal((prev) => (prev ? { ...prev, sku: e.target.value } : prev))}
                    className={`${INPUT_CLS} text-right`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLS}>شارة مميزة (اختياري)</label>
                  <input
                    value={prodModal.badge}
                    onChange={(e) => setProdModal((prev) => (prev ? { ...prev, badge: e.target.value } : prev))}
                    placeholder="الأكثر مبيعًا / جديد"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl border border-black/[0.1] bg-[#FAF3F2] px-3.5 text-[13px] font-bold text-[#1A1818]">
                    <input
                      type="checkbox"
                      checked={prodModal.outOfStock}
                      onChange={(e) => setProdModal((prev) => (prev ? { ...prev, outOfStock: e.target.checked } : prev))}
                      className="h-4 w-4 accent-[#E04550]"
                    />
                    <span>نفذت الكمية (غير متوفر)</span>
                  </label>
                </div>
              </div>

              {/* Images upload section (WebP compression -> createFile -> getFileView) */}
              <div className="rounded-2xl border border-dashed border-[#E04550]/35 bg-[#FAF3F2]/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-extrabold text-[#1A1818]">صور المنتج (تُضغط تلقائيًا WebP)</span>
                  <input
                    ref={prodFileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => void handleProductImageUpload(e.target.files)}
                  />
                  <button
                    type="button"
                    disabled={uploadingProdImage}
                    onClick={() => prodFileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1A1818] px-4 text-[12.5px] font-extrabold text-white transition hover:bg-[#E04550] disabled:opacity-60"
                  >
                    {uploadingProdImage ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                    <span>{uploadingProdImage ? 'جارٍ الضغط والرفع...' : 'رفع صور'}</span>
                  </button>
                </div>

                {uploadingProdImage && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-[12.5px] font-bold text-[#E04550]">
                    <Loader2 size={15} className="animate-spin" />
                    <span>جارٍ ضغط الصورة بصيغة WebP ورفعها إلى Appwrite Storage... زر الحفظ معطّل مؤقتًا</span>
                  </div>
                )}

                {prodModal.images.length > 0 && (
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {prodModal.images.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className="group relative aspect-square overflow-hidden rounded-xl border border-black/[0.08] bg-white"
                      >
                        <img
                          src={getAppwriteFileViewUrl(url)}
                          alt=""
                          className="h-full w-full object-contain"
                        />
                        {idx === 0 && (
                          <span className="absolute right-1 top-1 rounded bg-[#E04550] px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
                            رئيسية
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setProdModal((prev) =>
                              prev ? { ...prev, images: prev.images.filter((_, i) => i !== idx) } : prev,
                            )
                          }
                          aria-label="حذف الصورة"
                          className="absolute left-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex gap-2">
                  <input
                    dir="ltr"
                    value={prodImageUrlInput}
                    onChange={(e) => setProdImageUrlInput(e.target.value)}
                    placeholder="أو الصق رابط صورة مباشر..."
                    className={`${INPUT_CLS} h-9 py-1 text-right text-[12.5px]`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const u = getAppwriteFileViewUrl(prodImageUrlInput.trim());
                      if (!u) return;
                      setProdModal((prev) =>
                        prev ? { ...prev, images: Array.from(new Set([...prev.images, u])) } : prev,
                      );
                      setProdImageUrlInput('');
                    }}
                    className="h-9 shrink-0 rounded-xl border border-black/[0.12] bg-white px-3 text-[12px] font-bold text-[#1A1818]"
                  >
                    إضافة
                  </button>
                </div>
              </div>

              <div>
                <label className={LABEL_CLS}>الوصف</label>
                <textarea
                  rows={3}
                  value={prodModal.desc}
                  onChange={(e) => setProdModal((prev) => (prev ? { ...prev, desc: e.target.value } : prev))}
                  placeholder="وصف مختصر للمنتج..."
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className={LABEL_CLS}>المميزات (كل ميزة في سطر)</label>
                <textarea
                  rows={3}
                  value={prodModal.featuresText}
                  onChange={(e) => setProdModal((prev) => (prev ? { ...prev, featuresText: e.target.value } : prev))}
                  placeholder="ضمان سنة&#10;صوت نقي وعالي"
                  className={INPUT_CLS}
                />
              </div>

              <div className="sticky bottom-0 -mx-5 flex items-center gap-2 border-t border-black/[0.07] bg-white px-5 py-3.5">
                <button
                  type="submit"
                  disabled={savingProd || uploadingProdImage}
                  className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#E04550] text-[14px] font-extrabold text-white shadow-lg shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-50"
                >
                  {savingProd || uploadingProdImage ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                  <span>
                    {uploadingProdImage
                      ? 'انتظر اكتمال رفع الصورة...'
                      : savingProd
                        ? 'جارٍ الحفظ في Appwrite...'
                        : 'حفظ المنتج'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={savingProd || uploadingProdImage}
                  onClick={() => setProdModal(null)}
                  className="h-12 rounded-2xl border border-black/[0.12] bg-white px-5 text-[13.5px] font-bold text-[#5B5150] disabled:opacity-50"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== CATEGORY ADD / EDIT MODAL ==================== */}
      {catModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingCat && !uploadingCatImage) setCatModal(null);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-4">
              <h2 className="font-display text-[17px] font-extrabold text-[#1A1818]">
                {catModal.isNew ? 'إضافة تصنيف جديد' : 'تعديل التصنيف'}
              </h2>
              <button
                type="button"
                disabled={savingCat || uploadingCatImage}
                onClick={() => setCatModal(null)}
                aria-label="إغلاق"
                className="grid h-9 w-9 place-items-center rounded-xl text-[#7A6C6A] hover:bg-black/[0.05]"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveCategoryModal} className="space-y-4 p-5">
              {catModalError && (
                <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] font-bold text-red-700">
                  <AlertCircle size={17} className="mt-0.5 shrink-0" />
                  <span>{catModalError}</span>
                </div>
              )}

              <div>
                <label className={LABEL_CLS}>اسم التصنيف *</label>
                <input
                  required
                  value={catModal.label}
                  onChange={(e) => setCatModal((prev) => (prev ? { ...prev, label: e.target.value } : prev))}
                  placeholder="مثال: سماعات سقف"
                  className={INPUT_CLS}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={LABEL_CLS}>المفتاح (Key)</label>
                  <input
                    dir="ltr"
                    value={catModal.key}
                    onChange={(e) => setCatModal((prev) => (prev ? { ...prev, key: e.target.value } : prev))}
                    placeholder="ceiling-speakers"
                    className={`${INPUT_CLS} text-right`}
                  />
                </div>
                <div>
                  <label className={LABEL_CLS}>الترتيب</label>
                  <input
                    type="number"
                    min="1"
                    value={catModal.order}
                    onChange={(e) => setCatModal((prev) => (prev ? { ...prev, order: e.target.value } : prev))}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <label className={LABEL_CLS}>صورة التصنيف (WebP)</label>
                <div className="flex items-center gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/[0.08] bg-[#FAF3F2] flex items-center justify-center">
                    {catModal.iconImage ? (
                      <img src={getAppwriteFileViewUrl(catModal.iconImage)} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <ImageIcon size={20} className="text-[#B4A2A0]" />
                    )}
                  </div>
                  <input
                    ref={catFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleCategoryImageUpload(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    disabled={uploadingCatImage}
                    onClick={() => catFileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-4 text-[12.5px] font-bold text-[#1A1818] disabled:opacity-60"
                  >
                    {uploadingCatImage ? <Loader2 size={15} className="animate-spin text-[#E04550]" /> : <Upload size={15} />}
                    <span>{uploadingCatImage ? 'جارٍ الرفع...' : 'رفع صورة'}</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={savingCat || uploadingCatImage}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#E04550] text-[14px] font-extrabold text-white shadow-md shadow-[#E04550]/25 hover:bg-[#C93A45] disabled:opacity-50"
                >
                  {savingCat || uploadingCatImage ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />}
                  <span>
                    {uploadingCatImage ? 'انتظر اكتمال الرفع...' : savingCat ? 'جارٍ الحفظ...' : 'حفظ التصنيف'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={savingCat || uploadingCatImage}
                  onClick={() => setCatModal(null)}
                  className="h-11 rounded-2xl border border-black/[0.12] px-4 text-[13px] font-bold text-[#5B5150]"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== RECEIPT PREVIEW MODAL ==================== */}
      {receiptPreviewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setReceiptPreviewUrl(null)}
        >
          <div className="relative max-h-[90dvh] max-w-lg overflow-hidden rounded-2xl bg-white p-2 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setReceiptPreviewUrl(null)}
              aria-label="إغلاق"
              className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/70 text-white"
            >
              <X size={18} />
            </button>
            <img src={receiptPreviewUrl} alt="إيصال الدفع" className="max-h-[84dvh] w-auto rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
