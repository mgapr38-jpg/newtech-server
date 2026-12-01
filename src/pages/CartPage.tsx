import React from 'react';
import { ArrowLeft, Minus, Plus, ShoppingBag, Sparkles, Trash2 } from 'lucide-react';
import { Link } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { ProductImage } from '../components/StoreUI';
import { useSeo } from '../utils/seo';

export default function CartPage() {
  const { cart, cartCount, cartSubtotal, updateCartQty, removeFromCart, money, settings } = useStore();
  useSeo({
    title: `سلة التسوق | ${settings.storeName || 'New Tech'}`,
    description: 'سلة التسوق الخاصة بك في متجر New Tech.',
    canonicalPath: '/cart',
    robots: 'noindex, nofollow',
    jsonLd: null,
  });

  const activeDeliveryMethods = settings.deliveryMethods.filter((d) => d.enabled && d.label.trim());
  const baseFee = activeDeliveryMethods.length
    ? Math.min(...activeDeliveryMethods.map((d) => Number(d.fee) || 0))
    : Number(settings.deliveryFee) || 0;

  const freeFrom = Number(settings.freeFrom) || 0;
  const deliveryCost = cart.length === 0 || (freeFrom > 0 && cartSubtotal >= freeFrom) ? 0 : baseFee;
  const total = cartSubtotal + deliveryCost;
  const remainingForFree = freeFrom > 0 ? Math.max(0, freeFrom - cartSubtotal) : 0;

  if (cart.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center md:px-8 md:py-24">
        <span className="mx-auto grid h-20 w-20 place-items-center rounded-[28px] bg-primary/10 text-primary">
          <ShoppingBag size={34} strokeWidth={1.6} />
        </span>
        <h1 className="font-display mt-5 text-xl font-extrabold text-[#1a1818] md:text-2xl">
          سلتك فارغة
        </h1>
        <p className="mt-2 text-[13px] font-medium text-[#9C8A88]">
          اكتشف سماعاتنا وأجهزة الصوت وابدأ ببناء سلتك.
        </p>
        <Link
          to="/shop"
          className="mt-6 inline-flex h-12 items-center gap-2 rounded-2xl bg-primary px-6 text-[13.5px] font-extrabold text-white transition hover:bg-primary-hover"
        >
          <span>ابدأ التسوق</span>
          <ArrowLeft size={16} />
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 md:px-8 md:py-8">
      <h1 className="font-display text-2xl font-extrabold text-[#1a1818] md:text-3xl">سلة التسوق</h1>
      <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88] tabular-nums">
        {cartCount} قطعة في السلة
      </p>

      <div className="mt-5 grid gap-5 md:mt-7 lg:grid-cols-[1fr_360px] lg:gap-8">
        {/* Cart Items */}
        <div className="space-y-3">
          {cart.map((item) => (
            <div
              key={item.sku}
              className="flex gap-3 rounded-3xl border border-black/[0.06] bg-white p-3 md:gap-4 md:p-4"
            >
              <Link to={`/product/${encodeURIComponent(item.sku)}`} className="shrink-0">
                <ProductImage
                  src={item.image}
                  alt={item.name}
                  className="h-24 w-24 rounded-2xl md:h-28 md:w-28"
                />
              </Link>

              <div className="flex min-w-0 flex-1 flex-col justify-between">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/product/${encodeURIComponent(item.sku)}`} className="min-w-0">
                    <h3 className="font-display clamp-2 text-[13.5px] font-bold leading-snug text-[#1a1818] md:text-[14.5px]">
                      {item.name}
                    </h3>
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.sku)}
                    aria-label="حذف من السلة"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[#B4A2A0] transition hover:bg-primary/10 hover:text-primary"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-xl border border-black/[0.08] p-0.5">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.sku, item.qty - 1)}
                      aria-label="تقليل الكمية"
                      className="grid h-8 w-8 place-items-center rounded-lg text-[#5B5150] transition hover:bg-black/[0.05]"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-7 text-center text-[13px] font-extrabold text-[#1a1818] tabular-nums">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.sku, item.qty + 1)}
                      aria-label="زيادة الكمية"
                      className="grid h-8 w-8 place-items-center rounded-lg text-[#5B5150] transition hover:bg-black/[0.05]"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <span className="font-display text-[15px] font-extrabold text-primary tabular-nums">
                    {money(item.price * item.qty)}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Summary */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl border border-black/[0.06] bg-white p-5">
            <h2 className="font-display text-[15px] font-extrabold text-[#1a1818]">ملخص الطلب</h2>

            <div className="mt-4 space-y-2.5 text-[13px]">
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
              <div className="border-t border-dashed border-black/10 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-display text-[13.5px] font-extrabold text-[#1a1818]">الإجمالي</span>
                  <span className="font-display text-lg font-extrabold text-primary tabular-nums">
                    {money(total)}
                  </span>
                </div>
              </div>
            </div>

            {remainingForFree > 0 && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl bg-primary/[0.07] p-3">
                <Sparkles size={15} className="mt-0.5 shrink-0 text-primary" />
                <p className="text-[11.5px] font-bold leading-relaxed text-[#8C5A5E]">
                  أضف بـ {money(remainingForFree)} للحصول على توصيل مجاني.
                </p>
              </div>
            )}

            <Link
              to="/checkout"
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-[14px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover"
            >
              <span>إتمام الطلب</span>
              <ArrowLeft size={16} />
            </Link>

            <Link
              to="/shop"
              className="mt-2.5 flex h-11 w-full items-center justify-center rounded-2xl border border-black/[0.08] text-[13px] font-bold text-[#5B5150] transition hover:bg-black/[0.03]"
            >
              متابعة التسوق
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
