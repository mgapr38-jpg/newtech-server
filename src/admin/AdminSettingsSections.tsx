import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CreditCard,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Store,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { StoreLogo } from '../components/StoreUI';
import { getAppwriteFileViewUrl } from '../lib/appwrite';
import { uploadImageForCloudStore } from '../utils/cloudStorage';
import {
  PAYMENT_LOGO_PRESETS,
  getMethodTargetUrl,
  getSuggestedReturnUrl,
  isCodPaymentMethod,
  sanitizeExternalPaymentUrl,
  sanitizePaymentLogo,
  sortPaymentMethods,
  writeClientPaymentMethodsCache,
} from '../lib/paymentMethods';
import type { DeliveryMethod, PaymentMethod, PromoOfferSlide, StoreSettings } from '../types';

type SettingsSection = 'general' | 'banner' | 'payment' | 'security';

const INPUT_CLS =
  'w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2.5 text-[14px] font-medium text-[#1A1818] placeholder:text-[#9C8A88] transition focus:border-[#E04550] focus:outline-none focus:ring-2 focus:ring-[#E04550]/15';

const LABEL_CLS = 'mb-1 block text-[12px] font-bold text-[#5B5150]';

interface AdminSettingsSectionsProps {
  settings: StoreSettings;
  adminSession: {
    role: 'owner' | 'manager';
    username?: string;
    email?: string;
    uid?: string;
  };
  adminFetch: (url: string, init?: RequestInit) => Promise<Response>;
  getAdminAuthHeader: (forceRefresh?: boolean) => Promise<string | null>;
  updateOwnerCredentials: (
    currentPassword: string | undefined,
    newUsername: string,
    newPassword: string,
  ) => Promise<void>;
  onSettingsSaved: (nextSettings: StoreSettings, cacheVersion: number | undefined, message: string) => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

export default function AdminSettingsSections({
  settings,
  adminSession,
  adminFetch,
  getAdminAuthHeader,
  updateOwnerCredentials,
  onSettingsSaved,
  onError,
  onSuccess,
}: AdminSettingsSectionsProps) {
  const [section, setSection] = useState<SettingsSection>('general');

  // --- General & Banner draft ---
  const [draft, setDraft] = useState<StoreSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const heroInputRef = useRef<HTMLInputElement | null>(null);
  const popupMediaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  // --- Payment Methods state ---
  const [paymentDraft, setPaymentDraft] = useState<PaymentMethod[]>(() =>
    sortPaymentMethods(settings.paymentMethods || []),
  );
  const [paymentDirty, setPaymentDirty] = useState(false);
  const [savingPayments, setSavingPayments] = useState(false);
  const [logoPickerIdx, setLogoPickerIdx] = useState<number | null>(null);
  const [confirmDeletePayIdx, setConfirmDeletePayIdx] = useState<number | null>(null);
  const [uploadingPayLogoIdx, setUploadingPayLogoIdx] = useState<number | null>(null);
  const payLogoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!paymentDirty) {
      setPaymentDraft(sortPaymentMethods(settings.paymentMethods || []));
    }
  }, [settings.paymentMethods, paymentDirty]);

  // Refresh latest payment methods directly from /api/admin/payment-methods when opening payment tab
  useEffect(() => {
    if (section !== 'payment') return;
    let active = true;
    void (async () => {
      try {
        const resp = await adminFetch('/api/admin/payment-methods');
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          paymentMethods?: PaymentMethod[];
        } | null;
        if (active && resp.ok && json?.ok && Array.isArray(json.paymentMethods) && !paymentDirty) {
          setPaymentDraft(sortPaymentMethods(json.paymentMethods));
        }
      } catch {
        // fallback to settings.paymentMethods already loaded
      }
    })();
    return () => {
      active = false;
    };
  }, [section, adminFetch, paymentDirty]);

  // --- Login Password / Credentials state ---
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState(adminSession.username || adminSession.email || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurPass, setShowCurPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const isOwner = adminSession.role === 'owner';

  // ==================== SHARED SETTINGS IMAGE UPLOAD ====================
  const uploadSettingsAsset = async (
    targetKey: string,
    file: File | null,
    maxWidth: number,
    onDone: (cleanUrl: string) => void,
  ) => {
    if (!file) return;
    setUploadingField(targetKey);
    try {
      const res = await uploadImageForCloudStore(file, 'branding', {
        maxWidth,
        quality: 0.82,
        authHeaderProvider: getAdminAuthHeader,
      });
      const cleanUrl = getAppwriteFileViewUrl(res.url);
      onDone(cleanUrl);
      onSuccess('تم ضغط الصورة بصيغة WebP ورفعها بنجاح — اضغط «حفظ الإعدادات» لتطبيق التعديل');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'فشل رفع الصورة إلى Appwrite Storage');
    } finally {
      setUploadingField(null);
    }
  };

  // ==================== SAVE GENERAL + BANNER SETTINGS ====================
  const handleSaveGeneralAndBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingField || savingSettings) return;
    setSavingSettings(true);
    try {
      const cleanSlides: PromoOfferSlide[] = Array.isArray(draft.promoOffers)
        ? draft.promoOffers.map((slide, idx) => ({
            id: String(slide.id || `slide-${idx + 1}`),
            enabled: slide.enabled !== false,
            badge: String(slide.badge || '').trim(),
            title: String(slide.title || '').trim(),
            subtitle: String(slide.subtitle || '').trim(),
            mediaType: slide.mediaType === 'video' ? 'video' : 'image',
            mediaUrl: getAppwriteFileViewUrl(String(slide.mediaUrl || '').trim()),
            ctaLabel: String(slide.ctaLabel || '').trim(),
            ctaLink: String(slide.ctaLink || '/shop').trim() || '/shop',
          }))
        : [];

      const cleanDeliveryMethods: DeliveryMethod[] = Array.isArray(draft.deliveryMethods)
        ? draft.deliveryMethods.map((dm, idx) => ({
            key: String(dm.key || `del-${idx + 1}`).trim(),
            label: String(dm.label || '').trim(),
            fee: Math.max(0, Number(dm.fee) || 0),
            days: String(dm.days || '').trim(),
            enabled: Boolean(dm.enabled),
          }))
        : [];

      // Deliberately omit paymentMethods here so general/banner save never overwrites Appwrite paymentMethodsJson.
      const patch: Partial<StoreSettings> = {
        storeName: (draft.storeName || '').trim(),
        tagline: (draft.tagline || '').trim(),
        announce: (draft.announce || '').trim(),
        currency: (draft.currency || 'ج.م').trim(),
        phone: (draft.phone || '').trim(),
        whatsapp: (draft.whatsapp || '').trim(),
        whatsappButton: Boolean(draft.whatsappButton ?? true),
        whatsappMessage: (draft.whatsappMessage || '').trim(),
        facebookUrl: (draft.facebookUrl || '').trim(),
        facebookButton: Boolean(draft.facebookButton ?? true),
        footerNote: (draft.footerNote || '').trim(),
        deliveryFee: Math.max(0, Number(draft.deliveryFee) || 0),
        freeFrom: Math.max(0, Number(draft.freeFrom) || 0),
        deliveryMethods: cleanDeliveryMethods,
        logo: getAppwriteFileViewUrl((draft.logo || '').trim()),
        heroBadge: (draft.heroBadge || '').trim(),
        heroTitle: (draft.heroTitle || '').trim(),
        heroAccent: (draft.heroAccent || '').trim(),
        heroText: (draft.heroText || '').trim(),
        heroCta: (draft.heroCta || '').trim(),
        heroCta2: (draft.heroCta2 || '').trim(),
        heroImage: getAppwriteFileViewUrl((draft.heroImage || '').trim()),
        promoPopupEnabled: Boolean(draft.promoPopupEnabled),
        promoPopupBadge: (draft.promoPopupBadge || '').trim(),
        promoPopupTitle: (draft.promoPopupTitle || '').trim(),
        promoPopupSubtitle: (draft.promoPopupSubtitle || '').trim(),
        promoPopupMediaType: draft.promoPopupMediaType === 'video' ? 'video' : 'image',
        promoPopupMediaUrl: getAppwriteFileViewUrl((draft.promoPopupMediaUrl || '').trim()),
        promoPopupCtaLabel: (draft.promoPopupCtaLabel || '').trim(),
        promoPopupCtaLink: (draft.promoPopupCtaLink || '/shop').trim(),
        promoOffers: cleanSlides,
      };

      const resp = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const json = (await resp.json().catch(() => null)) as {
        settings?: StoreSettings;
        cacheVersion?: number;
        error?: string;
      } | null;

      if (!resp.ok || !json?.settings) {
        throw new Error(json?.error || `فشل حفظ الإعدادات في Appwrite (${resp.status})`);
      }

      const merged = {
        ...json.settings,
        paymentMethods: settings.paymentMethods || json.settings.paymentMethods || [],
      } as StoreSettings;
      setDraft(merged);
      onSettingsSaved(merged, json.cacheVersion, 'تم حفظ الإعدادات في Appwrite وتحديث المتجر بنجاح');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'فشل حفظ الإعدادات');
    } finally {
      setSavingSettings(false);
    }
  };

  // ==================== PROMO SLIDES HELPERS ====================
  const addPromoSlide = () => {
    const newSlide: PromoOfferSlide = {
      id: `slide-${Date.now().toString(36)}`,
      enabled: true,
      badge: 'عرض خاص',
      title: 'خصومات حصرية على أنظمة الصوت',
      subtitle: 'تشكيلة مختارة بأفضل الأسعار وضمان رسمي',
      mediaType: 'image',
      mediaUrl: '',
      ctaLabel: 'تسوّق الآن',
      ctaLink: '/shop',
    };
    setDraft((prev) => ({
      ...prev,
      promoOffers: [...(Array.isArray(prev.promoOffers) ? prev.promoOffers : []), newSlide],
    }));
  };

  const updatePromoSlide = (idx: number, patch: Partial<PromoOfferSlide>) => {
    setDraft((prev) => ({
      ...prev,
      promoOffers: (prev.promoOffers || []).map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const movePromoSlide = (idx: number, delta: number) => {
    setDraft((prev) => {
      const list = [...(prev.promoOffers || [])];
      const target = idx + delta;
      if (target < 0 || target >= list.length) return prev;
      const [moved] = list.splice(idx, 1);
      list.splice(target, 0, moved);
      return { ...prev, promoOffers: list };
    });
  };

  const removePromoSlide = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      promoOffers: (prev.promoOffers || []).filter((_, i) => i !== idx),
    }));
  };

  // ==================== DELIVERY METHOD HELPERS ====================
  const addDeliveryMethod = () => {
    const next: DeliveryMethod = {
      key: `del_${Date.now().toString(36)}`,
      label: 'توصيل سريع',
      fee: Number(draft.deliveryFee) || 50,
      days: '2-3 أيام عمل',
      enabled: true,
    };
    setDraft((prev) => ({
      ...prev,
      deliveryMethods: [...(prev.deliveryMethods || []), next],
    }));
  };

  const updateDeliveryMethod = (idx: number, patch: Partial<DeliveryMethod>) => {
    setDraft((prev) => ({
      ...prev,
      deliveryMethods: (prev.deliveryMethods || []).map((d, i) => (i === idx ? { ...d, ...patch } : d)),
    }));
  };

  const removeDeliveryMethod = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      deliveryMethods: (prev.deliveryMethods || []).filter((_, i) => i !== idx),
    }));
  };

  // ==================== PAYMENT METHODS HANDLERS ====================
  const updatePaymentMethod = (idx: number, patch: Partial<PaymentMethod>) => {
    setPaymentDirty(true);
    setPaymentDraft((prev) => prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };

  const movePaymentMethod = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= paymentDraft.length) return;
    setPaymentDirty(true);
    setPaymentDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next.map((m, i) => ({ ...m, order: i + 1 }));
    });
  };

  const addPaymentMethod = (preset?: {
    key: string;
    label: string;
    logo: string;
    hint: string;
    passOrderParams: boolean;
  }) => {
    const existingKeys = new Set(paymentDraft.map((m) => m.key));
    const key =
      preset && !existingKeys.has(preset.key) ? preset.key : `pay_${Date.now().toString(36)}`;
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
      enabled: isCod,
      order: paymentDraft.length + 1,
    };
    setPaymentDirty(true);
    setPaymentDraft((prev) => [...prev, nextItem]);
  };

  const handleTogglePaymentEnabled = (idx: number, nextEnabled: boolean) => {
    const method = paymentDraft[idx];
    if (!method) return;
    const hasManual = Boolean(method.details?.trim());
    if (nextEnabled && !isCodPaymentMethod(method) && !getMethodTargetUrl(method) && !hasManual) {
      onError('أضف رابط دفع صالح (https://) أو تفاصيل تحويل حقيقية (مثل رقم المحفظة) قبل تفعيل هذه الوسيلة');
      return;
    }
    updatePaymentMethod(idx, { enabled: nextEnabled });
  };

  const handleUploadPaymentLogo = async (idx: number, file: File | null) => {
    if (!file) return;
    setUploadingPayLogoIdx(idx);
    try {
      const res = await uploadImageForCloudStore(file, 'branding', {
        maxWidth: 400,
        quality: 0.85,
        authHeaderProvider: getAdminAuthHeader,
      });
      const cleanUrl = getAppwriteFileViewUrl(res.url);
      updatePaymentMethod(idx, { logo: cleanUrl });
      onSuccess('تم ضغط ورفع شعار وسيلة الدفع — اضغط «حفظ ونشر طرق الدفع»');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'فشل رفع شعار الدفع');
    } finally {
      setUploadingPayLogoIdx(null);
      if (payLogoInputRef.current) payLogoInputRef.current.value = '';
    }
  };

  const handleSavePaymentMethods = async () => {
    if (savingPayments || uploadingPayLogoIdx !== null) return;

    for (const m of paymentDraft) {
      if (m.paymentUrl?.trim() && !sanitizeExternalPaymentUrl(m.paymentUrl)) {
        onError(`رابط الدفع المباشر غير صالح في «${m.label}» (يجب أن يبدأ بـ https:// أو http://)`);
        return;
      }
      if (m.checkoutUrl?.trim() && !sanitizeExternalPaymentUrl(m.checkoutUrl)) {
        onError(`رابط Checkout غير صالح في «${m.label}» (يجب أن يبدأ بـ https:// أو http://)`);
        return;
      }
      if (m.returnUrl?.trim() && !sanitizeExternalPaymentUrl(m.returnUrl)) {
        onError(`رابط العودة غير صالح في «${m.label}» (يجب أن يبدأ بـ https:// أو http://)`);
        return;
      }
    }

    const normalized: PaymentMethod[] = paymentDraft.map((m, idx) => {
      const isCod = isCodPaymentMethod(m);
      const paymentUrl = sanitizeExternalPaymentUrl(m.paymentUrl);
      const checkoutUrl = sanitizeExternalPaymentUrl(m.checkoutUrl);
      const returnUrl = sanitizeExternalPaymentUrl(m.returnUrl);
      const hasLink = Boolean(paymentUrl || checkoutUrl);
      const hasManual = Boolean(String(m.details || '').trim());
      const rawLogo = String(m.logo || '').trim();
      const safeLogo =
        rawLogo && /\/storage\/buckets\/[^/]+\/files\/[^/?#]+/i.test(rawLogo)
          ? getAppwriteFileViewUrl(rawLogo)
          : sanitizePaymentLogo(rawLogo, m.key);
      return {
        ...m,
        key: m.key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || `pay_${idx + 1}`,
        label: m.label.trim() || `وسيلة دفع ${idx + 1}`,
        logo: safeLogo,
        paymentUrl,
        checkoutUrl,
        returnUrl,
        passOrderParams: Boolean(m.passOrderParams),
        proof: isCod ? false : Boolean(m.proof),
        enabled: isCod ? Boolean(m.enabled) : Boolean(m.enabled) && (hasLink || hasManual),
        order: idx + 1,
      };
    });

    setSavingPayments(true);
    try {
      const resp = await adminFetch('/api/admin/payment-methods', {
        method: 'PUT',
        body: JSON.stringify({ paymentMethods: normalized }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        paymentMethods?: PaymentMethod[];
        updatedAt?: string;
        version?: number;
        catalogCacheVersion?: number;
        error?: string;
      } | null;

      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || `تعذّر حفظ طرق الدفع في Appwrite (${resp.status})`);
      }

      const savedList =
        Array.isArray(json.paymentMethods) && json.paymentMethods.length > 0
          ? sortPaymentMethods(json.paymentMethods)
          : sortPaymentMethods(normalized);

      writeClientPaymentMethodsCache(savedList, {
        etag: resp.headers.get('ETag') || '',
        updatedAt: json.updatedAt || new Date().toISOString(),
        version: json.version,
      });

      setPaymentDraft(savedList);
      setPaymentDirty(false);

      const nextSettings: StoreSettings = {
        ...settings,
        paymentMethods: savedList,
        updatedAt: json.updatedAt || new Date().toISOString(),
      };
      onSettingsSaved(
        nextSettings,
        json.catalogCacheVersion,
        'تم حفظ ونشر طرق الدفع في Appwrite وتحديث المتجر بنجاح',
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذّر حفظ طرق الدفع');
    } finally {
      setSavingPayments(false);
    }
  };

  // ==================== PASSWORD CHANGE HANDLER ====================
  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    if (!currentPassword) {
      onError('أدخل كلمة المرور الحالية أولًا');
      return;
    }
    if (newPassword.length < 8) {
      onError('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onError('كلمة المرور الجديدة وتأكيدها غير متطابقتين');
      return;
    }
    setSavingPassword(true);
    try {
      const targetUser = (newUsername || adminSession.username || adminSession.email || '').trim();
      await updateOwnerCredentials(currentPassword, targetUser, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onSuccess('تم تحديث كلمة مرور الدخول بنجاح — استخدم كلمة المرور الجديدة عند تسجيل الدخول القادم');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذّر تحديث كلمة المرور');
    } finally {
      setSavingPassword(false);
    }
  };

  const suggestedReturn =
    typeof window !== 'undefined' ? getSuggestedReturnUrl(window.location.origin) : '/checkout?payment_return=1';

  const sectionTabs: { id: SettingsSection; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
    { id: 'general', label: 'البيانات والتوصيل', icon: Store },
    { id: 'banner', label: 'إعدادات البانر', icon: Sparkles },
    { id: 'payment', label: 'إعدادات الدفع كلها', icon: CreditCard },
    { id: 'security', label: 'باسورد الدخول', icon: KeyRound },
  ];

  return (
    <section className="space-y-4">
      {/* Settings Sub-Navigation */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-black/[0.07] bg-white p-2 shadow-sm sm:grid-cols-4">
        {sectionTabs.map((t) => {
          const Icon = t.icon;
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-extrabold transition ${
                active
                  ? 'bg-[#E04550] text-white shadow-sm shadow-[#E04550]/25'
                  : 'bg-[#FAF3F2] text-[#5B5150] hover:bg-black/[0.05] hover:text-[#1A1818]'
              }`}
            >
              <Icon size={16} />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== 1. GENERAL & DELIVERY ==================== */}
      {section === 'general' && (
        <form onSubmit={handleSaveGeneralAndBanner} className="space-y-5 rounded-2xl border border-black/[0.07] bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-display text-[16px] font-extrabold text-[#1A1818]">بيانات المتجر والتواصل والتوصيل</h2>
            <p className="text-[12px] font-medium text-[#7A6C6A]">
              تُحفظ مباشرة في Appwrite وتظهر فورًا في المتجر
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL_CLS}>اسم المتجر</label>
              <input
                value={draft.storeName || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, storeName: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>الشعار النصي (Tagline)</label>
              <input
                value={draft.tagline || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, tagline: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={LABEL_CLS}>شريط الإعلان العلوي</label>
              <input
                value={draft.announce || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, announce: e.target.value }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>رقم الهاتف</label>
              <input
                dir="ltr"
                value={draft.phone || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, phone: e.target.value }))}
                className={`${INPUT_CLS} text-right`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>رقم الواتساب</label>
              <input
                dir="ltr"
                value={draft.whatsapp || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, whatsapp: e.target.value }))}
                className={`${INPUT_CLS} text-right`}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>رابط صفحة فيسبوك</label>
              <input
                dir="ltr"
                value={draft.facebookUrl || ''}
                onChange={(e) => setDraft((prev) => ({ ...prev, facebookUrl: e.target.value }))}
                className={`${INPUT_CLS} text-right`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-5 pt-4">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-bold text-[#1A1818]">
                <input
                  type="checkbox"
                  checked={draft.whatsappButton !== false}
                  onChange={(e) => setDraft((prev) => ({ ...prev, whatsappButton: e.target.checked }))}
                  className="h-4 w-4 accent-[#E04550]"
                />
                <span>إظهار زر واتساب</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-bold text-[#1A1818]">
                <input
                  type="checkbox"
                  checked={draft.facebookButton !== false}
                  onChange={(e) => setDraft((prev) => ({ ...prev, facebookButton: e.target.checked }))}
                  className="h-4 w-4 accent-[#E04550]"
                />
                <span>إظهار زر فيسبوك</span>
              </label>
            </div>
            <div>
              <label className={LABEL_CLS}>رسوم التوصيل الافتراضية ({settings.currency || 'ج.م'})</label>
              <input
                type="number"
                min="0"
                value={draft.deliveryFee ?? 0}
                onChange={(e) => setDraft((prev) => ({ ...prev, deliveryFee: Number(e.target.value) || 0 }))}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>شحن مجاني ابتداءً من ({settings.currency || 'ج.م'})</label>
              <input
                type="number"
                min="0"
                value={draft.freeFrom ?? 0}
                onChange={(e) => setDraft((prev) => ({ ...prev, freeFrom: Number(e.target.value) || 0 }))}
                className={INPUT_CLS}
              />
            </div>

            {/* Store Logo WebP upload */}
            <div className="sm:col-span-2">
              <label className={LABEL_CLS}>شعار المتجر (WebP)</label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/[0.08] bg-[#FAF3F2]">
                  <StoreLogo logo={draft.logo} alt={draft.storeName} className="h-full w-full" iconSize={20} />
                </div>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    void uploadSettingsAsset('logo', f, 400, (url) => setDraft((p) => ({ ...p, logo: url })));
                    if (logoInputRef.current) logoInputRef.current.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingField !== null}
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-4 text-[12.5px] font-bold text-[#1A1818] hover:border-[#E04550]/40 disabled:opacity-60"
                >
                  {uploadingField === 'logo' ? <Loader2 size={15} className="animate-spin text-[#E04550]" /> : <Upload size={15} />}
                  <span>{uploadingField === 'logo' ? 'جارٍ الرفع...' : 'رفع شعار جديد'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Delivery Methods List */}
          <div className="border-t border-black/[0.07] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-extrabold text-[#1A1818]">طرق التوصيل والشحن</h3>
                <p className="text-[11.5px] font-medium text-[#7A6C6A]">خيارات الشحن المتاحة للعملاء عند إتمام الطلب</p>
              </div>
              <button
                type="button"
                onClick={addDeliveryMethod}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-[#FAF3F2] px-3 text-[12px] font-extrabold text-[#1A1818] hover:border-[#E04550]/40"
              >
                <Plus size={14} />
                <span>إضافة طريقة توصيل</span>
              </button>
            </div>
            <div className="mt-3 space-y-2.5">
              {(draft.deliveryMethods || []).map((dm, idx) => (
                <div key={`${dm.key}-${idx}`} className="grid gap-2.5 rounded-xl border border-black/[0.07] bg-[#FAF3F2]/50 p-3 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-4">
                    <label className={LABEL_CLS}>الاسم</label>
                    <input
                      value={dm.label}
                      onChange={(e) => updateDeliveryMethod(idx, { label: e.target.value })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>التكلفة</label>
                    <input
                      type="number"
                      min="0"
                      value={dm.fee}
                      onChange={(e) => updateDeliveryMethod(idx, { fee: Number(e.target.value) || 0 })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={LABEL_CLS}>مدة التوصيل</label>
                    <input
                      value={dm.days}
                      onChange={(e) => updateDeliveryMethod(idx, { days: e.target.value })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:col-span-3 sm:pb-1.5">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] font-bold text-[#1A1818]">
                      <input
                        type="checkbox"
                        checked={Boolean(dm.enabled)}
                        onChange={(e) => updateDeliveryMethod(idx, { enabled: e.target.checked })}
                        className="h-4 w-4 accent-[#E04550]"
                      />
                      <span>مفعّلة</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeDeliveryMethod(idx)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                      aria-label="حذف"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end border-t border-black/[0.06] pt-4">
            <button
              type="submit"
              disabled={savingSettings || uploadingField !== null}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#E04550] px-6 text-[14px] font-extrabold text-white shadow-lg shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-60 sm:w-auto"
            >
              {savingSettings ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              <span>{uploadingField ? 'انتظر اكتمال رفع الصورة...' : savingSettings ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}</span>
            </button>
          </div>
        </form>
      )}

      {/* ==================== 2. BANNER & PROMO SETTINGS ==================== */}
      {section === 'banner' && (
        <form onSubmit={handleSaveGeneralAndBanner} className="space-y-6 rounded-2xl border border-black/[0.07] bg-white p-5 shadow-sm">
          {/* Hero Banner */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-[16px] font-extrabold text-[#1A1818]">إعدادات البانر الرئيسي (Hero)</h2>
                <p className="text-[12px] font-medium text-[#7A6C6A]">
                  يتحكم مباشرة في نصوص وأزرار وصورة واجهة «تسوق أفضل المنتجات من New Tech» الظاهرة للعميل
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    heroBadge: 'أفضل عروض ومنتجات New Tech',
                    heroTitle: 'تسوق أفضل المنتجات من New Tech',
                    heroAccent: 'جودة عالية وأسعار تنافسية',
                    heroText:
                      'اكتشف أفضل أنظمة الصوت والسماعات الاحترافية وأجهزة الأمبليفاير والإكسسوارات، بجودة عالية وأسعار مميزة وضمان رسمي وتوصيل سريع لكل المحافظات.',
                    heroCta: 'تسوق الآن',
                    heroCta2: 'تصفح التصنيفات',
                  }))
                }
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-[#E04550]/25 bg-[#E04550]/10 px-3 text-[12px] font-extrabold text-[#E04550] transition hover:bg-[#E04550] hover:text-white"
              >
                <span>تعبئة نص «تسوق أفضل المنتجات»</span>
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLS}>شارة البانر العلوية (Badge)</label>
                <input
                  maxLength={100}
                  value={draft.heroBadge || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, heroBadge: e.target.value }))}
                  placeholder="أفضل عروض ومنتجات New Tech"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>العنوان الرئيسي (تسوق أفضل المنتجات)</label>
                <input
                  maxLength={160}
                  value={draft.heroTitle || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, heroTitle: e.target.value }))}
                  placeholder="تسوق أفضل المنتجات من New Tech"
                  className={INPUT_CLS}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>عبارة المربع السفلي (تحت New Tech)</label>
                <input
                  maxLength={200}
                  value={draft.heroAccent || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, heroAccent: e.target.value }))}
                  placeholder="جودة عالية وأسعار تنافسية"
                  className={INPUT_CLS}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>النص الوصفي للبانر</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={draft.heroText || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, heroText: e.target.value }))}
                  placeholder="اكتشف أفضل أنظمة الصوت والسماعات الاحترافية وأجهزة الأمبليفاير والإكسسوارات، بجودة عالية وأسعار مميزة وضمان رسمي وتوصيل سريع لكل المحافظات."
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>نص الزر الأحمر (تسوق الآن)</label>
                <input
                  maxLength={80}
                  value={draft.heroCta || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, heroCta: e.target.value }))}
                  placeholder="تسوق الآن"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>نص الزر الأبيض (تصفح التصنيفات)</label>
                <input
                  maxLength={80}
                  value={draft.heroCta2 || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, heroCta2: e.target.value }))}
                  placeholder="تصفح التصنيفات"
                  className={INPUT_CLS}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>صورة البانر الرئيسي (WebP)</label>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-black/[0.08] bg-[#FAF3F2]">
                    {draft.heroImage ? (
                      <img
                        src={getAppwriteFileViewUrl(draft.heroImage)}
                        alt="Hero Banner"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImageIcon size={22} className="text-[#B4A2A0]" />
                    )}
                  </div>
                  <input
                    ref={heroInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void uploadSettingsAsset('heroImage', f, 1280, (url) =>
                        setDraft((p) => ({ ...p, heroImage: url })),
                      );
                      if (heroInputRef.current) heroInputRef.current.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingField !== null}
                    onClick={() => heroInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-4 text-[12.5px] font-bold text-[#1A1818] hover:border-[#E04550]/40 disabled:opacity-60"
                  >
                    {uploadingField === 'heroImage' ? <Loader2 size={15} className="animate-spin text-[#E04550]" /> : <Upload size={15} />}
                    <span>{uploadingField === 'heroImage' ? 'جارٍ الرفع...' : 'رفع صورة بانر'}</span>
                  </button>
                  <input
                    dir="ltr"
                    value={draft.heroImage || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, heroImage: e.target.value }))}
                    placeholder="https://... أو مسار الصورة"
                    className={`${INPUT_CLS} min-w-[220px] flex-1 text-right`}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Promo Popup Banner */}
          <div className="space-y-4 border-t border-black/[0.07] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-[15px] font-extrabold text-[#1A1818]">البانر الترويجي المنبثق (Popup)</h3>
                <p className="text-[11.5px] font-medium text-[#7A6C6A]">نافذة عروض تظهر للزائر عند فتح المتجر عند التفعيل</p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-black/[0.1] bg-[#FAF3F2] px-3.5 py-2 text-[13px] font-extrabold text-[#1A1818]">
                <input
                  type="checkbox"
                  checked={Boolean(draft.promoPopupEnabled)}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupEnabled: e.target.checked }))}
                  className="h-4 w-4 accent-[#E04550]"
                />
                <span>تفعيل النافذة المنبثقة</span>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL_CLS}>شارة العرض</label>
                <input
                  value={draft.promoPopupBadge || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupBadge: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>عنوان العرض المنبثق</label>
                <input
                  value={draft.promoPopupTitle || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupTitle: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>تفاصيل العرض</label>
                <textarea
                  rows={2}
                  value={draft.promoPopupSubtitle || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupSubtitle: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>نص الزر</label>
                <input
                  value={draft.promoPopupCtaLabel || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupCtaLabel: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className={LABEL_CLS}>رابط الزر</label>
                <input
                  dir="ltr"
                  value={draft.promoPopupCtaLink || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupCtaLink: e.target.value }))}
                  placeholder="/shop"
                  className={`${INPUT_CLS} text-right`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>صورة البانر المنبثق (WebP)</label>
                <div className="flex flex-wrap items-center gap-3">
                  {draft.promoPopupMediaUrl && (
                    <img
                      src={getAppwriteFileViewUrl(draft.promoPopupMediaUrl)}
                      alt=""
                      className="h-14 w-24 rounded-xl border border-black/[0.08] object-cover"
                    />
                  )}
                  <input
                    ref={popupMediaInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      void uploadSettingsAsset('popupMedia', f, 1000, (url) =>
                        setDraft((p) => ({ ...p, promoPopupMediaType: 'image', promoPopupMediaUrl: url })),
                      );
                      if (popupMediaInputRef.current) popupMediaInputRef.current.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingField !== null}
                    onClick={() => popupMediaInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-4 text-[12.5px] font-bold text-[#1A1818]"
                  >
                    {uploadingField === 'popupMedia' ? <Loader2 size={15} className="animate-spin text-[#E04550]" /> : <Upload size={15} />}
                    <span>{uploadingField === 'popupMedia' ? 'جارٍ الرفع...' : 'رفع صورة للعرض'}</span>
                  </button>
                  <input
                    dir="ltr"
                    value={draft.promoPopupMediaUrl || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, promoPopupMediaUrl: e.target.value }))}
                    placeholder="رابط الصورة"
                    className={`${INPUT_CLS} min-w-[200px] flex-1 text-right`}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Promo Slides List */}
          <div className="space-y-3 border-t border-black/[0.07] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-[15px] font-extrabold text-[#1A1818]">
                  شرائح البانر والعروض الترويجية ({(draft.promoOffers || []).length})
                </h3>
                <p className="text-[11.5px] font-medium text-[#7A6C6A]">شرائح إضافية تظهر في سلايدر العروض بالصفحة الرئيسية</p>
              </div>
              <button
                type="button"
                onClick={addPromoSlide}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-3.5 text-[12px] font-extrabold text-[#1A1818] hover:border-[#E04550]/40"
              >
                <Plus size={14} />
                <span>إضافة شريحة بانر</span>
              </button>
            </div>

            {(draft.promoOffers || []).map((slide, idx) => (
              <div key={slide.id || idx} className="space-y-3 rounded-2xl border border-black/[0.08] bg-[#FAF3F2]/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] font-extrabold text-[#1A1818]">
                    <input
                      type="checkbox"
                      checked={slide.enabled !== false}
                      onChange={(e) => updatePromoSlide(idx, { enabled: e.target.checked })}
                      className="h-4 w-4 accent-[#E04550]"
                    />
                    <span>شريحة #{idx + 1} مفعّلة</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => movePromoSlide(idx, -1)}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-black/[0.1] bg-white text-[#1A1818] disabled:opacity-35"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === (draft.promoOffers || []).length - 1}
                      onClick={() => movePromoSlide(idx, 1)}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-black/[0.1] bg-white text-[#1A1818] disabled:opacity-35"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removePromoSlide(idx)}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLS}>الشارة</label>
                    <input
                      value={slide.badge}
                      onChange={(e) => updatePromoSlide(idx, { badge: e.target.value })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>العنوان</label>
                    <input
                      value={slide.title}
                      onChange={(e) => updatePromoSlide(idx, { title: e.target.value })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>الوصف</label>
                    <input
                      value={slide.subtitle}
                      onChange={(e) => updatePromoSlide(idx, { subtitle: e.target.value })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>نص الزر</label>
                    <input
                      value={slide.ctaLabel}
                      onChange={(e) => updatePromoSlide(idx, { ctaLabel: e.target.value })}
                      className={INPUT_CLS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLS}>رابط الزر</label>
                    <input
                      dir="ltr"
                      value={slide.ctaLink}
                      onChange={(e) => updatePromoSlide(idx, { ctaLink: e.target.value })}
                      className={`${INPUT_CLS} text-right`}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLS}>صورة الشريحة (WebP)</label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {slide.mediaUrl && (
                        <img
                          src={getAppwriteFileViewUrl(slide.mediaUrl)}
                          alt=""
                          className="h-12 w-20 rounded-lg border border-black/[0.08] object-cover"
                        />
                      )}
                      <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-black/[0.12] bg-white px-3.5 text-[12px] font-bold text-[#1A1818]">
                        {uploadingField === `slide-${idx}` ? (
                          <Loader2 size={14} className="animate-spin text-[#E04550]" />
                        ) : (
                          <Upload size={14} />
                        )}
                        <span>{uploadingField === `slide-${idx}` ? 'جارٍ الرفع...' : 'رفع صورة'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={uploadingField !== null}
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            void uploadSettingsAsset(`slide-${idx}`, f, 1200, (url) =>
                              updatePromoSlide(idx, { mediaType: 'image', mediaUrl: url }),
                            );
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                      <input
                        dir="ltr"
                        value={slide.mediaUrl}
                        onChange={(e) => updatePromoSlide(idx, { mediaUrl: e.target.value })}
                        placeholder="رابط الصورة"
                        className={`${INPUT_CLS} min-w-[180px] flex-1 text-right`}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end border-t border-black/[0.06] pt-4">
            <button
              type="submit"
              disabled={savingSettings || uploadingField !== null}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#E04550] px-6 text-[14px] font-extrabold text-white shadow-lg shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-60 sm:w-auto"
            >
              {savingSettings ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              <span>{uploadingField ? 'انتظر اكتمال رفع الصورة...' : savingSettings ? 'جارٍ الحفظ...' : 'حفظ إعدادات البانر'}</span>
            </button>
          </div>
        </form>
      )}

      {/* ==================== 3. FULL PAYMENT METHODS SETTINGS ==================== */}
      {section === 'payment' && (
        <div className="space-y-4 rounded-2xl border border-black/[0.07] bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display flex items-center gap-2 text-[16px] font-extrabold text-[#1A1818]">
                <CreditCard size={18} className="text-[#E04550]" />
                <span>إعدادات الدفع كلها</span>
              </h2>
              <p className="mt-0.5 text-[12px] font-medium text-[#7A6C6A]">
                تُحفظ مباشرة في Appwrite وتظهر للعملاء فورًا في صفحة الدفع (Checkout)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => addPaymentMethod()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-black/[0.12] bg-[#FAF3F2] px-3.5 text-[12.5px] font-extrabold text-[#1A1818] hover:border-[#E04550]/40"
              >
                <Plus size={15} />
                <span>إضافة وسيلة دفع</span>
              </button>
              <button
                type="button"
                disabled={savingPayments || uploadingPayLogoIdx !== null}
                onClick={() => void handleSavePaymentMethods()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#E04550] px-4 text-[12.5px] font-extrabold text-white shadow-md shadow-[#E04550]/25 hover:bg-[#C93A45] disabled:opacity-55"
              >
                {savingPayments ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                <span>{savingPayments ? 'جارٍ الحفظ...' : 'حفظ ونشر طرق الدفع'}</span>
              </button>
            </div>
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-black/[0.06] bg-[#FAF3F2] p-3">
            <span className="text-[11.5px] font-extrabold text-[#5B5150]">إضافة سريعة:</span>
            {[
              { key: 'instapay', label: 'InstaPay', logo: PAYMENT_LOGO_PRESETS[0].url, hint: 'الدفع الفوري عبر انستا باي', passOrderParams: false },
              { key: 'fawry', label: 'Fawry', logo: PAYMENT_LOGO_PRESETS[1].url, hint: 'الدفع الإلكتروني عبر فوري', passOrderParams: true },
              { key: 'vodafone_cash', label: 'Vodafone Cash', logo: PAYMENT_LOGO_PRESETS[2].url, hint: 'الدفع عبر فودافون كاش', passOrderParams: false },
              { key: 'cod', label: 'الدفع عند الاستلام', logo: PAYMENT_LOGO_PRESETS[3].url, hint: 'الدفع نقدًا عند استلام الطلب', passOrderParams: false },
            ].map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => addPaymentMethod(preset)}
                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-[#1A1818] hover:border-[#E04550]/45 hover:text-[#E04550]"
              >
                <Plus size={12} />
                <span>{preset.label}</span>
              </button>
            ))}
          </div>

          <input
            ref={payLogoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              if (logoPickerIdx !== null) {
                void handleUploadPaymentLogo(logoPickerIdx, file);
              }
            }}
          />

          {paymentDraft.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/[0.1] bg-[#FAF3F2]/50 py-10 text-center text-[13px] font-bold text-[#5B5150]">
              لا توجد وسائل دفع مضافة حاليًا — استخدم أزرار «إضافة سريعة» أو «إضافة وسيلة دفع».
            </div>
          ) : (
            <div className="space-y-3.5">
              {paymentDraft.map((m, idx) => {
                const isCod = isCodPaymentMethod(m);
                const hasValidTarget = Boolean(getMethodTargetUrl(m));
                const hasManualDetails = Boolean(String(m.details || '').trim());
                const rawLogo = String(m.logo || '').trim();
                const logoSrc =
                  rawLogo && /\/storage\/buckets\/[^/]+\/files\/[^/?#]+/i.test(rawLogo)
                    ? getAppwriteFileViewUrl(rawLogo)
                    : sanitizePaymentLogo(rawLogo, m.key);
                const urlWarning = !isCod && !hasValidTarget && !hasManualDetails;

                return (
                  <div key={`${m.key}-${idx}`} className="space-y-3 rounded-2xl border border-black/[0.08] bg-[#FAF3F2]/45 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setLogoPickerIdx(idx)}
                          title="اختيار أو رفع شعار"
                          className="group relative h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-black/[0.12] bg-white p-1 transition hover:border-[#E04550]"
                        >
                          {logoSrc ? (
                            <img src={logoSrc} alt={m.label} className="h-full w-full object-contain" />
                          ) : (
                            <div className="grid h-full w-full place-items-center text-[#9C8A88]">
                              <ImageIcon size={18} />
                            </div>
                          )}
                        </button>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-extrabold text-[#1A1818]">{m.label || m.key}</span>
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[10.5px] font-extrabold ${
                                m.enabled && (isCod || hasValidTarget || hasManualDetails)
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {m.enabled && hasValidTarget
                                ? 'مفعّلة (رابط مباشر)'
                                : m.enabled && !isCod && hasManualDetails
                                  ? 'مفعّلة (تحويل يدوي)'
                                  : m.enabled && isCod
                                    ? 'مفعّلة'
                                    : urlWarning
                                      ? 'معطّلة (أضف رابط أو رقم تحويل)'
                                      : 'معطّلة'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] font-medium text-[#7A6C6A]" dir="ltr">
                            key: {m.key} · order: {idx + 1}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePaymentMethod(idx, -1)}
                          title="تحريك للأعلى"
                          className="grid h-8 w-8 place-items-center rounded-lg border border-black/[0.1] bg-white text-[#1A1818] disabled:opacity-35"
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === paymentDraft.length - 1}
                          onClick={() => movePaymentMethod(idx, 1)}
                          title="تحريك للأسفل"
                          className="grid h-8 w-8 place-items-center rounded-lg border border-black/[0.1] bg-white text-[#1A1818] disabled:opacity-35"
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setLogoPickerIdx(idx)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 text-[11.5px] font-bold text-[#1A1818]"
                        >
                          <ImageIcon size={12} />
                          <span>الشعار</span>
                        </button>
                        {confirmDeletePayIdx === idx ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPaymentDirty(true);
                                setPaymentDraft((prev) => prev.filter((_, i) => i !== idx));
                                setConfirmDeletePayIdx(null);
                              }}
                              className="h-8 rounded-lg bg-red-600 px-2.5 text-[11px] font-extrabold text-white"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePayIdx(null)}
                              className="h-8 rounded-lg border border-black/[0.1] bg-white px-2 text-[11px] font-bold text-[#5B5150]"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePayIdx(idx)}
                            title="حذف الوسيلة"
                            className="grid h-8 w-8 place-items-center rounded-lg border border-red-200 bg-red-50 text-red-700"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    {urlWarning && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-bold text-amber-800">
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                        <span>أضف رابط دفع يبدأ بـ https:// أو تفاصيل تحويل (رقم المحفظة/الحساب) لتفعيل هذه الوسيلة للعملاء.</span>
                      </div>
                    )}

                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className={LABEL_CLS}>اسم الوسيلة</label>
                        <input
                          value={m.label}
                          onChange={(e) => updatePaymentMethod(idx, { label: e.target.value })}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>الوصف المختصر</label>
                        <input
                          value={m.hint}
                          onChange={(e) => updatePaymentMethod(idx, { hint: e.target.value })}
                          className={INPUT_CLS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLS}>المفتاح (Key)</label>
                        <input
                          dir="ltr"
                          value={m.key}
                          onChange={(e) => updatePaymentMethod(idx, { key: e.target.value })}
                          className={`${INPUT_CLS} text-right`}
                        />
                      </div>
                    </div>

                    {!isCod && (
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className={LABEL_CLS}>رابط الدفع المباشر (Payment URL)</label>
                          <input
                            dir="ltr"
                            value={m.paymentUrl || ''}
                            onChange={(e) => updatePaymentMethod(idx, { paymentUrl: e.target.value })}
                            placeholder="https://..."
                            className={`${INPUT_CLS} text-right`}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>رابط صفحة الدفع (Checkout URL)</label>
                          <input
                            dir="ltr"
                            value={m.checkoutUrl || ''}
                            onChange={(e) => updatePaymentMethod(idx, { checkoutUrl: e.target.value })}
                            placeholder="https://..."
                            className={`${INPUT_CLS} text-right`}
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLS}>رابط العودة للمتجر (Return URL)</label>
                          <input
                            dir="ltr"
                            value={m.returnUrl || ''}
                            onChange={(e) => updatePaymentMethod(idx, { returnUrl: e.target.value })}
                            placeholder={suggestedReturn}
                            className={`${INPUT_CLS} text-right`}
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className={LABEL_CLS}>تفاصيل التحويل / رقم المحفظة للعميل</label>
                      <textarea
                        rows={2}
                        value={m.details}
                        onChange={(e) => updatePaymentMethod(idx, { details: e.target.value })}
                        placeholder="مثال: رقم المحفظة 010xxxxxxxx أو عنوان InstaPay"
                        className={INPUT_CLS}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-5 pt-1 text-[12.5px] font-bold text-[#1A1818]">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={m.enabled}
                          onChange={(e) => handleTogglePaymentEnabled(idx, e.target.checked)}
                          className="h-4 w-4 accent-[#E04550]"
                        />
                        <span>مفعّلة للعملاء</span>
                      </label>
                      {!isCod && (
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={Boolean(m.proof)}
                            onChange={(e) => updatePaymentMethod(idx, { proof: e.target.checked })}
                            className="h-4 w-4 accent-[#E04550]"
                          />
                          <span>طلب صورة إيصال / رقم العملية</span>
                        </label>
                      )}
                      {!isCod && (
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={Boolean(m.passOrderParams)}
                            onChange={(e) => updatePaymentMethod(idx, { passOrderParams: e.target.checked })}
                            className="h-4 w-4 accent-[#E04550]"
                          />
                          <span>تمرير رقم الطلب والمبلغ في الرابط</span>
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex justify-end border-t border-black/[0.06] pt-4">
            <button
              type="button"
              disabled={savingPayments || uploadingPayLogoIdx !== null}
              onClick={() => void handleSavePaymentMethods()}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#E04550] px-6 text-[14px] font-extrabold text-white shadow-lg shadow-[#E04550]/25 hover:bg-[#C93A45] disabled:opacity-60 sm:w-auto"
            >
              {savingPayments ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              <span>{savingPayments ? 'جارٍ الحفظ والنشر...' : 'حفظ ونشر طرق الدفع'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ==================== 4. LOGIN PASSWORD SETTING ==================== */}
      {section === 'security' && (
        <form onSubmit={handleSavePassword} className="space-y-4 rounded-2xl border border-black/[0.07] bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-display flex items-center gap-2 text-[16px] font-extrabold text-[#1A1818]">
              <KeyRound size={18} className="text-[#E04550]" />
              <span>إعداد باسورد الدخول</span>
            </h2>
            <p className="mt-1 text-[12px] font-medium text-[#7A6C6A]">
              الحساب الحالي: <span dir="ltr" className="font-bold text-[#1A1818]">{adminSession.email || adminSession.username}</span> ({isOwner ? 'مالك المتجر' : 'مدير'})
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {isOwner && (
              <div className="sm:col-span-2">
                <label className={LABEL_CLS}>اسم المستخدم / البريد الإلكتروني</label>
                <input
                  dir="ltr"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="admin@example.com"
                  className={`${INPUT_CLS} text-right`}
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className={LABEL_CLS}>كلمة المرور الحالية *</label>
              <div className="relative">
                <input
                  type={showCurPass ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="أدخل كلمة المرور الحالية"
                  dir="ltr"
                  className={`${INPUT_CLS} pl-11 text-right`}
                />
                <button
                  type="button"
                  onClick={() => setShowCurPass((v) => !v)}
                  aria-label={showCurPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-[#7A6C6A] hover:bg-black/[0.05] hover:text-[#1A1818]"
                >
                  {showCurPass ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <div>
              <label className={LABEL_CLS}>كلمة المرور الجديدة (8 أحرف على الأقل) *</label>
              <div className="relative">
                <input
                  type={showNewPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className={`${INPUT_CLS} pl-11 text-right`}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass((v) => !v)}
                  aria-label={showNewPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-[#7A6C6A] hover:bg-black/[0.05] hover:text-[#1A1818]"
                >
                  {showNewPass ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <div>
              <label className={LABEL_CLS}>تأكيد كلمة المرور الجديدة *</label>
              <div className="relative">
                <input
                  type={showConfirmPass ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className={`${INPUT_CLS} pl-11 text-right`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass((v) => !v)}
                  aria-label={showConfirmPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-[#7A6C6A] hover:bg-black/[0.05] hover:text-[#1A1818]"
                >
                  {showConfirmPass ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-black/[0.06] pt-4">
            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#E04550] px-6 text-[14px] font-extrabold text-white shadow-lg shadow-[#E04550]/25 transition hover:bg-[#C93A45] disabled:opacity-60 sm:w-auto"
            >
              {savingPassword ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              <span>{savingPassword ? 'جارٍ تحديث كلمة المرور...' : 'حفظ كلمة المرور الجديدة'}</span>
            </button>
          </div>
        </form>
      )}

      {/* ==================== PAYMENT LOGO PICKER MODAL ==================== */}
      {logoPickerIdx !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setLogoPickerIdx(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.07] px-5 py-4">
              <h3 className="font-display text-[16px] font-extrabold text-[#1A1818]">اختيار شعار وسيلة الدفع</h3>
              <button
                type="button"
                onClick={() => setLogoPickerIdx(null)}
                className="grid h-8 w-8 place-items-center rounded-lg text-[#7A6C6A] hover:bg-black/[0.05]"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {PAYMENT_LOGO_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => {
                      updatePaymentMethod(logoPickerIdx, { logo: preset.url });
                      setLogoPickerIdx(null);
                    }}
                    className="flex flex-col items-center gap-2 rounded-xl border border-black/[0.1] bg-[#FAF3F2] p-3 transition hover:border-[#E04550]"
                  >
                    <img src={preset.url} alt={preset.label} className="h-10 w-full object-contain" />
                    <span className="text-[11.5px] font-extrabold text-[#1A1818]">{preset.label}</span>
                  </button>
                ))}
              </div>

              <div className="border-t border-black/[0.07] pt-3">
                <button
                  type="button"
                  disabled={uploadingPayLogoIdx !== null}
                  onClick={() => payLogoInputRef.current?.click()}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-black/[0.12] bg-[#FAF3F2] text-[13px] font-extrabold text-[#1A1818] hover:border-[#E04550]/45"
                >
                  {uploadingPayLogoIdx === logoPickerIdx ? (
                    <Loader2 size={16} className="animate-spin text-[#E04550]" />
                  ) : (
                    <Upload size={16} />
                  )}
                  <span>رفع شعار مخصص (يُضغط WebP)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
