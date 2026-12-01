import React from 'react';
import { ArrowLeft, Heart, ShoppingBag, Trash2 } from 'lucide-react';
import { Link } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/StoreUI';
import { useSeo } from '../utils/seo';

export default function FavoritesPage() {
  const { favoriteProducts, favoritesCount, addToCart, clearFavorites, notify, settings } = useStore();
  useSeo({
    title: `المفضلة | ${settings.storeName || 'New Tech'}`,
    description: 'قائمة المنتجات المفضلة في متجر New Tech.',
    canonicalPath: '/favorites',
    robots: 'noindex, nofollow',
    jsonLd: null,
  });

  const handleAddAllToCart = () => {
    if (!favoriteProducts.length) return;
    favoriteProducts.forEach((p) => addToCart(p, 1));
    notify(`تمت إضافة ${favoriteProducts.length} منتج من المفضلة إلى السلة`);
  };

  return (
    <div className="warm-wash min-h-[calc(100dvh-4rem)]">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-black/[0.06] bg-white p-5 md:p-6">
          <div className="flex items-center gap-3.5">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Heart size={22} className="fill-primary/20 text-primary" />
            </span>
            <div>
              <h1 className="font-display text-xl font-extrabold text-[#1a1818] md:text-2xl">
                المنتجات المفضلة
              </h1>
              <p className="mt-0.5 text-[12.5px] font-medium text-[#9C8A88] tabular-nums">
                {favoritesCount > 0
                  ? `لديك ${favoritesCount} منتج محفوظ في المفضلة`
                  : 'احفظ منتجاتك المفضلة للوصول إليها بسرعة'}
              </p>
            </div>
          </div>

          {favoriteProducts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddAllToCart}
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
                <span>مسح القائمة</span>
              </button>
            </div>
          )}
        </div>

        <div className="mt-6">
          {favoriteProducts.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-black/10 bg-white px-6 py-16 text-center">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-primary/10 text-primary">
                <Heart size={28} />
              </span>
              <h2 className="font-display mt-4 text-lg font-extrabold text-[#1a1818]">
                قائمة المفضلة فارغة
              </h2>
              <p className="mt-1.5 text-[13px] font-medium text-[#9C8A88]">
                اضغط على أيقونة القلب على أي منتج في المتجر لحفظه هنا.
              </p>
              <Link
                to="/shop"
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-6 text-[13px] font-extrabold text-white transition hover:bg-primary-hover"
              >
                <span>تصفح المنتجات</span>
                <ArrowLeft size={15} />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {favoriteProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
