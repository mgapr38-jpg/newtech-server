import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Heart,
  MessageCircle,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  User,
  XCircle,
} from 'lucide-react';
import { Link, useSearchParams } from '../context/RouterContext';
import { ORDER_STATUS_LABELS, useStore } from '../context/StoreContext';
import { OrderStatusBadge, ProductCard, openWhatsApp } from '../components/StoreUI';
import { useSeo } from '../utils/seo';
import type { OrderStatus, OrderTrackingInfo } from '../types';

const TRACKING_STEPS: { key: OrderStatus; title: string; subtitle: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { key: 'new', title: 'تم استلام الطلب', subtitle: 'وصل طلبك وجارٍ مراجعته', icon: ShoppingBag },
  { key: 'preparing', title: 'قيد التحضير', subtitle: 'يتم تجهيز وفحص المنتجات', icon: Package },
  { key: 'shipped', title: 'تم الشحن', subtitle: 'الطلب في طريقه إلى عنوانك', icon: Truck },
  { key: 'done', title: 'مكتمل', subtitle: 'تم تسليم الطلب بنجاح', icon: CheckCircle2 },
];

function formatDateTime(iso: string) {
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

export default function AccountPage() {
  const {
    profile,
    saveProfile,
    orders,
    favoriteProducts,
    favoritesCount,
    addToCart,
    clearFavorites,
    trackOrderById,
    cancelCustomerOrder,
    deleteOrder,
    money,
    settings,
    notify,
  } = useStore();

  useSeo({
    title: `حسابي والمفضلة | ${settings.storeName || 'New Tech'}`,
    description: 'حساب العميل والمفضلة وتتبع الطلبات في متجر New Tech.',
    canonicalPath: '/account',
    robots: 'noindex, nofollow',
    jsonLd: null,
  });

  const [searchParams, setSearchParams] = useSearchParams();
  const initialOrderParam = searchParams.get('order') || '';
  const activeTab: 'account' | 'favorites' =
    searchParams.get('tab') === 'favorites' ? 'favorites' : 'account';

  const switchTab = (nextTab: 'account' | 'favorites') => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'favorites') {
      nextParams.set('tab', 'favorites');
    } else {
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleAddAllFavoritesToCart = () => {
    if (!favoriteProducts.length) return;
    favoriteProducts.forEach((p) => addToCart(p, 1));
    notify(`تمت إضافة ${favoriteProducts.length} منتج من المفضلة إلى السلة`);
  };

  const [trackInput, setTrackInput] = useState(initialOrderParam);
  const [trackPhone, setTrackPhone] = useState(profile?.phone || '');
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingResult, setTrackingResult] = useState<OrderTrackingInfo | null>(null);
  const [copiedNo, setCopiedNo] = useState(false);
  const [confirmCancelOrderNo, setConfirmCancelOrderNo] = useState<string | null>(null);
  const [confirmDeleteOrderNo, setConfirmDeleteOrderNo] = useState<string | null>(null);
  const [busyOrderNo, setBusyOrderNo] = useState<string | null>(null);

  // Profile form state
  const [name, setName] = useState(profile?.name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.city || '');
  const [address, setAddress] = useState(profile?.address || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setName(profile?.name || '');
    setPhone(profile?.phone || '');
    setCity(profile?.city || '');
    setAddress(profile?.address || '');
  }, [profile]);

  const runLookup = useCallback(
    async (rawOrderNo: string, rawPhone?: string) => {
      const cleaned = rawOrderNo.trim().toUpperCase();
      if (!cleaned) {
        setTrackingError('يرجى إدخال معرف الطلب أولًا (مثال: NT-261127-1234)');
        setTrackingResult(null);
        return;
      }
      setTrackingLoading(true);
      setTrackingError(null);
      try {
        const res = await trackOrderById(cleaned, rawPhone ?? trackPhone);
        if (!res) {
          setTrackingResult(null);
          setTrackingError('لم يتم العثور على طلب بهذا الرقم وبيانات التحقق.');
        } else {
          setTrackingResult(res);
          setSearchParams(new URLSearchParams({ order: res.orderNo }), { replace: true });
        }
      } catch {
        setTrackingResult(null);
        setTrackingError('حدث خطأ أثناء البحث عن الطلب، يرجى المحاولة مجددًا.');
      } finally {
        setTrackingLoading(false);
      }
    },
    [trackOrderById, trackPhone, setSearchParams],
  );

  useEffect(() => {
    if (initialOrderParam) {
      runLookup(initialOrderParam);
    }
  }, [initialOrderParam, runLookup]);

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runLookup(trackInput, trackPhone);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('يرجى إدخال الاسم الكامل');
      return;
    }
    setSavingProfile(true);
    try {
      await saveProfile({
        uid: profile?.uid || '',
        email: profile?.email || '',
        name: name.trim(),
        phone: phone.trim(),
        city: city.trim(),
        address: address.trim(),
      });
      notify('تم حفظ بيانات حسابك بنجاح');
    } catch {
      notify('تعذّر حفظ بيانات الحساب');
    } finally {
      setSavingProfile(false);
    }
  };

  const activeStepIdx = trackingResult
    ? TRACKING_STEPS.findIndex((s) => s.key === trackingResult.status)
    : -1;

  const matchedTrackedOrder = trackingResult
    ? orders.find((o) => o.orderNo.toUpperCase() === trackingResult.orderNo.toUpperCase())
    : undefined;

  const whatsappClean = String(settings.whatsapp || '').replace(/\D/g, '');

  return (
    <div className="warm-wash min-h-[calc(100dvh-4rem)]">
      <div className="mx-auto w-full max-w-5xl px-4 py-5 md:px-8 md:py-8">
        {/* Account Top Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-black/[0.06] bg-white p-5 shadow-[0_20px_44px_-38px_rgba(26,24,24,0.45)] md:p-6">
          <div className="flex items-center gap-3.5">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
              <User size={24} strokeWidth={2.1} />
            </span>
            <div>
              <h1 className="font-display text-xl font-extrabold text-[#1a1818] md:text-2xl">
                {profile?.name ? `مرحبًا، ${profile.name}` : 'حساب العميل وتتبع الطلبات'}
              </h1>
              <p className="mt-0.5 text-[12.5px] font-medium text-[#9C8A88]">
                {profile?.phone
                  ? `الهاتف المسجّل: ${profile.phone}`
                  : 'تتبّع حالة طلباتك باستخدام معرف الطلب وأدر بيانات التوصيل الخاصة بك'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/orders"
              className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-[#1a1818] px-4 text-[12.5px] font-bold text-white transition hover:bg-[#2d2929]"
            >
              <Package size={15} />
              <span>سجل طلباتي ({orders.length})</span>
            </Link>
          </div>
        </div>

        {/* Account / Favorites Segmented Tabs */}
        <div
          role="tablist"
          aria-label="أقسام الحساب"
          className="mt-4 inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-black/[0.07] bg-white p-1.5 shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'account'}
            onClick={() => switchTab('account')}
            className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-[13px] font-extrabold transition ${
              activeTab === 'account'
                ? 'bg-primary text-white shadow-sm'
                : 'text-[#5B5150] hover:bg-black/[0.04] hover:text-[#1a1818]'
            }`}
          >
            <User size={15} />
            <span>حسابي والطلبات</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'favorites'}
            onClick={() => switchTab('favorites')}
            className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-[13px] font-extrabold transition ${
              activeTab === 'favorites'
                ? 'bg-primary text-white shadow-sm'
                : 'text-[#5B5150] hover:bg-black/[0.04] hover:text-[#1a1818]'
            }`}
          >
            <Heart
              size={15}
              className={activeTab === 'favorites' ? 'fill-white text-white' : 'text-primary'}
            />
            <span>المفضلة</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                activeTab === 'favorites'
                  ? 'bg-white/20 text-white'
                  : 'bg-primary/10 text-primary'
              }`}
            >
              {favoritesCount}
            </span>
          </button>
        </div>

        {activeTab === 'favorites' ? (
          <section className="mt-5 rounded-3xl border border-black/[0.07] bg-white p-5 shadow-[0_24px_50px_-38px_rgba(224,69,80,0.35)] md:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <Heart size={20} className="fill-primary/20 text-primary" />
                </span>
                <div>
                  <h2 className="font-display text-lg font-extrabold text-[#1a1818]">
                    المنتجات المفضلة
                  </h2>
                  <p className="text-[12px] font-medium text-[#9C8A88] tabular-nums">
                    {favoritesCount > 0
                      ? `لديك ${favoritesCount} منتج محفوظ على هذا المتصفح بدون تسجيل دخول`
                      : 'احفظ منتجاتك المفضلة للوصول إليها وإضافتها للسلة في أي وقت'}
                  </p>
                </div>
              </div>

              {favoriteProducts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddAllFavoritesToCart}
                    className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-primary px-4 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover"
                  >
                    <ShoppingBag size={15} />
                    <span>أضف الكل للسلة</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearFavorites}
                    className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-black/10 bg-white px-4 text-[12.5px] font-bold text-[#5B5150] transition hover:border-primary/30 hover:text-primary"
                  >
                    <Trash2 size={14} />
                    <span>مسح المفضلة</span>
                  </button>
                </div>
              )}
            </div>

            {favoriteProducts.length === 0 ? (
              <div className="mt-6 rounded-3xl border border-dashed border-black/10 bg-[#FBF6F5] px-6 py-14 text-center">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
                  <Heart size={24} />
                </span>
                <p className="font-display mt-3 text-[16px] font-extrabold text-[#1a1818]">
                  قائمة المفضلة فارغة حاليًا
                </p>
                <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">
                  اضغط على أيقونة القلب على أي منتج لحفظه هنا والعودة إليه سريعًا.
                </p>
                <Link
                  to="/shop"
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-6 text-[13px] font-extrabold text-white transition hover:bg-primary-hover"
                >
                  <span>تصفح المنتجات</span>
                  <ArrowLeft size={15} />
                </Link>
              </div>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
                {favoriteProducts.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
        {/* Order Tracking Feature Section */}
        <section
          id="order-tracker"
          className="mt-6 rounded-3xl border border-black/[0.07] bg-white p-5 shadow-[0_24px_50px_-38px_rgba(224,69,80,0.45)] md:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-extrabold text-primary">
                <Truck size={13} />
                <span>تتبع الطلبات المباشر</span>
              </span>
              <h2 className="font-display mt-2 text-lg font-extrabold text-[#1a1818] md:text-xl">
                تتبّع حالة طلبك بمعرف الطلب
              </h2>
              <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">
                أدخل رقم الطلب (مثال: <span dir="ltr" className="font-bold text-[#5B5150]">NT-261127-1234</span>) لمعرفة مرحلة التجهيز والشحن الحالية فورًا.
              </p>
            </div>
          </div>

          <form onSubmit={handleTrackSubmit} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
            <label className="flex flex-1 items-center gap-2.5 rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-3 focus-within:border-primary/40 focus-within:bg-white">
              <Search size={18} className="shrink-0 text-[#B4A2A0]" />
              <input
                value={trackInput}
                onChange={(e) => setTrackInput(e.target.value)}
                placeholder="أدخل معرف الطلب مثل NT-261127-1234"
                dir="ltr"
                className="w-full bg-transparent text-right text-[14px] font-bold text-[#1a1818] placeholder:text-right placeholder:font-medium placeholder:text-[#B4A2A0] focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2 rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 py-3 sm:w-52 focus-within:border-primary/40 focus-within:bg-white">
              <input
                value={trackPhone}
                onChange={(e) => setTrackPhone(e.target.value)}
                placeholder="رقم الجوال للتحقق"
                dir="ltr"
                className="w-full bg-transparent text-right text-[13.5px] font-bold text-[#1a1818] placeholder:text-right placeholder:font-medium placeholder:text-[#B4A2A0] focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={trackingLoading}
              className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl bg-primary px-6 text-[13.5px] font-extrabold text-white shadow-[0_14px_26px_-14px_rgba(224,69,80,0.85)] transition hover:bg-primary-hover disabled:opacity-60"
            >
              <Search size={16} />
              <span>{trackingLoading ? 'جارٍ البحث...' : 'تتبّع الطلب'}</span>
            </button>
          </form>

          {/* Quick-fill chips from user's orders */}
          {orders.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] font-bold text-[#9C8A88]">طلباتك الأخيرة:</span>
              {orders.slice(0, 5).map((o) => (
                <button
                  key={o.orderNo}
                  type="button"
                  onClick={() => {
                    setTrackInput(o.orderNo);
                    runLookup(o.orderNo);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-bold transition ${
                    trackingResult?.orderNo === o.orderNo
                      ? 'border-primary bg-primary text-white'
                      : 'border-black/[0.08] bg-[#FBF6F5] text-[#5B5150] hover:border-primary/40 hover:text-primary'
                  }`}
                >
                  <span dir="ltr" className="tabular-nums">{o.orderNo}</span>
                  <span className="opacity-75">· {ORDER_STATUS_LABELS[o.status]}</span>
                </button>
              ))}
            </div>
          )}

          {/* Error State */}
          {trackingError && (
            <div className="mt-5 flex items-center gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-[13px] font-bold text-primary">
              <XCircle size={19} className="shrink-0" />
              <span>{trackingError}</span>
            </div>
          )}

          {/* Tracking Result Card */}
          {trackingResult && (
            <div className="mt-6 min-w-0 overflow-hidden rounded-3xl border border-black/[0.07] bg-[#FBF6F5] p-4 md:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-bold text-[#9C8A88]">معرف الطلب:</span>
                    <span
                      className="font-display text-base font-extrabold text-[#1a1818] tabular-nums"
                      dir="ltr"
                    >
                      {trackingResult.orderNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(trackingResult.orderNo);
                        setCopiedNo(true);
                        setTimeout(() => setCopiedNo(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10.5px] font-bold text-[#5B5150] ring-1 ring-black/[0.06] hover:text-primary"
                    >
                      {copiedNo ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      <span>{copiedNo ? 'تم النسخ' : 'نسخ'}</span>
                    </button>
                    <OrderStatusBadge status={trackingResult.status} />
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-medium text-[#8C7A78]">
                    <Clock size={13} className="shrink-0" />
                    <span>تاريخ الطلب: {formatDateTime(trackingResult.placedAt)}</span>
                    <span className="mx-0.5">·</span>
                    <span>آخر تحديث: {formatDateTime(trackingResult.updatedAt)}</span>
                  </p>
                </div>

                <div className="text-left">
                  <p className="text-[11px] font-bold text-[#9C8A88]">الإجمالي</p>
                  <p className="font-display text-xl font-extrabold text-primary tabular-nums">
                    {money(trackingResult.total)}
                  </p>
                </div>
              </div>

              {/* Status Timeline */}
              {trackingResult.status === 'cancelled' ? (
                <div className="mt-5 flex items-center gap-3 rounded-2xl border border-stone-300 bg-white p-4 text-stone-700">
                  <XCircle size={22} className="shrink-0 text-stone-500" />
                  <div className="min-w-0">
                    <p className="font-display text-[14px] font-extrabold">تم إلغاء هذا الطلب</p>
                    <p className="mt-0.5 text-[12px] font-medium text-[#8C7A78]">
                      إذا كان لديك أي استفسار بخصوص الإلغاء، تواصل معنا عبر خدمة العملاء.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  {TRACKING_STEPS.map((step, idx) => {
                    const Icon = step.icon;
                    const completed = idx <= activeStepIdx;
                    const current = idx === activeStepIdx;
                    return (
                      <div
                        key={step.key}
                        className={`relative min-w-0 rounded-2xl border p-3.5 transition ${
                          current
                            ? 'border-primary bg-white shadow-[0_12px_28px_-18px_rgba(224,69,80,0.65)]'
                            : completed
                              ? 'border-emerald-200 bg-emerald-50/70'
                              : 'border-black/[0.06] bg-white/60 opacity-65'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                              current
                                ? 'bg-primary text-white'
                                : completed
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#F3EAEA] text-[#9C8A88]'
                            }`}
                          >
                            <Icon size={17} />
                          </span>
                          <div className="min-w-0">
                            <p className="font-display text-[12.5px] font-extrabold text-[#1a1818]">
                              {step.title}
                            </p>
                            <p className="text-[10.5px] font-medium text-[#8C7A78]">{step.subtitle}</p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Delivery, Payment & Items Summary */}
              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="min-w-0 overflow-hidden rounded-2xl bg-white p-4 ring-1 ring-black/[0.05]">
                  <p className="font-display text-[13px] font-extrabold text-[#1a1818]">تفاصيل الشحن والدفع</p>
                  <div className="mt-3 space-y-2.5 text-[12px]">
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-[#9C8A88]">طريقة التوصيل:</span>
                      <span className="min-w-0 break-words text-left font-bold text-[#1a1818]">
                        {trackingResult.deliveryLabel || 'توصيل قياسي'}
                        {trackingResult.deliveryDays ? ` (${trackingResult.deliveryDays})` : ''}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-[#9C8A88]">طريقة الدفع:</span>
                      <span className="min-w-0 break-words text-left font-bold text-[#1a1818]">
                        {trackingResult.paymentLabel || '—'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="shrink-0 text-[#9C8A88]">حالة الدفع:</span>
                      <span
                        className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                          trackingResult.paymentVerified
                            ? 'bg-emerald-500/12 text-emerald-700'
                            : 'bg-amber-500/12 text-amber-700'
                        }`}
                      >
                        {trackingResult.paymentVerified ? (
                          <>
                            <ShieldCheck size={12} className="shrink-0" />
                            <span>تم تأكيد الدفع</span>
                          </>
                        ) : (
                          <>
                            <CreditCard size={12} className="shrink-0" />
                            <span>بانتظار التأكيد / عند الاستلام</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="min-w-0 overflow-hidden rounded-2xl bg-white p-4 ring-1 ring-black/[0.05]">
                  <p className="font-display text-[13px] font-extrabold text-[#1a1818]">
                    المنتجات ({trackingResult.itemsCount})
                  </p>
                  <div className="mt-2.5 space-y-2 text-[12px]">
                    {trackingResult.itemsSummary.map((item, idx) => (
                      <div key={`${item.name}-${idx}`} className="flex items-start justify-between gap-3">
                        <span className="min-w-0 flex-1 break-words font-medium leading-relaxed text-[#5B5150]">
                          {item.name} <span className="whitespace-nowrap text-[#B4A2A0]">×{item.qty}</span>
                        </span>
                        <span className="shrink-0 font-bold text-[#1a1818] tabular-nums">
                          {money(item.price * item.qty)}
                        </span>
                      </div>
                    ))}
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-black/[0.06] pt-2 text-[11.5px] text-[#8C7A78]">
                      <span>الشحن</span>
                      <span className="font-bold tabular-nums">{money(trackingResult.delivery)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {(whatsappClean || matchedTrackedOrder) && (
                <div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-black/[0.05]">
                  <p className="min-w-0 break-words text-[12px] font-bold text-[#5B5150]">
                    هل لديك استفسار عن الطلب{' '}
                    <span dir="ltr" className="inline-block whitespace-nowrap font-extrabold text-[#1a1818] tabular-nums">
                      {trackingResult.orderNo}
                    </span>
                    ؟
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {matchedTrackedOrder &&
                      (matchedTrackedOrder.status === 'new' || matchedTrackedOrder.status === 'preparing') && (
                        confirmCancelOrderNo === `track-${matchedTrackedOrder.orderNo}` ? (
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1">
                            <span className="text-[11px] font-bold text-amber-800">تأكيد الإلغاء؟</span>
                            <button
                              type="button"
                              disabled={busyOrderNo === matchedTrackedOrder.orderNo}
                              onClick={async () => {
                                setBusyOrderNo(matchedTrackedOrder.orderNo);
                                try {
                                  await cancelCustomerOrder(matchedTrackedOrder);
                                  setTrackingResult((prev) =>
                                    prev ? { ...prev, status: 'cancelled', updatedAt: new Date().toISOString() } : null,
                                  );
                                  setConfirmCancelOrderNo(null);
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'تعذّر إلغاء الطلب');
                                } finally {
                                  setBusyOrderNo(null);
                                }
                              }}
                              className="rounded-lg bg-amber-600 px-2 py-1 text-[11px] font-extrabold text-white disabled:opacity-60"
                            >
                              نعم
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelOrderNo(null)}
                              className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#5B5150]"
                            >
                              تراجع
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteOrderNo(null);
                              setConfirmCancelOrderNo(`track-${matchedTrackedOrder.orderNo}`);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11.5px] font-extrabold text-amber-800 transition hover:bg-amber-100"
                          >
                            <Ban size={13} />
                            <span>إلغاء الطلب</span>
                          </button>
                        )
                      )}

                    {matchedTrackedOrder &&
                      (confirmDeleteOrderNo === `track-${matchedTrackedOrder.orderNo}` ? (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1">
                          <span className="text-[11px] font-bold text-primary">تأكيد الحذف؟</span>
                          <button
                            type="button"
                            disabled={busyOrderNo === matchedTrackedOrder.orderNo}
                            onClick={async () => {
                              setBusyOrderNo(matchedTrackedOrder.orderNo);
                              try {
                                await deleteOrder(matchedTrackedOrder, 'customer');
                                setTrackingResult(null);
                                setConfirmDeleteOrderNo(null);
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'تعذّر حذف الطلب');
                              } finally {
                                setBusyOrderNo(null);
                              }
                            }}
                            className="rounded-lg bg-primary px-2 py-1 text-[11px] font-extrabold text-white disabled:opacity-60"
                          >
                            حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderNo(null)}
                            className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#5B5150]"
                          >
                            تراجع
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmCancelOrderNo(null);
                            setConfirmDeleteOrderNo(`track-${matchedTrackedOrder.orderNo}`);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-[11.5px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                        >
                          <Trash2 size={13} />
                          <span>حذف</span>
                        </button>
                      ))}

                    {whatsappClean && (
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsApp(
                            whatsappClean,
                            `مرحبًا، أود الاستفسار عن حالة طلبي رقم: ${trackingResult.orderNo}`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-[12px] font-extrabold text-white transition hover:opacity-90"
                      >
                        <MessageCircle size={15} />
                        <span>تواصل عبر واتساب</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Bottom 2 Columns: Profile Settings & Recent Orders */}
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* Customer Profile Form */}
          <section className="rounded-3xl border border-black/[0.06] bg-white p-5 md:p-6">
            <h2 className="font-display text-lg font-extrabold text-[#1a1818]">بيانات التوصيل والحساب</h2>
            <p className="mt-1 text-[12px] font-medium text-[#9C8A88]">
              احفظ اسمك ورقمك وعنوانك لتسريع إتمام الطلبات القادمة.
            </p>

            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">الاسم الكامل</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: أحمد محمود"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">رقم الموبايل</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01xxxxxxxxx"
                  dir="ltr"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-right text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">المحافظة / المدينة</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="القاهرة"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">العنوان</label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="الحي / الشارع"
                    className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="flex-1 rounded-2xl bg-primary px-5 py-3 text-[13px] font-extrabold text-white transition hover:bg-primary-hover disabled:opacity-60"
                >
                  {savingProfile ? 'جارٍ الحفظ...' : 'حفظ البيانات'}
                </button>
                {profile && (
                  <button
                    type="button"
                    onClick={() => {
                      saveProfile(null);
                      notify('تم مسح بيانات التوصيل المحفوظة');
                    }}
                    className="rounded-2xl border border-black/10 px-4 py-3 text-[12px] font-bold text-[#5B5150] hover:bg-black/[0.03]"
                  >
                    مسح البيانات
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Customer Orders History */}
          <section className="rounded-3xl border border-black/[0.06] bg-white p-5 md:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-extrabold text-[#1a1818]">طلباتك المسجلة</h2>
              <Link to="/orders" className="inline-flex items-center gap-1 text-[12px] font-bold text-primary hover:underline">
                <span>عرض الكل</span>
                <ArrowLeft size={13} />
              </Link>
            </div>

            {orders.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-black/10 bg-[#FBF6F5] px-5 py-10 text-center">
                <Package size={26} className="mx-auto text-[#B4A2A0]" />
                <p className="mt-2 text-[13px] font-bold text-[#1a1818]">لا توجد طلبات مسجّلة على هذا الحساب بعد</p>
                <p className="mt-1 text-[11.5px] font-medium text-[#9C8A88]">
                  يمكنك تتبع أي طلب عبر إدخال معرف الطلب في الأعلى.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {orders.slice(0, 6).map((order) => {
                  const canCancel = order.status === 'new' || order.status === 'preparing';
                  return (
                    <div
                      key={order.orderNo}
                      className="space-y-2.5 rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-display text-[13px] font-extrabold text-[#1a1818]" dir="ltr">
                              {order.orderNo}
                            </span>
                            <OrderStatusBadge status={order.status} />
                          </div>
                          <p className="mt-1 text-[11px] font-medium text-[#8C7A78]">
                            {order.itemsCount} منتج · {money(order.total)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setTrackInput(order.orderNo);
                              runLookup(order.orderNo);
                              document.getElementById('order-tracker')?.scrollIntoView({ behavior: 'smooth' });
                            }}
                            className="rounded-xl bg-white px-3 py-1.5 text-[11.5px] font-extrabold text-primary ring-1 ring-primary/20 transition hover:bg-primary hover:text-white"
                          >
                            تتبع الحالة
                          </button>

                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteOrderNo(null);
                                setConfirmCancelOrderNo(
                                  confirmCancelOrderNo === order.orderNo ? null : order.orderNo,
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-800 transition hover:bg-amber-100"
                            >
                              <Ban size={12} />
                              <span>إلغاء</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setConfirmCancelOrderNo(null);
                              setConfirmDeleteOrderNo(
                                confirmDeleteOrderNo === order.orderNo ? null : order.orderNo,
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-primary/20 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                          >
                            <Trash2 size={12} />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>

                      {confirmCancelOrderNo === order.orderNo && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11.5px]">
                          <span className="font-bold text-amber-800">هل تريد إلغاء الطلب {order.orderNo}؟</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyOrderNo === order.orderNo}
                              onClick={async () => {
                                setBusyOrderNo(order.orderNo);
                                try {
                                  await cancelCustomerOrder(order);
                                  if (trackingResult?.orderNo.toUpperCase() === order.orderNo.toUpperCase()) {
                                    setTrackingResult((prev) =>
                                      prev ? { ...prev, status: 'cancelled', updatedAt: new Date().toISOString() } : null,
                                    );
                                  }
                                  setConfirmCancelOrderNo(null);
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'تعذّر إلغاء الطلب');
                                } finally {
                                  setBusyOrderNo(null);
                                }
                              }}
                              className="rounded-lg bg-amber-600 px-2.5 py-1 font-extrabold text-white disabled:opacity-60"
                            >
                              نعم، إلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelOrderNo(null)}
                              className="rounded-lg px-2 py-1 font-bold text-[#5B5150]"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}

                      {confirmDeleteOrderNo === order.orderNo && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-[11.5px]">
                          <span className="font-bold text-primary">تأكيد حذف الطلب {order.orderNo} نهائيًا؟</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyOrderNo === order.orderNo}
                              onClick={async () => {
                                setBusyOrderNo(order.orderNo);
                                try {
                                  await deleteOrder(order, 'customer');
                                  if (trackingResult?.orderNo.toUpperCase() === order.orderNo.toUpperCase()) {
                                    setTrackingResult(null);
                                  }
                                  setConfirmDeleteOrderNo(null);
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'تعذّر حذف الطلب');
                                } finally {
                                  setBusyOrderNo(null);
                                }
                              }}
                              className="rounded-lg bg-primary px-2.5 py-1 font-extrabold text-white disabled:opacity-60"
                            >
                              نعم، حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderNo(null)}
                              className="rounded-lg px-2 py-1 font-bold text-[#5B5150]"
                            >
                              تراجع
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
          </>
        )}
        <div className="mt-6 flex justify-center">
          <Link
            to="/admin"
            className="inline-flex items-center gap-2 rounded-2xl border border-black/[0.08] bg-white px-4 py-2.5 text-[12.5px] font-bold text-[#5B5150] shadow-sm transition hover:border-primary/30 hover:text-primary"
          >
            <ShieldCheck size={15} />
            <span>لوحة التحكم (الإدارة)</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
