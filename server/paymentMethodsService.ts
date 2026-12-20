import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  APPWRITE_SERVER_CONFIG,
  createAppwriteServerServices,
  isAppwriteServerConfigured,
} from './appwriteAdmin';
import { APPWRITE_COLLECTIONS } from '../shared/appwriteSchema';

export interface StoredPaymentMethod {
  key: string;
  label: string;
  hint: string;
  details: string;
  logo: string;
  paymentUrl: string;
  checkoutUrl: string;
  returnUrl: string;
  passOrderParams: boolean;
  proof: boolean;
  enabled: boolean;
  order: number;
}

export type PaymentMethodsSource = 'appwrite' | 'disk-cache' | 'catalog-fallback' | 'empty';

export interface PaymentMethodsSnapshot {
  paymentMethods: StoredPaymentMethod[];
  updatedAt: string;
  version: number;
  etag: string;
  source: PaymentMethodsSource;
  stale: boolean;
  fetchedAt: number;
  expiresAt: number;
}

export interface PaymentMethodsServiceDeps {
  isConfigured?: () => boolean;
  readFromAppwrite?: () => Promise<{ paymentMethods: unknown[]; updatedAt?: string } | null>;
  writeToAppwrite?: (paymentMethods: StoredPaymentMethod[], updatedAt: string) => Promise<void>;
  onPersistPublicCatalog?: (paymentMethods: StoredPaymentMethod[], updatedAt: string) => void;
  cacheFilePath?: string;
  fallbackCatalogPath?: string;
  ttlMs?: number;
  errorBackoffMs?: number;
  now?: () => number;
}

const DEFAULT_TTL_MS = Math.max(
  30_000,
  Number(process.env.PAYMENT_METHODS_CACHE_TTL_MS) || 10 * 60 * 1000, // 10 minutes
);
const DEFAULT_ERROR_BACKOFF_MS = 60 * 1000; // 60 seconds retry backoff on Appwrite error
const MAX_PAYMENT_METHODS_JSON_BYTES = 49_000; // Appwrite store_settings.paymentMethodsJson attribute max size is 50000

const DEFAULT_LOGOS: Record<string, string> = {
  instapay: '/assets/aistudio/1797762180968_bfa9556b.jpg',
  fawry: '/assets/aistudio/1797762182097_d2a5e6c9.jpg',
  vodafone_cash: '/assets/aistudio/1797762183629_f216a986.jpg',
  vodafone: '/assets/aistudio/1797762183629_f216a986.jpg',
  cod: '/store-images/payments/cod.svg',
  transfer: '/assets/aistudio/1797762180968_bfa9556b.jpg',
};

function cleanStr(raw: unknown, maxLen: number): string {
  return String(raw ?? '').trim().slice(0, maxLen);
}

export function sanitizeExternalPaymentUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val || val.startsWith('//')) return '';
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname) return '';
    return parsed.toString().slice(0, 600);
  } catch {
    return '';
  }
}

export function sanitizePaymentLogoUrl(raw: unknown, fallbackKey = ''): string {
  const val = String(raw || '').trim();
  if (val) {
    if ((val.startsWith('/store-images/') || val.startsWith('/assets/aistudio/')) && !val.includes('..')) {
      return val.slice(0, 260);
    }
    const ext = sanitizeExternalPaymentUrl(val);
    if (ext) return ext;
  }
  return DEFAULT_LOGOS[fallbackKey.toLowerCase().trim()] || '';
}

export function sanitizePaymentMethodsList(rawList: unknown): StoredPaymentMethod[] {
  if (!Array.isArray(rawList)) return [];
  const seenKeys = new Set<string>();
  const out: StoredPaymentMethod[] = [];
  for (let i = 0; i < rawList.length && i < 20; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const src = item as Record<string, unknown>;
    const rawKey = String(src.key || `pay-${i + 1}`)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 40);
    if (!rawKey || seenKeys.has(rawKey)) continue;
    seenKeys.add(rawKey);
    const label = cleanStr(src.label, 80);
    if (!label) continue;
    const paymentUrl = sanitizeExternalPaymentUrl(src.paymentUrl);
    const checkoutUrl = sanitizeExternalPaymentUrl(src.checkoutUrl);
    const returnUrl = sanitizeExternalPaymentUrl(src.returnUrl);
    const details = cleanStr(src.details, 1000);
    const isCod = rawKey === 'cod';
    const hasValidLink = Boolean(paymentUrl || checkoutUrl);
    const hasManualDetails = Boolean(details);
    const enabled = isCod ? Boolean(src.enabled) : Boolean(src.enabled) && (hasValidLink || hasManualDetails);
    const orderNum = Number(src.order);
    out.push({
      key: rawKey,
      label,
      hint: cleanStr(src.hint, 160),
      details,
      logo: sanitizePaymentLogoUrl(src.logo, rawKey),
      paymentUrl,
      checkoutUrl,
      returnUrl,
      passOrderParams: Boolean(src.passOrderParams),
      proof: isCod ? false : Boolean(src.proof),
      enabled,
      order: Number.isFinite(orderNum) && orderNum >= 0 ? Math.round(orderNum) : i + 1,
    });
  }
  return out.sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999));
}

export function computePaymentMethodsEtag(
  paymentMethods: StoredPaymentMethod[],
  version: number,
): string {
  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ v: version, paymentMethods }))
    .digest('hex')
    .slice(0, 20);
  return `"pm-${version}-${hash}"`;
}

function writeFileAtomic(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

function hasExtendedFields(list: unknown[]): boolean {
  return list.some(
    (m) =>
      m &&
      typeof m === 'object' &&
      ('logo' in (m as Record<string, unknown>) ||
        'paymentUrl' in (m as Record<string, unknown>) ||
        'checkoutUrl' in (m as Record<string, unknown>) ||
        'order' in (m as Record<string, unknown>)),
  );
}

function parsePaymentMethodsJson(raw: unknown): unknown[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function createPaymentMethodsService(deps: PaymentMethodsServiceDeps = {}) {
  const rootDir = process.cwd();
  const cacheFilePath = deps.cacheFilePath || path.join(rootDir, 'data', 'payment-methods-cache.json');
  const fallbackCatalogPath =
    deps.fallbackCatalogPath || path.join(rootDir, 'public', 'catalog-fallback.json');
  const ttlMs = deps.ttlMs ?? DEFAULT_TTL_MS;
  const errorBackoffMs = deps.errorBackoffMs ?? DEFAULT_ERROR_BACKOFF_MS;
  const nowFn = deps.now || (() => Date.now());
  const isConfigured = deps.isConfigured || isAppwriteServerConfigured;

  const defaultReadFromAppwrite = async (): Promise<{
    paymentMethods: unknown[];
    updatedAt?: string;
  } | null> => {
    const { databases } = createAppwriteServerServices();
    const doc = (await databases.getDocument(
      APPWRITE_SERVER_CONFIG.databaseId,
      APPWRITE_COLLECTIONS.settings,
      'main',
    )) as unknown as Record<string, unknown>;
    if (!doc) return null;
    return {
      paymentMethods: parsePaymentMethodsJson(doc.paymentMethodsJson),
      updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : undefined,
    };
  };

  const defaultWriteToAppwrite = async (
    paymentMethods: StoredPaymentMethod[],
    updatedAt: string,
  ): Promise<void> => {
    const json = JSON.stringify(paymentMethods);
    if (Buffer.byteLength(json, 'utf8') > MAX_PAYMENT_METHODS_JSON_BYTES) {
      throw new Error('حجم بيانات طرق الدفع يتجاوز الحد المسموح به في Appwrite (50 كيلوبايت)');
    }
    const { databases } = createAppwriteServerServices();
    await databases.updateDocument(
      APPWRITE_SERVER_CONFIG.databaseId,
      APPWRITE_COLLECTIONS.settings,
      'main',
      {
        paymentMethodsJson: json,
        updatedAt: updatedAt.slice(0, 64),
      },
    );
  };

  const readFromAppwrite = deps.readFromAppwrite || defaultReadFromAppwrite;
  const writeToAppwrite = deps.writeToAppwrite || defaultWriteToAppwrite;

  let memorySnapshot: PaymentMethodsSnapshot | null = null;
  let inFlightRefresh: Promise<PaymentMethodsSnapshot> | null = null;
  let appwriteReadCount = 0;

  const persistDiskCache = (snap: PaymentMethodsSnapshot): void => {
    try {
      const payload = {
        paymentMethods: snap.paymentMethods,
        updatedAt: snap.updatedAt,
        version: snap.version,
        source: snap.source,
        savedAt: new Date(nowFn()).toISOString(),
      };
      writeFileAtomic(cacheFilePath, JSON.stringify(payload, null, 2));
    } catch {
      // Do not break API serving if disk write fails
    }
  };

  const loadInitialSnapshotFromDisk = (): PaymentMethodsSnapshot => {
    const now = nowFn();
    // 1. Try dedicated durable disk cache first (survives server restarts!)
    try {
      if (fs.existsSync(cacheFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(cacheFilePath, 'utf8')) as {
          paymentMethods?: unknown[];
          updatedAt?: string;
          version?: number;
          source?: PaymentMethodsSource;
        };
        const list = sanitizePaymentMethodsList(parsed.paymentMethods);
        if (list.length > 0) {
          const version = Math.max(1, Number(parsed.version) || 1);
          return {
            paymentMethods: list,
            updatedAt: String(parsed.updatedAt || new Date(now).toISOString()),
            version,
            etag: computePaymentMethodsEtag(list, version),
            source: parsed.source === 'appwrite' ? 'appwrite' : 'disk-cache',
            stale: false,
            fetchedAt: 0, // Expired so first request refreshes once from Appwrite when configured
            expiresAt: 0,
          };
        }
      }
    } catch {
      // ignore corrupted cache file and fall through
    }

    // 2. Fall back to existing public/catalog-fallback.json (preserves current links, numbers & logos!)
    try {
      if (fs.existsSync(fallbackCatalogPath)) {
        const parsed = JSON.parse(fs.readFileSync(fallbackCatalogPath, 'utf8')) as {
          exportedAt?: string;
          settings?: { paymentMethods?: unknown[]; updatedAt?: string };
        };
        const list = sanitizePaymentMethodsList(parsed.settings?.paymentMethods);
        if (list.length > 0) {
          const version = 1;
          return {
            paymentMethods: list,
            updatedAt: String(parsed.settings?.updatedAt || parsed.exportedAt || new Date(now).toISOString()),
            version,
            etag: computePaymentMethodsEtag(list, version),
            source: 'catalog-fallback',
            stale: false,
            fetchedAt: 0,
            expiresAt: 0,
          };
        }
      }
    } catch {
      // ignore
    }

    return {
      paymentMethods: [],
      updatedAt: new Date(now).toISOString(),
      version: 1,
      etag: computePaymentMethodsEtag([], 1),
      source: 'empty',
      stale: false,
      fetchedAt: 0,
      expiresAt: 0,
    };
  };

  const ensureLoaded = (): PaymentMethodsSnapshot => {
    if (!memorySnapshot) {
      memorySnapshot = loadInitialSnapshotFromDisk();
    }
    return memorySnapshot;
  };

  const commitSnapshot = (
    methods: StoredPaymentMethod[],
    updatedAt: string,
    source: PaymentMethodsSource,
    persistPublic = false,
  ): PaymentMethodsSnapshot => {
    const prev = ensureLoaded();
    const now = nowFn();
    const contentChanged =
      JSON.stringify(prev.paymentMethods) !== JSON.stringify(methods) || prev.source !== source;
    const nextVersion = contentChanged ? prev.version + 1 : prev.version;
    const snap: PaymentMethodsSnapshot = {
      paymentMethods: methods,
      updatedAt,
      version: nextVersion,
      etag: computePaymentMethodsEtag(methods, nextVersion),
      source,
      stale: false,
      fetchedAt: now,
      expiresAt: now + ttlMs,
    };
    memorySnapshot = snap;
    persistDiskCache(snap);
    if (persistPublic && deps.onPersistPublicCatalog) {
      try {
        deps.onPersistPublicCatalog(methods, updatedAt);
      } catch {
        // ignore mirror failure after primary cache update
      }
    }
    return snap;
  };

  /**
   * Returns cached payment methods.
   * When TTL expires, executes EXACTLY ONE single-flight read from Appwrite
   * shared across all concurrent callers.
   * Preserves last-known-good snapshot if Appwrite is temporarily unreachable.
   */
  const getCached = async (opts?: { forceRefresh?: boolean }): Promise<PaymentMethodsSnapshot> => {
    const current = ensureLoaded();
    const now = nowFn();

    if (!opts?.forceRefresh && current.expiresAt > now) {
      return current;
    }

    if (!isConfigured()) {
      // Server has no APPWRITE_API_KEY configured — serve last-known-good local snapshot without failing
      const next: PaymentMethodsSnapshot = {
        ...current,
        expiresAt: now + errorBackoffMs,
      };
      memorySnapshot = next;
      return next;
    }

    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    inFlightRefresh = (async () => {
      try {
        appwriteReadCount += 1;
        const remote = await readFromAppwrite();
        if (remote && Array.isArray(remote.paymentMethods) && remote.paymentMethods.length > 0) {
          // Compatibility safeguard: if Appwrite still holds legacy bare records (no logo/URL/order),
          // keep our verified local enriched records intact so zero links/logos are lost!
          if (!hasExtendedFields(remote.paymentMethods) && current.paymentMethods.length > 0 && hasExtendedFields(current.paymentMethods)) {
            const backoffSnap: PaymentMethodsSnapshot = {
              ...current,
              stale: false,
              fetchedAt: nowFn(),
              expiresAt: nowFn() + ttlMs,
            };
            memorySnapshot = backoffSnap;
            return backoffSnap;
          }
          const cleanRemote = sanitizePaymentMethodsList(remote.paymentMethods);
          if (cleanRemote.length > 0) {
            return commitSnapshot(
              cleanRemote,
              remote.updatedAt || new Date(nowFn()).toISOString(),
              'appwrite',
              false,
            );
          }
        }
        // Empty Appwrite paymentMethodsJson: preserve last-known-good snapshot
        const fallbackSnap: PaymentMethodsSnapshot = {
          ...current,
          stale: current.paymentMethods.length === 0,
          fetchedAt: nowFn(),
          expiresAt: nowFn() + ttlMs,
        };
        memorySnapshot = fallbackSnap;
        return fallbackSnap;
      } catch {
        // Temporary Appwrite outage/quota: preserve last valid snapshot + short backoff
        const staleSnap: PaymentMethodsSnapshot = {
          ...current,
          stale: true,
          expiresAt: nowFn() + errorBackoffMs,
        };
        memorySnapshot = staleSnap;
        return staleSnap;
      } finally {
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  };

  /**
   * Saves validated payment methods to Appwrite store_settings/main.paymentMethodsJson FIRST.
   * Only after Appwrite succeeds does it immediately refresh memory cache, disk cache, ETag, and public mirror.
   */
  const saveAndRefreshCache = async (rawList: unknown): Promise<PaymentMethodsSnapshot> => {
    if (!Array.isArray(rawList)) {
      throw Object.assign(new Error('قائمة طرق الدفع غير صالحة'), { statusCode: 400 });
    }
    const cleanMethods = sanitizePaymentMethodsList(rawList);
    if (cleanMethods.length === 0) {
      throw Object.assign(new Error('يجب وجود وسيلة دفع واحدة صالحة على الأقل'), { statusCode: 400 });
    }
    const jsonSize = Buffer.byteLength(JSON.stringify(cleanMethods), 'utf8');
    if (jsonSize > MAX_PAYMENT_METHODS_JSON_BYTES) {
      throw Object.assign(
        new Error('حجم بيانات طرق الدفع يتجاوز الحد المسموح به في Appwrite (50 كيلوبايت)'),
        { statusCode: 400 },
      );
    }

    if (!isConfigured()) {
      throw Object.assign(
        new Error('إعدادات Appwrite Server غير مكتملة (APPWRITE_PROJECT_ID و APPWRITE_API_KEY مطلوبة للحفظ المباشر من السيرفر).'),
        { statusCode: 503, code: 'APPWRITE_SERVER_NOT_CONFIGURED' },
      );
    }

    const updatedAt = new Date(nowFn()).toISOString();
    try {
      await writeToAppwrite(cleanMethods, updatedAt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر حفظ طرق الدفع في Appwrite';
      throw Object.assign(new Error(`تعذّر حفظ طرق الدفع في Appwrite: ${msg}`), { statusCode: 502 });
    }

    return commitSnapshot(cleanMethods, updatedAt, 'appwrite', true);
  };

  /**
   * Immediately updates memory cache, disk cache, ETag, and public mirror after an authenticated
   * Admin client has saved store_settings/main.paymentMethodsJson directly through Appwrite SDK
   * (used when APPWRITE_API_KEY is not configured on the Node server).
   */
  const syncCacheAfterClientSave = (rawList: unknown): PaymentMethodsSnapshot => {
    if (!Array.isArray(rawList)) {
      throw Object.assign(new Error('قائمة طرق الدفع غير صالحة'), { statusCode: 400 });
    }
    const cleanMethods = sanitizePaymentMethodsList(rawList);
    if (cleanMethods.length === 0) {
      throw Object.assign(new Error('يجب وجود وسيلة دفع واحدة صالحة على الأقل'), { statusCode: 400 });
    }
    const jsonSize = Buffer.byteLength(JSON.stringify(cleanMethods), 'utf8');
    if (jsonSize > MAX_PAYMENT_METHODS_JSON_BYTES) {
      throw Object.assign(
        new Error('حجم بيانات طرق الدفع يتجاوز الحد المسموح به في Appwrite (50 كيلوبايت)'),
        { statusCode: 400 },
      );
    }
    const updatedAt = new Date(nowFn()).toISOString();
    return commitSnapshot(cleanMethods, updatedAt, 'appwrite', true);
  };

  const getPublicPayload = (snap: PaymentMethodsSnapshot) => ({
    paymentMethods: snap.paymentMethods,
    updatedAt: snap.updatedAt,
    version: snap.version,
    stale: snap.stale,
  });

  const getAdminMeta = () => {
    const snap = ensureLoaded();
    return {
      ...getPublicPayload(snap),
      source: snap.source,
      expiresAt: snap.expiresAt ? new Date(snap.expiresAt).toISOString() : null,
      cacheTtlSeconds: Math.round(ttlMs / 1000),
      appwriteConfigured: isConfigured(),
      appwriteReadCount,
    };
  };

  return {
    getCached,
    saveAndRefreshCache,
    syncCacheAfterClientSave,
    getPublicPayload,
    getAdminMeta,
    sanitizePaymentMethodsList,
  };
}
