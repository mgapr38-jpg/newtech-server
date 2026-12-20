import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, Sparkles, X } from 'lucide-react';
import { useSearchParams } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/StoreUI';
import { getOffers2027Products, resolveNewYearOffer } from '../lib/newYearOffer';
import { buildShopJsonLd, useSeo } from '../utils/seo';

const PAGE_SIZE = 12;

const SORT_OPTIONS = [
  { key: 'featured', label: 'الأكثر تميّزًا' },
  { key: 'price_asc', label: 'السعر: من الأقل' },
  { key: 'price_desc', label: 'السعر: من الأعلى' },
  { key: 'rating', label: 'الأعلى تقييمًا' },
];

export default function ShopPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    settings,
    products,
    categories,
    topCategories,
    childrenOf,
    scopeKeys,
    catLabel,
    favorites,
  } = useStore();

  const cat = searchParams.get('cat') || 'all';
  const offersOnly = searchParams.get('offers') === '2027';
  const favOnly = searchParams.get('fav') === '1';
  const q = searchParams.get('q') || '';
  const sort = searchParams.get('sort') || 'featured';
  const [page, setPage] = useState(1);

  const newYearOffer = useMemo(
    () => resolveNewYearOffer(settings.newYearOffer, settings.heroImage),
    [settings.newYearOffer, settings.heroImage],
  );

  useEffect(() => {
    setPage(1);
  }, [cat, offersOnly, favOnly, q, sort]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (!value || (key === 'cat' && value === 'all') || (key === 'sort' && value === 'featured')) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key === 'cat') {
      next.delete('offers');
    }
    setSearchParams(next, { replace: true });
  };

  const activeCategoryObj = useMemo(() => categories.find((c) => c.key === cat), [categories, cat]);
  const rootKey = activeCategoryObj?.parent || (cat !== 'all' ? cat : '');

  const subTabs = useMemo(() => {
    if (!rootKey) return [];
    const kids = childrenOf(rootKey);
    if (!kids.length) return [];
    return [{ key: rootKey, label: `كل ${catLabel(rootKey)}` }, ...kids.map((k) => ({ key: k.key, label: k.label }))];
  }, [rootKey, childrenOf, catLabel]);

  const offers2027List = useMemo(
    () => getOffers2027Products(products, newYearOffer.featuredProductIds, categories),
    [products, newYearOffer.featuredProductIds, categories],
  );
  const offers2027Count = offers2027List.length;

  const filtered = useMemo(() => {
    let list = offersOnly ? [...offers2027List] : [...products];
    if (favOnly) {
      const favSet = new Set(favorites);
      list = list.filter((p) => favSet.has(p.sku) || favSet.has(p.id));
    }
    if (cat !== 'all') {
      const allowed = new Set(scopeKeys(cat));
      list = list.filter((p) => allowed.has(p.category));
    }
    const query = q.trim().toLowerCase();
    if (query) {
      list = list.filter((p) =>
        `${p.name} ${p.sku} ${p.desc} ${catLabel(p.category)}`.toLowerCase().includes(query),
      );
    }
    if (sort === 'price_asc') {
      list.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sort === 'price_desc') {
      list.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sort === 'rating') {
      list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    }
    return list;
  }, [products, offers2027List, favOnly, offersOnly, favorites, cat, q, sort, scopeKeys, catLabel]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setPage(clamped);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const storeName = settings.storeName || 'New Tech';
  const categoryName = cat !== 'all' ? catLabel(cat) : '';
  const canonicalPath = offersOnly
    ? '/shop?offers=2027'
    : cat !== 'all'
      ? `/shop?cat=${encodeURIComponent(cat)}`
      : '/shop';
  const seoTitle = favOnly
    ? `المفضلة | ${storeName} - نيو تيك`
    : offersOnly
      ? `عروض 2027 | ${storeName} - نيو تيك`
      : q.trim()
        ? `نتائج البحث: ${q.trim()} | ${storeName} - نيو تيك`
        : categoryName
          ? `${categoryName} | ${storeName} - نيو تيك`
          : `كل المنتجات وتجهيزات الصوت | ${storeName} - نيو تيك`;

  const seoDesc = categoryName
    ? `تصفح ${filtered.length} منتج في قسم ${categoryName} من متجر ${storeName} (نيو تيك) بأفضل الأسعار وضمان سنة وشحن لكل المحافظات.`
    : `تصفح كتالوج متجر ${storeName} (نيو تيك): سماعات سقف وحائط، أمبليفايرات ذكية، ميكسرات ومايكروفونات احترافية مع توصيل سريع في مصر.`;

  const shopJsonLd = useMemo(
    () => buildShopJsonLd(storeName, seoTitle, canonicalPath, filtered, categoryName || undefined),
    [storeName, seoTitle, canonicalPath, filtered, categoryName],
  );

  useSeo({
    title: seoTitle,
    description: seoDesc,
    canonicalPath,
    image: activeCategoryObj?.iconImage || filtered[0]?.image || settings.heroImage || '/pwa-512x512.png',
    robots: favOnly || q.trim() ? 'noindex, follow' : undefined,
    jsonLd: shopJsonLd,
  });

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 md:px-8 md:py-8">
      {offersOnly && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-primary/20 bg-gradient-to-l from-[#FFF2F3] via-white to-[#FFF7E6] px-5 py-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[12px] font-extrabold text-primary">
              <Sparkles size={14} className="text-[#C99A2E]" />
              <span>{newYearOffer.badgeText}</span>
            </p>
            <p className="mt-0.5 text-[12.5px] font-medium text-[#5B5150]">
              المنتجات المختارة والباقات المخفّضة بمناسبة العام الجديد 2027
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams.toString());
              next.delete('offers');
              setSearchParams(next, { replace: true });
            }}
            className="shrink-0 rounded-2xl border border-black/[0.08] bg-white px-4 py-2 text-[12px] font-extrabold text-[#1a1818] transition hover:border-primary/35 hover:text-primary"
          >
            عرض كل المنتجات
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#1a1818] md:text-3xl">
            {favOnly ? 'المفضلة' : offersOnly ? 'عروض 2027' : cat === 'all' ? 'كل المنتجات' : catLabel(cat)}
          </h1>
          <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88] tabular-nums">
            {filtered.length} منتج متاح
            {totalPages > 1 ? ` · صفحة ${safePage} من ${totalPages}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-2xl border border-black/[0.08] bg-white px-3 py-2.5 sm:w-64 sm:flex-none">
            <Search size={15} className="shrink-0 text-[#B4A2A0]" />
            <input
              value={q}
              onChange={(e) => setParam('q', e.target.value)}
              placeholder="ابحث…"
              className="w-full bg-transparent text-[13px] font-medium text-[#1a1818] placeholder:text-[#B4A2A0] focus:outline-none"
            />
            {q && (
              <button
                type="button"
                onClick={() => setParam('q', '')}
                aria-label="مسح البحث"
                className="text-[#B4A2A0] hover:text-[#1a1818]"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="relative flex items-center gap-1.5 rounded-2xl border border-black/[0.08] bg-white px-3 py-2.5">
            <ArrowUpDown size={14} className="shrink-0 text-[#B4A2A0]" />
            <select
              value={sort}
              onChange={(e) => setParam('sort', e.target.value)}
              className="bg-transparent text-[12px] font-bold text-[#5B5150] focus:outline-none"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Root Categories Tabs */}
      <div className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => {
            const next = new URLSearchParams(searchParams.toString());
            next.delete('cat');
            next.delete('fav');
            next.delete('offers');
            setSearchParams(next, { replace: true });
          }}
          className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[12px] font-bold transition ${
            cat === 'all' && !favOnly && !offersOnly
              ? 'bg-primary text-white shadow-[0_10px_22px_-14px_rgba(224,69,80,0.9)]'
              : 'border border-black/[0.08] bg-white text-[#5B5150] hover:border-primary/30 hover:text-primary'
          }`}
        >
          الكل
        </button>
        {offers2027Count > 0 && (
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams.toString());
              next.delete('cat');
              next.delete('fav');
              next.set('offers', '2027');
              setSearchParams(next, { replace: true });
            }}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-[12px] font-extrabold transition ${
              offersOnly
                ? 'bg-primary text-white shadow-[0_10px_22px_-14px_rgba(224,69,80,0.9)]'
                : 'border border-[#C99A2E]/45 bg-[#FFF8EB] text-[#8F6812] hover:border-primary/40 hover:text-primary'
            }`}
          >
            <Sparkles size={13} />
            <span>عروض 2027 ({offers2027Count})</span>
          </button>
        )}
        {topCategories.map((c) => {
          const active = rootKey === c.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setParam('cat', c.key)}
              className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[12px] font-bold transition ${
                active
                  ? 'bg-primary text-white shadow-[0_10px_22px_-14px_rgba(224,69,80,0.9)]'
                  : 'border border-black/[0.08] bg-white text-[#5B5150] hover:border-primary/30 hover:text-primary'
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      {/* Subcategories Tabs */}
      {subTabs.length > 0 && (
        <div className="no-scrollbar mt-2.5 flex items-center gap-2 overflow-x-auto pb-1">
          {subTabs.map((sub) => {
            const active = cat === sub.key;
            return (
              <button
                key={sub.key}
                type="button"
                onClick={() => setParam('cat', sub.key)}
                className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11.5px] font-bold transition ${
                  active
                    ? 'bg-primary/15 text-primary ring-1 ring-primary/25'
                    : 'border border-black/[0.08] bg-white text-[#7A6C6A] hover:border-primary/30 hover:text-primary'
                }`}
              >
                {sub.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Product Grid */}
      <div className="mt-5 md:mt-7">
        {filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-black/10 bg-white px-6 py-16 text-center">
            <p className="font-display text-[15px] font-bold text-[#1a1818]">لا توجد منتجات مطابقة</p>
            <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">
              جرّب تصنيفًا آخر أو كلمة بحث مختلفة.
            </p>
            <button
              type="button"
              onClick={() => setSearchParams(new URLSearchParams(), { replace: true })}
              className="mt-4 rounded-2xl bg-primary px-5 py-2.5 text-[12.5px] font-bold text-white"
            >
              إظهار كل المنتجات
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {paginatedProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>

            {totalPages > 1 && (
              <nav
                aria-label="تنقل صفحات المنتجات"
                className="mt-8 flex flex-wrap items-center justify-center gap-2"
              >
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => goToPage(safePage - 1)}
                  className="inline-flex h-10 items-center gap-1 rounded-2xl border border-black/[0.08] bg-white px-3.5 text-[12px] font-bold text-[#5B5150] transition hover:border-primary/30 hover:text-primary disabled:opacity-40"
                >
                  <ChevronRight size={15} />
                  <span>السابق</span>
                </button>

                <div className="flex items-center gap-1.5">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                    <button
                      key={pNum}
                      type="button"
                      onClick={() => goToPage(pNum)}
                      aria-current={pNum === safePage ? 'page' : undefined}
                      className={`grid h-10 min-w-10 place-items-center rounded-2xl px-3 text-[12.5px] font-extrabold tabular-nums transition ${
                        pNum === safePage
                          ? 'bg-primary text-white shadow-[0_10px_22px_-14px_rgba(224,69,80,0.9)]'
                          : 'border border-black/[0.08] bg-white text-[#5B5150] hover:border-primary/30 hover:text-primary'
                      }`}
                    >
                      {pNum}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => goToPage(safePage + 1)}
                  className="inline-flex h-10 items-center gap-1 rounded-2xl border border-black/[0.08] bg-white px-3.5 text-[12px] font-bold text-[#5B5150] transition hover:border-primary/30 hover:text-primary disabled:opacity-40"
                >
                  <span>التالي</span>
                  <ChevronLeft size={15} />
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}
