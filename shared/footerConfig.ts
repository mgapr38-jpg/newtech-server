export type FooterSectionKey = 'about' | 'contact' | 'address' | 'social' | 'hours' | 'links';

export type FooterSocialPlatform =
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'x'
  | 'snapchat'
  | 'telegram'
  | 'whatsapp'
  | 'linkedin'
  | 'website';

export interface FooterSocialLink {
  id: string;
  platform: FooterSocialPlatform;
  label: string;
  url: string;
  enabled: boolean;
}

export interface FooterDayHours {
  day:
    | 'saturday'
    | 'sunday'
    | 'monday'
    | 'tuesday'
    | 'wednesday'
    | 'thursday'
    | 'friday';
  label: string;
  closed: boolean;
  open: string; // HH:mm (24h)
  close: string; // HH:mm (24h)
}

export interface FooterImportantLink {
  id: string;
  label: string;
  to: string;
  enabled: boolean;
  content?: string;
}

export interface FooterConfig {
  enabled: boolean;
  aboutTitle: string;
  aboutText: string;
  showContactTitle: string;
  showPhone: boolean;
  phone: string;
  showWhatsapp: boolean;
  whatsapp: string;
  whatsappMessage: string;
  addressTitle: string;
  showAddress: boolean;
  address: string;
  showMapsLink: boolean;
  mapsUrl: string;
  socialTitle: string;
  socialLinks: FooterSocialLink[];
  hoursTitle: string;
  showLiveStatus: boolean;
  timezone: string;
  hours: FooterDayHours[];
  linksTitle: string;
  importantLinks: FooterImportantLink[];
  copyrightText: string; // Supports {year} and {storeName}
  bottomNote: string;
  sectionOrder: FooterSectionKey[];
  visibleSections: Record<FooterSectionKey, boolean>;
}

export const DEFAULT_FOOTER_SECTION_ORDER: FooterSectionKey[] = [
  'about',
  'contact',
  'address',
  'social',
  'hours',
  'links',
];

export const FOOTER_SECTION_LABELS: Record<FooterSectionKey, string> = {
  about: 'عن المتجر',
  contact: 'تواصل معنا',
  address: 'العنوان والخرائط',
  social: 'تابعنا',
  hours: 'ساعات العمل',
  links: 'روابط مهمة',
};

export const FOOTER_SOCIAL_PLATFORM_LABELS: Record<FooterSocialPlatform, string> = {
  facebook: 'فيسبوك',
  instagram: 'إنستجرام',
  tiktok: 'تيك توك',
  youtube: 'يوتيوب',
  x: 'إكس (تويتر)',
  snapchat: 'سناب شات',
  telegram: 'تيليجرام',
  whatsapp: 'واتساب',
  linkedin: 'لينكدإن',
  website: 'موقع إلكتروني',
};

export const DEFAULT_FOOTER_HOURS: FooterDayHours[] = [
  { day: 'saturday', label: 'السبت', closed: false, open: '10:00', close: '22:00' },
  { day: 'sunday', label: 'الأحد', closed: false, open: '10:00', close: '22:00' },
  { day: 'monday', label: 'الإثنين', closed: false, open: '10:00', close: '22:00' },
  { day: 'tuesday', label: 'الثلاثاء', closed: false, open: '10:00', close: '22:00' },
  { day: 'wednesday', label: 'الأربعاء', closed: false, open: '10:00', close: '22:00' },
  { day: 'thursday', label: 'الخميس', closed: false, open: '10:00', close: '22:00' },
  { day: 'friday', label: 'الجمعة', closed: true, open: '14:00', close: '22:00' },
];

export const DEFAULT_FOOTER_LINK_CONTENTS: Record<'privacy' | 'shipping' | 'returns' | 'terms', string> = {
  privacy:
    'عند إتمام طلب أو إنشاء حساب عميل في متجر {storeName}، نجمع فقط البيانات اللازمة لتجهيز الطلب وتوصيله ومتابعة حالته، وتشمل: الاسم الكامل، رقم الهاتف، المدينة وعنوان التوصيل.\n• تأكيد الطلبات وتحديث حالة الشحن والتوصيل وخدمة ما بعد البيع.\n• حفظ سلة التسوق وقائمة المفضلة وتسهيل تتبع الطلبات عبر معرف الطلب.\n• تخزين البيانات عبر قنوات مشفرة وآمنة دون بيع أو مشاركة بيانات العملاء مع أي أطراف تسويقية خارجية.',
  shipping:
    'يتم شحن وتوصيل طلبات {storeName} إلى جميع المحافظات وفق طرق الشحن ومدة التوصيل الموضحة عند إتمام الطلب، مع إمكانية متابعة حالة الشحنة من صفحة طلباتي.',
  returns:
    'يمكن للعميل إلغاء أي طلب جديد أو قيد التحضير أو حذف سجل الطلب مباشرة من صفحة طلباتي أو صفحة حسابي، كما يخضع الاستبدال والاسترجاع لحالة المنتج الأصلية وفاتورة الشراء بالتنسيق مع خدمة العملاء.',
  terms:
    'جميع الأسعار المعروضة بالمتجر تشمل تفاصيل المنتج ومواصفاته المعلنة، وتخضع منتجات {storeName} لسياسة الضمان الرسمية الموضحة مع كل منتج وفقًا لفاتورة الشراء.',
};

export const DEFAULT_FOOTER_IMPORTANT_LINKS: FooterImportantLink[] = [
  {
    id: 'privacy',
    label: 'سياسة الخصوصية',
    to: '/privacy#privacy',
    enabled: true,
    content: DEFAULT_FOOTER_LINK_CONTENTS.privacy,
  },
  {
    id: 'shipping',
    label: 'سياسة الشحن والتوصيل',
    to: '/privacy#shipping',
    enabled: true,
    content: DEFAULT_FOOTER_LINK_CONTENTS.shipping,
  },
  {
    id: 'returns',
    label: 'سياسة الاستبدال والاسترجاع',
    to: '/privacy#returns',
    enabled: true,
    content: DEFAULT_FOOTER_LINK_CONTENTS.returns,
  },
  {
    id: 'terms',
    label: 'الشروط والأحكام',
    to: '/terms#terms',
    enabled: true,
    content: DEFAULT_FOOTER_LINK_CONTENTS.terms,
  },
];

export interface FooterFallbackSeed {
  storeName?: string;
  tagline?: string;
  phone?: string;
  whatsapp?: string;
  whatsappMessage?: string;
  facebookUrl?: string;
  facebookButton?: boolean;
  whatsappButton?: boolean;
  footerNote?: string;
}

export function createDefaultFooterConfig(seed?: FooterFallbackSeed): FooterConfig {
  const storeName = String(seed?.storeName || 'New Tech').trim() || 'New Tech';
  const phone = String(seed?.phone || '').trim();
  const whatsapp = String(seed?.whatsapp || phone || '').trim();
  const fbUrl = String(seed?.facebookUrl || '').trim();

  const socialLinks: FooterSocialLink[] = [];
  if (fbUrl) {
    socialLinks.push({
      id: 'facebook-default',
      platform: 'facebook',
      label: 'فيسبوك',
      url: fbUrl,
      enabled: seed?.facebookButton !== false,
    });
  } else {
    socialLinks.push({
      id: 'facebook-default',
      platform: 'facebook',
      label: 'فيسبوك',
      url: '',
      enabled: false,
    });
  }
  socialLinks.push(
    { id: 'instagram-default', platform: 'instagram', label: 'إنستجرام', url: '', enabled: false },
    { id: 'tiktok-default', platform: 'tiktok', label: 'تيك توك', url: '', enabled: false },
    { id: 'youtube-default', platform: 'youtube', label: 'يوتيوب', url: '', enabled: false },
  );

  return {
    enabled: true,
    aboutTitle: 'عن المتجر',
    aboutText:
      String(seed?.tagline || '').trim() ||
      `متجر ${storeName} المتخصص في أنظمة الصوت الاحترافية، سماعات السقف والحائط، الأمبليفايرات الذكية والمايكروفونات بضمان رسمي وشحن لجميع المحافظات.`,
    showContactTitle: 'تواصل معنا',
    showPhone: Boolean(phone),
    phone,
    showWhatsapp: seed?.whatsappButton !== false && Boolean(whatsapp),
    whatsapp,
    whatsappMessage:
      String(seed?.whatsappMessage || '').trim() || `مرحبًا، أرغب في الاستفسار عن منتجات ${storeName}`,
    addressTitle: 'العنوان',
    showAddress: false,
    address: '',
    showMapsLink: false,
    mapsUrl: '',
    socialTitle: 'تابعنا',
    socialLinks,
    hoursTitle: 'ساعات العمل',
    showLiveStatus: true,
    timezone: 'Africa/Cairo',
    hours: DEFAULT_FOOTER_HOURS.map((h) => ({ ...h })),
    linksTitle: 'روابط مهمة',
    importantLinks: DEFAULT_FOOTER_IMPORTANT_LINKS.map((l) => ({ ...l })),
    copyrightText: '© {year} {storeName} — جميع الحقوق محفوظة',
    bottomNote: String(seed?.footerNote || '').trim(),
    sectionOrder: [...DEFAULT_FOOTER_SECTION_ORDER],
    visibleSections: {
      about: true,
      contact: true,
      address: false,
      social: true,
      hours: false,
      links: true,
    },
  };
}

export function sanitizeFooterUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.startsWith('/')) {
    return s.startsWith('//') ? '' : s.slice(0, 400);
  }
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
    return '';
  } catch {
    return '';
  }
}

export function buildTelHref(phone: string): string {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
}

export function buildWhatsappHref(phone: string, message?: string): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) {
    digits = `2${digits}`;
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  const base = `https://wa.me/${digits}`;
  const msg = String(message || '').trim();
  return msg ? `${base}?text=${encodeURIComponent(msg)}` : base;
}

const VALID_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const VALID_PLATFORMS = new Set<FooterSocialPlatform>([
  'facebook',
  'instagram',
  'tiktok',
  'youtube',
  'x',
  'snapchat',
  'telegram',
  'whatsapp',
  'linkedin',
  'website',
]);
const VALID_DAYS: FooterDayHours['day'][] = [
  'saturday',
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
];
const DAY_INDEX_TO_KEY: Record<number, FooterDayHours['day']> = {
  0: 'sunday',
  1: 'monday',
  2: 'tuesday',
  3: 'wednesday',
  4: 'thursday',
  5: 'friday',
  6: 'saturday',
};

export function sanitizeFooterConfig(raw: unknown, seed?: FooterFallbackSeed): FooterConfig {
  const fallback = createDefaultFooterConfig(seed);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const src = raw as Record<string, unknown>;
  const str = (v: unknown, max: number, dflt = '') =>
    typeof v === 'string' ? v.trim().slice(0, max) : dflt;

  // Section order: deduplicate valid keys and append any missing keys
  const order: FooterSectionKey[] = [];
  if (Array.isArray(src.sectionOrder)) {
    for (const k of src.sectionOrder) {
      if (
        typeof k === 'string' &&
        DEFAULT_FOOTER_SECTION_ORDER.includes(k as FooterSectionKey) &&
        !order.includes(k as FooterSectionKey)
      ) {
        order.push(k as FooterSectionKey);
      }
    }
  }
  for (const k of DEFAULT_FOOTER_SECTION_ORDER) {
    if (!order.includes(k)) order.push(k);
  }

  // Visible sections
  const rawVis =
    src.visibleSections && typeof src.visibleSections === 'object'
      ? (src.visibleSections as Record<string, unknown>)
      : {};
  const visibleSections: Record<FooterSectionKey, boolean> = {
    about: rawVis.about !== undefined ? Boolean(rawVis.about) : fallback.visibleSections.about,
    contact: rawVis.contact !== undefined ? Boolean(rawVis.contact) : fallback.visibleSections.contact,
    address: rawVis.address !== undefined ? Boolean(rawVis.address) : fallback.visibleSections.address,
    social: rawVis.social !== undefined ? Boolean(rawVis.social) : fallback.visibleSections.social,
    hours: rawVis.hours !== undefined ? Boolean(rawVis.hours) : fallback.visibleSections.hours,
    links: rawVis.links !== undefined ? Boolean(rawVis.links) : fallback.visibleSections.links,
  };

  // Social links
  const socialLinks: FooterSocialLink[] = Array.isArray(src.socialLinks)
    ? src.socialLinks
        .slice(0, 16)
        .map((item, idx) => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const rawPlat = String(obj.platform || 'website').toLowerCase() as FooterSocialPlatform;
          const platform: FooterSocialPlatform = VALID_PLATFORMS.has(rawPlat) ? rawPlat : 'website';
          return {
            id: str(obj.id, 64, `social-${idx + 1}`),
            platform,
            label: str(obj.label, 60, FOOTER_SOCIAL_PLATFORM_LABELS[platform]),
            url: sanitizeFooterUrl(obj.url),
            enabled: Boolean(obj.enabled),
          };
        })
    : fallback.socialLinks;

  // Working hours (strictly 7 days in Saturday..Friday order)
  const incomingHours = new Map<FooterDayHours['day'], Record<string, unknown>>();
  if (Array.isArray(src.hours)) {
    for (const h of src.hours) {
      if (h && typeof h === 'object') {
        const obj = h as Record<string, unknown>;
        const dk = String(obj.day || '').trim() as FooterDayHours['day'];
        if (VALID_DAYS.includes(dk)) incomingHours.set(dk, obj);
      }
    }
  }
  const hours: FooterDayHours[] = DEFAULT_FOOTER_HOURS.map((def) => {
    const obj = incomingHours.get(def.day);
    if (!obj) return { ...def };
    const open = typeof obj.open === 'string' && VALID_TIME_RE.test(obj.open.trim()) ? obj.open.trim() : def.open;
    const close =
      typeof obj.close === 'string' && VALID_TIME_RE.test(obj.close.trim()) ? obj.close.trim() : def.close;
    return {
      day: def.day,
      label: str(obj.label, 24, def.label),
      closed: Boolean(obj.closed),
      open,
      close,
    };
  });

  // Important links
  const importantLinks: FooterImportantLink[] = Array.isArray(src.importantLinks)
    ? src.importantLinks
        .slice(0, 12)
        .map((item, idx) => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const id = str(obj.id, 64, `link-${idx + 1}`);
          const to = sanitizeFooterUrl(obj.to) || '/privacy';
          const rawContent =
            typeof obj.content === 'string'
              ? obj.content.replace(/\r\n/g, '\n').trim().slice(0, 4000)
              : id in DEFAULT_FOOTER_LINK_CONTENTS
                ? DEFAULT_FOOTER_LINK_CONTENTS[id as keyof typeof DEFAULT_FOOTER_LINK_CONTENTS]
                : '';
          return {
            id,
            label: str(obj.label, 80, 'رابط'),
            to,
            enabled: obj.enabled !== false,
            ...(rawContent ? { content: rawContent } : {}),
          };
        })
    : fallback.importantLinks;

  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : true,
    aboutTitle: str(src.aboutTitle, 60, fallback.aboutTitle),
    aboutText: str(src.aboutText, 600, fallback.aboutText),
    showContactTitle: str(src.showContactTitle, 60, fallback.showContactTitle),
    showPhone: src.showPhone !== undefined ? Boolean(src.showPhone) : fallback.showPhone,
    phone: str(src.phone, 40, fallback.phone),
    showWhatsapp: src.showWhatsapp !== undefined ? Boolean(src.showWhatsapp) : fallback.showWhatsapp,
    whatsapp: str(src.whatsapp, 40, fallback.whatsapp),
    whatsappMessage: str(src.whatsappMessage, 300, fallback.whatsappMessage),
    addressTitle: str(src.addressTitle, 60, fallback.addressTitle),
    showAddress: src.showAddress !== undefined ? Boolean(src.showAddress) : fallback.showAddress,
    address: str(src.address, 400, ''),
    showMapsLink: src.showMapsLink !== undefined ? Boolean(src.showMapsLink) : fallback.showMapsLink,
    mapsUrl: sanitizeFooterUrl(src.mapsUrl),
    socialTitle: str(src.socialTitle, 60, fallback.socialTitle),
    socialLinks,
    hoursTitle: str(src.hoursTitle, 60, fallback.hoursTitle),
    showLiveStatus: src.showLiveStatus !== undefined ? Boolean(src.showLiveStatus) : true,
    timezone: str(src.timezone, 64, 'Africa/Cairo') || 'Africa/Cairo',
    hours,
    linksTitle: str(src.linksTitle, 60, fallback.linksTitle),
    importantLinks,
    copyrightText: str(src.copyrightText, 240, fallback.copyrightText),
    bottomNote: str(src.bottomNote, 300, fallback.bottomNote),
    sectionOrder: order,
    visibleSections,
  };
}

export function resolveFooterConfig(
  raw: unknown,
  seed?: FooterFallbackSeed,
): FooterConfig {
  return sanitizeFooterConfig(raw, seed);
}

export function formatTimeArabic12h(hhmm: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return hhmm;
  const h24 = Number(m[1]);
  const min = m[2];
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${min} ${isPm ? 'م' : 'ص'}`;
}

export function getStoreOpenStatus(
  config: Pick<FooterConfig, 'hours' | 'timezone'>,
  now: Date = new Date(),
): { isOpen: boolean; label: string; detail: string } {
  const tz = config.timezone || 'Africa/Cairo';
  let weekdayNum = now.getDay();
  let currentMinutes = now.getHours() * 60 + now.getMinutes();

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const wd = parts.find((p) => p.type === 'weekday')?.value || '';
    const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? now.getHours());
    const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? now.getMinutes());
    const mapWd: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    if (wd in mapWd) weekdayNum = mapWd[wd];
    currentMinutes = (hh === 24 ? 0 : hh) * 60 + mm;
  } catch {
    // Fallback to browser/server local time if timezone string unsupported
  }

  const todayKey = DAY_INDEX_TO_KEY[weekdayNum];
  const today = config.hours.find((h) => h.day === todayKey);
  if (!today || today.closed) {
    return { isOpen: false, label: 'مغلق الآن', detail: 'اليوم إجازة' };
  }

  const parseMin = (t: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(t);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const openMin = parseMin(today.open);
  const closeMin = parseMin(today.close);
  if (openMin === null || closeMin === null) {
    return { isOpen: false, label: 'غير محدد', detail: '' };
  }

  // Support normal daytime ranges and overnight ranges (e.g. 14:00 -> 02:00)
  const isOpen =
    closeMin > openMin
      ? currentMinutes >= openMin && currentMinutes < closeMin
      : closeMin < openMin
        ? currentMinutes >= openMin || currentMinutes < closeMin
        : false;

  if (isOpen) {
    return {
      isOpen: true,
      label: 'مفتوح الآن',
      detail: `حتى ${formatTimeArabic12h(today.close)}`,
    };
  }
  return {
    isOpen: false,
    label: 'مغلق الآن',
    detail:
      currentMinutes < openMin
        ? `يفتح ${formatTimeArabic12h(today.open)}`
        : `يفتح غدًا إن شاء الله`,
  };
}

export function formatFooterCopyright(template: string, storeName: string): string {
  const year = String(new Date().getFullYear());
  const cleanName = String(storeName || 'New Tech').trim() || 'New Tech';
  const base = String(template || '© {year} {storeName} — جميع الحقوق محفوظة').trim();
  const withVars = base.replace(/\{year\}/g, year).replace(/\{storeName\}/g, cleanName);
  // Guarantee current year appears even if custom template omitted {year}
  if (!/\b20\d{2}\b/.test(withVars)) {
    return `© ${year} ${withVars}`;
  }
  return withVars;
}
