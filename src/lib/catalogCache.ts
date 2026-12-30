/**
 * Multi-level Catalog Cache Engine for New Tech Storefront & Admin Dashboard.
 *
 * Levels:
 *  - L1: In-memory Map (0ms reads across SPA navigation, zero repeated Appwrite calls)
 *  - L2: IndexedDB (newtech_catalog_idb_v1) for large payloads (products, images, categories, settings)
 *  - L3: LocalStorage compact metadata + backward-compatible keys:
 *        - newtech_catalog_meta_v1 (version, updatedAt, timestamps, invalidation reason)
 *        - newtech_public_catalog_cache_v3 (preserved for instant sync initial paint)
 *        - newtech_local_catalog_backup_v1 (peak backup snapshot preserved)
 *
 * Strategies:
 *  - In-flight request deduplication (prevents duplicate Appwrite reads on mount/nav/focus)
 *  - TTL freshness checks (settings/categories: 15m, products: 10m)
 *  - Stale-While-Revalidate (serves cached copy instantly, refreshes in background when stale)
 *  - Automatic Cache Invalidation via version bumps, BroadcastChannel, and server /api/store/cache-version
 */

import type { Category, Product, StoreSettings } from '../types';

export const CACHE_KEYS = {
  publicCatalog: 'newtech_public_catalog_cache_v3',
  peakBackup: 'newtech_local_catalog_backup_v1',
  meta: 'newtech_catalog_meta_v1',
} as const;

export const IDB_CONFIG = {
  dbName: 'newtech_catalog_idb_v1',
  dbVersion: 1,
  storeName: 'entries',
  catalogKey: 'public_catalog',
  settingsKey: 'store_settings',
  categoriesKey: 'categories',
  productsKey: 'products',
} as const;

export const CACHE_TTL = {
  productsFreshMs: 10 * 60 * 1000,       // 10 min fresh
  categoriesFreshMs: 15 * 60 * 1000,     // 15 min fresh
  settingsFreshMs: 15 * 60 * 1000,       // 15 min fresh
  swrWindowMs: 24 * 60 * 60 * 1000,      // 24 hr stale-while-revalidate window
  versionCheckCooldownMs: 15 * 1000,     // Matches server 15s lightweight version check window
  backgroundRevalidateCooldownMs: 45 * 1000,
} as const;

export type CacheInvalidationReason =
  | 'product-added'
  | 'product-updated'
  | 'product-deleted'
  | 'products-reordered'
  | 'category-updated'
  | 'category-deleted'
  | 'settings-updated'
  | 'backup-restored'
  | 'manual';

export interface CatalogCachePayload {
  ts: number;
  version: number;
  updatedAt: string;
  settings: StoreSettings | null;
  categories: Category[];
  products: Product[];
}

export const CATALOG_CACHE_FORMAT = 2;

export interface CatalogCacheMeta {
  version: number;
  cacheFormat?: number;
  serverVersion?: number;
  etag?: string;
  remoteUpdatedAt?: string;
  ts: number;
  productsTs: number;
  categoriesTs: number;
  settingsTs: number;
  updatedAt: string;
  productsCount: number;
  categoriesCount: number;
  lastReason?: CacheInvalidationReason;
  lastCheckedAt?: number;
}

export type CacheFreshnessState = 'fresh' | 'stale' | 'miss';

export interface CacheEvaluation {
  state: CacheFreshnessState;
  ageMs: number;
  hasProducts: boolean;
  hasCategories: boolean;
  hasSettings: boolean;
  version: number;
}

const SYNC_CHANNEL_NAME = 'newtech_appwrite_sync_v1';

// ---------------------------------------------------------------------------
// L1: In-Memory Cache & In-Flight Request Deduplication
// ---------------------------------------------------------------------------
let l1Catalog: CatalogCachePayload | null = null;
let l1Meta: CatalogCacheMeta | null = null;
let l1LastRevalidateAt = 0;
let l1LastVersionCheckAt = 0;
let inflightCatalogPromise: Promise<unknown> | null = null;
let idbPromise: Promise<IDBDatabase | null> | null = null;

function nowMs(): number {
  return Date.now();
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// L2: IndexedDB Helper (graceful fallback when unavailable)
// ---------------------------------------------------------------------------
function openCatalogDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;

  idbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_CONFIG.dbName, IDB_CONFIG.dbVersion);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_CONFIG.storeName)) {
          db.createObjectStore(IDB_CONFIG.storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return idbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openCatalogDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_CONFIG.storeName, 'readonly');
      const store = tx.objectStore(IDB_CONFIG.storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openCatalogDb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_CONFIG.storeName, 'readwrite');
      const store = tx.objectStore(IDB_CONFIG.storeName);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ---------------------------------------------------------------------------
// L3: LocalStorage Metadata & Backward-Compatible Snapshots
// ---------------------------------------------------------------------------
export function readCatalogMeta(): CatalogCacheMeta | null {
  if (l1Meta) return l1Meta;
  if (typeof localStorage === 'undefined') return null;
  const parsed = safeParseJson<CatalogCacheMeta>(localStorage.getItem(CACHE_KEYS.meta));
  if (parsed && typeof parsed.ts === 'number') {
    l1Meta = parsed;
    return parsed;
  }
  return null;
}

function writeCatalogMeta(meta: CatalogCacheMeta): void {
  l1Meta = meta;
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CACHE_KEYS.meta, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export function readSyncCatalogCache(): CatalogCachePayload | null {
  if (l1Catalog && (l1Catalog.products.length > 0 || l1Catalog.categories.length > 0)) {
    return l1Catalog;
  }
  if (typeof localStorage === 'undefined') return null;
  const parsed = safeParseJson<Partial<CatalogCachePayload>>(
    localStorage.getItem(CACHE_KEYS.publicCatalog),
  );
  if (!parsed) return null;
  const meta = readCatalogMeta();
  const payload: CatalogCachePayload = {
    ts: typeof parsed.ts === 'number' ? parsed.ts : meta?.ts || 0,
    version: typeof parsed.version === 'number' ? parsed.version : meta?.version || 1,
    updatedAt:
      typeof parsed.updatedAt === 'string'
        ? parsed.updatedAt
        : meta?.updatedAt || (parsed.ts ? new Date(parsed.ts).toISOString() : ''),
    settings: parsed.settings ?? null,
    categories: Array.isArray(parsed.categories) ? parsed.categories : [],
    products: Array.isArray(parsed.products) ? parsed.products : [],
  };
  if (payload.products.length > 0 || payload.categories.length > 0) {
    l1Catalog = payload;
  }
  return payload;
}

export function readPeakCatalogBackup(): Omit<CatalogCachePayload, 'version' | 'updatedAt'> | null {
  if (typeof localStorage === 'undefined') return null;
  const parsed = safeParseJson<{
    ts: number;
    settings: StoreSettings | null;
    categories: Category[];
    products: Product[];
  }>(localStorage.getItem(CACHE_KEYS.peakBackup));
  return parsed || null;
}

export function preservePeakCatalogBackup(data: {
  settings: StoreSettings | null;
  categories: Category[];
  products: Product[];
}): void {
  if (typeof localStorage === 'undefined') return;
  if (!Array.isArray(data.products) || data.products.length === 0) return;
  try {
    const existing = readPeakCatalogBackup();
    const existingCount = Array.isArray(existing?.products) ? existing.products.length : 0;
    if (data.products.length >= existingCount) {
      localStorage.setItem(
        CACHE_KEYS.peakBackup,
        JSON.stringify({ ts: nowMs(), ...data }),
      );
    }
  } catch {
    // Ignore storage quota errors (IndexedDB still holds full copy)
  }
}

/**
 * Reads the best available catalog from L1 -> L2 (IndexedDB) -> L3 (LocalStorage).
 * Use this for async hydration when localStorage may have been trimmed or hit quota.
 */
export async function readMultiLevelCatalogCache(): Promise<CatalogCachePayload | null> {
  if (l1Catalog && (l1Catalog.products.length > 0 || l1Catalog.categories.length > 0)) {
    return l1Catalog;
  }

  const idbData = await idbGet<CatalogCachePayload>(IDB_CONFIG.catalogKey);
  if (idbData && (idbData.products?.length > 0 || idbData.categories?.length > 0)) {
    const syncData = readSyncCatalogCache();
    // Prefer whichever layer has the newer timestamp or higher version
    if (
      !syncData ||
      (idbData.version || 0) > (syncData.version || 0) ||
      idbData.ts >= syncData.ts
    ) {
      l1Catalog = idbData;
      return idbData;
    }
  }

  return readSyncCatalogCache();
}

/**
 * Writes the catalog simultaneously into L1 (memory), L2 (IndexedDB),
 * and L3 (LocalStorage metadata + backward-compatible snapshot).
 */
export async function writeMultiLevelCatalogCache(
  data: {
    settings: StoreSettings | null;
    categories: Category[];
    products: Product[];
  },
  options?: {
    version?: number;
    serverVersion?: number;
    etag?: string;
    remoteUpdatedAt?: string;
    reason?: CacheInvalidationReason;
    updatedAt?: string;
    skipPeak?: boolean;
  },
): Promise<CatalogCachePayload> {
  const ts = nowMs();
  const prevMeta = readCatalogMeta();
  // Guard against an incomplete/empty response silently clobbering a healthy cached catalog
  if (
    Array.isArray(data.products) &&
    data.products.length === 0 &&
    (prevMeta?.productsCount || 0) > 0 &&
    options?.reason !== 'product-deleted' &&
    options?.reason !== 'manual'
  ) {
    if (l1Catalog) return l1Catalog;
  }

  const nextVersion =
    typeof options?.version === 'number'
      ? options.version
      : typeof options?.serverVersion === 'number'
        ? Math.max(options.serverVersion, prevMeta?.version || 0)
        : (prevMeta?.version || 0) + (options?.reason ? 1 : 0) || 1;
  const updatedAt = options?.updatedAt || new Date(ts).toISOString();

  const payload: CatalogCachePayload = {
    ts,
    version: nextVersion,
    updatedAt,
    settings: data.settings,
    categories: Array.isArray(data.categories) ? data.categories : [],
    products: Array.isArray(data.products) ? data.products : [],
  };

  // L1
  l1Catalog = payload;
  l1LastRevalidateAt = ts;

  const meta: CatalogCacheMeta = {
    version: nextVersion,
    cacheFormat: CATALOG_CACHE_FORMAT,
    serverVersion: options?.serverVersion ?? prevMeta?.serverVersion,
    etag: options?.etag ?? prevMeta?.etag,
    remoteUpdatedAt: options?.remoteUpdatedAt ?? prevMeta?.remoteUpdatedAt,
    ts,
    productsTs: ts,
    categoriesTs: ts,
    settingsTs: ts,
    updatedAt,
    productsCount: payload.products.length,
    categoriesCount: payload.categories.length,
    lastReason: options?.reason ?? prevMeta?.lastReason,
    lastCheckedAt: ts,
  };

  // L3 metadata (tiny & always fits in localStorage)
  writeCatalogMeta(meta);

  // L3 full compatibility copy (best effort if under ~5MB quota)
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CACHE_KEYS.publicCatalog, JSON.stringify(payload));
    } catch {
      // Storage quota full — L2 IndexedDB handles large payloads seamlessly
    }
    if (!options?.skipPeak) {
      preservePeakCatalogBackup(data);
    }
  }

  // L2 IndexedDB (persists large catalogs reliably beyond localStorage quota)
  await Promise.allSettled([
    idbSet(IDB_CONFIG.catalogKey, payload),
    idbSet(IDB_CONFIG.productsKey, { ts, version: nextVersion, data: payload.products }),
    idbSet(IDB_CONFIG.categoriesKey, { ts, version: nextVersion, data: payload.categories }),
    idbSet(IDB_CONFIG.settingsKey, { ts, version: nextVersion, data: payload.settings }),
  ]);

  return payload;
}

/**
 * Evaluates whether a cached snapshot is fresh, stale (eligible for SWR), or missing.
 */
export function evaluateCatalogFreshness(
  payload: CatalogCachePayload | null,
  serverVersion?: number,
): CacheEvaluation {
  if (!payload || (!payload.products.length && !payload.categories.length)) {
    return {
      state: 'miss',
      ageMs: Infinity,
      hasProducts: false,
      hasCategories: false,
      hasSettings: false,
      version: 0,
    };
  }

  const meta = readCatalogMeta();
  const ts = Math.max(payload.ts || 0, meta?.ts || 0);
  const ageMs = ts > 0 ? Math.max(0, nowMs() - ts) : Infinity;

  const cachedServerVer = meta?.serverVersion ?? 0;
  const cachedVer = Math.max(payload.version || 0, meta?.version || 0);
  const formatOutdated = (meta?.cacheFormat || 1) < CATALOG_CACHE_FORMAT;
  const versionOutdated =
    formatOutdated ||
    (typeof serverVersion === 'number' &&
      serverVersion > 0 &&
      (cachedServerVer > 0 ? serverVersion !== cachedServerVer : serverVersion !== cachedVer));

  const isFresh = !versionOutdated && ageMs < CACHE_TTL.productsFreshMs;
  const withinSwr = ageMs < CACHE_TTL.swrWindowMs;

  return {
    state: isFresh ? 'fresh' : withinSwr ? 'stale' : 'miss',
    ageMs,
    hasProducts: payload.products.length > 0,
    hasCategories: payload.categories.length > 0,
    hasSettings: Boolean(payload.settings),
    version: cachedVer,
  };
}

// ---------------------------------------------------------------------------
// Request Deduplication (In-Flight Coalescing)
// ---------------------------------------------------------------------------
export function coalesceCatalogFetch<T>(fetcher: () => Promise<T>): Promise<T> {
  if (inflightCatalogPromise) {
    return inflightCatalogPromise as Promise<T>;
  }
  const p = fetcher().finally(() => {
    inflightCatalogPromise = null;
  });
  inflightCatalogPromise = p;
  return p;
}

export function canBackgroundRevalidate(force = false): boolean {
  if (force) return true;
  return nowMs() - l1LastRevalidateAt >= CACHE_TTL.backgroundRevalidateCooldownMs;
}

// ---------------------------------------------------------------------------
// Lightweight Server Cache Version Check (0 Appwrite DB Reads)
// ---------------------------------------------------------------------------
export interface ServerCacheVersion {
  version: number;
  updatedAt: string;
  remoteUpdatedAt?: string | null;
  lastReason?: string;
  versionSynced?: boolean;
  etag?: string | null;
}

export async function checkServerCacheVersion(force = false): Promise<ServerCacheVersion | null> {
  if (typeof fetch === 'undefined') return null;
  if (!force && nowMs() - l1LastVersionCheckAt < CACHE_TTL.versionCheckCooldownMs) {
    return null;
  }
  l1LastVersionCheckAt = nowMs();
  try {
    const resp = await fetch('/api/store/cache-version', { cache: 'no-store' });
    if (!resp.ok) return null;
    const data = (await resp.json()) as Partial<ServerCacheVersion>;
    if (typeof data.version !== 'number' || !Number.isFinite(data.version)) return null;
    return {
      version: data.version,
      updatedAt: String(data.updatedAt || ''),
      remoteUpdatedAt: data.remoteUpdatedAt ?? null,
      lastReason: typeof data.lastReason === 'string' ? data.lastReason : undefined,
      versionSynced: data.versionSynced,
      etag: data.etag ?? null,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Automatic Cache Invalidation (Local + Cross-Tab + Server Version Bump)
// ---------------------------------------------------------------------------
export function broadcastCatalogInvalidation(
  reason: CacheInvalidationReason,
  version: number,
  topic: 'settings' | 'categories' | 'products' = 'products',
): void {
  const detail = { topic, reason, version, invalidated: true, ts: nowMs() };
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('newtech:catalog-invalidated', { detail }));
    }
  } catch {
    // Ignore CustomEvent issues
  }
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage(detail);
    ch.close();
  } catch {
    // Ignore environments without BroadcastChannel
  }
}

export function markLocalCacheStale(reason: CacheInvalidationReason): void {
  const prev = readCatalogMeta();
  const next: CatalogCacheMeta = {
    version: (prev?.version || 0) + 1,
    serverVersion: prev?.serverVersion,
    ts: 0, // force stale so next read triggers SWR refresh
    productsTs: 0,
    categoriesTs: 0,
    settingsTs: 0,
    updatedAt: new Date().toISOString(),
    productsCount: prev?.productsCount || 0,
    categoriesCount: prev?.categoriesCount || 0,
    lastReason: reason,
    lastCheckedAt: 0,
  };
  writeCatalogMeta(next);
  if (l1Catalog) {
    l1Catalog = { ...l1Catalog, ts: 0, version: next.version };
  }
  l1LastRevalidateAt = 0;
  l1LastVersionCheckAt = 0;
}

const PENDING_SYNC_KEY = 'newtech_pending_version_sync_v1';

export function markPendingVersionSync(reason: CacheInvalidationReason): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify({ reason, ts: nowMs() }));
  } catch {
    // ignore storage quota errors
  }
}

export async function flushPendingVersionSync(authHeader: string | null): Promise<boolean> {
  if (!authHeader || typeof localStorage === 'undefined') return false;
  const raw = localStorage.getItem(PENDING_SYNC_KEY);
  if (!raw) return true;
  const parsed = safeParseJson<{ reason?: CacheInvalidationReason }>(raw);
  const res = await notifyServerCacheInvalidation(parsed?.reason || 'manual', authHeader);
  if (res && res.versionSynced !== false) {
    try {
      localStorage.removeItem(PENDING_SYNC_KEY);
    } catch {
      // ignore
    }
    return true;
  }
  return false;
}

export async function notifyServerCacheInvalidation(
  reason: CacheInvalidationReason,
  authHeader: string | null,
): Promise<ServerCacheVersion | null> {
  if (!authHeader || typeof fetch === 'undefined') {
    markPendingVersionSync(reason);
    return null;
  }
  try {
    const resp = await fetch('/api/admin/cache/invalidate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({ reason, forceResync: false }),
    });
    if (!resp.ok) {
      markPendingVersionSync(reason);
      return null;
    }
    const data = (await resp.json()) as Partial<ServerCacheVersion>;
    if (typeof data.version === 'number') {
      const prev = readCatalogMeta();
      if (prev) {
        writeCatalogMeta({ ...prev, serverVersion: data.version, version: Math.max(prev.version, data.version) });
      }
      if (data.versionSynced === false) {
        markPendingVersionSync(reason);
      } else if (typeof localStorage !== 'undefined') {
        try {
          localStorage.removeItem(PENDING_SYNC_KEY);
        } catch {
          // ignore
        }
      }
      return {
        version: data.version,
        updatedAt: String(data.updatedAt || new Date().toISOString()),
        lastReason: reason,
        versionSynced: data.versionSynced,
      };
    }
    return null;
  } catch {
    markPendingVersionSync(reason);
    return null;
  }
}

export async function getCatalogCacheStats(): Promise<{
  level: 'L1-memory' | 'L2-indexeddb' | 'L3-localstorage' | 'empty';
  version: number;
  serverVersion: number | null;
  ageSeconds: number | null;
  state: CacheFreshnessState;
  productsCount: number;
  categoriesCount: number;
  lastReason: string | null;
  updatedAt: string | null;
}> {
  const cached = await readMultiLevelCatalogCache();
  const meta = readCatalogMeta();
  const evaluation = evaluateCatalogFreshness(cached, meta?.serverVersion);
  const level =
    l1Catalog && l1Catalog.products.length > 0
      ? 'L1-memory'
      : cached && cached.products.length > 0
        ? 'L2-indexeddb'
        : 'empty';
  return {
    level,
    version: meta?.version || cached?.version || 0,
    serverVersion: meta?.serverVersion ?? null,
    ageSeconds: Number.isFinite(evaluation.ageMs) ? Math.round(evaluation.ageMs / 1000) : null,
    state: evaluation.state,
    productsCount: cached?.products.length || meta?.productsCount || 0,
    categoriesCount: cached?.categories.length || meta?.categoriesCount || 0,
    lastReason: meta?.lastReason || null,
    updatedAt: meta?.updatedAt || cached?.updatedAt || null,
  };
}
