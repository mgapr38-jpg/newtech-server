import React, { useState } from 'react';
import { ArrowLeft, Ban, ChevronDown, Package, Search, Trash2, Truck } from 'lucide-react';
import { Link, useNavigate } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { OrderStatusBadge } from '../components/StoreUI';
import { useSeo } from '../utils/seo';

function formatOrderDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function OrdersPage() {
  const { orders, money, cancelCustomerOrder, deleteOrder, notify, settings } = useStore();
  useSeo({
    title: `طلباتي | ${settings.storeName || 'New Tech'}`,
    description: 'سجل وتتبع طلباتك في متجر New Tech.',
    canonicalPath: '/orders',
    robots: 'noindex, nofollow',
    jsonLd: null,
  });
  const navigate = useNavigate();
  const [expandedId, setExpandedId] = useState<string | null>(orders[0]?.id || null);
  const [trackOrderNo, setTrackOrderNo] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const handleQuickTrack = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = trackOrderNo.trim().toUpperCase();
    if (!cleaned) return;
    navigate(`/account?order=${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-5 md:px-8 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#1a1818] md:text-3xl">طلباتي</h1>
          <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">تابع حالة طلباتك أو ابحث بمعرف الطلب</p>
        </div>
        <Link
          to="/account"
          className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-primary/25 bg-primary/5 px-4 text-[12.5px] font-extrabold text-primary transition hover:bg-primary/10"
        >
          <Truck size={15} />
          <span>صفحة الحساب وتتبع الطلبات</span>
        </Link>
      </div>

      <form
        onSubmit={handleQuickTrack}
        className="mt-4 flex flex-col gap-2 rounded-3xl border border-black/[0.06] bg-white p-3.5 sm:flex-row"
      >
        <label className="flex flex-1 items-center gap-2 rounded-2xl bg-[#FBF6F5] px-3.5 py-2.5">
          <Search size={16} className="shrink-0 text-[#B4A2A0]" />
          <input
            value={trackOrderNo}
            onChange={(e) => setTrackOrderNo(e.target.value)}
            placeholder="تتبّع أي طلب عبر معرف الطلب (مثال: NT-261127-1234)"
            dir="ltr"
            className="w-full bg-transparent text-right text-[13px] font-bold text-[#1a1818] placeholder:text-right placeholder:font-medium placeholder:text-[#B4A2A0] focus:outline-none"
          />
        </label>
        <button
          type="submit"
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-primary px-5 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover"
        >
          <Truck size={15} />
          <span>تتبع الطلب</span>
        </button>
      </form>

      {orders.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-dashed border-black/10 bg-white px-6 py-16 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-[24px] bg-primary/10 text-primary">
            <Package size={28} strokeWidth={1.7} />
          </span>
          <p className="font-display mt-4 text-[15px] font-extrabold text-[#1a1818]">
            لا توجد طلبات بعد
          </p>
          <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">
            عند إتمام أول طلب سيظهر هنا مع حالته.
          </p>
          <Link
            to="/shop"
            className="mt-5 inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white"
          >
            <span>تسوّق الآن</span>
            <ArrowLeft size={15} />
          </Link>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {orders.map((order) => {
            const isOpen = expandedId === order.id;
            return (
              <div
                key={order.id}
                className="overflow-hidden rounded-3xl border border-black/[0.06] bg-white"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : order.id)}
                  className="flex w-full items-center gap-3 p-4 text-right"
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#FBF6F5] text-[#B4A2A0]">
                    <Package size={19} />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-[13.5px] font-extrabold text-[#1a1818] tabular-nums" dir="ltr">
                        {order.orderNo}
                      </span>
                      <OrderStatusBadge status={order.status} />
                    </span>
                    <span className="mt-1 block text-[11px] font-medium text-[#9C8A88]">
                      {formatOrderDate(order.placedAt)} · {order.itemsCount} قطعة
                    </span>
                  </span>

                  <span className="shrink-0 text-left">
                    <span className="font-display block text-[14px] font-extrabold text-primary tabular-nums">
                      {money(order.total)}
                    </span>
                    <ChevronDown
                      size={15}
                      className={`mr-auto mt-1 text-[#B4A2A0] transition ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-dashed border-black/10 px-4 pb-4 pt-3">
                    <div className="space-y-2">
                      {order.items.map((item) => (
                        <div key={item.sku} className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="clamp-2 flex-1 font-medium text-[#5B5150]">
                            {item.name} <span className="text-[#B4A2A0]">×{item.qty}</span>
                          </span>
                          <span className="shrink-0 font-bold text-[#1a1818] tabular-nums">
                            {money(item.price * item.qty)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 grid gap-2 rounded-2xl bg-[#FBF6F5] p-3 text-[11.5px] sm:grid-cols-2">
                      <div>
                        <span className="font-bold text-[#9C8A88]">العميل: </span>
                        <span className="font-bold text-[#1a1818]">{order.customer.name}</span>
                      </div>
                      <div>
                        <span className="font-bold text-[#9C8A88]">الجوال: </span>
                        <span className="font-bold text-[#1a1818] tabular-nums" dir="ltr">
                          {order.customer.phone}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="font-bold text-[#9C8A88]">العنوان: </span>
                        <span className="font-bold text-[#1a1818]">
                          {order.customer.city} — {order.customer.address}
                        </span>
                      </div>
                      <div>
                        <span className="font-bold text-[#9C8A88]">التوصيل: </span>
                        <span className="font-bold text-[#1a1818]">{order.deliveryLabel}</span>
                      </div>
                      <div>
                        <span className="font-bold text-[#9C8A88]">الدفع: </span>
                        <span className="font-bold text-[#1a1818]">{order.paymentLabel}</span>
                      </div>
                      {order.paymentRef && (
                        <div>
                          <span className="font-bold text-[#9C8A88]">رقم العملية: </span>
                          <span className="font-bold text-[#1a1818] tabular-nums" dir="ltr">
                            {order.paymentRef}
                          </span>
                        </div>
                      )}
                    </div>

                    {order.paymentProof && (
                      <div className="mt-3 flex items-center gap-3 rounded-2xl border border-black/[0.06] p-2.5">
                        <img
                          src={order.paymentProof}
                          alt="إيصال الدفع"
                          loading="lazy"
                          decoding="async"
                          className="h-14 w-14 rounded-xl object-cover"
                        />
                        <span className="text-[11.5px] font-bold text-[#5B5150]">صورة إيصال التحويل المرفقة</span>
                      </div>
                    )}

                    {/* Customer Order Actions: Track, Cancel, Delete */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3">
                      <Link
                        to={`/account?order=${encodeURIComponent(order.orderNo)}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-1.5 text-[11.5px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                      >
                        <Truck size={13} />
                        <span>تتبع الطلب</span>
                      </Link>

                      <div className="flex flex-wrap items-center gap-2">
                        {(order.status === 'pending' || order.status === 'new' || order.status === 'preparing') &&
                          (confirmCancelId === order.id ? (
                            <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1">
                              <span className="text-[11px] font-bold text-amber-800">تأكيد إلغاء الطلب؟</span>
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={async () => {
                                  setBusyOrderId(order.id);
                                  try {
                                    await cancelCustomerOrder(order);
                                    setConfirmCancelId(null);
                                  } catch (err) {
                                    notify(err instanceof Error ? err.message : 'تعذّر إلغاء الطلب');
                                  } finally {
                                    setBusyOrderId(null);
                                  }
                                }}
                                className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-extrabold text-white disabled:opacity-60"
                              >
                                نعم، إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(null)}
                                className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#5B5150] hover:bg-black/5"
                              >
                                تراجع
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setConfirmCancelId(order.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-1.5 text-[11.5px] font-extrabold text-amber-800 transition hover:bg-amber-100"
                            >
                              <Ban size={13} />
                              <span>إلغاء الطلب</span>
                            </button>
                          ))}

                        {confirmDeleteId === order.id ? (
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1">
                            <span className="text-[11px] font-bold text-primary">حذف الطلب نهائيًا؟</span>
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={async () => {
                                setBusyOrderId(order.id);
                                try {
                                  await deleteOrder(order, 'customer');
                                  setConfirmDeleteId(null);
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'تعذّر حذف الطلب');
                                } finally {
                                  setBusyOrderId(null);
                                }
                              }}
                              className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-extrabold text-white disabled:opacity-60"
                            >
                              نعم، حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg px-2 py-1 text-[11px] font-bold text-[#5B5150] hover:bg-black/5"
                            >
                              تراجع
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmCancelId(null);
                              setConfirmDeleteId(order.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-primary/25 bg-primary/5 px-3 py-1.5 text-[11.5px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                          >
                            <Trash2 size={13} />
                            <span>حذف الطلب</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
