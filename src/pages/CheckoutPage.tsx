import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  Package,
  ShieldCheck,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from '../context/RouterContext';
import { generateOrderNo, useStore } from '../context/StoreContext';
import { openWhatsApp } from '../components/StoreUI';
import {
  buildPaymentRedirectUrl,
  fetchCachedPublicPaymentMethods,
  getMethodTargetUrl,
  isCodPaymentMethod,
  isPaymentMethodReady,
  readClientPaymentMethodsCache,
  readPendingPaymentSnapshot,
  sanitizePaymentLogo,
  savePendingPaymentSnapshot,
  sortPaymentMethods,
} from '../lib/paymentMethods';
import { readImageFileAsDataUrl } from '../utils/imageUpload';
import { useSeo } from '../utils/seo';
import type { Order, PaymentMethod } from '../types';

function normalizeDigits(val: string) {
  return String(val || '')
    .replace(/[\u0660-\u0669]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[\u06F0-\u06F9]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/\D/g, '');
}

function formatWhatsAppOrderText(order: Order, moneyFn: (n: number) => string) {
  const itemsLines = order.items.map((item) => `• ${item.name} ×${item.qty}`);
  return [
    `طلب جديد ${order.orderNo}`,
    `العميل: ${order.customer.name}`,
    `الموبايل: ${order.customer.phone}`,
    `المدينة: ${order.customer.city}`,
    `العنوان: ${order.customer.address}`,
    order.customer.notes ? `ملاحظة: ${order.customer.notes}` : null,
    '',
    'المنتجات:',
    ...itemsLines,
    '',
    `الشحن: ${order.deliveryLabel || '—'}`,
    `الدفع: ${order.paymentLabel || '—'}`,
    order.paymentRef ? `رقم العملية: ${order.paymentRef}` : null,
    `حالة الدفع: قيد الانتظار (Pending) لحين التأكيد`,
    `الإجمالي: ${moneyFn(order.total)}`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function PaymentLogoBadge({ method, active }: { method: PaymentMethod; active: boolean }) {
  const logoSrc = sanitizePaymentLogo(method.logo, method.key);
  const [imgFailed, setImgFailed] = useState(false);

  if (logoSrc && !imgFailed) {
    return (
      <div
        className={`flex h-16 w-full items-center justify-center overflow-hidden rounded-xl border bg-white p-1 transition ${
          active ? 'border-primary/25 shadow-sm' : 'border-black/[0.06]'
        }`}
      >
        <img
          src={logoSrc}
          alt={method.label}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex h-14 w-full items-center justify-center rounded-xl border font-display text-[13px] font-extrabold ${
        active
          ? 'border-primary/30 bg-primary/10 text-primary'
          : 'border-black/[0.06] bg-[#FBF6F5] text-[#5B5150]'
      }`}
    >
      {method.label}
    </div>
  );
}

export default function CheckoutPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    cart,
    cartSubtotal,
    clearCart,
    notify,
    money,
    settings,
    profile,
    placeOrder,
  } = useStore();

  useSeo({
    title: `إتمام الطلب | ${settings.storeName || 'New Tech'}`,
    description: 'إتمام طلب الشراء في متجر New Tech.',
    canonicalPath: '/checkout',
    robots: 'noindex, nofollow',
    jsonLd: null,
  });

  const isPaymentReturn = searchParams.get('payment_return') === '1';
  const returnedOrderNo = (searchParams.get('order') || '').trim().toUpperCase();
  const pendingSnapshot = useMemo(() => (isPaymentReturn ? readPendingPaymentSnapshot() : null), [isPaymentReturn]);

  const [apiPaymentMethods, setApiPaymentMethods] = useState<PaymentMethod[] | null>(() => {
    const cached = readClientPaymentMethodsCache();
    return cached?.paymentMethods?.length ? cached.paymentMethods : null;
  });

  useEffect(() => {
    let cancelled = false;
    void fetchCachedPublicPaymentMethods().then((fresh) => {
      if (!cancelled && Array.isArray(fresh) && fresh.length > 0) {
        setApiPaymentMethods(fresh);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Prefer cached Server API (/api/payment-methods with ETag/304); fall back gracefully to store settings.
  const paymentMethods = useMemo(
    () =>
      sortPaymentMethods(apiPaymentMethods?.length ? apiPaymentMethods : settings.paymentMethods).filter(
        isPaymentMethodReady,
      ),
    [apiPaymentMethods, settings.paymentMethods],
  );
  const deliveryMethods = useMemo(
    () => settings.deliveryMethods.filter((m) => m.enabled && m.label.trim()),
    [settings.deliveryMethods],
  );

  const [form, setForm] = useState(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem('newtech_store_checkout_form_v1');
        if (raw) return JSON.parse(raw);
      }
    } catch {}
    return {
      name: profile?.name || '',
      phone: profile?.phone || '',
      city: profile?.city || '',
      address: profile?.address || '',
      notes: '',
    };
  });

  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('newtech_store_checkout_form_v1', JSON.stringify(form));
      }
    } catch {}
  }, [form]);

  const [paymentKey, setPaymentKey] = useState<string>(paymentMethods[0]?.key || 'cod');
  const [deliveryKey, setDeliveryKey] = useState(deliveryMethods[0]?.key || 'normal');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentProof, setPaymentProof] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [placedPaymentMethod, setPlacedPaymentMethod] = useState<PaymentMethod | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (paymentMethods.length > 0 && !paymentMethods.some((m) => m.key === paymentKey)) {
      setPaymentKey(paymentMethods[0].key);
    }
  }, [paymentMethods, paymentKey]);

  useEffect(() => {
    if (!placedOrder && !isPaymentReturn && cart.length === 0) {
      navigate('/cart', { replace: true });
    }
  }, [cart.length, placedOrder, isPaymentReturn, navigate]);

  const selectedDelivery = useMemo(
    () => deliveryMethods.find((d) => d.key === deliveryKey) || deliveryMethods[0] || null,
    [deliveryMethods, deliveryKey],
  );
  const selectedPayment = useMemo(
    () => paymentMethods.find((p) => p.key === paymentKey) || paymentMethods[0] || null,
    [paymentMethods, paymentKey],
  );

  const selectedPaymentTargetUrl = selectedPayment ? getMethodTargetUrl(selectedPayment) : '';
  const isOnlineRedirectMethod = Boolean(
    selectedPayment && !isCodPaymentMethod(selectedPayment) && selectedPaymentTargetUrl,
  );
  const requiresProof = Boolean(
    selectedPayment && selectedPayment.proof && !isCodPaymentMethod(selectedPayment),
  );

  const freeFrom = Number(settings.freeFrom) || 0;
  const baseDeliveryFee = Number(selectedDelivery?.fee) || 0;
  const deliveryCost = baseDeliveryFee === 0 || (freeFrom > 0 && cartSubtotal >= freeFrom) ? 0 : baseDeliveryFee;
  const total = cartSubtotal + deliveryCost;

  const setField = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((prev: typeof form) => ({ ...prev, [key]: e.target.value }));
    setErrors((prev: Record<string, string>) => ({ ...prev, [key]: '' }));
  };

  const handleCopyPaymentDetails = async () => {
    if (!selectedPayment?.details) return;
    try {
      await navigator.clipboard.writeText(selectedPayment.details);
      setCopiedDetails(true);
      setTimeout(() => setCopiedDetails(false), 1800);
    } catch {
      setCopiedDetails(false);
    }
  };

  const handleReceiptChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingProof(true);
    setSubmitError('');
    try {
      const compressed = await readImageFileAsDataUrl(file, 900, 0.72);
      setPaymentProof(compressed);
      setErrors((prev) => ({ ...prev, paymentRef: '' }));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة صورة الإيصال، جرّب إدخال رقم العملية.');
    } finally {
      setUploadingProof(false);
    }
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 3) next.name = 'اكتب الاسم الكامل';
    if (normalizeDigits(form.phone).length < 9) next.phone = 'رقم جوال غير صحيح';
    if (form.city.trim().length < 2) next.city = 'اكتب المدينة';
    if (form.address.trim().length < 5) next.address = 'اكتب العنوان بالتفصيل';
    // For redirect-based online methods (like InstaPay link), customer can place the order first,
    // get the direct payment link on the confirmation screen, and send proof later.
    // Cash on Delivery (COD) NEVER requires transaction reference or receipt image.
    if (requiresProof && !isOnlineRedirectMethod && !paymentRef.trim() && !paymentProof) {
      next.paymentRef = 'أدخل رقم العملية أو أرفق صورة الإيصال';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    if (!validate()) return;

    setSubmitting(true);
    const orderNo = generateOrderNo();
    const needsProof = requiresProof;
    const chosenMethod = selectedPayment;

    const newOrder: Order = {
      id: orderNo,
      orderNo,
      items: cart.map((item) => ({ ...item })),
      itemsCount: cart.reduce((sum, item) => sum + item.qty, 0),
      subtotal: cartSubtotal,
      delivery: deliveryCost,
      total,
      deliveryKey: selectedDelivery?.key || '',
      deliveryLabel: selectedDelivery?.label || '',
      deliveryDays: selectedDelivery?.days || '',
      customer: {
        name: form.name.trim(),
        phone: normalizeDigits(form.phone),
        city: form.city.trim(),
        address: form.address.trim(),
        notes: form.notes.trim(),
      },
      payment: chosenMethod?.key || 'cod',
      paymentLabel: chosenMethod?.label || 'الدفع عند الاستلام',
      paymentRef: needsProof ? paymentRef.trim() : '',
      paymentProof: needsProof ? paymentProof : '',
      // Security rule: NEVER mark an order paid from client actions.
      paymentVerified: false,
      status: 'pending',
      placedAt: new Date().toISOString(),
    };

    try {
      await placeOrder(newOrder);

      // Save pending payment snapshot locally BEFORE redirecting or clearing cart so order details persist across tabs/return.
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const redirectUrl = chosenMethod
        ? buildPaymentRedirectUrl(chosenMethod, { orderNo: newOrder.orderNo, total: newOrder.total }, origin)
        : '';

      if (redirectUrl && chosenMethod && !isCodPaymentMethod(chosenMethod)) {
        savePendingPaymentSnapshot({
          orderNo: newOrder.orderNo,
          total: newOrder.total,
          currency: settings.currency || 'ج.م',
          paymentKey: chosenMethod.key,
          paymentLabel: chosenMethod.label,
          redirectUrl,
          savedAt: new Date().toISOString(),
          status: 'pending',
          paymentVerified: false,
        });
      }

      clearCart();
      setPlacedPaymentMethod(chosenMethod);
      setPlacedOrder(newOrder);

      // For COD (or when no external redirect link exists), keep the instant WhatsApp confirmation flow.
      const waPhone = String(settings.whatsapp || settings.phone || '').replace(/\D/g, '');
      if (waPhone && !redirectUrl) {
        openWhatsApp(waPhone, formatWhatsAppOrderText(newOrder, money));
      }

      notify('تم تسجيل طلبك بحالة قيد الانتظار (Pending)');
    } catch (err) {
      console.error('Failed to submit order:', err);
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message
          : 'تعذّر حفظ الطلب. يرجى التحقق من الاتصال والمحاولة مرة أخرى.';
      setSubmitError(msg);
      notify(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Return-from-payment screen: NEVER treat returning from payment URL as proof of payment!
  if (isPaymentReturn && !placedOrder) {
    const displayOrderNo = returnedOrderNo || pendingSnapshot?.orderNo || '';
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10 md:px-8 md:py-16">
        <div className="rounded-[28px] border border-amber-200 bg-white p-6 text-center shadow-sm md:p-8">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-amber-100 text-amber-700">
            <Clock size={34} />
          </span>
          <h1 className="font-display mt-4 text-2xl font-extrabold text-[#1a1818]">
            مرحبًا بعودتك إلى New Tech
          </h1>
          <p className="mt-2 text-[13px] font-medium leading-relaxed text-[#7A6C6A]">
            طلبك ما زال مسجلًا بحالة{' '}
            <span className="font-extrabold text-amber-800">قيد الانتظار (Pending)</span>.
            لن يتم اعتبار الطلب مدفوعًا تلقائيًا بالعودة من صفحة الدفع، وسيتم التأكيد بعد التحقق الفعلي من السداد أو مراجعة الإدارة.
          </p>

          {displayOrderNo && (
            <div className="mt-5 space-y-2 rounded-2xl bg-[#FBF6F5] p-4 text-right text-[12.5px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#9C8A88]">رقم الطلب</span>
                <span className="font-display font-extrabold text-[#1a1818] tabular-nums" dir="ltr">
                  {displayOrderNo}
                </span>
              </div>
              {pendingSnapshot?.paymentLabel && (
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#9C8A88]">طريقة الدفع</span>
                  <span className="font-bold text-[#1a1818]">{pendingSnapshot.paymentLabel}</span>
                </div>
              )}
              {pendingSnapshot?.total ? (
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#9C8A88]">المبلغ</span>
                  <span className="font-extrabold text-primary tabular-nums">
                    {money(pendingSnapshot.total)}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-black/[0.06] pt-2">
                <span className="font-medium text-[#9C8A88]">حالة السداد</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                  <Clock size={12} />
                  <span>قيد الانتظار (Pending)</span>
                </span>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2.5">
            {displayOrderNo && (
              <Link
                to={`/account?order=${encodeURIComponent(displayOrderNo)}`}
                className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white transition hover:bg-primary-hover"
              >
                <Package size={16} />
                <span>تتبّع حالة الطلب</span>
              </Link>
            )}
            <Link
              to="/shop"
              className="flex h-11 flex-1 items-center justify-center rounded-2xl border border-black/10 px-5 text-[13px] font-bold text-[#5B5150] hover:bg-black/[0.03]"
            >
              العودة للمتجر
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (placedOrder) {
    const waPhone = String(settings.whatsapp || settings.phone || '').replace(/\D/g, '');
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const activeMethod =
      placedPaymentMethod ||
      paymentMethods.find((m) => m.key === placedOrder.payment) ||
      null;
    const redirectUrl =
      activeMethod && !isCodPaymentMethod(activeMethod)
        ? buildPaymentRedirectUrl(activeMethod, { orderNo: placedOrder.orderNo, total: placedOrder.total }, origin)
        : '';

    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10 md:px-8 md:py-16">
        <div className="rounded-[28px] border border-black/[0.06] bg-white p-6 text-center shadow-sm md:p-8">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-[#1F9D6B]/12 text-[#1F9D6B]">
            <CheckCircle2 size={34} />
          </span>
          <h1 className="font-display mt-4 text-2xl font-extrabold text-[#1a1818]">تم تسجيل طلبك</h1>
          <p className="mt-1.5 text-[13px] font-medium text-[#7A6C6A]">
            شكرًا {placedOrder.customer.name}! سنتواصل معك على{' '}
            <span dir="ltr" className="font-bold text-[#1a1818]">
              {placedOrder.customer.phone}
            </span>{' '}
            لتأكيد الطلب وموعد التوصيل.
          </p>

          <div className="mt-5 space-y-2 rounded-2xl bg-[#FBF6F5] p-4 text-right text-[12.5px]">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#9C8A88]">رقم الطلب</span>
              <span className="font-display font-extrabold text-[#1a1818] tabular-nums" dir="ltr">
                {placedOrder.orderNo}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#9C8A88]">حالة الطلب</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                <Clock size={12} />
                <span>قيد الانتظار (Pending)</span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#9C8A88]">طريقة التوصيل</span>
              <span className="font-bold text-[#1a1818]">{placedOrder.deliveryLabel}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#9C8A88]">طريقة الدفع</span>
              <span className="font-bold text-[#1a1818]">{placedOrder.paymentLabel}</span>
            </div>
            {placedOrder.paymentRef && (
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#9C8A88]">رقم العملية</span>
                <span className="font-bold text-[#1a1818] tabular-nums" dir="ltr">
                  {placedOrder.paymentRef}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-black/[0.06] pt-2">
              <span className="font-extrabold text-[#1a1818]">الإجمالي</span>
              <span className="font-display text-base font-extrabold text-primary tabular-nums">
                {money(placedOrder.total)}
              </span>
            </div>
          </div>

          {redirectUrl && activeMethod && (
            <div className="mt-5 rounded-2xl border border-primary/25 bg-[#FFF6F6] p-4 text-right">
              <div className="flex items-center gap-3">
                <div className="h-11 w-24 shrink-0 overflow-hidden rounded-xl border border-black/[0.06] bg-white">
                  <img
                    src={sanitizePaymentLogo(activeMethod.logo, activeMethod.key)}
                    alt={activeMethod.label}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-extrabold text-[#1a1818]">
                    أكمل الدفع عبر {activeMethod.label}
                  </p>
                  <p className="mt-0.5 text-[11.5px] font-medium text-[#7A6C6A]">
                    تم حفظ بيانات طلبك ({placedOrder.orderNo}) بأمان قبل الانتقال لصفحة الدفع.
                  </p>
                </div>
              </div>

              <a
                href={redirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3.5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-[14px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.8)] transition hover:bg-primary-hover"
              >
                <span>الانتقال للدفع عبر {activeMethod.label}</span>
                <ExternalLink size={16} />
              </a>

              <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[11.5px] font-bold text-amber-900">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-amber-700" />
                <span>
                  الطلب سيبقى بحالة قيد الانتظار (Pending) ولن يُعتبر مدفوعًا تلقائيًا بمجرد الضغط على الرابط، بل بعد تأكيد السداد الفعلي أو مراجعة الإدارة.
                </span>
              </div>
            </div>
          )}

          {!redirectUrl && (placedOrder.paymentRef || placedOrder.paymentProof) ? (
            <p className="mt-4 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-[12px] font-bold text-amber-800">
              طلبك بانتظار تأكيد الدفع (Pending) — سنراجع التحويل ونحدّث حالة الدفع في صفحة «طلباتي».
            </p>
          ) : null}

          {waPhone && (
            <div className="mt-5 rounded-2xl border border-[#25D366]/30 bg-[#25D366]/8 p-4">
              <p className="text-[12.5px] font-bold text-[#1a1818]">
                {redirectUrl
                  ? 'بعد إتمام التحويل، أرسل رقم الطلب أو صورة الإيصال على واتساب المتجر لتسريع التأكيد.'
                  : 'خطوة أخيرة: ابعت تفاصيل طلبك لنا على واتساب المتجر حتى نجهّزه فورًا.'}
              </p>
              <button
                type="button"
                onClick={() => openWhatsApp(waPhone, formatWhatsAppOrderText(placedOrder, money))}
                className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 text-[13.5px] font-extrabold text-white transition hover:brightness-95"
              >
                <span>إرسال تفاصيل الطلب على واتساب المتجر</span>
              </button>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2.5">
            <Link
              to={`/account?order=${encodeURIComponent(placedOrder.orderNo)}`}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#1a1818] px-5 text-[13px] font-extrabold text-white transition hover:bg-black"
            >
              <Package size={16} />
              <span>تتبّع طلبك الآن</span>
            </Link>
            <Link
              to="/shop"
              className="flex h-11 flex-1 items-center justify-center rounded-2xl border border-black/10 px-5 text-[13px] font-bold text-[#5B5150] hover:bg-black/[0.03]"
            >
              العودة للمتجر
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 md:px-8 md:py-8">
      <h1 className="font-display text-2xl font-extrabold text-[#1a1818] md:text-3xl">إتمام الطلب</h1>
      <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">أكمل بياناتك وسنتولى الباقي</p>

      <form onSubmit={handleSubmit} className="mt-5 grid gap-5 md:mt-7 lg:grid-cols-[1fr_380px] lg:gap-8">
        <div className="space-y-5">
          {/* Customer Details */}
          <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
            <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">بيانات التوصيل</h2>

            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#5B5150]">الاسم الكامل</label>
                <input
                  value={form.name}
                  onChange={setField('name')}
                  placeholder="مثال: أحمد محمود"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
                {errors.name && <p className="mt-1 text-[11px] font-bold text-primary">{errors.name}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#5B5150]">رقم الجوال</label>
                <input
                  value={form.phone}
                  onChange={setField('phone')}
                  placeholder="01xxxxxxxxx"
                  dir="ltr"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-right text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
                {errors.phone && <p className="mt-1 text-[11px] font-bold text-primary">{errors.phone}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#5B5150]">المحافظة / المدينة</label>
                <input
                  value={form.city}
                  onChange={setField('city')}
                  placeholder="القاهرة"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
                {errors.city && <p className="mt-1 text-[11px] font-bold text-primary">{errors.city}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-bold text-[#5B5150]">الحي / العنوان</label>
                <input
                  value={form.address}
                  onChange={setField('address')}
                  placeholder="الحي، الشارع، رقم المبنى"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
                {errors.address && <p className="mt-1 text-[11px] font-bold text-primary">{errors.address}</p>}
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[12px] font-bold text-[#5B5150]">ملاحظات (اختياري)</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={setField('notes')}
                  placeholder="أي تفاصيل تساعد المندوب"
                  className="w-full rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3.5 py-2.5 text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Delivery Method */}
          {deliveryMethods.length > 0 && (
            <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
              <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">طريقة التوصيل</h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {deliveryMethods.map((method) => {
                  const active = selectedDelivery?.key === method.key;
                  const Icon = method.key === 'pickup' ? MapPin : Truck;
                  return (
                    <button
                      key={method.key}
                      type="button"
                      onClick={() => setDeliveryKey(method.key)}
                      className={`flex items-center gap-3 rounded-2xl border p-3.5 text-right transition ${
                        active
                          ? 'border-primary bg-primary/[0.04] ring-1 ring-primary/20'
                          : 'border-black/[0.07] bg-white hover:border-primary/30'
                      }`}
                    >
                      <span
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                          active ? 'bg-primary text-white' : 'bg-[#FBF6F5] text-[#9C8A88]'
                        }`}
                      >
                        <Icon size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-extrabold text-[#1a1818]">{method.label}</span>
                        {method.days && (
                          <span className="mt-0.5 block text-[11px] font-medium text-[#9C8A88]">
                            {method.days}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[12.5px] font-extrabold text-primary tabular-nums">
                        {method.fee === 0 ? 'مجاني' : money(method.fee)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Branded Logo Payment Method Cards */}
          <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">طريقة الدفع</h2>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7A6C6A]">
                <ShieldCheck size={14} className="text-[#1F9D6B]" />
                <span>آمن ومُراجَع من الإدارة</span>
              </span>
            </div>

            {paymentMethods.length === 0 ? (
              <div className="mt-3 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-[12.5px] font-bold text-amber-900">
                <AlertCircle size={16} className="shrink-0" />
                <span>لا توجد طرق دفع مفعّلة حاليًا. يرجى التواصل معنا عبر واتساب لإتمام الطلب.</span>
              </div>
            ) : (
              <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
                {paymentMethods.map((method) => {
                  const active = selectedPayment?.key === method.key;
                  const hasDirectLink = !isCodPaymentMethod(method) && Boolean(getMethodTargetUrl(method));
                  return (
                    <button
                      key={method.key}
                      type="button"
                      onClick={() => {
                        setPaymentKey(method.key);
                        setErrors((prev) => ({ ...prev, paymentRef: '' }));
                        if (isCodPaymentMethod(method)) {
                          setPaymentRef('');
                          setPaymentProof('');
                        }
                      }}
                      aria-pressed={active}
                      className={`group relative flex w-full cursor-pointer flex-col items-stretch gap-2.5 rounded-2xl border-2 p-3 text-right transition-all ${
                        active
                          ? 'border-primary bg-[#FFF6F6] shadow-[0_12px_28px_-18px_rgba(224,69,80,0.65)] ring-2 ring-primary/15'
                          : 'border-black/[0.08] bg-white hover:border-primary/40 hover:bg-[#FFFDFD]'
                      }`}
                    >
                      <span
                        className={`absolute left-2.5 top-2.5 z-10 grid h-6 w-6 place-items-center rounded-full border transition ${
                          active
                            ? 'border-primary bg-primary text-white shadow-sm'
                            : 'border-black/15 bg-white/90 text-transparent group-hover:border-primary/40'
                        }`}
                        aria-hidden="true"
                      >
                        <Check size={13} strokeWidth={3} />
                      </span>

                      <PaymentLogoBadge method={method} active={active} />

                      <div className="min-w-0 px-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-extrabold text-[#1a1818]">
                            {method.label}
                          </span>
                          {hasDirectLink ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-bold text-primary">
                              <ExternalLink size={11} />
                              <span>رابط مباشر</span>
                            </span>
                          ) : !isCodPaymentMethod(method) ? (
                            <span className="inline-flex shrink-0 items-center rounded-md bg-[#FBF6F5] px-1.5 py-0.5 text-[10px] font-bold text-[#7A6C6A]">
                              تحويل / إيصال
                            </span>
                          ) : null}
                        </div>
                        {method.hint && (
                          <span className="mt-0.5 block text-[11.5px] font-medium leading-snug text-[#7A6C6A]">
                            {method.hint}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {isOnlineRedirectMethod && selectedPayment && (
              <div className="mt-4 space-y-3 rounded-2xl border border-primary/20 bg-[#FFF6F6] p-3.5 text-[12px] font-bold text-[#1a1818]">
                <div className="flex items-start gap-2.5">
                  <ExternalLink size={16} className="mt-0.5 shrink-0 text-primary" />
                  <div className="space-y-1">
                    <p>
                      عند تأكيد الطلب، سيتم حفظ طلبك أولًا ثم سيظهر لك زر الانتقال المباشر إلى{' '}
                      <span className="text-primary">{selectedPayment.label}</span> لإتمام السداد.
                    </p>
                    <p className="text-[11px] font-medium text-[#7A6C6A]">
                      يبقى الطلب بحالة قيد الانتظار (Pending) لحين التحقق الفعلي من الدفع أو مراجعة الإدارة.
                    </p>
                  </div>
                </div>
                {selectedPaymentTargetUrl && (
                  <a
                    href={selectedPaymentTargetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover"
                  >
                    <span>فتح رابط الدفع المباشر ({selectedPayment.label})</span>
                    <ExternalLink size={14} />
                  </a>
                )}
              </div>
            )}

            {requiresProof && selectedPayment && (
              <div className="mt-4 space-y-3 rounded-2xl border border-black/[0.08] bg-[#FBF6F5] p-4">
                {selectedPayment.details ? (
                  <>
                    <p className="text-[12px] font-bold text-[#5B5150]">
                      {isOnlineRedirectMethod
                        ? 'بيانات التحويل (اختياري إدخال رقم العملية الآن أو إرساله بعد الدفع):'
                        : 'حوّل المبلغ على البيانات التالية، ثم أدخل رقم العملية أو أرفق صورة الإيصال.'}
                    </p>
                    <div className="rounded-2xl border border-black/[0.06] bg-white p-3">
                      <pre className="whitespace-pre-wrap font-sans text-[12px] font-bold leading-relaxed text-[#1a1818]">
                        {selectedPayment.details}
                      </pre>
                      <button
                        type="button"
                        onClick={handleCopyPaymentDetails}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-1.5 text-[11.5px] font-extrabold text-primary transition hover:bg-primary/15"
                      >
                        {copiedDetails ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedDetails ? 'تم النسخ' : 'نسخ البيانات'}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[12px] font-bold text-[#5B5150]">
                    {isOnlineRedirectMethod
                      ? 'يمكنك إدخال رقم العملية أو إرفاق صورة الإيصال الآن (اختياري).'
                      : 'أدخل رقم العملية أو أرفق صورة إيصال العربون / التحويل إن وُجد.'}
                  </p>
                )}

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    رقم العملية / المرجع {isOnlineRedirectMethod ? '(اختياري)' : ''}
                  </label>
                  <input
                    value={paymentRef}
                    onChange={(e) => {
                      setPaymentRef(e.target.value);
                      setErrors((prev) => ({ ...prev, paymentRef: '' }));
                    }}
                    placeholder="مثال: 123456789"
                    dir="ltr"
                    className="w-full rounded-2xl border border-black/[0.08] bg-white px-3.5 py-2.5 text-right text-[13px] font-medium text-[#1a1818] focus:border-primary/40 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                    صورة الإيصال (اختياري)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleReceiptChange}
                    className="hidden"
                  />
                  {paymentProof ? (
                    <div className="flex items-center gap-3 rounded-2xl border border-black/[0.08] bg-white p-2.5">
                      <img
                        src={paymentProof}
                        alt="الإيصال"
                        loading="lazy"
                        decoding="async"
                        className="h-14 w-14 rounded-xl object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-bold text-[#1F9D6B]">تم إرفاق الإيصال</p>
                        <button
                          type="button"
                          onClick={() => setPaymentProof('')}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                        >
                          <X size={12} />
                          <span>إزالة الإيصال</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingProof}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-10 items-center gap-2 rounded-2xl border border-dashed border-primary/35 bg-white px-4 text-[12px] font-bold text-primary transition hover:bg-primary/5"
                    >
                      <Upload size={15} />
                      <span>{uploadingProof ? 'جارٍ الرفع…' : 'أرفق صورة الإيصال'}</span>
                    </button>
                  )}
                </div>

                {errors.paymentRef && (
                  <p className="text-[11px] font-bold text-primary">{errors.paymentRef}</p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Order Summary */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
            <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">طلبك</h2>

            <div className="mt-3 max-h-60 space-y-2.5 overflow-y-auto pr-0.5">
              {cart.map((item) => (
                <div key={item.sku} className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="clamp-2 flex-1 font-medium text-[#5B5150]">
                    {item.name} <span className="font-bold text-[#B4A2A0]">×{item.qty}</span>
                  </span>
                  <span className="shrink-0 font-bold text-[#1a1818] tabular-nums">
                    {money(item.price * item.qty)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-2 border-t border-dashed border-black/10 pt-3 text-[13px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#7A6C6A]">المجموع الفرعي</span>
                <span className="font-bold text-[#1a1818] tabular-nums">{money(cartSubtotal)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#7A6C6A]">التوصيل</span>
                <span className={`font-bold tabular-nums ${deliveryCost === 0 ? 'text-[#1F9D6B]' : 'text-[#1a1818]'}`}>
                  {deliveryCost === 0 ? 'مجاني' : money(deliveryCost)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-black/10 pt-2">
                <span className="font-display text-[14px] font-extrabold text-[#1a1818]">الإجمالي</span>
                <span className="font-display text-lg font-extrabold text-primary tabular-nums">
                  {money(total)}
                </span>
              </div>
            </div>

            {submitError && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-primary/25 bg-[#FFF4F5] p-3 text-[12px] font-bold text-primary">
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || paymentMethods.length === 0}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[14px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover disabled:opacity-60"
            >
              <span>
                {submitting
                  ? 'جارٍ تسجيل الطلب…'
                  : isOnlineRedirectMethod && selectedPayment
                    ? `تسجيل الطلب والدفع عبر ${selectedPayment.label}`
                    : 'تأكيد الطلب'}
              </span>
              <ArrowLeft size={16} />
            </button>

            <p className="mt-3 text-center text-[11px] font-medium text-[#9C8A88]">
              بتأكيد الطلب أنت توافق على سياسة {settings.storeName} للاستبدال والضمان.
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}
