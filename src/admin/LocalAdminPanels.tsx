import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CreditCard,
  Eye,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductImage } from '../components/StoreUI';
import { resolveNewYearOffer } from '../lib/newYearOffer';
import {
  PAYMENT_LOGO_PRESETS,
  getMethodTargetUrl,
  getSuggestedReturnUrl,
  isCodPaymentMethod,
  sanitizeExternalPaymentUrl,
  sanitizePaymentLogo,
  sortPaymentMethods,
} from '../lib/paymentMethods';
import NewYearOffersPage from '../pages/NewYearOffersPage';
import type { NewYearOfferConfig, PaymentMethod, Product } from '../types';

const GLASS_CARD =
  'rounded-2xl border border-white/20 bg-white/[0.08] backdrop-blur-xl shadow-[0_20px_50px_-20px_rgba(0,0,0,0.75)]';
const GLASS_INPUT =
  'w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-[13px] font-medium text-white placeholder:text-white/45 focus:border-red-400/60 focus:bg-white/15 focus:outline-none';
const GLASS_BTN_CRIMSON =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#800020] to-[#dc2626] px-4 py-2.5 text-[12.5px] font-extrabold text-white shadow-lg shadow-red-950/50 transition hover:brightness-110 disabled:opacity-60';
const GLASS_BTN_GHOST =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-[12px] font-bold text-white/90 transition hover:bg-white/15 disabled:opacity-50';

export function NewYearOffersAdminPanel() {
  const { settings, products, localImagesList, saveNewYearOffer, money, notify } = useStore();
  const [draftState, setDraftState] = useState<NewYearOfferConfig>(() =>
    resolveNewYearOffer(settings.newYearOffer, settings.heroImage),
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const [productPickerQuery, setProductPickerQuery] = useState('');

  const draft = draftState;
  const setDraft: React.Dispatch<React.SetStateAction<NewYearOfferConfig>> = (updater) => {
    setIsDirty(true);
    setDraftState(updater);
  };

  useEffect(() => {
    if (!isDirty) {
      setDraftState(resolveNewYearOffer(settings.newYearOffer, settings.heroImage));
    }
  }, [settings.newYearOffer, settings.heroImage, isDirty]);

  const productByRef = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (p.id) map.set(p.id, p);
      if (p.sku) map.set(p.sku, p);
    });
    return map;
  }, [products]);

  const selectedProducts = useMemo(() => {
    const list: Array<{ id: string; product: Product | null }> = [];
    const seen = new Set<string>();
    for (const ref of draft.featuredProductIds) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      list.push({ id: ref, product: productByRef.get(ref) || null });
    }
    return list;
  }, [draft.featuredProductIds, productByRef]);

  const availableProducts = useMemo(() => {
    const selectedSet = new Set(draft.featuredProductIds);
    const q = productPickerQuery.trim().toLowerCase();
    return products
      .filter((p) => !selectedSet.has(p.sku) && !selectedSet.has(p.id))
      .filter((p) => {
        if (!q) return true;
        return `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q);
      })
      .slice(0, 16);
  }, [products, draft.featuredProductIds, productPickerQuery]);

  const localImages = useMemo(() => {
    if (localImagesList.length > 0) return localImagesList;
    const set = new Set<string>();
    if (settings.heroImage) set.add(settings.heroImage);
    products.forEach((p) => {
      if (p.image && p.image.startsWith('/store-images/')) set.add(p.image);
    });
    return Array.from(set).sort();
  }, [localImagesList, settings.heroImage, products]);

  const moveFeatured = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.featuredProductIds.length) return;
    setDraft((prev) => {
      const next = [...prev.featuredProductIds];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return { ...prev, featuredProductIds: next };
    });
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await saveNewYearOffer(draft);
      setIsDirty(false);
      notify('تم حفظ ونشر إعدادات صفحة رأس السنة 2027 محليًا بنجاح');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر حفظ الإعدادات');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className={`p-5 ${GLASS_CARD}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-[16px] font-extrabold text-white">
              <Sparkles size={18} className="text-amber-300" />
              <span>إدارة الصفحة الرئيسية والعروض (رأس السنة 2027)</span>
            </h2>
            <p className="mt-1 text-[11.5px] font-medium text-white/75">
              تُحفظ الإعدادات محليًا داخل المشروع دون أي اتصال أو كتابة على Appwrite. عند إيقاف الحملة تنتقل الصفحة الرئيسية / تلقائيًا إلى المتجر /shop.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setPreviewOpen(true)} className={GLASS_BTN_GHOST}>
              <Eye size={15} />
              <span>معاينة قبل النشر</span>
            </button>
            <button type="button" disabled={saving} onClick={handleSave} className={GLASS_BTN_CRIMSON}>
              <Save size={15} />
              <span>{saving ? 'جارٍ النشر...' : 'حفظ ونشر الصفحة'}</span>
            </button>
          </div>
        </div>

        {/* Enable/Disable & Dates */}
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/20 bg-white/[0.06] px-4 py-3">
            <div>
              <p className="text-[12.5px] font-extrabold text-white">تفعيل صفحة العروض</p>
              <p className="text-[10.5px] font-medium text-white/65">
                {draft.enabled ? 'تظهر كواجهة رئيسية /' : 'مغلقة (تظهر /shop)'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
              className="h-5 w-5 accent-red-500"
            />
          </label>

          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">تاريخ بداية الحملة (اختياري)</label>
            <input
              type="date"
              value={draft.startDate}
              onChange={(e) => setDraft((d) => ({ ...d, startDate: e.target.value }))}
              dir="ltr"
              className={`${GLASS_INPUT} text-right`}
            />
          </div>

          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">تاريخ نهاية الحملة (اختياري)</label>
            <input
              type="date"
              value={draft.endDate}
              onChange={(e) => setDraft((d) => ({ ...d, endDate: e.target.value }))}
              dir="ltr"
              className={`${GLASS_INPUT} text-right`}
            />
          </div>
        </div>

        {/* Texts */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">شارة الحملة</label>
            <input
              value={draft.badgeText}
              onChange={(e) => setDraft((d) => ({ ...d, badgeText: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">العنوان الرئيسي</label>
            <input
              value={draft.title}
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">الوصف</label>
            <textarea
              rows={2}
              value={draft.subtitle}
              onChange={(e) => setDraft((d) => ({ ...d, subtitle: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">نص زر العروض الرئيسي</label>
            <input
              value={draft.heroCtaLabel}
              onChange={(e) => setDraft((d) => ({ ...d, heroCtaLabel: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">رابط زر العروض</label>
            <input
              value={draft.heroCtaLink}
              onChange={(e) => setDraft((d) => ({ ...d, heroCtaLink: e.target.value }))}
              dir="ltr"
              placeholder="#offers-grid"
              className={`${GLASS_INPUT} text-right`}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">نص زر دخول المتجر</label>
            <input
              value={draft.enterStoreLabel}
              onChange={(e) => setDraft((d) => ({ ...d, enterStoreLabel: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">رابط زر دخول المتجر</label>
            <input
              value={draft.enterStoreLink}
              onChange={(e) => setDraft((d) => ({ ...d, enterStoreLink: e.target.value }))}
              dir="ltr"
              placeholder="/shop"
              className={`${GLASS_INPUT} text-right`}
            />
          </div>
        </div>

        {/* Section Titles & Visibility */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([
            ['hero', 'قسم البانر الرئيسي (رأس السنة والكرسماس)'],
            ['categories', 'أقسام المتجر الدائرية (3D Glass)'],
          ] as const).map(([key, label]) => (
            <label
              key={key}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5"
            >
              <span className="text-[12px] font-bold text-white">{label}</span>
              <input
                type="checkbox"
                checked={draft.sections[key]}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    sections: { ...d.sections, [key]: e.target.checked },
                  }))
                }
                className="h-4 w-4 accent-red-500"
              />
            </label>
          ))}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">عنوان قسم العروض</label>
            <input
              value={draft.offersSectionTitle}
              onChange={(e) => setDraft((d) => ({ ...d, offersSectionTitle: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">عنوان الأكثر مبيعًا</label>
            <input
              value={draft.bestSellersTitle}
              onChange={(e) => setDraft((d) => ({ ...d, bestSellersTitle: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">عنوان التصنيفات</label>
            <input
              value={draft.categoriesTitle}
              onChange={(e) => setDraft((d) => ({ ...d, categoriesTitle: e.target.value }))}
              className={GLASS_INPUT}
            />
          </div>
        </div>

        {/* Colors */}
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">اللون الأساسي (أحمر المتجر)</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.primaryColor}
                onChange={(e) => setDraft((d) => ({ ...d, primaryColor: e.target.value }))}
                className="h-10 w-12 cursor-pointer rounded-lg border border-white/20 bg-transparent"
              />
              <input
                value={draft.primaryColor}
                onChange={(e) => setDraft((d) => ({ ...d, primaryColor: e.target.value }))}
                dir="ltr"
                className={GLASS_INPUT}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">لون التمييز (الذهبي الفاخر)</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.accentColor}
                onChange={(e) => setDraft((d) => ({ ...d, accentColor: e.target.value }))}
                className="h-10 w-12 cursor-pointer rounded-lg border border-white/20 bg-transparent"
              />
              <input
                value={draft.accentColor}
                onChange={(e) => setDraft((d) => ({ ...d, accentColor: e.target.value }))}
                dir="ltr"
                className={GLASS_INPUT}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11.5px] font-bold text-white/75">لون الخلفية (أحمر فاتح / أبيض / داكن)</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.bgColor}
                onChange={(e) => setDraft((d) => ({ ...d, bgColor: e.target.value }))}
                className="h-10 w-12 cursor-pointer rounded-lg border border-white/20 bg-transparent"
              />
              <input
                value={draft.bgColor}
                onChange={(e) => setDraft((d) => ({ ...d, bgColor: e.target.value }))}
                dir="ltr"
                className={GLASS_INPUT}
              />
            </div>
          </div>
        </div>

        {/* Local Banner Image Picker */}
        <div className="mt-5 rounded-xl border border-white/15 bg-white/[0.05] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {draft.bannerImage ? (
                <img
                  src={draft.bannerImage}
                  alt=""
                  className="h-16 w-24 rounded-xl object-cover ring-1 ring-white/20"
                />
              ) : null}
              <div>
                <p className="text-[13px] font-extrabold text-white">صورة البانر الرئيسية (محلية)</p>
                <p className="mt-0.5 text-[11px] font-medium text-white/65" dir="ltr">
                  {draft.bannerImage || 'لم تُحدد صورة'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setImagePickerOpen((v) => !v)}
              className={GLASS_BTN_GHOST}
            >
              <ImageIcon size={15} />
              <span>{imagePickerOpen ? 'إغلاق المعرض' : `اختيار من الصور المحلية (${localImages.length})`}</span>
            </button>
          </div>

          {imagePickerOpen && (
            <div className="mt-4 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto rounded-xl bg-black/30 p-3 sm:grid-cols-5 md:grid-cols-7">
              {localImages.map((src) => {
                const picked = draft.bannerImage === src;
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => {
                      setDraft((d) => ({ ...d, bannerImage: src }));
                      setImagePickerOpen(false);
                    }}
                    className={`relative aspect-square overflow-hidden rounded-lg border-2 transition ${
                      picked ? 'border-amber-400 ring-2 ring-amber-300/60' : 'border-white/15 hover:border-white/50'
                    }`}
                  >
                    <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    {picked && (
                      <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-amber-400 text-black">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Featured Offer Products Selection & Reorder */}
      <div className={`p-5 ${GLASS_CARD}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[15px] font-extrabold text-white">
              منتجات العروض المختارة ({selectedProducts.length})
            </h3>
            <p className="mt-0.5 text-[11.5px] font-medium text-white/70">
              اختر المنتجات الحقيقية من الكتالوج المحلي ورتب ظهورها في صفحة رأس السنة 2027.
            </p>
          </div>
          <button type="button" disabled={saving} onClick={handleSave} className={GLASS_BTN_CRIMSON}>
            <Save size={14} />
            <span>حفظ الترتيب والنشر</span>
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {selectedProducts.length === 0 ? (
            <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-[12px] text-white/65">
              لم تحدد منتجات إضافية — ستعرض صفحة عروض 2027 تلقائيًا باقات قسم عروض ساوند سيستم الرسمية (26 باقة).
            </p>
          ) : (
            selectedProducts.map(({ id, product }, idx) => (
              <div
                key={id}
                className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2"
              >
                <div className="flex shrink-0 flex-col gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveFeatured(idx, -1)}
                    aria-label="تحريك لأعلى"
                    className="grid h-5 w-6 place-items-center rounded bg-white/10 text-white hover:bg-red-600/60 disabled:opacity-30"
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === selectedProducts.length - 1}
                    onClick={() => moveFeatured(idx, 1)}
                    aria-label="تحريك لأسفل"
                    className="grid h-5 w-6 place-items-center rounded bg-white/10 text-white hover:bg-red-600/60 disabled:opacity-30"
                  >
                    <ArrowDown size={11} />
                  </button>
                </div>
                {product ? (
                  <ProductImage src={product.image} alt={product.name} className="h-11 w-11 shrink-0 rounded-lg" />
                ) : (
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-white/10 text-[10px] text-white/50">
                    محذوف
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-white">
                    {product ? product.name : `معرّف غير متاح: ${id}`}
                  </p>
                  <p className="text-[11px] font-medium text-white/65 tabular-nums">
                    {product ? `${money(product.price)} · ${product.sku}` : id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      featuredProductIds: d.featuredProductIds.filter((x) => x !== id),
                    }))
                  }
                  aria-label="إزالة من العروض"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-white/75 hover:bg-red-600/70 hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Add products picker */}
        <div className="mt-5 border-t border-white/15 pt-4">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/50" />
            <input
              value={productPickerQuery}
              onChange={(e) => setProductPickerQuery(e.target.value)}
              placeholder="ابحث لإضافة منتج إلى عروض 2027 (الاسم أو الكود SKU)..."
              className={`${GLASS_INPUT} pr-9`}
            />
          </div>
          <div className="mt-3 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
            {availableProducts.map((p) => (
              <div
                key={p.id || p.sku}
                className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-black/25 p-2"
              >
                <ProductImage src={p.image} alt={p.name} className="h-10 w-10 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] font-bold text-white">{p.name}</p>
                  <p className="text-[10.5px] font-medium text-white/60 tabular-nums">
                    {money(p.price)} · {p.sku}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      featuredProductIds: [...d.featuredProductIds, p.sku || p.id],
                    }))
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-red-600/80 px-2.5 text-[11px] font-extrabold text-white hover:bg-red-500"
                >
                  <Plus size={12} />
                  <span>إضافة</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Preview Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-[95] flex flex-col bg-black/85 backdrop-blur-sm"
          dir="rtl"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/15 bg-[#160509] px-4 py-3 text-white">
            <span className="font-display text-[14px] font-extrabold">
              معاينة حية لصفحة رأس السنة 2027 (قبل النشر)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await handleSave();
                  setPreviewOpen(false);
                }}
                className={GLASS_BTN_CRIMSON}
              >
                <Save size={14} />
                <span>نشر الآن</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-white hover:bg-white/20"
              >
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto bg-white">
            <NewYearOffersPage overrideConfig={draft} />
          </div>
        </div>
      )}
    </div>
  );
}

export function ProductTrashBinPanel() {
  const {
    trashedProducts,
    restoreProductsFromTrash,
    permanentlyDeleteFromTrash,
    money,
    notify,
  } = useStore();
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Two-step inline double confirmation for permanent local delete (no window.confirm).
  const [confirmStep1Id, setConfirmStep1Id] = useState<string | null>(null);
  const [confirmStep2Id, setConfirmStep2Id] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trashedProducts.filter((entry) => {
      if (!q) return true;
      return `${entry.product.name} ${entry.product.sku} ${entry.product.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [trashedProducts, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRestore = async (ids: string[] | 'all') => {
    setBusy(true);
    try {
      await restoreProductsFromTrash(ids);
      setSelectedIds(new Set());
      notify(ids === 'all' ? 'تم استرجاع جميع المنتجات إلى المتجر' : 'تم استرجاع المنتج بنجاح بنفس المعرّف');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر الاسترجاع');
    } finally {
      setBusy(false);
    }
  };

  const handlePermanentDelete = async (id: string) => {
    setBusy(true);
    try {
      await permanentlyDeleteFromTrash(id);
      setConfirmStep1Id(null);
      setConfirmStep2Id(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      notify('تم الحذف النهائي المحلي للمنتج (لم يُحذف من Appwrite)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر الحذف النهائي المحلي');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className={`p-5 ${GLASS_CARD}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-[16px] font-extrabold text-white">
              <Trash2 size={18} className="text-red-300" />
              <span>سلة محذوفات المنتجات ({trashedProducts.length})</span>
            </h2>
            <p className="mt-1 text-[11.5px] font-medium text-white/75">
              سلة خاصة بالإدارة فقط ولا تظهر للعملاء. الحذف هنا محلي (Soft Delete) دون إرسال أي طلب حذف إلى Appwrite، ويُمنع عودة المنتجات المحذوفة عند إعادة تحميل البيانات.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRestore(Array.from(selectedIds))}
                className={GLASS_BTN_CRIMSON}
              >
                <RotateCcw size={14} />
                <span>استرجاع المحدد ({selectedIds.size})</span>
              </button>
            )}
            {trashedProducts.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRestore('all')}
                className={GLASS_BTN_GHOST}
              >
                <RotateCcw size={14} />
                <span>استرجاع الكل</span>
              </button>
            )}
          </div>
        </div>

        <div className="relative mt-4">
          <Search size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/50" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث داخل سلة المحذوفات..."
            className={`${GLASS_INPUT} pr-9`}
          />
        </div>

        <div className="mt-4 space-y-2.5">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-10 text-center text-[13px] font-bold text-white/60">
              {trashedProducts.length === 0
                ? 'سلة المحذوفات فارغة حاليًا.'
                : 'لا توجد منتجات مطابقة للبحث.'}
            </div>
          ) : (
            filtered.map((entry) => {
              const p = entry.product;
              const pid = p.id || p.sku;
              const isSelected = selectedIds.has(pid);
              const isStep1 = confirmStep1Id === pid;
              const isStep2 = confirmStep2Id === pid;
              return (
                <div
                  key={pid}
                  className="rounded-2xl border border-white/15 bg-white/[0.06] p-3"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(pid)}
                      aria-label={`تحديد ${p.name}`}
                      className="h-4 w-4 accent-red-500"
                    />
                    <ProductImage src={p.image} alt={p.name} className="h-14 w-14 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-[13.5px] font-extrabold text-white">
                        {p.name}
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-white/70 tabular-nums">
                        {money(p.price)} · SKU: <span dir="ltr">{p.sku}</span>
                      </p>
                      <p className="mt-0.5 text-[10.5px] font-medium text-white/55">
                        تاريخ الحذف المحلي: {new Date(entry.deletedAt).toLocaleString('ar-EG')}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRestore([pid])}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 text-[11.5px] font-extrabold text-emerald-200 transition hover:bg-emerald-500/25"
                      >
                        <RotateCcw size={13} />
                        <span>استرجاع</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmStep2Id(null);
                          setConfirmStep1Id(isStep1 ? null : pid);
                        }}
                        className="inline-flex h-9 items-center gap-1 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 text-[11.5px] font-extrabold text-rose-200 transition hover:bg-rose-500/25"
                      >
                        <Trash2 size={13} />
                        <span>حذف نهائي محلي</span>
                      </button>
                    </div>
                  </div>

                  {/* Step 1 confirmation */}
                  {isStep1 && !isStep2 && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-[12px]">
                      <span className="flex items-center gap-1.5 font-bold text-amber-200">
                        <AlertTriangle size={14} />
                        <span>تأكيد أول: هل تريد إزالة "{p.name}" نهائيًا من سلة المحذوفات المحلية؟</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmStep2Id(pid)}
                          className="rounded-lg bg-amber-500 px-3 py-1 font-extrabold text-slate-950"
                        >
                          متابعة للتأكيد الثاني
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmStep1Id(null)}
                          className="rounded-lg px-2.5 py-1 font-bold text-white/75 hover:bg-white/10"
                        >
                          تراجع
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Step 2 double confirmation */}
                  {isStep2 && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-400/50 bg-rose-600/20 px-3 py-2 text-[12px]">
                      <span className="font-extrabold text-rose-100">
                        تأكيد نهائي: سيُزال المنتج محليًا ولن يمكن استرجاعه من السلة (تظل بياناته الأصلية في Appwrite دون تغيير).
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handlePermanentDelete(pid)}
                          className="rounded-lg bg-rose-600 px-3 py-1 font-extrabold text-white hover:bg-rose-500"
                        >
                          نعم، تأكيد الحذف النهائي المحلي
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmStep1Id(null);
                            setConfirmStep2Id(null);
                          }}
                          className="rounded-lg px-2.5 py-1 font-bold text-white/80 hover:bg-white/10"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function PaymentMethodsAdminPanel() {
  const { settings, products, localImagesList, savePaymentMethodsLocal, notify } = useStore();
  const [draft, setDraft] = useState<PaymentMethod[]>(() => sortPaymentMethods(settings.paymentMethods || []));
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [logoPickerIndex, setLogoPickerIndex] = useState<number | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!isDirty) {
      setDraft(sortPaymentMethods(settings.paymentMethods || []));
    }
  }, [settings.paymentMethods, isDirty]);

  const localLogoOptions = useMemo(() => {
    const presetUrls = PAYMENT_LOGO_PRESETS.map((p) => p.url);
    const set = new Set<string>(presetUrls);
    localImagesList.forEach((p) => {
      if (p.startsWith('/store-images/')) set.add(p);
    });
    products.forEach((p) => {
      if (p.image && p.image.startsWith('/store-images/')) set.add(p.image);
    });
    return Array.from(set);
  }, [localImagesList, products]);

  const updateMethod = (idx: number, patch: Partial<PaymentMethod>) => {
    setIsDirty(true);
    setSaveFeedback(null);
    setDraft((prev) =>
      prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)),
    );
  };

  const moveMethod = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.length) return;
    setIsDirty(true);
    setSaveFeedback(null);
    setDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((m, i) => ({ ...m, order: i + 1 }));
    });
  };

  const addMethod = (preset?: { key: string; label: string; logo: string; hint: string; passOrderParams: boolean }) => {
    const existingKeys = new Set(draft.map((m) => m.key));
    const key = preset && !existingKeys.has(preset.key)
      ? preset.key
      : `pay_${Date.now().toString(36)}`;
    const isCod = key.toLowerCase().trim() === 'cod';
    const nextItem: PaymentMethod = {
      key,
      label: preset?.label || 'وسيلة دفع جديدة',
      hint: preset?.hint || '',
      details: '',
      logo: preset?.logo || PAYMENT_LOGO_PRESETS[0].url,
      paymentUrl: '',
      checkoutUrl: '',
      returnUrl: '',
      passOrderParams: preset?.passOrderParams ?? true,
      proof: !isCod,
      // Strict safety: new non-COD methods start disabled until Admin enters a real valid URL or transfer details.
      enabled: isCod,
      order: draft.length + 1,
    };
    setIsDirty(true);
    setSaveFeedback(null);
    setDraft((prev) => [...prev, nextItem]);
    notify(
      nextItem.enabled
        ? `تمت إضافة "${nextItem.label}"`
        : `تمت إضافة "${nextItem.label}" (غير مفعّلة حتى تُدخل رابط دفع صالح أو رقم تحويل)`,
    );
  };

  const handleToggleEnabled = (idx: number, nextEnabled: boolean) => {
    const method = draft[idx];
    if (!method) return;
    const hasManual = Boolean(method.details?.trim());
    if (nextEnabled && !isCodPaymentMethod(method) && !getMethodTargetUrl(method) && !hasManual) {
      notify('أضف رابط دفع صالح (https://) أو تفاصيل تحويل حقيقية (مثل رقم المحفظة) قبل تفعيل هذه الوسيلة');
      return;
    }
    updateMethod(idx, { enabled: nextEnabled });
  };

  const handleSave = async () => {
    setSaveFeedback(null);
    // Validate URLs strictly before saving.
    for (const m of draft) {
      if (m.paymentUrl?.trim() && !sanitizeExternalPaymentUrl(m.paymentUrl)) {
        const msg = `رابط الدفع المباشر غير صالح في "${m.label}" (يجب أن يبدأ بـ https:// أو http://)`;
        setSaveFeedback({ type: 'error', text: msg });
        notify(msg);
        return;
      }
      if (m.checkoutUrl?.trim() && !sanitizeExternalPaymentUrl(m.checkoutUrl)) {
        const msg = `رابط Checkout غير صالح في "${m.label}" (يجب أن يبدأ بـ https:// أو http://)`;
        setSaveFeedback({ type: 'error', text: msg });
        notify(msg);
        return;
      }
      if (m.returnUrl?.trim() && !sanitizeExternalPaymentUrl(m.returnUrl)) {
        const msg = `رابط العودة غير صالح في "${m.label}" (يجب أن يبدأ بـ https:// أو http://)`;
        setSaveFeedback({ type: 'error', text: msg });
        notify(msg);
        return;
      }
    }

    const normalized: PaymentMethod[] = draft.map((m, idx) => {
      const isCod = isCodPaymentMethod(m);
      const paymentUrl = sanitizeExternalPaymentUrl(m.paymentUrl);
      const checkoutUrl = sanitizeExternalPaymentUrl(m.checkoutUrl);
      const returnUrl = sanitizeExternalPaymentUrl(m.returnUrl);
      const hasLink = Boolean(paymentUrl || checkoutUrl);
      const hasManual = Boolean(String(m.details || '').trim());
      return {
        ...m,
        key: m.key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || `pay_${idx + 1}`,
        label: m.label.trim() || `وسيلة دفع ${idx + 1}`,
        logo: sanitizePaymentLogo(m.logo, m.key),
        paymentUrl,
        checkoutUrl,
        returnUrl,
        passOrderParams: Boolean(m.passOrderParams),
        proof: isCod ? false : Boolean(m.proof),
        enabled: isCod ? Boolean(m.enabled) : Boolean(m.enabled) && (hasLink || hasManual),
        order: idx + 1,
      };
    });

    setSaving(true);
    try {
      await savePaymentMethodsLocal(normalized);
      setIsDirty(false);
      const okMsg = 'تم حفظ طرق الدفع وتحديث الكاش فورًا للعملاء';
      setSaveFeedback({ type: 'success', text: okMsg });
      notify(okMsg);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'تعذّر حفظ طرق الدفع';
      setSaveFeedback({ type: 'error', text: errMsg });
      notify(errMsg);
    } finally {
      setSaving(false);
    }
  };

  const suggestedReturn =
    typeof window !== 'undefined' ? getSuggestedReturnUrl(window.location.origin) : '/checkout?payment_return=1';

  return (
    <div className={`${GLASS_CARD} space-y-5 p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold text-amber-300">
            <CreditCard size={14} />
            <span>Appwrite كمصدر أساسي + Server Cache فوري</span>
          </div>
          <h3 className="font-display mt-1 text-[16px] font-extrabold text-white">
            بطاقات طرق الدفع والشعارات والروابط
          </h3>
          <p className="mt-0.5 text-[11.5px] font-medium text-white/60">
            تُحفظ الإعدادات في Appwrite (المستند الرئيسي <span dir="ltr">store_settings/main</span>) ويُحدّث الكاش مباشرة بعد كل حفظ ليظهر التغيير للعملاء فورًا.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => addMethod()}
            className={GLASS_BTN_GHOST}
          >
            <Plus size={14} />
            <span>إضافة وسيلة دفع</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className={GLASS_BTN_CRIMSON}
          >
            <Save size={14} />
            <span>{saving ? 'جارٍ الحفظ والنشر…' : 'حفظ ونشر طرق الدفع'}</span>
          </button>
        </div>
      </div>

      {saveFeedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-[12px] font-bold ${
            saveFeedback.type === 'success'
              ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-100'
              : 'border-rose-400/40 bg-rose-500/15 text-rose-100'
          }`}
        >
          <span>{saveFeedback.text}</span>
          <button
            type="button"
            onClick={() => setSaveFeedback(null)}
            className="text-white/70 hover:text-white"
            aria-label="إغلاق"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Quick Presets */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/20 p-3">
        <span className="text-[11px] font-bold text-white/60">إضافة سريعة:</span>
        {[
          { key: 'instapay', label: 'InstaPay', logo: '/assets/aistudio/1797762180968_bfa9556b.jpg', hint: 'الدفع الفوري عبر انستا باي', passOrderParams: false },
          { key: 'fawry', label: 'Fawry', logo: '/assets/aistudio/1797762182097_d2a5e6c9.jpg', hint: 'الدفع الإلكتروني عبر فوري', passOrderParams: true },
          { key: 'vodafone_cash', label: 'Vodafone Cash', logo: '/assets/aistudio/1797762183629_f216a986.jpg', hint: 'الدفع الفوري عبر فودافون كاش', passOrderParams: false },
          { key: 'cod', label: 'الدفع عند الاستلام', logo: '/store-images/payments/cod.svg', hint: 'الدفع عند استلام الطلب', passOrderParams: false },
        ].map((preset) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => addMethod(preset)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white/90 transition hover:bg-white/20"
          >
            <Plus size={11} />
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      {/* Payment Method Editors */}
      <div className="space-y-3.5">
        {draft.map((m, idx) => {
          const isCod = isCodPaymentMethod(m);
          const hasValidTarget = Boolean(getMethodTargetUrl(m));
          const hasManualDetails = Boolean(String(m.details || '').trim());
          const logoSrc = sanitizePaymentLogo(m.logo, m.key);
          const urlWarning = !isCod && !hasValidTarget && !hasManualDetails;

          return (
            <div
              key={`${m.key}-${idx}`}
              className="space-y-3 rounded-2xl border border-white/15 bg-white/[0.06] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setLogoPickerIndex(idx)}
                    title="تغيير الشعار المحلي"
                    className="group relative h-12 w-24 shrink-0 overflow-hidden rounded-xl border border-white/25 bg-white p-0.5 transition hover:border-red-400"
                  >
                    {logoSrc ? (
                      <img src={logoSrc} alt={m.label} className="h-full w-full rounded-lg object-contain" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-[#1a1818]">
                        <ImageIcon size={18} />
                      </div>
                    )}
                    <span className="absolute inset-0 grid place-items-center bg-black/55 text-[10px] font-bold text-white opacity-0 transition group-hover:opacity-100">
                      اختيار شعار
                    </span>
                  </button>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-extrabold text-white">{m.label || m.key}</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                          m.enabled && (isCod || hasValidTarget || hasManualDetails)
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        {m.enabled && hasValidTarget
                          ? 'مفعّلة (رابط مباشر)'
                          : m.enabled && !isCod && hasManualDetails
                            ? 'مفعّلة (تحويل يدوي)'
                            : m.enabled && isCod
                              ? 'مفعّلة'
                              : urlWarning
                                ? 'معطّلة (أضف رابطًا أو رقم تحويل)'
                                : 'معطّلة'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10.5px] font-medium text-white/50" dir="ltr">
                      key: {m.key} · order: {idx + 1}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveMethod(idx, -1)}
                    title="تحريك للأعلى"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/10 text-white/80 hover:bg-white/20 disabled:opacity-35"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === draft.length - 1}
                    onClick={() => moveMethod(idx, 1)}
                    title="تحريك للأسفل"
                    className="grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/10 text-white/80 hover:bg-white/20 disabled:opacity-35"
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogoPickerIndex(idx)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-[11px] font-bold text-white/85 hover:bg-white/20"
                  >
                    <ImageIcon size={12} />
                    <span>الشعار</span>
                  </button>
                  {confirmDeleteIdx === idx ? (
                    <div className="flex items-center gap-1 rounded-lg bg-rose-950/90 px-2 py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsDirty(true);
                          setSaveFeedback(null);
                          setDraft((prev) => prev.filter((_, i) => i !== idx));
                          setConfirmDeleteIdx(null);
                        }}
                        className="text-[10.5px] font-extrabold text-rose-200 hover:text-white"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteIdx(null)}
                        className="text-[10.5px] font-bold text-white/60 hover:text-white"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteIdx(idx)}
                      title="حذف الوسيلة"
                      className="grid h-8 w-8 place-items-center rounded-lg text-white/55 hover:bg-rose-500/20 hover:text-rose-200"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              {urlWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11.5px] font-bold text-amber-200">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <span>
                    لا يوجد رابط دفع فعلي لهذه الوسيلة بعد — تبقى غير مفعّلة للعملاء حتى تضيف رابط دفع مباشر أو رابط Checkout صالح يبدأ بـ https://.
                  </span>
                </div>
              )}

              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/65">اسم الوسيلة</label>
                  <input
                    value={m.label}
                    onChange={(e) => updateMethod(idx, { label: e.target.value })}
                    placeholder="مثال: InstaPay"
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/65">الوصف المختصر</label>
                  <input
                    value={m.hint}
                    onChange={(e) => updateMethod(idx, { hint: e.target.value })}
                    placeholder="وصف سريع يظهر للعميل"
                    className={GLASS_INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-white/65">مسار الشعار المحلي</label>
                  <input
                    value={m.logo || ''}
                    onChange={(e) => updateMethod(idx, { logo: e.target.value })}
                    placeholder="/assets/aistudio/1797762180968_bfa9556b.jpg"
                    dir="ltr"
                    className={`${GLASS_INPUT} text-right`}
                  />
                </div>
              </div>

              {!isCod && (
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/65">
                      رابط الدفع المباشر (Payment URL)
                    </label>
                    <input
                      value={m.paymentUrl || ''}
                      onChange={(e) => updateMethod(idx, { paymentUrl: e.target.value })}
                      placeholder="https://..."
                      dir="ltr"
                      className={`${GLASS_INPUT} text-right`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/65">
                      رابط صفحة الدفع (Checkout URL)
                    </label>
                    <input
                      value={m.checkoutUrl || ''}
                      onChange={(e) => updateMethod(idx, { checkoutUrl: e.target.value })}
                      placeholder="https://..."
                      dir="ltr"
                      className={`${GLASS_INPUT} text-right`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-white/65">
                      رابط العودة للمتجر (Return URL)
                    </label>
                    <input
                      value={m.returnUrl || ''}
                      onChange={(e) => updateMethod(idx, { returnUrl: e.target.value })}
                      placeholder={suggestedReturn}
                      dir="ltr"
                      className={`${GLASS_INPUT} text-right`}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-bold text-white/65">
                  تفاصيل الدفع / ملاحظات للعميل (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={m.details}
                  onChange={(e) => updateMethod(idx, { details: e.target.value })}
                  placeholder="أرقام المحافظ أو تعليمات التحويل بدون أي بيانات سرية"
                  className={GLASS_INPUT}
                />
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1 text-[11.5px] font-bold text-white/80">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    onChange={(e) => handleToggleEnabled(idx, e.target.checked)}
                    className="accent-[#dc2626]"
                  />
                  <span>مفعّلة للعملاء</span>
                </label>

                {!isCod && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(m.proof)}
                      onChange={(e) => updateMethod(idx, { proof: e.target.checked })}
                      className="accent-[#dc2626]"
                    />
                    <span>إتاحة رقم العملية / صورة الإيصال</span>
                  </label>
                )}

                {!isCod && (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(m.passOrderParams)}
                      onChange={(e) => updateMethod(idx, { passOrderParams: e.target.checked })}
                      className="accent-[#dc2626]"
                    />
                    <span>تمرير رقم الطلب والمبلغ في الرابط (إن كان المزوّد يدعم)</span>
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Save Button */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/15 pt-4">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className={`${GLASS_BTN_CRIMSON} h-11 px-6 text-[13px]`}
        >
          <Save size={15} />
          <span>{saving ? 'جارٍ الحفظ والنشر…' : 'حفظ ونشر طرق الدفع'}</span>
        </button>
      </div>

      {/* Local Logo Picker Modal */}
      {logoPickerIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setLogoPickerIndex(null)}
        >
          <div
            className="max-h-[82vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-white/20 bg-[#1a1314] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/15 px-5 py-3.5">
              <div>
                <h4 className="font-display text-[14.5px] font-extrabold text-white">
                  اختيار شعار محلي (بدون رفع لـ Appwrite)
                </h4>
                <p className="text-[11px] font-medium text-white/55">
                  شعارات الدفع المحلية الجاهزة وصور المتجر الموجودة في /store-images/
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLogoPickerIndex(null)}
                className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20"
              >
                <X size={16} />
              </button>
            </div>

            <div className="max-h-[65vh] space-y-4 overflow-y-auto p-5">
              <div>
                <p className="mb-2 text-[11.5px] font-extrabold text-amber-300">شعارات وسائل الدفع</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {PAYMENT_LOGO_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => {
                        updateMethod(logoPickerIndex, { logo: preset.url });
                        setLogoPickerIndex(null);
                      }}
                      className="flex flex-col items-center gap-2 rounded-xl border border-white/15 bg-white p-2.5 transition hover:border-red-500 hover:ring-2 hover:ring-red-400/40"
                    >
                      <img src={preset.url} alt={preset.label} className="h-12 w-full object-contain" />
                      <span className="text-[11px] font-extrabold text-[#1a1818]">{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-[11.5px] font-extrabold text-white/75">صور أخرى من المجلد المحلي</p>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {localLogoOptions
                    .filter((u) => !u.startsWith('/store-images/payments/'))
                    .slice(0, 60)
                    .map((url) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => {
                          updateMethod(logoPickerIndex, { logo: url });
                          setLogoPickerIndex(null);
                        }}
                        className="group overflow-hidden rounded-xl border border-white/15 bg-white/10 p-1 transition hover:border-red-400"
                      >
                        <img
                          src={url}
                          alt=""
                          loading="lazy"
                          className="aspect-square w-full rounded-lg bg-white object-contain"
                        />
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
