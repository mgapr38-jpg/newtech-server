import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, Sparkles, X } from 'lucide-react';
import { useRouter, useSearchParams } from '../context/RouterContext';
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

function parsePositivePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export default function ShopPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    action,
    saveShopBrowseState,
    getShopBrowseState,
    markShopResetIntent,
    consumeShopResetIntent,
  } = useRouter();
  const {
    settings,
    products,
    categories,
    topCategories,
    childrenOf,
    scopeKeys,
    catLabel,
    favorites,
    cloudSyncState,
  } = useStore();

  const cat = searchParams.get('cat') || 'all';
  const offersOnly = searchParams.get('offers') === '2027';
  const favOnly = searchParams.get('fav') === '1';
  const q = searchParams.get('q') || '';
  const sort = searchParams.get('sort') || 'featured';
  const urlPage = parsePositivePage(searchParams.get('page'));
  const restoredOnceRef = useRef(false);
  const skippingPersistRef = useRef(false);

  const newYearOffer = useMemo(
    () => resolveNewYearOffer(settings.newYearOffer, settings.heroImage),
    [settings.newYearOffer, settings.heroImage],
  );

  // When reopening bare /shop without query params (and not from an explicit "All" reset click),
  // restore the last valid browsing state (category, filters, sort, search, page, scroll).
  useEffect(() => {
    if (restoredOnceRef.current) return;
    restoredOnceRef.current = true;
    const rawSearch = searchParams.toString();
    if (rawSearch) return;
    if (consumeShopResetIntent()) return;
    const saved = getShopBrowseState();
    if (!saved || !saved.url || saved.url === '/shop') return;
    if (action !== 'POP' && !saved.url.includes('page=') && saved.cat === 'all' && !saved.offers && !saved.fav && !saved.q && saved.sort === 'featured') {
      return;
    }
    if (categories.length > 0 && saved.cat !== 'all' && !categories.some((c) => c.key === saved.cat)) {
      return;
    }
    const qs = saved.url.includes('?') ? saved.url.slice(saved.url.indexOf('?') + 1) : '';
    if (qs) {
      skippingPersistRef.current = true;
      setSearchParams(qs, { replace: true, restoreScroll: true });
    }
  }, [action, categories, consumeShopResetIntent, getShopBrowseState, searchParams, setSearchParams]);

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
    // Changing any filter/search/sort explicitly resets pagination to page 1.
    next.delete('page');
    if (next.toString() === '') {
      markShopResetIntent();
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
  const safePage = Math.min(urlPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  // Normalize out-of-range ?page= ONLY once products have actually loaded (never wipe ?page=3 on refresh).
  useEffect(() => {
    if (!cloudSyncState.cloudLoaded || filtered.length === 0) return;
    if (urlPage > totalPages) {
      const next = new URLSearchParams(searchParams.toString());
      if (totalPages <= 1) {
        next.delete('page');
      } else {
        next.set('page', String(totalPages));
      }
      setSearchParams(next, { replace: true });
    }
  }, [cloudSyncState.cloudLoaded, filtered.length, urlPage, totalPages, searchParams, setSearchParams]);

  // Persist current valid shop browsing state (without touching Appwrite or product data).
  useEffect(() => {
    if (skippingPersistRef.current) {
      skippingPersistRef.current = false;
      return;
    }
    const canonicalParams = new URLSearchParams();
    if (cat !== 'all') canonicalParams.set('cat', cat);
    if (offersOnly) canonicalParams.set('offers', '2027');
    if (favOnly) canonicalParams.set('fav', '1');
    if (q.trim()) canonicalParams.set('q', q);
    if (sort !== 'featured') canonicalParams.set('sort', sort);
    const persistedPage = !cloudSyncState.cloudLoaded || filtered.length === 0 ? urlPage : safePage;
    if (persistedPage > 1) canonicalParams.set('page', String(persistedPage));
    const qs = canonicalParams.toString();
    const url = qs ? `/shop?${qs}` : '/shop';
    saveShopBrowseState({
      url,
      cat,
      offers: offersOnly,
      fav: favOnly,
      q,
      sort,
      page: persistedPage,
    });
  }, [
    cat,
    offersOnly,
    favOnly,
    q,
    sort,
    urlPage,
    safePage,
    filtered.length,
    cloudSyncState.cloudLoaded,
    saveShopBrowseState,
  ]);

  const goToPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped === safePage) return;
    const next = new URLSearchParams(searchParams.toString());
    if (clamped <= 1) {
      next.delete('page');
    } else {
      next.set('page', String(clamped));
    }
    setSearchParams(next, { replace: false, skipScrollTop: true });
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
              next.delete('page');
              if (next.toString() === '') markShopResetIntent();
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
            next.delete('page');
            if (next.toString() === '') markShopResetIntent();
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
              next.delete('page');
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
              onClick={() => {
                markShopResetIntent();
                setSearchParams(new URLSearchParams(), { replace: true });
              }}
              className="mt-4 rounded-2xl bg-primary px-5 py-2.5 text-[12.5px] font-bold text-white"
            >
              إظهار كل المنتجات
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {paginatedProducts.map((product, index) => (
                <ProductCard key={product.id} product={product} priority={index < 4} />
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
