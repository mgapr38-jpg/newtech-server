import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Heart,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Star,
  Truck,
  ZoomIn,
} from 'lucide-react';
import { Link, useNavigate, useRouter } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { ImageLightbox, ProductCard, ProductImage, SectionHeading } from '../components/StoreUI';
import { buildProductJsonLd, summarizeText, useSeo } from '../utils/seo';

export default function ProductDetailPage({ sku }: { sku: string }) {
  const navigate = useNavigate();
  const { products, addToCart, money, catLabel, scopeKeys, settings, shareProduct, isFavorite, toggleFavorite } = useStore();
  const [qty, setQty] = useState(1);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    setQty(1);
    setActiveImgIdx(0);
    setLightboxIdx(null);
  }, [sku]);

  const decodedSku = useMemo(() => {
    try {
      return decodeURIComponent(sku);
    } catch {
      return sku;
    }
  }, [sku]);
  const product = useMemo(
    () => products.find((p) => p.sku === decodedSku || p.id === decodedSku || p.sku === sku || p.id === sku),
    [products, decodedSku, sku],
  );

  const related = useMemo(() => {
    if (!product) return [];
    return products
      .filter((p) => p.category === product.category && p.sku !== product.sku)
      .slice(0, 4);
  }, [products, product]);

  const storeName = settings.storeName || 'New Tech';
  const productCatLabel = product ? catLabel(product.category) : 'منتجات';
  const productJsonLd = useMemo(
    () => (product ? buildProductJsonLd(product, productCatLabel, storeName) : null),
    [product, productCatLabel, storeName],
  );

  const productDesc = product
    ? summarizeText(
        product.desc || (Array.isArray(product.features) ? product.features.join(' · ') : ''),
        130,
      ) || `${product.name} من ${storeName} (نيو تيك)`
    : 'المنتج غير متوفر حاليًا';

  useSeo({
    title: product
      ? `${product.name} | ${storeName} - نيو تيك`
      : `المنتج غير موجود | ${storeName} - نيو تيك`,
    description: product
      ? `${productDesc} — السعر ${money(product.price)} بضمان سنة وشحن لكل المحافظات.`
      : 'تعذر العثور على هذا المنتج في متجر New Tech - نيو تيك.',
    canonicalPath: product ? `/product/${encodeURIComponent(product.sku)}` : `/product/${encodeURIComponent(decodedSku)}`,
    image: product?.image || settings.logo || '/pwa-512x512.png',
    ogType: product ? 'product' : 'website',
    robots: product ? undefined : 'noindex, follow',
    keywords: product
      ? `${product.name}, ${product.sku}, ${productCatLabel}, New Tech, نيو تيك`
      : undefined,
    jsonLd: productJsonLd,
  });

  const { goBackToShop, getShopBrowseState } = useRouter();
  const savedShopState = useMemo(() => getShopBrowseState(), [getShopBrowseState, sku]);
  const returnToCategoryUrl = useMemo(() => {
    if (!product) return savedShopState?.url || '/shop';
    if (savedShopState) {
      const catMatches =
        savedShopState.cat === 'all' ||
        savedShopState.cat === product.category ||
        scopeKeys(savedShopState.cat).includes(product.category);
      if (catMatches || savedShopState.offers || savedShopState.fav) {
        return savedShopState.url;
      }
    }
    return `/shop?cat=${encodeURIComponent(product.category)}`;
  }, [product, savedShopState, scopeKeys]);

  if (!product) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-20 text-center md:px-8">
        <p className="font-display text-xl font-extrabold text-[#1a1818]">المنتج غير موجود</p>
        <p className="mt-2 text-[13px] font-medium text-[#9C8A88]">ربما تم حذفه أو تغيّر رابطه.</p>
        <button
          type="button"
          onClick={() => goBackToShop(savedShopState?.url || '/shop')}
          className="mt-5 inline-flex rounded-2xl bg-primary px-6 py-3 text-[13px] font-bold text-white"
        >
          العودة إلى المتجر
        </button>
      </div>
    );
  }

  const images = (Array.isArray(product.images) && product.images.length
    ? product.images
    : product.image
      ? [product.image]
      : []
  ).filter(Boolean);

  const discountPct =
    product.oldPrice && Number(product.oldPrice) > Number(product.price)
      ? Math.round((1 - Number(product.price) / Number(product.oldPrice)) * 100)
      : 0;

  const features = Array.isArray(product.features) ? product.features.filter(Boolean) : [];

  const isOutOfStock = Boolean(product.outOfStock);

  const handleBuyNow = () => {
    if (isOutOfStock) return;
    addToCart(product, qty);
    navigate('/checkout');
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 md:px-8 md:py-8">
      {/* Breadcrumbs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-bold text-[#B4A2A0]">
          <Link to="/" className="hover:text-primary">
            الرئيسية
          </Link>
          <ChevronLeft size={12} />
          <Link
            to={returnToCategoryUrl}
            restoreScroll
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                goBackToShop(returnToCategoryUrl);
              }
            }}
            className="hover:text-primary"
          >
            {catLabel(product.category)}
          </Link>
          <ChevronLeft size={12} />
          <span className="clamp-2 text-[#5B5150]">{product.name}</span>
        </div>
        <button
          type="button"
          onClick={() => goBackToShop(returnToCategoryUrl)}
          className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-bold text-[#7A6C6A] transition hover:text-primary"
        >
          <ChevronRight size={14} />
          <span>العودة للمتجر</span>
        </button>
      </div>

      {/* Main Split View */}
      <div className="mt-4 grid gap-6 md:mt-6 md:grid-cols-2 md:gap-10">
        {/* Gallery */}
        <div>
          <button
            type="button"
            onClick={() => images.length > 0 && setLightboxIdx(activeImgIdx)}
            aria-label="تكبير الصورة"
            className="relative block w-full overflow-hidden rounded-[26px] border border-black/[0.06] bg-white transition hover:border-primary/20"
          >
            <ProductImage
              src={images[activeImgIdx] || product.image}
              alt={product.name}
              variant="detail"
              priority
              className="aspect-square w-full"
              imgClassName={isOutOfStock ? 'scale-[1.03] blur-[6px]' : ''}
            />
            {isOutOfStock && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 p-4">
                <span
                  dir="ltr"
                  className="rounded-xl border border-white/45 bg-black/70 px-5 py-2.5 text-center font-display text-lg font-black tracking-widest text-white shadow-2xl md:text-2xl"
                >
                  OUT OF STOCK
                </span>
              </div>
            )}
            {images.length > 0 && !isOutOfStock && (
              <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-[10.5px] font-bold text-white backdrop-blur">
                <ZoomIn size={12} />
                <span>اضغط للتكبير</span>
              </span>
            )}
          </button>

          {images.length > 1 && (
            <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-1">
              {images.map((src, i) => (
                <button
                  key={`${src}-${i}`}
                  type="button"
                  onClick={() => setActiveImgIdx(i)}
                  aria-label={`عرض الصورة ${i + 1}`}
                  className={`h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 transition ${
                    i === activeImgIdx ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  <ProductImage src={src} alt="" variant="thumb" className="h-full w-full" />
                </button>
              ))}
            </div>
          )}

          {product.credit && (
            <p className="mt-2 text-[10.5px] font-medium text-[#C0AEAC]">
              كود المنتج: <span dir="ltr">{product.sku}</span> · {product.credit}
            </p>
          )}
        </div>

        {/* Product Info */}
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-primary/10 px-3 py-1 text-[10.5px] font-extrabold text-primary">
              {catLabel(product.category)}
            </span>
            {product.badge && (
              <span className="rounded-full bg-[#1a1818] px-3 py-1 text-[10.5px] font-extrabold text-white">
                {product.badge}
              </span>
            )}
          </div>

          <h1 className="font-display mt-2.5 text-2xl font-extrabold leading-snug text-[#1a1818] md:text-[32px]">
            {product.name}
          </h1>

          {(Number(product.rating) > 0 || Number(product.ownerRating) > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {Number(product.rating) > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="flex items-center gap-0.5">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <Star
                        key={i}
                        size={13}
                        className={
                          i < Math.round(Number(product.rating))
                            ? 'fill-[#F4B740] text-[#F4B740]'
                            : 'text-[#E3D6D4]'
                        }
                      />
                    ))}
                  </span>
                  <span className="text-[12px] font-bold text-[#8C7A78] tabular-nums">
                    {Number(product.rating).toFixed(1)}
                  </span>
                </div>
              )}
              {Number(product.ownerRating) > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                  <Star size={11} className="fill-[#F4B740] text-[#F4B740]" />
                  <span>تقييم المالك: {Number(product.ownerRating).toFixed(1)} / 5</span>
                </span>
              )}
            </div>
          )}

          <div className="mt-4 flex items-end gap-2.5">
            <span className="font-display text-[28px] font-extrabold text-primary tabular-nums md:text-3xl">
              {money(product.price)}
            </span>
            {product.oldPrice && Number(product.oldPrice) > Number(product.price) ? (
              <span className="mb-1.5 text-[14px] font-medium text-[#C0AEAC] line-through tabular-nums">
                {money(product.oldPrice)}
              </span>
            ) : null}
            {discountPct > 0 && (
              <span className="mb-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-extrabold text-primary tabular-nums">
                وفّر {discountPct}%
              </span>
            )}
          </div>

          {product.desc && (
            <p className="mt-4 whitespace-pre-line text-[13.5px] font-medium leading-relaxed text-[#5B5150]">
              {product.desc}
            </p>
          )}

          {features.length > 0 && (
            <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {features.map((feat, idx) => (
                <li
                  key={`${feat}-${idx}`}
                  className="flex items-start gap-2 text-[12.5px] font-medium text-[#5B5150]"
                >
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <Check size={11} strokeWidth={3} />
                  </span>
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Purchase Controls */}
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            {isOutOfStock ? (
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="inline-flex h-12 flex-1 cursor-not-allowed items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-black/10 bg-[#F2ECEB] px-5 text-[14px] font-extrabold text-[#7A6C6A]"
              >
                <span>نفد المخزون</span>
              </button>
            ) : (
              <>
                <div className="flex items-center gap-1 rounded-2xl border border-black/[0.08] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="تقليل الكمية"
                    className="grid h-10 w-10 place-items-center rounded-xl text-[#5B5150] transition hover:bg-black/[0.05]"
                  >
                    <Minus size={16} />
                  </button>
                  <span className="w-8 text-center text-[14px] font-extrabold text-[#1a1818] tabular-nums">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(99, q + 1))}
                    aria-label="زيادة الكمية"
                    className="grid h-10 w-10 place-items-center rounded-xl text-[#5B5150] transition hover:bg-black/[0.05]"
                  >
                    <Plus size={16} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => addToCart(product, qty)}
                  className="inline-flex h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-5 text-[14px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover active:scale-[0.98]"
                >
                  <ShoppingBag size={17} />
                  <span>أضف إلى السلة</span>
                </button>

                <button
                  type="button"
                  onClick={handleBuyNow}
                  className="inline-flex h-12 items-center justify-center whitespace-nowrap rounded-2xl bg-[#1a1818] px-5 text-[13.5px] font-extrabold text-white transition hover:bg-[#2d2929] active:scale-[0.98]"
                >
                  اشترِ الآن
                </button>
              </>
            )}

            {(() => {
              const prodKey = (product.sku || product.id || '').trim();
              const fav = isFavorite(prodKey);
              return (
                <button
                  type="button"
                  onClick={() => toggleFavorite(product)}
                  aria-label={fav ? `إزالة ${product.name} من المفضلة` : `أضف ${product.name} إلى المفضلة`}
                  aria-pressed={fav}
                  title={fav ? 'إزالة من المفضلة' : 'أضف للمفضلة'}
                  className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border transition active:scale-95 ${
                    fav
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-black/10 bg-white text-[#5B5150] hover:border-primary/30 hover:text-primary'
                  }`}
                >
                  <Heart size={19} className={fav ? 'fill-primary text-primary' : ''} />
                </button>
              );
            })()}

            <button
              type="button"
              onClick={() => void shareProduct(product)}
              aria-label={`مشاركة ${product.name}`}
              title="مشاركة المنتج"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-black/10 bg-white text-[#5B5150] transition hover:border-primary/30 hover:text-primary active:scale-95"
            >
              <Share2 size={19} />
            </button>
          </div>

          {/* Trust Info Cards */}
          <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="flex items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3">
              <Truck size={18} className="shrink-0 text-primary" />
              <div>
                <p className="text-[11.5px] font-extrabold text-[#1a1818]">توصيل سريع</p>
                <p className="text-[10.5px] font-medium text-[#9C8A88]">
                  {settings.freeFrom > 0 ? `مجاني فوق ${money(settings.freeFrom)}` : 'لكل المحافظات'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3">
              <ShieldCheck size={18} className="shrink-0 text-primary" />
              <div>
                <p className="text-[11.5px] font-extrabold text-[#1a1818]">ضمان سنة</p>
                <p className="text-[10.5px] font-medium text-[#9C8A88]">ضد عيوب الصناعة</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3">
              <CreditCard size={18} className="shrink-0 text-primary" />
              <div>
                <p className="text-[11.5px] font-extrabold text-[#1a1818]">دفع عند الاستلام</p>
                <p className="text-[10.5px] font-medium text-[#9C8A88]">أو InstaPay / محفظة</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Related Products */}
      {related.length > 0 && (
        <section className="mt-12 md:mt-16">
          <SectionHeading
            title="منتجات مشابهة"
            to={`/shop?cat=${encodeURIComponent(product.category)}`}
            linkLabel="عرض الكل"
          />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {lightboxIdx !== null && (
        <ImageLightbox
          images={images}
          index={lightboxIdx}
          alt={product.name}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </div>
  );
}
