import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Headset,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tag,
  Truck,
  Wrench,
} from 'lucide-react';
import { Link } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import {
  ProductCard,
  SectionHeading,
  StoreLogo,
  getPromoEmbedUrl,
  sanitizePromoMediaSrc,
} from '../components/StoreUI';
import { sanitizeExternalUrl } from '../utils/imageUpload';
import { buildHomeJsonLd, useSeo } from '../utils/seo';
import type { PromoOfferSlide } from '../types';

const SERVICE_ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>> = {
  shield: ShieldCheck,
  refresh: RefreshCw,
  truck: Truck,
  badge: Award,
  wrench: Wrench,
  headset: Headset,
  sparkles: Sparkles,
  box: Box,
  card: CreditCard,
};

function telHref(phone: string) {
  return `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
}

type HeroCarouselSlide =
  | { id: 'main-hero'; kind: 'main' }
  | { id: string; kind: 'offer'; offer: PromoOfferSlide };

export default function HomePage() {
  const { settings, products, categories, money } =
    useStore();
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [offerImgFailed, setOfferImgFailed] = useState<Record<string, boolean>>({});
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [visibleAllCount, setVisibleAllCount] = useState(12);
  const heroTouchStartX = useRef<number | null>(null);

  const homeJsonLd = useMemo(
    () => buildHomeJsonLd(settings, products, categories),
    [settings, products, categories],
  );

  useSeo({
    title: `${settings.storeName || 'New Tech'} - نيو تيك | متجر أنظمة الصوت والسماعات والأمبليفايرات`,
    description:
      settings.heroText ||
      'متجر New Tech (نيو تيك) في مصر لتجهيزات الصوت الاحترافية: سماعات سقف وحائط JBL وSony، أمبليفايرات ذكية، ميكسرات ومايكروفونات بضمان سنة وشحن لكل المحافظات.',
    canonicalPath: '/',
    image: settings.heroImage || settings.logo || '/pwa-512x512.png',
    ogType: 'website',
    keywords:
      'New Tech, نيو تيك, نيو تك, أنظمة صوت, ساوند سيستم, سماعات سقف, سماعات حائط, أمبليفاير, ميكسر صوت, مايكروفونات, JBL, Sony, Inter-Sound',
    jsonLd: homeJsonLd,
  });

  useEffect(() => {
    setHeroImgFailed(false);
  }, [settings.heroImage]);

  useEffect(() => {
    setOfferImgFailed({});
  }, [settings.promoOffers, settings.promoPopupMediaUrl]);

  const heroSlides = useMemo<HeroCarouselSlide[]>(() => {
    const list: HeroCarouselSlide[] = [{ id: 'main-hero', kind: 'main' }];
    const configuredOffers = Array.isArray(settings.promoOffers) ? settings.promoOffers : [];

    configuredOffers.forEach((offer, idx) => {
      if (!offer || offer.enabled === false) return;
      const hasContent = Boolean(
        String(offer.title || '').trim() ||
          String(offer.subtitle || '').trim() ||
          String(offer.mediaUrl || '').trim() ||
          String(offer.badge || '').trim(),
      );
      if (!hasContent) return;
      list.push({
        id: offer.id || `offer-${idx + 1}`,
        kind: 'offer',
        offer,
      });
    });

    if (settings.promoPopupEnabled) {
      const legacyTitle = String(settings.promoPopupTitle || '').trim();
      const legacySubtitle = String(settings.promoPopupSubtitle || '').trim();
      const legacyMediaUrl = String(settings.promoPopupMediaUrl || '').trim();
      const legacyBadge = String(settings.promoPopupBadge || '').trim();
      const alreadyIncluded = configuredOffers.some(
        (o) =>
          o &&
          ((legacyMediaUrl && String(o.mediaUrl || '').trim() === legacyMediaUrl) ||
            (legacyTitle && String(o.title || '').trim() === legacyTitle)),
      );
      if (!alreadyIncluded && (legacyTitle || legacySubtitle || legacyMediaUrl || legacyBadge)) {
        list.push({
          id: 'legacy-offer',
          kind: 'offer',
          offer: {
            id: 'legacy-offer',
            enabled: true,
            badge: legacyBadge,
            title: legacyTitle,
            subtitle: legacySubtitle,
            mediaType: settings.promoPopupMediaType === 'video' ? 'video' : 'image',
            mediaUrl: legacyMediaUrl,
            ctaLabel: String(settings.promoPopupCtaLabel || '').trim() || 'تسوّق العروض الآن',
            ctaLink: String(settings.promoPopupCtaLink || '').trim() || '/shop',
          },
        });
      }
    }
    return list;
  }, [
    settings.promoOffers,
    settings.promoPopupEnabled,
    settings.promoPopupTitle,
    settings.promoPopupSubtitle,
    settings.promoPopupMediaType,
    settings.promoPopupMediaUrl,
    settings.promoPopupBadge,
    settings.promoPopupCtaLabel,
    settings.promoPopupCtaLink,
  ]);

  useEffect(() => {
    if (activeSlideIdx >= heroSlides.length) {
      setActiveSlideIdx(0);
    }
  }, [activeSlideIdx, heroSlides.length]);

  const currentSlide = heroSlides[activeSlideIdx] || heroSlides[0];
  const hasMultipleSlides = heroSlides.length > 1;
  const isVideoSlideActive =
    currentSlide?.kind === 'offer' &&
    currentSlide.offer.mediaType === 'video' &&
    Boolean(String(currentSlide.offer.mediaUrl || '').trim());

  const stepHeroSlide = (delta: number) => {
    if (heroSlides.length <= 1) return;
    setActiveSlideIdx((prev) => (prev + delta + heroSlides.length) % heroSlides.length);
  };

  useEffect(() => {
    if (!hasMultipleSlides || heroPaused || isVideoSlideActive) return;
    const timer = window.setInterval(() => {
      setActiveSlideIdx((prev) => (prev + 1) % heroSlides.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [hasMultipleSlides, heroPaused, isVideoSlideActive, heroSlides.length]);

  const services = useMemo(
    () => (Array.isArray(settings.services) ? settings.services : []).filter((s) => s && s.title),
    [settings.services],
  );

  const supportPhones = useMemo(
    () =>
      (Array.isArray(settings.supportPhones) ? settings.supportPhones : []).filter(
        (p) => p && String(p.number || '').replace(/\D/g, '').length >= 6,
      ),
    [settings.supportPhones],
  );

  const bestSellers = useMemo(
    () => [...products].sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0)).slice(0, 4),
    [products],
  );

  const renderHeroSlide = () => {
    if (currentSlide.kind === 'main') {
      return (
        <>
          {settings.heroImage && !heroImgFailed && (
            <img
              src={settings.heroImage}
              alt={settings.storeName}
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-l from-white/95 via-white/80 to-white/15" />

          <div
            className={`relative flex min-h-[340px] flex-col justify-center md:min-h-[416px] lg:max-w-2xl ${
              hasMultipleSlides ? 'px-12 pb-12 pt-9 sm:px-14 md:px-16 md:py-16' : 'px-5 py-9 md:px-12 md:py-16'
            }`}
          >
            {settings.heroBadge && (
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-[11px] font-extrabold text-primary ring-1 ring-primary/15">
                <Sparkles size={12} />
                <span>{settings.heroBadge}</span>
              </span>
            )}

            <h1 className="font-display mt-3 text-[28px] font-extrabold leading-[1.25] text-[#1a1818] [text-wrap:balance] md:text-[42px]">
              {settings.heroTitle}
              {settings.heroAccent && (
                <span className="mt-1.5 block text-[20px] text-primary md:text-[26px]">
                  {settings.heroAccent}
                </span>
              )}
            </h1>

            <p className="mt-3 max-w-md text-[13.5px] font-medium leading-relaxed text-[#6B5F5E] md:text-[15px]">
              {settings.heroText}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Link
                to="/shop"
                className="inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-6 text-[14px] font-extrabold text-white shadow-[0_16px_32px_-18px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover active:scale-[0.98]"
              >
                <span>{settings.heroCta}</span>
                <ArrowLeft size={16} />
              </Link>
              {settings.heroCta2 && (
                <Link
                  to="/shop?cat=amps"
                  className="inline-flex h-12 items-center whitespace-nowrap rounded-2xl border border-black/10 bg-white/80 px-5 text-[13.5px] font-bold text-[#1a1818] backdrop-blur transition hover:bg-white"
                >
                  {settings.heroCta2}
                </Link>
              )}
            </div>

            {settings.freeFrom > 0 && (
              <p className="mt-3 text-[11.5px] font-bold text-[#9C8A88]">
                توصيل مجاني للطلبات فوق {money(settings.freeFrom)}
              </p>
            )}
          </div>
        </>
      );
    }

    const offer = currentSlide.offer;
    const safeMedia = sanitizePromoMediaSrc(offer.mediaUrl || '');
    const embedUrl = offer.mediaType === 'video' && safeMedia ? getPromoEmbedUrl(safeMedia) : null;
    const title = String(offer.title || '').trim();
    const subtitle = String(offer.subtitle || '').trim();
    const badge = String(offer.badge || '').trim();
    const ctaLabel = String(offer.ctaLabel || '').trim() || 'تسوّق العروض الآن';
    const ctaLink = String(offer.ctaLink || '').trim() || '/shop';
    const isInternalCta = ctaLink.startsWith('/');
    const safeExternalCta = !isInternalCta ? sanitizeExternalUrl(ctaLink) : '';
    const hasTextContent = Boolean(title || subtitle);
    const imgBroken = Boolean(offerImgFailed[currentSlide.id]);

    const ctaButton = isInternalCta ? (
      <Link
        to={ctaLink}
        className="inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-6 text-[14px] font-extrabold text-white shadow-[0_16px_32px_-18px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover active:scale-[0.98]"
      >
        <span>{ctaLabel}</span>
        <ArrowLeft size={16} />
      </Link>
    ) : safeExternalCta ? (
      <a
        href={safeExternalCta}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-6 text-[14px] font-extrabold text-white shadow-[0_16px_32px_-18px_rgba(224,69,80,0.9)] transition hover:bg-primary-hover active:scale-[0.98]"
      >
        <span>{ctaLabel}</span>
        <ExternalLink size={16} />
      </a>
    ) : null;

    // Video Offer Slide inside exact Hero Banner container size
    if (offer.mediaType === 'video' && safeMedia) {
      const videoFrame = embedUrl ? (
        <iframe
          src={embedUrl}
          title={title || 'فيديو العرض'}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="h-full w-full border-0"
        />
      ) : (
        <video
          src={safeMedia}
          controls
          autoPlay
          muted
          loop
          playsInline
          className="h-full w-full bg-black object-contain"
        />
      );

      if (!hasTextContent) {
        return (
          <div className="relative flex min-h-[340px] flex-col items-center justify-center bg-[#141112] px-12 pb-12 pt-8 md:min-h-[416px] md:px-16 md:py-8">
            {badge && (
              <span className="absolute right-14 top-4 z-10 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-extrabold text-primary shadow-sm">
                <Tag size={12} />
                <span>{badge}</span>
              </span>
            )}
            <div className="aspect-video w-full max-w-2xl overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/15">
              {videoFrame}
            </div>
            {ctaButton && <div className="mt-3">{ctaButton}</div>}
          </div>
        );
      }

      return (
        <div className="relative flex min-h-[340px] items-center bg-gradient-to-l from-[#FAF3F2] via-[#FDF7F6] to-[#F7ECEA] px-12 pb-12 pt-8 sm:px-14 md:min-h-[416px] md:px-16 md:py-10">
          <div className="grid w-full items-center gap-5 md:grid-cols-12 md:gap-7">
            <div className="md:col-span-6">
              {badge && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-[11px] font-extrabold text-primary ring-1 ring-primary/15">
                  <Tag size={12} />
                  <span>{badge}</span>
                </span>
              )}
              {title && (
                <h2 className="font-display mt-3 text-[24px] font-extrabold leading-[1.25] text-[#1a1818] [text-wrap:balance] md:text-[34px]">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-2.5 max-w-md whitespace-pre-line text-[13px] font-medium leading-relaxed text-[#6B5F5E] md:text-[14.5px]">
                  {subtitle}
                </p>
              )}
              {ctaButton && <div className="mt-5 flex flex-wrap items-center gap-2.5">{ctaButton}</div>}
            </div>
            <div className="md:col-span-6">
              <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black shadow-[0_20px_44px_-24px_rgba(26,24,24,0.65)] ring-1 ring-black/10">
                {videoFrame}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Image / Text Offer Slide inside exact Hero Banner container size
    return (
      <>
        {safeMedia && !imgBroken && (
          <img
            src={safeMedia}
            alt={title || badge || 'عرض خاص'}
            referrerPolicy="no-referrer"
            onError={() =>
              setOfferImgFailed((prev) => ({
                ...prev,
                [currentSlide.id]: true,
              }))
            }
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}

        {hasTextContent ? (
          <>
            <div className="absolute inset-0 bg-gradient-to-l from-white/95 via-white/82 to-white/20" />
            <div className="relative flex min-h-[340px] flex-col justify-center px-12 pb-12 pt-9 sm:px-14 md:min-h-[416px] md:px-16 md:py-16 lg:max-w-2xl">
              {badge && (
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-[11px] font-extrabold text-primary ring-1 ring-primary/15">
                  <Tag size={12} />
                  <span>{badge}</span>
                </span>
              )}

              {title && (
                <h2 className="font-display mt-3 text-[26px] font-extrabold leading-[1.25] text-[#1a1818] [text-wrap:balance] md:text-[38px]">
                  {title}
                </h2>
              )}

              {subtitle && (
                <p className="mt-3 max-w-md whitespace-pre-line text-[13.5px] font-medium leading-relaxed text-[#6B5F5E] md:text-[15px]">
                  {subtitle}
                </p>
              )}

              {ctaButton && <div className="mt-5 flex flex-wrap items-center gap-2.5">{ctaButton}</div>}
            </div>
          </>
        ) : (
          <div className="relative flex min-h-[340px] flex-col justify-between px-12 pb-12 pt-6 sm:px-14 md:min-h-[416px] md:px-16 md:py-8">
            <div>
              {badge && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-extrabold text-primary shadow-sm ring-1 ring-primary/15">
                  <Tag size={12} />
                  <span>{badge}</span>
                </span>
              )}
            </div>
            {ctaButton && <div className="mt-auto pt-4">{ctaButton}</div>}
          </div>
        )}
      </>
    );
  };

  return (
    <div className="warm-wash">
      <div className="mx-auto w-full max-w-7xl px-4 py-5 md:px-8 md:py-8">
        {/* Hero Banner + Integrated Offers Carousel (Same Size) */}
        <section
          aria-roledescription={hasMultipleSlides ? 'carousel' : undefined}
          aria-label="العروض والبانر الرئيسي"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={(e) => {
            setHeroPaused(true);
            heroTouchStartX.current = e.touches?.[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            setHeroPaused(false);
            if (!hasMultipleSlides) return;
            const start = heroTouchStartX.current;
            heroTouchStartX.current = null;
            if (start == null) return;
            const end = e.changedTouches?.[0]?.clientX ?? start;
            const diff = end - start;
            if (Math.abs(diff) >= 45) {
              stepHeroSlide(diff < 0 ? 1 : -1);
            }
          }}
          onKeyDown={(e) => {
            if (!hasMultipleSlides) return;
            if (e.key === 'ArrowRight') stepHeroSlide(-1);
            else if (e.key === 'ArrowLeft') stepHeroSlide(1);
          }}
          className="relative overflow-hidden rounded-[26px] bg-[#FAF3F2] md:rounded-[34px]"
        >
          {renderHeroSlide()}

          {hasMultipleSlides && (
            <>
              <button
                type="button"
                onClick={() => stepHeroSlide(-1)}
                aria-label="الشريحة السابقة"
                title="السابق"
                className="absolute right-2.5 top-1/2 z-20 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-[#1a1818] shadow-md ring-1 ring-black/[0.08] backdrop-blur transition hover:bg-white hover:text-primary active:scale-95 md:right-4 md:h-11 md:w-11"
              >
                <ChevronRight size={20} />
              </button>

              <button
                type="button"
                onClick={() => stepHeroSlide(1)}
                aria-label="الشريحة التالية"
                title="التالي"
                className="absolute left-2.5 top-1/2 z-20 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-[#1a1818] shadow-md ring-1 ring-black/[0.08] backdrop-blur transition hover:bg-white hover:text-primary active:scale-95 md:left-4 md:h-11 md:w-11"
              >
                <ChevronLeft size={20} />
              </button>

              <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1.5 shadow-sm ring-1 ring-black/[0.06] backdrop-blur">
                {heroSlides.map((slide, idx) => {
                  const active = idx === activeSlideIdx;
                  return (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => setActiveSlideIdx(idx)}
                      aria-label={
                        slide.kind === 'main' ? 'البانر الرئيسي' : `عرض ${idx}`
                      }
                      aria-current={active ? 'true' : undefined}
                      className={`h-2 rounded-full transition-all ${
                        active ? 'w-6 bg-primary' : 'w-2 bg-[#1a1818]/25 hover:bg-[#1a1818]/45'
                      }`}
                    />
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Best Sellers */}
        <section className="mt-9 md:mt-12">
          <SectionHeading title={settings.bestTitle} subtitle={settings.bestSubtitle} to="/shop" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
            {bestSellers.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>

        {/* All Products */}
        <section className="mt-9 md:mt-12">
          <SectionHeading
            title={settings.allTitle}
            subtitle={
              settings.allSubtitle
                ? `${settings.allSubtitle} · ${products.length} منتج`
                : `${products.length} منتجًا في المتجر`
            }
            to="/shop"
          />
          {products.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-black/10 bg-white px-6 py-14 text-center">
              <p className="font-display text-[15px] font-bold text-[#1a1818]">لا توجد منتجات بعد</p>
              <p className="mt-1 text-[12.5px] text-[#9C8A88]">أضف منتجاتك من لوحة التحكم لتظهر هنا.</p>
              <Link
                to="/admin"
                className="mt-4 inline-flex h-10 items-center rounded-2xl bg-primary px-4 text-[12px] font-bold text-white"
              >
                لوحة التحكم
              </Link>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
                {products.slice(0, visibleAllCount).map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
              {products.length > visibleAllCount && (
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setVisibleAllCount((c) => c + 12)}
                    className="inline-flex h-11 items-center gap-2 rounded-2xl border border-primary/25 bg-white px-6 text-[13px] font-extrabold text-primary transition hover:bg-primary hover:text-white"
                  >
                    <span>عرض المزيد ({Math.min(12, products.length - visibleAllCount)})</span>
                    <ChevronDown size={16} />
                  </button>
                  <Link
                    to="/shop"
                    className="inline-flex h-11 items-center gap-1.5 rounded-2xl bg-[#1a1818] px-5 text-[13px] font-bold text-white transition hover:bg-[#2d2929]"
                  >
                    <span>صفحة المتجر الكاملة</span>
                    <ArrowLeft size={15} />
                  </Link>
                </div>
              )}
            </>
          )}
        </section>

        {/* Warranty & Services */}
        {services.length > 0 && (
          <section className="mt-9 md:mt-12">
            <SectionHeading title={settings.servicesTitle} subtitle={settings.servicesSubtitle} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
              {services.map((service, idx) => {
                const Icon = SERVICE_ICONS[service.icon] || ShieldCheck;
                const isUrl = /^https?:\/\//i.test(service.text || '');
                return (
                  <div
                    key={`${service.title}-${idx}`}
                    className="group rounded-3xl border border-black/[0.06] bg-white p-4 transition hover:border-primary/25 hover:shadow-[0_20px_40px_-34px_rgba(224,69,80,0.75)] md:p-5"
                  >
                    <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-white">
                      <Icon size={20} strokeWidth={2.1} />
                    </span>
                    <p className="font-display mt-3 text-[13.5px] font-extrabold text-[#1a1818]">
                      {service.title}
                    </p>
                    {service.text &&
                      (isUrl ? (
                        <a
                          href={service.text}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[12px] font-bold text-primary hover:underline"
                        >
                          <span>زيارة الصفحة الرسمية</span>
                          <ArrowLeft size={12} />
                        </a>
                      ) : (
                        <p className="mt-1 text-[11.5px] font-medium leading-relaxed text-[#9C8A88]">
                          {service.text}
                        </p>
                      ))}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Technical Support Banner */}
        {supportPhones.length > 0 && (
          <section className="mt-9 md:mt-12">
            <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#E04550] via-[#D63F4A] to-[#B9323D] px-5 py-6 md:rounded-[34px] md:px-9 md:py-8">
              <span className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
              <span className="pointer-events-none absolute -bottom-14 left-24 h-36 w-36 rounded-full bg-white/[0.07]" />

              <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
                <div className="max-w-md">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[10.5px] font-extrabold text-white ring-1 ring-white/25">
                    <Headset size={12} />
                    <span>{settings.supportTitle}</span>
                  </span>
                  <h2 className="font-display mt-3 text-[20px] font-extrabold leading-snug text-white md:text-[24px]">
                    {settings.supportSubtitle || 'كلمنا في أي وقت'}
                  </h2>
                  {settings.supportNote && (
                    <p className="mt-2 text-[11.5px] font-bold text-white/80">{settings.supportNote}</p>
                  )}
                </div>

                <div className="grid w-full gap-2.5 md:max-w-md">
                  {supportPhones.map((sp, idx) => (
                    <a
                      key={`${sp.number}-${idx}`}
                      href={telHref(sp.number)}
                      className="flex items-center gap-3 rounded-2xl bg-white/15 px-3.5 py-3 ring-1 ring-white/20 backdrop-blur transition hover:bg-white/25 hover:ring-white/40 active:scale-[0.99]"
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-primary">
                        <Phone size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-extrabold text-white/80">{sp.label}</span>
                        <span
                          className="block truncate text-[15px] font-extrabold tracking-wide text-white tabular-nums"
                          dir="ltr"
                        >
                          {sp.number}
                        </span>
                      </span>
                      {sp.note && (
                        <span className="shrink-0 text-[10px] font-bold text-white/75">{sp.note}</span>
                      )}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Footer */}
        <footer className="mt-10 border-t border-black/[0.06] pb-4 pt-6 md:mt-14">
          <div className="flex flex-col items-center justify-between gap-3 text-center md:flex-row md:text-right">
            <div className="flex items-center gap-2.5">
              <StoreLogo
                logo={settings.logo}
                alt={settings.storeName}
                className="h-9 w-9"
                rounded="rounded-xl"
                iconSize={17}
                iconClassName="bg-primary text-white"
              />
              <div>
                <p className="font-display text-[14px] font-extrabold text-[#1a1818]">
                  {settings.storeName}
                </p>
                <p className="text-[10.5px] font-medium text-[#B4A2A0]">{settings.tagline}</p>
              </div>
            </div>

            <div className="flex flex-col items-center gap-2 md:items-end">
              {supportPhones.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 md:justify-end">
                  {supportPhones.map((sp, idx) => (
                    <a
                      key={`${sp.number}-footer-${idx}`}
                      href={telHref(sp.number)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#FBF6F5] px-2.5 py-1 text-[10.5px] font-bold text-[#7A6C6A] transition hover:bg-primary/10 hover:text-primary"
                    >
                      <Phone size={11} className="text-primary" />
                      <span dir="ltr" className="tabular-nums">
                        {sp.number}
                      </span>
                    </a>
                  ))}
                </div>
              )}
              <p className="text-[11px] font-medium text-[#B4A2A0]">
                © {new Date().getFullYear()} {settings.storeName} — جميع الحقوق محفوظة
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link
                  to="/privacy"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] px-3 py-1.5 text-[10.5px] font-bold text-[#7A6C6A] transition hover:border-primary/30 hover:text-primary"
                >
                  <ShieldCheck size={12} />
                  <span>سياسة الخصوصية والشروط</span>
                </Link>
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.08] px-3 py-1.5 text-[10.5px] font-bold text-[#7A6C6A] transition hover:border-primary/30 hover:text-primary"
                >
                  <Lock size={12} />
                  <span>دخول المالك</span>
                </Link>
              </div>
            </div>
          </div>

          {settings.footerNote && (
            <p className="mt-4 text-center text-[11px] font-medium text-[#9C8A88]">
              {settings.footerNote}
            </p>
          )}
        </footer>
      </div>
    </div>
  );
}
