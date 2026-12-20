import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Ban,
  Check,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  GripVertical,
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
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { NewYearOffersAdminPanel, PaymentMethodsAdminPanel, ProductTrashBinPanel } from './LocalAdminPanels';
import { Link } from '../context/RouterContext';
import { getStoreUrl } from '../../shared/appConfig';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  getRootCategories,
  useStore,
} from '../context/StoreContext';
import {
  CategoryIcon,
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
  Order,
  OrderStatus,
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

const SAFE_RECEIPT_DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

function sanitizeReceiptImageUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (SAFE_RECEIPT_DATA_URL_RE.test(val)) return val;
  if (val.startsWith('//')) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

function getReceiptExt(url: string): string {
  const dataMatch = url.match(/^data:image\/(png|jpe?g|webp|gif);base64,/i);
  if (dataMatch) {
    const sub = dataMatch[1].toLowerCase();
    return sub === 'jpeg' ? 'jpg' : sub;
  }
  const pathMatch = url.split('?')[0].match(/\.(png|jpe?g|webp|gif)$/i);
  if (pathMatch) {
    const sub = pathMatch[1].toLowerCase();
    return sub === 'jpeg' ? 'jpg' : sub;
  }
  return 'jpg';
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const mimeMatch = header.match(/data:(image\/[a-z0-9.+-]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

async function downloadReceiptImage(rawUrl: string, orderNo: string): Promise<boolean> {
  const safeUrl = sanitizeReceiptImageUrl(rawUrl);
  if (!safeUrl) return false;
  const safeName = `receipt-${String(orderNo || 'order').replace(/[^a-zA-Z0-9_-]/g, '')}.${getReceiptExt(safeUrl)}`;

  const triggerDownload = (href: string, revokeLater = false) => {
    const link = document.createElement('a');
    link.href = href;
    link.download = safeName;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revokeLater) {
      setTimeout(() => URL.revokeObjectURL(href), 1500);
    }
  };

  if (safeUrl.startsWith('data:')) {
    const blob = dataUrlToBlob(safeUrl);
    if (!blob) return false;
    const objUrl = URL.createObjectURL(blob);
    triggerDownload(objUrl, true);
    return true;
  }

  try {
    const resp = await fetch(safeUrl, { mode: 'cors' });
    if (resp.ok) {
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      triggerDownload(objUrl, true);
      return true;
    }
  } catch {
    // Fallback to direct anchor download if cross-origin prevents fetch
  }
  const link = document.createElement('a');
  link.href = safeUrl;
  link.download = safeName;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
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
  | 'trash'
  | 'categories'
  | 'orders'
  | 'home-offers'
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

// Scoped Crimson / Oxblood Red & White Glassmorphism style tokens (strictly local to AdminPage)
const GLASS_SHELL_BG =
  'relative min-h-dvh overflow-x-hidden bg-[#0f0407] bg-[radial-gradient(ellipse_at_top_right,rgba(128,0,32,0.45),transparent_58%),radial-gradient(ellipse_at_bottom_left,rgba(69,10,10,0.92),#0f0407_65%),linear-gradient(155deg,#0f0407_0%,#1c070c_50%,#450a0a_100%)] text-white';
const GLASS_CARD =
  'glass-card rounded-2xl border border-white/20 bg-white/10 backdrop-blur-xl shadow-[0_20px_50px_-20px_rgba(0,0,0,0.75)] transition-all duration-300';
const GLASS_CARD_HOVER = `${GLASS_CARD} hover:-translate-y-1 hover:border-white/30 hover:bg-white/[0.14]`;
const GLASS_SUBCARD =
  'glass-card rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md transition-all duration-300';
const GLASS_INPUT =
  'w-full rounded-2xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-[13px] font-medium text-white placeholder:text-white/50 transition focus:border-[#dc2626] focus:bg-white/15 focus:outline-none';
const GLASS_INPUT_COMPACT =
  'rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[12px] font-medium text-white placeholder:text-white/50 transition focus:border-[#dc2626] focus:bg-white/15 focus:outline-none';
const GLASS_SELECT =
  'rounded-2xl border border-white/20 bg-white/10 px-3 py-2.5 text-[12.5px] font-bold text-white transition focus:border-[#dc2626] focus:bg-white/15 focus:outline-none [&>option]:bg-[#1c070c] [&>option]:text-white';
const GLASS_SELECT_COMPACT =
  'rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11.5px] font-bold text-white transition focus:border-[#dc2626] focus:outline-none [&>option]:bg-[#1c070c] [&>option]:text-white';
const GLASS_BTN_CRIMSON =
  'inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#800020] to-[#b91c1c] font-extrabold text-white shadow-lg shadow-red-950/50 transition-all duration-300 hover:from-[#991b1b] hover:to-[#dc2626] disabled:opacity-50';
const GLASS_BTN_SKY = GLASS_BTN_CRIMSON;
const GLASS_BTN_EMERALD = GLASS_BTN_CRIMSON;
const GLASS_BTN_GHOST =
  'inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/20 bg-white/10 font-bold text-white/85 transition hover:border-white/35 hover:bg-white/15 hover:text-white';

function AdminAmbientGlow() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className="absolute -top-36 right-1/4 h-[28rem] w-[28rem] rounded-full bg-[#800020]/35 blur-3xl" />
      <div className="absolute bottom-0 left-1/5 h-[24rem] w-[24rem] rounded-full bg-[#dc2626]/15 blur-3xl" />
    </div>
  );
}

function AdminOrderStatusBadge({ status }: { status: OrderStatus }) {
  const styles: Record<OrderStatus, string> = {
    pending: 'border-red-400/35 bg-[#800020]/45 text-white',
    new: 'border-red-400/35 bg-[#800020]/45 text-white',
    preparing: 'border-amber-300/35 bg-amber-500/20 text-amber-100',
    shipped: 'border-white/30 bg-white/15 text-white',
    done: 'border-emerald-300/35 bg-emerald-500/20 text-emerald-100',
    cancelled: 'border-white/15 bg-white/10 text-white/60',
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-extrabold ${
        styles[status] || styles.new
      }`}
    >
      {ORDER_STATUS_LABELS[status] || status}
    </span>
  );
}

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
              className={active ? 'fill-amber-400 text-amber-400' : 'text-white/20 hover:text-white/40'}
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
    downloadCloudBackup,
    cachedCatalogBackupInfo,
    notify,
  } = useStore();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [downloadingCache, setDownloadingCache] = useState(false);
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
      <div dir="rtl" className={`${GLASS_SHELL_BG} flex items-center justify-center px-4 py-10`}>
        <AdminAmbientGlow />
        <div className={`relative z-10 w-full max-w-sm p-8 text-center ${GLASS_CARD}`}>
          <StoreLogo
            logo={settings.logo}
            alt={settings.storeName}
            className="mx-auto h-14 w-14"
            iconSize={24}
            iconClassName="bg-gradient-to-br from-[#800020] to-[#dc2626] text-white shadow-lg shadow-red-950/60"
          />
          <p className="mt-4 text-[13px] font-bold text-white/75">جارٍ التحقق من حالة السحابة ولوحة التحكم...</p>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className={`${GLASS_SHELL_BG} flex items-center justify-center px-4 py-10`}>
      <AdminAmbientGlow />
      <div className={`relative z-10 w-full max-w-md p-6 md:p-8 ${GLASS_CARD}`}>
        <div className="flex flex-col items-center text-center">
          <StoreLogo
            logo={settings.logo}
            alt={settings.storeName}
            className="h-14 w-14"
            iconSize={24}
            iconClassName="bg-gradient-to-br from-[#800020] to-[#dc2626] text-white shadow-lg shadow-red-950/60"
          />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#800020]/50 px-3 py-1 text-[11px] font-extrabold text-white">
            <Lock size={12} />
            <span>Appwrite Cloud Auth · دخول الإدارة المصرح بها فقط</span>
          </span>
          <h1 className="font-display mt-3 text-xl font-extrabold text-white">
            تسجيل دخول لوحة التحكم
          </h1>
          <p className="mt-1 text-[12.5px] font-medium text-white/75">
            أدخل البريد الإلكتروني أو اسم المستخدم وكلمة المرور للدخول إلى لوحة التحكم عبر Appwrite Cloud.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-[12.5px] font-bold text-rose-200"
          >
            <p>{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label className="mb-1.5 block text-[11.5px] font-bold text-white/75">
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
              className={`${GLASS_INPUT} py-3 text-right text-[13.5px]`}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[11.5px] font-bold text-white/75">كلمة المرور</label>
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
              className={`${GLASS_INPUT} py-3 text-right text-[13.5px]`}
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className={`h-12 w-full text-[13.5px] ${GLASS_BTN_SKY}`}
          >
            <KeyRound size={16} />
            <span>{busy ? 'جارٍ التحقق عبر Appwrite Cloud...' : 'دخول الإدارة'}</span>
          </button>
        </form>

        {cachedCatalogBackupInfo.productsCount > 0 && (
          <div className="mt-5 rounded-2xl border border-amber-300/25 bg-amber-500/10 p-4 text-right">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-extrabold text-amber-100">
                نسخة الطوارئ من كاش المتصفح
              </span>
              <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                {cachedCatalogBackupInfo.productsCount} منتج · {cachedCatalogBackupInfo.categoriesCount} قسم
              </span>
            </div>
            <p className="mt-1 text-[11px] font-medium leading-relaxed text-white/75">
              يمكنك تنزيل نسخة JSON كاملة بالمنتجات والأقسام المحفوظة في كاش هذا المتصفح فورًا دون الحاجة لاتصال Appwrite.
            </p>
            <button
              type="button"
              disabled={downloadingCache}
              onClick={async () => {
                setDownloadingCache(true);
                try {
                  await downloadCloudBackup();
                } finally {
                  setDownloadingCache(false);
                }
              }}
              className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/15 px-3 text-[12.5px] font-extrabold text-white transition hover:bg-white/25 disabled:opacity-50"
            >
              <Download size={15} />
              <span>
                {downloadingCache
                  ? 'جارٍ تجهيز الملف...'
                  : `تنزيل نسخة الكاش الآن (${cachedCatalogBackupInfo.productsCount} منتج)`}
              </span>
            </button>
          </div>
        )}

        <div className="mt-5 text-center">
          <a
            href={getStoreUrl()}
            className="inline-flex items-center gap-1.5 text-[12px] font-bold text-white/75 transition hover:text-white"
          >
            <ArrowRight size={14} />
            <span>العودة إلى واجهة المتجر</span>
          </a>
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
    trashedProducts,
    toggleProductOutOfStock,
    saveProductsOrder,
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
    cachedCatalogBackupInfo,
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
  const [importingJsonBackup, setImportingJsonBackup] = useState(false);
  const jsonBackupFileRef = useRef<HTMLInputElement | null>(null);
  const [restoreBusyId, setRestoreBusyId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [appwriteStatus, setAppwriteStatus] = useState<AppwriteServerStatus | null>(null);
  const [appwriteBackups, setAppwriteBackups] = useState<AppwriteBackupMeta[]>([]);
  const [appwriteStatusError, setAppwriteStatusError] = useState<string | null>(null);
  const [appwriteBusyAction, setAppwriteBusyAction] = useState<string | null>(null);
  const [appwriteActionMsg, setAppwriteActionMsg] = useState<string | null>(null);
  const [confirmAppwriteRestoreId, setConfirmAppwriteRestoreId] = useState<string | null>(null);

  // Product editor & reorder state
  const [prodSearch, setProdSearch] = useState('');
  const [prodCatFilter, setProdCatFilter] = useState('all');
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [prodFeaturesText, setProdFeaturesText] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadingProductImages, setUploadingProductImages] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
    currentName?: string;
  } | null>(null);
  const [uploadFeedback, setUploadFeedback] = useState<{
    uploaded: number;
    failed: Array<{ name: string; reason: string }>;
  } | null>(null);
  const [brokenImageIds, setBrokenImageIds] = useState<Record<string, boolean>>({});
  const [quickUploadingProductId, setQuickUploadingProductId] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [orderedProductsDraft, setOrderedProductsDraft] = useState<Product[]>(() => products);
  const [orderDirty, setOrderDirty] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [draggedProdId, setDraggedProdId] = useState<string | null>(null);
  const [dragOverProdId, setDragOverProdId] = useState<string | null>(null);
  const touchDraggedIdRef = useRef<string | null>(null);

  // Category editor state
  const [editingCategory, setEditingCategory] = useState<Partial<Category> | null>(null);
  const [uploadingCategoryImage, setUploadingCategoryImage] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);

  // Order filter & cancel/delete confirmation state
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [receiptPreviewOrder, setReceiptPreviewOrder] = useState<Order | null>(null);
  const [receiptZoom, setReceiptZoom] = useState(1);
  const [receiptOpenUrl, setReceiptOpenUrl] = useState('');

  useEffect(() => {
    if (!receiptPreviewOrder?.paymentProof) {
      setReceiptOpenUrl('');
      setReceiptZoom(1);
      return;
    }
    const safe = sanitizeReceiptImageUrl(receiptPreviewOrder.paymentProof);
    if (!safe) {
      setReceiptOpenUrl('');
      return;
    }
    if (safe.startsWith('data:')) {
      const blob = dataUrlToBlob(safe);
      if (!blob) {
        setReceiptOpenUrl('');
        return;
      }
      const objUrl = URL.createObjectURL(blob);
      setReceiptOpenUrl(objUrl);
      return () => URL.revokeObjectURL(objUrl);
    }
    setReceiptOpenUrl(safe);
    return undefined;
  }, [receiptPreviewOrder]);

  useEffect(() => {
    if (!receiptPreviewOrder) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setReceiptPreviewOrder(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [receiptPreviewOrder]);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [orderActionBusyId, setOrderActionBusyId] = useState<string | null>(null);

  // Dirty-section guards so background settings sync never overwrites unsaved edits in another tab
  const dirtySectionsRef = useRef({
    content: false,
    delivery: false,
    support: false,
    offers: false,
  });
  const [uploadingBrandingImage, setUploadingBrandingImage] = useState(false);
  const [savingContent, setSavingContent] = useState(false);
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [savingSupport, setSavingSupport] = useState(false);

  // Content & Background Images form state
  const [contentForm, setContentFormState] = useState({ ...settings });
  const setContentForm: React.Dispatch<React.SetStateAction<typeof settings>> = useCallback((u) => {
    dirtySectionsRef.current.content = true;
    setContentFormState(u);
  }, []);

  // Payments, Delivery & Social Links draft
  const [deliveryMethodsDraft, setDeliveryMethodsDraftState] = useState<DeliveryMethod[]>(
    () => settings.deliveryMethods,
  );
  const setDeliveryMethodsDraft: React.Dispatch<React.SetStateAction<DeliveryMethod[]>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setDeliveryMethodsDraftState(u);
  }, []);
  const [whatsappDraft, setWhatsappDraftState] = useState(settings.whatsapp);
  const setWhatsappDraft: React.Dispatch<React.SetStateAction<string>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setWhatsappDraftState(u);
  }, []);
  const [whatsappMsgDraft, setWhatsappMsgDraftState] = useState(settings.whatsappMessage);
  const setWhatsappMsgDraft: React.Dispatch<React.SetStateAction<string>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setWhatsappMsgDraftState(u);
  }, []);
  const [whatsappBtnDraft, setWhatsappBtnDraftState] = useState(settings.whatsappButton);
  const setWhatsappBtnDraft: React.Dispatch<React.SetStateAction<boolean>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setWhatsappBtnDraftState(u);
  }, []);
  const [facebookUrlDraft, setFacebookUrlDraftState] = useState(settings.facebookUrl || '');
  const setFacebookUrlDraft: React.Dispatch<React.SetStateAction<string>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setFacebookUrlDraftState(u);
  }, []);
  const [facebookBtnDraft, setFacebookBtnDraftState] = useState(settings.facebookButton ?? true);
  const setFacebookBtnDraft: React.Dispatch<React.SetStateAction<boolean>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setFacebookBtnDraftState(u);
  }, []);
  const [freeFromDraft, setFreeFromDraftState] = useState(settings.freeFrom);
  const setFreeFromDraft: React.Dispatch<React.SetStateAction<number>> = useCallback((u) => {
    dirtySectionsRef.current.delivery = true;
    setFreeFromDraftState(u);
  }, []);

  // Support & Customer Service draft
  const [supportMetaDraft, setSupportMetaDraftState] = useState({
    servicesTitle: settings.servicesTitle,
    servicesSubtitle: settings.servicesSubtitle,
    supportTitle: settings.supportTitle,
    supportSubtitle: settings.supportSubtitle,
    supportNote: settings.supportNote,
    phone: settings.phone,
  });
  const setSupportMetaDraft: React.Dispatch<
    React.SetStateAction<{
      servicesTitle: string;
      servicesSubtitle: string;
      supportTitle: string;
      supportSubtitle: string;
      supportNote: string;
      phone: string;
    }>
  > = useCallback((u) => {
    dirtySectionsRef.current.support = true;
    setSupportMetaDraftState(u);
  }, []);
  const [servicesDraft, setServicesDraftState] = useState<ServiceItem[]>(() => settings.services);
  const setServicesDraft: React.Dispatch<React.SetStateAction<ServiceItem[]>> = useCallback((u) => {
    dirtySectionsRef.current.support = true;
    setServicesDraftState(u);
  }, []);
  const [phonesDraft, setPhonesDraftState] = useState<SupportPhone[]>(() => settings.supportPhones);
  const setPhonesDraft: React.Dispatch<React.SetStateAction<SupportPhone[]>> = useCallback((u) => {
    dirtySectionsRef.current.support = true;
    setPhonesDraftState(u);
  }, []);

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

  const [promoOffersDraft, setPromoOffersDraftState] = useState<PromoOfferSlide[]>(() =>
    buildInitialOffers(settings),
  );
  const setPromoOffersDraft: React.Dispatch<React.SetStateAction<PromoOfferSlide[]>> = useCallback((u) => {
    dirtySectionsRef.current.offers = true;
    setPromoOffersDraftState(u);
  }, []);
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

  // Sync clean (unsaved-free) drafts whenever settings refresh from Appwrite Cloud
  useEffect(() => {
    if (!dirtySectionsRef.current.content) {
      setContentFormState({ ...settings });
    }
    if (!dirtySectionsRef.current.delivery) {
      setDeliveryMethodsDraftState(settings.deliveryMethods || []);
      setWhatsappDraftState(settings.whatsapp || '');
      setWhatsappMsgDraftState(settings.whatsappMessage || '');
      setWhatsappBtnDraftState(Boolean(settings.whatsappButton));
      setFacebookUrlDraftState(settings.facebookUrl || '');
      setFacebookBtnDraftState(settings.facebookButton !== false);
      setFreeFromDraftState(Number(settings.freeFrom) || 0);
    }
    if (!dirtySectionsRef.current.support) {
      setSupportMetaDraftState({
        servicesTitle: settings.servicesTitle || '',
        servicesSubtitle: settings.servicesSubtitle || '',
        supportTitle: settings.supportTitle || '',
        supportSubtitle: settings.supportSubtitle || '',
        supportNote: settings.supportNote || '',
        phone: settings.phone || '',
      });
      setServicesDraftState(settings.services || []);
      setPhonesDraftState(settings.supportPhones || []);
    }
    if (!dirtySectionsRef.current.offers) {
      const syncedOffers = buildInitialOffers(settings);
      setPromoOffersDraftState(syncedOffers);
      setSelectedOfferId((prev) =>
        prev && syncedOffers.some((o) => o.id === prev) ? prev : syncedOffers[0]?.id || null,
      );
    }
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
      { key: 'home-offers', label: 'إدارة الصفحة الرئيسية والعروض', icon: Sparkles },
      { key: 'products', label: 'المنتجات', icon: ShoppingBag },
      {
        key: 'trash',
        label: trashedProducts.length > 0 ? `سلة محذوفات المنتجات (${trashedProducts.length})` : 'سلة محذوفات المنتجات',
        icon: Trash2,
      },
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
  }, [isOwner, trashedProducts.length]);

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
    const activeOrdersPct = orders.length ? Math.round((activeOrders.length / orders.length) * 100) : 0;
    const completedOrdersPct = orders.length ? Math.round((statusCounts.done / orders.length) * 100) : 0;
    const discountedProductsCount = products.filter(
      (p) => p.oldPrice && Number(p.oldPrice) > Number(p.price),
    ).length;
    const discountedPct = products.length
      ? Math.round((discountedProductsCount / products.length) * 100)
      : 0;
    const uniqueCustomersCount = new Set(
      orders.map((o) => (o.customer?.phone || o.customer?.name || '').trim()).filter(Boolean),
    ).size;
    const rootCategoriesCount = getRootCategories(categories).length;
    const topRatedProducts = [...products]
      .sort(
        (a, b) =>
          Number(b.ownerRating || b.rating || 0) - Number(a.ownerRating || a.rating || 0),
      )
      .slice(0, 5);
    return {
      totalRevenue,
      pendingCount,
      avgOrder,
      statusCounts,
      activeOrdersPct,
      completedOrdersPct,
      discountedProductsCount,
      discountedPct,
      uniqueCustomersCount,
      rootCategoriesCount,
      topRatedProducts,
    };
  }, [orders, products, categories]);

  // Keep draft order synced with live products when there are no unsaved reorder edits
  useEffect(() => {
    if (!orderDirty) {
      setOrderedProductsDraft(products);
    }
  }, [products, orderDirty]);

  const moveProductById = useCallback((sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setOrderedProductsDraft((prev) => {
      const fromIndex = prev.findIndex((p) => p.id === sourceId);
      const toIndex = prev.findIndex((p) => p.id === targetId);
      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setOrderDirty(true);
  }, []);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return orderedProductsDraft.filter((p) => {
      if (prodCatFilter !== 'all' && p.category !== prodCatFilter) return false;
      if (!q) return true;
      return `${p.name} ${p.sku} ${p.desc}`.toLowerCase().includes(q);
    });
  }, [orderedProductsDraft, prodSearch, prodCatFilter]);

  const stepProductOrder = useCallback(
    (productId: string, delta: -1 | 1) => {
      const currentFilteredIdx = filteredProducts.findIndex((p) => p.id === productId);
      const targetFilteredIdx = currentFilteredIdx + delta;
      if (
        currentFilteredIdx === -1 ||
        targetFilteredIdx < 0 ||
        targetFilteredIdx >= filteredProducts.length
      ) {
        return;
      }
      const targetId = filteredProducts[targetFilteredIdx].id;
      moveProductById(productId, targetId);
    },
    [filteredProducts, moveProductById],
  );

  const handleSaveProductsOrder = async () => {
    if (!orderDirty || savingOrder) return;
    setSavingOrder(true);
    try {
      await saveProductsOrder(orderedProductsDraft);
      setOrderDirty(false);
      notify('تم حفظ ترتيب المنتجات ومزامنته مع المتجر بنجاح');
    } catch (err) {
      notify(formatAppwriteUiError(err, 'تعذّر حفظ ترتيب المنتجات'));
    } finally {
      setSavingOrder(false);
    }
  };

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
    setUploadProgress(null);
    setUploadFeedback(null);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct({
      ...p,
      images: p.images?.length ? p.images : p.image ? [p.image] : [],
      ownerRating: p.ownerRating ?? 0,
    });
    setProdFeaturesText((p.features || []).join('\n'));
    setNewImageUrl('');
    setUploadProgress(null);
    setUploadFeedback(null);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingProductImages) {
      notify('انتظر حتى يكتمل رفع الصور أولًا قبل حفظ المنتج');
      return;
    }
    if (savingProduct) return;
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
    const rawOld =
      editingProduct.oldPrice !== null &&
      editingProduct.oldPrice !== undefined &&
      String(editingProduct.oldPrice).trim() !== ''
        ? Number(editingProduct.oldPrice)
        : NaN;
    const saved: Product = {
      id: editingProduct.id || sku,
      sku,
      name: editingProduct.name.trim(),
      category: editingProduct.category || 'headphones',
      price,
      oldPrice: Number.isFinite(rawOld) && rawOld > price ? rawOld : null,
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
      sortOrder: editingProduct.sortOrder,
      outOfStock: Boolean(editingProduct.outOfStock),
    };
    setSavingProduct(true);
    try {
      await upsertProduct(saved);
      setEditingProduct(null);
      notify('تم حفظ ونشر المنتج في المتجر بنجاح');
    } catch (err) {
      notify(formatAppwriteUiError(err, 'تعذّر حفظ ونشر المنتج'));
    } finally {
      setSavingProduct(false);
    }
  };

  const handleProductImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !editingProduct) return;
    const targetProductId = String(editingProduct.id || editingProduct.sku || '').trim() || undefined;
    setUploadingProductImages(true);
    setUploadFeedback(null);
    setUploadProgress({ done: 0, total: files.length, currentName: files[0]?.name });

    const succeeded: Array<Awaited<ReturnType<typeof uploadImageForCloudStore>>> = [];
    const failed: Array<{ name: string; reason: string }> = [];

    try {
      for (let idx = 0; idx < files.length; idx += 1) {
        const f = files[idx];
        setUploadProgress({ done: idx, total: files.length, currentName: f.name });
        try {
          const uploaded = await uploadImageForCloudStore(f, 'products', {
            maxWidth: 900,
            quality: 0.78,
            productId: targetProductId,
            authHeaderProvider: getAdminAuthHeader,
          });
          succeeded.push(uploaded);
          setEditingProduct((prev) =>
            prev
              ? {
                  ...prev,
                  images: [...(prev.images || []), uploaded.url],
                  ...(targetProductId && !prev.id ? {} : {}),
                }
              : prev,
          );
          if (targetProductId) {
            setBrokenImageIds((prev) => {
              if (!prev[targetProductId]) return prev;
              const next = { ...prev };
              delete next[targetProductId];
              return next;
            });
          }
        } catch (err) {
          failed.push({
            name: f.name,
            reason: err instanceof Error ? err.message : 'تعذّر قراءة أو رفع ملف الصورة',
          });
        }
        setUploadProgress({ done: idx + 1, total: files.length, currentName: f.name });
      }

      setUploadFeedback({ uploaded: succeeded.length, failed });

      if (succeeded.length > 0 && failed.length === 0) {
        const primarySource = succeeded[0]?.source;
        notify(
          primarySource === 'appwrite-storage'
            ? `تم رفع ${succeeded.length} صورة إلى Appwrite Storage بنجاح`
            : primarySource === 'public-local'
              ? `تم حفظ ${succeeded.length} صورة مباشرة داخل public/store-images`
              : `تمت إضافة ${succeeded.length} صورة للمنتج`,
        );
      } else if (succeeded.length > 0 && failed.length > 0) {
        notify(`تم رفع ${succeeded.length} صورة، وفشل ${failed.length} صورة: ${failed[0].reason}`);
      } else if (failed.length > 0) {
        notify(failed[0].reason);
      }
    } finally {
      setUploadingProductImages(false);
    }
  };

  const handleReplaceProductImage = async (
    slotIndex: number,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingProduct || uploadingProductImages) return;
    const targetProductId = String(editingProduct.id || editingProduct.sku || '').trim() || undefined;
    setUploadingProductImages(true);
    setUploadFeedback(null);
    setUploadProgress({ done: 0, total: 1, currentName: file.name });
    try {
      const uploaded = await uploadImageForCloudStore(file, 'products', {
        maxWidth: 900,
        quality: 0.78,
        productId: targetProductId,
        authHeaderProvider: getAdminAuthHeader,
      });
      setEditingProduct((prev) => {
        if (!prev) return prev;
        const nextList = [...(prev.images || [])];
        nextList[slotIndex] = uploaded.url;
        return { ...prev, images: nextList, image: nextList[0] || '' };
      });
      if (targetProductId) {
        setBrokenImageIds((prev) => {
          if (!prev[targetProductId]) return prev;
          const next = { ...prev };
          delete next[targetProductId];
          return next;
        });
      }
      setUploadProgress({ done: 1, total: 1, currentName: file.name });
      setUploadFeedback({ uploaded: 1, failed: [] });
      notify('تم استبدال الصورة بنجاح — اضغط «حفظ ونشر المنتج» لتأكيد التعديل');
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'تعذّر استبدال الصورة';
      setUploadFeedback({ uploaded: 0, failed: [{ name: file.name, reason }] });
      notify(reason);
    } finally {
      setUploadingProductImages(false);
    }
  };

  const handleQuickProductImageUpload = async (
    product: Product,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const refId = product.id || product.sku;
    if (!file || quickUploadingProductId === refId) return;
    setQuickUploadingProductId(refId);
    try {
      const res = await uploadImageForCloudStore(file, 'products', {
        maxWidth: 900,
        quality: 0.78,
        productId: refId,
        authHeaderProvider: getAdminAuthHeader,
      });
      const dataUrl = res.url;
      const nextImages = [dataUrl, ...(product.images || []).filter((img) => img !== dataUrl)];
      await upsertProduct({
        ...product,
        image: dataUrl,
        images: nextImages,
      });
      setBrokenImageIds((prev) => {
        const next = { ...prev };
        delete next[refId];
        if (product.id) delete next[product.id];
        if (product.sku) delete next[product.sku];
        return next;
      });
      notify(
        res.source === 'appwrite-storage'
          ? `تم رفع صورة "${product.name}" إلى Appwrite Storage ونشرها بنجاح`
          : `تم تحديث صورة "${product.name}" ونشرها في المتجر بنجاح`,
      );
    } catch (err) {
      notify(formatAppwriteUiError(err, 'تعذّر تحديث صورة المنتج'));
    } finally {
      setQuickUploadingProductId(null);
    }
  };

  const handleCategoryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingCategory || uploadingCategoryImage) return;
    setUploadingCategoryImage(true);
    try {
      const res = await uploadImageForCloudStore(file, 'categories', {
        maxWidth: 600,
        quality: 0.8,
        productId: editingCategory.id || editingCategory.key,
        authHeaderProvider: getAdminAuthHeader,
      });
      setEditingCategory((prev) => (prev ? { ...prev, iconImage: res.url } : prev));
      notify(
        res.source === 'public-local'
          ? 'تم حفظ صورة القسم مباشرة داخل public/store-images'
          : res.source === 'appwrite-storage'
            ? 'تم رفع صورة القسم إلى Appwrite Storage'
            : 'تم تجهيز صورة القسم',
      );
    } catch (err) {
      notify(err instanceof Error && err.message ? err.message : 'تعذّر رفع صورة القسم');
    } finally {
      setUploadingCategoryImage(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingCategoryImage) {
      notify('انتظر حتى يكتمل رفع صورة التصنيف أولًا');
      return;
    }
    if (savingCategory) return;
    if (!editingCategory?.label?.trim()) {
      notify('اكتب اسم التصنيف');
      return;
    }
    const key = (editingCategory.key || '').trim() || `cat-${Date.now().toString(36).slice(-5)}`;
    setSavingCategory(true);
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
    } finally {
      setSavingCategory(false);
    }
  };

  const handleHeroOrLogoUpload = async (
    field: 'heroImage' | 'logo',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploadingBrandingImage) return;
    setUploadingBrandingImage(true);
    try {
      const maxWidth = field === 'heroImage' ? 1280 : 512;
      const res = await uploadImageForCloudStore(file, 'branding', {
        maxWidth,
        quality: 0.8,
        authHeaderProvider: getAdminAuthHeader,
      });
      setContentForm((prev) => ({ ...prev, [field]: res.url }));
      notify(
        field === 'heroImage'
          ? 'تم حفظ صورة الخلفية مباشرة — اضغط حفظ النصوص والصور'
          : 'تم حفظ الشعار مباشرة — اضغط حفظ النصوص والصور',
      );
    } catch (err) {
      notify(err instanceof Error && err.message ? err.message : 'تعذّر قراءة الصورة');
    } finally {
      setUploadingBrandingImage(false);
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
    <div dir="rtl" className={GLASS_SHELL_BG}>
      <AdminAmbientGlow />
      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-5 md:px-8 md:py-8">
        {/* Top Bar */}
        <header className={`flex flex-wrap items-center justify-between gap-4 p-4 md:px-6 ${GLASS_CARD}`}>
          <div className="flex items-center gap-3.5">
            <StoreLogo
              logo={settings.logo}
              alt={settings.storeName}
              className="h-11 w-11 ring-1 ring-white/25"
              iconSize={20}
              iconClassName="bg-gradient-to-br from-[#800020] to-[#dc2626] text-white shadow-lg shadow-red-950/50"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[18px] font-extrabold leading-none text-white">
                  لوحة التحكم المتكاملة
                </h1>
                <span className="rounded-full border border-white/25 bg-[#800020]/60 px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  {isOwner ? 'المالك' : 'مدير'}
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] font-medium text-white/75">
                {settings.storeName} · مسجّل كـ{' '}
                <span dir="ltr" className="font-bold text-white">
                  {adminSession.email || adminSession.username}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={getStoreUrl()}
              className={`h-10 px-4 text-[12px] whitespace-nowrap shrink-0 ${GLASS_BTN_GHOST}`}
            >
              عرض المتجر
            </a>
            <button
              type="button"
              onClick={logoutAdmin}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl border border-[#dc2626]/40 bg-[#800020]/45 px-4 text-[12px] font-bold text-white transition hover:border-white/40 hover:bg-[#b91c1c]"
            >
              <LogOut size={14} />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </header>

        {/* Navigation Tabs */}
        <nav className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl px-4 py-2.5 text-[12.5px] font-bold transition-all duration-200 ${
                  active
                    ? 'border border-white/25 bg-gradient-to-r from-[#800020] to-[#b91c1c] text-white shadow-lg shadow-red-950/50'
                    : 'border border-white/20 bg-white/10 text-white/75 backdrop-blur-md hover:border-white/35 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab Content */}
        <div className="mt-5">
          {/* 1. COMPREHENSIVE DASHBOARD */}
          {tab === 'dashboard' && (
            <div className="space-y-5">
              {/* 4-Column Responsive KPI Stats Grid */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {/* Total Sales */}
                <div className={`relative overflow-hidden bg-gradient-to-br from-[#800020]/35 via-white/10 to-[#450a0a]/45 p-5 ${GLASS_CARD_HOVER}`}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/25 bg-[#800020]/50 text-white">
                      <Wallet size={20} />
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                      <TrendingUp size={12} />
                      <span>{dashboardStats.activeOrdersPct}% فعّال</span>
                    </span>
                  </div>
                  <p className="mt-4 text-[12px] font-bold text-white/75">إجمالي المبيعات</p>
                  <p className="font-display mt-1 text-2xl font-extrabold text-white tabular-nums">
                    {money(dashboardStats.totalRevenue)}
                  </p>
                  <p className="mt-1.5 text-[11px] font-medium text-white/70 tabular-nums">
                    متوسط الطلب: <span className="font-bold text-white">{money(dashboardStats.avgOrder)}</span>
                  </p>
                </div>

                {/* Total Orders */}
                <div className={`relative overflow-hidden bg-gradient-to-br from-[#991b1b]/30 via-white/10 to-[#450a0a]/45 p-5 ${GLASS_CARD_HOVER}`}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/25 bg-[#991b1b]/50 text-white">
                      <Package size={20} />
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                      <span>{dashboardStats.completedOrdersPct}% مكتمل</span>
                    </span>
                  </div>
                  <p className="mt-4 text-[12px] font-bold text-white/75">إجمالي الطلبات</p>
                  <p className="font-display mt-1 text-2xl font-extrabold text-white tabular-nums">
                    {orders.length}
                  </p>
                  <p className="mt-1.5 text-[11px] font-medium text-white/70 tabular-nums">
                    قيد التنفيذ: <span className="font-bold text-red-200">{dashboardStats.pendingCount}</span> طلب
                  </p>
                </div>

                {/* Active Products */}
                <div className={`relative overflow-hidden bg-gradient-to-br from-[#800020]/35 via-white/10 to-[#450a0a]/45 p-5 ${GLASS_CARD_HOVER}`}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/25 bg-[#800020]/50 text-white">
                      <ShoppingBag size={20} />
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                      <span>{dashboardStats.discountedPct}% عروض</span>
                    </span>
                  </div>
                  <p className="mt-4 text-[12px] font-bold text-white/75">المنتجات النشطة</p>
                  <p className="font-display mt-1 text-2xl font-extrabold text-white tabular-nums">
                    {products.length}
                  </p>
                  <p className="mt-1.5 text-[11px] font-medium text-white/70 tabular-nums">
                    بخصم نشط: <span className="font-bold text-white">{dashboardStats.discountedProductsCount}</span> منتج
                  </p>
                </div>

                {/* Categories / Customers */}
                <div className={`relative overflow-hidden bg-gradient-to-br from-[#991b1b]/30 via-white/10 to-[#450a0a]/45 p-5 ${GLASS_CARD_HOVER}`}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/25 bg-[#991b1b]/50 text-white">
                      <Users size={20} />
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                      <span>{dashboardStats.rootCategoriesCount} رئيسي</span>
                    </span>
                  </div>
                  <p className="mt-4 text-[12px] font-bold text-white/75">التصنيفات والعملاء</p>
                  <p className="font-display mt-1 text-2xl font-extrabold text-white tabular-nums">
                    {categories.length}{' '}
                    <span className="text-[13px] font-bold text-white/75">
                      / {dashboardStats.uniqueCustomersCount} عميل
                    </span>
                  </p>
                  <p className="mt-1.5 text-[11px] font-medium text-white/70 tabular-nums">
                    المديرون: <span className="font-bold text-white">{managers.length + credentialManagers.length}</span>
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
                  className={`h-12 px-4 text-[12.5px] ${GLASS_BTN_CRIMSON}`}
                >
                  <Plus size={16} />
                  <span>إضافة منتج جديد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('categories')}
                  className={`flex h-12 items-center justify-center gap-2 px-4 text-[12.5px] font-bold text-white ${GLASS_CARD_HOVER}`}
                >
                  <LayoutGrid size={16} className="text-red-300" />
                  <span>صور وتصنيفات الأقسام</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('offers')}
                  className={`flex h-12 items-center justify-center gap-2 px-4 text-[12.5px] font-bold text-white ${GLASS_CARD_HOVER}`}
                >
                  <Megaphone size={16} className="text-red-300" />
                  <span>عروض البانر والخصومات</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('content')}
                  className={`flex h-12 items-center justify-center gap-2 px-4 text-[12.5px] font-bold text-white ${GLASS_CARD_HOVER}`}
                >
                  <ImageIcon size={16} className="text-red-300" />
                  <span>صور الخلفية والنصوص</span>
                </button>
              </div>

              {/* Order Status Breakdown + Top Rated */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className={`p-5 ${GLASS_CARD}`}>
                  <h2 className="font-display text-[15px] font-extrabold text-white">توزيع حالات الطلبات</h2>
                  <div className="mt-4 space-y-3.5">
                    {ORDER_STATUSES.map((st) => {
                      const count = dashboardStats.statusCounts[st];
                      const pct = orders.length ? Math.round((count / orders.length) * 100) : 0;
                      const barClass =
                        st === 'done'
                          ? 'bg-gradient-to-r from-white to-red-200'
                          : st === 'cancelled'
                            ? 'bg-white/30'
                            : st === 'preparing'
                              ? 'bg-gradient-to-r from-red-400 to-amber-300'
                              : 'bg-gradient-to-r from-[#800020] to-[#dc2626]';
                      return (
                        <div key={st} className="space-y-1.5">
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="font-bold text-white/75">{ORDER_STATUS_LABELS[st]}</span>
                            <span className="font-extrabold text-white tabular-nums">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-white/10">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className={`p-5 ${GLASS_CARD}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-[15px] font-extrabold text-white">
                      المنتجات الأعلى تقييمًا
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('products')}
                      className="text-[12px] font-bold text-red-200 transition hover:text-white hover:underline"
                    >
                      تقييم وتعديل المنتجات
                    </button>
                  </div>
                  <div className="mt-3 divide-y divide-white/15">
                    {dashboardStats.topRatedProducts.map((p) => (
                      <div key={p.id} className="flex items-center gap-3 py-2.5">
                        <ProductImage
                          src={p.image}
                          alt={p.name}
                          className="h-11 w-11 shrink-0 rounded-xl ring-1 ring-white/20"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-[13px] font-extrabold text-white">
                            {p.name}
                          </p>
                          <p className="text-[11px] font-bold text-white/85 tabular-nums">{money(p.price)}</p>
                        </div>
                        <div className="text-left">
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-[#800020]/50 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                            <Star size={11} className="fill-amber-300 text-amber-300" />
                            {Number(p.ownerRating || p.rating || 0).toFixed(1)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Recent Orders */}
              <div className={`p-5 ${GLASS_CARD}`}>
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-[15px] font-extrabold text-white">أحدث الطلبات</h2>
                  <button
                    type="button"
                    onClick={() => setTab('orders')}
                    className="text-[12px] font-bold text-red-200 transition hover:text-white hover:underline"
                  >
                    عرض وإدارة كل الطلبات
                  </button>
                </div>
                {orders.length === 0 ? (
                  <p className="mt-4 text-[12.5px] font-medium text-white/75">
                    لم يتم تسجيل طلبات بعد. عند إتمام أي طلب سيظهر هنا فورًا.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-white/15">
                    {orders.slice(0, 6).map((o) => (
                      <div key={o.id} className="space-y-2 rounded-xl px-2 py-3 text-[12.5px] transition hover:bg-white/[0.05]">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <span className="font-display font-extrabold text-white tabular-nums" dir="ltr">
                              {o.orderNo}
                            </span>
                            <span className="text-white/30">·</span>
                            <span className="font-bold text-white/85">{o.customer.name}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={o.status}
                              disabled={orderActionBusyId === o.id}
                              onChange={async (e) => {
                                const nextStatus = e.target.value as OrderStatus;
                                setOrderActionBusyId(o.id);
                                try {
                                  await updateOrder(o.id, { status: nextStatus });
                                  notify('تم تحديث حالة الطلب');
                                } catch (err) {
                                  notify(formatAppwriteUiError(err, 'تعذّر تحديث حالة الطلب'));
                                } finally {
                                  setOrderActionBusyId(null);
                                }
                              }}
                              className={GLASS_SELECT_COMPACT}
                            >
                              {ORDER_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {ORDER_STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>
                            <AdminOrderStatusBadge status={o.status} />
                            <span className="font-extrabold text-white tabular-nums">{money(o.total)}</span>
                            {o.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteOrderId(null);
                                  setConfirmCancelOrderId(confirmCancelOrderId === `dash-${o.id}` ? null : `dash-${o.id}`);
                                }}
                                title="إلغاء الطلب"
                                className="inline-flex items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300 transition hover:bg-amber-500/20"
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
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-300 transition hover:bg-rose-500/25 hover:text-white"
                              >
                                <Trash2 size={12} />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {confirmCancelOrderId === `dash-${o.id}` && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11.5px]">
                            <span className="font-bold text-amber-200">تأكيد إلغاء الطلب {o.orderNo}؟</span>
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
                                className="rounded-lg bg-amber-500 px-2.5 py-1 font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60"
                              >
                                نعم، إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelOrderId(null)}
                                className="rounded-lg px-2 py-1 font-bold text-white/70 hover:bg-white/10"
                              >
                                تراجع
                              </button>
                            </div>
                          </div>
                        )}

                        {isOwner && confirmDeleteOrderId === `dash-${o.id}` && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-[11.5px]">
                            <span className="font-bold text-rose-200">حذف الطلب {o.orderNo} نهائيًا من السجلات؟</span>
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
                                className="rounded-lg bg-rose-500 px-2.5 py-1 font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-60"
                              >
                                نعم، حذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderId(null)}
                                className="rounded-lg px-2 py-1 font-bold text-white/70 hover:bg-white/10"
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
              <div className={`p-5 ${GLASS_CARD}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-[15px] font-extrabold text-white">
                      المنتجات ({products.length})
                    </h2>
                    <p className="mt-0.5 text-[11.5px] font-medium text-white/75">
                      اسحب المنتجات من أيقونة الترتيب أو استخدم الأسهم لتغيير ترتيب ظهورها في المتجر ثم اضغط حفظ الترتيب
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!orderDirty || savingOrder}
                      onClick={handleSaveProductsOrder}
                      className={`h-10 px-4 text-[12.5px] ${
                        orderDirty
                          ? `${GLASS_BTN_CRIMSON} ring-2 ring-white/40`
                          : `${GLASS_BTN_GHOST} opacity-60 disabled:cursor-not-allowed`
                      }`}
                    >
                      <Save size={15} />
                      <span>
                        {savingOrder
                          ? 'جارٍ حفظ الترتيب...'
                          : orderDirty
                            ? 'حفظ الترتيب *'
                            : 'حفظ الترتيب'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={openNewProduct}
                      className={`h-10 px-4 text-[12.5px] ${GLASS_BTN_CRIMSON}`}
                    >
                      <Plus size={16} />
                      <span>منتج جديد</span>
                    </button>
                  </div>
                </div>

                {orderDirty && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#dc2626]/40 bg-[#800020]/35 px-3.5 py-2 text-[12px]">
                    <span className="font-bold text-white">
                      تم تعديل ترتيب المنتجات محليًا — اضغط «حفظ الترتيب» لتطبيقه فورًا على واجهة المتجر.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderedProductsDraft(products);
                        setOrderDirty(false);
                      }}
                      className="rounded-xl border border-white/25 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-white/20"
                    >
                      التراجع عن التعديلات
                    </button>
                  </div>
                )}

                <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                  <label className="flex flex-1 items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-3.5 py-2.5 transition focus-within:border-[#dc2626] focus-within:bg-white/15">
                    <Search size={15} className="text-white/60" />
                    <input
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="ابحث بالاسم أو الكود…"
                      className="w-full bg-transparent text-[12.5px] font-medium text-white placeholder:text-white/50 focus:outline-none"
                    />
                  </label>

                  <select
                    value={prodCatFilter}
                    onChange={(e) => setProdCatFilter(e.target.value)}
                    className={GLASS_SELECT}
                  >
                    <option value="all">كل التصنيفات</option>
                    {categoryOptions.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mt-4 space-y-2">
                  {filteredProducts.map((p, filteredIdx) => {
                    const globalIdx = orderedProductsDraft.findIndex((item) => item.id === p.id);
                    const isDragged = draggedProdId === p.id;
                    const isDragTarget = dragOverProdId === p.id && draggedProdId !== p.id;
                    return (
                      <div
                        key={p.id}
                        data-product-reorder-id={p.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedProdId(p.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', p.id);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (draggedProdId && draggedProdId !== p.id) {
                            setDragOverProdId(p.id);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const srcId = draggedProdId || e.dataTransfer.getData('text/plain');
                          if (srcId && srcId !== p.id) {
                            moveProductById(srcId, p.id);
                          }
                          setDraggedProdId(null);
                          setDragOverProdId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedProdId(null);
                          setDragOverProdId(null);
                        }}
                        className={`flex flex-wrap items-center gap-2.5 rounded-2xl border px-3 py-3 transition-all duration-200 sm:gap-3 ${
                          isDragged
                            ? 'scale-[0.99] border-[#dc2626] bg-[#800020]/35 opacity-80 shadow-lg shadow-red-950/60'
                            : isDragTarget
                              ? 'border-white/60 bg-white/20 ring-1 ring-white/40'
                              : 'border-white/15 bg-white/[0.06] hover:border-white/25 hover:bg-white/10'
                        }`}
                      >
                        {/* Drag Handle (Desktop + Mobile Touch) & Step Arrows */}
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label="اسحب لإعادة ترتيب المنتج"
                            title="اسحب لأعلى أو لأسفل لإعادة الترتيب"
                            onTouchStart={() => {
                              touchDraggedIdRef.current = p.id;
                              setDraggedProdId(p.id);
                              setDragOverProdId(p.id);
                            }}
                            onTouchMove={(e) => {
                              const activeId = touchDraggedIdRef.current;
                              if (!activeId) return;
                              const touch = e.touches[0];
                              if (!touch) return;
                              if (touch.clientY < 85) {
                                window.scrollBy(0, -10);
                              } else if (touch.clientY > window.innerHeight - 85) {
                                window.scrollBy(0, 10);
                              }
                              const hit = document
                                .elementFromPoint(touch.clientX, touch.clientY)
                                ?.closest('[data-product-reorder-id]') as HTMLElement | null;
                              const targetId = hit?.getAttribute('data-product-reorder-id');
                              if (targetId && targetId !== activeId) {
                                moveProductById(activeId, targetId);
                                setDragOverProdId(targetId);
                              }
                            }}
                            onTouchEnd={() => {
                              touchDraggedIdRef.current = null;
                              setDraggedProdId(null);
                              setDragOverProdId(null);
                            }}
                            onTouchCancel={() => {
                              touchDraggedIdRef.current = null;
                              setDraggedProdId(null);
                              setDragOverProdId(null);
                            }}
                            className="touch-none select-none grid h-9 w-8 cursor-grab place-items-center rounded-xl border border-white/15 bg-white/10 text-white/80 transition hover:border-white/35 hover:bg-[#800020]/50 hover:text-white active:cursor-grabbing"
                          >
                            <GripVertical size={16} />
                          </button>

                          <div className="flex flex-col gap-0.5">
                            <button
                              type="button"
                              disabled={filteredIdx === 0}
                              onClick={() => stepProductOrder(p.id, -1)}
                              aria-label="تحريك المنتج لأعلى"
                              title="تحريك لأعلى"
                              className="grid h-4 w-6 place-items-center rounded border border-white/15 bg-white/10 text-white/80 transition hover:bg-[#800020]/70 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp size={10} />
                            </button>
                            <button
                              type="button"
                              disabled={filteredIdx === filteredProducts.length - 1}
                              onClick={() => stepProductOrder(p.id, 1)}
                              aria-label="تحريك المنتج لأسفل"
                              title="تحريك لأسفل"
                              className="grid h-4 w-6 place-items-center rounded border border-white/15 bg-white/10 text-white/80 transition hover:bg-[#800020]/70 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown size={10} />
                            </button>
                          </div>

                          <span className="hidden min-w-[28px] text-center text-[11px] font-extrabold text-white/60 tabular-nums sm:inline-block">
                            #{(globalIdx >= 0 ? globalIdx : filteredIdx) + 1}
                          </span>
                        </div>

                        <div className="relative shrink-0">
                          <ProductImage
                            src={p.image}
                            alt={p.name}
                            className="h-14 w-14 rounded-2xl ring-1 ring-white/20"
                            onImageError={() => {
                              const key = p.id || p.sku;
                              setBrokenImageIds((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
                            }}
                          />
                          <label
                            title="رفع صورة سريعة للمنتج"
                            className={`absolute -bottom-1 -left-1 grid h-6 w-6 place-items-center rounded-full bg-gradient-to-r from-[#800020] to-[#dc2626] text-white shadow-md transition ${
                              quickUploadingProductId === (p.id || p.sku)
                                ? 'cursor-wait opacity-60'
                                : 'cursor-pointer hover:scale-105'
                            }`}
                          >
                            <Upload size={11} />
                            <input
                              type="file"
                              accept="image/*"
                              disabled={quickUploadingProductId === (p.id || p.sku)}
                              onChange={(e) => handleQuickProductImageUpload(p, e)}
                              className="hidden"
                            />
                          </label>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate font-display text-[13.5px] font-extrabold text-white">
                              {p.name}
                            </p>
                            {brokenImageIds[p.id || p.sku] && (
                              <span className="rounded-md border border-amber-400/50 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
                                الصورة مفقودة — أعد الرفع
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] font-medium text-white/75">
                            {catLabel(p.category)} · <span dir="ltr">{p.sku}</span> · {(p.images?.length || (p.image ? 1 : 0))} صورة
                          </p>
                          <div className="mt-1 flex items-center gap-2">
                            <span className="text-[10.5px] font-bold text-white/65">تقييم المالك:</span>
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
                          <p className="font-display text-[13.5px] font-extrabold text-white tabular-nums">
                            {money(p.price)}
                          </p>
                          {p.oldPrice && Number(p.oldPrice) > Number(p.price) ? (
                            <p className="text-[10.5px] text-white/50 line-through tabular-nums">
                              {money(p.oldPrice)}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await toggleProductOutOfStock(p.id, !p.outOfStock);
                                notify(
                                  !p.outOfStock
                                    ? 'تم تفعيل حالة OUT OF STOCK – نفد المخزون'
                                    : 'تم إعادة المنتج للتوفر الطبيعي',
                                );
                              } catch (err) {
                                notify(formatAppwriteUiError(err, 'تعذّر تحديث حالة التوفر'));
                              }
                            }}
                            title={p.outOfStock ? 'إعادة التوفر' : 'تفعيل OUT OF STOCK – نفد المخزون'}
                            className={`h-9 rounded-xl border px-2.5 text-[10.5px] font-extrabold transition ${
                              p.outOfStock
                                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                                : 'border-white/20 bg-white/10 text-white/75 hover:border-white/40 hover:text-white'
                            }`}
                          >
                            {p.outOfStock ? 'نفد المخزون' : 'متوفر'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            aria-label="تعديل المنتج"
                            className="grid h-9 w-9 place-items-center rounded-xl border border-white/20 bg-white/10 text-white/85 transition hover:border-white/40 hover:bg-[#800020]/60 hover:text-white"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await deleteProduct(p.id);
                                notify('تم نقل المنتج إلى سلة المحذوفات المحلية (دون حذف من Appwrite)');
                              } catch (err) {
                                notify(formatAppwriteUiError(err, 'تعذّر نقل المنتج إلى سلة المحذوفات'));
                              }
                            }}
                            aria-label="نقل إلى سلة المحذوفات المحلية"
                            title="نقل إلى سلة المحذوفات المحلية (دون حذف من Appwrite)"
                            className="grid h-9 w-9 place-items-center rounded-xl border border-white/20 bg-white/10 text-white/75 transition hover:border-red-400/50 hover:bg-[#b91c1c]/60 hover:text-white"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* NEW YEAR 2027 HOME OFFERS TAB */}
          {tab === 'home-offers' && <NewYearOffersAdminPanel />}

          {/* PRIVATE PRODUCT TRASH BIN TAB */}
          {tab === 'trash' && <ProductTrashBinPanel />}

          {/* 3. CATEGORIES TAB */}
          {tab === 'categories' && (
            <div className={`p-5 ${GLASS_CARD}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-extrabold text-white">
                    التصنيفات ({categories.length})
                  </h2>
                  <p className="mt-0.5 text-[11.5px] font-medium text-white/75">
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
                  className={`h-10 px-4 text-[12.5px] ${GLASS_BTN_CRIMSON}`}
                >
                  <Plus size={16} />
                  <span>تصنيف جديد</span>
                </button>
              </div>

              <div className="mt-4 divide-y divide-white/15">
                {categories.map((cat) => (
                  <div
                    key={cat.key}
                    className="flex items-center justify-between gap-3 rounded-xl px-2 py-3 transition hover:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/25 bg-[#800020]/45 text-white">
                        <CategoryIcon category={cat} size={20} />
                      </span>
                      <div>
                        <p className="font-display text-[13.5px] font-extrabold text-white">
                          {cat.parent ? `— ${cat.label}` : cat.label}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-white/75">
                          {cat.parent ? `قسم فرعي داخل: ${catLabel(cat.parent)}` : 'قسم رئيسي'} · ترتيب:{' '}
                          <span className="tabular-nums">{cat.order}</span>
                          {cat.iconImage ? ' · صورة مخصصة مرفوعة' : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingCategory({ ...cat })}
                        aria-label="تعديل التصنيف"
                        className="grid h-9 w-9 place-items-center rounded-xl border border-white/20 bg-white/10 text-white/85 transition hover:border-white/40 hover:bg-[#800020]/60 hover:text-white"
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
                        className="grid h-9 w-9 place-items-center rounded-xl border border-white/20 bg-white/10 text-white/75 transition hover:border-red-400/50 hover:bg-[#b91c1c]/60 hover:text-white"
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
            <div className={`p-5 ${GLASS_CARD}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-[15px] font-extrabold text-white">
                    الطلبات ({orders.length})
                  </h2>
                  <p className="mt-0.5 text-[11.5px] font-medium text-white/60">
                    إدارة حالة الطلبات وتأكيد التحويلات (تظهر التحديثات فورًا في صفحة تتبع الطلبات للعملاء)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="ابحث برقم الطلب أو العميل..."
                    className={`${GLASS_INPUT_COMPACT} rounded-2xl px-3.5 py-2`}
                  />
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className={`${GLASS_SELECT} py-2 text-[12px]`}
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
                <p className="mt-6 text-center text-[13px] font-medium text-white/60">لا توجد طلبات</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredOrders.map((order) => (
                    <div
                      key={order.id}
                      className={`p-4 hover:-translate-y-0.5 hover:border-white/20 ${GLASS_SUBCARD}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-display text-[14px] font-extrabold text-white tabular-nums" dir="ltr">
                            {order.orderNo}
                          </span>
                          <AdminOrderStatusBadge status={order.status} />
                        </div>
                        <span className="font-display text-[14px] font-extrabold text-white tabular-nums">
                          {money(order.total)}
                        </span>
                      </div>

                      <div className="mt-2.5 grid gap-1.5 text-[12px] text-white/70 sm:grid-cols-2">
                        <p>
                          <strong className="text-white">العميل:</strong> {order.customer.name} (
                          <span dir="ltr">{order.customer.phone}</span>)
                        </p>
                        <p>
                          <strong className="text-white">العنوان:</strong> {order.customer.city} —{' '}
                          {order.customer.address}
                        </p>
                        <p>
                          <strong className="text-white">الدفع:</strong> {order.paymentLabel}
                          {order.paymentRef ? ` (${order.paymentRef})` : ''}
                        </p>
                        <p>
                          <strong className="text-white">التوصيل:</strong> {order.deliveryLabel}
                        </p>
                      </div>

                      {order.paymentProof && sanitizeReceiptImageUrl(order.paymentProof) && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/15 bg-white/5 p-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReceiptZoom(1);
                                setReceiptPreviewOrder(order);
                              }}
                              title="اضغط لفتح صورة الإيصال بحجم كامل"
                              className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/20 transition hover:ring-red-400"
                            >
                              <img
                                src={sanitizeReceiptImageUrl(order.paymentProof)}
                                alt="إيصال التحويل"
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                              <span className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition group-hover:opacity-100">
                                <Eye size={15} />
                              </span>
                            </button>
                            <div className="min-w-0">
                              <span className="block text-[12px] font-extrabold text-white/90">
                                صورة إيصال التحويل المرفقة
                              </span>
                              <span className="block text-[10.5px] font-medium text-white/55">
                                اضغط «فتح» للمعاينة المكبّرة أو «حفظ» لتنزيلها على جهازك
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReceiptZoom(1);
                                setReceiptPreviewOrder(order);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11.5px] font-extrabold text-white transition hover:bg-white/20"
                            >
                              <Eye size={13} />
                              <span>فتح</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await downloadReceiptImage(order.paymentProof, order.orderNo);
                                notify(ok ? 'تم بدء حفظ صورة الإيصال' : 'تعذّر حفظ صورة الإيصال');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#800020] to-[#dc2626] px-2.5 py-1.5 text-[11.5px] font-extrabold text-white shadow-sm transition hover:brightness-110"
                            >
                              <Download size={13} />
                              <span>حفظ</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <select
                          value={order.status}
                          disabled={orderActionBusyId === order.id}
                          onChange={async (e) => {
                            const nextStatus = e.target.value as OrderStatus;
                            setOrderActionBusyId(order.id);
                            try {
                              await updateOrder(order.id, { status: nextStatus });
                              notify('تم تحديث حالة الطلب');
                            } catch (err) {
                              notify(formatAppwriteUiError(err, 'تعذّر تحديث حالة الطلب'));
                            } finally {
                              setOrderActionBusyId(null);
                            }
                          }}
                          className={GLASS_SELECT_COMPACT}
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {ORDER_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={orderActionBusyId === order.id}
                          onClick={async () => {
                            setOrderActionBusyId(order.id);
                            try {
                              await updateOrder(order.id, { paymentVerified: !order.paymentVerified });
                              notify('تم تحديث حالة تأكيد الدفع');
                            } catch (err) {
                              notify(formatAppwriteUiError(err, 'تعذّر تحديث حالة تأكيد الدفع'));
                            } finally {
                              setOrderActionBusyId(null);
                            }
                          }}
                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11.5px] font-bold transition disabled:opacity-60 ${
                            order.paymentVerified
                              ? 'bg-gradient-to-r from-[#800020] to-[#b91c1c] text-white shadow-lg shadow-red-950/50'
                              : 'border border-white/20 bg-white/10 text-white/80 hover:border-white/40 hover:bg-white/15 hover:text-white'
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
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11.5px] font-extrabold text-amber-300 transition hover:bg-amber-500/20"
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
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11.5px] font-extrabold text-rose-300 transition hover:bg-rose-500/25 hover:text-white"
                          >
                            <Trash2 size={13} />
                            <span>حذف الطلب</span>
                          </button>
                        )}
                      </div>

                      {confirmCancelOrderId === order.id && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[12px]">
                          <span className="font-bold text-amber-200">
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
                              className="rounded-lg bg-amber-500 px-3 py-1 font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60"
                            >
                              نعم، إلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelOrderId(null)}
                              className="rounded-lg px-2.5 py-1 font-bold text-white/75 hover:bg-white/10"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}

                      {isOwner && confirmDeleteOrderId === order.id && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-[12px]">
                          <span className="font-bold text-rose-200">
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
                              className="rounded-lg bg-rose-500 px-3 py-1 font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-60"
                            >
                              نعم، حذف نهائي
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(null)}
                              className="rounded-lg px-2.5 py-1 font-bold text-white/75 hover:bg-white/10"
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
              {/* Emergency Cache Export & Auto-Backup Restore Card */}
              <div className="glass-card rounded-2xl border border-white/20 bg-gradient-to-br from-[#800020]/35 via-white/10 to-[#450a0a]/60 p-5 backdrop-blur-xl shadow-[0_20px_50px_-20px_rgba(0,0,0,0.75)] transition-all duration-300 hover:-translate-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-[14px] font-extrabold text-white">
                        النسخ الاحتياطي من الكاش واستعادة الطوارئ
                      </h3>
                      <span className="rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
                        {cachedCatalogBackupInfo.productsCount} منتج · {cachedCatalogBackupInfo.categoriesCount} قسم
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] font-medium text-white/75">
                      نزّل ملف JSON كامل بالمنتجات والأقسام والإعدادات من كاش المتصفح فورًا (دون الحاجة لاتصال Appwrite)، أو استعد نسخة محفوظة.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={async () => {
                        setBackupBusy(true);
                        try {
                          await downloadCloudBackup();
                        } finally {
                          setBackupBusy(false);
                        }
                      }}
                      className={`${GLASS_BTN_CRIMSON} h-10 px-4 text-[12.5px]`}
                    >
                      <Download size={15} />
                      <span>
                        {backupBusy
                          ? 'جارٍ التنزيل...'
                          : `تنزيل نسخة الكاش (${cachedCatalogBackupInfo.productsCount} منتج)`}
                      </span>
                    </button>

                    <input
                      ref={jsonBackupFileRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setImportingJsonBackup(true);
                        try {
                          const text = await file.text();
                          await importBackupPayload(text);
                        } catch (err) {
                          notify(formatAppwriteUiError(err, 'تعذّر استيراد ملف النسخة الاحتياطية'));
                        } finally {
                          setImportingJsonBackup(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={importingJsonBackup}
                      onClick={() => jsonBackupFileRef.current?.click()}
                      className={`${GLASS_BTN_GHOST} h-10 px-3.5 text-[12px]`}
                    >
                      <Upload size={14} />
                      <span>{importingJsonBackup ? 'جارٍ الاستيراد...' : 'استيراد ملف JSON'}</span>
                    </button>

                    {backups.filter((b) => b.trigger === 'auto')[0] && (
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
                        className={`${GLASS_BTN_GHOST} h-10 px-3.5 text-[12px]`}
                      >
                        <RotateCcw size={14} />
                        <span>استعادة آخر نسخة سحابية تلقائية</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Background & Brand Images Card */}
              <div className={`${GLASS_CARD} p-5`}>
                <h2 className="font-display text-[15px] font-extrabold text-white">
                  صور المتجر والخلفية
                </h2>
                <p className="mt-0.5 text-[11.5px] font-medium text-white/60">
                  تعديل شعار المتجر وصورة خلفية البانر الرئيسي بالصفحة الرئيسية
                </p>

                <div className="mt-4 grid gap-5 md:grid-cols-2">
                  {/* Logo Editor */}
                  <div className={`${GLASS_SUBCARD} p-4`}>
                    <p className="text-[12.5px] font-extrabold text-white">شعار المتجر (Logo)</p>
                    <div className="mt-3 flex items-center gap-3">
                      <StoreLogo
                        logo={contentForm.logo}
                        alt={contentForm.storeName}
                        className="h-16 w-16 rounded-2xl border border-white/15 bg-white/10"
                        iconSize={24}
                      />
                      <div className="flex-1 space-y-2">
                        <label className={`${GLASS_BTN_SKY} cursor-pointer rounded-xl px-3.5 py-2 text-[12px]`}>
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
                          className={`${GLASS_INPUT_COMPACT} w-full text-right`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Hero Background Image Editor */}
                  <div className={`${GLASS_SUBCARD} p-4`}>
                    <p className="text-[12.5px] font-extrabold text-white">صورة خلفية البانر الرئيسي</p>
                    <div className="mt-3 space-y-2.5">
                      <div className="relative h-28 w-full overflow-hidden rounded-2xl border border-white/20 bg-[#1c070c]/80">
                        {contentForm.heroImage ? (
                          <img
                            src={contentForm.heroImage}
                            alt="خلفية البانر"
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-[12px] font-bold text-white/45">
                            لا توجد صورة خلفية
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className={`${GLASS_BTN_SKY} cursor-pointer rounded-xl px-3.5 py-2 text-[12px]`}>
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
                          className={`${GLASS_INPUT_COMPACT} min-w-0 flex-1 text-right`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Page Texts Card */}
              <div className={`${GLASS_CARD} p-5`}>
                <h2 className="font-display text-[15px] font-extrabold text-white">نصوص الصفحة والعناوين</h2>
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
                      <label className="mb-1 block text-[11.5px] font-bold text-white/70">{label}</label>
                      <input
                        value={String(contentForm[field] || '')}
                        onChange={(e) => setContentForm((prev) => ({ ...prev, [field]: e.target.value }))}
                        className={GLASS_INPUT}
                      />
                    </div>
                  ))}
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11.5px] font-bold text-white/70">نص البانر</label>
                    <textarea
                      rows={2}
                      value={contentForm.heroText}
                      onChange={(e) => setContentForm((prev) => ({ ...prev, heroText: e.target.value }))}
                      className={GLASS_INPUT}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11.5px] font-bold text-white/70">ملاحظة التذييل</label>
                    <textarea
                      rows={2}
                      value={contentForm.footerNote}
                      onChange={(e) => setContentForm((prev) => ({ ...prev, footerNote: e.target.value }))}
                      className={GLASS_INPUT}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={savingContent || uploadingBrandingImage}
                  onClick={async () => {
                    if (uploadingBrandingImage) {
                      notify('انتظر حتى يكتمل رفع الصورة أولًا');
                      return;
                    }
                    if (savingContent) return;
                    setSavingContent(true);
                    try {
                      await saveSettings(contentForm);
                      dirtySectionsRef.current.content = false;
                      notify('تم حفظ النصوص والصور بنجاح');
                    } catch (err) {
                      notify(formatAppwriteUiError(err, 'تعذّر حفظ النصوص والصور'));
                    } finally {
                      setSavingContent(false);
                    }
                  }}
                  className={`${GLASS_BTN_EMERALD} mt-4 h-11 px-5 text-[13px] disabled:opacity-60`}
                >
                  <Save size={16} />
                  <span>
                    {uploadingBrandingImage
                      ? 'جارٍ رفع الصورة…'
                      : savingContent
                        ? 'جارٍ الحفظ والنشر…'
                        : 'حفظ النصوص والصور'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* HERO BANNER OFFERS & DISCOUNTS CAROUSEL TAB */}
          {tab === 'offers' && (() => {
            const activeOffer =
              promoOffersDraft.find((o) => o.id === selectedOfferId) || promoOffersDraft[0] || null;

            const persistOffersList = async (nextList: PromoOfferSlide[], successMsg?: string) => {
              if (savingPromoOffers) return;
              setSavingPromoOffers(true);
              try {
                await saveSettings({
                  promoOffers: nextList,
                  promoPopupEnabled: false,
                });
                dirtySectionsRef.current.offers = false;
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
              <div className={`${GLASS_CARD} space-y-5 p-5`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-[15px] font-extrabold text-white">
                      عروض وخصومات البانر الرئيسي
                    </h2>
                    <p className="mt-0.5 text-[11.5px] font-medium text-white/60">
                      تظهر العروض المفعّلة داخل البانر الرئيسي للصفحة الرئيسية بنفس حجمه مع التقليب يمينًا ويسارًا (بالصور أو الفيديو)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAddOffer}
                      className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-white/25 bg-white/10 px-4 text-[12.5px] font-extrabold text-white transition hover:border-white/40 hover:bg-[#800020] hover:text-white"
                    >
                      <Plus size={15} />
                      <span>إضافة عرض للبانر</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingPromoOffers}
                      onClick={() => persistOffersList(promoOffersDraft, 'تم حفظ جميع عروض البانر الرئيسي')}
                      className={`${GLASS_BTN_EMERALD} h-10 px-4 text-[12.5px]`}
                    >
                      <Save size={15} />
                      <span>{savingPromoOffers ? 'جارٍ الحفظ…' : 'حفظ التغييرات'}</span>
                    </button>
                  </div>
                </div>

                {/* Offers List */}
                <div className="space-y-2.5">
                  {promoOffersDraft.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/25 bg-white/[0.06] px-6 py-10 text-center">
                      <span className="grid h-12 w-12 place-items-center rounded-2xl border border-white/25 bg-[#800020]/50 text-white">
                        <Megaphone size={22} />
                      </span>
                      <div>
                        <p className="font-display text-[14px] font-extrabold text-white">
                          لا توجد عروض مضافة للبانر الرئيسي حاليًا
                        </p>
                        <p className="mt-1 text-[12px] font-medium text-white/75">
                          أضف عرضًا بالصورة أو الفيديو ليتمكّن الزوار من التقليب يمينًا وشمالًا داخل البانر الرئيسي
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddOffer}
                        className={`${GLASS_BTN_SKY} h-10 px-4 text-[12.5px]`}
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
                            className={`cursor-pointer rounded-2xl border p-3 transition-all duration-300 hover:-translate-y-0.5 ${
                              isSelected
                                ? 'border-white/50 bg-[#800020]/45 shadow-lg shadow-red-950/50'
                                : 'border-white/20 bg-white/10 hover:border-white/35 hover:bg-white/[0.14]'
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/20 bg-[#1c070c]/80">
                                {offer.mediaUrl && offer.mediaType === 'image' ? (
                                  <img
                                    src={offer.mediaUrl}
                                    alt={offer.title || 'عرض'}
                                    loading="lazy"
                                    decoding="async"
                                    className="h-full w-full object-cover"
                                  />
                                ) : offer.mediaType === 'video' ? (
                                  <Film size={20} className="text-red-300" />
                                ) : (
                                  <ImageIcon size={20} className="text-white/50" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10.5px] font-extrabold text-white/50 tabular-nums">
                                    #{idx + 1}
                                  </span>
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                                      offer.enabled
                                        ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                                        : 'border-white/15 bg-white/10 text-white/60'
                                    }`}
                                  >
                                    {offer.enabled ? 'مفعّل' : 'مخفي'}
                                  </span>
                                  <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-bold text-white/70">
                                    {offer.mediaType === 'video' ? 'فيديو' : 'صورة'}
                                  </span>
                                </div>
                                <p className="mt-1 truncate font-display text-[13px] font-extrabold text-white">
                                  {offer.title || offer.badge || 'عرض بدون عنوان'}
                                </p>
                              </div>
                            </div>

                            <div
                              className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-white/10 pt-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleOffer(offer.id)}
                                className={`rounded-xl border px-2.5 py-1 text-[11px] font-extrabold transition ${
                                  offer.enabled
                                    ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                    : 'border-white/15 bg-white/10 text-white/75 hover:bg-white/15'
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
                                  className="grid h-7 w-7 place-items-center rounded-lg border border-white/20 bg-white/10 text-white/80 transition hover:border-white/40 hover:bg-[#800020] hover:text-white disabled:opacity-40"
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === promoOffersDraft.length - 1}
                                  onClick={() => handleMoveOffer(idx, 1)}
                                  aria-label="تأخير العرض"
                                  title="تأخير"
                                  className="grid h-7 w-7 place-items-center rounded-lg border border-white/20 bg-white/10 text-white/80 transition hover:border-white/40 hover:bg-[#800020] hover:text-white disabled:opacity-40"
                                >
                                  <ArrowDown size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedOfferId(offer.id)}
                                  aria-label="تعديل العرض"
                                  title="تعديل"
                                  className="grid h-7 w-7 place-items-center rounded-lg border border-white/20 bg-white/10 text-white/80 transition hover:border-white/40 hover:bg-[#800020] hover:text-white"
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOffer(offer.id)}
                                  aria-label="حذف العرض"
                                  title="حذف"
                                  className="grid h-7 w-7 place-items-center rounded-lg border border-white/20 bg-white/10 text-white/70 transition hover:border-red-400/50 hover:bg-[#b91c1c]/60 hover:text-white"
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
                  <div className="grid gap-5 border-t border-white/15 pt-5 lg:grid-cols-[1.15fr_0.85fr]">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-display text-[13.5px] font-extrabold text-white">
                          تعديل تفاصيل العرض المحدد
                        </p>
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-[12px] font-extrabold text-white">
                          <input
                            type="checkbox"
                            checked={activeOffer.enabled}
                            onChange={(e) => updateActiveOffer({ enabled: e.target.checked })}
                            className="accent-[#dc2626]"
                          />
                          <span>ظاهر ضمن البانر الرئيسي</span>
                        </label>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-[11.5px] font-bold text-white/75">
                          نوع الوسائط داخل العرض
                        </label>
                        <div className="inline-flex rounded-2xl border border-white/20 bg-white/10 p-1">
                          <button
                            type="button"
                            onClick={() => updateActiveOffer({ mediaType: 'image' })}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-extrabold transition ${
                              activeOffer.mediaType === 'image'
                                ? 'bg-gradient-to-r from-[#800020] to-[#b91c1c] text-white shadow-sm'
                                : 'text-white/75 hover:text-white'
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
                                ? 'bg-gradient-to-r from-[#800020] to-[#b91c1c] text-white shadow-sm'
                                : 'text-white/75 hover:text-white'
                            }`}
                          >
                            <Film size={15} />
                            <span>فيديو العرض</span>
                          </button>
                        </div>
                      </div>

                      {/* Media Upload / URL */}
                      <div className={`${GLASS_SUBCARD} p-4`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[12.5px] font-extrabold text-white">
                            {activeOffer.mediaType === 'video'
                              ? 'إضافة فيديو العرض (رفع ملف أو رابط)'
                              : 'إضافة صورة العرض (رفع ملف أو رابط)'}
                          </p>
                          {activeOffer.mediaUrl && (
                            <button
                              type="button"
                              onClick={() => updateActiveOffer({ mediaUrl: '' })}
                              className="text-[11.5px] font-bold text-rose-300 hover:underline"
                            >
                              إزالة الوسائط
                            </button>
                          )}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <label className={`${GLASS_BTN_SKY} cursor-pointer rounded-xl px-3.5 py-2 text-[12px]`}>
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
                                      maxWidth: 1280,
                                      quality: 0.78,
                                      authHeaderProvider: getAdminAuthHeader,
                                    });
                                    updateActiveOffer({ mediaType: 'image', mediaUrl: res.url });
                                    notify(
                                      res.source === 'public-local'
                                        ? 'تم حفظ صورة العرض مباشرة داخل public/store-images — اضغط حفظ التغييرات'
                                        : res.source === 'appwrite-storage'
                                          ? 'تم رفع صورة العرض إلى Appwrite Storage — اضغط حفظ التغييرات'
                                          : 'تم تجهيز صورة العرض — اضغط حفظ التغييرات',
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
                          <label className="mb-1 block text-[11px] font-bold text-white/60">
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
                            className={`${GLASS_INPUT_COMPACT} w-full text-left`}
                          />
                        </div>
                      </div>

                      {/* Text & CTA Fields */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                            شارة العرض (اختياري)
                          </label>
                          <input
                            value={activeOffer.badge}
                            onChange={(e) => updateActiveOffer({ badge: e.target.value })}
                            placeholder="مثال: خصم 25% لفترة محدودة"
                            className={GLASS_INPUT}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                            عنوان العرض (اتركه فارغًا لعرض الصورة فقط)
                          </label>
                          <input
                            value={activeOffer.title}
                            onChange={(e) => updateActiveOffer({ title: e.target.value })}
                            placeholder="عروض وخصومات New Tech"
                            className={GLASS_INPUT}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                            وصف وتفاصيل العرض (اختياري)
                          </label>
                          <textarea
                            rows={2}
                            value={activeOffer.subtitle}
                            onChange={(e) => updateActiveOffer({ subtitle: e.target.value })}
                            placeholder="اكتب تفاصيل العرض أو الخصم أو المنتجات المشمولة..."
                            className={GLASS_INPUT}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                            نص زر الانتقال
                          </label>
                          <input
                            value={activeOffer.ctaLabel}
                            onChange={(e) => updateActiveOffer({ ctaLabel: e.target.value })}
                            placeholder="تسوّق العروض الآن"
                            className={GLASS_INPUT}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                            رابط التوجيه عند الضغط
                          </label>
                          <input
                            value={activeOffer.ctaLink}
                            onChange={(e) => updateActiveOffer({ ctaLink: e.target.value })}
                            placeholder="/shop أو /product/SKU"
                            dir="ltr"
                            className={`${GLASS_INPUT} text-left`}
                          />
                        </div>
                      </div>

                      {/* Quick Destination Helper */}
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                        <span className="font-bold text-white/60">توجيه سريع:</span>
                        <button
                          type="button"
                          onClick={() => updateActiveOffer({ ctaLink: '/shop' })}
                          className={`${GLASS_BTN_GHOST} rounded-xl px-2.5 py-1 text-[11.5px]`}
                        >
                          كل المنتجات (/shop)
                        </button>
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) updateActiveOffer({ ctaLink: e.target.value });
                          }}
                          className={`${GLASS_SELECT_COMPACT} max-w-[230px]`}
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
                          className={`${GLASS_BTN_EMERALD} h-11 px-5 text-[13px]`}
                        >
                          <Save size={16} />
                          <span>{savingPromoOffers ? 'جارٍ الحفظ…' : 'حفظ العرض في البانر الرئيسي'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Live Hero Banner Slide Preview */}
                    <div className={`${GLASS_SUBCARD} p-4`}>
                      <p className="mb-3 text-[12px] font-extrabold text-white/75">
                        معاينة شكل الشريحة داخل البانر الرئيسي
                      </p>
                      <div className="relative min-h-[260px] overflow-hidden rounded-[24px] border border-white/15 bg-[#FAF3F2] shadow-sm">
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
                                loading="lazy"
                                decoding="async"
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
                      <p className="mt-2.5 text-[11px] font-medium text-white/55">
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
            <div className={`${GLASS_CARD} space-y-5 p-5`}>
              <h2 className="font-display text-[15px] font-extrabold text-white">
                الدفع والتوصيل وروابط التواصل
              </h2>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">رقم واتساب المتجر</label>
                  <input
                    value={whatsappDraft}
                    onChange={(e) => setWhatsappDraft(e.target.value)}
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                    التوصيل المجاني فوق مبلغ (0 = معطل)
                  </label>
                  <input
                    type="number"
                    value={freeFromDraft}
                    onChange={(e) => setFreeFromDraft(Number(e.target.value) || 0)}
                    className={GLASS_INPUT}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">رسالة واتساب التلقائية</label>
                  <input
                    value={whatsappMsgDraft}
                    onChange={(e) => setWhatsappMsgDraft(e.target.value)}
                    className={GLASS_INPUT}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                    رابط صفحة فيسبوك (الزر العائم فوق واتساب)
                  </label>
                  <input
                    value={facebookUrlDraft}
                    onChange={(e) => setFacebookUrlDraft(e.target.value)}
                    placeholder="https://www.facebook.com/..."
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-bold text-white">
                  <input
                    type="checkbox"
                    checked={whatsappBtnDraft}
                    onChange={(e) => setWhatsappBtnDraft(e.target.checked)}
                    className="accent-[#dc2626]"
                  />
                  <span>إظهار زر واتساب العائم</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-bold text-white">
                  <input
                    type="checkbox"
                    checked={facebookBtnDraft}
                    onChange={(e) => setFacebookBtnDraft(e.target.checked)}
                    className="accent-[#dc2626]"
                  />
                  <span>إظهار زر فيسبوك العائم</span>
                </label>
              </div>

              {/* Delivery Methods */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-white">طرق التوصيل</p>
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
                    className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-[#800020]/50 px-3 py-1.5 text-[11.5px] font-extrabold text-white transition hover:bg-[#b91c1c]"
                  >
                    <Plus size={13} />
                    <span>إضافة طريقة توصيل</span>
                  </button>
                </div>
                {deliveryMethodsDraft.map((d, idx) => (
                  <div key={d.key} className={`${GLASS_SUBCARD} grid items-center gap-2 p-3 sm:grid-cols-12`}>
                    <input
                      value={d.label}
                      onChange={(e) =>
                        setDeliveryMethodsDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                        )
                      }
                      placeholder="اسم الطريقة"
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-5`}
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
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-2`}
                    />
                    <input
                      value={d.days}
                      onChange={(e) =>
                        setDeliveryMethodsDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, days: e.target.value } : x)),
                        )
                      }
                      placeholder="مدة التوصيل"
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-3`}
                    />
                    <div className="flex items-center justify-end gap-2 sm:col-span-2">
                      <label className="flex cursor-pointer items-center gap-1 text-[11px] font-bold text-white/85">
                        <input
                          type="checkbox"
                          checked={d.enabled}
                          onChange={(e) =>
                            setDeliveryMethodsDraft((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x)),
                            )
                          }
                          className="accent-[#dc2626]"
                        />
                        <span>مفعّل</span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDeliveryMethodsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="grid h-8 w-8 place-items-center rounded-lg text-white/60 transition hover:bg-[#b91c1c]/50 hover:text-white"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={savingDelivery}
                onClick={async () => {
                  if (savingDelivery) return;
                  setSavingDelivery(true);
                  try {
                    await saveSettings({
                      whatsapp: whatsappDraft.replace(/\D/g, ''),
                      whatsappMessage: whatsappMsgDraft,
                      whatsappButton: whatsappBtnDraft,
                      facebookUrl: facebookUrlDraft.trim(),
                      facebookButton: facebookBtnDraft,
                      freeFrom: freeFromDraft,
                      deliveryMethods: deliveryMethodsDraft,
                    });
                    dirtySectionsRef.current.delivery = false;
                    notify('تم حفظ إعدادات التوصيل وروابط التواصل');
                  } catch (err) {
                    notify(formatAppwriteUiError(err, 'تعذّر حفظ الإعدادات'));
                  } finally {
                    setSavingDelivery(false);
                  }
                }}
                className={`${GLASS_BTN_EMERALD} h-11 px-5 text-[13px] disabled:opacity-60`}
              >
                <Save size={16} />
                <span>{savingDelivery ? 'جارٍ الحفظ والنشر…' : 'حفظ إعدادات التوصيل والتواصل'}</span>
              </button>

              {/* Branded Payment Method Cards (Local Config — Zero Appwrite Changes) */}
              <div className="pt-2">
                <PaymentMethodsAdminPanel />
              </div>
            </div>
          )}

          {/* 7. CUSTOMER SERVICE & TECHNICAL SUPPORT TAB */}
          {tab === 'support' && (
            <div className={`${GLASS_CARD} space-y-5 p-5`}>
              <div>
                <h2 className="font-display text-[15px] font-extrabold text-white">
                  خدمة العملاء والدعم الفني والخدمات
                </h2>
                <p className="mt-0.5 text-[11.5px] font-medium text-white/60">
                  تحكم كامل في أرقام خدمة العملاء وبانر الدعم الفني وبطاقات الضمان والخدمات
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">عنوان قسم الخدمات</label>
                  <input
                    value={supportMetaDraft.servicesTitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, servicesTitle: e.target.value }))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">وصف قسم الخدمات</label>
                  <input
                    value={supportMetaDraft.servicesSubtitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, servicesSubtitle: e.target.value }))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">شارة الدعم الفني</label>
                  <input
                    value={supportMetaDraft.supportTitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, supportTitle: e.target.value }))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">الهاتف الرئيسي</label>
                  <input
                    value={supportMetaDraft.phone}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">عنوان بانر الدعم الفني</label>
                  <input
                    value={supportMetaDraft.supportSubtitle}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, supportSubtitle: e.target.value }))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">مواعيد وتفاصيل الدعم</label>
                  <input
                    value={supportMetaDraft.supportNote}
                    onChange={(e) =>
                      setSupportMetaDraft((prev) => ({ ...prev, supportNote: e.target.value }))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
              </div>

              {/* Support Phones */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-white">أرقام خدمة العملاء والدعم الفني</p>
                  <button
                    type="button"
                    onClick={() =>
                      setPhonesDraft((prev) => [
                        ...prev,
                        { label: 'خدمة العملاء', number: '', note: 'من 10 ص إلى 10 م' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-[#800020]/50 px-3 py-1.5 text-[11.5px] font-extrabold text-white transition hover:bg-[#b91c1c]"
                  >
                    <Plus size={13} />
                    <span>إضافة رقم دعم</span>
                  </button>
                </div>
                {phonesDraft.map((sp, idx) => (
                  <div key={idx} className={`${GLASS_SUBCARD} grid items-center gap-2 p-3 sm:grid-cols-12`}>
                    <input
                      value={sp.label}
                      onChange={(e) =>
                        setPhonesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                        )
                      }
                      placeholder="القسم (مثل: خدمة العملاء / الدعم الفني)"
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-4`}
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
                      className={`${GLASS_INPUT_COMPACT} text-right sm:col-span-4`}
                    />
                    <input
                      value={sp.note}
                      onChange={(e) =>
                        setPhonesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)),
                        )
                      }
                      placeholder="مواعيد العمل"
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-3`}
                    />
                    <button
                      type="button"
                      onClick={() => setPhonesDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="grid h-9 w-9 place-items-center justify-self-end rounded-xl text-white/60 transition hover:bg-[#b91c1c]/50 hover:text-white sm:col-span-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Service Cards */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] font-extrabold text-white">بطاقات الضمان والخدمات</p>
                  <button
                    type="button"
                    onClick={() =>
                      setServicesDraft((prev) => [
                        ...prev,
                        { icon: 'headset', title: 'خدمة عملاء متميزة', text: 'نرد على استفساراتكم على مدار اليوم.' },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-[#800020]/50 px-3 py-1.5 text-[11.5px] font-extrabold text-white transition hover:bg-[#b91c1c]"
                  >
                    <Plus size={13} />
                    <span>إضافة بطاقة خدمة</span>
                  </button>
                </div>
                {servicesDraft.map((sv, idx) => (
                  <div key={idx} className={`${GLASS_SUBCARD} grid items-center gap-2 p-3 sm:grid-cols-12`}>
                    <select
                      value={sv.icon || 'shield'}
                      onChange={(e) =>
                        setServicesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, icon: e.target.value } : x)),
                        )
                      }
                      className={`${GLASS_SELECT_COMPACT} py-2 sm:col-span-3`}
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
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-4`}
                    />
                    <input
                      value={sv.text}
                      onChange={(e) =>
                        setServicesDraft((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x)),
                        )
                      }
                      placeholder="تفاصيل الخدمة أو رابط"
                      className={`${GLASS_INPUT_COMPACT} sm:col-span-4`}
                    />
                    <button
                      type="button"
                      onClick={() => setServicesDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="grid h-9 w-9 place-items-center justify-self-end rounded-xl text-white/50 transition hover:bg-rose-500/15 hover:text-rose-300 sm:col-span-1"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={savingSupport}
                onClick={async () => {
                  if (savingSupport) return;
                  setSavingSupport(true);
                  try {
                    await saveSettings({
                      ...supportMetaDraft,
                      supportPhones: phonesDraft,
                      services: servicesDraft,
                    });
                    dirtySectionsRef.current.support = false;
                    notify('تم حفظ إعدادات خدمة العملاء والدعم والخدمات');
                  } catch (err) {
                    notify(formatAppwriteUiError(err, 'تعذّر حفظ إعدادات الدعم والخدمات'));
                  } finally {
                    setSavingSupport(false);
                  }
                }}
                className={`${GLASS_BTN_EMERALD} h-11 px-5 text-[13px] disabled:opacity-60`}
              >
                <Save size={16} />
                <span>{savingSupport ? 'جارٍ الحفظ والنشر…' : 'حفظ الدعم والخدمات'}</span>
              </button>
            </div>
          )}

          {/* 8. MANAGERS TAB (OWNER ONLY — USERNAME/PASSWORD) */}
          {tab === 'managers' && isOwner && (
            <div className="space-y-5">
              {/* Independent Username + Password Cloud Managers */}
              <div className={`${GLASS_CARD} p-5`}>
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-white/25 bg-[#800020]/50 text-white">
                    <KeyRound size={20} />
                  </span>
                  <div>
                    <h2 className="font-display text-[15px] font-extrabold text-white">
                      إضافة مديرين بصلاحيات سحابية (اسم مستخدم وكلمة مرور)
                    </h2>
                    <p className="mt-0.5 text-[12px] font-medium text-white/75">
                      أنشئ حساب دخول سحابي مستقل لكل مدير باسم مستخدم وكلمة مرور ليتمكن من الدخول وإدارة المتجر من أي جهاز مباشرة.
                    </p>
                  </div>
                </div>

                {credMgrError && (
                  <div className="mt-4 space-y-2 rounded-2xl border border-red-400/40 bg-[#800020]/45 px-4 py-3 text-[12px] font-bold text-white">
                    <p>{credMgrError}</p>
                  </div>
                )}

                <form onSubmit={handleAddCredentialManager} className="mt-4 grid gap-2.5 sm:grid-cols-12">
                  <input
                    value={newCredMgrName}
                    onChange={(e) => setNewCredMgrName(e.target.value)}
                    placeholder="اسم المدير (مثال: أحمد)"
                    className={`${GLASS_INPUT} sm:col-span-3`}
                  />
                  <input
                    required
                    value={newCredMgrUsername}
                    onChange={(e) => setNewCredMgrUsername(e.target.value)}
                    placeholder="البريد الإلكتروني أو اسم المستخدم"
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right sm:col-span-3`}
                  />
                  <input
                    type="password"
                    required
                    value={newCredMgrPass}
                    onChange={(e) => setNewCredMgrPass(e.target.value)}
                    placeholder="كلمة المرور (8 أحرف+)"
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right sm:col-span-2`}
                  />
                  <select
                    value={newCredMgrRole}
                    onChange={(e) => setNewCredMgrRole(e.target.value === 'owner' ? 'owner' : 'manager')}
                    className={`${GLASS_SELECT} sm:col-span-2`}
                  >
                    <option value="manager">مدير متجر</option>
                    <option value="owner">مالك كامل</option>
                  </select>
                  <button
                    type="submit"
                    disabled={credMgrBusy}
                    className={`${GLASS_BTN_SKY} h-11 px-4 text-[13px] sm:col-span-2`}
                  >
                    <Plus size={16} />
                    <span>{credMgrBusy ? 'جارٍ الربط...' : 'إضافة / ربط'}</span>
                  </button>
                </form>

                <div className="mt-5 divide-y divide-white/15">
                  {credentialManagers.length === 0 ? (
                    <p className="py-5 text-center text-[12.5px] font-medium text-white/60">
                      لم يتم إنشاء حسابات مديرين باسم مستخدم بعد.
                    </p>
                  ) : (
                    credentialManagers.map((mgr) => (
                      <div key={mgr.uid} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="flex items-center gap-3">
                          <span className="grid h-10 w-10 place-items-center rounded-xl border border-white/25 bg-[#800020]/50 text-white">
                            <Shield size={17} />
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-display text-[13.5px] font-extrabold text-white">
                                {mgr.name || mgr.username}
                              </p>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                                  mgr.active
                                    ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                                    : 'border-white/15 bg-white/10 text-white/60'
                                }`}
                              >
                                {mgr.active ? 'مفعّل' : 'موقوف'}
                              </span>
                            </div>
                            <p className="text-[11.5px] font-medium text-white/60" dir="ltr">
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
                            className={`${GLASS_BTN_GHOST} rounded-xl px-3 py-1.5 text-[11.5px]`}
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
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[11.5px] font-bold text-rose-300 transition hover:bg-rose-500/20"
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
            <div className={`${GLASS_CARD} p-5 md:p-6`}>
              <h2 className="font-display text-[15px] font-extrabold text-white">
                بيانات دخول المالك السحابية (اسم المستخدم وكلمة المرور)
              </h2>
              <p className="mt-1 text-[12px] font-medium text-white/60">
                تُحفظ هذه البيانات مركزيًا في Appwrite Cloud Auth، بحيث يمكنك الدخول بها من أي هاتف أو كمبيوتر أو متصفح.
              </p>

              {credsError && (
                <div className="mt-4 space-y-2 rounded-2xl border border-rose-500/35 bg-rose-500/15 px-4 py-3 text-[12.5px] font-bold text-rose-200">
                  <p>{credsError}</p>
                </div>
              )}

              {credsSuccess && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-3 text-[12.5px] font-bold text-emerald-200">
                  <Check size={16} className="shrink-0" />
                  <span>{credsSuccess}</span>
                </div>
              )}

              <form onSubmit={handleUpdateCredentials} className="mt-4 max-w-md space-y-3.5">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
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
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                    اسم المستخدم الجديد (3 أحرف على الأقل)
                  </label>
                  <input
                    required
                    autoComplete="username"
                    value={newOwnerUser}
                    onChange={(e) => setNewOwnerUser(e.target.value)}
                    placeholder="مثال: owner_newtech"
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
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
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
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
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>

                <button
                  type="submit"
                  disabled={credsBusy}
                  className={`${GLASS_BTN_SKY} h-11 px-5 text-[13px]`}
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingProduct(null);
          }}
        >
          <div className="glass-card max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/20 bg-[#160509]/95 p-5 text-white shadow-2xl backdrop-blur-2xl md:p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white">
                {editingProduct.id ? 'تعديل المنتج' : 'منتج جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="grid h-9 w-9 place-items-center rounded-xl text-white/60 transition hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">اسم المنتج</label>
                  <input
                    required
                    value={editingProduct.name || ''}
                    onChange={(e) => setEditingProduct((p) => (p ? { ...p, name: e.target.value } : p))}
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">الكود (SKU)</label>
                  <input
                    value={editingProduct.sku || ''}
                    onChange={(e) => setEditingProduct((p) => (p ? { ...p, sku: e.target.value } : p))}
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">التصنيف</label>
                  <select
                    value={editingProduct.category || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, category: e.target.value } : p))
                    }
                    className={`${GLASS_SELECT} w-full`}
                  >
                    {categoryOptions.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">السعر</label>
                  <input
                    type="number"
                    required
                    value={editingProduct.price || ''}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, price: Number(e.target.value) } : p))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">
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
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">شارة (مثال: أكثر مبيعاً)</label>
                  <input
                    value={editingProduct.badge || ''}
                    onChange={(e) => setEditingProduct((p) => (p ? { ...p, badge: e.target.value } : p))}
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">التقييم العام (من 5)</label>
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
                    className={GLASS_INPUT}
                  />
                </div>
                <div className="sm:col-span-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12px] font-extrabold text-amber-200">تقييم المالك للمنتج</p>
                      <p className="text-[11px] font-medium text-white/65">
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
                      <span className="text-[12px] font-extrabold text-amber-300 tabular-nums">
                        {editingProduct.ownerRating ? `${editingProduct.ownerRating}/5` : 'غير محدد'}
                      </span>
                    </div>
                  </div>
                </div>

                <label className="sm:col-span-2 flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-rose-400/35 bg-rose-500/10 p-3.5">
                  <div>
                    <p className="text-[12.5px] font-extrabold text-white">OUT OF STOCK – نفد المخزون</p>
                    <p className="text-[11px] font-medium text-white/70">
                      عند التفعيل: تُعرض صورة المنتج بـ Blur + عبارة OUT OF STOCK ويُعطّل زر الشراء محليًا (دون تعديل Appwrite).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.outOfStock)}
                    onChange={(e) =>
                      setEditingProduct((p) => (p ? { ...p, outOfStock: e.target.checked } : p))
                    }
                    className="h-5 w-5 shrink-0 accent-red-500"
                  />
                </label>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-white/70">الوصف</label>
                <textarea
                  rows={3}
                  value={editingProduct.desc || ''}
                  onChange={(e) => setEditingProduct((p) => (p ? { ...p, desc: e.target.value } : p))}
                  className={GLASS_INPUT}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                  المواصفات (كل سطر ميزة)
                </label>
                <textarea
                  rows={3}
                  value={prodFeaturesText}
                  onChange={(e) => setProdFeaturesText(e.target.value)}
                  className={GLASS_INPUT}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                  صور المنتج (أول صورة هي الرئيسية — اضغط على أي صورة لجعلها الرئيسية)
                </label>
                <div className="flex flex-wrap gap-2">
                  {(editingProduct.images || []).map((img, i) => (
                    <div
                      key={`${img.slice(0, 32)}-${i}`}
                      className={`relative h-20 w-20 overflow-hidden rounded-xl border-2 ${
                        i === 0 ? 'border-[#dc2626]' : 'border-white/20'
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
                        <img
                          src={img}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          onError={(ev) => {
                            ev.currentTarget.style.opacity = '0.25';
                          }}
                          className="h-full w-full object-cover"
                        />
                      </button>
                      {i === 0 && (
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#800020]/95 text-center text-[9px] font-extrabold text-white">
                          رئيسية
                        </span>
                      )}
                      <label
                        title="استبدال هذه الصورة"
                        className="absolute left-0.5 top-0.5 grid h-5 w-5 cursor-pointer place-items-center rounded-full bg-black/75 text-white hover:bg-amber-600"
                      >
                        <Upload size={10} />
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          disabled={uploadingProductImages || savingProduct}
                          onChange={(ev) => handleReplaceProductImage(i, ev)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        title="حذف الصورة"
                        onClick={() =>
                          setEditingProduct((p) =>
                            p ? { ...p, images: (p.images || []).filter((_, idx) => idx !== i) } : p,
                          )
                        }
                        className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/75 text-white hover:bg-[#dc2626]"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
                {uploadProgress && uploadingProductImages && (
                  <div className="mt-2.5 rounded-xl border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-[11.5px] font-bold text-sky-100">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        جارٍ رفع {uploadProgress.done + 1 <= uploadProgress.total ? uploadProgress.done + 1 : uploadProgress.total} من {uploadProgress.total}
                        {uploadProgress.currentName ? ` — ${uploadProgress.currentName}` : ''}
                      </span>
                      <span className="tabular-nums">
                        {Math.round((uploadProgress.done / Math.max(1, uploadProgress.total)) * 100)}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full bg-sky-400 transition-all duration-300"
                        style={{ width: `${Math.round((uploadProgress.done / Math.max(1, uploadProgress.total)) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
                {uploadFeedback && !uploadingProductImages && (
                  <div
                    className={`mt-2.5 rounded-xl border px-3 py-2 text-[11.5px] font-bold ${
                      uploadFeedback.failed.length > 0
                        ? 'border-amber-400/40 bg-amber-500/15 text-amber-100'
                        : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-100'
                    }`}
                  >
                    {uploadFeedback.uploaded > 0 && (
                      <p>تم رفع وحفظ {uploadFeedback.uploaded} صورة بنجاح — اضغط «حفظ ونشر المنتج» لاعتمادها.</p>
                    )}
                    {uploadFeedback.failed.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[11px] text-rose-200">
                        {uploadFeedback.failed.map((f, idx) => (
                          <li key={`${f.name}-${idx}`}>
                            فشل «{f.name}»: {f.reason}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <input
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="أو الصق رابط صورة…"
                    dir="ltr"
                    className={`${GLASS_INPUT_COMPACT} flex-1 text-right`}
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
                    className={`${GLASS_BTN_GHOST} rounded-xl px-3 py-2 text-[12px]`}
                  >
                    إضافة رابط
                  </button>
                  <label
                    className={`inline-flex items-center gap-1 rounded-xl border border-white/25 px-3 py-2 text-[12px] font-extrabold text-white transition ${
                      uploadingProductImages
                        ? 'cursor-not-allowed bg-[#800020]/30 opacity-70'
                        : 'cursor-pointer bg-[#800020]/60 hover:bg-[#b91c1c]'
                    }`}
                  >
                    <Upload size={13} />
                    <span>{uploadingProductImages ? 'جارٍ رفع الصور…' : 'رفع صور'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      multiple
                      disabled={uploadingProductImages || savingProduct}
                      onChange={handleProductImagesUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={uploadingProductImages || savingProduct}
                  className={`${GLASS_BTN_EMERALD} flex-1 py-3 text-[13px] disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {uploadingProductImages
                    ? 'انتظر انتهاء رفع الصور…'
                    : savingProduct
                      ? 'جارٍ الحفظ والنشر في المتجر…'
                      : 'حفظ ونشر المنتج'}
                </button>
                <button
                  type="button"
                  disabled={savingProduct}
                  onClick={() => setEditingProduct(null)}
                  className={`${GLASS_BTN_GHOST} px-5 py-3 text-[13px] disabled:opacity-50`}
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingCategory(null);
          }}
        >
          <div className="glass-card max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/20 bg-[#160509]/95 p-5 text-white shadow-2xl backdrop-blur-2xl md:p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white">
                {editingCategory.id ? 'تعديل التصنيف' : 'تصنيف جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="grid h-9 w-9 place-items-center rounded-xl text-white/60 transition hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="mt-4 space-y-3">
              {/* Category Image Picker */}
              <div className={`${GLASS_SUBCARD} p-3.5`}>
                <label className="mb-2 block text-[11.5px] font-bold text-white/75">صورة القسم</label>
                <div className="flex items-center gap-3">
                  <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/20 bg-[#800020]/45 text-white">
                    <CategoryIcon category={editingCategory} size={22} />
                  </span>
                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className={`${GLASS_BTN_SKY} cursor-pointer rounded-xl px-3 py-1.5 text-[11.5px]`}>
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
                          className={`${GLASS_BTN_GHOST} rounded-xl px-2.5 py-1.5 text-[11px]`}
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
                      className={`${GLASS_INPUT_COMPACT} w-full py-1.5 text-right`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-white/70">اسم التصنيف</label>
                <input
                  required
                  value={editingCategory.label || ''}
                  onChange={(e) =>
                    setEditingCategory((c) => (c ? { ...c, label: e.target.value } : c))
                  }
                  className={GLASS_INPUT}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-white/70">وصف مختصر</label>
                <input
                  value={editingCategory.blurb || ''}
                  onChange={(e) =>
                    setEditingCategory((c) => (c ? { ...c, blurb: e.target.value } : c))
                  }
                  className={GLASS_INPUT}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-white/70">
                  يتبع قسم رئيسي (اتركه فارغًا للقسم الرئيسي)
                </label>
                <select
                  value={editingCategory.parent || ''}
                  onChange={(e) =>
                    setEditingCategory((c) => (c ? { ...c, parent: e.target.value } : c))
                  }
                  className={`${GLASS_SELECT} w-full`}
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
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">الأيقونة الاحتياطية</label>
                  <select
                    value={editingCategory.icon || 'other'}
                    onChange={(e) =>
                      setEditingCategory((c) => (c ? { ...c, icon: e.target.value } : c))
                    }
                    className={`${GLASS_SELECT} w-full`}
                  >
                    <option value="headphones">سماعات</option>
                    <option value="amps">أمبليفاير</option>
                    <option value="accessories">ملحقات وكابلات</option>
                    <option value="other">عام</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-white/70">الترتيب</label>
                  <input
                    type="number"
                    value={editingCategory.order || 1}
                    onChange={(e) =>
                      setEditingCategory((c) => (c ? { ...c, order: Number(e.target.value) } : c))
                    }
                    className={GLASS_INPUT}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={savingCategory || uploadingCategoryImage}
                  className={`${GLASS_BTN_EMERALD} flex-1 py-3 text-[13px] disabled:opacity-60`}
                >
                  {uploadingCategoryImage
                    ? 'جارٍ رفع الصورة…'
                    : savingCategory
                      ? 'جارٍ الحفظ والنشر…'
                      : 'حفظ التصنيف'}
                </button>
                <button
                  type="button"
                  disabled={savingCategory}
                  onClick={() => setEditingCategory(null)}
                  className={`${GLASS_BTN_GHOST} px-5 py-3 text-[13px]`}
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-screen Payment Receipt Viewer Modal */}
      {receiptPreviewOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-6"
          onClick={() => setReceiptPreviewOrder(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#1a1314] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-[14.5px] font-extrabold text-white">
                    إيصال الدفع —{' '}
                    <span dir="ltr" className="tabular-nums text-amber-300">
                      {receiptPreviewOrder.orderNo}
                    </span>
                  </h3>
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10.5px] font-bold text-white/80">
                    {receiptPreviewOrder.paymentLabel}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11.5px] font-medium text-white/60">
                  {receiptPreviewOrder.customer.name} ·{' '}
                  <span dir="ltr">{receiptPreviewOrder.customer.phone}</span> ·{' '}
                  {money(receiptPreviewOrder.total)}
                  {receiptPreviewOrder.paymentRef ? ` · مرجع: ${receiptPreviewOrder.paymentRef}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setReceiptPreviewOrder(null)}
                aria-label="إغلاق"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
              >
                <X size={18} />
              </button>
            </div>

            <div className="relative flex flex-1 items-center justify-center overflow-auto bg-black/50 p-4">
              {sanitizeReceiptImageUrl(receiptPreviewOrder.paymentProof) ? (
                <img
                  src={sanitizeReceiptImageUrl(receiptPreviewOrder.paymentProof)}
                  alt={`إيصال الطلب ${receiptPreviewOrder.orderNo}`}
                  style={{ transform: `scale(${receiptZoom})`, transformOrigin: 'center center' }}
                  className="max-h-[68vh] w-auto rounded-lg object-contain transition-transform duration-150"
                />
              ) : (
                <p className="text-[13px] font-bold text-white/70">تعذّر عرض صورة الإيصال</p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 bg-[#150f10] px-4 py-3 sm:px-5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReceiptZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                  title="تصغير"
                  className="grid h-9 w-9 place-items-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
                >
                  <ZoomOut size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptZoom(1)}
                  className="h-9 rounded-xl border border-white/15 bg-white/10 px-2.5 text-[11.5px] font-bold text-white hover:bg-white/20"
                >
                  {Math.round(receiptZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                  title="تكبير"
                  className="grid h-9 w-9 place-items-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
                >
                  <ZoomIn size={16} />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {receiptOpenUrl && (
                  <a
                    href={receiptOpenUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-[12px] font-extrabold text-white transition hover:bg-white/20"
                  >
                    <ExternalLink size={14} />
                    <span>فتح في تبويب جديد</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await downloadReceiptImage(
                      receiptPreviewOrder.paymentProof,
                      receiptPreviewOrder.orderNo,
                    );
                    notify(ok ? 'تم بدء حفظ صورة الإيصال' : 'تعذّر حفظ صورة الإيصال');
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#800020] to-[#dc2626] px-4 text-[12px] font-extrabold text-white shadow-lg transition hover:brightness-110"
                >
                  <Download size={14} />
                  <span>حفظ الصورة</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
