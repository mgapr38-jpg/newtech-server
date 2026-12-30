import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { Link, useRouter } from '../context/RouterContext';
import { useStore } from '../context/StoreContext';
import { StoreLogo } from './StoreUI';
import {
  buildTelHref,
  buildWhatsappHref,
  formatFooterCopyright,
  formatTimeArabic12h,
  getStoreOpenStatus,
  resolveFooterConfig,
  sanitizeFooterUrl,
  type FooterConfig,
  type FooterDayHours,
  type FooterSectionKey,
  type FooterSocialPlatform,
} from '../../shared/footerConfig';
import type { StoreSettings } from '../types';

const DAY_INDEX_TO_KEY: Record<number, FooterDayHours['day']> = {
  0: 'sunday',
  1: 'monday',
  2: 'tuesday',
  3: 'wednesday',
  4: 'thursday',
  5: 'friday',
  6: 'saturday',
};

function getTodayKeyInTimezone(timezone: string, now: Date): FooterDayHours['day'] {
  try {
    const wd = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'Africa/Cairo',
      weekday: 'short',
    }).format(now);
    const mapWd: Record<string, FooterDayHours['day']> = {
      Sun: 'sunday',
      Mon: 'monday',
      Tue: 'tuesday',
      Wed: 'wednesday',
      Thu: 'thursday',
      Fri: 'friday',
      Sat: 'saturday',
    };
    if (wd in mapWd) return mapWd[wd];
  } catch {
    // Fallback to local timezone
  }
  return DAY_INDEX_TO_KEY[now.getDay()] || 'saturday';
}

function SocialBrandIcon({ platform, className = 'h-[18px] w-[18px]' }: { platform: FooterSocialPlatform; className?: string }) {
  switch (platform) {
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.5 1.5-1.5h1.7V4.9c-.3 0-1.3-.1-2.5-.1-2.4 0-4.1 1.5-4.1 4.2V11H7.5v3h2.6v8h3.4Z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M16.5 3c.4 2.1 1.9 3.7 4 4v3a7.1 7.1 0 0 1-4-1.2v6.1A5.9 5.9 0 1 1 10.6 9c.3 0 .6 0 .9.1v3.1a2.8 2.8 0 1 0 2 2.7V3h3Z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.5 2.5 0 0 0-1.8 1.8C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15V9l5.2 3L10 15Z" />
        </svg>
      );
    case 'x':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M18.9 3H22l-6.8 7.8L23 21h-6.2l-4.8-6.3L6.5 21H3.4l7.2-8.2L3 3h6.3l4.3 5.7L18.9 3Zm-1.1 16.2h1.7L8.2 4.7H6.4l11.4 14.5Z" />
        </svg>
      );
    case 'snapchat':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M12 2.5c2.9 0 4.8 2.1 4.8 5.2v1.6c.4.1.8 0 1.1-.1.5-.1 1 .2 1 .7 0 .4-.4.7-.9.9-.4.2-.8.3-1 .5.2 1 1 2.2 2.2 2.6.5.2.8.5.7 1-.1.4-.5.6-1.2.8-.6.1-1.1.3-1.3.7-.2.4-.5.6-1 .6-.5 0-1-.2-1.6-.2-.8 0-1.4.4-2.1.8-.5.3-1 .5-1.7.5s-1.2-.2-1.7-.5c-.7-.4-1.3-.8-2.1-.8-.6 0-1.1.2-1.6.2-.5 0-.8-.2-1-.6-.2-.4-.7-.6-1.3-.7-.7-.2-1.1-.4-1.2-.8-.1-.5.2-.8.7-1 1.2-.4 2-1.6 2.2-2.6-.2-.2-.6-.3-1-.5-.5-.2-.9-.5-.9-.9 0-.5.5-.8 1-.7.3.1.7.2 1.1.1V7.7c0-3.1 1.9-5.2 4.8-5.2Z" />
        </svg>
      );
    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="m21.4 4.3-2.9 14.3c-.2 1-.8 1.2-1.6.8l-4.5-3.3-2.2 2.1c-.2.2-.4.4-.9.4l.3-4.6 8.3-7.5c.4-.3-.1-.5-.6-.2l-10.2 6.4-4.4-1.4c-1-.3-1-1 .2-1.4L20 3.2c.8-.3 1.5.2 1.4 1.1Z" />
        </svg>
      );
    case 'whatsapp':
      return <MessageCircle size={18} strokeWidth={1.9} aria-hidden="true" />;
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
          <path d="M6.5 8.5a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8ZM4.9 10h3.2v9.5H4.9V10Zm5.2 0h3v1.3h.1c.4-.8 1.5-1.6 3-1.6 3.2 0 3.8 2.1 3.8 4.9v4.9h-3.2v-4.4c0-1 0-2.4-1.5-2.4s-1.7 1.1-1.7 2.3v4.5h-3.5V10Z" />
        </svg>
      );
    default:
      return <ExternalLink size={17} strokeWidth={1.9} aria-hidden="true" />;
  }
}

interface StoreFooterProps {
  previewConfig?: FooterConfig;
  previewSettings?: Partial<StoreSettings>;
  isPreview?: boolean;
}

export default function StoreFooter({
  previewConfig,
  previewSettings,
  isPreview = false,
}: StoreFooterProps) {
  const { settings: storeSettings } = useStore();
  const { navigate } = useRouter();
  const [now, setNow] = useState(() => new Date());

  const mergedSettings = useMemo(
    () => (previewSettings ? { ...storeSettings, ...previewSettings } : storeSettings),
    [storeSettings, previewSettings],
  );

  const config = useMemo(
    () => resolveFooterConfig(previewConfig ?? mergedSettings.footerConfig, mergedSettings),
    [previewConfig, mergedSettings],
  );

  useEffect(() => {
    if (!config.visibleSections.hours || !config.showLiveStatus) return;
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [config.visibleSections.hours, config.showLiveStatus]);

  if (!config.enabled && !isPreview) {
    return null;
  }

  const storeName = String(mergedSettings.storeName || 'New Tech').trim() || 'New Tech';
  const openStatus = getStoreOpenStatus(config, now);
  const todayKey = getTodayKeyInTimezone(config.timezone, now);

  const handleInternalLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    to: string,
  ) => {
    if (isPreview) {
      e.preventDefault();
      return;
    }
    if (!to.startsWith('/')) return;
    const hashIdx = to.indexOf('#');
    if (hashIdx === -1) return;
    e.preventDefault();
    const pathPart = to.slice(0, hashIdx) || '/';
    const hashId = to.slice(hashIdx + 1);
    navigate(pathPart, { skipScrollTop: true });
    window.setTimeout(() => {
      try {
        window.history.replaceState(window.history.state, '', `${pathPart}#${hashId}`);
      } catch {
        // ignore history error
      }
      const target = document.getElementById(hashId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 60);
  };

  const renderSection = (key: FooterSectionKey): React.ReactNode => {
    switch (key) {
      case 'about':
        return (
          <div key="about" className="min-w-0">
            <div className="flex items-center gap-3">
              <StoreLogo
                logo={mergedSettings.logo || ''}
                alt={storeName}
                className="h-11 w-11 shrink-0 ring-1 ring-black/[0.08] shadow-sm"
                rounded="rounded-2xl"
                iconSize={20}
                iconClassName="bg-[#E04550] text-white"
              />
              <div className="min-w-0">
                <h2 className="font-display truncate text-[17px] font-extrabold text-[#1A1818]">
                  {storeName}
                </h2>
                {config.aboutTitle && (
                  <p className="text-[11.5px] font-bold text-[#E04550]">{config.aboutTitle}</p>
                )}
              </div>
            </div>
            {config.aboutText && (
              <p className="mt-3.5 text-[13px] font-medium leading-relaxed text-[#5B5150]">
                {config.aboutText}
              </p>
            )}
          </div>
        );

      case 'contact': {
        const phoneHref = config.showPhone && config.phone ? buildTelHref(config.phone) : '';
        const resolvedWaMessage = (config.whatsappMessage || '')
          .replace(/\{storeName\}/g, storeName)
          .replace(/\{store\}/g, storeName);
        const waHref =
          config.showWhatsapp && config.whatsapp
            ? buildWhatsappHref(config.whatsapp, resolvedWaMessage)
            : '';
        if (!phoneHref && !waHref && !isPreview) return null;
        return (
          <div key="contact" className="min-w-0">
            <h3 className="font-display text-[14.5px] font-extrabold text-[#1A1818]">
              {config.showContactTitle || 'تواصل معنا'}
            </h3>
            <span className="mt-1.5 block h-0.5 w-8 rounded-full bg-[#E04550]" aria-hidden="true" />
            <div className="mt-4 flex flex-col gap-2.5">
              {phoneHref && (
                <a
                  href={isPreview ? undefined : phoneHref}
                  onClick={isPreview ? (e) => e.preventDefault() : undefined}
                  className="group inline-flex items-center gap-2.5 rounded-2xl border border-black/[0.08] bg-white px-3.5 py-2.5 text-[13px] font-bold text-[#1A1818] shadow-xs transition hover:border-[#E04550]/50 hover:bg-[#FFF5F5] hover:text-[#C93A45]"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#E04550]/12 text-[#E04550] transition group-hover:bg-[#E04550] group-hover:text-white">
                    <Phone size={15} />
                  </span>
                  <span dir="ltr" className="truncate tabular-nums">
                    {config.phone}
                  </span>
                </a>
              )}
              {waHref && (
                <a
                  href={isPreview ? undefined : waHref}
                  target={isPreview ? undefined : '_blank'}
                  rel={isPreview ? undefined : 'noopener noreferrer'}
                  onClick={isPreview ? (e) => e.preventDefault() : undefined}
                  className="group inline-flex items-center gap-2.5 rounded-2xl border border-emerald-600/20 bg-emerald-50/90 px-3.5 py-2.5 text-[13px] font-bold text-emerald-900 shadow-xs transition hover:border-emerald-600/45 hover:bg-emerald-100"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-700 transition group-hover:bg-emerald-600 group-hover:text-white">
                    <MessageCircle size={15} />
                  </span>
                  <span>تواصل عبر واتساب</span>
                </a>
              )}
              {!phoneHref && !waHref && isPreview && (
                <p className="text-[12px] font-medium text-[#7A6C6A]">
                  فعّل الهاتف أو الواتساب لإظهار أزرار التواصل.
                </p>
              )}
            </div>
          </div>
        );
      }

      case 'address': {
        const safeMap = config.showMapsLink ? sanitizeFooterUrl(config.mapsUrl) : '';
        const hasAddress = config.showAddress && Boolean(config.address.trim());
        if (!hasAddress && !safeMap && !isPreview) return null;
        return (
          <div key="address" className="min-w-0">
            <h3 className="font-display text-[14.5px] font-extrabold text-[#1A1818]">
              {config.addressTitle || 'العنوان'}
            </h3>
            <span className="mt-1.5 block h-0.5 w-8 rounded-full bg-[#E04550]" aria-hidden="true" />
            <div className="mt-4 space-y-3">
              {hasAddress && (
                <p className="flex items-start gap-2.5 text-[13px] font-medium leading-relaxed text-[#5B5150]">
                  <MapPin size={16} className="mt-0.5 shrink-0 text-[#E04550]" />
                  <span>{config.address}</span>
                </p>
              )}
              {safeMap && (
                <a
                  href={isPreview ? undefined : safeMap}
                  target={isPreview ? undefined : '_blank'}
                  rel={isPreview ? undefined : 'noopener noreferrer'}
                  onClick={isPreview ? (e) => e.preventDefault() : undefined}
                  className="inline-flex items-center gap-2 rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-[12px] font-bold text-[#1A1818] shadow-xs transition hover:border-[#E04550] hover:bg-[#E04550] hover:text-white"
                >
                  <ExternalLink size={14} />
                  <span>افتح الموقع على خرائط جوجل</span>
                </a>
              )}
              {!hasAddress && !safeMap && isPreview && (
                <p className="text-[12px] font-medium text-[#7A6C6A]">
                  أضف عنوان المتجر أو رابط خرائط جوجل لعرضهما هنا.
                </p>
              )}
            </div>
          </div>
        );
      }

      case 'social': {
        const activeSocials = config.socialLinks.filter(
          (item) => item.enabled && sanitizeFooterUrl(item.url),
        );
        if (activeSocials.length === 0 && !isPreview) return null;
        return (
          <div key="social" className="min-w-0">
            <h3 className="font-display text-[14.5px] font-extrabold text-[#1A1818]">
              {config.socialTitle || 'تابعنا'}
            </h3>
            <span className="mt-1.5 block h-0.5 w-8 rounded-full bg-[#E04550]" aria-hidden="true" />
            {activeSocials.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {activeSocials.map((item) => {
                  const href = sanitizeFooterUrl(item.url);
                  return (
                    <a
                      key={item.id}
                      href={isPreview ? undefined : href}
                      target={isPreview ? undefined : '_blank'}
                      rel={isPreview ? undefined : 'noopener noreferrer'}
                      onClick={isPreview ? (e) => e.preventDefault() : undefined}
                      aria-label={item.label || item.platform}
                      title={item.label || item.platform}
                      className="grid h-10 w-10 place-items-center rounded-xl border border-black/[0.08] bg-white text-[#5B5150] shadow-xs transition hover:-translate-y-0.5 hover:border-[#E04550] hover:bg-[#E04550] hover:text-white"
                    >
                      <SocialBrandIcon platform={item.platform} />
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className="mt-4 text-[12px] font-medium text-[#7A6C6A]">
                فعّل رابطًا واحدًا على الأقل مع إدخال الرابط لعرض الأيقونات.
              </p>
            )}
          </div>
        );
      }

      case 'hours':
        return (
          <div key="hours" className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display flex items-center gap-1.5 text-[14.5px] font-extrabold text-[#1A1818]">
                  <Clock size={15} className="text-[#E04550]" />
                  <span>{config.hoursTitle || 'ساعات العمل'}</span>
                </h3>
                <span className="mt-1.5 block h-0.5 w-8 rounded-full bg-[#E04550]" aria-hidden="true" />
              </div>
              {config.showLiveStatus && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                    openStatus.isOpen
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                      : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      openStatus.isOpen ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  {openStatus.label}
                </span>
              )}
            </div>
            {config.showLiveStatus && openStatus.detail && (
              <p className="mt-2 text-[11.5px] font-semibold text-[#7A6C6A]">{openStatus.detail}</p>
            )}
            <ul className="mt-3 space-y-1 text-[12px]">
              {config.hours.map((d) => {
                const isToday = d.day === todayKey;
                return (
                  <li
                    key={d.day}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                      isToday
                        ? 'bg-white font-extrabold text-[#1A1818] ring-1 ring-black/[0.06]'
                        : 'font-medium text-[#5B5150]'
                    }`}
                  >
                    <span>{d.label}</span>
                    <span className="tabular-nums">
                      {d.closed ? (
                        <span className="text-rose-600">إجازة</span>
                      ) : (
                        `${formatTimeArabic12h(d.open)} – ${formatTimeArabic12h(d.close)}`
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        );

      case 'links': {
        const activeLinks = config.importantLinks.filter(
          (item) => item.enabled && sanitizeFooterUrl(item.to),
        );
        if (activeLinks.length === 0 && !isPreview) return null;
        return (
          <div key="links" className="min-w-0">
            <h3 className="font-display text-[14.5px] font-extrabold text-[#1A1818]">
              {config.linksTitle || 'روابط مهمة'}
            </h3>
            <span className="mt-1.5 block h-0.5 w-8 rounded-full bg-[#E04550]" aria-hidden="true" />
            <ul className="mt-4 space-y-2">
              {activeLinks.map((item) => {
                const safeTo = sanitizeFooterUrl(item.to);
                const isInternal = safeTo.startsWith('/');
                const cls =
                  'inline-flex items-center gap-2 text-[13px] font-semibold text-[#5B5150] transition hover:text-[#E04550]';
                if (isInternal && !safeTo.includes('#') && !isPreview) {
                  return (
                    <li key={item.id}>
                      <Link to={safeTo} className={cls}>
                        <ShieldCheck size={14} className="shrink-0 text-[#E04550]" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                }
                return (
                  <li key={item.id}>
                    <a
                      href={isPreview ? undefined : safeTo}
                      target={!isInternal && !isPreview ? '_blank' : undefined}
                      rel={!isInternal && !isPreview ? 'noopener noreferrer' : undefined}
                      onClick={(e) => handleInternalLinkClick(e, safeTo)}
                      className={cls}
                    >
                      <ShieldCheck size={14} className="shrink-0 text-[#E04550]" />
                      <span>{item.label}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      }

      default:
        return null;
    }
  };

  const renderedSections = config.sectionOrder
    .filter((key) => config.visibleSections[key])
    .map((key) => renderSection(key))
    .filter(Boolean);

  const gridColsClass =
    renderedSections.length <= 1
      ? 'grid-cols-1'
      : renderedSections.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : renderedSections.length === 3
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';

  const copyrightLine = formatFooterCopyright(config.copyrightText, storeName);

  return (
    <footer
      dir="rtl"
      className={`relative w-full border-t border-black/[0.08] bg-gradient-to-b from-[#FFF5F5] via-[#FAF3F2] to-[#F4E8E7] text-[#1A1818] ${
        isPreview ? 'rounded-2xl overflow-hidden border border-black/[0.08]' : 'mt-8 pb-24 md:pb-8'
      }`}
    >
      <div
        className="h-1 w-full bg-gradient-to-l from-[#E04550]/15 via-[#E04550] to-[#E04550]/15"
        aria-hidden="true"
      />
      <div className={`mx-auto w-full max-w-7xl px-4 md:px-8 ${isPreview ? 'py-7' : 'pt-10 pb-6 md:pt-12 md:pb-4'}`}>
        {renderedSections.length > 0 && (
          <div className={`grid gap-8 ${gridColsClass}`}>{renderedSections}</div>
        )}

        <div className="mt-9 border-t border-black/[0.08] pt-5">
          <div className="flex flex-col items-center justify-between gap-2.5 text-center md:flex-row md:text-right">
            <p className="text-[12.5px] font-bold text-[#5B5150]">{copyrightLine}</p>
            {config.bottomNote && (
              <p className="text-[12px] font-medium text-[#7A6C6A]">{config.bottomNote}</p>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
