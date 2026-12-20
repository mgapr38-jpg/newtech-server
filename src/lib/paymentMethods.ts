import type { PaymentMethod } from '../types';

export const DEFAULT_PAYMENT_LOGOS: Record<string, string> = {
  instapay: '/assets/aistudio/1797762180968_bfa9556b.jpg',
  fawry: '/assets/aistudio/1797762182097_d2a5e6c9.jpg',
  vodafone_cash: '/assets/aistudio/1797762183629_f216a986.jpg',
  vodafone: '/assets/aistudio/1797762183629_f216a986.jpg',
  cod: '/store-images/payments/cod.svg',
  transfer: '/assets/aistudio/1797762180968_bfa9556b.jpg',
};

export const PAYMENT_LOGO_PRESETS = [
  { key: 'instapay', label: 'InstaPay', url: '/assets/aistudio/1797762180968_bfa9556b.jpg' },
  { key: 'fawry', label: 'Fawry', url: '/assets/aistudio/1797762182097_d2a5e6c9.jpg' },
  { key: 'vodafone_cash', label: 'Vodafone Cash', url: '/assets/aistudio/1797762183629_f216a986.jpg' },
  { key: 'cod', label: 'الدفع عند الاستلام', url: '/store-images/payments/cod.svg' },
];

export const PENDING_PAYMENT_STORAGE_KEY = 'newtech_pending_payment_v1';

export interface PendingPaymentSnapshot {
  orderNo: string;
  total: number;
  currency: string;
  paymentKey: string;
  paymentLabel: string;
  redirectUrl: string;
  savedAt: string;
  status: 'pending';
  paymentVerified: false;
}

/**
 * Validates external payment/checkout/return URLs strictly.
 * Allows only explicit http: or https: URLs with a valid hostname.
 * Blocks javascript:, data:, vbscript:, file:, and protocol-relative // URLs.
 */
export function sanitizeExternalPaymentUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('//')) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (!parsed.hostname) return '';
    return parsed.toString().slice(0, 600);
  } catch {
    return '';
  }
}

/**
 * Validates local logo image path or safe https image URL.
 */
export function sanitizePaymentLogo(raw: unknown, fallbackKey = ''): string {
  const val = String(raw || '').trim();
  if (val) {
    if ((val.startsWith('/store-images/') || val.startsWith('/assets/aistudio/')) && !val.includes('..')) {
      return val.slice(0, 260);
    }
    const ext = sanitizeExternalPaymentUrl(val);
    if (ext) return ext;
  }
  return DEFAULT_PAYMENT_LOGOS[fallbackKey.toLowerCase().trim()] || '';
}

export function isCodPaymentMethod(method: Pick<PaymentMethod, 'key'>): boolean {
  return String(method.key || '').toLowerCase().trim() === 'cod';
}

export function getMethodTargetUrl(method: Pick<PaymentMethod, 'paymentUrl' | 'checkoutUrl'>): string {
  return sanitizeExternalPaymentUrl(method.paymentUrl) || sanitizeExternalPaymentUrl(method.checkoutUrl);
}

export function hasManualPaymentDetails(method: Pick<PaymentMethod, 'details'>): boolean {
  return Boolean(String(method.details || '').trim());
}

/**
 * Strict activation rule:
 * - COD is usable whenever enabled.
 * - Direct-link methods are usable when they have a valid https/http paymentUrl or checkoutUrl.
 * - Manual wallet/MyFawry methods are usable when they have real transfer details (e.g. wallet number)
 *   so no fake payment links are ever invented.
 */
export function isPaymentMethodReady(method: PaymentMethod): boolean {
  if (!method.enabled || !String(method.label || '').trim()) return false;
  if (isCodPaymentMethod(method)) return true;
  return Boolean(getMethodTargetUrl(method) || hasManualPaymentDetails(method));
}

export function sortPaymentMethods(list: PaymentMethod[]): PaymentMethod[] {
  return [...list]
    .map((m, idx) => ({
      ...m,
      proof: isCodPaymentMethod(m) ? false : Boolean(m.proof),
      logo: sanitizePaymentLogo(m.logo, m.key),
      order: typeof m.order === 'number' && Number.isFinite(m.order) ? m.order : idx + 1,
    }))
    .sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999));
}

export function stripExtendedPaymentFieldsForCloud(list: PaymentMethod[]): PaymentMethod[] {
  return list.map((m) => ({
    key: String(m.key || '').trim().slice(0, 40),
    label: String(m.label || '').trim().slice(0, 80),
    hint: String(m.hint || '').trim().slice(0, 160),
    details: String(m.details || '').slice(0, 1000),
    proof: isCodPaymentMethod(m) ? false : Boolean(m.proof),
    enabled: Boolean(m.enabled),
  }));
}

/**
 * Builds the safe customer payment link with NO secrets or customer PII.
 * Passes only orderNo, amount, and optional return_url when passOrderParams is enabled.
 */
export function buildPaymentRedirectUrl(
  method: PaymentMethod,
  order: { orderNo: string; total: number },
  currentOrigin?: string,
): string {
  const base = getMethodTargetUrl(method);
  if (!base) return '';
  if (!method.passOrderParams) {
    return base;
  }
  try {
    const parsed = new URL(base);
    const cleanOrderNo = String(order.orderNo || '').trim().toUpperCase().slice(0, 40);
    const cleanAmount = Math.max(0, Number(order.total) || 0).toFixed(2);
    if (cleanOrderNo) parsed.searchParams.set('orderNo', cleanOrderNo);
    if (Number(cleanAmount) > 0) parsed.searchParams.set('amount', cleanAmount);

    const customReturn = sanitizeExternalPaymentUrl(method.returnUrl);
    if (customReturn) {
      parsed.searchParams.set('return_url', customReturn);
    } else if (currentOrigin) {
      const autoReturn = sanitizeExternalPaymentUrl(
        `${currentOrigin.replace(/\/+$/, '')}/checkout?payment_return=1&order=${encodeURIComponent(cleanOrderNo)}`,
      );
      if (autoReturn) {
        parsed.searchParams.set('return_url', autoReturn);
      }
    }
    return parsed.toString();
  } catch {
    return base;
  }
}

export function getSuggestedReturnUrl(origin: string, orderNoPlaceholder = ''): string {
  const base = `${origin.replace(/\/+$/, '')}/checkout?payment_return=1`;
  return orderNoPlaceholder ? `${base}&order=${encodeURIComponent(orderNoPlaceholder)}` : base;
}

export function savePendingPaymentSnapshot(snapshot: PendingPaymentSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PENDING_PAYMENT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
}

export function readPendingPaymentSnapshot(): PendingPaymentSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PENDING_PAYMENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPaymentSnapshot>;
    if (!parsed || !parsed.orderNo) return null;
    return {
      orderNo: String(parsed.orderNo).trim(),
      total: Number(parsed.total) || 0,
      currency: String(parsed.currency || 'ج.م'),
      paymentKey: String(parsed.paymentKey || ''),
      paymentLabel: String(parsed.paymentLabel || ''),
      redirectUrl: sanitizeExternalPaymentUrl(parsed.redirectUrl),
      savedAt: String(parsed.savedAt || ''),
      status: 'pending',
      paymentVerified: false,
    };
  } catch {
    return null;
  }
}

export function clearPendingPaymentSnapshot(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(PENDING_PAYMENT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// --- Client-side Cache for Public GET /api/payment-methods (ETag / 304 + Last-known-good fallback) ---
const CLIENT_PAYMENT_METHODS_CACHE_KEY = 'newtech_payment_methods_cache_v1';

export interface ClientPaymentMethodsCache {
  paymentMethods: PaymentMethod[];
  etag: string;
  updatedAt: string;
  version: number;
  fetchedAt: number;
}

let memoryClientPaymentCache: ClientPaymentMethodsCache | null = null;
let inFlightClientFetch: Promise<PaymentMethod[] | null> | null = null;

export function readClientPaymentMethodsCache(): ClientPaymentMethodsCache | null {
  if (memoryClientPaymentCache) return memoryClientPaymentCache;
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CLIENT_PAYMENT_METHODS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientPaymentMethodsCache>;
    if (!parsed || !Array.isArray(parsed.paymentMethods)) return null;
    const snap: ClientPaymentMethodsCache = {
      paymentMethods: parsed.paymentMethods,
      etag: String(parsed.etag || ''),
      updatedAt: String(parsed.updatedAt || ''),
      version: Number(parsed.version) || 1,
      fetchedAt: Number(parsed.fetchedAt) || 0,
    };
    memoryClientPaymentCache = snap;
    return snap;
  } catch {
    return null;
  }
}

export function writeClientPaymentMethodsCache(
  paymentMethods: PaymentMethod[],
  meta?: { etag?: string; updatedAt?: string; version?: number },
): ClientPaymentMethodsCache {
  const prev = readClientPaymentMethodsCache();
  const snap: ClientPaymentMethodsCache = {
    paymentMethods,
    etag: meta?.etag ?? prev?.etag ?? '',
    updatedAt: meta?.updatedAt ?? new Date().toISOString(),
    version: meta?.version ?? ((prev?.version || 1) + 1),
    fetchedAt: Date.now(),
  };
  memoryClientPaymentCache = snap;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CLIENT_PAYMENT_METHODS_CACHE_KEY, JSON.stringify(snap));
    }
  } catch {
    // ignore storage quota errors
  }
  return snap;
}

/**
 * Fetches public payment methods strictly from our cached Server API (/api/payment-methods).
 * Uses ETag / If-None-Match (304 Not Modified) and single-flight coalescing so Checkout
 * never triggers repeated direct Appwrite reads.
 */
export async function fetchCachedPublicPaymentMethods(opts?: {
  force?: boolean;
  minIntervalMs?: number;
}): Promise<PaymentMethod[] | null> {
  const minIntervalMs = opts?.minIntervalMs ?? 15_000;
  const cached = readClientPaymentMethodsCache();
  if (!opts?.force && cached && cached.paymentMethods.length > 0 && Date.now() - cached.fetchedAt < minIntervalMs) {
    return cached.paymentMethods;
  }

  if (inFlightClientFetch) return inFlightClientFetch;

  inFlightClientFetch = (async () => {
    try {
      const headers: Record<string, string> = {};
      if (!opts?.force && cached?.etag) {
        headers['If-None-Match'] = cached.etag;
      }
      const res = await fetch('/api/payment-methods', {
        method: 'GET',
        headers,
      });
      if (res.status === 304 && cached) {
        const refreshed = writeClientPaymentMethodsCache(cached.paymentMethods, {
          etag: res.headers.get('ETag') || cached.etag,
          updatedAt: cached.updatedAt,
          version: cached.version,
        });
        return refreshed.paymentMethods;
      }
      if (!res.ok) {
        return cached?.paymentMethods ?? null;
      }
      const data = (await res.json()) as {
        paymentMethods?: PaymentMethod[];
        updatedAt?: string;
        version?: number;
      };
      if (!Array.isArray(data.paymentMethods)) {
        return cached?.paymentMethods ?? null;
      }
      const next = writeClientPaymentMethodsCache(data.paymentMethods, {
        etag: res.headers.get('ETag') || '',
        updatedAt: data.updatedAt || new Date().toISOString(),
        version: Number(data.version) || 1,
      });
      return next.paymentMethods;
    } catch {
      return cached?.paymentMethods ?? null;
    } finally {
      inFlightClientFetch = null;
    }
  })();

  return inFlightClientFetch;
}
