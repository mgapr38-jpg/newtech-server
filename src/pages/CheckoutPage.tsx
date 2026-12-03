import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Landmark,
  MapPin,
  Package,
  Truck,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { Link, useNavigate } from '../context/RouterContext';
import { generateOrderNo, useStore } from '../context/StoreContext';
import { openWhatsApp } from '../components/StoreUI';
import { useSeo } from '../utils/seo';
import type { Order } from '../types';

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
    `الإجمالي: ${moneyFn(order.total)}`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export default function CheckoutPage() {
  const navigate = useNavigate();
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

  const paymentMethods = useMemo(
    () => settings.paymentMethods.filter((m) => m.enabled && m.label.trim()),
    [settings.paymentMethods],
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
  const [paymentKey, setPaymentKey] = useState(paymentMethods[0]?.key || 'cod');
  const [deliveryKey, setDeliveryKey] = useState(deliveryMethods[0]?.key || 'normal');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentProof, setPaymentProof] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!placedOrder && cart.length === 0) {
      navigate('/cart', { replace: true });
    }
  }, [cart.length, placedOrder, navigate]);

  const selectedDelivery = useMemo(
    () => deliveryMethods.find((d) => d.key === deliveryKey) || deliveryMethods[0] || null,
    [deliveryMethods, deliveryKey],
  );
  const selectedPayment = useMemo(
    () => paymentMethods.find((p) => p.key === paymentKey) || paymentMethods[0] || null,
    [paymentMethods, paymentKey],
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

  const handleReceiptChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingProof(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPaymentProof(reader.result);
      }
      setUploadingProof(false);
    };
    reader.onerror = () => {
      notify('تعذّر قراءة صورة الإيصال، جرّب إدخال رقم العملية.');
      setUploadingProof(false);
    };
    reader.readAsDataURL(file);
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 3) next.name = 'اكتب الاسم الكامل';
    if (normalizeDigits(form.phone).length < 9) next.phone = 'رقم جوال غير صحيح';
    if (form.city.trim().length < 2) next.city = 'اكتب المدينة';
    if (form.address.trim().length < 5) next.address = 'اكتب العنوان بالتفصيل';
    if (selectedPayment?.proof && !paymentRef.trim() && !paymentProof) {
      next.paymentRef = 'أدخل رقم العملية أو أرفق صورة الإيصال';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    const orderNo = generateOrderNo();
    const needsProof = Boolean(selectedPayment?.proof);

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
      payment: selectedPayment?.key || 'cod',
      paymentLabel: selectedPayment?.label || 'الدفع عند الاستلام',
      paymentRef: needsProof ? paymentRef.trim() : '',
      paymentProof: needsProof ? paymentProof : '',
      paymentVerified: false,
      status: 'pending',
      placedAt: new Date().toISOString(),
    };

    try {
      // 1. First await confirmation that the order is saved in Appwrite
      await placeOrder(newOrder);

      // 2. Save order to customer's localStorage order history (handled in placeOrder via customerOrders state)
      // 3. Clear active cart (while keeping saved name, phone, and address cached for next time)
      clearCart();
      setPlacedOrder(newOrder);

      // 4. Finally open WhatsApp with the formatted order summary
      const waPhone = String(settings.whatsapp || settings.phone || '').replace(/\D/g, '');
      if (waPhone) {
        openWhatsApp(waPhone, formatWhatsAppOrderText(newOrder, money));
      }

      notify('تم إرسال طلبك بنجاح');
    } catch (err) {
      console.error('Failed to submit order to Appwrite:', err);
      notify('تعذّر حفظ الطلب في الخادم السحابي. يرجى التحقق من الاتصال والمحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  if (placedOrder) {
    const waPhone = String(settings.whatsapp || settings.phone || '').replace(/\D/g, '');
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-10 md:px-8 md:py-16">
        <div className="rounded-[28px] border border-black/[0.06] bg-white p-6 text-center shadow-sm md:p-8">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-[#1F9D6B]/12 text-[#1F9D6B]">
            <CheckCircle2 size={34} />
          </span>
          <h1 className="font-display mt-4 text-2xl font-extrabold text-[#1a1818]">تم استلام طلبك</h1>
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

          {placedOrder.paymentRef || placedOrder.paymentProof ? (
            <p className="mt-4 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-[12px] font-bold text-amber-800">
              طلبك بانتظار تأكيد الدفع — سنراجع التحويل ونحدّث حالة الدفع في صفحة «طلباتي».
            </p>
          ) : null}

          {waPhone && (
            <div className="mt-5 rounded-2xl border border-[#25D366]/30 bg-[#25D366]/8 p-4">
              <p className="text-[12.5px] font-bold text-[#1a1818]">
                خطوة أخيرة: ابعت تفاصيل طلبك لنا على واتساب المتجر حتى نجهّزه فورًا.
              </p>
              <button
                type="button"
                onClick={() => openWhatsApp(waPhone, formatWhatsAppOrderText(placedOrder, money))}
                className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 text-[13.5px] font-extrabold text-white transition hover:brightness-95"
              >
                <span>إرسال الطلب على واتساب المتجر</span>
              </button>
              <p className="mt-2 text-[11px] font-medium text-[#7A6C6A]">
                هيفتح واتساب برسالة فيها كل تفاصيل طلبك — اضغط «إرسال» فقط، وطلبك يوصل لنا على طول.
              </p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2.5">
            <Link
              to={`/account?order=${encodeURIComponent(placedOrder.orderNo)}`}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white transition hover:bg-primary-hover"
            >
              <Package size={16} />
              <span>تتبّع طلبك الآن</span>
            </Link>
            <Link
              to="/"
              className="flex h-11 flex-1 items-center justify-center rounded-2xl border border-black/10 px-5 text-[13px] font-bold text-[#5B5150] hover:bg-black/[0.03]"
            >
              العودة للرئيسية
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

          {/* Payment Method */}
          {paymentMethods.length > 0 && (
            <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
              <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">طريقة الدفع</h2>
              <div className="mt-3 space-y-2.5">
                {paymentMethods.map((method) => {
                  const active = selectedPayment?.key === method.key;
                  const Icon =
                    method.key === 'cod' ? Banknote : method.key === 'transfer' ? Landmark : Wallet;
                  return (
                    <button
                      key={method.key}
                      type="button"
                      onClick={() => setPaymentKey(method.key)}
                      className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-right transition ${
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
                        <span className="block text-[13px] font-extrabold text-[#1a1818]">
                          {method.label}
                        </span>
                        {method.hint && (
                          <span className="mt-0.5 block text-[11.5px] font-medium text-[#9C8A88]">
                            {method.hint}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedPayment?.proof && (
                <div className="mt-4 space-y-3 rounded-2xl border border-primary/15 bg-[#FBF6F5] p-4">
                  {selectedPayment.details ? (
                    <>
                      <p className="text-[12px] font-bold text-[#5B5150]">
                        حوّل المبلغ على البيانات التالية، ثم أدخل رقم العملية أو أرفق صورة الإيصال.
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
                      أدخل رقم العملية أو أرفق صورة إيصال العربون / التحويل إن وُجد.
                    </p>
                  )}

                  <div>
                    <label className="mb-1 block text-[11.5px] font-bold text-[#5B5150]">
                      رقم العملية / المرجع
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
          )}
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

            <button
              type="submit"
              disabled={submitting}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[14px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover disabled:opacity-60"
            >
              <span>{submitting ? 'جارٍ إرسال الطلب…' : 'تأكيد الطلب'}</span>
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
