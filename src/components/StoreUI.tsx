import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  AudioWaveform,
  Cable,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Headphones,
  Heart,
  Home,
  LayoutGrid,
  Menu,
  Package,
  Plus,
  Search,
  Settings,
  Share2,
  ShoppingBag,
  Speaker,
  Star,
  Tag,
  User,
  X,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from '../context/RouterContext';
import { ORDER_STATUS_LABELS, useStore } from '../context/StoreContext';
import { sanitizeExternalUrl } from '../utils/imageUpload';
import { getAppwriteFileViewUrl, resolveLocalMediaFallback, resolveOptimizedMediaUrl } from '../lib/appwrite';
import { PWAInstallButton } from './PWAComponents';
import type { Category, OrderStatus, Product } from '../types';

export function StoreLogo({
  logo,
  alt = '',
  className = 'h-10 w-10',
  rounded = 'rounded-2xl',
  iconSize = 20,
  iconClassName = 'bg-primary text-white shadow-[0_8px_18px_-8px_rgba(224,69,80,0.85)]',
}: {
  logo?: string;
  alt?: string;
  className?: string;
  rounded?: string;
  iconSize?: number;
  iconClassName?: string;
}) {
  const normalizedLogo = React.useMemo(() => (logo ? resolveOptimizedMediaUrl(logo) : ''), [logo]);
  const directFallbackLogo = React.useMemo(() => (logo ? getAppwriteFileViewUrl(logo) : ''), [logo]);
  const [imgSrc, setImgSrc] = useState(normalizedLogo);
  const [imgError, setImgError] = useState(false);
  const retryStepRef = useRef(0);

  useEffect(() => {
    setImgSrc(normalizedLogo);
    setImgError(false);
    retryStepRef.current = 0;
  }, [normalizedLogo]);

  if (imgSrc && !imgError) {
    return (
      <img
        src={imgSrc}
        alt={alt}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          if (retryStepRef.current === 0 && directFallbackLogo && directFallbackLogo !== imgSrc) {
            retryStepRef.current = 1;
            setImgSrc(directFallbackLogo);
            return;
          }
          if (retryStepRef.current <= 1 && logo) {
            retryStepRef.current = 2;
            void resolveLocalMediaFallback(logo).then((localUrl) => {
              if (localUrl && localUrl !== imgSrc) {
                setImgSrc(localUrl);
              } else {
                setImgError(true);
              }
            });
            return;
          }
          setImgError(true);
        }}
        className={`${className} ${rounded} shrink-0 object-cover ring-1 ring-black/[0.06]`}
      />
    );
  }

  return (
    <span className={`grid ${className} ${rounded} shrink-0 place-items-center ${iconClassName}`}>
      <AudioWaveform size={iconSize} strokeWidth={2.4} />
    </span>
  );
}

export function ProductImage({
  src,
  alt = '',
  className = '',
  imgClassName = '',
  variant: _variant = 'card',
  priority = false,
  onImageError,
}: {
  src?: string;
  alt?: string;
  className?: string;
  imgClassName?: string;
  variant?: 'card' | 'detail' | 'thumb' | 'original';
  priority?: boolean;
  onImageError?: () => void;
}) {
  // Serve verified local copies via /api/store/media (content-hashed) and fallback cleanly to original Appwrite getFileView.
  const viewSrc = React.useMemo(() => (src ? resolveOptimizedMediaUrl(src) : ''), [src]);
  const directFallbackSrc = React.useMemo(() => (src ? getAppwriteFileViewUrl(src) : ''), [src]);

  const [effectiveSrc, setEffectiveSrc] = useState(viewSrc);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(viewSrc ? 'loading' : 'error');
  const retryStepRef = useRef(0);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setEffectiveSrc(viewSrc);
    retryStepRef.current = 0;
    if (!viewSrc) {
      setStatus('error');
      onImageError?.();
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && el.getAttribute('src') === viewSrc) {
      setStatus('ready');
    } else {
      setStatus('loading');
    }
  }, [viewSrc]);

  return (
    <div className={`relative overflow-hidden bg-[#FBF6F5] ${className}`}>
      {effectiveSrc && status !== 'error' && (
        <img
          ref={imgRef}
          src={effectiveSrc}
          alt={alt}
          sizes="(max-width: 767px) 50vw, (max-width: 1023px) 33vw, 25vw"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding={priority ? 'sync' : 'async'}
          referrerPolicy="no-referrer"
          onLoad={() => setStatus('ready')}
          onError={() => {
            if (retryStepRef.current === 0 && directFallbackSrc && directFallbackSrc !== effectiveSrc) {
              retryStepRef.current = 1;
              setEffectiveSrc(directFallbackSrc);
              return;
            }
            if (src && retryStepRef.current <= 1) {
              retryStepRef.current = 2;
              void resolveLocalMediaFallback(src).then((localUrl) => {
                if (localUrl && localUrl !== effectiveSrc) {
                  setEffectiveSrc(localUrl);
                  return;
                }
                setStatus('error');
                onImageError?.();
              });
              return;
            }
            setStatus('error');
            onImageError?.();
          }}
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            status === 'ready' ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      )}
      {status === 'loading' && (
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#F6EDEC] via-[#FAF3F2] to-[#EFE1E0]" />
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#FAF3F2] to-[#F2E5E4] text-[#D8B3B3]">
          <Speaker size={30} strokeWidth={1.5} />
          <span className="px-3 text-center text-[10px] font-bold text-[#C49B9B]">صورة المنتج</span>
        </div>
      )}
    </div>
  );
}

const CATEGORY_ICON_MAP: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>> = {
  headphones: Headphones,
  amps: AudioWaveform,
  accessories: Cable,
  other: Package,
};

export function CategoryIcon({
  category,
  size = 18,
  strokeWidth = 2.1,
  className = '',
  priority = false,
}: {
  category?: Partial<Category> | null;
  size?: number;
  strokeWidth?: number;
  className?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const rawIcon = (category?.iconImage || '').trim();
  const iconImage = React.useMemo(() => (rawIcon ? resolveOptimizedMediaUrl(rawIcon) : ''), [rawIcon]);
  const directFallbackIcon = React.useMemo(() => (rawIcon ? getAppwriteFileViewUrl(rawIcon) : ''), [rawIcon]);
  const [effectiveIcon, setEffectiveIcon] = useState(iconImage);
  const retryStepRef = useRef(0);

  useEffect(() => {
    setFailed(false);
    setEffectiveIcon(iconImage);
    retryStepRef.current = 0;
  }, [iconImage]);

  if (effectiveIcon && !failed) {
    return (
      <img
        src={effectiveIcon}
        alt={category?.label || ''}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding={priority ? 'sync' : 'async'}
        referrerPolicy="no-referrer"
        onError={() => {
          if (retryStepRef.current === 0 && directFallbackIcon && directFallbackIcon !== effectiveIcon) {
            retryStepRef.current = 1;
            setEffectiveIcon(directFallbackIcon);
            return;
          }
          if (retryStepRef.current <= 1 && rawIcon) {
            retryStepRef.current = 2;
            void resolveLocalMediaFallback(rawIcon).then((localUrl) => {
              if (localUrl && localUrl !== effectiveIcon) {
                setEffectiveIcon(localUrl);
              } else {
                setFailed(true);
              }
            });
            return;
          }
          setFailed(true);
        }}
        className={`h-full w-full object-cover ${className}`}
      />
    );
  }

  const IconComp = CATEGORY_ICON_MAP[category?.icon || 'other'] || Package;
  return <IconComp size={size} strokeWidth={strokeWidth} className={className} />;
}

export function SectionHeading({
  title,
  subtitle,
  to,
  linkLabel,
}: {
  title: string;
  subtitle?: string;
  to?: string;
  linkLabel?: string;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3 md:mb-6">
      <div>
        <h2 className="font-display text-xl font-extrabold text-[#1a1818] md:text-2xl">{title}</h2>
        {subtitle && <p className="mt-1 text-[12.5px] font-medium text-[#9C8A88]">{subtitle}</p>}
      </div>
      {to && (
        <Link
          to={to}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[12.5px] font-bold text-primary hover:underline"
        >
          <span>{linkLabel || 'عرض الكل'}</span>
          <ArrowLeft size={14} />
        </Link>
      )}
    </div>
  );
}

export function ProductCard({ product, priority = false }: { product: Product; priority?: boolean }) {
  const { addToCart, catLabel, money, shareProduct, isFavorite, toggleFavorite } = useStore();
  const sku = (product.sku || product.id || '').trim();
  const fav = isFavorite(sku);
  const isOutOfStock = Boolean(product.outOfStock);
  const discountPct =
    product.oldPrice && Number(product.oldPrice) > Number(product.price)
      ? Math.round((1 - Number(product.price) / Number(product.oldPrice)) * 100)
      : 0;

  return (
    <div className="group relative flex flex-col overflow-hidden rounded-3xl border border-black/[0.06] bg-white transition duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_24px_50px_-30px_rgba(224,69,80,0.55)]">
      <div className="relative">
        <Link to={`/product/${encodeURIComponent(product.sku)}`} className="relative block overflow-hidden">
          <ProductImage
            src={product.image}
            alt={product.name}
            priority={priority}
            className="aspect-square w-full"
            imgClassName={
              isOutOfStock
                ? 'scale-[1.03] blur-[4px] transition-transform duration-300'
                : 'transition-transform duration-500 group-hover:scale-[1.04]'
            }
          />
          {isOutOfStock && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 p-3">
              <span
                dir="ltr"
                className="rounded-lg border border-white/40 bg-black/65 px-3 py-1.5 text-center font-display text-[12px] font-black tracking-widest text-white shadow-lg md:text-[13px]"
              >
                OUT OF STOCK
              </span>
            </div>
          )}
        </Link>
        {product.badge && !isOutOfStock && (
          <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-primary px-2.5 py-1 text-[10.5px] font-extrabold text-white shadow-[0_6px_14px_-6px_rgba(224,69,80,0.8)]">
            {product.badge}
          </span>
        )}
        {discountPct > 0 && !isOutOfStock && (
          <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-extrabold text-primary tabular-nums ring-1 ring-primary/15">
            −{discountPct}%
          </span>
        )}
        <div className="absolute bottom-3 left-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleFavorite(product);
            }}
            aria-label={fav ? `إزالة ${product.name} من المفضلة` : `أضف ${product.name} إلى المفضلة`}
            aria-pressed={fav}
            title={fav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
            className={`grid h-9 w-9 place-items-center rounded-full bg-white/95 shadow-sm ring-1 backdrop-blur transition hover:scale-105 active:scale-95 ${
              fav
                ? 'text-primary ring-primary/30'
                : 'text-[#7A6C6A] ring-black/[0.08] hover:text-primary'
            }`}
          >
            <Heart size={15} className={fav ? 'fill-primary text-primary' : ''} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void shareProduct(product);
            }}
            aria-label={`مشاركة ${product.name}`}
            title="مشاركة المنتج"
            className="grid h-9 w-9 place-items-center rounded-full bg-white/95 text-[#7A6C6A] shadow-sm ring-1 ring-black/[0.08] backdrop-blur transition hover:scale-105 hover:text-primary active:scale-95"
          >
            <Share2 size={15} />
          </button>
        </div>
      </div>
      <div className="flex flex-1 flex-col p-3.5 md:p-4">
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
          <span className="truncate text-[#B4A2A0]">{catLabel(product.category)}</span>
          {(Number(product.ownerRating) > 0 || Number(product.rating) > 0) && (
            <span
              className="flex shrink-0 items-center gap-1 text-[#8C7A78] tabular-nums"
              title={Number(product.ownerRating) > 0 ? 'تقييم المالك' : 'التقييم'}
            >
              <Star size={11} className="fill-[#F4B740] text-[#F4B740]" />
              {Number(product.ownerRating && product.ownerRating > 0 ? product.ownerRating : product.rating).toFixed(1)}
            </span>
          )}
        </div>
        <Link to={`/product/${encodeURIComponent(product.sku)}`} className="mt-1 block">
          <h3 className="font-display clamp-2 min-h-[2.7em] text-[14px] font-bold leading-snug text-[#1a1818] md:text-[15px]">
            {product.name}
          </h3>
        </Link>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2.5">
          <div>
            <p className="font-display text-[15px] font-extrabold text-primary tabular-nums md:text-base">
              {money(product.price)}
            </p>
            {product.oldPrice && Number(product.oldPrice) > Number(product.price) ? (
              <p className="text-[11px] font-medium text-[#C0AEAC] line-through tabular-nums">
                {money(product.oldPrice)}
              </p>
            ) : null}
          </div>
          {isOutOfStock ? (
            <button
              type="button"
              disabled
              aria-disabled="true"
              className="inline-flex h-10 shrink-0 cursor-not-allowed items-center justify-center whitespace-nowrap rounded-2xl border border-black/10 bg-[#F2ECEB] px-3 text-[11px] font-extrabold text-[#7A6C6A]"
            >
              نفد المخزون
            </button>
          ) : (
            <button
              type="button"
              onClick={() => addToCart(product, 1)}
              aria-label={`أضف ${product.name} إلى السلة`}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary text-white transition hover:bg-primary-hover active:scale-95"
            >
              <Plus size={18} strokeWidth={2.6} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const styles: Record<OrderStatus, string> = {
    pending: 'bg-primary/10 text-primary',
    new: 'bg-primary/10 text-primary',
    pending_deposit: 'bg-purple-500/12 text-purple-700',
    paid: 'bg-teal-500/12 text-teal-700',
    preparing: 'bg-amber-500/12 text-amber-700',
    shipped: 'bg-blue-500/12 text-blue-700',
    done: 'bg-emerald-500/12 text-emerald-700',
    incomplete: 'bg-orange-500/12 text-orange-700',
    cancelled: 'bg-stone-200 text-stone-600',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${styles[status] || styles.new}`}>
      {ORDER_STATUS_LABELS[status] || status}
    </span>
  );
}

export function ImageLightbox({
  images,
  index = 0,
  alt = '',
  onClose,
}: {
  images: string[];
  index?: number;
  alt?: string;
  onClose: () => void;
}) {
  const list = images.filter(Boolean);
  const [active, setActive] = useState(Math.min(Math.max(index, 0), Math.max(list.length - 1, 0)));
  const [imgError, setImgError] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setImgError(false);
  }, [active]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setActive((p) => (p > 0 ? p - 1 : list.length - 1));
      else if (e.key === 'ArrowLeft') setActive((p) => (p < list.length - 1 ? p + 1 : 0));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [list.length, onClose]);

  if (!list.length) return null;

  const step = (delta: number) => {
    setActive((prev) => {
      const next = prev + delta;
      if (next < 0) return list.length - 1;
      if (next > list.length - 1) return 0;
      return next;
    });
  };

  const hasMultiple = list.length > 1;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#141112]/95 backdrop-blur-sm">
      <div className="flex shrink-0 items-center justify-between px-4 py-3">
        <p className="text-[12px] font-bold text-white/70 tabular-nums">
          {hasMultiple ? `${active + 1} / ${list.length}` : 'صورة المنتج'}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
        >
          <X size={20} />
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-3"
        onTouchStart={(e) => {
          touchStartX.current = e.touches?.[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartX.current;
          touchStartX.current = null;
          if (start == null) return;
          const end = e.changedTouches?.[0]?.clientX ?? start;
          const diff = end - start;
          if (Math.abs(diff) >= 50) step(diff < 0 ? 1 : -1);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {imgError ? (
          <div className="flex flex-col items-center gap-3 text-white/60">
            <Speaker size={44} strokeWidth={1.4} />
            <p className="text-[12px] font-bold">تعذّر تحميل الصورة</p>
          </div>
        ) : (
          <img
            src={getAppwriteFileViewUrl(list[active])}
            alt={alt}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="max-h-full max-w-full rounded-2xl object-contain"
          />
        )}

        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="الصورة السابقة"
              className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 md:right-6"
            >
              <ChevronRight size={22} />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="الصورة التالية"
              className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 md:left-6"
            >
              <ChevronLeft size={22} />
            </button>
          </>
        )}
      </div>

      {hasMultiple && (
        <div className="shrink-0 overflow-x-auto px-3 pb-4 pt-3">
          <div className="flex items-center justify-center gap-2">
            {list.map((src, i) => (
              <button
                key={`${src}-${i}`}
                type="button"
                onClick={() => setActive(i)}
                aria-label={`صورة ${i + 1}`}
                className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl ring-2 transition ${
                  i === active ? 'ring-primary' : 'opacity-70 ring-white/20 hover:opacity-100'
                }`}
              >
                <img src={getAppwriteFileViewUrl(src)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

export function Header() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { settings, topCategories, profile, categoriesDrawerOpen, setCategoriesDrawerOpen } = useStore();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const mobileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileInputRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  const onSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    setMobileSearchOpen(false);
    navigate(trimmed ? `/shop?q=${encodeURIComponent(trimmed)}` : '/shop');
  };

  const navItems = [
    { to: '/', label: 'الرئيسية' },
    { to: '/shop', label: 'كل المنتجات' },
    ...topCategories.slice(0, 3).map((cat) => ({
      to: `/shop?cat=${encodeURIComponent(cat.key)}`,
      label: cat.label,
    })),
  ];

  const isNavActive = (to: string) => {
    if (to === '/') return pathname === '/';
    if (to === '/shop') return pathname === '/shop';
    return false;
  };

  return (
    <header className="sticky top-0 z-40 w-full shrink-0 overflow-x-clip border-b border-black/[0.06] bg-white/95 backdrop-blur-lg">
      {settings.announce && (
        <div className="bg-primary/10">
          <div className="mx-auto flex w-full max-w-7xl items-center justify-center px-3 py-1.5 sm:px-4">
            <p className="truncate text-[11px] font-extrabold text-primary">{settings.announce}</p>
          </div>
        </div>
      )}

      <div className="mx-auto w-full max-w-7xl px-3 sm:px-4 md:px-8">
        <div className="flex h-16 min-w-0 items-center gap-1.5 sm:gap-2 md:gap-4">
          <Link to="/" className="flex min-w-0 shrink items-center gap-2 sm:gap-2.5">
            <StoreLogo logo={settings.logo} alt={settings.storeName} className="h-9 w-9 sm:h-10 sm:w-10" iconSize={19} />
            <span className="min-w-0 leading-none">
              <span className="font-display block truncate whitespace-nowrap text-[16px] font-extrabold tracking-tight text-[#1a1818] sm:text-[19px]">
                {settings.storeName}
              </span>
              <span className="mt-1 block truncate whitespace-nowrap text-[9.5px] font-bold text-[#B4A2A0] sm:text-[10px]">
                {settings.tagline}
              </span>
            </span>
          </Link>

          <nav className="mx-2 hidden items-center gap-1 md:flex">
            {navItems.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={`max-w-[165px] truncate whitespace-nowrap shrink-0 rounded-xl px-3 py-2 text-[13px] font-bold transition ${
                  isNavActive(item.to)
                    ? 'bg-primary/10 text-primary'
                    : 'text-[#5B5150] hover:bg-black/[0.04] hover:text-[#1a1818]'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="min-w-0 flex-1" />

          <form
            onSubmit={onSearchSubmit}
            className="hidden items-center gap-2 rounded-2xl bg-[#F7F2F1] px-3 py-2.5 lg:flex lg:w-60"
          >
            <Search size={16} className="shrink-0 text-[#B4A2A0]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث عن سماعة أو أمبليفاير"
              className="w-full bg-transparent text-[13px] font-medium text-[#1a1818] placeholder:text-[#B4A2A0] focus:outline-none"
            />
          </form>

          <button
            type="button"
            onClick={() => setMobileSearchOpen((v) => !v)}
            aria-label="بحث"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl text-[#5B5150] transition hover:bg-black/[0.04] sm:h-10 sm:w-10 lg:hidden"
          >
            {mobileSearchOpen ? <X size={18} /> : <Search size={18} />}
          </button>

          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>

          <Link
            to="/account"
            aria-label={profile ? 'حسابي وتتبع الطلبات' : 'الحساب وتتبع الطلبات'}
            title="حسابي وتتبع الطلبات"
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-2xl border transition sm:h-10 sm:w-10 ${
              pathname === '/account'
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-black/[0.08] text-[#5B5150] hover:bg-black/[0.04]'
            }`}
          >
            {profile?.name ? (
              <span className="text-[13px] font-extrabold text-primary">
                {profile.name.trim().charAt(0)}
              </span>
            ) : (
              <User size={18} />
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCategoriesDrawerOpen(true)}
            aria-label="فتح قائمة التصنيفات"
            aria-expanded={categoriesDrawerOpen}
            title="تسوّق حسب التصنيف"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#18191a] text-white transition hover:bg-primary active:scale-95"
          >
            <Menu size={20} strokeWidth={2.3} />
          </button>
        </div>

        {mobileSearchOpen && (
          <form onSubmit={onSearchSubmit} className="pb-3 lg:hidden">
            <div className="flex items-center gap-2 rounded-2xl bg-[#F7F2F1] px-3 py-2.5">
              <Search size={16} className="shrink-0 text-[#B4A2A0]" />
              <input
                ref={mobileInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث عن سماعة أو أمبليفاير"
                className="w-full bg-transparent text-[13px] font-medium text-[#1a1818] placeholder:text-[#B4A2A0] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="مسح"
                  className="text-[#B4A2A0] hover:text-[#1a1818]"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </header>
  );
}

export function MobileBottomNav() {
  const { pathname } = useLocation();
  const { cartCount } = useStore();

  const items = [
    { to: '/', label: 'الرئيسية', icon: Home, badge: false },
    { to: '/shop', label: 'التصنيفات', icon: LayoutGrid, badge: false },
    { to: '/cart', label: 'السلة', icon: ShoppingBag, badge: true },
    { to: '/orders', label: 'طلباتي', icon: Package, badge: false },
    { to: '/account', label: 'حسابي', icon: User, badge: false },
  ];

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-black/[0.07] bg-white/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-lg md:hidden">
      <div className="mx-auto flex max-w-md items-stretch justify-around px-2">
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`relative flex flex-1 flex-col items-center gap-1 py-2.5 transition ${
                active ? 'text-primary' : 'text-[#9C8A88]'
              }`}
            >
              <span className="relative">
                <Icon size={21} strokeWidth={active ? 2.4 : 1.9} />
                {item.badge && cartCount > 0 && (
                  <span className="absolute -top-1.5 -left-2 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9px] font-extrabold text-white tabular-nums">
                    {cartCount}
                  </span>
                )}
              </span>
              <span className="text-[10.5px] font-bold">{item.label}</span>
              {active && <span className="absolute top-0 h-[3px] w-8 rounded-full bg-primary" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

const WHATSAPP_PATH =
  'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.347-.347.52-.52.174-.174.232-.298.347-.497.115-.198.058-.372-.015-.52-.072-.148-.66-1.59-.905-2.178-.239-.575-.482-.497-.66-.506l-.562-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479c0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z';

const FACEBOOK_PATH =
  'M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.235 2.686.235v2.97h-1.514c-1.491 0-1.956.93-1.956 1.886v2.269h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z';

export function openWhatsApp(phone: string, text = '') {
  const cleanPhone = String(phone || '').replace(/[^\d]/g, '');
  if (!cleanPhone) return;
  const qs = text ? `?text=${encodeURIComponent(text)}` : '';
  const url = `https://wa.me/${cleanPhone}${qs}`;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
}

export function FloatingSocialButtons() {
  const { settings } = useStore();
  const phone = String(settings.whatsapp || '').replace(/\D/g, '');
  const showWhatsapp = Boolean(phone && settings.whatsappButton);
  const safeFacebookUrl = sanitizeExternalUrl(settings.facebookUrl || '');
  const showFacebook = Boolean(safeFacebookUrl && settings.facebookButton);

  if (!showWhatsapp && !showFacebook) return null;

  const msg = String(settings.whatsappMessage || '').replace(/\{store\}/g, settings.storeName || '');

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-end px-4 pb-[calc(4.6rem+env(safe-area-inset-bottom,0px))] md:px-8 md:pb-8">
      <div className="flex flex-col items-center gap-3">
        {showFacebook && (
          <a
            href={safeFacebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="تابعنا على فيسبوك"
            title="فيسبوك"
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#1877F2] text-white shadow-[0_14px_30px_-10px_rgba(24,119,242,0.75)] ring-4 ring-white/70 transition hover:scale-105 active:scale-95"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-7 w-7">
              <path d={FACEBOOK_PATH} />
            </svg>
          </a>
        )}
        {showWhatsapp && (
          <button
            type="button"
            onClick={() => openWhatsApp(phone, msg)}
            aria-label="تواصل معنا على واتساب"
            title="واتساب"
            className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_14px_30px_-10px_rgba(37,211,102,0.75)] ring-4 ring-white/70 transition hover:scale-105 active:scale-95"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-7 w-7">
              <path d={WHATSAPP_PATH} />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

export const WhatsAppFab = FloatingSocialButtons;

export function FloatingCategoriesButton() {
  const { setCategoriesDrawerOpen, categoriesDrawerOpen } = useStore();

  return (
    <button
      type="button"
      onClick={() => setCategoriesDrawerOpen(true)}
      aria-label="تسوق حسب التصنيف"
      aria-expanded={categoriesDrawerOpen}
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#1a1818] text-white shadow-[0_14px_30px_-10px_rgba(26,24,24,0.75)] ring-4 ring-white/70 transition hover:bg-primary hover:scale-105 active:scale-95 md:bottom-8 md:right-8"
    >
      <Menu size={26} strokeWidth={2.2} />
    </button>
  );
}

export function CategoriesDrawer() {
  const {
    categoriesDrawerOpen,
    setCategoriesDrawerOpen,
    settings,
    topCategories,
    childrenOf,
    scopeKeys,
    products,
  } = useStore();
  const [expandedCatKey, setExpandedCatKey] = useState<string | null>(null);

  useEffect(() => {
    if (!categoriesDrawerOpen) {
      setExpandedCatKey(null);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCategoriesDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [categoriesDrawerOpen, setCategoriesDrawerOpen]);

  if (!categoriesDrawerOpen) return null;

  const categoryCounts: Record<string, number> = {};
  const seenProdIds = new Set<string>();
  let uniqueProductCount = 0;
  products.forEach((p) => {
    const dedupKey = String(p.id || p.sku || '').trim();
    if (dedupKey) {
      if (seenProdIds.has(dedupKey)) return;
      seenProdIds.add(dedupKey);
    }
    uniqueProductCount += 1;
    const cKey = String(p.category || '').trim();
    if (cKey) {
      categoryCounts[cKey] = (categoryCounts[cKey] || 0) + 1;
    }
  });
  const countForScope = (key: string) =>
    scopeKeys(key).reduce((sum, k) => sum + (categoryCounts[String(k || '').trim()] || 0), 0);

  const closeDrawer = () => setCategoriesDrawerOpen(false);

  return createPortal(
    <div
      className="fixed inset-0 z-[85] flex justify-start bg-black/50 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={settings.catsTitle || 'تسوّق حسب التصنيف'}
        className="flex h-full w-full max-w-sm flex-col bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
              <LayoutGrid size={20} strokeWidth={2.2} />
            </span>
            <div>
              <h2 className="font-display text-[15.5px] font-extrabold text-[#1a1818]">
                {settings.catsTitle || 'تسوّق حسب التصنيف'}
              </h2>
              <p className="text-[11px] font-medium text-[#9C8A88]">
                {topCategories.length} أقسام · {uniqueProductCount} منتج
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeDrawer}
            aria-label="إغلاق قائمة التصنيفات"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-[#5B5150] transition hover:bg-black/[0.05] hover:text-[#1a1818]"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-black/[0.05]">
          <Link
            to="/shop"
            onClick={closeDrawer}
            className="group flex items-center gap-3 px-5 py-3.5 transition hover:bg-primary/[0.04]"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary text-white">
              <ShoppingBag size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-display block text-[14px] font-extrabold text-[#1a1818]">
                كل المنتجات
              </span>
              <span className="mt-0.5 block text-[11px] font-medium text-[#9C8A88]">
                تصفح جميع منتجات المتجر
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-bold text-[#8C7A78] tabular-nums">
              <span>{uniqueProductCount}</span>
              <ArrowLeft size={14} className="text-primary" />
            </span>
          </Link>

          {topCategories.map((cat) => {
            const subCats = childrenOf(cat.key);
            const isSubOpen = expandedCatKey === cat.key;
            const count = countForScope(cat.key);

            const rowInner = (
              <>
                <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-white">
                  <CategoryIcon category={cat} size={18} />
                </span>
                <span className="min-w-0 flex-1 text-right">
                  <span className="font-display block text-[14px] font-extrabold text-[#1a1818]">
                    {cat.label}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] font-medium text-[#9C8A88]">
                    {subCats.length > 0 ? `${subCats.length} قسم فرعي` : cat.blurb || 'تصفح المنتجات'}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-bold text-[#8C7A78] tabular-nums">
                  <span>{count}</span>
                  {subCats.length > 0 ? (
                    <ChevronDown
                      size={15}
                      className={`text-primary transition-transform duration-200 ${
                        isSubOpen ? 'rotate-180' : ''
                      }`}
                    />
                  ) : (
                    <ArrowLeft size={14} className="text-primary" />
                  )}
                </span>
              </>
            );

            return (
              <div key={cat.key}>
                {subCats.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setExpandedCatKey(isSubOpen ? null : cat.key)}
                    aria-expanded={isSubOpen}
                    className="group flex w-full items-center gap-3 px-5 py-3.5 text-right transition hover:bg-primary/[0.04]"
                  >
                    {rowInner}
                  </button>
                ) : (
                  <Link
                    to={`/shop?cat=${encodeURIComponent(cat.key)}`}
                    onClick={closeDrawer}
                    className="group flex items-center gap-3 px-5 py-3.5 transition hover:bg-primary/[0.04]"
                  >
                    {rowInner}
                  </Link>
                )}

                {subCats.length > 0 && isSubOpen && (
                  <div className="flex flex-wrap gap-2 bg-[#FDF8F7] px-5 pb-4 pt-2.5">
                    <Link
                      to={`/shop?cat=${encodeURIComponent(cat.key)}`}
                      onClick={closeDrawer}
                      className="rounded-full bg-primary px-3.5 py-1.5 text-[11.5px] font-extrabold text-white"
                    >
                      كل {cat.label} ({count})
                    </Link>
                    {subCats.map((sub) => (
                      <Link
                        key={sub.key}
                        to={`/shop?cat=${encodeURIComponent(sub.key)}`}
                        onClick={closeDrawer}
                        className="rounded-full border border-black/[0.09] bg-white px-3.5 py-1.5 text-[11.5px] font-bold text-[#5B5150] transition hover:border-primary/40 hover:text-primary tabular-nums"
                      >
                        {sub.label} ({countForScope(sub.key)})
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-2 border-t border-black/[0.06] p-4">
          <Link
            to="/shop"
            onClick={closeDrawer}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-[13px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.85)] transition hover:bg-primary-hover"
          >
            <span>عرض كل المنتجات</span>
            <ArrowLeft size={15} />
          </Link>
          <Link
            to="/admin"
            onClick={closeDrawer}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-4 text-[12px] font-bold text-[#5B5150] transition hover:border-primary/30 hover:text-primary"
          >
            <Settings size={14} />
            <span>لوحة التحكم (الإدارة)</span>
          </Link>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

export function ToastBanner() {
  const { toast } = useStore();
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 md:bottom-8">
      <div className="rounded-2xl bg-[#1a1818] px-4 py-2.5 text-[12.5px] font-bold text-white shadow-xl">
        {toast}
      </div>
    </div>
  );
}

export function AccountModal() {
  const { accountModalOpen, setAccountModalOpen, profile, saveProfile, notify, orders } = useStore();
  const navigate = useNavigate();
  const [name, setName] = useState(profile?.name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.city || '');
  const [address, setAddress] = useState(profile?.address || '');

  useEffect(() => {
    if (accountModalOpen) {
      setName(profile?.name || '');
      setPhone(profile?.phone || '');
      setCity(profile?.city || '');
      setAddress(profile?.address || '');
    }
  }, [accountModalOpen, profile]);

  if (!accountModalOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    saveProfile({
      name: name.trim(),
      phone: phone.trim(),
      city: city.trim(),
      address: address.trim(),
    });
    setAccountModalOpen(false);
    notify('تم حفظ بيانات حسابك بنجاح');
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAccountModalOpen(false);
      }}
    >
      <div className="w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-5 shadow-2xl md:p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#1a1818]">بيانات العميل وحسابك</h2>
          <button
            type="button"
            onClick={() => setAccountModalOpen(false)}
            aria-label="إغلاق"
            className="grid h-9 w-9 place-items-center rounded-xl text-[#9C8A88] hover:bg-black/[0.04]"
          >
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-[12px] font-medium text-[#9C8A88]">
          احفظ بياناتك لتسريع إتمام الطلب ومتابعة طلباتك ({orders.length} طلب مسجّل).
        </p>

        <form onSubmit={handleSave} className="mt-4 space-y-3">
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
              className="flex-1 rounded-2xl bg-primary px-4 py-2.5 text-[13px] font-extrabold text-white transition hover:bg-primary-hover"
            >
              حفظ البيانات
            </button>
            <button
              type="button"
              onClick={() => {
                setAccountModalOpen(false);
                navigate('/account');
              }}
              className="rounded-2xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-[12.5px] font-bold text-primary hover:bg-primary/10"
            >
              حسابي وتتبّع الطلبات
            </button>
            <button
              type="button"
              onClick={() => {
                setAccountModalOpen(false);
                navigate('/orders');
              }}
              className="rounded-2xl border border-black/10 px-4 py-2.5 text-[12.5px] font-bold text-[#5B5150] hover:bg-black/[0.03]"
            >
              طلباتي
            </button>
            {profile && (
              <button
                type="button"
                onClick={() => {
                  saveProfile(null);
                  setAccountModalOpen(false);
                  notify('تم مسح بيانات الحساب');
                }}
                className="rounded-2xl px-3 py-2.5 text-[12px] font-bold text-primary hover:bg-primary/10"
              >
                تسجيل خروج
              </button>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export function ShareProductModal() {
  const { sharingProduct, setSharingProduct, settings, money, notify } = useStore();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [sharingProduct]);

  useEffect(() => {
    if (!sharingProduct) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSharingProduct(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sharingProduct, setSharingProduct]);

  if (!sharingProduct) return null;

  const sku = (sharingProduct.sku || sharingProduct.id || '').trim();
  const productUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/product/${encodeURIComponent(sku)}`
      : `/product/${encodeURIComponent(sku)}`;
  const shareText = `${sharingProduct.name} — ${money(sharingProduct.price)} من ${settings.storeName || 'New Tech'}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(productUrl);
      setCopied(true);
      notify('تم نسخ رابط المنتج بنجاح');
    } catch {
      notify('انسخ الرابط من الحقل أدناه');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) setSharingProduct(null);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="مشاركة المنتج"
        className="w-full max-w-md rounded-3xl border border-black/[0.08] bg-white p-5 shadow-2xl md:p-6"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
              <Share2 size={17} />
            </span>
            <h2 className="font-display text-base font-extrabold text-[#1a1818]">مشاركة المنتج</h2>
          </div>
          <button
            type="button"
            onClick={() => setSharingProduct(null)}
            aria-label="إغلاق"
            className="grid h-9 w-9 place-items-center rounded-xl text-[#9C8A88] hover:bg-black/[0.04]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-black/[0.06] bg-[#FBF6F5] p-3">
          <ProductImage
            src={sharingProduct.image}
            alt={sharingProduct.name}
            className="h-14 w-14 shrink-0 rounded-xl"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[13.5px] font-extrabold text-[#1a1818]">
              {sharingProduct.name}
            </p>
            <p className="mt-0.5 font-display text-[13px] font-extrabold text-primary tabular-nums">
              {money(sharingProduct.price)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-[11.5px] font-bold text-[#5B5150]">رابط المنتج المباشر</label>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={productUrl}
              dir="ltr"
              onClick={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-2xl border border-black/[0.08] bg-[#FBF6F5] px-3 py-2.5 text-left text-[12px] font-medium text-[#1a1818] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-2xl bg-primary px-4 text-[12.5px] font-extrabold text-white transition hover:bg-primary-hover"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`${shareText}\n${productUrl}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSharingProduct(null)}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#25D366] px-3 py-2.5 text-[12px] font-extrabold text-white transition hover:opacity-95"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0">
              <path d={WHATSAPP_PATH} />
            </svg>
            <span>واتساب</span>
          </a>
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(productUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSharingProduct(null)}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#1877F2] px-3 py-2.5 text-[12px] font-extrabold text-white transition hover:opacity-95"
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0">
              <path d={FACEBOOK_PATH} />
            </svg>
            <span>فيسبوك</span>
          </a>
          <a
            href={`https://t.me/share/url?url=${encodeURIComponent(productUrl)}&text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSharingProduct(null)}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#229ED9] px-3 py-2.5 text-[12px] font-extrabold text-white transition hover:opacity-95"
          >
            <ExternalLink size={14} className="shrink-0" />
            <span>تيليجرام</span>
          </a>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function sanitizePromoMediaSrc(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/')) return val;
  if (/^data:(image|video)\//i.test(val)) return val;
  return sanitizeExternalUrl(val);
}

export function getPromoEmbedUrl(raw: string): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0` : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.split('/')[2];
        return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0` : null;
      }
      if (parsed.pathname.startsWith('/embed/')) {
        const id = parsed.pathname.split('/')[2];
        return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0` : null;
      }
      const v = parsed.searchParams.get('v');
      return v ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v)}?rel=0` : null;
    }
    if (host === 'vimeo.com') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

export function PromoMediaPreview({
  mediaType = 'image',
  mediaUrl = '',
  alt = '',
  className = '',
}: {
  mediaType?: 'image' | 'video';
  mediaUrl?: string;
  alt?: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = sanitizePromoMediaSrc(mediaUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [safeSrc, mediaType]);

  if (!safeSrc) return null;

  if (mediaType === 'video') {
    const embedUrl = getPromoEmbedUrl(safeSrc);
    if (embedUrl) {
      return (
        <div className={`relative aspect-video w-full overflow-hidden bg-black ${className}`}>
          <iframe
            src={embedUrl}
            title={alt || 'فيديو العرض'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        </div>
      );
    }

    return (
      <div className={`relative w-full overflow-hidden bg-black ${className}`}>
        <video
          src={safeSrc}
          controls
          autoPlay
          muted
          loop
          playsInline
          className="max-h-[340px] w-full object-contain"
        />
      </div>
    );
  }

  if (imgFailed) {
    return (
      <div
        className={`flex h-48 w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#FAF3F2] to-[#F2E5E4] text-[#C49B9B] ${className}`}
      >
        <Tag size={28} strokeWidth={1.6} />
        <span className="text-[12px] font-bold">تعذّر تحميل صورة العرض</span>
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden bg-[#FBF6F5] ${className}`}>
      <img
        src={getAppwriteFileViewUrl(safeSrc)}
        alt={alt || 'عرض خاص'}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="max-h-[360px] w-full object-cover"
      />
    </div>
  );
}

export function OffersPopupModal() {
  const { settings, promoPreviewOpen, setPromoPreviewOpen } = useStore();
  const navigate = useNavigate();

  const mediaType = settings.promoPopupMediaType === 'video' ? 'video' : 'image';
  const mediaUrl = String(settings.promoPopupMediaUrl || '').trim();
  const title = String(settings.promoPopupTitle || '').trim();
  const subtitle = String(settings.promoPopupSubtitle || '').trim();
  const badge = String(settings.promoPopupBadge || '').trim();
  const ctaLabel = String(settings.promoPopupCtaLabel || '').trim() || 'تسوّق العروض الآن';
  const ctaLink = String(settings.promoPopupCtaLink || '').trim() || '/shop';

  const isOpen = promoPreviewOpen;

  const handleClose = () => {
    setPromoPreviewOpen(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!isOpen) return null;

  const isInternalLink = ctaLink.startsWith('/');
  const safeExternalCta = !isInternalLink ? sanitizeExternalUrl(ctaLink) : '';

  const handleCtaClick = () => {
    handleClose();
    if (isInternalLink) {
      navigate(ctaLink || '/shop');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title || 'عروض وخصومات'}
        className="relative max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[28px] border border-black/[0.08] bg-white shadow-2xl"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="إغلاق نافذة العرض"
          className="absolute left-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white shadow-md backdrop-blur transition hover:bg-black/80"
        >
          <X size={18} />
        </button>

        {mediaUrl && (
          <PromoMediaPreview
            mediaType={mediaType}
            mediaUrl={mediaUrl}
            alt={title || 'عرض خاص'}
            className="rounded-t-[28px]"
          />
        )}

        <div className="p-5 text-center md:p-6">
          {badge && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-extrabold text-primary">
              <Tag size={12} />
              <span>{badge}</span>
            </span>
          )}

          {title && (
            <h2 className="font-display mt-2.5 text-xl font-extrabold leading-snug text-[#1a1818] md:text-2xl">
              {title}
            </h2>
          )}

          {subtitle && (
            <p className="mt-2 whitespace-pre-line text-[13px] font-medium leading-relaxed text-[#5B5150]">
              {subtitle}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {isInternalLink ? (
              <button
                type="button"
                onClick={handleCtaClick}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-6 text-[13.5px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover"
              >
                <span>{ctaLabel}</span>
                <ArrowLeft size={16} />
              </button>
            ) : safeExternalCta ? (
              <a
                href={safeExternalCta}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleClose}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-6 text-[13.5px] font-extrabold text-white shadow-[0_14px_28px_-14px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover"
              >
                <span>{ctaLabel}</span>
                <ExternalLink size={15} />
              </a>
            ) : (
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-primary px-6 text-[13.5px] font-extrabold text-white"
              >
                {ctaLabel}
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              className="inline-flex h-11 items-center justify-center rounded-2xl border border-black/10 px-4 text-[12.5px] font-bold text-[#5B5150] transition hover:bg-black/[0.04]"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
