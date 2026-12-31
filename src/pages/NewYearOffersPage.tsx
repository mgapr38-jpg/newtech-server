import React, { useEffect, useId, useMemo, useState } from 'react';
import { ArrowLeft, CreditCard, ShieldCheck, Sparkles, Tag, Truck } from 'lucide-react';
import { Link } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { CategoryIcon } from '../components/StoreUI';
import { resolveNewYearOffer, sanitizeCampaignLink } from '../lib/newYearOffer';
import { useSeo } from '../utils/seo';
import type { NewYearOfferConfig } from '../types';

// 1 January 2027, 00:00:00 Africa/Cairo (EET = UTC+2)
const NEW_YEAR_2027_CAIRO_MS = Date.parse('2027-01-01T00:00:00+02:00');
const SEASONAL_FADE_MS = 500;

interface CountdownParts {
  remainingMs: number;
  hours: string;
  minutes: string;
  seconds: string;
}

function getCountdownParts(nowMs: number, targetMs: number): CountdownParts {
  const remainingMs = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    remainingMs,
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

function NewYearCountdown({
  parts,
  primary,
  accent,
  lightHero,
}: {
  parts: CountdownParts;
  primary: string;
  accent: string;
  lightHero: boolean;
}) {
  const units = [
    { key: 'h', value: parts.hours, label: 'ساعة' },
    { key: 'm', value: parts.minutes, label: 'دقيقة' },
    { key: 's', value: parts.seconds, label: 'ثانية' },
  ];

  return (
    <div
      dir="ltr"
      role="timer"
      aria-live="off"
      aria-label={`العد التنازلي لبداية 2027 بتوقيت القاهرة: ${parts.hours} ساعة و${parts.minutes} دقيقة و${parts.seconds} ثانية`}
      style={{
        borderColor: `${accent}65`,
        boxShadow: '0 14px 30px -16px rgba(224,69,80,0.32), inset 0 1px 0 rgba(255,255,255,0.9)',
      }}
      className={`inline-flex items-center gap-1.5 rounded-2xl border px-2.5 py-2 backdrop-blur-md sm:gap-2 sm:px-3.5 sm:py-2.5 ${
        lightHero ? 'bg-white/85' : 'bg-white/12'
      }`}
    >
      {units.map((unit, idx) => (
        <React.Fragment key={unit.key}>
          {idx > 0 && (
            <span
              aria-hidden="true"
              style={{ color: accent }}
              className="pb-3.5 font-display text-lg font-black leading-none sm:text-2xl"
            >
              :
            </span>
          )}
          <div className="flex min-w-[44px] flex-col items-center sm:min-w-[54px]">
            <span
              style={{
                color: primary,
                borderColor: `${accent}35`,
              }}
              className={`w-full rounded-xl border px-1.5 py-1 text-center font-display text-lg font-black leading-none tabular-nums sm:text-[1.45rem] ${
                lightHero ? 'bg-[#FFF5F5]' : 'bg-white/10'
              }`}
            >
              {unit.value}
            </span>
            <span
              className={`mt-1 text-[9.5px] font-bold leading-none sm:text-[10.5px] ${
                lightHero ? 'text-[#7A6C6A]' : 'text-white/80'
              }`}
            >
              {unit.label}
            </span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

function isLightHex(hex: string): boolean {
  const clean = String(hex || '').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return true;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 >= 150;
}

function ChristmasTreeSvg({
  className = '',
  primary = '#E04550',
  accent = '#C99A2E',
  pineDark = '#14532D',
  pineLight = '#1F7A46',
}: {
  className?: string;
  primary?: string;
  accent?: string;
  pineDark?: string;
  pineLight?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const tierId = `treeTier-${uid}`;
  const starId = `starGlow-${uid}`;
  const redId = `baubleRed-${uid}`;
  const goldId = `baubleGold-${uid}`;

  return (
    <svg viewBox="0 0 220 300" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={tierId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={pineLight} />
          <stop offset="100%" stopColor={pineDark} />
        </linearGradient>
        <radialGradient id={starId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFE58F" stopOpacity="0.9" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={redId} cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#FF9AA2" />
          <stop offset="60%" stopColor={primary} />
          <stop offset="100%" stopColor="#991B26" />
        </radialGradient>
        <radialGradient id={goldId} cx="35%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#FFF0B8" />
          <stop offset="60%" stopColor={accent} />
          <stop offset="100%" stopColor="#8A6510" />
        </radialGradient>
      </defs>

      {/* Soft ground shadow */}
      <ellipse cx="110" cy="284" rx="76" ry="11" fill={primary} opacity="0.14" />

      {/* Trunk */}
      <rect x="94" y="242" width="32" height="40" rx="6" fill="#5C3A21" />
      <rect x="94" y="242" width="12" height="40" rx="4" fill="#7A4F30" opacity="0.65" />

      {/* Bottom tier */}
      <path d="M110 128 L26 246 Q110 264 194 246 Z" fill={`url(#${tierId})`} />
      <path d="M26 246 Q52 250 74 236 Q96 250 110 238 Q134 252 154 237 Q176 250 194 246 Q150 262 110 262 Q70 262 26 246 Z" fill="#FFFFFF" opacity="0.7" />

      {/* Middle tier */}
      <path d="M110 82 L42 192 Q110 208 178 192 Z" fill={`url(#${tierId})`} />
      <path d="M42 192 Q66 196 86 184 Q110 198 134 184 Q158 197 178 192 Q144 206 110 206 Q76 206 42 192 Z" fill="#FFFFFF" opacity="0.72" />

      {/* Top tier */}
      <path d="M110 40 L60 132 Q110 146 160 132 Z" fill={`url(#${tierId})`} />
      <path d="M60 132 Q84 136 110 126 Q136 136 160 132 Q135 144 110 144 Q85 144 60 132 Z" fill="#FFFFFF" opacity="0.75" />

      {/* Delicate golden garland curves */}
      <path d="M72 114 Q110 134 148 112" stroke={accent} strokeWidth="2.5" strokeLinecap="round" opacity="0.9" />
      <path d="M54 170 Q110 196 166 168" stroke={accent} strokeWidth="2.8" strokeLinecap="round" opacity="0.88" />
      <path d="M42 224 Q110 254 178 222" stroke={accent} strokeWidth="3" strokeLinecap="round" opacity="0.85" />

      {/* Glossy Christmas baubles */}
      <circle cx="92" cy="108" r="7" fill={`url(#${redId})`} />
      <circle cx="130" cy="116" r="6.5" fill={`url(#${goldId})`} />
      <circle cx="76" cy="162" r="8" fill={`url(#${goldId})`} />
      <circle cx="114" cy="176" r="8.5" fill={`url(#${redId})`} />
      <circle cx="146" cy="164" r="7.5" fill={`url(#${redId})`} />
      <circle cx="62" cy="218" r="9" fill={`url(#${redId})`} />
      <circle cx="100" cy="228" r="8.5" fill={`url(#${goldId})`} />
      <circle cx="136" cy="224" r="9" fill={`url(#${goldId})`} />
      <circle cx="164" cy="214" r="8" fill={`url(#${redId})`} />

      {/* Small white fairy lights */}
      <circle cx="106" cy="96" r="2.2" fill="#FFF9DB" />
      <circle cx="88" cy="148" r="2.4" fill="#FFF9DB" />
      <circle cx="128" cy="152" r="2.2" fill="#FFF9DB" />
      <circle cx="82" cy="206" r="2.6" fill="#FFF9DB" />
      <circle cx="124" cy="204" r="2.4" fill="#FFF9DB" />
      <circle cx="152" cy="198" r="2.2" fill="#FFF9DB" />

      {/* Top Star with halo */}
      <circle cx="110" cy="34" r="24" fill={`url(#${starId})`} />
      <path
        d="M110 12 L115.5 26 L130 27.2 L118.8 36.8 L122.4 51 L110 43.2 L97.6 51 L101.2 36.8 L90 27.2 L104.5 26 Z"
        fill={`url(#${goldId})`}
        stroke="#FFF4C2"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HangingOrnamentsAndSnow({
  primary,
  accent,
  showSeasonal = true,
  fading = false,
}: {
  primary: string;
  accent: string;
  showSeasonal?: boolean;
  fading?: boolean;
}) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Ambient rose & gold glows (preserved in both seasonal and regular modes) */}
      <div
        className="absolute -right-24 -top-24 h-96 w-96 rounded-full opacity-25 blur-3xl"
        style={{ backgroundColor: primary }}
      />
      <div
        className="absolute -left-24 top-10 h-80 w-80 rounded-full opacity-25 blur-3xl"
        style={{ backgroundColor: accent }}
      />

      {showSeasonal && (
        <div
          className={`transition-opacity duration-500 motion-reduce:transition-none ${
            fading ? 'opacity-0' : 'opacity-100'
          }`}
        >

      {/* Hanging luxury baubles from top edge */}
      <svg
        viewBox="0 0 1280 280"
        preserveAspectRatio="xMidYMin slice"
        className="h-64 w-full"
        fill="none"
      >
        <defs>
          <radialGradient id="ornRed" cx="35%" cy="28%" r="65%">
            <stop offset="0%" stopColor="#FFB0B6" />
            <stop offset="55%" stopColor={primary} />
            <stop offset="100%" stopColor="#9E1B26" />
          </radialGradient>
          <radialGradient id="ornGold" cx="35%" cy="28%" r="65%">
            <stop offset="0%" stopColor="#FFF4C8" />
            <stop offset="58%" stopColor={accent} />
            <stop offset="100%" stopColor="#8A6412" />
          </radialGradient>
          <radialGradient id="ornPearl" cx="35%" cy="28%" r="65%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="65%" stopColor="#FFE8EA" />
            <stop offset="100%" stopColor="#E6B8BD" />
          </radialGradient>
        </defs>

        {/* Left cluster */}
        <line x1="88" y1="0" x2="88" y2="96" stroke={accent} strokeWidth="1.5" opacity="0.7" />
        <rect x="82" y="92" width="12" height="8" rx="2" fill={accent} />
        <circle cx="88" cy="124" r="24" fill="url(#ornRed)" />
        <ellipse cx="79" cy="115" rx="7" ry="4" transform="rotate(-30 79 115)" fill="#FFFFFF" opacity="0.5" />

        <line x1="156" y1="0" x2="156" y2="54" stroke={accent} strokeWidth="1.2" opacity="0.65" />
        <rect x="151" y="50" width="10" height="7" rx="2" fill={accent} />
        <circle cx="156" cy="74" r="17" fill="url(#ornGold)" />
        <ellipse cx="150" cy="68" rx="5" ry="3" transform="rotate(-30 150 68)" fill="#FFFFFF" opacity="0.55" />

        <line x1="216" y1="0" x2="216" y2="128" stroke={accent} strokeWidth="1.1" opacity="0.55" />
        <circle cx="216" cy="144" r="14" fill="url(#ornPearl)" />

        {/* Right cluster */}
        <line x1="1192" y1="0" x2="1192" y2="108" stroke={accent} strokeWidth="1.5" opacity="0.7" />
        <rect x="1186" y="104" width="12" height="8" rx="2" fill={accent} />
        <circle cx="1192" cy="136" r="24" fill="url(#ornGold)" />
        <ellipse cx="1183" cy="127" rx="7" ry="4" transform="rotate(-30 1183 127)" fill="#FFFFFF" opacity="0.55" />

        <line x1="1120" y1="0" x2="1120" y2="62" stroke={accent} strokeWidth="1.2" opacity="0.65" />
        <rect x="1115" y="58" width="10" height="7" rx="2" fill={accent} />
        <circle cx="1120" cy="84" r="18" fill="url(#ornRed)" />
        <ellipse cx="1114" cy="77" rx="5" ry="3" transform="rotate(-30 1114 77)" fill="#FFFFFF" opacity="0.5" />

        <line x1="1062" y1="0" x2="1062" y2="124" stroke={accent} strokeWidth="1.1" opacity="0.55" />
        <circle cx="1062" cy="138" r="13" fill="url(#ornPearl)" />

        {/* Delicate snowflakes */}
        {[
          { x: 320, y: 56, s: 1 },
          { x: 480, y: 38, s: 0.8 },
          { x: 790, y: 48, s: 0.9 },
          { x: 945, y: 74, s: 1.05 },
          { x: 405, y: 175, s: 0.7 },
          { x: 870, y: 165, s: 0.75 },
        ].map((fl, i) => (
          <g
            key={i}
            transform={`translate(${fl.x},${fl.y}) scale(${fl.s})`}
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.88"
          >
            <line x1="0" y1="-12" x2="0" y2="12" />
            <line x1="-10" y1="-6" x2="10" y2="6" />
            <line x1="-10" y1="6" x2="10" y2="-6" />
            <circle r="2.2" fill={accent} stroke="none" opacity="0.7" />
          </g>
        ))}

        {/* Golden 4-point sparkles */}
        <path d="M275 182 L279 194 L291 198 L279 202 L275 214 L271 202 L259 198 L271 194 Z" fill={accent} opacity="0.7" />
        <path d="M998 186 L1002 197 L1013 201 L1002 205 L998 216 L994 205 L983 201 L994 197 Z" fill={accent} opacity="0.7" />
        <path d="M640 24 L643 33 L652 36 L643 39 L640 48 L637 39 L628 36 L637 33 Z" fill={primary} opacity="0.55" />
      </svg>

          {/* Stylized snowflakes dots scattered subtly */}
          <span className="absolute left-[18%] top-[46%] h-2.5 w-2.5 rounded-full bg-white/80 shadow-sm" />
          <span className="absolute right-[22%] top-[52%] h-2 w-2 rounded-full bg-white/85 shadow-sm" />
          <span className="absolute left-[34%] bottom-[22%] h-2 w-2 rounded-full bg-white/75" />
          <span className="absolute right-[38%] top-[34%] h-1.5 w-1.5 rounded-full bg-[#C99A2E]/60" />
          <span className="absolute left-[46%] top-[24%] h-1.5 w-1.5 rounded-full bg-[#E04550]/45" />
        </div>
      )}
    </div>
  );
}

function CampaignLink({
  href,
  className,
  style,
  children,
}: {
  href: string;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const safeHref = sanitizeCampaignLink(href, '/shop?offers=2027');
  if (safeHref.startsWith('#')) {
    return (
      <a href={safeHref} className={className} style={style}>
        {children}
      </a>
    );
  }
  if (safeHref.startsWith('/')) {
    return (
      <Link to={safeHref} className={className} style={style}>
        {children}
      </Link>
    );
  }
  return (
    <a href={safeHref} target="_blank" rel="noopener noreferrer" className={className} style={style}>
      {children}
    </a>
  );
}

export default function NewYearOffersPage({
  overrideConfig,
}: {
  overrideConfig?: Partial<NewYearOfferConfig>;
}) {
  const { settings, products, topCategories, scopeKeys, money } = useStore();
  const offer = useMemo(
    () =>
      resolveNewYearOffer(
        overrideConfig ? { ...(settings.newYearOffer || {}), ...overrideConfig } : settings.newYearOffer,
        settings.heroImage,
      ),
    [overrideConfig, settings.newYearOffer, settings.heroImage],
  );

  const [countdown, setCountdown] = useState<CountdownParts>(() =>
    getCountdownParts(Date.now(), NEW_YEAR_2027_CAIRO_MS),
  );
  const isAfterMidnight = countdown.remainingMs <= 0;
  const [mountSeasonal, setMountSeasonal] = useState<boolean>(() => Date.now() < NEW_YEAR_2027_CAIRO_MS);

  useEffect(() => {
    const initial = getCountdownParts(Date.now(), NEW_YEAR_2027_CAIRO_MS);
    setCountdown(initial);
    if (initial.remainingMs <= 0) {
      setMountSeasonal(false);
      return;
    }

    const timer = window.setInterval(() => {
      const next = getCountdownParts(Date.now(), NEW_YEAR_2027_CAIRO_MS);
      setCountdown(next);
      if (next.remainingMs <= 0) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isAfterMidnight || !mountSeasonal) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setMountSeasonal(false);
      return;
    }
    const fadeTimer = window.setTimeout(() => setMountSeasonal(false), SEASONAL_FADE_MS);
    return () => window.clearTimeout(fadeTimer);
  }, [isAfterMidnight, mountSeasonal]);

  const pickHeroField = (raw: string | undefined, legacyValues: string[], fallback: string) => {
    const clean = String(raw || '').trim();
    if (!clean) return fallback;
    if (legacyValues.includes(clean)) return fallback;
    return clean;
  };

  const badgeText = isAfterMidnight
    ? pickHeroField(settings.heroBadge, ['مجموعة 2026'], 'أفضل عروض ومنتجات New Tech')
    : offer.badgeText;
  const heroTitle = isAfterMidnight
    ? pickHeroField(settings.heroTitle, ['New Tech-نــيــو تيـك'], 'تسوق أفضل المنتجات من New Tech')
    : offer.title;
  const heroSubtitle = isAfterMidnight
    ? pickHeroField(
        settings.heroText,
        ['سماعات، امبليفايرات ،مايكات، وإكسسوارات صوت بجودة احترافية — مع توصيل سريع لكل المحافظات.'],
        'اكتشف أفضل أنظمة الصوت والسماعات الاحترافية وأجهزة الأمبليفاير والإكسسوارات، بجودة عالية وأسعار مميزة وضمان رسمي وتوصيل سريع لكل المحافظات.',
      )
    : offer.subtitle;
  const primaryCtaLabel = isAfterMidnight
    ? pickHeroField(settings.heroCta, [], 'تسوق الآن')
    : offer.heroCtaLabel;
  const primaryCtaLink = isAfterMidnight ? '/shop' : offer.heroCtaLink;
  const secondaryCtaLabel = isAfterMidnight
    ? pickHeroField(settings.heroCta2, ['أجهزة الأمبليفاير'], 'تصفح التصنيفات')
    : offer.enterStoreLabel;
  const secondaryCtaLink = isAfterMidnight
    ? offer.sections.categories && topCategories.length > 0
      ? '#store-categories'
      : '/shop'
    : offer.enterStoreLink;
  const bottomBoxLine2 = isAfterMidnight
    ? pickHeroField(
        settings.heroAccent,
        ['أهلاً بك في نيو تك.. وجهتك المتكاملة لكل حلول الصوت'],
        'جودة عالية وأسعار تنافسية',
      )
    : 'عام سعيد وعروض استثنائية';
  const seasonalFadeClass = `transition-opacity duration-500 motion-reduce:transition-none ${
    isAfterMidnight ? 'opacity-0' : 'opacity-100'
  }`;

  useSeo({
    title: `${badgeText} | ${settings.storeName || 'New Tech'} - نيو تيك`,
    description: heroSubtitle,
    canonicalPath: '/',
    image: offer.bannerImage || settings.heroImage || '/pwa-512x512.png',
  });

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    const seen = new Set<string>();
    products.forEach((p) => {
      const dedupKey = String(p.id || p.sku || '').trim();
      if (dedupKey) {
        if (seen.has(dedupKey)) return;
        seen.add(dedupKey);
      }
      const cKey = String(p.category || '').trim();
      if (cKey) {
        map[cKey] = (map[cKey] || 0) + 1;
      }
    });
    return map;
  }, [products]);

  const countForScope = (key: string) =>
    scopeKeys(key).reduce((sum, k) => sum + (categoryCounts[String(k || '').trim()] || 0), 0);

  const primary = offer.primaryColor || '#E04550';
  const accent = offer.accentColor || '#C99A2E';
  const bgHero = offer.bgColor || '#FFF2F3';
  const lightHero = isLightHex(bgHero);

  const pageBgStyle: React.CSSProperties = lightHero
    ? {
        backgroundColor: bgHero,
        backgroundImage: `linear-gradient(180deg, ${bgHero} 0%, #FFF9F9 48%, #FFFFFF 78%, #FFF2F3 100%)`,
      }
    : {
        backgroundColor: bgHero,
        backgroundImage: `radial-gradient(60% 70% at 15% 15%, ${primary}38 0%, transparent 65%), radial-gradient(50% 60% at 85% 80%, ${accent}2e 0%, transparent 60%)`,
      };

  return (
    <div
      dir="rtl"
      style={pageBgStyle}
      className={`relative flex min-h-[calc(100svh-4rem)] w-full min-w-0 flex-col overflow-x-clip ${
        lightHero ? 'text-[#1a1818]' : 'text-white'
      }`}
    >
      {/* 1. Hero Section (same layout & identity before and after 2027-01-01 00:00:00 Africa/Cairo) */}
      {offer.sections.hero && (
        <section className="relative flex flex-1 flex-col items-center justify-center px-4 pb-10 pt-10 md:px-8 md:pb-14 md:pt-14">
          <HangingOrnamentsAndSnow
            primary={primary}
            accent={accent}
            showSeasonal={mountSeasonal}
            fading={isAfterMidnight}
          />

          {/* Left & Right Christmas Trees (removed smoothly after midnight) */}
          {mountSeasonal && (
            <>
              <ChristmasTreeSvg
                primary={primary}
                accent={accent}
                className={`pointer-events-none absolute bottom-0 right-2 hidden w-40 transition-opacity duration-500 motion-reduce:transition-none lg:block xl:right-8 xl:w-52 ${
                  isAfterMidnight ? 'opacity-0' : 'opacity-95'
                }`}
              />
              <ChristmasTreeSvg
                primary={primary}
                accent={accent}
                className={`pointer-events-none absolute bottom-0 left-2 hidden w-40 transition-opacity duration-500 motion-reduce:transition-none lg:block xl:left-8 xl:w-52 ${
                  isAfterMidnight ? 'opacity-0' : 'opacity-95'
                }`}
              />
            </>
          )}

          <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center text-center">
            {/* Crest Badge */}
            <div
              style={{ borderColor: `${accent}70` }}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 shadow-sm backdrop-blur-md transition-colors duration-500 motion-reduce:transition-none ${
                lightHero ? 'bg-white/85' : 'bg-white/10'
              }`}
            >
              {mountSeasonal && (
                <Sparkles
                  size={14}
                  style={{ color: accent }}
                  className={seasonalFadeClass}
                />
              )}
              <span
                style={{ color: primary }}
                className="font-display text-[12.5px] font-extrabold md:text-[13.5px]"
              >
                {badgeText}
              </span>
              {mountSeasonal && (
                <span
                  style={{ backgroundColor: accent }}
                  className={`rounded-full px-2 py-0.5 font-display text-[11px] font-black text-white tabular-nums ${seasonalFadeClass}`}
                >
                  2027
                </span>
              )}
            </div>

            {/* Monumental 2027 Emblem + Live Cairo Countdown (removed smoothly after midnight) */}
            {mountSeasonal && (
              <div
                className={`mt-4 flex flex-wrap items-center justify-center gap-3 sm:gap-5 ${seasonalFadeClass}`}
              >
                <span
                  className="hidden h-px w-10 sm:block md:w-16"
                  style={{ backgroundImage: `linear-gradient(to left, ${accent}, transparent)` }}
                />
                <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
                  <span
                    dir="ltr"
                    style={{
                      backgroundImage: `linear-gradient(120deg, ${primary} 15%, ${accent} 92%)`,
                      WebkitBackgroundClip: 'text',
                      backgroundClip: 'text',
                      color: 'transparent',
                    }}
                    className="font-display text-[clamp(3.6rem,12vw,7.4rem)] font-black leading-none tracking-tight drop-shadow-[0_10px_28px_rgba(224,69,80,0.22)] tabular-nums"
                  >
                    2027
                  </span>
                  <NewYearCountdown
                    parts={countdown}
                    primary={primary}
                    accent={accent}
                    lightHero={lightHero}
                  />
                </div>
                <span
                  className="hidden h-px w-10 sm:block md:w-16"
                  style={{ backgroundImage: `linear-gradient(to right, ${accent}, transparent)` }}
                />
              </div>
            )}

            <h1
              className={`font-display max-w-3xl text-[clamp(1.7rem,4vw,2.9rem)] font-black leading-[1.22] tracking-tight ${
                mountSeasonal ? 'mt-2' : 'mt-7'
              }`}
            >
              {heroTitle}
            </h1>

            <p
              className={`mt-4 max-w-2xl text-[14.5px] font-medium leading-relaxed md:text-[16.5px] ${
                lightHero ? 'text-[#5B5150]' : 'text-white/80'
              }`}
            >
              {heroSubtitle}
            </p>

            {/* Primary CTAs */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <CampaignLink
                href={primaryCtaLink}
                style={{ backgroundColor: primary }}
                className="inline-flex h-13 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-7 text-[15px] font-extrabold text-white shadow-[0_18px_36px_-14px_rgba(224,69,80,0.85)] transition hover:-translate-y-0.5 hover:brightness-105 active:scale-[0.98]"
              >
                <Tag size={17} />
                <span>{primaryCtaLabel}</span>
                <ArrowLeft size={17} />
              </CampaignLink>

              <CampaignLink
                href={secondaryCtaLink}
                className={`inline-flex h-13 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border px-7 text-[14.5px] font-extrabold backdrop-blur-md transition hover:-translate-y-0.5 active:scale-[0.98] ${
                  lightHero
                    ? 'border-white/90 bg-white/75 text-[#1a1818] shadow-[0_12px_28px_-16px_rgba(26,24,24,0.3)] hover:bg-white'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <span>{secondaryCtaLabel}</span>
              </CampaignLink>
            </div>

            {/* Bottom brand card (flanked by compact trees only before midnight) */}
            <div
              className={`mt-7 flex items-end justify-center gap-6 ${
                mountSeasonal ? 'lg:hidden' : ''
              }`}
            >
              {mountSeasonal && (
                <ChristmasTreeSvg
                  primary={primary}
                  accent={accent}
                  className={`w-20 sm:w-24 ${seasonalFadeClass}`}
                />
              )}
              <div
                style={{ borderColor: `${accent}55` }}
                className={`mb-2 rounded-2xl border px-4 py-2.5 text-center backdrop-blur-md ${
                  lightHero ? 'bg-white/70 text-[#4B4140]' : 'bg-white/10 text-white/90'
                }`}
              >
                <p className="font-display text-[12px] font-extrabold" style={{ color: primary }}>
                  {settings.storeName || 'New Tech'}
                </p>
                <p className="text-[11px] font-bold">
                  {bottomBoxLine2}
                </p>
              </div>
              {mountSeasonal && (
                <ChristmasTreeSvg
                  primary={primary}
                  accent={accent}
                  className={`w-20 sm:w-24 ${seasonalFadeClass}`}
                />
              )}
            </div>

            {/* Trust strip */}
            <div
              className={`mt-8 flex flex-wrap items-center justify-center gap-x-7 gap-y-3 border-t pt-5 text-[12.5px] ${
                lightHero ? 'border-[#E04550]/15 text-[#4B4140]' : 'border-white/15 text-white/85'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 font-bold">
                <ShieldCheck size={16} style={{ color: primary }} />
                <span>ضمان رسمي سنة</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-bold">
                <Truck size={16} style={{ color: primary }} />
                <span>
                  {settings.freeFrom > 0 ? `شحن مجاني فوق ${money(settings.freeFrom)}` : 'شحن لكل المحافظات'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-bold">
                <CreditCard size={16} style={{ color: primary }} />
                <span>دفع عند الاستلام</span>
              </span>
            </div>
          </div>
        </section>
      )}

      {/* 2. Bottom 3D Glass Circular Categories Section (NO product cards!) */}
      {offer.sections.categories && topCategories.length > 0 && (
        <section
          id="store-categories"
          className="relative z-10 w-full scroll-mt-20 px-4 pb-14 pt-6 md:px-8 md:pb-20 md:pt-8"
        >
          <div className="mx-auto w-full max-w-6xl">
            <div className="mb-8 text-center">
              <span
                style={{ color: primary }}
                className="inline-flex items-center gap-1.5 text-[12px] font-extrabold"
              >
                {mountSeasonal && (
                  <Sparkles
                    size={14}
                    style={{ color: accent }}
                    className={seasonalFadeClass}
                  />
                )}
                <span>أقسام المتجر</span>
              </span>
              <h2 className="font-display mt-1 text-2xl font-black md:text-3xl">
                {offer.categoriesTitle}
              </h2>
              {offer.categoriesSubtitle && (
                <p
                  className={`mt-1 text-[13.5px] font-medium ${
                    lightHero ? 'text-[#7A6C6A]' : 'text-white/75'
                  }`}
                >
                  {offer.categoriesSubtitle}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 justify-items-center gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {topCategories.map((cat, index) => {
                const count = countForScope(cat.key);
                return (
                  <Link
                    key={cat.key}
                    to={`/shop?cat=${encodeURIComponent(cat.key)}`}
                    className="group flex w-full max-w-[168px] flex-col items-center text-center focus:outline-none"
                  >
                    {/* 3D Frosted Glass Sphere */}
                    <div
                      style={{
                        background:
                          'radial-gradient(circle at 30% 24%, rgba(255,255,255,0.92) 0%, rgba(255,244,245,0.58) 46%, rgba(224,69,80,0.14) 100%)',
                        boxShadow:
                          '0 22px 38px -18px rgba(224,69,80,0.42), 0 8px 18px -10px rgba(26,24,24,0.18), inset 0 3px 8px rgba(255,255,255,0.96), inset 0 -10px 18px rgba(224,69,80,0.14)',
                      }}
                      className="relative grid h-32 w-32 place-items-center overflow-hidden rounded-full border border-white/85 backdrop-blur-xl transition duration-300 group-hover:-translate-y-2 group-hover:scale-[1.06] md:h-36 md:w-36"
                    >
                      {/* Top-left 3D specular reflection */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-4 top-2 h-11 rounded-full bg-gradient-to-b from-white/85 to-transparent"
                      />
                      {/* Inner soft gold rim */}
                      <span
                        aria-hidden="true"
                        style={{ borderColor: `${accent}35` }}
                        className="pointer-events-none absolute inset-1.5 rounded-full border"
                      />

                      <span className="relative z-10 grid h-20 w-20 place-items-center overflow-hidden rounded-full bg-white/80 text-primary shadow-[0_8px_18px_-10px_rgba(26,24,24,0.28)] ring-2 ring-white transition duration-300 group-hover:scale-105 md:h-22 md:w-22">
                        <CategoryIcon category={cat} size={30} priority={index < 5} />
                      </span>
                    </div>

                    <span className="font-display mt-3.5 line-clamp-2 text-[13.5px] font-extrabold leading-snug transition group-hover:text-primary md:text-[14.5px]">
                      {cat.label}
                    </span>
                    <span
                      style={{ color: lightHero ? '#8C7A78' : 'rgba(255,255,255,0.7)' }}
                      className="mt-0.5 text-[11.5px] font-bold tabular-nums"
                    >
                      {count} منتج
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
