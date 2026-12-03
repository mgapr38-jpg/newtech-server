import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  Check,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  FileText,
  Film,
  Headset,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogOut,
  Megaphone,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Star,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Link } from '../context/RouterContext';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  getRootCategories,
  useStore,
} from '../context/StoreContext';
import {
  CategoryIcon,
  OrderStatusBadge,
  ProductImage,
  PromoMediaPreview,
  StoreLogo,
} from '../components/StoreUI';
import { uploadImageForCloudStore, uploadVideoForCloudStore } from '../utils/cloudStorage';
import { useSeo } from '../utils/seo';
import type {
  AppwriteBackupMeta,
  AppwriteBackupStatus,
  Category,
  DeliveryMethod,
  OrderStatus,
  PaymentMethod,
  Product,
  PromoOfferSlide,
  ServiceItem,
  StoreSettings,
  SupportPhone,
} from '../types';

function formatAppwriteUiError(err: unknown, fallback = 'حدث خطأ أثناء تنفيذ العملية'): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}

interface AppwriteServerStatus {
  configured: boolean;
  endpoint: string;
  projectIdSet: boolean;
  apiKeySet: boolean;
  backupKeyConfigured: boolean;
  databaseId: string;
  mediaBucketId: string;
  backupBucketId: string;
  activeDataProvider: 'appwrite' | 'firebase';
  backup?: AppwriteBackupStatus;
}

type AdminTab =
  | 'dashboard'
  | 'products'
  | 'categories'
  | 'orders'
  | 'offers'
  | 'content'
  | 'payments'
  | 'support'
  | 'managers'
  | 'security';

const SERVICE_ICON_OPTIONS = [
  { value: 'wrench', label: 'صيانة / ضمان' },
  { value: 'shield', label: 'حماية وأمان' },
  { value: 'refresh', label: 'استبدال واسترجاع' },
  { value: 'truck', label: 'شحن وتوصيل' },
  { value: 'badge', label: 'جودة أصلية' },
  { value: 'headset', label: 'دعم فني' },
  { value: 'sparkles', label: 'خدمة مميزة' },
  { value: 'box', label: 'تغليف وتجهيز' },
  { value: 'card', label: 'دفع إلكتروني' },
];

function OwnerStarPicker({
  value,
  onChange,
  size = 15,
}: {
  value: number;
  onChange: (rating: number) => void;
  size?: number;
}) {
  return (
    <div className="inline-flex items-center gap-0.5" dir="ltr">
      {[1, 2, 3, 4, 5].map((star) => {
        const active = star <= Math.round(value || 0);
        return (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star === value ? 0 : star)}
            title={`تقييم المالك: ${star} من 5`}
            className="p-0.5 transition hover:scale-110"
          >
            <Star
              size={size}
              className={active ? 'fill-[#F4B740] text-[#F4B740]' : 'text-[#D8CECC]'}
            />
          </button>
        );
      })}
    </div>
  );
}

function AdminAuthGate() {
  const {
    settings,
    ownerStatus,
    loginOwner,
    notify,
  } = useStore();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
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
      notify('مرحبًا بك في لوحة التحكم السحابية');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'بيانات الدخول غير صحيحة');
    } finally {
      setBusy(false);
    }
  };

  if (!ownerStatus.loaded) {
    return (
      <div className="warm-wash flex min-h-dvh items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm rounded-3xl border border-black/[0.08] bg-white p-8 text-center shadow-lg">
          <StoreLogo logo={settings.logo} alt={settings.storeName} className="mx-auto h-14 w-14" iconSize={24} />
          <p className="mt-4 text-[13px] font-bold text-[#9C8A88]">جارٍ التحقق من حالة السحابة ولوحة التحكم...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="warm-wash flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-6 shadow-[0_28px_60px_-34px_rgba(26,24,24,0.35)] md:p-8">
        <div className="flex flex-col items-center text-center">
          <StoreLogo logo={settings.logo} alt={settings.storeName} className="h-14 w-14" iconSize={24} />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-extrabold text-primary">
            <Lock size={12} />
            <span>Appwrite Cloud Auth · دخول الإدارة المصرح بها فقط</span>
          </span>
          <h1 className="font-display mt-3 text-xl font-extrabold text-[#1a1818]">
            تسجيل دخول لوحة التحكم
          </h1>
          <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">
            أدخل البريد الإلكتروني أو اسم المستخدم وكلمة المرور للدخول إلى لوحة التحكم عبر Appwrite Cloud.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3 text-[12.5px] font-bold text-primary"
          >
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
              البريد الإلكتروني أو اسم المستخدم
            </label>
            <input
              required
              autoComplete="username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError(null);
              }}
              placeholder="admin@example.com أو owner_newtech"
              dir="ltr"
              className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-3 text-right text-[13.5px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">كلمة المرور</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="••••••••"
              dir="ltr"
              className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-3 text-right text-[13.5px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[13.5px] font-extrabold text-white shadow-[0_14px_26px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover disabled:opacity-60"
          >
            <KeyRound size={16} />
            <span>{busy ? 'جارٍ التحقق عبر Appwrite Cloud...' : 'دخول الإدارة'}</span>
          </button>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#9C8A88] hover:text-primary"
          >
            <ArrowRight size={14} />
            <span>العودة إلى واجهة المتجر</span>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const {
    settings,
    categories,
    topCategories,
    products,
    orders,
    managers,
    credentialManagers,
    backups,
    adminSession,
    money,
    catLabel,
    notify,
    logoutAdmin,
    updateOwnerCredentials,
    saveSettings,
    uploadPromoMedia,
    upsertProduct,
    deleteProduct,
    upsertCategory,
    deleteCategory,
    updateOrder,
    deleteOrder,
    addCredentialManager,
    toggleCredentialManager,
    removeCredentialManager,
    createCloudBackup,
    restoreCloudBackup,
    importBackupPayload,
    downloadCloudBackup,
    getAdminAuthHeader,
    resetAllData,
  } = useStore();

  useSeo({
    title: `لوحة الإدارة | ${settings.storeName || 'New Tech'}`,
    description: 'لوحة تحكم إدارة المتجر.',
    canonicalPath: '/admin',
    robots: 'noindex, nofollow',
    jsonLd: null,
  });

  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusyId, setRestoreBusyId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [appwriteStatus, setAppwriteStatus] = useState<AppwriteServerStatus | null>(null);
  const [appwriteBackups, setAppwriteBackups] = useState<AppwriteBackupMeta[]>([]);
  const [appwriteStatusError, setAppwriteStatusError] = useState<string | null>(null);
  const [appwriteBusyAction, setAppwriteBusyAction] = useState<string | null>(null);
  const [appwriteActionMsg, setAppwriteActionMsg] = useState<string | null>(null);
  const [confirmAppwriteRestoreId, setConfirmAppwriteRestoreId] = useState<string | null>(null);

  // Product editor state
  const [prodSearch, setProdSearch] = useState('');
  const [prodCatFilter, setProdCatFilter] = useState('all');
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [prodFeaturesText, setProdFeaturesText] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');

  // Category editor state
  const [editingCategory, setEditingCategory] = useState<Partial<Category> | null>(null);

  // Order filter & cancel/delete confirmation state
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [orderActionBusyId, setOrderActionBusyId] = useState<string | null>(null);

  // Content & Background Images form state
  const [contentForm, setContentForm] = useState({ ...settings });

  // Payments, Delivery & Social Links draft
  const [paymentMethodsDraft, setPaymentMethodsDraft] = useState<PaymentMethod[]>(
    () => settings.paymentMethods,
  );
  const [deliveryMethodsDraft, setDeliveryMethodsDraft] = useState<DeliveryMethod[]>(
    () => settings.deliveryMethods,
  );
  const [whatsappDraft, setWhatsappDraft] = useState(settings.whatsapp);
  const [whatsappMsgDraft, setWhatsappMsgDraft] = useState(settings.whatsappMessage);
  const [whatsappBtnDraft, setWhatsappBtnDraft] = useState(settings.whatsappButton);
  const [facebookUrlDraft, setFacebookUrlDraft] = useState(settings.facebookUrl || '');
  const [facebookBtnDraft, setFacebookBtnDraft] = useState(settings.facebookButton ?? true);
  const [freeFromDraft, setFreeFromDraft] = useState(settings.freeFrom);

  // Support & Customer Service draft
  const [supportMetaDraft, setSupportMetaDraft] = useState({
    servicesTitle: settings.servicesTitle,
    servicesSubtitle: settings.servicesSubtitle,
    supportTitle: settings.supportTitle,
    supportSubtitle: settings.supportSubtitle,
    supportNote: settings.supportNote,
    phone: settings.phone,
  });
  const [servicesDraft, setServicesDraft] = useState<ServiceItem[]>(() => settings.services);
  const [phonesDraft, setPhonesDraft] = useState<SupportPhone[]>(() => settings.supportPhones);

  // Hero Banner Promotional Offers draft
  const buildInitialOffers = useCallback((s: StoreSettings): PromoOfferSlide[] => {
    if (Array.isArray(s.promoOffers) && s.promoOffers.length > 0) {
      return s.promoOffers.map((item, idx) => ({
        id: item.id || `offer-${idx + 1}`,
        enabled: item.enabled !== false,
        badge: item.badge || '',
        title: item.title || '',
        subtitle: item.subtitle || '',
        mediaType: item.mediaType === 'video' ? 'video' : 'image',
        mediaUrl: item.mediaUrl || '',
        ctaLabel: item.ctaLabel || 'تسوّق العروض الآن',
        ctaLink: item.ctaLink || '/shop',
      }));
    }
    if (s.promoPopupMediaUrl || (s.promoPopupEnabled && s.promoPopupTitle)) {
      return [
        {
          id: 'offer-1',
          enabled: Boolean(s.promoPopupEnabled),
          badge: s.promoPopupBadge || 'عرض خاص',
          title: s.promoPopupTitle || '',
          subtitle: s.promoPopupSubtitle || '',
          mediaType: s.promoPopupMediaType === 'video' ? 'video' : 'image',
          mediaUrl: s.promoPopupMediaUrl || '',
          ctaLabel: s.promoPopupCtaLabel || 'تسوّق العروض الآن',
          ctaLink: s.promoPopupCtaLink || '/shop',
        },
      ];
    }
    return [];
  }, []);

  const [promoOffersDraft, setPromoOffersDraft] = useState<PromoOfferSlide[]>(() =>
    buildInitialOffers(settings),
  );
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(() => {
    const initial = buildInitialOffers(settings);
    return initial[0]?.id || null;
  });
  const [promoMediaUploading, setPromoMediaUploading] = useState(false);
  const [savingPromoOffers, setSavingPromoOffers] = useState(false);

  // Managers draft (Username/Password)
  const [newCredMgrName, setNewCredMgrName] = useState('');
  const [newCredMgrUsername, setNewCredMgrUsername] = useState('');
  const [newCredMgrPass, setNewCredMgrPass] = useState('');
  const [newCredMgrRole, setNewCredMgrRole] = useState<'manager' | 'owner'>('manager');
  const [credMgrBusy, setCredMgrBusy] = useState(false);
  const [credMgrError, setCredMgrError] = useState<string | null>(null);

  // Owner credentials update draft
  const [currPass, setCurrPass] = useState('');
  const [newOwnerUser, setNewOwnerUser] = useState(adminSession?.username || '');
  const [newOwnerPass, setNewOwnerPass] = useState('');
  const [confirmOwnerPass, setConfirmOwnerPass] = useState('');
  const [credsError, setCredsError] = useState<string | null>(null);
  const [credsSuccess, setCredsSuccess] = useState<string | null>(null);
  const [credsBusy, setCredsBusy] = useState(false);

  useEffect(() => {
    if (adminSession?.username) {
      setNewOwnerUser((prev) => prev || adminSession.username || '');
    }
  }, [adminSession?.username]);

  // Sync drafts whenever settings refresh from Appwrite Cloud
  useEffect(() => {
    setContentForm({ ...settings });
    setPaymentMethodsDraft(settings.paymentMethods || []);
    setDeliveryMethodsDraft(settings.deliveryMethods || []);
    setWhatsappDraft(settings.whatsapp || '');
    setWhatsappMsgDraft(settings.whatsappMessage || '');
    setWhatsappBtnDraft(Boolean(settings.whatsappButton));
    setFacebookUrlDraft(settings.facebookUrl || '');
    setFacebookBtnDraft(settings.facebookButton !== false);
    setFreeFromDraft(Number(settings.freeFrom) || 0);
    setSupportMetaDraft({
      servicesTitle: settings.servicesTitle || '',
      servicesSubtitle: settings.servicesSubtitle || '',
      supportTitle: settings.supportTitle || '',
      supportSubtitle: settings.supportSubtitle || '',
      supportNote: settings.supportNote || '',
      phone: settings.phone || '',
    });
    setServicesDraft(settings.services || []);
    setPhonesDraft(settings.supportPhones || []);
    const syncedOffers = buildInitialOffers(settings);
    setPromoOffersDraft(syncedOffers);
    setSelectedOfferId((prev) =>
      prev && syncedOffers.some((o) => o.id === prev) ? prev : syncedOffers[0]?.id || null,
    );
  }, [settings, buildInitialOffers]);

  const isOwner = adminSession?.role === 'owner';

  const refreshAppwriteBackupPanel = useCallback(async () => {
    if (!isOwner) return;
    try {
      const authHeader = await getAdminAuthHeader();
      if (!authHeader) return;
      const res = await fetch('/api/appwrite/status', {
        headers: { Authorization: authHeader },
      });
      if (!res.ok) {
        if (res.status === 404) {
          setAppwriteStatusError('واجهة الخادم غير متاحة على الاستضافة الثابتة الحالية.');
        }
        return;
      }
      const data = (await res.json()) as AppwriteServerStatus;
      setAppwriteStatus(data);
      setAppwriteStatusError(null);
      if (data.configured) {
        const listRes = await fetch('/api/appwrite/backups', {
          headers: { Authorization: authHeader },
        });
        if (listRes.ok) {
          const listJson = (await listRes.json()) as { backups?: AppwriteBackupMeta[] };
          setAppwriteBackups(Array.isArray(listJson.backups) ? listJson.backups : []);
        }
      } else {
        setAppwriteBackups([]);
      }
    } catch {
      // Static Spark hosting or offline — fail silently without interrupting dashboard
    }
  }, [getAdminAuthHeader, isOwner]);

  useEffect(() => {
    if (isOwner && tab === 'dashboard') {
      refreshAppwriteBackupPanel();
    }
  }, [isOwner, tab, refreshAppwriteBackupPanel]);

  const visibleTabs = useMemo(() => {
    const base: { key: AdminTab; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
      { key: 'dashboard', label: 'لوحة المتابعة', icon: LayoutDashboard },
      { key: 'products', label: 'المنتجات', icon: ShoppingBag },
      { key: 'categories', label: 'التصنيفات', icon: LayoutGrid },
      { key: 'orders', label: 'الطلبات', icon: Package },
      { key: 'offers', label: 'عروض البانر', icon: Megaphone },
      { key: 'content', label: 'نصوص الصفحة والصور', icon: FileText },
      { key: 'payments', label: 'الدفع والتوصيل والروابط', icon: CreditCard },
      { key: 'support', label: 'خدمة العملاء والدعم', icon: Headset },
    ];
    if (isOwner) {
      base.push({ key: 'managers', label: 'المديرون', icon: Users });
      base.push({ key: 'security', label: 'بيانات الدخول', icon: Lock });
    }
    return base;
  }, [isOwner]);

  const dashboardStats = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const totalRevenue = activeOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const pendingCount = orders.filter((o) => o.status === 'pending' || o.status === 'new' || o.status === 'preparing').length;
    const avgOrder = activeOrders.length ? totalRevenue / activeOrders.length : 0;
    const statusCounts: Record<OrderStatus, number> = {
      pending: 0,
      new: 0,
      preparing: 0,
      shipped: 0,
      done: 0,
      cancelled: 0,
    };
    orders.forEach((o) => {
      if (statusCounts[o.status] !== undefined) statusCounts[o.status] += 1;
    });
    const topRatedProducts = [...products]
      .sort(
        (a, b) =>
          Number(b.ownerRating || b.rating || 0) - Number(a.ownerRating || a.rating || 0),
      )
      .slice(0, 5);
    return { totalRevenue, pendingCount, avgOrder, statusCounts, topRatedProducts };
  }, [orders, products]);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (prodCatFilter !== 'all' && p.category !== prodCatFilter) return false;
      if (!q) return true;
      return `${p.name} ${p.sku} ${p.desc}`.toLowerCase().includes(q);
    });
  }, [products, prodSearch, prodCatFilter]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      return `${o.orderNo} ${o.customer.name} ${o.customer.phone} ${o.customer.city}`
        .toLowerCase()
        .includes(q);
    });
  }, [orders, orderSearch, orderStatusFilter]);

  const categoryOptions = useMemo(() => {
    const roots = getRootCategories(categories);
    const list: { value: string; label: string }[] = [];
    roots.forEach((r) => {
      list.push({ value: r.key, label: r.label });
      categories
        .filter((c) => c.parent === r.key)
        .forEach((sub) => list.push({ value: sub.key, label: `— ${sub.label}` }));
    });
    return list;
  }, [categories]);

  if (!adminSession) {
    return <AdminAuthGate />;
  }

  const openNewProduct = () => {
    setEditingProduct({
      id: '',
      sku: `NT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      name: '',
      category: categories[0]?.key || 'headphones',
      price: 0,
      oldPrice: null,
      badge: '',
      rating: 4.8,
      ownerRating: 5,
      desc: '',
      images: [],
      credit: settings.storeName,
    });
    setProdFeaturesText('');
    setNewImageUrl('');
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct({
      ...p,
      images: p.images?.length ? p.images : p.image ? [p.image] : [],
      ownerRating: p.ownerRating ?? 0,
    });
    setProdFeaturesText((p.features || []).join('\n'));
    setNewImageUrl('');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct?.name?.trim()) {
      notify('اكتب اسم المنتج أولًا');
      return;
    }
    const price = Number(editingProduct.price) || 0;
    if (price <= 0) {
      notify('أدخل سعرًا صحيحًا للمنتج');
      return;
    }
    const sku = (editingProduct.sku || '').trim() || `NT-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const imgs = (editingProduct.images || []).filter(Boolean);
    const rawRating = Number(editingProduct.rating);
    const safeRating = Number.isFinite(rawRating) ? Math.min(5, Math.max(0, rawRating)) : 4.5;
    const rawOwnerRating = Number(editingProduct.ownerRating);
    const safeOwnerRating = Number.isFinite(rawOwnerRating) ? Math.min(5, Math.max(0, rawOwnerRating)) : 0;
    const saved: Product = {
      id: editingProduct.id || sku,
      sku,
      name: editingProduct.name.trim(),
      category: editingProduct.category || 'headphones',
      price,
      oldPrice: editingProduct.oldPrice ? Number(editingProduct.oldPrice) : null,
      badge: (editingProduct.badge || '').trim(),
      rating: safeRating,
      ownerRating: safeOwnerRating,
      desc: (editingProduct.desc || '').trim(),
      features: prodFeaturesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      image: imgs[0] || '',
      images: imgs,
      credit: (editingProduct.credit || settings.storeName).trim(),
      createdAt: editingProduct.createdAt || new Date().toISOString(),
    };
    try {
      await upsertProduct(saved);
      setEditingProduct(null);
      notify('تم حفظ المنتج بنجاح');
    } catch (err) {
      notify(formatAppwriteUiError(err, 'تعذّر حفظ المنتج'));
    }
  };

  const handleProductImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !editingProduct) return;
    try {
      const results = await Promise.all(
        files.map((f) => uploadImageForCloudStore(f, 'products', { maxWidth: 1100, quality: 0.84 })),
      );
      const uploaded = results.map((r) => r.url);
      setEditingProduct((prev) =>
        prev ? { ...prev, images: [...(prev.images || []), ...uploaded] } : prev,
      );
      const storageTarget = results.find((r) => r.source === 'appwrite-storage')?.source;
      notify(
        storageTarget === 'appwrite-storage'
          ? `تم رفع ${uploaded.length} صورة إلى Appwrite Storage بنجاح`
          : `تمت إضافة ${uploaded.length} صورة للمنتج (متزامنة عبر السحابة)`,
      );
    } catch {
      notify('تعذّر قراءة ملف الصورة');
    }
  };

  const handleQuickProductImageUpload = async (
    product: Product,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await uploadImageForCloudStore(file, 'products', { maxWidth: 1100, quality: 0.84 });
      const dataUrl = res.url;
      const nextImages = [dataUrl, ...(product.images || []).filter((img) => img !== dataUrl)];
      await upsertProduct({
        ...product,
        image: dataUrl,
        images: nextImages,
      });
      notify(`تم تحديث صورة "${product.name}" ومزامنتها سحابيًا`);
    } catch {
      notify('تعذّر تحديث صورة المنتج');
    }
  };

  const handleCategoryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingCategory) return;
    try {
      const res = await uploadImageForCloudStore(file, 'categories', { maxWidth: 600, quality: 0.85 });
      setEditingCategory((prev) => (prev ? { ...prev, iconImage: res.url } : prev));
      notify(
        res.source === 'appwrite-storage'
          ? 'تم رفع صورة القسم إلى Appwrite Storage'
          : 'تم تجهيز صورة القسم للمزامنة السحابية',
      );
    } catch {
      notify('تعذّر رفع صورة القسم');
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory?.label?.trim()) {
      notify('اكتب اسم التصنيف');
      return;
    }
    const key = (editingCategory.key || '').trim() || `cat-${Date.now().toString(36).slice(-5)}`;
    try {
      await upsertCategory({
        id: editingCategory.id || key,
        key,
        label: editingCategory.label.trim(),
        blurb: (editingCategory.blurb || '').trim(),
        icon: editingCategory.icon || 'other',
        iconImage: (editingCategory.iconImage || '').trim(),
        order: Number(editingCategory.order) || categories.length + 1,
        parent: editingCategory.parent || '',
      });
      setEditingCategory(null);
      notify('تم حفظ التصنيف وصورته بنجاح');
    } catch (err) {
      notify(formatAppwriteUiError(err, 'تعذّر حفظ التصنيف'));
    }
  };

  const handleHeroOrLogoUpload = async (
    field: 'heroImage' | 'logo',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const maxWidth = field === 'heroImage' ? 1600 : 512;
      const res = await uploadImageForCloudStore(file, 'branding', { maxWidth, quality: 0.85 });
      setContentForm((prev) => ({ ...prev, [field]: res.url }));
      notify(
        field === 'heroImage'
          ? 'تم تجهيز صورة الخلفية — اضغط حفظ النصوص والصور'
          : 'تم تجهيز الشعار — اضغط حفظ النصوص والصور',
      );
    } catch {
      notify('تعذّر قراءة الصورة');
    }
  };

  const handleAddCredentialManager = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredMgrError(null);
    if (newCredMgrUsername.trim().length < 3) {
      setCredMgrError('البريد الإلكتروني أو اسم المستخدم يجب أن يكون 3 أحرف على الأقل');
      return;
    }
    if (newCredMgrPass.length < 8) {
      setCredMgrError('كلمة المرور يجب أن تكون 8 أحرف على الأقل');
      return;
    }
    setCredMgrBusy(true);
    try {
      await addCredentialManager(
        newCredMgrUsername.trim(),
        newCredMgrPass,
        newCredMgrName.trim(),
        newCredMgrRole,
      );
      setNewCredMgrName('');
      setNewCredMgrUsername('');
      setNewCredMgrPass('');
      notify('تم ربط وتفعيل حساب المدير السحابي — يمكنه الدخول الآن من أي جهاز');
    } catch (err) {
      setCredMgrError(err instanceof Error ? err.message : 'تعذّر إنشاء أو ربط حساب المدير');
    } finally {
      setCredMgrBusy(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredsError(null);
    setCredsSuccess(null);

    const trimmedUser = newOwnerUser.trim();
    if (trimmedUser.length < 3) {
      setCredsError('اسم المستخدم الجديد يجب أن يكون 3 أحرف على الأقل');
      return;
    }
    if (newOwnerPass.length < 8) {
      setCredsError('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
      return;
    }
    if (newOwnerPass !== confirmOwnerPass) {
      setCredsError('كلمتا المرور غير متطابقتين');
      return;
    }
    if (!currPass) {
      setCredsError('أدخل كلمة المرور الحالية أولًا');
      return;
    }

    setCredsBusy(true);
    try {
      await updateOwnerCredentials(currPass, trimmedUser, newOwnerPass);
      setCurrPass('');
      setNewOwnerPass('');
      setConfirmOwnerPass('');
      setCredsSuccess(
        `تم حفظ بيانات الدخول السحابية بنجاح — يمكنك الآن الدخول من أي جهاز باسم المستخدم (${trimmedUser}) عبر Appwrite Cloud Auth`,
      );
      notify('تم تحديث اسم المستخدم وكلمة المرور السحابية بنجاح');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر تحديث بيانات الدخول';
      setCredsError(msg);
      notify(msg);
    } finally {
      setCredsBusy(false);
    }
  };

  return (
    <div className="warm-wash min-h-dvh">
      <div className="mx-auto w-full max-w-6xl px-4 py-5 md:px-8 md:py-8">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-black/[0.06] bg-white p-4">
          <div className="flex items-center gap-3">
            <StoreLogo logo={settings.logo} alt={settings.storeName} className="h-11 w-11" iconSize={20} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-[18px] font-extrabold leading-none text-[#1a1818]">
                  لوحة التحكم المتكاملة
                </h1>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-extrabold text-primary">
                  {isOwner ? 'المالك' : 'مدير'}
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] font-bold text-[#9C8A88]">
                {settings.storeName} · مسجّل كـ{' '}
                <span dir="ltr" className="text-[#1a1818]">
                  {adminSession.email || adminSession.username}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/"
              className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-black/10 bg-white px-3.5 text-[12px] font-bold text-[#5B5150] transition hover:bg-black/[0.04]"
            >
              عرض المتجر
            </Link>
            <button
              type="button"
              onClick={logoutAdmin}
              className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-primary/25 bg-primary/5 px-3.5 text-[12px] font-bold text-primary transition hover:bg-primary/10"
            >
              <LogOut size={14} />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2.5 text-[12.5px] font-bold transition ${
                  active
                    ? 'bg-primary text-white shadow-[0_12px_24px_-16px_rgba(224,69,80,0.95)]'
                    : 'border border-black/[0.08] bg-white text-[#5B5150] hover:border-primary/30 hover:text-primary'
                }`}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="mt-5">
          {/* 1. COMPREHENSIVE DASHBOARD */}
          {tab === 'dashboard' && (
            <div className="space-y-5">
              {/* KPI Grid */}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-3xl border border-black/[0.06] bg-white p-4">
                  <p className="text-[11px] font-bold text-[#9C8A88]">إجمالي المبيعات</p>
                  <p className="font-display mt-1.5 text-lg font-extrabold text-primary tabular-nums">
                    {money(dashboardStats.totalRevenue)}
                  </p>
                </div>
                <div className="rounded-3xl border border-black/[0.06] bg-white p-4">
                  <p className="text-[11px] font-bold text-[#9C8A88]">إجمالي الطلبات</p>
                  <p className="font-display mt-1.5 text-2xl font-extrabold text-[#1a1818] tabular-nums">
                    {orders.length}
                  </p>
                </div>
                <div className="rounded-3xl border border-black/[0.06] bg-white p-4">
                  <p className="text-[11px] font-bold text-[#9C8A88]">طلبات قيد التنفيذ</p>
                  <p className="font-display mt-1.5 text-2xl font-extrabold text-amber-600 tabular-nums">
                    {dashboardStats.pendingCount}
                  </p>
                </div>
                <div className="rounded-3xl border border-black/[0.06] bg-white p-4">
                  <p className="text-[11px] font-bold text-[#9C8A88]">متوسط قيمة الطلب</p>
                  <p className="font-display mt-1.5 text-lg font-extrabold text-[#1a1818] tabular-nums">
                    {money(dashboardStats.avgOrder)}
                  </p>
                </div>
                <div className="rounded-3xl border border-black/[0.06] bg-white p-4">
                  <p className="text-[11px] font-bold text-[#9C8A88]">المنتجات</p>
                  <p className="font-display mt-1.5 text-2xl font-extrabold text-[#1a1818] tabular-nums">
                    {products.length}
                  </p>
                </div>
                <div className="rounded-3xl border border-black/[0.06] bg-white p-4">
                  <p className="text-[11px] font-bold text-[#9C8A88]">الأقسام والمديرون</p>
                  <p className="font-display mt-1.5 text-2xl font-extrabold text-[#1a1818] tabular-nums">
                    {categories.length} <span className="text-[12px] font-bold text-[#9C8A88]">/ {managers.length}</span>
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => {
                    setTab('products');
                    openNewProduct();
                  }}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-primary/25 bg-white p-3.5 text-[12.5px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                >
                  <Plus size={16} />
                  <span>إضافة منتج جديد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('categories')}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-white p-3.5 text-[12.5px] font-bold text-[#1a1818] transition hover:border-primary/30 hover:text-primary"
                >
                  <LayoutGrid size={16} />
                  <span>صور وتصنيفات الأقسام</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('offers')}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-white p-3.5 text-[12.5px] font-bold text-[#1a1818] transition hover:border-primary/30 hover:text-primary"
                >
                  <Megaphone size={16} />
                  <span>عروض البانر والخصومات</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('content')}
                  className="flex items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-white p-3.5 text-[12.5px] font-bold text-[#1a1818] transition hover:border-primary/30 hover:text-primary"
                >
                  <ImageIcon size={16} />
                  <span>صور الخلفية والنصوص</span>
                </button>
              </div>

              {/* Order Status Breakdown + Top Rated */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                  <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">توزيع حالات الطلبات</h2>
                  <div className="mt-4 space-y-3">
                    {ORDER_STATUSES.map((st) => {
                      const count = dashboardStats.statusCounts[st];
                      const pct = orders.length ? Math.round((count / orders.length) * 100) : 0;
                      return (
                        <div key={st} className="space-y-1">
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="font-bold text-[#5B5150]">{ORDER_STATUS_LABELS[st]}</span>
                            <span className="font-extrabold text-[#1a1818] tabular-nums">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-[#F6EDEC]">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                      المنتجات الأعلى تقييمًا
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('products')}
                      className="text-[12px] font-bold text-primary hover:underline"
                    >
                      تقييم وتعديل المنتجات
                    </button>
                  </div>
                  <div className="mt-3 divide-y divide-black/[0.05]">
                    {dashboardStats.topRatedProducts.map((p) => (
                      <div key={p.id} className="flex items-center gap-3 py-2.5">
                        <ProductImage src={p.image} alt={p.name} className="h-11 w-11 shrink-0 rounded-xl" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-[13px] font-extrabold text-[#1a1818]">
                            {p.name}
                          </p>
                          <p className="text-[11px] font-bold text-[#9C8A88]">{money(p.price)}</p>
                        </div>
                        <div className="text-left">
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                            <Star size={11} className="fill-[#F4B740] text-[#F4B740]" />
                            {Number(p.ownerRating || p.rating || 0).toFixed(1)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Recent Orders */}
              <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">أحدث الطلبات</h2>
                  <button
                    type="button"
                    onClick={() => setTab('orders')}
                    className="text-[12px] font-bold text-primary hover:underline"
                  >
                    عرض وإدارة كل الطلبات
                  </button>
                </div>
                {orders.length === 0 ? (
                  <p className="mt-4 text-[12.5px] font-medium text-[#9C8A88]">
                    لم يتم تسجيل طلبات بعد. عند إتمام أي طلب سيظهر هنا فورًا.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-black/[0.05]">
                    {orders.slice(0, 6).map((o) => (
                      <div key={o.id} className="space-y-2 py-3 text-[12.5px]">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <span className="font-display font-extrabold text-[#1a1818]" dir="ltr">
                              {o.orderNo}
                            </span>
                            <span className="mx-2 text-[#B4A2A0]">·</span>
                            <span className="font-bold text-[#5B5150]">{o.customer.name}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={o.status}
                              onChange={(e) => {
                                updateOrder(o.id, { status: e.target.value as OrderStatus });
                                notify('تم تحديث حالة الطلب');
                              }}
                              className="rounded-xl border border-black/10 bg-[#FBF6F5] px-2.5 py-1 text-[11.5px] font-bold text-[#1a1818]"
                            >
                              {ORDER_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {ORDER_STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>
                            <OrderStatusBadge status={o.status} />
                            <span className="font-extrabold text-primary tabular-nums">{money(o.total)}</span>
                            {o.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteOrderId(null);
                                  setConfirmCancelOrderId(confirmCancelOrderId === `dash-${o.id}` ? null : `dash-${o.id}`);
                                }}
                                title="إلغاء الطلب"
                                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                              >
                                <Ban size={12} />
                                <span>إلغاء</span>
                              </button>
                            )}
                            {isOwner && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmCancelOrderId(null);
                                  setConfirmDeleteOrderId(confirmDeleteOrderId === `dash-${o.id}` ? null : `dash-${o.id}`);
                                }}
                                title="حذف الطلب نهائيًا"
                                className="inline-flex items-center gap-1 rounded-xl border border-primary/25 bg-primary/5 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-primary hover:text-white"
                              >
                                <Trash2 size={12} />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {confirmCancelOrderId === `dash-${o.id}` && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11.5px]">
                            <span className="font-bold text-amber-800">تأكيد إلغاء الطلب {o.orderNo}؟</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={orderActionBusyId === o.id}
                                onClick={async () => {
                                  setOrderActionBusyId(o.id);
                                  try {
                                    await updateOrder(o.id, { status: 'cancelled' });
                                    notify(`تم إلغاء الطلب ${o.orderNo}`);
                                    setConfirmCancelOrderId(null);
                                  } finally {
                                    setOrderActionBusyId(null);
                                  }
                                }}
                                className="rounded-lg bg-amber-600 px-2.5 py-1 font-extrabold text-white disabled:opacity-60"
                              >
                                نعم، إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelOrderId(null)}
                                className="rounded-lg px-2 py-1 font-bold text-[#5B5150]"
                              >
                                تراجع
                              </button>
                            </div>
                          </div>
                        )}

                        {isOwner && confirmDeleteOrderId === `dash-${o.id}` && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-[11.5px]">
                            <span className="font-bold text-primary">حذف الطلب {o.orderNo} نهائيًا من السجلات؟</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={orderActionBusyId === o.id}
                                onClick={async () => {
                                  setOrderActionBusyId(o.id);
                                  try {
                                    await deleteOrder(o, 'owner');
                                    setConfirmDeleteOrderId(null);
                                  } catch (err) {
                                    notify(formatAppwriteUiError(err, 'تعذّر حذف الطلب'));
                                  } finally {
                                    setOrderActionBusyId(null);
                                  }
                                }}
                                className="rounded-lg bg-primary px-2.5 py-1 font-extrabold text-white disabled:opacity-60"
                              >
                                نعم، حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderId(null)}
                                className="rounded-lg px-2 py-1 font-bold text-[#5B5150]"
                              >
                                تراجع
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                </div>
              </div>
          )}

          {/* 2. PRODUCTS TAB */}
          {tab === 'products' && (
            <div className="space-y-4">
              <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                      المنتجات ({products.length})
                    </h2>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[#9C8A88]">
                      أضف صورًا متعددة لكل منتج، عدّل الأسعار والمواصفات، واضبط تقييم المالك بالنجوم
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewProduct}
                    className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-primary px-4 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover"
                  >
                    <Plus size={16} />
                    <span>منتج جديد</span>
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <label className="flex flex-1 items-center gap-2 rounded-2xl bg-[#F7F2F1] px-3 py-2.5">
                    <Search size={15} className="text-[#B4A2A0]" />
                    <input
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="ابحث بالاسم أو الكود…"
                      className="w-full bg-transparent text-[12.5px] font-medium text-[#1a1818] placeholder:text-[#B4A2A0] focus:outline-none"
                    />
                  </label>

                  <select
                    value={prodCatFilter}
                    onChange={(e) => setProdCatFilter(e.target.value)}
                    className="rounded-2xl border border-black/[0.08] bg-white px-3 py-2.5 text-[12px] font-bold text-[#5B5150] focus:outline-none"
                  >
                    <option value="all">كل التصنيفات</option>
                    {categoryOptions.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mt-4 divide-y divide-black/[0.05]">
                  {filteredProducts.map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="relative shrink-0">
                        <ProductImage src={p.image} alt={p.name} className="h-14 w-14 rounded-2xl" />
                        <label
                          title="رفع صورة سريعة للمنتج"
                          className="absolute -bottom-1 -left-1 grid h-6 w-6 cursor-pointer place-items-center rounded-full bg-primary text-white shadow transition hover:scale-105"
                        >
                          <Upload size={11} />
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleQuickProductImageUpload(p, e)}
                            className="hidden"
                          />
                        </label>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-[13.5px] font-extrabold text-[#1a1818]">
                          {p.name}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-[#9C8A88]">
                          {catLabel(p.category)} · <span dir="ltr">{p.sku}</span> · {(p.images?.length || (p.image ? 1 : 0))} صورة
                        </p>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-[10.5px] font-bold text-[#8C7A78]">تقييم المالك:</span>
                          <OwnerStarPicker
                            value={Number(p.ownerRating || 0)}
                            onChange={async (nextRating) => {
                              try {
                                await upsertProduct({ ...p, ownerRating: nextRating });
                                notify(`تم تحديث تقييم المالك (${nextRating}/5)`);
                              } catch (err) {
                                notify(formatAppwriteUiError(err, 'تعذّر تحديث التقييم'));
                              }
                            }}
                            size={13}
                          />
                        </div>
                      </div>

                      <div className="shrink-0 text-left">
                        <p className="font-display text-[13.5px] font-extrabold text-primary tabular-nums">
                          {money(p.price)}
                        </p>
                        {p.oldPrice ? (
                          <p className="text-[10.5px] text-[#C0AEAC] line-through tabular-nums">
                            {money(p.oldPrice)}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditProduct(p)}
                          aria-label="تعديل المنتج"
                          className="grid h-9 w-9 place-items-center rounded-xl text-[#5B5150] hover:bg-black/[0.05]"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteProduct(p.id);
                              notify('تم حذف المنتج');
                            } catch (err) {
                              notify(formatAppwriteUiError(err, 'تعذّر حذف المنتج'));
                            }
                          }}
                          aria-label="حذف المنتج"
                          className="grid h-9 w-9 place-items-center rounded-xl text-[#B4A2A0] hover:bg-primary/10 hover:text-primary"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 3. CATEGORIES TAB */}
          {tab === 'categories' && (
            <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                    التصنيفات ({categories.length})
                  </h2>
                  <p className="mt-0.5 text-[11.5px] font-medium text-[#9C8A88]">
                    أضف وعدّل الأقسام الرئيسية والفرعية وارفع صورًا مخصصة لكل قسم
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingCategory({
                      id: '',
                      key: '',
                      label: '',
                      blurb: '',
                      icon: 'other',
                      iconImage: '',
                      order: categories.length + 1,
                      parent: '',
                    })
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-primary px-4 text-[12.5px] font-extrabold text-white"
                >
                  <Plus size={16} />
                  <span>تصنيف جديد</span>
                </button>
              </div>

              <div className="mt-4 divide-y divide-black/[0.05]">
                {categories.map((cat) => (
                  <div key={cat.key} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-primary/10 text-primary ring-1 ring-black/[0.06]">
                        <CategoryIcon category={cat} size={20} />
                      </span>
                      <div>
                        <p className="font-display text-[13.5px] font-extrabold text-[#1a1818]">
                          {cat.parent ? `— ${cat.label}` : cat.label}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-[#9C8A88]">
                          {cat.parent ? `قسم فرعي داخل: ${catLabel(cat.parent)}` : 'قسم رئيسي'} · ترتيب: {cat.order}
                          {cat.iconImage ? ' · صورة مخصصة مرفوعة' : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingCategory({ ...cat })}
                        aria-label="تعديل التصنيف"
                        className="grid h-9 w-9 place-items-center rounded-xl text-[#5B5150] hover:bg-black/[0.05]"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteCategory(cat.id);
                            notify('تم حذف التصنيف');
                          } catch (err) {
                            notify(formatAppwriteUiError(err, 'تعذّر حذف التصنيف'));
                          }
                        }}
                        aria-label="حذف التصنيف"
                        className="grid h-9 w-9 place-items-center rounded-xl text-[#B4A2A0] hover:bg-primary/10 hover:text-primary"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. ORDERS TAB */}
          {tab === 'orders' && (
            <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                    الطلبات ({orders.length})
                  </h2>
                  <p className="mt-0.5 text-[11.5px] font-medium text-[#9C8A88]">
                    إدارة حالة الطلبات وتأكيد التحويلات (تظهر التحديثات فورًا في صفحة تتبع الطلبات للعملاء)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="ابحث برقم الطلب أو العميل..."
                    className="rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12px] font-medium focus:outline-none"
                  />
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="rounded-2xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-bold text-[#5B5150]"
                  >
                    <option value="all">كل الحالات</option>
                    {ORDER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {ORDER_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredOrders.length === 0 ? (
                <p className="mt-6 text-center text-[13px] font-medium text-[#9C8A88]">لا توجد طلبات</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredOrders.map((order) => (
                    <div key={order.id} className="rounded-2xl border border-black/[0.07] bg-[#FBF6F5] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-[14px] font-extrabold text-[#1a1818]" dir="ltr">
                            {order.orderNo}
                          </span>
                          <OrderStatusBadge status={order.status} />
                        </div>
                        <span className="font-display text-[14px] font-extrabold text-primary tabular-nums">
                          {money(order.total)}
                        </span>
                      </div>

                      <div className="mt-2 grid gap-1 text-[12px] text-[#5B5150] sm:grid-cols-2">
                        <p>
                          <strong className="text-[#1a1818]">العميل:</strong> {order.customer.name} (
                          <span dir="ltr">{order.customer.phone}</span>)
                        </p>
                        <p>
                          <strong className="text-[#1a1818]">العنوان:</strong> {order.customer.city} —{' '}
                          {order.customer.address}
                        </p>
                        <p>
                          <strong className="text-[#1a1818]">الدفع:</strong> {order.paymentLabel}
                          {order.paymentRef ? ` (${order.paymentRef})` : ''}
                        </p>
                        <p>
                          <strong className="text-[#1a1818]">التوصيل:</strong> {order.deliveryLabel}
                        </p>
                      </div>

                      {order.paymentProof && (
                        <div className="mt-2.5 flex items-center gap-2.5 rounded-xl bg-white p-2">
                          <img
                            src={order.paymentProof}
                            alt="إيصال التحويل"
                            className="h-12 w-12 rounded-lg object-cover"
                          />
                          <span className="text-[11.5px] font-bold text-[#5B5150]">صورة إيصال التحويل المرفقة</span>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <select
                          value={order.status}
                          onChange={(e) => {
                            updateOrder(order.id, { status: e.target.value as OrderStatus });
                            notify('تم تحديث حالة الطلب');
                          }}
                          className="rounded-xl border border-black/10 bg-white px-3 py-1.5 text-[12px] font-bold text-[#1a1818]"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {ORDER_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            updateOrder(order.id, { paymentVerified: !order.paymentVerified });
                            notify('تم تحديث حالة تأكيد الدفع');
                          }}
                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11.5px] font-bold transition ${
                            order.paymentVerified
                              ? 'bg-[#1F9D6B] text-white'
                              : 'border border-black/10 bg-white text-[#5B5150]'
                          }`}
                        >
                          <Check size={13} />
                          <span>{order.paymentVerified ? 'تم تأكيد الدفع' : 'تأكيد الدفع'}</span>
                        </button>

                        {order.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteOrderId(null);
                              setConfirmCancelOrderId(confirmCancelOrderId === order.id ? null : order.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11.5px] font-extrabold text-amber-800 transition hover:bg-amber-100"
                          >
                            <Ban size={13} />
                            <span>إلغاء الطلب</span>
                          </button>
                        )}

                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmCancelOrderId(null);
                              setConfirmDeleteOrderId(confirmDeleteOrderId === order.id ? null : order.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-primary/25 bg-white px-3 py-1.5 text-[11.5px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                          >
                            <Trash2 size={13} />
                            <span>حذف الطلب</span>
                          </button>
                        )}
                      </div>

                      {confirmCancelOrderId === order.id && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[12px]">
                          <span className="font-bold text-amber-800">
                            هل تريد تأكيد إلغاء الطلب {order.orderNo}؟
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={orderActionBusyId === order.id}
                              onClick={async () => {
                                setOrderActionBusyId(order.id);
                                try {
                                  await updateOrder(order.id, { status: 'cancelled' });
                                  notify(`تم إلغاء الطلب ${order.orderNo}`);
                                  setConfirmCancelOrderId(null);
                                } finally {
                                  setOrderActionBusyId(null);
                                }
                              }}
                              className="rounded-lg bg-amber-600 px-3 py-1 font-extrabold text-white disabled:opacity-60"
                            >
                              نعم، إلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelOrderId(null)}
                              className="rounded-lg px-2.5 py-1 font-bold text-[#5B5150] hover:bg-black/5"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}

                      {isOwner && confirmDeleteOrderId === order.id && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-[12px]">
                          <span className="font-bold text-primary">
                            تأكيد حذف الطلب {order.orderNo} نهائيًا من قاعدة البيانات؟
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={orderActionBusyId === order.id}
                              onClick={async () => {
                                setOrderActionBusyId(order.id);
                                try {
                                  await deleteOrder(order, 'owner');
                                  setConfirmDeleteOrderId(null);
                                } catch (err) {
                                  notify(formatAppwriteUiError(err, 'تعذّر حذف الطلب'));
                                } finally {
                                  setOrderActionBusyId(null);
                                }
                              }}
                              className="rounded-lg bg-primary px-3 py-1 font-extrabold text-white disabled:opacity-60"
                            >
                              نعم، حذف نهائي
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(null)}
                              className="rounded-lg px-2.5 py-1 font-bold text-[#5B5150] hover:bg-black/5"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 5. PAGE CONTENT & BACKGROUND IMAGES TAB */}
          {tab === 'content' && (
            <div className="space-y-4">
              {/* Emergency Auto-Backup Restore Card */}
              <div className="rounded-3xl border border-amber-300/60 bg-amber-50/40 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-[14px] font-extrabold text-[#1a1818]">
                      استعادة النسخة الاحتياطية التلقائية الأخيرة (الطوارئ)
                    </h3>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[#7A6C6A]">
                      يتم أخذ نسخة احتياطية مشفرة تلقائيًا في الخلفية مع كل تعديل في المتجر. يمكنك الاستعادة الفورية في حال الطوارئ.
                    </p>
                  </div>
                  {backups.filter((b) => b.trigger === 'auto')[0] ? (
                    <button
                      type="button"
                      onClick={async () => {
                        const latestAuto = backups.filter((b) => b.trigger === 'auto')[0];
                        if (!latestAuto) {
                          notify('لا توجد نسخة تلقائية متاحة بعد');
                          return;
                        }
                        if (
                          window.confirm(
                            `هل أنت متأكد من استعادة النسخة التلقائية المؤرخة في ${new Date(
                              latestAuto.createdAt,
                            ).toLocaleString('ar-EG')}؟`,
                          )
                        ) {
                          try {
                            await restoreCloudBackup(latestAuto.id);
                            notify('تمت استعادة النسخة الاحتياطية التلقائية بنجاح');
                          } catch (err) {
                            notify(formatAppwriteUiError(err, 'تعذّرت استعادة النسخة'));
                          }
                        }
                      }}
                      className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-amber-600 px-4 text-[12.5px] font-extrabold text-white shadow-sm transition hover:bg-amber-700"
                    >
                      <RotateCcw size={15} />
                      <span>استعادة آخر نسخة تلقائية</span>
                    </button>
                  ) : (
                    <span className="text-[12px] font-bold text-[#9C8A88]">لا توجد نسخ تلقائية محفوظة بعد</span>
                  )}
                </div>
              </div>

              {/* Background & Brand Images Card */}
              <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                  صور المتجر والخلفية
                </h2>
                <p className="mt-0.5 text-[11.5px] font-medium text-[#9C8A88]">
                  تعديل شعار المتجر وصورة خلفية البانر الرئيسي بالصفحة الرئيسية
                </p>

                <div className="mt-4 grid gap-5 md:grid-cols-2">
                  {/* Logo Editor */}
                  <div className="rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-4">
                    <p className="text-[12.5px] font-extrabold text-[#1a1818]">شعار المتجر (Logo)</p>
                    <div className="mt-3 flex items-center gap-3">
                      <StoreLogo
                        logo={contentForm.logo}
                        alt={contentForm.storeName}
                        className="h-16 w-16"
                        iconSize={24}
                      />
                      <div className="flex-1 space-y-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-[12px] font-extrabold text-white transition hover:bg-primary-hover">
                          <Upload size={14} />
                          <span>رفع شعار جديد</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleHeroOrLogoUpload('logo', e)}
                            className="hidden"
                          />
                        </label>
                        <input
                          value={contentForm.logo || ''}
                          onChange={(e) => setContentForm((prev) => ({ ...prev, logo: e.target.value }))}
                          placeholder="أو الصق رابط الشعار..."
                          dir="ltr"
                          className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-right text-[12px]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Hero Background Image Editor */}
                  <div className="rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-4">
                    <p className="text-[12.5px] font-extrabold text-[#1a1818]">صورة خلفية البانر الرئيسي</p>
                    <div className="mt-3 space-y-2.5">
                      <div className="relative h-28 w-full overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                        {contentForm.heroImage ? (
                          <img
                            src={contentForm.heroImage}
                            alt="خلفية البانر"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[12px] font-bold text-[#B4A2A0]">
                            لا توجد صورة خلفية
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-[12px] font-extrabold text-white transition hover:bg-primary-hover">
                          <Upload size={14} />
                          <span>رفع صورة خلفية</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleHeroOrLogoUpload('heroImage', e)}
                            className="hidden"
                          />
                        </label>
                        <input
                          value={contentForm.heroImage || ''}
                          onChange={(e) =>
                            setContentForm((prev) => ({ ...prev, heroImage: e.target.value }))
                          }
                          placeholder="أو الصق رابط صورة الخلفية..."
                          dir="ltr"
                          className="min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-right text-[12px]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Page Texts Card */}
              <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">نصوص الصفحة والعناوين</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      ['storeName', 'اسم المتجر'],
                      ['tagline', 'الشعار اللفظي'],
                      ['announce', 'شريط الإعلان العلوي'],
                      ['currency', 'العملة'],
                      ['heroBadge', 'شارة البانر'],
                      ['heroTitle', 'عنوان البانر الرئيسي'],
                      ['heroAccent', 'العنوان الفرعي الملون'],
                      ['heroCta', 'نص زر الشراء'],
                      ['heroCta2', 'نص الزر الثاني'],
                      ['catsTitle', 'عنوان قسم التصنيفات'],
                      ['catsSubtitle', 'وصف قسم التصنيفات'],
                      ['bestTitle', 'عنوان الأكثر مبيعًا'],
                      ['bestSubtitle', 'وصف الأكثر مبيعًا'],
                      ['allTitle', 'عنوان كل المنتجات'],
                      ['allSubtitle', 'وصف كل المنتجات'],
                    ] as [keyof typeof contentForm, string][]
                  ).map(([field, label]) => (
                    <div key={field}>
                      <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">{label}</label>
                      <input
                        value={String(contentForm[field] || '')}
                        onChange={(e) => setContentForm((prev) => ({ ...prev, [field]: e.target.value }))}
                        className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                      />
                    </div>
                  ))}
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">نص البانر</label>
                    <textarea
                      rows={2}
                      value={contentForm.heroText}
                      onChange={(e) => setContentForm((prev) => ({ ...prev, heroText: e.target.value }))}
                      className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">ملاحظة التذييل</label>
                    <textarea
                      rows={2}
                      value={contentForm.footerNote}
                      onChange={(e) => setContentForm((prev) => ({ ...prev, footerNote: e.target.value }))}
                      className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await saveSettings(contentForm);
                      notify('تم حفظ النصوص والصور بنجاح');
                    } catch (err) {
                      notify(formatAppwriteUiError(err, 'تعذّر حفظ النصوص والصور'));
                    }
                  }}
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white"
                >
                  <Save size={16} />
                  <span>حفظ النصوص والصور</span>
                </button>
              </div>
            </div>
          )}

          {/* HERO BANNER OFFERS & DISCOUNTS CAROUSEL TAB */}
          {tab === 'offers' && (() => {
            const activeOffer =
              promoOffersDraft.find((o) => o.id === selectedOfferId) || promoOffersDraft[0] || null;

            const persistOffersList = async (nextList: PromoOfferSlide[], successMsg?: string) => {
              setSavingPromoOffers(true);
              try {
                await saveSettings({
                  promoOffers: nextList,
                  promoPopupEnabled: false,
                });
                if (successMsg) notify(successMsg);
              } catch (err) {
                notify(formatAppwriteUiError(err, 'تعذّر حفظ عروض البانر'));
              } finally {
                setSavingPromoOffers(false);
              }
            };

            const updateActiveOffer = (patch: Partial<PromoOfferSlide>) => {
              if (!activeOffer) return;
              setPromoOffersDraft((prev) =>
                prev.map((o) => (o.id === activeOffer.id ? { ...o, ...patch } : o)),
              );
            };

            const handleAddOffer = () => {
              if (promoOffersDraft.length >= 12) {
                notify('الحد الأقصى 12 عرضًا في البانر الرئيسي');
                return;
              }
              const newOffer: PromoOfferSlide = {
                id: `offer-${Date.now().toString(36)}`,
                enabled: true,
                badge: 'عرض خاص',
                title: 'عرض وخصم حصري من New Tech',
                subtitle: 'استفد الآن من أقوى العروض والخصومات لفترة محدودة.',
                mediaType: 'image',
                mediaUrl: '',
                ctaLabel: 'تسوّق العروض الآن',
                ctaLink: '/shop',
              };
              setPromoOffersDraft((prev) => [...prev, newOffer]);
              setSelectedOfferId(newOffer.id);
              notify('تمت إضافة شريحة عرض جديدة — أكمل البيانات ثم اضغط حفظ');
            };

            const handleMoveOffer = async (idx: number, delta: -1 | 1) => {
              const target = idx + delta;
              if (target < 0 || target >= promoOffersDraft.length) return;
              const next = [...promoOffersDraft];
              const [moved] = next.splice(idx, 1);
              next.splice(target, 0, moved);
              setPromoOffersDraft(next);
              await persistOffersList(next, 'تم تحديث ترتيب العروض في البانر');
            };

            const handleToggleOffer = async (offerId: string) => {
              const next = promoOffersDraft.map((o) =>
                o.id === offerId ? { ...o, enabled: !o.enabled } : o,
              );
              setPromoOffersDraft(next);
              const toggled = next.find((o) => o.id === offerId);
              await persistOffersList(
                next,
                toggled?.enabled ? 'تم تفعيل العرض داخل البانر الرئيسي' : 'تم إخفاء العرض من البانر الرئيسي',
              );
            };

            const handleDeleteOffer = async (offerId: string) => {
              const next = promoOffersDraft.filter((o) => o.id !== offerId);
              setPromoOffersDraft(next);
              if (selectedOfferId === offerId) {
                setSelectedOfferId(next[0]?.id || null);
              }
              await persistOffersList(next, 'تم حذف العرض من البانر الرئيسي');
            };

            return (
              <div className="space-y-5 rounded-3xl border border-black/[0.06] bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                      عروض وخصومات البانر الرئيسي
                    </h2>
                    <p className="mt-0.5 text-[11.5px] font-medium text-[#9C8A88]">
                      تظهر العروض المفعّلة داخل البانر الرئيسي للصفحة الرئيسية بنفس حجمه مع التقليب يمينًا ويسارًا (بالصور أو الفيديو)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddOffer}
                      className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-primary/30 bg-primary/10 px-4 text-[12.5px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                    >
                      <Plus size={15} />
                      <span>إضافة عرض للبانر</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingPromoOffers}
                      onClick={() => persistOffersList(promoOffersDraft, 'تم حفظ جميع عروض البانر الرئيسي')}
                      className="inline-flex h-10 items-center gap-2 rounded-2xl bg-primary px-4 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover disabled:opacity-60"
                    >
                      <Save size={15} />
                      <span>{savingPromoOffers ? 'جارٍ الحفظ…' : 'حفظ التغييرات'}</span>
                    </button>
                  </div>
                </div>

                {/* Offers List */}
                <div className="space-y-2.5">
                  {promoOffersDraft.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-black/10 bg-[#FBF6F5] px-6 py-10 text-center">
                      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                        <Megaphone size={22} />
                      </span>
                      <div>
                        <p className="font-display text-[14px] font-extrabold text-[#1a1818]">
                          لا توجد عروض مضافة للبانر الرئيسي حاليًا
                        </p>
                        <p className="mt-1 text-[12px] font-medium text-[#9C8A88]">
                          أضف عرضًا بالصورة أو الفيديو ليتمكّن الزوار من التقليب يمينًا وشمالًا داخل البانر الرئيسي
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddOffer}
                        className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-primary px-4 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover"
                      >
                        <Plus size={15} />
                        <span>إضافة أول عرض الآن</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {promoOffersDraft.map((offer, idx) => {
                        const isSelected = activeOffer?.id === offer.id;
                        return (
                          <div
                            key={offer.id}
                            onClick={() => setSelectedOfferId(offer.id)}
                            className={`cursor-pointer rounded-2xl border p-3 transition ${
                              isSelected
                                ? 'border-primary bg-primary/[0.04] shadow-sm'
                                : 'border-black/[0.08] bg-[#FBF6F5] hover:border-primary/35'
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-black/[0.06]">
                                {offer.mediaUrl && offer.mediaType === 'image' ? (
                                  <img
                                    src={offer.mediaUrl}
                                    alt={offer.title || 'عرض'}
                                    className="h-full w-full object-cover"
                                  />
                                ) : offer.mediaType === 'video' ? (
                                  <Film size={20} className="text-primary" />
                                ) : (
                                  <ImageIcon size={20} className="text-[#B4A2A0]" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10.5px] font-extrabold text-[#9C8A88] tabular-nums">
                                    #{idx + 1}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                      offer.enabled
                                        ? 'bg-emerald-500/12 text-emerald-700'
                                        : 'bg-stone-200 text-stone-600'
                                    }`}
                                  >
                                    {offer.enabled ? 'مفعّل' : 'مخفي'}
                                  </span>
                                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#7A6C6A]">
                                    {offer.mediaType === 'video' ? 'فيديو' : 'صورة'}
                                  </span>
                                </div>
                                <p className="mt-1 truncate font-display text-[13px] font-extrabold text-[#1a1818]">
                                  {offer.title || offer.badge || 'عرض بدون عنوان'}
                                </p>
                              </div>
                            </div>

                            <div
                              className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-black/[0.06] pt-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleOffer(offer.id)}
                                className={`rounded-xl px-2.5 py-1 text-[11px] font-extrabold transition ${
                                  offer.enabled
                                    ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'bg-stone-200 text-stone-700 hover:bg-stone-300'
                                }`}
                              >
                                {offer.enabled ? 'إخفاء' : 'تفعيل'}
                              </button>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveOffer(idx, -1)}
                                  aria-label="تقديم العرض"
                                  title="تقديم"
                                  className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[#5B5150] ring-1 ring-black/[0.06] hover:text-primary disabled:opacity-40"
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === promoOffersDraft.length - 1}
                                  onClick={() => handleMoveOffer(idx, 1)}
                                  aria-label="تأخير العرض"
                                  title="تأخير"
                                  className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[#5B5150] ring-1 ring-black/[0.06] hover:text-primary disabled:opacity-40"
                                >
                                  <ArrowDown size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedOfferId(offer.id)}
                                  aria-label="تعديل العرض"
                                  title="تعديل"
                                  className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[#5B5150] ring-1 ring-black/[0.06] hover:text-primary"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOffer(offer.id)}
                                  aria-label="حذف العرض"
                                  title="حذف"
                                  className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[#B4A2A0] ring-1 ring-black/[0.06] hover:bg-primary/10 hover:text-primary"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Selected Offer Editor + Live Hero Preview */}
                {activeOffer && (
                  <div className="grid gap-5 border-t border-black/[0.06] pt-5 lg:grid-cols-[1.15fr_0.85fr]">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-display text-[13.5px] font-extrabold text-[#1a1818]">
                          تعديل تفاصيل العرض المحدد
                        </p>
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-1.5 text-[12px] font-extrabold text-[#1a1818]">
                          <input
                            type="checkbox"
                            checked={activeOffer.enabled}
                            onChange={(e) => updateActiveOffer({ enabled: e.target.checked })}
                          />
                          <span>ظاهر ضمن البانر الرئيسي</span>
                        </label>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[11.5px] font-bold text-[#5B5150]">
                          نوع الوسائط داخل العرض
                        </label>
                        <div className="inline-flex rounded-2xl border border-black/[0.08] bg-[#FBF6F5] p-1">
                          <button
                            type="button"
                            onClick={() => updateActiveOffer({ mediaType: 'image' })}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-extrabold transition ${
                              activeOffer.mediaType === 'image'
                                ? 'bg-white text-primary shadow-sm'
                                : 'text-[#5B5150] hover:text-[#1a1818]'
                            }`}
                          >
                            <ImageIcon size={15} />
                            <span>صورة العرض</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => updateActiveOffer({ mediaType: 'video' })}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-extrabold transition ${
                              activeOffer.mediaType === 'video'
                                ? 'bg-white text-primary shadow-sm'
                                : 'text-[#5B5150] hover:text-[#1a1818]'
                            }`}
                          >
                            <Film size={15} />
                            <span>فيديو العرض</span>
                          </button>
                        </div>
                      </div>

                      {/* Media Upload / URL */}
                      <div className="rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[12.5px] font-extrabold text-[#1a1818]">
                            {activeOffer.mediaType === 'video'
                              ? 'إضافة فيديو العرض (رفع ملف أو رابط)'
                              : 'إضافة صورة العرض (رفع ملف أو رابط)'}
                          </p>
                          {activeOffer.mediaUrl && (
                            <button
                              type="button"
                              onClick={() => updateActiveOffer({ mediaUrl: '' })}
                              className="text-[11.5px] font-bold text-primary hover:underline"
                            >
                              إزالة الوسائط
                            </button>
                          )}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-[12px] font-extrabold text-white transition hover:bg-primary-hover">
                            <Upload size={14} />
                            <span>
                              {promoMediaUploading
                                ? 'جارٍ الرفع…'
                                : activeOffer.mediaType === 'video'
                                  ? 'رفع فيديو من الجهاز (MP4 / WebM)'
                                  : 'رفع صورة من الجهاز'}
                            </span>
                            <input
                              type="file"
                              disabled={promoMediaUploading}
                              accept={
                                activeOffer.mediaType === 'video'
                                  ? 'video/mp4,video/webm,video/quicktime'
                                  : 'image/*'
                              }
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                setPromoMediaUploading(true);
                                try {
                                  if (file.type.startsWith('video/')) {
                                    const res = await uploadVideoForCloudStore(file, 'offers', uploadPromoMedia);
                                    updateActiveOffer({ mediaType: 'video', mediaUrl: res.url });
                                    notify(
                                      res.warning ||
                                        (res.source === 'appwrite-storage'
                                          ? 'تم رفع الفيديو إلى Appwrite Storage بنجاح — اضغط حفظ التغييرات'
                                          : 'تم تجهيز الفيديو — اضغط حفظ التغييرات'),
                                    );
                                  } else {
                                    const res = await uploadImageForCloudStore(file, 'offers', {
                                      maxWidth: 1200,
                                      quality: 0.82,
                                    });
                                    updateActiveOffer({ mediaType: 'image', mediaUrl: res.url });
                                    notify(
                                      res.source === 'appwrite-storage'
                                        ? 'تم رفع صورة العرض إلى Appwrite Storage — اضغط حفظ التغييرات'
                                        : 'تم تجهيز صورة العرض للمزامنة السحابية — اضغط حفظ التغييرات',
                                    );
                                  }
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'تعذّر رفع الملف');
                                } finally {
                                  setPromoMediaUploading(false);
                                }
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>

                        <div className="mt-3">
                          <label className="mb-1 block text-[11px] font-bold text-[#8C7A78]">
                            {activeOffer.mediaType === 'video'
                              ? 'أو الصق رابط فيديو (YouTube / Vimeo / رابط MP4 مباشر)'
                              : 'أو الصق رابط الصورة المباشر'}
                          </label>
                          <input
                            value={activeOffer.mediaUrl}
                            onChange={(e) => updateActiveOffer({ mediaUrl: e.target.value })}
                            placeholder={
                              activeOffer.mediaType === 'video'
                                ? 'https://www.youtube.com/watch?v=... أو https://example.com/offer.mp4'
                                : 'https://example.com/promo-banner.jpg'
                            }
                            dir="ltr"
                            className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-left text-[12px] font-medium text-[#1a1818]"
                          />
                        </div>
                      </div>

                      {/* Text & CTA Fields */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                            شارة العرض (اختياري)
                          </label>
                          <input
                            value={activeOffer.badge}
                            onChange={(e) => updateActiveOffer({ badge: e.target.value })}
                            placeholder="مثال: خصم 25% لفترة محدودة"
                            className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                            عنوان العرض (اتركه فارغًا لعرض الصورة فقط)
                          </label>
                          <input
                            value={activeOffer.title}
                            onChange={(e) => updateActiveOffer({ title: e.target.value })}
                            placeholder="عروض وخصومات New Tech"
                            className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                            وصف وتفاصيل العرض (اختياري)
                          </label>
                          <textarea
                            rows={2}
                            value={activeOffer.subtitle}
                            onChange={(e) => updateActiveOffer({ subtitle: e.target.value })}
                            placeholder="اكتب تفاصيل العرض أو الخصم أو المنتجات المشمولة..."
                            className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                            نص زر الانتقال
                          </label>
                          <input
                            value={activeOffer.ctaLabel}
                            onChange={(e) => updateActiveOffer({ ctaLabel: e.target.value })}
                            placeholder="تسوّق العروض الآن"
                            className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium text-[#1a1818]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                            رابط التوجيه عند الضغط
                          </label>
                          <input
                            value={activeOffer.ctaLink}
                            onChange={(e) => updateActiveOffer({ ctaLink: e.target.value })}
                            placeholder="/shop أو /product/SKU"
                            dir="ltr"
                            className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-left text-[12.5px] font-medium text-[#1a1818]"
                          />
                        </div>
                      </div>

                      {/* Quick Destination Helper */}
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                        <span className="font-bold text-[#8C7A78]">توجيه سريع:</span>
                        <button
                          type="button"
                          onClick={() => updateActiveOffer({ ctaLink: '/shop' })}
                          className="rounded-xl border border-black/10 bg-[#FBF6F5] px-2.5 py-1 font-bold text-[#5B5150] hover:border-primary/40 hover:text-primary"
                        >
                          كل المنتجات (/shop)
                        </button>
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) updateActiveOffer({ ctaLink: e.target.value });
                          }}
                          className="max-w-[230px] rounded-xl border border-black/10 bg-white px-2.5 py-1 text-[11.5px] font-bold text-[#5B5150]"
                        >
                          <option value="">اختر منتجًا محددًا للعرض…</option>
                          {products.map((p) => (
                            <option key={p.id} value={`/product/${encodeURIComponent(p.sku)}`}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={savingPromoOffers}
                          onClick={() =>
                            persistOffersList(promoOffersDraft, 'تم حفظ العرض وتحديث البانر الرئيسي')
                          }
                          className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white transition hover:bg-primary-hover disabled:opacity-60"
                        >
                          <Save size={16} />
                          <span>{savingPromoOffers ? 'جارٍ الحفظ…' : 'حفظ العرض في البانر الرئيسي'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Live Hero Banner Slide Preview */}
                    <div className="rounded-3xl border border-black/[0.07] bg-[#FBF6F5] p-4">
                      <p className="mb-3 text-[12px] font-extrabold text-[#5B5150]">
                        معاينة شكل الشريحة داخل البانر الرئيسي
                      </p>
                      <div className="relative min-h-[260px] overflow-hidden rounded-[24px] border border-black/[0.08] bg-[#FAF3F2] shadow-sm">
                        {activeOffer.mediaType === 'video' && activeOffer.mediaUrl ? (
                          <div className="space-y-3 p-4">
                            <PromoMediaPreview
                              mediaType="video"
                              mediaUrl={activeOffer.mediaUrl}
                              alt={activeOffer.title || 'معاينة الفيديو'}
                              className="rounded-2xl"
                            />
                            {(activeOffer.badge || activeOffer.title || activeOffer.subtitle) && (
                              <div>
                                {activeOffer.badge && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-extrabold text-primary">
                                    <Tag size={11} />
                                    <span>{activeOffer.badge}</span>
                                  </span>
                                )}
                                {activeOffer.title && (
                                  <h3 className="font-display mt-1.5 text-base font-extrabold text-[#1a1818]">
                                    {activeOffer.title}
                                  </h3>
                                )}
                                {activeOffer.subtitle && (
                                  <p className="mt-1 whitespace-pre-line text-[11.5px] font-medium text-[#5B5150]">
                                    {activeOffer.subtitle}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            {activeOffer.mediaUrl && (
                              <img
                                src={activeOffer.mediaUrl}
                                alt={activeOffer.title || 'معاينة العرض'}
                                className="absolute inset-0 h-full w-full object-cover"
                              />
                            )}
                            {(activeOffer.title || activeOffer.subtitle) && (
                              <div className="absolute inset-0 bg-gradient-to-l from-white/95 via-white/82 to-white/20" />
                            )}
                            <div className="relative flex min-h-[260px] flex-col justify-center p-5">
                              {activeOffer.badge && (
                                <span className="inline-flex w-fit items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10.5px] font-extrabold text-primary">
                                  <Tag size={11} />
                                  <span>{activeOffer.badge}</span>
                                </span>
                              )}
                              {activeOffer.title && (
                                <h3 className="font-display mt-2 text-lg font-extrabold text-[#1a1818]">
                                  {activeOffer.title}
                                </h3>
                              )}
                              {activeOffer.subtitle && (
                                <p className="mt-1.5 whitespace-pre-line text-[12px] font-medium text-[#5B5150]">
                                  {activeOffer.subtitle}
                                </p>
                              )}
                              <div className="mt-4">
                                <span className="inline-flex h-9 items-center justify-center rounded-xl bg-primary px-4 text-[12px] font-extrabold text-white">
                                  {activeOffer.ctaLabel || 'تسوّق العروض الآن'}
                                </span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                      <p className="mt-2.5 text-[11px] font-medium text-[#8C7A78]">
                        في المتجر الرئيسي، تظهر أسهم يمين وشمال ونقاط تنقل أسفل البانر لتصفح كل العروض المفعّلة بجانب البانر الأساسي.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 6. PAYMENTS, DELIVERY & SOCIAL LINKS TAB */}
          {tab === 'payments' && (
            <div className="space-y-5 rounded-3xl border border-black/[0.06] bg-white p-5">
              <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                الدفع والتوصيل وروابط التواصل
              </h2>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">رقم واتساب المتجر</label>
                  <input
                    value={whatsappDraft}
                    onChange={(e) => setWhatsappDraft(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-right text-[12.5px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    التوصيل المجاني فوق مبلغ (0 = معطل)
                  </label>
                  <input
                    type="number"
                    value={freeFromDraft}
                    onChange={(e) => setFreeFromDraft(Number(e.target.value) || 0)}
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">رسالة واتساب التلقائية</label>
                  <input
                    value={whatsappMsgDraft}
                    onChange={(e) => setWhatsappMsgDraft(e.target.value)}
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px] font-medium"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    رابط صفحة فيسبوك (الزر العائم فوق واتساب)
                  </label>
                  <input
                    value={facebookUrlDraft}
                    onChange={(e) => setFacebookUrlDraft(e.target.value)}
                    placeholder="https://www.facebook.com/..."
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-right text-[12.5px] font-medium"
                  />
                </div>
                <label className="flex items-center gap-2 text-[12.5px] font-bold text-[#1a1818]">
                  <input
                    type="checkbox"
                    checked={whatsappBtnDraft}
                    onChange={(e) => setWhatsappBtnDraft(e.target.checked)}
                  />
                  <span>إظهار زر واتساب العائم</span>
                </label>
                <label className="flex items-center gap-2 text-[12.5px] font-bold text-[#1a1818]">
                  <input
                    type="checkbox"
                    checked={facebookBtnDraft}
                    onChange={(e) => setFacebookBtnDraft(e.target.checked)}
                  />
                  <span>إظهار زر فيسبوك العائم</span>
                </label>
              </div>

              {/* Delivery Methods */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-[#1a1818]">طرق التوصيل</p>
                  <button
                    type="button"
                    onClick={() =>
                      setDeliveryMethodsDraft((prev) => [
                        ...prev,
                        {
                          key: `del-${Date.now().toString(36)}`,
                          label: 'طريقة توصيل جديدة',
                          fee: 100,
                          days: '2-3 أيام',
                          enabled: true,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-primary/10 px-3 py-1.5 text-[11.5px] font-extrabold text-primary"
                  >
                    <Plus size={13} />
                    <span>إضافة طريقة توصيل</span>
                  </button>
                </div>
                {deliveryMethodsDraft.map((d, idx) => (
                  <div key={d.key} className="grid items-center gap-2 rounded-2xl bg-[#FBF6F5] p-3 sm:grid-cols-12">
                    <input
                      value={d.label}
                      onChange={(e) =>
                        setDeliveryMethodsDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                        )
                      }
                      placeholder="اسم الطريقة"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-5"
                    />
                    <input
                      type="number"
                      value={d.fee}
                      onChange={(e) =>
                        setDeliveryMethodsDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, fee: Number(e.target.value) || 0 } : x)),
                        )
                      }
                      placeholder="التكلفة"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-2"
                    />
                    <input
                      value={d.days}
                      onChange={(e) =>
                        setDeliveryMethodsDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, days: e.target.value } : x)),
                        )
                      }
                      placeholder="مدة التوصيل"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-3"
                    />
                    <div className="flex items-center justify-end gap-2 sm:col-span-2">
                      <label className="flex items-center gap-1 text-[11px] font-bold">
                        <input
                          type="checkbox"
                          checked={d.enabled}
                          onChange={(e) =>
                            setDeliveryMethodsDraft((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x)),
                            )
                          }
                        />
                        <span>مفعّل</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDeliveryMethodsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="grid h-8 w-8 place-items-center rounded-lg text-[#B4A2A0] hover:bg-primary/10 hover:text-primary"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Payment Methods */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-[#1a1818]">طرق الدفع</p>
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentMethodsDraft((prev) => [
                        ...prev,
                        {
                          key: `pay-${Date.now().toString(36)}`,
                          label: 'طريقة دفع جديدة',
                          hint: '',
                          details: '',
                          proof: true,
                          enabled: true,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-primary/10 px-3 py-1.5 text-[11.5px] font-extrabold text-primary"
                  >
                    <Plus size={13} />
                    <span>إضافة طريقة دفع</span>
                  </button>
                </div>
                {paymentMethodsDraft.map((p, idx) => (
                  <div key={p.key} className="space-y-2 rounded-2xl bg-[#FBF6F5] p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={p.label}
                        onChange={(e) =>
                          setPaymentMethodsDraft((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                          )
                        }
                        placeholder="اسم طريقة الدفع"
                        className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium"
                      />
                      <input
                        value={p.hint}
                        onChange={(e) =>
                          setPaymentMethodsDraft((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, hint: e.target.value } : x)),
                          )
                        }
                        placeholder="الوصف المختصر"
                        className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={p.details}
                      onChange={(e) =>
                        setPaymentMethodsDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, details: e.target.value } : x)),
                        )
                      }
                      placeholder="تفاصيل التحويل (اختياري)"
                      className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium"
                    />
                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-4 text-[11.5px] font-bold text-[#5B5150]">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={p.enabled}
                            onChange={(e) =>
                              setPaymentMethodsDraft((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x)),
                              )
                            }
                          />
                          <span>مفعّل</span>
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={p.proof}
                            onChange={(e) =>
                              setPaymentMethodsDraft((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, proof: e.target.checked } : x)),
                              )
                            }
                          />
                          <span>طلب إيصال تحويل</span>
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPaymentMethodsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[#B4A2A0] hover:bg-primary/10 hover:text-primary"
                      >
                        <Trash2 size={13} />
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await saveSettings({
                      whatsapp: whatsappDraft.replace(/\D/g, ''),
                      whatsappMessage: whatsappMsgDraft,
                      whatsappButton: whatsappBtnDraft,
                      facebookUrl: facebookUrlDraft.trim(),
                      facebookButton: facebookBtnDraft,
                      freeFrom: freeFromDraft,
                      deliveryMethods: deliveryMethodsDraft,
                      paymentMethods: paymentMethodsDraft,
                    });
                    notify('تم حفظ إعدادات الدفع والتوصيل وروابط التواصل');
                  } catch (err) {
                    notify(formatAppwriteUiError(err, 'تعذّر حفظ الإعدادات'));
                  }
                }}
                className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white"
              >
                <Save size={16} />
                <span>حفظ الإعدادات</span>
              </button>
            </div>
          )}

          {/* 7. CUSTOMER SERVICE & TECHNICAL SUPPORT TAB */}
          {tab === 'support' && (
            <div className="space-y-5 rounded-3xl border border-black/[0.06] bg-white p-5">
              <div>
                <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                  خدمة العملاء والدعم الفني والخدمات
                </h2>
                <p className="mt-0.5 text-[11.5px] font-medium text-[#9C8A88]">
                  تحكم كامل في أرقام خدمة العملاء وبانر الدعم الفني وبطاقات الضمان والخدمات
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">عنوان قسم الخدمات</label>
                  <input
                    value={supportMetaDraft.servicesTitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, servicesTitle: e.target.value }))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">وصف قسم الخدمات</label>
                  <input
                    value={supportMetaDraft.servicesSubtitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, servicesSubtitle: e.target.value }))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">شارة الدعم الفني</label>
                  <input
                    value={supportMetaDraft.supportTitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, supportTitle: e.target.value }))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">الهاتف الرئيسي</label>
                  <input
                    value={supportMetaDraft.phone}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-right text-[12.5px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">عنوان بانر الدعم الفني</label>
                  <input
                    value={supportMetaDraft.supportSubtitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, supportSubtitle: e.target.value }))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">مواعيد وتفاصيل الدعم</label>
                  <input
                    value={supportMetaDraft.supportNote}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, supportNote: e.target.value }))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-[12.5px]"
                  />
                </div>
              </div>

              {/* Support Phones */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-[#1a1818]">أرقام خدمة العملاء والدعم الفني</p>
                  <button
                    type="button"
                    onClick={() =>
                      setPhonesDraft((prev) => [
                        ...prev,
                        { label: 'خدمة العملاء', number: '', note: 'من 10 ص إلى 10 م' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-primary/10 px-3 py-1.5 text-[11.5px] font-extrabold text-primary"
                  >
                    <Plus size={13} />
                    <span>إضافة رقم دعم</span>
                  </button>
                </div>
                {phonesDraft.map((sp, idx) => (
                  <div key={idx} className="grid items-center gap-2 rounded-2xl bg-[#FBF6F5] p-3 sm:grid-cols-12">
                    <input
                      value={sp.label}
                      onChange={(e) =>
                        setPhonesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                        )
                      }
                      placeholder="القسم (مثل: خدمة العملاء / الدعم الفني)"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-4"
                    />
                    <input
                      value={sp.number}
                      onChange={(e) =>
                        setPhonesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, number: e.target.value } : x)),
                        )
                      }
                      placeholder="الرقم"
                      dir="ltr"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-right text-[12px] font-medium sm:col-span-4"
                    />
                    <input
                      value={sp.note}
                      onChange={(e) =>
                        setPhonesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)),
                        )
                      }
                      placeholder="مواعيد العمل"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-3"
                    />
                    <button
                      type="button"
                      onClick={() => setPhonesDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="grid h-9 w-9 place-items-center justify-self-end rounded-xl text-[#B4A2A0] hover:bg-primary/10 hover:text-primary sm:col-span-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Service Cards */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-[#1a1818]">بطاقات الضمان والخدمات</p>
                  <button
                    type="button"
                    onClick={() =>
                      setServicesDraft((prev) => [
                        ...prev,
                        { icon: 'headset', title: 'خدمة عملاء متميزة', text: 'نرد على استفساراتكم على مدار اليوم.' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-primary/10 px-3 py-1.5 text-[11.5px] font-extrabold text-primary"
                  >
                    <Plus size={13} />
                    <span>إضافة بطاقة خدمة</span>
                  </button>
                </div>
                {servicesDraft.map((sv, idx) => (
                  <div key={idx} className="grid items-center gap-2 rounded-2xl bg-[#FBF6F5] p-3 sm:grid-cols-12">
                    <select
                      value={sv.icon || 'shield'}
                      onChange={(e) =>
                        setServicesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, icon: e.target.value } : x)),
                        )
                      }
                      className="rounded-xl border border-black/[0.08] bg-white px-2.5 py-2 text-[11.5px] font-bold sm:col-span-3"
                    >
                      {SERVICE_ICON_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      value={sv.title}
                      onChange={(e) =>
                        setServicesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)),
                        )
                      }
                      placeholder="عنوان الخدمة"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-4"
                    />
                    <input
                      value={sv.text}
                      onChange={(e) =>
                        setServicesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x)),
                        )
                      }
                      placeholder="تفاصيل الخدمة أو رابط"
                      className="rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-medium sm:col-span-4"
                    />
                    <button
                      type="button"
                      onClick={() => setServicesDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="grid h-9 w-9 place-items-center justify-self-end rounded-xl text-[#B4A2A0] hover:bg-primary/10 hover:text-primary sm:col-span-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await saveSettings({
                      ...supportMetaDraft,
                      supportPhones: phonesDraft,
                      services: servicesDraft,
                    });
                    notify('تم حفظ إعدادات خدمة العملاء والدعم والخدمات');
                  } catch (err) {
                    notify(formatAppwriteUiError(err, 'تعذّر حفظ إعدادات الدعم والخدمات'));
                  }
                }}
                className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white"
              >
                <Save size={16} />
                <span>حفظ الدعم والخدمات</span>
              </button>
            </div>
          )}

          {/* 8. MANAGERS TAB (OWNER ONLY — USERNAME/PASSWORD) */}
          {tab === 'managers' && isOwner && (
            <div className="space-y-5">
              {/* Independent Username + Password Cloud Managers */}
              <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                    <KeyRound size={20} />
                  </span>
                  <div>
                    <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                      إضافة مديرين بصلاحيات سحابية (اسم مستخدم وكلمة مرور)
                    </h2>
                    <p className="mt-0.5 text-[12px] font-medium text-[#9C8A88]">
                      أنشئ حساب دخول سحابي مستقل لكل مدير باسم مستخدم وكلمة مرور ليتمكن من الدخول وإدارة المتجر من أي جهاز مباشرة.
                    </p>
                  </div>
                </div>

                {credMgrError && (
                  <div className="mt-4 space-y-2 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3 text-[12px] font-bold text-primary">
                    <p>{credMgrError}</p>
                  </div>
                )}

                <form onSubmit={handleAddCredentialManager} className="mt-4 grid gap-2.5 sm:grid-cols-12">
                  <input
                    value={newCredMgrName}
                    onChange={(e) => setNewCredMgrName(e.target.value)}
                    placeholder="اسم المدير (مثال: أحمد)"
                    className="rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-2.5 text-[13px] font-medium sm:col-span-3"
                  />
                  <input
                    required
                    value={newCredMgrUsername}
                    onChange={(e) => setNewCredMgrUsername(e.target.value)}
                    placeholder="البريد الإلكتروني أو اسم المستخدم"
                    dir="ltr"
                    className="rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-2.5 text-right text-[13px] font-medium sm:col-span-3"
                  />
                  <input
                    type="password"
                    required
                    value={newCredMgrPass}
                    onChange={(e) => setNewCredMgrPass(e.target.value)}
                    placeholder="كلمة المرور (8 أحرف+)"
                    dir="ltr"
                    className="rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-2.5 text-right text-[13px] font-medium sm:col-span-2"
                  />
                  <select
                    value={newCredMgrRole}
                    onChange={(e) => setNewCredMgrRole(e.target.value === 'owner' ? 'owner' : 'manager')}
                    className="rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[12.5px] font-bold text-[#1a1818] sm:col-span-2"
                  >
                    <option value="manager">مدير متجر</option>
                    <option value="owner">مالك كامل</option>
                  </select>
                  <button
                    type="submit"
                    disabled={credMgrBusy}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-[13px] font-extrabold text-white transition hover:bg-primary-hover disabled:opacity-60 sm:col-span-2"
                  >
                    <Plus size={16} />
                    <span>{credMgrBusy ? 'جارٍ الربط...' : 'إضافة / ربط'}</span>
                  </button>
                </form>

                <div className="mt-5 divide-y divide-black/[0.05]">
                  {credentialManagers.length === 0 ? (
                    <p className="py-5 text-center text-[12.5px] font-medium text-[#9C8A88]">
                      لم يتم إنشاء حسابات مديرين باسم مستخدم بعد.
                    </p>
                  ) : (
                    credentialManagers.map((mgr) => (
                      <div key={mgr.uid} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="flex items-center gap-3">
                          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                            <Shield size={17} />
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-display text-[13.5px] font-extrabold text-[#1a1818]">
                                {mgr.name || mgr.username}
                              </p>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                  mgr.active
                                    ? 'bg-emerald-500/10 text-emerald-700'
                                    : 'bg-stone-200 text-stone-600'
                                }`}
                              >
                                {mgr.active ? 'مفعّل' : 'موقوف'}
                              </span>
                            </div>
                            <p className="text-[11.5px] font-medium text-[#8C7A78]" dir="ltr">
                              @{mgr.username}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await toggleCredentialManager(mgr.uid, !mgr.active);
                                notify(mgr.active ? 'تم إيقاف حساب المدير مؤقتًا' : 'تم تفعيل حساب المدير');
                              } catch {
                                notify('تعذّر تحديث حالة المدير');
                              }
                            }}
                            className="rounded-xl border border-black/10 bg-[#FBF6F5] px-3 py-1.5 text-[11.5px] font-bold text-[#1a1818] hover:border-primary/35"
                          >
                            {mgr.active ? 'إيقاف' : 'تفعيل'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await removeCredentialManager(mgr.uid);
                                notify('تم حذف صلاحية المدير السحابية');
                              } catch {
                                notify('تعذّر حذف المدير');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-primary/20 px-3 py-1.5 text-[11.5px] font-bold text-primary hover:bg-primary/10"
                          >
                            <Trash2 size={13} />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 9. OWNER LOGIN CREDENTIALS TAB */}
          {tab === 'security' && isOwner && (
            <div className="rounded-3xl border border-black/[0.06] bg-white p-5 md:p-6">
              <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">
                بيانات دخول المالك السحابية (اسم المستخدم وكلمة المرور)
              </h2>
              <p className="mt-1 text-[12px] font-medium text-[#9C8A88]">
                تُحفظ هذه البيانات مركزيًا في Appwrite Cloud Auth، بحيث يمكنك الدخول بها من أي هاتف أو كمبيوتر أو متصفح.
              </p>

              {credsError && (
                <div className="mt-4 space-y-2 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3 text-[12.5px] font-bold text-primary">
                  <p>{credsError}</p>
                </div>
              )}

              {credsSuccess && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] font-bold text-emerald-800">
                  <Check size={16} className="shrink-0" />
                  <span>{credsSuccess}</span>
                </div>
              )}

              <form onSubmit={handleUpdateCredentials} className="mt-4 max-w-md space-y-3.5">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    كلمة المرور الحالية
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currPass}
                    onChange={(e) => setCurrPass(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-right text-[13px] font-medium focus:border-primary/40 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    اسم المستخدم الجديد (3 أحرف على الأقل)
                  </label>
                  <input
                    required
                    autoComplete="username"
                    value={newOwnerUser}
                    onChange={(e) => setNewOwnerUser(e.target.value)}
                    placeholder="مثال: owner_newtech"
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-right text-[13px] font-medium focus:border-primary/40 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    كلمة المرور الجديدة (8 أحرف على الأقل)
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={newOwnerPass}
                    onChange={(e) => setNewOwnerPass(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-right text-[13px] font-medium focus:border-primary/40 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    تأكيد كلمة المرور الجديدة
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmOwnerPass}
                    onChange={(e) => setConfirmOwnerPass(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-right text-[13px] font-medium focus:border-primary/40 focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={credsBusy}
                  className="inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white shadow-[0_12px_24px_-14px_rgba(224,69,80,0.85)] transition hover:bg-primary-hover disabled:opacity-60"
                >
                  <Save size={16} />
                  <span>{credsBusy ? 'جارٍ الحفظ سحابيًا...' : 'حفظ بيانات الدخول السحابية'}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Product Add/Edit Modal */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingProduct(null);
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl md:p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-[#1a1818]">
                {editingProduct.id ? 'تعديل المنتج' : 'منتج جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="grid h-9 w-9 place-items-center rounded-xl text-[#9C8A88] hover:bg-black/[0.04]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">اسم المنتج</label>
                  <input
                    required
                    value={editingProduct.name || ''}
                    onChange={(e) => setEditingProduct((p) => (p ? { ...p, name: e.target.value } : p))}
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">الكود (SKU)</label>
                  <input
                    value={editingProduct.sku || ''}
                    onChange={(e) => setEditingProduct((p) => (p ? { ...p, sku: e.target.value } : p))}
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-right text-[13px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">التصنيف</label>
                  <select
                    value={editingProduct.category || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, category: e.target.value } : p))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                  >
                    {categoryOptions.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">السعر</label>
                  <input
                    type="number"
                    required
                    value={editingProduct.price || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, price: Number(e.target.value) } : p))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    السعر قبل الخصم (اختياري)
                  </label>
                  <input
                    type="number"
                    value={editingProduct.oldPrice || ''}
                    onChange={(e) =>
                      setEditingProduct((p) =>
                        p ? { ...p, oldPrice: e.target.value ? Number(e.target.value) : null } : p,
                      )
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">شارة (مثال: أكثر مبيعاً)</label>
                  <input
                    value={editingProduct.badge || ''}
                    onChange={(e) => setEditingProduct((p) => (p ? { ...p, badge: e.target.value } : p))}
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">التقييم العام (من 5)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="5"
                    value={editingProduct.rating ?? ''}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const clamped = e.target.value === '' ? 0 : Number.isFinite(val) ? Math.min(5, Math.max(0, val)) : 0;
                      setEditingProduct((p) => (p ? { ...p, rating: clamped } : p));
                    }}
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                  />
                </div>
                <div className="sm:col-span-2 rounded-2xl border border-amber-200/70 bg-amber-50/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-extrabold text-[#1a1818]">تقييم المالك للمنتج</p>
                      <p className="text-[11px] font-medium text-[#8C7A78]">
                        اختر عدد النجوم لتحديد تقييم المالك الذي يظهر للعملاء
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <OwnerStarPicker
                        value={Number(editingProduct.ownerRating || 0)}
                        onChange={(r) =>
                          setEditingProduct((p) => (p ? { ...p, ownerRating: r } : p))
                        }
                        size={20}
                      />
                      <span className="text-[12px] font-extrabold text-amber-800 tabular-nums">
                        {editingProduct.ownerRating ? `${editingProduct.ownerRating}/5` : 'غير محدد'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">الوصف</label>
                <textarea
                  rows={3}
                  value={editingProduct.desc || ''}
                  onChange={(e) => setEditingProduct((p) => (p ? { ...p, desc: e.target.value } : p))}
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                  المواصفات (كل سطر ميزة)
                </label>
                <textarea
                  rows={3}
                  value={prodFeaturesText}
                  onChange={(e) => setProdFeaturesText(e.target.value)}
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px] font-medium"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                  صور المنتج (أول صورة هي الرئيسية — اضغط على أي صورة لجعلها الرئيسية)
                </label>
                <div className="flex flex-wrap gap-2">
                  {(editingProduct.images || []).map((img, i) => (
                    <div
                      key={`${img.slice(0, 32)}-${i}`}
                      className={`relative h-20 w-20 overflow-hidden rounded-xl border-2 ${
                        i === 0 ? 'border-primary' : 'border-black/10'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (i === 0) return;
                          setEditingProduct((p) => {
                            if (!p) return p;
                            const list = [...(p.images || [])];
                            const [picked] = list.splice(i, 1);
                            return { ...p, images: [picked, ...list] };
                          });
                        }}
                        title={i === 0 ? 'الصورة الرئيسية' : 'اجعلها الرئيسية'}
                        className="h-full w-full"
                      >
                        <img src={img} alt="" className="h-full w-full object-cover" />
                      </button>
                      {i === 0 && (
                        <span className="absolute bottom-0 inset-x-0 bg-primary/90 text-center text-[9px] font-extrabold text-white">
                          رئيسية
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setEditingProduct((p) =>
                            p ? { ...p, images: (p.images || []).filter((_, idx) => idx !== i) } : p,
                          )
                        }
                        className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <input
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="أو الصق رابط صورة…"
                    dir="ltr"
                    className="flex-1 rounded-xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2 text-right text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newImageUrl.trim()) return;
                      setEditingProduct((p) =>
                        p ? { ...p, images: [...(p.images || []), newImageUrl.trim()] } : p,
                      );
                      setNewImageUrl('');
                    }}
                    className="rounded-xl bg-[#1a1818] px-3 py-2 text-[12px] font-bold text-white"
                  >
                    إضافة رابط
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-[12px] font-extrabold text-primary hover:bg-primary/10">
                    <Upload size={13} />
                    <span>رفع صور</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleProductImagesUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 rounded-2xl bg-primary py-3 text-[13px] font-extrabold text-white hover:bg-primary-hover"
                >
                  حفظ المنتج
                </button>
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="rounded-2xl border border-black/10 px-5 py-3 text-[13px] font-bold text-[#5B5150]"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Add/Edit Modal */}
      {editingCategory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingCategory(null);
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl md:p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-[#1a1818]">
                {editingCategory.id ? 'تعديل التصنيف' : 'تصنيف جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="grid h-9 w-9 place-items-center rounded-xl text-[#9C8A88] hover:bg-black/[0.04]"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="mt-4 space-y-3">
              {/* Category Image Picker */}
              <div className="rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3.5">
                <label className="mb-2 block text-[11.5px] font-bold text-[#5B5150]">صورة القسم</label>
                <div className="flex items-center gap-3">
                  <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white text-primary ring-1 ring-black/[0.08]">
                    <CategoryIcon category={editingCategory} size={22} />
                  </span>
                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-[11.5px] font-extrabold text-white">
                        <Upload size={13} />
                        <span>رفع صورة للقسم</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleCategoryImageUpload}
                          className="hidden"
                        />
                      </label>
                      {editingCategory.iconImage && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingCategory((c) => (c ? { ...c, iconImage: '' } : c))
                          }
                          className="rounded-xl border border-black/10 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5B5150]"
                        >
                          حذف الصورة
                        </button>
                      )}
                    </div>
                    <input
                      value={editingCategory.iconImage || ''}
                      onChange={(e) =>
                        setEditingCategory((c) => (c ? { ...c, iconImage: e.target.value } : c))
                      }
                      placeholder="أو الصق رابط صورة القسم..."
                      dir="ltr"
                      className="w-full rounded-xl border border-black/[0.08] bg-white px-3 py-1.5 text-right text-[12px]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">اسم التصنيف</label>
                <input
                  required
                  value={editingCategory.label || ''}
                  onChange={(e) =>
                    setEditingCategory((c) => (c ? { ...c, label: e.target.value } : c))
                  }
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">وصف مختصر</label>
                <input
                  value={editingCategory.blurb || ''}
                  onChange={(e) =>
                    setEditingCategory((c) => (c ? { ...c, blurb: e.target.value } : c))
                  }
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                  يتبع قسم رئيسي (اتركه فارغًا للقسم الرئيسي)
                </label>
                <select
                  value={editingCategory.parent || ''}
                  onChange={(e) =>
                    setEditingCategory((c) => (c ? { ...c, parent: e.target.value } : c))
                  }
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px]"
                >
                  <option value="">— قسم رئيسي —</option>
                  {topCategories
                    .filter((tc) => tc.key !== editingCategory.key)
                    .map((tc) => (
                      <option key={tc.key} value={tc.key}>
                        {tc.label}
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">الأيقونة الاحتياطية</label>
                  <select
                    value={editingCategory.icon || 'other'}
                    onChange={(e) =>
                      setEditingCategory((c) => (c ? { ...c, icon: e.target.value } : c))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px]"
                  >
                    <option value="headphones">سماعات</option>
                    <option value="amps">أمبليفاير</option>
                    <option value="accessories">ملحقات وكابلات</option>
                    <option value="other">عام</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">الترتيب</label>
                  <input
                    type="number"
                    value={editingCategory.order || 1}
                    onChange={(e) =>
                      setEditingCategory((c) => (c ? { ...c, order: Number(e.target.value) } : c))
                    }
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-[13px]"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="flex-1 rounded-2xl bg-primary py-3 text-[13px] font-extrabold text-white"
                >
                  حفظ التصنيف
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCategory(null)}
                  className="rounded-2xl border border-black/10 px-5 py-3 text-[13px] font-bold text-[#5B5150]"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
