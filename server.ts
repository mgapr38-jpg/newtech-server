import express, {
  type Request,
  type Response,
  type NextFunction,
  type RequestHandler,
} from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import dotenv from 'dotenv';
import { Query } from 'node-appwrite';
import { sanitizeFooterConfig, type FooterFallbackSeed } from './shared/footerConfig';
import {
  APPWRITE_SERVER_CONFIG,
  bootstrapAppwriteOwnerAccount,
  cleanupUnreferencedAppwriteFiles,
  createAppwriteServerServices,
  deleteAppwriteCategoryFromServer,
  deleteAppwriteOrderFromServer,
  deleteAppwriteProductFromServer,
  ensureAppwriteSchema,
  fetchAppwriteCatalogSnapshot,
  getAppwriteStatusSummary,
  isAppwriteServerConfigured,
  listAppwriteCustomerOrdersFromServer,
  listAppwriteOrdersFromServer,
  migrateBackupToAppwrite,
  provisionAppwriteAdminUser,
  readAppwriteSettingsUpdatedAt,
  resolveActiveDatabaseId,
  resolveActiveMediaBucketId,
  saveAppwriteOrderFromServer,
  saveAppwriteSettingsFromServer,
  testAppwriteCloudConnection,
  touchAppwriteCatalogVersion,
  updateAppwriteOrderFromServer,
  updateAppwriteProductsOrderFromServer,
  uploadMediaBufferToAppwriteStorage,
  upsertAppwriteCategoryFromServer,
  upsertAppwriteProductFromServer,
  verifyAppwriteJwtIdentity,
  type BackupMigrationInput,
} from './server/appwriteAdmin';
import {
  createEncryptedBackup,
  getEncryptedBackupStatus,
  isBackupEncryptionConfigured,
  listEncryptedBackups,
  restoreEncryptedBackup,
  startAppwriteBackupScheduler,
} from './server/appwriteBackup';
import { APPWRITE_COLLECTIONS } from './shared/appwriteSchema';
import { createPaymentMethodsService } from './server/paymentMethodsService';
import type { Category, Order, Product, StoreSettings } from './src/types';
dotenv.config();

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const STORE_DB_PATH = path.join(DATA_DIR, 'store-db.json');
const OWNER_AUTH_PATH = path.join(DATA_DIR, 'owner-auth.json');
const PROMO_MEDIA_DIR = path.join(DATA_DIR, 'promo-media');
const SEED_PATH = path.join(ROOT_DIR, 'src', 'data', 'seedData.json');
const BACKUP_SEED_PATH = path.join(ROOT_DIR, 'backups', 'firestore-backup-pre-migration.json');

const RAW_APP_URL = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
const CANONICAL_ORIGIN = /^https?:\/\//i.test(RAW_APP_URL) ? RAW_APP_URL : 'https://new-tech-sound.ai.studio';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const ORDER_NO_RE = /^NT-[0-9]{6}-[0-9]{4}$/;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface ManagerRecord {
  email: string;
  name: string;
  role: 'manager';
  active: boolean;
  createdAt: string;
}

interface StoreDb {
  settings: Record<string, unknown>;
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
  managers: ManagerRecord[];
  seededAt?: string;
}

interface OwnerAuthRecord {
  username: string;
  salt: string;
  passwordHash: string;
  tokenVersion?: number;
  updatedAt: string;
}

interface AuthIdentity {
  role: 'owner' | 'manager';
  username?: string;
  email?: string;
  via: 'credentials';
}

interface AuthedRequest extends Request {
  authIdentity?: AuthIdentity;
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------
/** Forwards errors from async handlers to Express instead of crashing the process. */
function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown> | unknown,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);
  };
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function atomicWriteFileSync(targetPath: string, content: string) {
  ensureDataDir();
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, targetPath);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Constant-time compare that doesn't leak length (hashes both sides first). */
function safeEqualString(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function str(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function normalizePhoneDigits(phone: string): string {
  return String(phone || '').replace(/\D/g, '');
}

function phonesMatch(a: string, b: string): boolean {
  if (a.length < 7 || b.length < 7) return false;
  if (a === b) return true;
  return a.length >= 9 && b.length >= 9 && a.slice(-9) === b.slice(-9);
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Deep-clones JSON-like data while dropping prototype-pollution keys. */
function cleanDeep(value: unknown, depth = 0): unknown {
  if (depth > 8) return undefined;
  if (Array.isArray(value)) return value.map((v) => cleanDeep(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = cleanDeep(v, depth + 1);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Session secret
// ---------------------------------------------------------------------------
function getSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 32) return envSecret;
  ensureDataDir();
  const secretFile = path.join(DATA_DIR, '.session-secret');
  if (fs.existsSync(secretFile)) {
    const saved = fs.readFileSync(secretFile, 'utf8').trim();
    if (saved.length >= 32) return saved;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  atomicWriteFileSync(secretFile, generated);
  return generated;
}

const SESSION_SECRET = getSessionSecret();

// ---------------------------------------------------------------------------
// Built-in rate limiter (zero external dependencies)
// Key = limiter name + client IP (NOT the request path, so changing the
// order number in the URL can't open a fresh bucket).
// ---------------------------------------------------------------------------
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function createRateLimiter(options: { name: string; windowMs: number; max: number; message: string }) {
  return (req: Request, res: Response, next: NextFunction) => {
    // req.ip honours `trust proxy`; we never read X-Forwarded-For ourselves (it is spoofable).
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.name}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      if (rateBuckets.size > 5000) {
        for (const [k, v] of rateBuckets.entries()) {
          if (v.resetAt <= now) rateBuckets.delete(k);
        }
      }
      next();
      return;
    }

    if (bucket.count >= options.max) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({ error: options.message });
      return;
    }

    bucket.count += 1;
    next();
  };
}

const loginLimiter = createRateLimiter({
  name: 'login',
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'تم تجاوز الحد المسموح لمحاولات تسجيل الدخول، حاول مرة أخرى بعد 15 دقيقة.',
});

const bootstrapLimiter = createRateLimiter({
  name: 'bootstrap',
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'محاولات كثيرة، حاول لاحقًا.',
});

const orderCreateLimiter = createRateLimiter({
  name: 'order-create',
  windowMs: 10 * 60 * 1000,
  max: 15,
  message: 'تم إرسال طلبات كثيرة في وقت قصير، يرجى الانتظار قليلاً.',
});

const orderTrackLimiter = createRateLimiter({
  name: 'order-track',
  windowMs: 5 * 60 * 1000,
  max: 25,
  message: 'محاولات تتبع كثيرة، يرجى الانتظار بضع دقائق.',
});

const orderCancelLimiter = createRateLimiter({
  name: 'order-cancel',
  windowMs: 10 * 60 * 1000,
  max: 15,
  message: 'محاولات كثيرة، يرجى الانتظار بضع دقائق.',
});

// ---------------------------------------------------------------------------
// Store DB
// ---------------------------------------------------------------------------
const DEFAULT_FALLBACK_SETTINGS = {
  storeName: 'New Tech',
  tagline: 'صوت نقي · جودة عالية',
  logo: '/store-images/77388404f5ea.jpg',
  announce: 'New Tech -نـيـو تـــيـــك',
  currency: 'ج.م',
  deliveryFee: 50,
  freeFrom: 0,
  heroBadge: 'مجموعة 2026',
  heroTitle: 'New Tech-نــيــو تيـك',
  heroAccent: 'أهلاً بك في نيو تك.. وجهتك المتكاملة لكل حلول الصوت',
  heroText: 'سماعات، امبليفايرات ،مايكات، وإكسسوارات صوت بجودة احترافية — مع توصيل سريع لكل المحافظات.',
  heroImage: '/store-images/8e995203a8c0.png',
  heroCta: 'تسوّق الآن',
  heroCta2: 'أجهزة الأمبليفاير',
  catsTitle: 'تسوّق حسب التصنيف',
  catsSubtitle: 'اختر ما يناسب استماعك',
  bestTitle: 'الأكثر مبيعًا',
  bestSubtitle: 'اختيارات عملائنا هذا الشهر',
  allTitle: 'كل المنتجات',
  allSubtitle: 'كل ما تحتاجه لصوت أفضل',
  servicesTitle: 'الضمان والخدمات',
  servicesSubtitle: 'كل خدمات ما بعد البيع في مكان واحد',
  services: [],
  supportTitle: 'الدعم الفني',
  supportSubtitle: 'فريقنا جاهز يساعدك تختار الصح — اتصل أو راسلنا في أي وقت',
  supportNote: 'متاحون من علي مدار الأسبوع ، من 10 ص إلى 10 م',
  supportPhones: [],
  footerNote: 'صور المنتجات من شركة New Tech — كل حلول الصوت والأنظمة الذكية في مكان واحد.. بجودة تستحق الثقة',
  phone: '01148858921',
  whatsapp: '201155776074',
  whatsappButton: true,
  whatsappMessage: 'مرحبًا! أريد الاستفسار عن منتجات {store}.',
  facebookUrl: 'https://www.facebook.com/share/1Cacfjre9W/?mibextid=wwXIfr',
  facebookButton: true,
  paymentMethods: [],
  deliveryMethods: [],
  promoPopupEnabled: false,
  promoPopupTitle: 'عروض وخصومات New Tech الحصرية',
  promoPopupSubtitle: 'استفد الآن من أقوى العروض والخصومات على أنظمة الصوت والسماعات والأمبليفايرات لفترة محدودة.',
  promoPopupBadge: 'عرض خاص',
  promoPopupMediaType: 'image',
  promoPopupMediaUrl: '',
  promoPopupCtaLabel: 'تسوّق العروض الآن',
  promoPopupCtaLink: '/shop',
  promoOffers: [],
};

function stripBackupDocId(item: unknown): Record<string, unknown> {
  if (!item || typeof item !== 'object') return {};
  const out = { ...(item as Record<string, unknown>) };
  delete out._docId;
  return out;
}

function loadSeedData(): StoreDb {
  for (const candidatePath of [SEED_PATH, BACKUP_SEED_PATH]) {
    if (!fs.existsSync(candidatePath)) continue;
    try {
      const seed = JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
      const categories: Array<Record<string, unknown>> = Array.isArray(seed.categories)
        ? seed.categories.map(stripBackupDocId)
        : [];
      const products: Array<Record<string, unknown>> = Array.isArray(seed.products)
        ? seed.products.map(stripBackupDocId)
        : [];
      if (categories.length === 0 && products.length === 0) continue;
      return {
        settings: seed.settings ? { ...DEFAULT_FALLBACK_SETTINGS, ...stripBackupDocId(seed.settings) } : { ...DEFAULT_FALLBACK_SETTINGS },
        categories: categories.sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
        products: products.sort((a, b) => (Date.parse(String(b.createdAt || '')) || 0) - (Date.parse(String(a.createdAt || '')) || 0)),
        orders: [],
        managers: [],
        seededAt: new Date().toISOString(),
      };
    } catch {
      // try next candidate
    }
  }
  return {
    settings: { ...DEFAULT_FALLBACK_SETTINGS },
    categories: [],
    products: [],
    orders: [],
    managers: [],
  };
}

function writeStoreDb(db: StoreDb) {
  atomicWriteFileSync(STORE_DB_PATH, JSON.stringify(db, null, 2));
}

/**
 * Reads the DB. If the file exists but is corrupt we keep a copy and THROW
 * (never silently return an empty DB, which would wipe orders on the next write).
 */
function readStoreDb(): StoreDb {
  ensureDataDir();
  if (!fs.existsSync(STORE_DB_PATH)) {
    const initial = loadSeedData();
    writeStoreDb(initial);
    return initial;
  }

  let parsed: Partial<StoreDb>;
  try {
    parsed = JSON.parse(fs.readFileSync(STORE_DB_PATH, 'utf8')) as Partial<StoreDb>;
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid root');
  } catch (err) {
    const backup = `${STORE_DB_PATH}.corrupt-${Date.now()}`;
    try {
      fs.copyFileSync(STORE_DB_PATH, backup);
    } catch {
      // ignore
    }
    console.error(`store-db.json is unreadable. A copy was saved to ${backup}`, err);
    throw new Error('STORE_DB_UNREADABLE');
  }

  const existingCats = Array.isArray(parsed.categories) ? parsed.categories : [];
  const existingProds = Array.isArray(parsed.products) ? parsed.products : [];
  const existingOrders = Array.isArray(parsed.orders) ? parsed.orders : [];
  const existingManagers = Array.isArray(parsed.managers) ? parsed.managers : [];

  if (existingCats.length === 0 && existingProds.length === 0 && !parsed.seededAt) {
    const seed = loadSeedData();
    if (seed.products.length > 0 || seed.categories.length > 0) {
      const hydrated: StoreDb = {
        settings: { ...seed.settings, ...(parsed.settings || {}) },
        categories: seed.categories,
        products: seed.products,
        orders: existingOrders,
        managers: existingManagers,
        seededAt: new Date().toISOString(),
      };
      writeStoreDb(hydrated);
      return hydrated;
    }
  }

  return {
    settings: parsed.settings || { ...DEFAULT_FALLBACK_SETTINGS },
    categories: existingCats,
    products: existingProds,
    orders: existingOrders,
    managers: existingManagers,
    ...(parsed.seededAt ? { seededAt: parsed.seededAt } : {}),
  };
}

// ---------------------------------------------------------------------------
// Owner credentials & session tokens
// ---------------------------------------------------------------------------
function getEnvOwnerCredentials(): { username: string; password: string } | null {
  const username = (process.env.OWNER_USERNAME || '').trim();
  const password = process.env.OWNER_PASSWORD || '';
  if (username && password) return { username, password };
  return null;
}

function readClaimedOwner(): OwnerAuthRecord | null {
  ensureDataDir();
  if (!fs.existsSync(OWNER_AUTH_PATH)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(OWNER_AUTH_PATH, 'utf8')) as OwnerAuthRecord;
    if (parsed && parsed.username && parsed.salt && parsed.passwordHash) return parsed;
    return null;
  } catch (err) {
    console.error('owner-auth.json is unreadable:', err);
    return null;
  }
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

async function writeClaimedOwner(username: string, password: string, tokenVersion = 1): Promise<OwnerAuthRecord> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt);
  const record: OwnerAuthRecord = {
    username,
    salt,
    passwordHash: derived.toString('hex'),
    tokenVersion,
    updatedAt: new Date().toISOString(),
  };
  atomicWriteFileSync(OWNER_AUTH_PATH, JSON.stringify(record, null, 2));
  return record;
}

async function verifyPasswordHashAsync(password: string, salt: string, storedHex: string): Promise<boolean> {
  const derived = await scryptAsync(password, salt);
  const stored = Buffer.from(storedHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function signSessionToken(payload: {
  sub: string;
  role: 'owner' | 'manager';
  email?: string;
  uid?: string;
  ver?: number;
  src?: 'env-owner' | 'appwrite';
}): string {
  const body = {
    sub: payload.sub,
    role: payload.role === 'owner' ? 'owner' : 'manager',
    ...(payload.email ? { email: payload.email } : {}),
    ...(payload.uid ? { uid: payload.uid } : {}),
    ver: payload.ver || 1,
    src: payload.src || 'env-owner',
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): {
  sub: string;
  role: 'owner' | 'manager';
  email?: string;
  uid?: string;
  src: 'env-owner' | 'appwrite';
} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: string;
      role?: string;
      email?: string;
      uid?: string;
      ver?: number;
      src?: string;
      exp?: number;
    };
    const role = parsed.role === 'owner' ? 'owner' : parsed.role === 'manager' ? 'manager' : null;
    if (!parsed.sub || !role || !parsed.exp || parsed.exp < Date.now()) return null;
    const src: 'env-owner' | 'appwrite' = parsed.src === 'appwrite' ? 'appwrite' : 'env-owner';
    if (src === 'env-owner') {
      const claimed = readClaimedOwner();
      if (claimed && (claimed.tokenVersion || 1) !== (parsed.ver || 1)) return null;
    }
    return {
      sub: parsed.sub,
      role,
      email: typeof parsed.email === 'string' && parsed.email ? parsed.email : undefined,
      uid: typeof parsed.uid === 'string' && parsed.uid ? parsed.uid : undefined,
      src,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Catalog cache: the SERVER reads Appwrite Cloud (at most once per TTL).
// ---------------------------------------------------------------------------
const CATALOG_TTL_MS = 10 * 60 * 1000;
const VERSION_CHECK_INTERVAL_MS = 15 * 1000; // Cross-instance freshness window (1 doc read max per 15s)
const CATALOG_ERROR_BACKOFF_MS = 5 * 60 * 1000;
const CATALOG_QUOTA_BACKOFF_MS = 30 * 60 * 1000;
let catalogSyncedAt = 0;
let catalogLastErrorAt = 0;
let catalogLastErrorWasQuota = false;
let catalogQuotaLoggedOnce = false;
let catalogSyncPromise: Promise<void> | null = null;
let catalogCacheVersion = Date.now();
let catalogCacheLastReason = 'startup';
let catalogCacheUpdatedAt = new Date().toISOString();
let catalogSource: 'appwrite-live' | 'appwrite-cache' | 'offline-fallback' = 'offline-fallback';
let catalogLastSyncedIso: string | null = null;
let catalogRemoteUpdatedAt: string | null = null;
let catalogVersionCheckedAt = 0;
let catalogVersionCheckPromise: Promise<boolean> | null = null;
let versionSyncDirty = false;
let versionSyncLastError: string | null = null;
let versionSyncRetryAttempt = 0;
let versionSyncRetryTimer: ReturnType<typeof setTimeout> | null = null;
let publicCatalogEtagMemo: {
  version: number;
  etag: string;
  payloadJson: string;
  byteLength: number;
} | null = null;
const serverStartedAtIso = new Date().toISOString();
const serverStartedAtMs = Date.now();
const appwriteReadStats = {
  versionChecks: 0,
  fullCatalogScans: 0,
  fullCatalogDocsRead: 0,
  versionStamps: 0,
  versionStampFailures: 0,
  catalogRequests200: 0,
  catalogRequests304: 0,
  catalogBytesServed: 0,
  catalogBytesSaved304: 0,
  mediaLocalHits: 0,
  mediaLocal304: 0,
  mediaLocalBytes: 0,
  mediaAppwriteHits: 0,
  mediaAppwrite304: 0,
  mediaAppwriteBytes: 0,
  mediaProxyErrors: 0,
  lastErrorMessage: null as string | null,
};

function bumpCatalogCacheVersion(reason: string, forceResync = true) {
  catalogCacheVersion = Math.max(catalogCacheVersion + 1, Date.now());
  catalogCacheLastReason = String(reason || 'manual').slice(0, 64);
  catalogCacheUpdatedAt = new Date().toISOString();
  publicCatalogEtagMemo = null;
  if (forceResync) {
    catalogSyncedAt = 0;
    catalogVersionCheckedAt = 0;
  }
  return {
    version: catalogCacheVersion,
    updatedAt: catalogCacheUpdatedAt,
    lastReason: catalogCacheLastReason,
  };
}

function scheduleVersionSyncRetry(reason: string, targetIso: string) {
  if (versionSyncRetryTimer) return;
  const delays = [1000, 3000, 10_000];
  if (versionSyncRetryAttempt >= delays.length) return;
  const delay = delays[versionSyncRetryAttempt++];
  versionSyncRetryTimer = setTimeout(() => {
    versionSyncRetryTimer = null;
    if (!versionSyncDirty) return;
    void stampCatalogVersionInAppwrite(`${reason}-retry-${versionSyncRetryAttempt}`, targetIso);
  }, delay);
}

async function stampCatalogVersionInAppwrite(
  reason: string,
  preferredIso?: string,
): Promise<{ versionSynced: boolean; remoteUpdatedAt: string | null; error?: string }> {
  const nextIso =
    preferredIso && preferredIso.trim()
      ? preferredIso.trim()
      : new Date(Math.max(Date.now(), catalogCacheVersion)).toISOString();
  if (!isAppwriteServerConfigured()) {
    return { versionSynced: true, remoteUpdatedAt: nextIso };
  }
  try {
    const stamped = await touchAppwriteCatalogVersion(nextIso);
    catalogRemoteUpdatedAt = stamped;
    catalogVersionCheckedAt = Date.now();
    versionSyncDirty = false;
    versionSyncLastError = null;
    versionSyncRetryAttempt = 0;
    if (versionSyncRetryTimer) {
      clearTimeout(versionSyncRetryTimer);
      versionSyncRetryTimer = null;
    }
    appwriteReadStats.versionStamps += 1;
    return { versionSynced: true, remoteUpdatedAt: stamped };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    versionSyncDirty = true;
    versionSyncLastError = msg;
    // Never consider cache fresh when updatedAt failed to persist
    catalogSyncedAt = 0;
    catalogVersionCheckedAt = 0;
    appwriteReadStats.versionStampFailures += 1;
    console.warn(`[appwrite-sync] Failed to stamp store_settings/main.updatedAt (${reason}): ${msg}`);
    scheduleVersionSyncRetry(reason, nextIso);
    return { versionSynced: false, remoteUpdatedAt: null, error: msg };
  }
}

async function checkRemoteCatalogVersion(force = false): Promise<boolean> {
  if (!isAppwriteServerConfigured()) return false;
  const now = Date.now();
  const activeBackoff = catalogLastErrorWasQuota ? CATALOG_QUOTA_BACKOFF_MS : CATALOG_ERROR_BACKOFF_MS;
  if (!force && catalogLastErrorAt && now - catalogLastErrorAt < activeBackoff) return false;
  if (!force && !versionSyncDirty && now - catalogVersionCheckedAt < VERSION_CHECK_INTERVAL_MS) return false;
  if (catalogVersionCheckPromise) return catalogVersionCheckPromise;

  catalogVersionCheckPromise = (async () => {
    try {
      if (versionSyncDirty) {
        await stampCatalogVersionInAppwrite('pending-dirty-sync', catalogCacheUpdatedAt);
      }
      appwriteReadStats.versionChecks += 1;
      const remoteUpdatedAt = await readAppwriteSettingsUpdatedAt();
      catalogVersionCheckedAt = Date.now();
      if (!remoteUpdatedAt) return false;

      if (!catalogRemoteUpdatedAt) {
        catalogRemoteUpdatedAt = remoteUpdatedAt;
        if (catalogSyncedAt === 0) {
          await syncCatalogFromAppwrite(true);
          return true;
        }
        return false;
      }

      if (remoteUpdatedAt !== catalogRemoteUpdatedAt) {
        catalogRemoteUpdatedAt = remoteUpdatedAt;
        catalogSyncedAt = 0;
        await syncCatalogFromAppwrite(true);
        bumpCatalogCacheVersion('remote-version-changed', false);
        return true;
      }
      return false;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      catalogLastErrorAt = Date.now();
      catalogLastErrorWasQuota = isAppwriteQuotaMessage(msg);
      appwriteReadStats.lastErrorMessage = msg.slice(0, 240);
      return false;
    } finally {
      catalogVersionCheckPromise = null;
    }
  })();
  return catalogVersionCheckPromise;
}

function isAdminHostRequest(req: Request): boolean {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .split(':')[0]
    .toLowerCase();
  return host.startsWith('admin.') || host.startsWith('dashboard.') || host.startsWith('owner.');
}

function isAppwriteQuotaMessage(msg: string): boolean {
  return /bandwidth limit|billing cycle|budget cap|budget limit|budget_limit_exceeded|plan limit|quota/i.test(msg);
}

function syncCatalogFromAppwrite(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - catalogSyncedAt < CATALOG_TTL_MS) return Promise.resolve();
  const activeBackoff = catalogLastErrorWasQuota ? CATALOG_QUOTA_BACKOFF_MS : CATALOG_ERROR_BACKOFF_MS;
  if (!force && now - catalogLastErrorAt < activeBackoff) return Promise.resolve();
  if (catalogSyncPromise) return catalogSyncPromise;

  catalogSyncPromise = (async () => {
    try {
      if (!isAppwriteServerConfigured()) return;
      await resolveActiveDatabaseId();
      appwriteReadStats.fullCatalogScans += 1;
      const snap = await fetchAppwriteCatalogSnapshot();
      appwriteReadStats.fullCatalogDocsRead +=
        snap.products.length + snap.categories.length + (snap.settings ? 1 : 0);
      const db = readStoreDb();

      // Guard against empty or severely truncated snapshot overwriting a healthy catalog
      if (snap.products.length === 0 && db.products.length > 0) {
        catalogSyncedAt = Date.now();
        return;
      }
      if (db.products.length >= 20 && snap.products.length < Math.floor(db.products.length * 0.5)) {
        console.warn(
          `[appwrite] Skipping truncated snapshot (${snap.products.length} products) to protect healthy catalog (${db.products.length}).`,
        );
        catalogSyncedAt = Date.now();
        return;
      }

      if (snap.settings) {
        db.settings = {
          ...db.settings,
          ...(snap.settings as unknown as Record<string, unknown>),
        };
      }
      if (snap.categories.length > 0) {
        db.categories = (snap.categories as unknown as Array<Record<string, unknown>>).map((c) => ({
          ...c,
          id: String(c.id || c.key || '').trim(),
          key: String(c.key || c.id || '').trim(),
          parent: String(c.parent || '').trim(),
        }));
      }
      if (snap.products.length > 0) {
        const trashedExcluded = new Set<string>();
        const oosSet = new Set<string>();
        try {
          const ovPath = path.resolve(DATA_DIR, 'local-catalog-overrides.json');
          if (fs.existsSync(ovPath)) {
            const ov = JSON.parse(fs.readFileSync(ovPath, 'utf8')) as {
              trashedProducts?: Array<{ product?: Record<string, unknown> }>;
              permanentlyExcludedIds?: string[];
              outOfStockIds?: string[];
            };
            for (const id of ov.permanentlyExcludedIds || []) {
              const clean = String(id || '').trim();
              if (clean) trashedExcluded.add(clean);
            }
            for (const entry of ov.trashedProducts || []) {
              const pid = String(entry?.product?.id || '').trim();
              const psku = String(entry?.product?.sku || '').trim();
              if (pid) trashedExcluded.add(pid);
              if (psku) trashedExcluded.add(psku);
            }
            for (const id of ov.outOfStockIds || []) {
              const clean = String(id || '').trim();
              if (clean) oosSet.add(clean);
            }
          }
        } catch {
          // ignore unreadable overrides
        }
        const seen = new Set<string>();
        const cleanProducts: Array<Record<string, unknown>> = [];
        for (const raw of snap.products as unknown as Array<Record<string, unknown>>) {
          const pid = String(raw.id || raw.sku || '').trim();
          const psku = String(raw.sku || raw.id || '').trim();
          const key = pid || psku;
          if (!key || seen.has(key)) continue;
          if (trashedExcluded.has(pid) || trashedExcluded.has(psku)) continue;
          seen.add(key);
          const price = Math.max(0, Number(raw.price) || 0);
          const rawOld =
            raw.oldPrice !== undefined && raw.oldPrice !== null && String(raw.oldPrice).trim() !== ''
              ? Number(raw.oldPrice)
              : NaN;
          cleanProducts.push({
            ...raw,
            id: pid || psku,
            sku: psku || pid,
            category: String(raw.category || '').trim() || 'headphones',
            price,
            oldPrice: Number.isFinite(rawOld) && rawOld > price ? rawOld : null,
            outOfStock: Boolean(raw.outOfStock) || oosSet.has(pid) || oosSet.has(psku),
          });
        }
        db.products = cleanProducts;
      }

      writeStoreDb(db);
      const syncedIso = new Date().toISOString();
      const remoteSettingsUpdatedAt =
        snap.settings && typeof (snap.settings as unknown as Record<string, unknown>).updatedAt === 'string'
          ? String((snap.settings as unknown as Record<string, unknown>).updatedAt).trim()
          : '';
      catalogSyncedAt = Date.now();
      catalogVersionCheckedAt = Date.now();
      catalogLastSyncedIso = syncedIso;
      if (remoteSettingsUpdatedAt) {
        catalogRemoteUpdatedAt = remoteSettingsUpdatedAt;
      }
      publicCatalogEtagMemo = null;
      catalogSource = 'appwrite-live';
      catalogLastErrorWasQuota = false;
      catalogQuotaLoggedOnce = false;
    } catch (err) {
      catalogLastErrorAt = Date.now();
      const msg = (err as Error)?.message || String(err);
      catalogLastErrorWasQuota = isAppwriteQuotaMessage(msg);
      appwriteReadStats.lastErrorMessage = msg.slice(0, 240);
      catalogSource = 'offline-fallback';
      if (catalogLastErrorWasQuota) {
        if (!catalogQuotaLoggedOnce) {
          catalogQuotaLoggedOnce = true;
          console.log(
            '[appwrite] Bandwidth quota reached; serving read-only cached store copy cleanly for 30m:',
            msg,
          );
        }
      } else {
        console.log('[appwrite] Catalog sync paused; serving read-only cached copy:', msg);
      }
    } finally {
      catalogSyncPromise = null;
    }
  })();
  return catalogSyncPromise;
}

function extractAppwriteToken(req: Request): string {
  const authHeader = String(req.headers.authorization || '').trim();
  const awMatch = authHeader.match(/^Bearer\s+aw:(.+)$/i);
  if (awMatch) return awMatch[1].trim();
  const rawMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!rawMatch) return '';
  const candidate = rawMatch[1].trim();
  // Accept standard 3-part JWTs (Appwrite JWTs) while ignoring 2-part server HMAC session tokens.
  return candidate.split('.').length === 3 ? candidate : '';
}

// ---------------------------------------------------------------------------
// Authorization
// ---------------------------------------------------------------------------
async function resolveAdminIdentity(req: Request): Promise<AuthIdentity | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!bearerMatch) return null;
  const rawToken = bearerMatch[1].trim();
  if (!rawToken) return null;

  if (/^aw:/i.test(rawToken)) {
    const jwt = rawToken.slice(3).trim();
    if (!jwt) return null;
    const awUser = await verifyAppwriteJwtIdentity(jwt);
    if (!awUser?.role) return null;
    return {
      role: awUser.role,
      email: awUser.email,
      via: 'credentials',
    };
  }

  const session = verifySessionToken(rawToken);
  if (session) {
    return {
      role: session.role,
      username: session.sub,
      email: session.email,
      via: 'credentials',
    };
  }
  return null;
}

const requireAdmin = asyncHandler(async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, private');
  const authHeader = String(req.headers.authorization || '').trim();
  const hasBearer = /^Bearer\s+\S+/i.test(authHeader);
  const identity = await resolveAdminIdentity(req);
  if (!identity) {
    res.status(401).json({
      error: hasBearer
        ? 'انتهت جلسة التحقق أو لا تملك صلاحية الإدارة — يرجى إعادة تسجيل الدخول'
        : 'غير مصرح بالدخول — يرجى تسجيل الدخول أولًا',
      code: hasBearer ? 'TOKEN_INVALID_OR_EXPIRED' : 'AUTH_MISSING',
    });
    return;
  }
  req.authIdentity = identity;
  next();
});

const requireOwner = asyncHandler(async (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, private');
  const identity = await resolveAdminIdentity(req);
  if (!identity || identity.role !== 'owner') {
    res.status(403).json({ error: 'هذا الإجراء متاح لمالك المتجر فقط' });
    return;
  }
  req.authIdentity = identity;
  next();
});

/**
 * Proves the caller owns the order: a verified Appwrite account whose uid matches
 * the order, or the order's phone number (body.phone / ?phone / x-order-phone).
 */
async function verifyCustomerOrderOwnership(req: Request, order: Record<string, unknown>): Promise<boolean> {
  const orderCustomerUid = typeof order.customerUid === 'string' ? order.customerUid.trim() : '';
  const awToken = extractAppwriteToken(req);
  if (awToken) {
    const awUser = await verifyAppwriteJwtIdentity(awToken);
    if (awUser && awUser.emailVerified && orderCustomerUid && awUser.uid === orderCustomerUid) {
      return true;
    }
  }

  // Account-owned orders NEVER fall back to phone matching (prevents phone spoofing across accounts).
  if (orderCustomerUid) {
    return false;
  }

  // Guest orders require matching phone in POST body or x-order-phone header (NOT URL query string).
  const providedPhone = normalizePhoneDigits(
    String(
      (req.body as Record<string, unknown> | undefined)?.phone ||
        req.headers['x-order-phone'] ||
        '',
    ),
  );
  const orderCustomer = (order.customer || {}) as Record<string, unknown>;
  const orderPhone = normalizePhoneDigits(String(orderCustomer.phone || ''));
  return phonesMatch(providedPhone, orderPhone);
}

// ---------------------------------------------------------------------------
// Input sanitizers (mass-assignment protection)
// ---------------------------------------------------------------------------
const OWNER_ONLY_SETTING_KEYS = new Set(['androidPackageName', 'androidSha256']);

/** Allowed = all default keys + keys already stored in settings (so nothing legit is dropped). */
function sanitizeSettingsPatch(
  patch: unknown,
  current: Record<string, unknown>,
  isOwner: boolean,
): Record<string, unknown> {
  const allowed = new Set<string>([
    ...Object.keys(DEFAULT_FALLBACK_SETTINGS),
    ...Object.keys(current),
    ...OWNER_ONLY_SETTING_KEYS,
    'footerConfig',
  ]);
  allowed.delete('updatedAt');
  const out: Record<string, unknown> = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (!allowed.has(k)) continue;
    if (OWNER_ONLY_SETTING_KEYS.has(k) && !isOwner) continue;
    if (k === 'footerConfig') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        out.footerConfig = sanitizeFooterConfig(v, current as FooterFallbackSeed);
      }
      continue;
    }
    out[k] = cleanDeep(v);
  }
  return out;
}

function sanitizeProduct(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const p = cleanDeep(body) as Record<string, unknown>;
  const name = str(p.name, 200);
  const sku = str(p.sku, 80);
  const price = Number(p.price);
  if (!name || !sku || !Number.isFinite(price) || price <= 0) return null;
  p.name = name;
  p.sku = sku;
  p.price = price;
  if (p.oldPrice !== undefined && p.oldPrice !== null && String(p.oldPrice).trim() !== '') {
    const old = Number(p.oldPrice);
    p.oldPrice = Number.isFinite(old) && old > price ? old : null;
  } else {
    p.oldPrice = null;
  }
  return p;
}

function sanitizeCategory(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const c = cleanDeep(body) as Record<string, unknown>;
  const key = str(c.key, 80);
  const label = str(c.label, 120);
  if (!key || !label) return null;
  c.key = key;
  c.label = label;
  return c;
}

function hasId(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
function buildPublicTracking(order: Record<string, unknown>) {
  const items = Array.isArray(order.items) ? order.items : [];
  return {
    orderNo: String(order.orderNo || ''),
    status: String(order.status || 'new'),
    itemsCount: Number(order.itemsCount) || items.length,
    subtotal: Number(order.subtotal) || 0,
    delivery: Number(order.delivery) || 0,
    total: Number(order.total) || 0,
    deliveryLabel: String(order.deliveryLabel || ''),
    deliveryDays: String(order.deliveryDays || ''),
    paymentLabel: String(order.paymentLabel || ''),
    paymentVerified: Boolean(order.paymentVerified),
    itemsSummary: items.map((item: Record<string, unknown>) => ({
      name: String(item.name || ''),
      qty: Number(item.qty) || 1,
      price: Number(item.price) || 0,
    })),
    placedAt: String(order.placedAt || ''),
    updatedAt: String(order.updatedAt || order.placedAt || ''),
  };
}

/**
 * Delivery fee is computed on the server.
 * NOTE: adjust the field names (fee / price / label / days) to match your real
 * settings.deliveryMethods objects.
 */
function computeDelivery(
  settings: Record<string, unknown>,
  deliveryKey: string,
  subtotal: number,
  clientLabel: string,
  clientDays: string,
) {
  const methods = Array.isArray(settings.deliveryMethods)
    ? (settings.deliveryMethods as Array<Record<string, unknown>>)
    : [];
  const method = methods.find((m) => m && (String(m.key) === deliveryKey || String(m.id) === deliveryKey));
  const methodFee = method ? Number(method.fee ?? method.price) : NaN;
  const fallbackFee = Number(settings.deliveryFee);
  const baseFee = Number.isFinite(methodFee) ? methodFee : Number.isFinite(fallbackFee) ? fallbackFee : 0;
  const freeFrom = Number(settings.freeFrom) || 0;
  const fee = freeFrom > 0 && subtotal >= freeFrom ? 0 : Math.max(0, baseFee);
  return {
    fee,
    label: method ? str(method.label ?? method.name, 120) : clientLabel,
    days: method ? str(method.days, 60) : clientDays,
  };
}

// ---------------------------------------------------------------------------
// SEO helpers
// ---------------------------------------------------------------------------
function getRequestOrigin(req: Request): string {
  if (CANONICAL_ORIGIN) return CANONICAL_ORIGIN;
  return `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Safe to embed inside <script type="application/ld+json">. */
function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function toAbsUrl(origin: string, urlPath: unknown): string {
  const raw = String(urlPath || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('data:')) return '';
  return `${origin}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

function formatIsoDate(value: unknown): string {
  const fallback = new Date().toISOString().split('T')[0];
  if (!value) return fallback;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString().split('T')[0];
}

function buildSitemapXml(origin: string, db: StoreDb): string {
  const today = new Date().toISOString().split('T')[0];
  const storeLastMod = formatIsoDate(db.settings?.updatedAt || today);
  const urls: string[] = [];

  const addUrl = (
    loc: string,
    lastmod: string,
    changefreq: string,
    priority: string,
    images: Array<{ loc: string; title?: string }> = [],
  ) => {
    const imageTags = images
      .filter((img) => Boolean(img.loc))
      .slice(0, 6)
      .map(
        (img) =>
          `    <image:image>\n      <image:loc>${escapeXml(img.loc)}</image:loc>${
            img.title ? `\n      <image:title>${escapeXml(img.title)}</image:title>` : ''
          }\n    </image:image>`,
      )
      .join('\n');

    urls.push(
      `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>${
        imageTags ? `\n${imageTags}` : ''
      }\n  </url>`,
    );
  };

  const heroImg = toAbsUrl(origin, db.settings?.heroImage || db.settings?.logo || '/pwa-512x512.png');
  addUrl(`${origin}/`, storeLastMod, 'daily', '1.0', [
    { loc: heroImg, title: `${String(db.settings?.storeName || 'New Tech')} - نيو تيك` },
  ]);
  addUrl(`${origin}/shop`, storeLastMod, 'daily', '0.9');
  addUrl(`${origin}/privacy`, storeLastMod, 'monthly', '0.4');

  for (const cat of db.categories) {
    const key = String(cat?.key || '').trim();
    if (!key) continue;
    const catImg = toAbsUrl(origin, cat.iconImage);
    addUrl(
      `${origin}/shop?cat=${encodeURIComponent(key)}`,
      storeLastMod,
      'weekly',
      '0.8',
      catImg ? [{ loc: catImg, title: String(cat.label || key) }] : [],
    );
  }

  for (const prod of db.products) {
    const sku = String(prod?.sku || prod?.id || '').trim();
    if (!sku) continue;
    const rawImgs = Array.isArray(prod.images) && prod.images.length ? prod.images : [prod.image];
    const images = rawImgs
      .map((src) => toAbsUrl(origin, src))
      .filter(Boolean)
      .map((loc) => ({ loc, title: String(prod.name || sku) }));
    addUrl(
      `${origin}/product/${encodeURIComponent(sku)}`,
      formatIsoDate(prod.createdAt || storeLastMod),
      'weekly',
      '0.8',
      images,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join(
    '\n',
  )}\n</urlset>\n`;
}

function injectRouteSeoHtml(template: string, req: Request, db: StoreDb): string {
  const origin = getRequestOrigin(req);
  const reqUrl = new URL(req.originalUrl || '/', origin);
  const pathname = reqUrl.pathname;
  const storeName = String(db.settings?.storeName || 'New Tech');
  const cats = db.categories || [];
  const prods = db.products || [];
  const catLabelOf = (key: string) => String(cats.find((c) => String(c.key) === key)?.label || 'منتجات');

  let title = `${storeName} - نيو تيك | متجر أنظمة الصوت والسماعات والأمبليفايرات`;
  let description =
    'متجر New Tech (نيو تيك) في مصر لتجهيزات الصوت الاحترافية: سماعات سقف وحائط JBL وSony، أمبليفايرات ذكية، ميكسرات ومايكروفونات بضمان سنة وشحن لكل المحافظات.';
  let canonical = `${origin}/`;
  let ogType = 'website';
  let ogImage = toAbsUrl(origin, db.settings?.heroImage || db.settings?.logo || '/pwa-512x512.png');
  let robots = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  let noscriptHtml = '';
  let jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Store',
        '@id': `${origin}/#store`,
        name: `${storeName} - نيو تيك`,
        alternateName: [storeName, 'نيو تيك', 'نيو تك', 'New_Tech'],
        url: origin,
        description: String(db.settings?.heroText || description),
        logo: toAbsUrl(origin, db.settings?.logo || '/pwa-512x512.png'),
        image: ogImage,
        telephone: String(db.settings?.phone || ''),
        priceRange: 'EGP',
        address: { '@type': 'PostalAddress', addressCountry: 'EG' },
        sameAs: db.settings?.facebookUrl ? [String(db.settings.facebookUrl)] : [],
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: origin,
        name: `${storeName} - نيو تيك`,
        inLanguage: 'ar',
        potentialAction: {
          '@type': 'SearchAction',
          target: `${origin}/shop?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };

  const privatePaths = new Set([
    '/cart',
    '/checkout',
    '/orders',
    '/favorites',
    '/wishlist',
    '/account',
    '/profile',
    '/admin',
    '/owner',
  ]);

  if (pathname.startsWith('/product/')) {
    const sku = safeDecode(pathname.slice('/product/'.length));
    const prod = prods.find((p) => String(p.sku) === sku || String(p.id) === sku);
    if (prod) {
      const prodName = String(prod.name || sku);
      const catName = catLabelOf(String(prod.category || ''));
      const rawDesc = String(prod.desc || '').replace(/\s+/g, ' ').trim();
      const featDesc = Array.isArray(prod.features) ? prod.features.slice(0, 3).join(' · ') : '';
      const summary = (rawDesc || featDesc || prodName).slice(0, 125);
      title = `${prodName} | ${storeName} - نيو تيك`;
      description = `${summary} — السعر ${Number(prod.price) || 0} ${String(
        db.settings?.currency || 'ج.م',
      )} بضمان سنة وشحن لكل المحافظات.`;
      canonical = `${origin}/product/${encodeURIComponent(String(prod.sku || sku))}`;
      ogType = 'product';
      ogImage = toAbsUrl(origin, prod.image || '/pwa-512x512.png') || ogImage;
      const rawImages = (Array.isArray(prod.images) && prod.images.length ? prod.images : [prod.image])
        .map((s) => toAbsUrl(origin, s))
        .filter(Boolean);
      const prodSchema: Record<string, unknown> = {
        '@type': 'Product',
        name: prodName,
        sku: String(prod.sku || sku),
        image: rawImages.length ? rawImages : [ogImage],
        description: rawDesc || featDesc || description,
        category: catName,
        brand: { '@type': 'Brand', name: String(prod.credit || storeName) },
        offers: {
          '@type': 'Offer',
          url: canonical,
          priceCurrency: 'EGP',
          price: Number(prod.price) || 0,
          availability: 'https://schema.org/InStock',
          itemCondition: 'https://schema.org/NewCondition',
        },
      };
      // Only emit aggregateRating when REAL review data exists on the product.
      const ratingNum = Number(prod.rating);
      const reviewCount = Math.floor(Number(prod.reviewCount));
      if (ratingNum > 0 && reviewCount > 0) {
        prodSchema.aggregateRating = {
          '@type': 'AggregateRating',
          ratingValue: Number(Math.min(5, Math.max(1, ratingNum)).toFixed(1)),
          bestRating: 5,
          worstRating: 1,
          reviewCount,
        };
      }
      jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
          prodSchema,
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${origin}/` },
              {
                '@type': 'ListItem',
                position: 2,
                name: catName,
                item: `${origin}/shop?cat=${encodeURIComponent(String(prod.category || ''))}`,
              },
              { '@type': 'ListItem', position: 3, name: prodName, item: canonical },
            ],
          },
        ],
      };
      noscriptHtml = `<noscript><main dir="rtl"><h1>${escapeHtml(prodName)}</h1><p>${escapeHtml(
        description,
      )}</p><a href="/shop">تصفح كل منتجات ${escapeHtml(storeName)}</a></main></noscript>`;
    } else {
      robots = 'noindex, follow';
      canonical = `${origin}${pathname}`;
    }
  } else if (pathname === '/shop') {
    const cat = reqUrl.searchParams.get('cat') || '';
    const q = reqUrl.searchParams.get('q') || '';
    const fav = reqUrl.searchParams.get('fav') === '1';
    const catName = cat && cat !== 'all' ? catLabelOf(cat) : '';
    title = catName
      ? `${catName} | ${storeName} - نيو تيك`
      : `كل المنتجات وتجهيزات الصوت | ${storeName} - نيو تيك`;
    description = catName
      ? `تسوق قسم ${catName} في متجر ${storeName} (نيو تيك) بأفضل الأسعار في مصر مع ضمان سنة وتوصيل سريع.`
      : `تصفح جميع منتجات متجر ${storeName} (نيو تيك): سماعات سقف وحائط، أمبليفايرات ذكية، ميكسرات ومايكروفونات.`;
    canonical = catName ? `${origin}/shop?cat=${encodeURIComponent(cat)}` : `${origin}/shop`;
    if (q || fav) robots = 'noindex, follow';
  } else if (pathname === '/privacy' || pathname === '/terms') {
    title = `سياسة الخصوصية والشروط | ${storeName} - نيو تيك`;
    description = `سياسة الخصوصية وشروط الاستخدام والضمان لمتجر ${storeName} (نيو تيك).`;
    canonical = `${origin}/privacy`;
  } else if (
    privatePaths.has(pathname) ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/owner/')
  ) {
    robots = 'noindex, nofollow';
    canonical = `${origin}${pathname}`;
    title = `${storeName} - نيو تيك`;
  } else {
    const linksHtml = prods
      .slice(0, 40)
      .map(
        (p) =>
          `<li><a href="/product/${encodeURIComponent(String(p.sku || ''))}">${escapeHtml(p.name)}</a> — ${
            Number(p.price) || 0
          } ج.م</li>`,
      )
      .join('');
    noscriptHtml = `<noscript><main dir="rtl"><h1>${escapeHtml(storeName)} - نيو تيك</h1><p>${escapeHtml(
      description,
    )}</p><ul>${linksHtml}</ul></main></noscript>`;
  }

  // Function replacers so "$&", "$1" etc. inside values are never interpreted.
  const setTag = (html: string, re: RegExp, tag: string) => html.replace(re, () => tag);

  let out = template;
  out = setTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  out = setTag(out, /<meta\s+name="description"[\s\S]*?\/>/i, `<meta name="description" content="${escapeHtml(description)}" />`);
  out = setTag(out, /<meta\s+name="robots"[\s\S]*?\/>/i, `<meta name="robots" content="${escapeHtml(robots)}" />`);
  out = setTag(out, /<meta\s+property="og:title"[\s\S]*?\/>/i, `<meta property="og:title" content="${escapeHtml(title)}" />`);
  out = setTag(out, /<meta\s+property="og:description"[\s\S]*?\/>/i, `<meta property="og:description" content="${escapeHtml(description)}" />`);
  out = setTag(out, /<meta\s+property="og:type"[\s\S]*?\/>/i, `<meta property="og:type" content="${escapeHtml(ogType)}" />`);
  out = setTag(out, /<meta\s+property="og:image"[\s\S]*?\/>/i, `<meta property="og:image" content="${escapeHtml(ogImage)}" />`);
  out = setTag(out, /<meta\s+name="twitter:title"[\s\S]*?\/>/i, `<meta name="twitter:title" content="${escapeHtml(title)}" />`);
  out = setTag(out, /<meta\s+name="twitter:description"[\s\S]*?\/>/i, `<meta name="twitter:description" content="${escapeHtml(description)}" />`);
  out = setTag(out, /<meta\s+name="twitter:image"[\s\S]*?\/>/i, `<meta name="twitter:image" content="${escapeHtml(ogImage)}" />`);
  out = setTag(
    out,
    /<script type="application\/ld\+json" id="newtech-ld-json">[\s\S]*?<\/script>/i,
    `<script type="application/ld+json" id="newtech-ld-json">${safeJsonLdStringify(jsonLd)}</script>`,
  );

  const canonicalTag = `<link rel="canonical" href="${escapeHtml(canonical)}" />`;
  if (/<link\s+rel="canonical"[^>]*>/i.test(out)) {
    out = setTag(out, /<link\s+rel="canonical"[^>]*>/i, canonicalTag);
  } else {
    out = out.replace('</head>', () => `    ${canonicalTag}\n  </head>`);
  }

  const ogUrlTag = `<meta property="og:url" content="${escapeHtml(canonical)}" />`;
  if (/<meta\s+property="og:url"[^>]*>/i.test(out)) {
    out = setTag(out, /<meta\s+property="og:url"[^>]*>/i, ogUrlTag);
  } else {
    out = out.replace('</head>', () => `    ${ogUrlTag}\n  </head>`);
  }

  if (noscriptHtml) {
    out = out.replace('</body>', () => `${noscriptHtml}\n  </body>`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Promo media validation
// ---------------------------------------------------------------------------
const ALLOWED_PROMO_MIME_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Checks magic bytes so a renamed HTML/JS file can't pass as an image/video. */
function matchesSignature(mime: string, buf: Buffer): boolean {
  const ascii = (start: number, end: number) => buf.subarray(start, end).toString('latin1');
  switch (mime) {
    case 'image/jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/png':
      return buf.length >= 4 && buf[0] === 0x89 && ascii(1, 4) === 'PNG';
    case 'image/gif':
      return buf.length >= 4 && ascii(0, 4) === 'GIF8';
    case 'image/webp':
      return buf.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'video/mp4':
    case 'video/quicktime':
      return buf.length >= 12 && ascii(4, 8) === 'ftyp';
    case 'video/webm':
      return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Basic security headers + X-Robots-Tag protection on private/admin/API routes.
  const NOINDEX_PREFIXES = [
    '/admin',
    '/admin-app',
    '/owner',
    '/cart',
    '/checkout',
    '/orders',
    '/favorites',
    '/wishlist',
    '/account',
    '/profile',
    '/api',
  ];
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const p = req.path || '/';
    if (NOINDEX_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
  });

  // Global JSON parser (6mb, because paymentProof can be a base64 image).
  // Media/migration routes are skipped so auth runs FIRST before buffering larger bodies.
  const defaultJsonParser = express.json({ limit: '6mb' });
  app.use((req, res, next) => {
    if (
      req.path === '/api/admin/promo-media' ||
      req.path === '/api/admin/store-media' ||
      req.path === '/api/appwrite/migrate' ||
      req.path === '/api/appwrite/bootstrap-all'
    ) {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  // --- Owner Auth Routes ---
  app.get('/api/owner/status', (_req, res) => {
    const envCreds = getEnvOwnerCredentials();
    const claimed = readClaimedOwner();
    const setupTokenConfigured = Boolean((process.env.OWNER_SETUP_TOKEN || '').trim());
    res.json({
      configured: Boolean(claimed || envCreds || !setupTokenConfigured),
      envLocked: Boolean(envCreds && !claimed),
    });
  });

  app.post(
    '/api/owner/bootstrap',
    bootstrapLimiter,
    asyncHandler(async (req, res) => {
      if (getEnvOwnerCredentials() || readClaimedOwner()) {
        res.status(409).json({ error: 'تم إعداد حساب المالك مسبقًا، استخدم تسجيل الدخول.' });
        return;
      }
      const expectedSetupToken = (process.env.OWNER_SETUP_TOKEN || '').trim();
      const providedSetupToken = String(req.body?.setupToken || req.headers['x-setup-token'] || '').trim();
      if (!expectedSetupToken || !safeEqualString(providedSetupToken, expectedSetupToken)) {
        res.status(403).json({
          error:
            'التهيئة التلقائية مقفلة لأسباب أمنية — اضبط بيانات المالك في إعدادات السيرفر (OWNER_USERNAME / OWNER_PASSWORD أو OWNER_SETUP_TOKEN).',
        });
        return;
      }

      const username = String(req.body?.username || '').trim();
      const password = String(req.body?.password || '');
      if (username.length < 3 || username.length > 60) {
        res.status(400).json({ error: 'اسم المستخدم يجب أن يكون 3 أحرف على الأقل' });
        return;
      }
      if (password.length < 8 || password.length > 120) {
        res.status(400).json({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل' });
        return;
      }
      const saved = await writeClaimedOwner(username, password, 1);
      const token = signSessionToken({ sub: saved.username, role: 'owner', ver: 1 });
      res.json({ token, username: saved.username, role: 'owner' });
    }),
  );

  app.post(
    '/api/owner/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      const username = String(req.body?.username || '').trim();
      const password = String(req.body?.password || '');
      if (!username || !password) {
        res.status(400).json({ error: 'أدخل اسم المستخدم وكلمة المرور' });
        return;
      }
      if (username.length > 120 || password.length > 200) {
        res.status(400).json({ error: 'بيانات الدخول غير صالحة' });
        return;
      }

      const claimed = readClaimedOwner();
      if (claimed) {
        const validPass = await verifyPasswordHashAsync(password, claimed.salt, claimed.passwordHash);
        if (safeEqualString(username.toLowerCase(), claimed.username.toLowerCase()) && validPass) {
          const token = signSessionToken({
            sub: claimed.username,
            role: 'owner',
            ver: claimed.tokenVersion || 1,
          });
          res.json({ token, username: claimed.username, role: 'owner' });
          return;
        }
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
        return;
      }

      const envCreds = getEnvOwnerCredentials();
      if (envCreds) {
        const userOk = safeEqualString(username.toLowerCase(), envCreds.username.toLowerCase());
        const passOk = safeEqualString(password, envCreds.password);
        if (userOk && passOk) {
          const token = signSessionToken({ sub: envCreds.username, role: 'owner', ver: 1 });
          res.json({ token, username: envCreds.username, role: 'owner' });
          return;
        }
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
        return;
      }

      res.status(409).json({ error: 'لم يتم إعداد حساب المالك بعد — اضبط بيانات الدخول في إعدادات الخادم.' });
    }),
  );

  app.post(
    '/api/owner/credentials',
    loginLimiter,
    requireOwner,
    asyncHandler(async (req, res) => {
      const currentPassword = String(req.body?.currentPassword || '');
      const newUsername = String(req.body?.newUsername || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      const claimed = readClaimedOwner();
      const envCreds = getEnvOwnerCredentials();

      if (req.authIdentity?.via === 'credentials') {
        let verified = false;
        if (claimed) {
          verified = await verifyPasswordHashAsync(currentPassword, claimed.salt, claimed.passwordHash);
        } else if (envCreds) {
          verified = safeEqualString(currentPassword, envCreds.password);
        }
        if (!verified) {
          res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
          return;
        }
      }

      if (newUsername.length < 3 || newUsername.length > 60 || newPassword.length < 8 || newPassword.length > 120) {
        res.status(400).json({ error: 'اسم المستخدم 3 أحرف على الأقل وكلمة المرور 8 أحرف على الأقل' });
        return;
      }

      // Bumping the version invalidates every previously issued token.
      const nextVer = (claimed?.tokenVersion || 1) + 1;
      const updated = await writeClaimedOwner(newUsername, newPassword, nextVer);
      const token = signSessionToken({ sub: updated.username, role: 'owner', ver: nextVer });
      res.json({ ok: true, token, username: updated.username });
    }),
  );

  app.post(
    '/api/auth/session',
    loginLimiter,
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const awJwt = extractAppwriteToken(req);
      if (!awJwt) {
        res.status(401).json({
          error: 'رمز التحقق من Appwrite مطلوب',
          code: 'AUTH_MISSING',
        });
        return;
      }
      const awUser = await verifyAppwriteJwtIdentity(awJwt);
      if (!awUser) {
        res.status(401).json({
          error: 'انتهت صلاحية رمز Appwrite أو غير صالح — يرجى إعادة تسجيل الدخول',
          code: 'TOKEN_INVALID_OR_EXPIRED',
        });
        return;
      }
      if (!awUser.role) {
        res.status(403).json({
          error: 'هذا الحساب غير مفعّل أو لا يملك صلاحيات الإدارة',
          code: 'ADMIN_ROLE_REQUIRED',
        });
        return;
      }
      const username = awUser.email || awUser.uid;
      const token = signSessionToken({
        sub: username,
        role: awUser.role,
        email: awUser.email,
        uid: awUser.uid,
        src: 'appwrite',
      });
      res.json({
        token,
        role: awUser.role,
        email: awUser.email,
        uid: awUser.uid,
        username,
        expiresAt: Date.now() + TOKEN_TTL_MS,
      });
    }),
  );

  app.get(
    '/api/auth/manager-check',
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const identity = await resolveAdminIdentity(req);
      if (!identity) {
        res.json({ isAdmin: false, role: null });
        return;
      }
      res.json({ isAdmin: true, role: identity.role, email: identity.email, username: identity.username });
    }),
  );

  // --- Public Store Routes ---
  // Lightweight cache version endpoint (0 Appwrite reads inside 15s window; 1 doc read max per 15s)
  app.get('/api/store/cache-version', (_req, res) => {
    if (isAppwriteServerConfigured() && Date.now() - catalogVersionCheckedAt >= VERSION_CHECK_INTERVAL_MS) {
      void checkRemoteCatalogVersion(false);
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({
      version: catalogCacheVersion,
      updatedAt: catalogCacheUpdatedAt,
      remoteUpdatedAt: catalogRemoteUpdatedAt,
      lastReason: catalogCacheLastReason,
      versionSynced: !versionSyncDirty,
      etag: publicCatalogEtagMemo?.etag || null,
    });
  });

  const OFFERS_2027_CATEGORY_KEY = 'cat-fpuv1';
  const DEFAULT_OFFERS_2027_FEATURED_IDS = [
    'Nt-16',
    'NT-8',
    'NT-748',
    'NT-5PV896',
    'NT-4YCQ85',
    'NT-528MQQ',
    'NT-6A1I8Q',
    'NT-4WLL3Q',
  ];

  const deduplicateAndNormalizeProducts = (
    rawProducts: Array<Record<string, unknown>>,
    overrides?: {
      trashedProducts?: Array<{ product: Record<string, unknown> }>;
      permanentlyExcludedIds?: string[];
      outOfStockIds?: string[];
    },
  ): Array<Record<string, unknown>> => {
    const excluded = new Set<string>([
      ...(overrides?.permanentlyExcludedIds || []).map((v) => String(v || '').trim()),
      ...(overrides?.trashedProducts || []).flatMap((t) => [
        String(t.product?.id || '').trim(),
        String(t.product?.sku || '').trim(),
      ]),
    ].filter(Boolean));
    const oosSet = new Set<string>((overrides?.outOfStockIds || []).map((v) => String(v || '').trim()).filter(Boolean));

    const seen = new Set<string>();
    const normalized: Array<Record<string, unknown>> = [];
    for (const raw of rawProducts) {
      if (!raw || typeof raw !== 'object') continue;
      const pid = String(raw.id || raw.sku || '').trim();
      const psku = String(raw.sku || raw.id || '').trim();
      const dedupKey = pid || psku;
      if (!dedupKey || seen.has(dedupKey)) continue;
      if (excluded.has(pid) || excluded.has(psku)) continue;
      seen.add(dedupKey);

      const price = Math.max(0, Number(raw.price) || 0);
      const rawOld =
        raw.oldPrice !== undefined && raw.oldPrice !== null && String(raw.oldPrice).trim() !== ''
          ? Number(raw.oldPrice)
          : NaN;
      const cleanOldPrice = Number.isFinite(rawOld) && rawOld > price ? rawOld : null;

      normalized.push({
        ...raw,
        id: pid || psku,
        sku: psku || pid,
        category: String(raw.category || '').trim() || 'headphones',
        price,
        oldPrice: cleanOldPrice,
        outOfStock: Boolean(raw.outOfStock) || oosSet.has(pid) || oosSet.has(psku),
      });
    }
    return normalized;
  };

  const deduplicateCategoriesList = (
    rawCategories: Array<Record<string, unknown>>,
  ): Array<Record<string, unknown>> => {
    const seen = new Set<string>();
    const out: Array<Record<string, unknown>> = [];
    for (const raw of rawCategories) {
      if (!raw || typeof raw !== 'object') continue;
      const key = String(raw.key || raw.id || '').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        ...raw,
        id: String(raw.id || key).trim(),
        key,
        parent: String(raw.parent || '').trim(),
      });
    }
    return out.sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  };

  const getOffers2027ProductsList = (
    products: Array<Record<string, unknown>>,
    categories: Array<Record<string, unknown>>,
    settings: Record<string, unknown>,
  ): Array<Record<string, unknown>> => {
    const offerCats = new Set<string>([OFFERS_2027_CATEGORY_KEY]);
    for (const c of categories) {
      const key = String(c.key || '').trim();
      const parent = String(c.parent || '').trim();
      if (parent === OFFERS_2027_CATEGORY_KEY && key) {
        offerCats.add(key);
      }
    }
    const rawOfferCfg =
      settings.newYearOffer && typeof settings.newYearOffer === 'object'
        ? (settings.newYearOffer as Record<string, unknown>)
        : null;
    const rawFeatured = Array.isArray(rawOfferCfg?.featuredProductIds)
      ? rawOfferCfg!.featuredProductIds
      : DEFAULT_OFFERS_2027_FEATURED_IDS;
    const featuredRank = new Map<string, number>();
    rawFeatured.forEach((rawId, idx) => {
      const clean = String(rawId || '').trim();
      if (clean && !featuredRank.has(clean)) {
        featuredRank.set(clean, idx);
      }
    });

    const matched = products.filter((p) => {
      const pid = String(p.id || '').trim();
      const psku = String(p.sku || '').trim();
      const catKey = String(p.category || '').trim();
      return offerCats.has(catKey) || (pid && featuredRank.has(pid)) || (psku && featuredRank.has(psku));
    });

    return matched.sort((a, b) => {
      const rA =
        featuredRank.get(String(a.sku || '').trim()) ??
        featuredRank.get(String(a.id || '').trim()) ??
        9999;
      const rB =
        featuredRank.get(String(b.sku || '').trim()) ??
        featuredRank.get(String(b.id || '').trim()) ??
        9999;
      return rA - rB;
    });
  };

  let staticCatalogMemo: {
    mtimeMs: number;
    settings: Record<string, unknown>;
    categories: Array<Record<string, unknown>>;
    products: Array<Record<string, unknown>>;
    exportedAt: string;
  } | null = null;

  let localMediaMapMemo: { loadedAt: number; map: Record<string, string> } | null = null;
  const getLocalMediaMap = (): Record<string, string> => {
    const now = Date.now();
    if (localMediaMapMemo && now - localMediaMapMemo.loadedAt < 60_000) {
      return localMediaMapMemo.map;
    }
    const map: Record<string, string> = {};
    try {
      if (fs.existsSync(PUBLIC_STORE_IMAGES_DIR)) {
        for (const file of fs.readdirSync(PUBLIC_STORE_IMAGES_DIR)) {
          if (file.startsWith('.') || !/\.(webp|png|jpe?g|gif|avif|svg)$/i.test(file)) continue;
          const base = file.replace(/\.[^.]+$/, '');
          if (base && !map[base]) {
            map[base] = `/store-images/${file}`;
          }
        }
      }
    } catch {
      // ignore read errors
    }
    localMediaMapMemo = { loadedAt: now, map };
    return map;
  };

  const rewriteAppwriteUrlToLocalCopy = (rawUrl: unknown, mediaMap: Record<string, string>): unknown => {
    if (typeof rawUrl !== 'string') return rawUrl;
    const trimmed = rawUrl.trim();
    if (!trimmed) return rawUrl;
    const m = trimmed.match(/\/storage\/buckets\/[^/]+\/files\/([^/?#]+)/);
    if (!m) return rawUrl;
    const local = mediaMap[m[1]];
    return local || rawUrl;
  };

  const rewriteCatalogImagesToLocalCopies = (
    settings: Record<string, unknown>,
    categories: Array<Record<string, unknown>>,
    products: Array<Record<string, unknown>>,
  ): {
    settings: Record<string, unknown>;
    categories: Array<Record<string, unknown>>;
    products: Array<Record<string, unknown>>;
  } => {
    const mediaMap = getLocalMediaMap();
    const nextSettings = {
      ...settings,
      logo: rewriteAppwriteUrlToLocalCopy(settings.logo, mediaMap),
      heroImage: rewriteAppwriteUrlToLocalCopy(settings.heroImage, mediaMap),
      ...(Array.isArray(settings.promoOffers)
        ? {
            promoOffers: settings.promoOffers.map((offer) =>
              offer && typeof offer === 'object'
                ? {
                    ...(offer as Record<string, unknown>),
                    mediaUrl: rewriteAppwriteUrlToLocalCopy((offer as Record<string, unknown>).mediaUrl, mediaMap),
                  }
                : offer,
            ),
          }
        : {}),
    };
    const nextCategories = categories.map((c) => ({
      ...c,
      iconImage: rewriteAppwriteUrlToLocalCopy(c.iconImage, mediaMap),
    }));
    const nextProducts = products.map((p) => {
      const nextImg = rewriteAppwriteUrlToLocalCopy(p.image, mediaMap);
      const nextImgs = Array.isArray(p.images)
        ? p.images.map((u) => rewriteAppwriteUrlToLocalCopy(u, mediaMap))
        : p.images;
      return { ...p, image: nextImg, images: nextImgs };
    });
    return { settings: nextSettings, categories: nextCategories, products: nextProducts };
  };

  app.get('/api/store/local-media-map', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.json({ map: getLocalMediaMap() });
  });

  const EMERGENCY_CATALOG_PATH = path.join(ROOT_DIR, 'public', 'catalog-fallback.json');

  const readPublicCatalogSource = () => {
    // Primary source: Appwrite-backed server cache (data/store-db.json hydrated directly from Appwrite Cloud).
    const db = readStoreDb();
    if (isAppwriteServerConfigured() && (db.products?.length > 0 || db.categories?.length > 0)) {
      const effectiveSource: 'appwrite-live' | 'appwrite-cache' | 'offline-fallback' =
        catalogSource === 'offline-fallback'
          ? 'offline-fallback'
          : Date.now() - catalogSyncedAt < 60 * 1000
            ? 'appwrite-live'
            : 'appwrite-cache';
      const overrides = readLocalOverrides();
      const baseCats = deduplicateCategoriesList(db.categories || []);
      const baseProds = deduplicateAndNormalizeProducts(db.products || [], {
        trashedProducts: overrides.trashedProducts,
        permanentlyExcludedIds: overrides.permanentlyExcludedIds,
        outOfStockIds: overrides.outOfStockIds,
      });
      const baseSettings = db.settings || {};
      if (catalogLastErrorWasQuota) {
        const rewritten = rewriteCatalogImagesToLocalCopies(baseSettings, baseCats, baseProds);
        return {
          mtimeMs: 0,
          source: 'offline-fallback' as const,
          ...rewritten,
          exportedAt: catalogLastSyncedIso || db.seededAt || catalogCacheUpdatedAt,
        };
      }
      return {
        mtimeMs: 0,
        source: effectiveSource,
        settings: baseSettings,
        categories: baseCats,
        products: baseProds,
        exportedAt: catalogLastSyncedIso || db.seededAt || catalogCacheUpdatedAt,
      };
    }

    // Emergency read-only recovery ONLY when Appwrite Cloud is unreachable / 402 budget_limit_exceeded
    // and data/store-db.json is empty on a fresh container start. NEVER written to, NEVER marked appwrite-live.
    try {
      if (fs.existsSync(EMERGENCY_CATALOG_PATH)) {
        const stat = fs.statSync(EMERGENCY_CATALOG_PATH);
        if (!staticCatalogMemo || staticCatalogMemo.mtimeMs !== stat.mtimeMs) {
          const parsed = JSON.parse(fs.readFileSync(EMERGENCY_CATALOG_PATH, 'utf8')) as {
            settings?: Record<string, unknown>;
            categories?: Array<Record<string, unknown>>;
            products?: Array<Record<string, unknown>>;
            exportedAt?: string;
          };
          staticCatalogMemo = {
            mtimeMs: stat.mtimeMs,
            settings: parsed.settings || {},
            categories: deduplicateCategoriesList(Array.isArray(parsed.categories) ? parsed.categories : []),
            products: deduplicateAndNormalizeProducts(
              Array.isArray(parsed.products) ? parsed.products : [],
            ),
            exportedAt: String(parsed.exportedAt || catalogCacheUpdatedAt),
          };
        }
        if (staticCatalogMemo.products.length > 0 || staticCatalogMemo.categories.length > 0) {
          const rewritten = rewriteCatalogImagesToLocalCopies(
            staticCatalogMemo.settings,
            staticCatalogMemo.categories,
            staticCatalogMemo.products,
          );
          return {
            mtimeMs: staticCatalogMemo.mtimeMs,
            source: 'offline-fallback' as const,
            ...rewritten,
            exportedAt: staticCatalogMemo.exportedAt,
          };
        }
      }
    } catch {
      // fall through to empty store db
    }

    return {
      mtimeMs: 0,
      source: 'offline-fallback' as const,
      settings: db.settings,
      categories: deduplicateCategoriesList(db.categories || []),
      products: deduplicateAndNormalizeProducts(db.products || []),
      exportedAt: catalogLastSyncedIso || catalogCacheUpdatedAt,
    };
  };

  app.get(
    '/api/store/public',
    asyncHandler(async (req, res) => {
      let cacheStatus = 'memory-hit';
      if (isAppwriteServerConfigured()) {
        const errorBackoff = catalogLastErrorWasQuota ? CATALOG_QUOTA_BACKOFF_MS : CATALOG_ERROR_BACKOFF_MS;
        const canRetryError = !catalogLastErrorAt || Date.now() - catalogLastErrorAt >= errorBackoff;
        if (catalogSyncedAt === 0 && canRetryError) {
          cacheStatus = 'full-sync';
          await syncCatalogFromAppwrite();
        } else if (
          (versionSyncDirty || Date.now() - catalogVersionCheckedAt >= VERSION_CHECK_INTERVAL_MS) &&
          canRetryError
        ) {
          const changed = await checkRemoteCatalogVersion(false);
          cacheStatus = changed ? 'version-sync' : 'version-check-hit';
        }
      }

      if (!publicCatalogEtagMemo || publicCatalogEtagMemo.version !== catalogCacheVersion) {
        const db = readPublicCatalogSource();
        const offers2027Count = getOffers2027ProductsList(db.products, db.categories, db.settings).length;
        const payload = {
          source: db.source,
          quotaExceeded: catalogLastErrorWasQuota,
          appwriteConfigured: isAppwriteServerConfigured(),
          databaseId: APPWRITE_SERVER_CONFIG.databaseId,
          mediaBucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
          settings: db.settings,
          categories: db.categories,
          products: db.products,
          storefrontStats: {
            totalProducts: db.products.length,
            totalCategories: db.categories.length,
            offers2027Count,
          },
          cacheVersion: catalogCacheVersion,
          versionSynced: !versionSyncDirty,
          lastSyncedAt: catalogLastSyncedIso || db.exportedAt || catalogCacheUpdatedAt,
          updatedAt: db.exportedAt || catalogCacheUpdatedAt,
        };
        const payloadJson = JSON.stringify(payload);
        const hash = crypto.createHash('sha256').update(payloadJson).digest('hex').slice(0, 20);
        publicCatalogEtagMemo = {
          version: catalogCacheVersion,
          etag: `"nt-${catalogCacheVersion}-${hash}"`,
          payloadJson,
          byteLength: Buffer.byteLength(payloadJson, 'utf8'),
        };
      }

      const etag = publicCatalogEtagMemo.etag;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate, stale-while-revalidate=60');
      res.setHeader('Vary', 'Accept-Encoding');

      const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
      if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === `W/${etag}`)) {
        appwriteReadStats.catalogRequests304 += 1;
        appwriteReadStats.catalogBytesSaved304 += publicCatalogEtagMemo.byteLength;
        res.setHeader('X-Catalog-Cache', 'etag-304');
        res.status(304).end();
        return;
      }

      appwriteReadStats.catalogRequests200 += 1;
      appwriteReadStats.catalogBytesServed += publicCatalogEtagMemo.byteLength;
      res.setHeader('X-Catalog-Cache', cacheStatus);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(publicCatalogEtagMemo.payloadJson);
    }),
  );

  // Paginated public product catalog endpoint served strictly from Appwrite-hydrated server cache
  app.get(
    '/api/store/products',
    asyncHandler(async (req, res) => {
      const db = readPublicCatalogSource();

      const cat = String(req.query?.cat || 'all').trim();
      const offersMode = String(req.query?.offers || '').trim();
      const q = String(req.query?.q || '').trim().toLowerCase();
      const sort = String(req.query?.sort || 'featured').trim();
      const rawLimit = Number(req.query?.limit);
      const limitCount = Number.isFinite(rawLimit) ? Math.min(48, Math.max(1, Math.floor(rawLimit))) : 12;
      const rawPage = Number(req.query?.page);

      let list =
        offersMode === '2027'
          ? getOffers2027ProductsList(db.products, db.categories, db.settings)
          : [...db.products];

      if (cat && cat !== 'all') {
        const scope = new Set<string>();
        const walk = (key: string) => {
          const clean = key.trim();
          if (!clean || scope.has(clean)) return;
          scope.add(clean);
          for (const c of db.categories) {
            if (String(c.parent || '').trim() === clean) walk(String(c.key || '').trim());
          }
        };
        walk(cat);
        list = list.filter((p) => scope.has(String(p.category || '').trim()));
      }
      if (q) {
        list = list.filter((p) => {
          const catObj = db.categories.find((c) => String(c.key || '').trim() === String(p.category || '').trim());
          const hay = `${p.name || ''} ${p.sku || ''} ${p.desc || ''} ${catObj?.label || ''}`.toLowerCase();
          return hay.includes(q);
        });
      }
      if (sort === 'price_asc') {
        list.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
      } else if (sort === 'price_desc') {
        list.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
      } else if (sort === 'rating') {
        list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
      } else if (offersMode !== '2027') {
        list.sort((a, b) => {
          const sa = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
          const sb = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
          if (sa !== sb) return sa - sb;
          return 0;
        });
      }

      const total = list.length;
      const totalPages = Math.max(1, Math.ceil(total / limitCount));
      const page = Number.isFinite(rawPage) ? Math.min(totalPages, Math.max(1, Math.floor(rawPage))) : 1;
      const start = (page - 1) * limitCount;
      const items = list.slice(start, start + limitCount);

      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, must-revalidate, stale-while-revalidate=300');
      res.json({ items, total, page, limit: limitCount, totalPages });
    }),
  );
  app.post(
    '/api/orders',
    orderCreateLimiter,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const orderNo = String(body.orderNo || '').trim().toUpperCase();
      const customerIn = (body.customer || {}) as Record<string, unknown>;
      const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];

      if (!ORDER_NO_RE.test(orderNo) || rawItems.length === 0 || rawItems.length > 50) {
        res.status(400).json({ error: 'بيانات الطلب غير مكتملة' });
        return;
      }

      const customer = {
        name: str(customerIn.name, 120),
        phone: str(customerIn.phone, 30),
        city: str(customerIn.city, 80),
        address: str(customerIn.address, 300),
        notes: str(customerIn.notes, 500),
      };
      if (!customer.name || !customer.city || !customer.address || normalizePhoneDigits(customer.phone).length < 7) {
        res.status(400).json({ error: 'بيانات العميل مطلوبة' });
        return;
      }

      const paymentProof = String(body.paymentProof || '');
      if (
        paymentProof.length > 3_000_000 ||
        (paymentProof.startsWith('data:') && !paymentProof.startsWith('data:image/'))
      ) {
        res.status(400).json({ error: 'إثبات الدفع غير صالح أو كبير جدًا' });
        return;
      }

      // customerUid is trusted ONLY if proven by a verified Appwrite JWT.
      // All awaits happen BEFORE reading the DB so read -> write stays synchronous.
      let customerUid = '';
      const awToken = extractAppwriteToken(req);
      if (awToken) {
        const awUser = await verifyAppwriteJwtIdentity(awToken);
        if (awUser?.emailVerified) customerUid = awUser.uid;
      }
      if (isAppwriteServerConfigured() && catalogSyncedAt === 0) {
        await syncCatalogFromAppwrite();
      }
      const db = readStoreDb();
      const staticCatalog = readPublicCatalogSource();
      if (staticCatalog.products.length > 0 && staticCatalog.products.length >= db.products.length) {
        db.products = staticCatalog.products;
        if (staticCatalog.categories.length > 0) db.categories = staticCatalog.categories;
      }
      if (Object.keys(staticCatalog.settings).length > 0) {
        db.settings = { ...db.settings, ...staticCatalog.settings };
      }
      const orderOverrides = readLocalOverrides();
      const blockedIds = new Set<string>([
        ...orderOverrides.permanentlyExcludedIds,
        ...orderOverrides.trashedProducts.flatMap((t) => [
          String(t.product?.id || '').trim(),
          String(t.product?.sku || '').trim(),
        ]),
      ]);
      const outOfStockSet = new Set<string>(orderOverrides.outOfStockIds);

      // Never overwrite an existing order.
      const existing = db.orders.find((o) => String(o.orderNo || '').toUpperCase() === orderNo);
      if (existing) {
        res.setHeader('Cache-Control', 'no-store, private');
        const existingUid = typeof existing.customerUid === 'string' ? existing.customerUid.trim() : '';
        if (existingUid) {
          if (customerUid && customerUid === existingUid) {
            res.status(200).json({ tracking: buildPublicTracking(existing) });
            return;
          }
          res.status(409).json({ error: 'رقم الطلب مستخدم بالفعل، يرجى إعادة إرسال الطلب برقم جديد' });
          return;
        }
        const existingPhone = normalizePhoneDigits(
          String(((existing.customer || {}) as Record<string, unknown>).phone || ''),
        );
        if (phonesMatch(normalizePhoneDigits(customer.phone), existingPhone)) {
          // Idempotent retry from the same guest customer: return the original, change nothing.
          res.status(200).json({ tracking: buildPublicTracking(existing) });
          return;
        }
        res.status(409).json({ error: 'رقم الطلب مستخدم بالفعل، يرجى إعادة إرسال الطلب برقم جديد' });
        return;
      }

      // Prices are ALWAYS computed from the server catalog.
      const verifiedItems: Array<Record<string, unknown>> = [];
      let subtotal = 0;
      let totalItemsCount = 0;
      for (const rawItem of rawItems) {
        const ref = String(rawItem?.id ?? rawItem?.sku ?? rawItem?.productId ?? '').trim();
        const refLower = ref.toLowerCase();
        const qty = Math.floor(Number(rawItem?.qty));
        if (!ref || !Number.isFinite(qty) || qty < 1 || qty > 100) {
          res.status(400).json({ error: 'كمية أو معرف أحد المنتجات غير صالح' });
          return;
        }
        const prod =
          db.products.find((p) => String(p.id || '').trim() === ref || String(p.sku || '').trim() === ref) ||
          db.products.find(
            (p) =>
              String(p.id || '').trim().toLowerCase() === refLower ||
              String(p.sku || '').trim().toLowerCase() === refLower,
          );
        if (!prod) {
          res.status(400).json({ error: 'أحد المنتجات في السلة لم يعد متوفرًا في المتجر' });
          return;
        }
        const prodId = String(prod.id || '').trim();
        const prodSku = String(prod.sku || '').trim();
        if (blockedIds.has(prodId) || blockedIds.has(prodSku)) {
          res.status(400).json({ error: `المنتج "${String(prod.name || prodSku)}" غير متاح للطلب حاليًا` });
          return;
        }
        if (prod.outOfStock === true || outOfStockSet.has(prodId) || outOfStockSet.has(prodSku)) {
          res.status(400).json({ error: `نفد مخزون المنتج "${String(prod.name || prodSku)}" حاليًا` });
          return;
        }
        const unitPrice = Number(prod.price) || 0;
        subtotal += unitPrice * qty;
        totalItemsCount += qty;
        verifiedItems.push({
          id: String(prod.id || prod.sku),
          sku: String(prod.sku || prod.id),
          name: String(prod.name || ''),
          price: unitPrice,
          qty,
          image: sanitizePublicMediaUrl(prod.image),
        });
      }

      const deliveryKey = str(body.deliveryKey, 60);
      const delivery = computeDelivery(
        db.settings,
        deliveryKey,
        subtotal,
        str(body.deliveryLabel, 120),
        str(body.deliveryDays, 60),
      );

      const now = new Date().toISOString();
      const cleanOrder: Record<string, unknown> = {
        id: orderNo,
        orderNo,
        customerUid,
        items: verifiedItems,
        itemsCount: totalItemsCount,
        subtotal,
        delivery: delivery.fee,
        total: subtotal + delivery.fee,
        deliveryKey,
        deliveryLabel: delivery.label,
        deliveryDays: delivery.days,
        customer,
        payment: str(body.payment || 'cod', 40),
        paymentLabel: str(body.paymentLabel, 80),
        paymentRef: str(body.paymentRef, 120),
        paymentProof,
        paymentVerified: false,
        status: 'pending',
        placedAt: now, // server time, not client time
        updatedAt: now,
      };

      db.orders.unshift(cleanOrder);
      writeStoreDb(db);

      let persistedToAppwrite = false;
      if (isAppwriteServerConfigured()) {
        try {
          await saveAppwriteOrderFromServer(cleanOrder as unknown as Order);
          persistedToAppwrite = true;
        } catch (err) {
          console.error('[orders] Failed to persist order to Appwrite:', err);
        }
      }

      res.setHeader('Cache-Control', 'no-store, private');
      res.status(201).json({
        tracking: buildPublicTracking(cleanOrder),
        persistedToAppwrite,
      });
    }),
  );

  // Explicit protection: listing ALL orders requires verified Admin/Owner session on the server.
  app.get(
    '/api/orders',
    requireAdmin,
    asyncHandler(async (_req: AuthedRequest, res) => {
      const db = readStoreDb();
      let orders = Array.isArray(db.orders) ? [...db.orders] : [];
      if (isAppwriteServerConfigured()) {
        try {
          const remoteOrders = await listAppwriteOrdersFromServer();
          if (remoteOrders.length > 0) {
            const byNo = new Map<string, Record<string, unknown>>();
            for (const o of orders) {
              const k = String(o.orderNo || o.id || '').trim().toUpperCase();
              if (k) byNo.set(k, o);
            }
            let added = false;
            for (const ro of remoteOrders) {
              const k = String(ro.orderNo || ro.id || '').trim().toUpperCase();
              if (!k) continue;
              if (!byNo.has(k)) added = true;
              byNo.set(k, ro as unknown as Record<string, unknown>);
            }
            orders = [...byNo.values()].sort(
              (a, b) =>
                new Date(String(b.placedAt || 0)).getTime() - new Date(String(a.placedAt || 0)).getTime(),
            );
            if (added) {
              db.orders = orders;
              writeStoreDb(db);
            }
          }
        } catch (err) {
          console.warn('[orders] Could not merge Appwrite orders, serving server store:', err);
        }
      }
      res.setHeader('Cache-Control', 'no-store, private');
      res.json({ orders });
    }),
  );

  // Verified customer endpoint: returns ONLY orders owned by the signed-in user's verified uid.
  app.get(
    '/api/customer/orders',
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const awToken = extractAppwriteToken(req);
      if (!awToken) {
        res.status(401).json({ error: 'يرجى تسجيل الدخول بحسابك لاستعراض طلباتك' });
        return;
      }
      const awUser = await verifyAppwriteJwtIdentity(awToken);
      if (!awUser || !awUser.emailVerified || !awUser.uid) {
        res.status(401).json({ error: 'جلسة المستخدم غير صالحة أو البريد غير موثّق' });
        return;
      }
      const uid = String(awUser.uid || '').trim();
      const db = readStoreDb();
      const byNo = new Map<string, Record<string, unknown>>();
      for (const o of db.orders) {
        if (String(o.customerUid || '').trim() !== uid) continue;
        const no = String(o.orderNo || o.id || '').trim().toUpperCase();
        if (!no) continue;
        byNo.set(no, {
          ...buildPublicTracking(o),
          id: String(o.id || no),
          orderNo: no,
          customerUid: uid,
        });
      }
      if (isAppwriteServerConfigured()) {
        try {
          const remoteMine = await listAppwriteCustomerOrdersFromServer(uid);
          for (const ro of remoteMine) {
            if (String(ro.customerUid || '').trim() !== uid) continue;
            const no = String(ro.orderNo || ro.id || '').trim().toUpperCase();
            if (!no) continue;
            byNo.set(no, {
              ...buildPublicTracking(ro as unknown as Record<string, unknown>),
              id: String(ro.id || no),
              orderNo: no,
              customerUid: uid,
            });
          }
        } catch {
          // Fall back to server store snapshot scoped strictly to uid
        }
      }
      const mine = [...byNo.values()].sort(
        (a, b) => new Date(String(b.placedAt || 0)).getTime() - new Date(String(a.placedAt || 0)).getTime(),
      );
      res.json({ orders: mine });
    }),
  );

  app.get(
    '/api/orders/track/:orderNo',
    orderTrackLimiter,
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const rawOrderNo = String(req.params.orderNo || '').trim().toUpperCase();
      if (!ORDER_NO_RE.test(rawOrderNo)) {
        res.status(400).json({ error: 'صيغة رقم الطلب غير صحيحة (مثال: NT-261127-1234)' });
        return;
      }
      const db = readStoreDb();
      const found = db.orders.find((o) => String(o.orderNo || '').toUpperCase() === rawOrderNo);

      let allowed = false;
      if (found) {
        const adminIdentity = await resolveAdminIdentity(req);
        allowed = Boolean(adminIdentity) || (await verifyCustomerOrderOwnership(req, found));
      }
      // Identical response for "not found" and "unauthorized" -> no order-number enumeration.
      if (!found || !allowed) {
        res.status(404).json({ error: 'لم يتم العثور على طلب بهذا الرقم وبيانات التحقق' });
        return;
      }
      res.json({ tracking: buildPublicTracking(found) });
    }),
  );

  // Single-order GET: Admins get full order; verified owners get sanitized tracking view; others get 404.
  app.get(
    '/api/orders/:orderNo',
    orderTrackLimiter,
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const rawOrderNo = String(req.params.orderNo || '').trim().toUpperCase();
      if (!ORDER_NO_RE.test(rawOrderNo)) {
        res.status(404).json({ error: 'لم يتم العثور على طلب بهذا الرقم وبيانات التحقق' });
        return;
      }
      const db = readStoreDb();
      const found = db.orders.find((o) => String(o.orderNo || '').toUpperCase() === rawOrderNo);
      if (!found) {
        res.status(404).json({ error: 'لم يتم العثور على طلب بهذا الرقم وبيانات التحقق' });
        return;
      }
      const adminIdentity = await resolveAdminIdentity(req);
      if (adminIdentity) {
        res.json({ order: found });
        return;
      }
      const isOwner = await verifyCustomerOrderOwnership(req, found);
      if (!isOwner) {
        res.status(404).json({ error: 'لم يتم العثور على طلب بهذا الرقم وبيانات التحقق' });
        return;
      }
      res.json({ tracking: buildPublicTracking(found) });
    }),
  );

  app.post(
    '/api/orders/:orderNo/cancel',
    orderCancelLimiter,
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const rawOrderNo = String(req.params.orderNo || '').trim().toUpperCase();
      if (!ORDER_NO_RE.test(rawOrderNo)) {
        res.status(400).json({ error: 'معرف الطلب غير صالح' });
        return;
      }
      const findIdx = (d: StoreDb) =>
        d.orders.findIndex((o) => String(o.orderNo || '').toUpperCase() === rawOrderNo);

      const first = readStoreDb();
      const firstIdx = findIdx(first);
      if (firstIdx < 0 || !(await verifyCustomerOrderOwnership(req, first.orders[firstIdx]))) {
        res.status(404).json({ error: 'لم يتم العثور على الطلب أو بيانات التحقق غير صحيحة' });
        return;
      }

      // Re-read AFTER the await so we never write back a stale snapshot.
      const db = readStoreDb();
      const idx = findIdx(db);
      if (idx < 0) {
        res.status(404).json({ error: 'الطلب غير موجود' });
        return;
      }
      const order = db.orders[idx];
      const status = String(order.status || 'pending');
      if (status === 'cancelled') {
        res.json({ tracking: buildPublicTracking(order) });
        return;
      }
      if (status !== 'pending' && status !== 'new' && status !== 'preparing') {
        res.status(400).json({ error: 'لا يمكن إلغاء الطلب بعد شحنه أو إتمامه' });
        return;
      }
      db.orders[idx] = { ...order, status: 'cancelled', updatedAt: new Date().toISOString() };
      writeStoreDb(db);
      if (isAppwriteServerConfigured()) {
        await updateAppwriteOrderFromServer(rawOrderNo, { status: 'cancelled' }).catch((err) => {
          console.warn('[orders] Failed to cancel order in Appwrite:', err);
        });
      }
      res.json({ tracking: buildPublicTracking(db.orders[idx]) });
    }),
  );

  // Customers cannot permanently delete orders; they can only cancel.
  app.delete('/api/orders/:orderNo', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.status(403).json({ error: 'لا يمكن للعميل حذف الطلب نهائياً، يمكنك إلغاء الطلب فقط.' });
  });

  // --- Protected Admin Routes ---
  app.get(
    '/api/admin/catalog',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const overrides = readLocalOverrides();
      const trashFilter = {
        trashedProducts: overrides.trashedProducts,
        permanentlyExcludedIds: overrides.permanentlyExcludedIds,
        outOfStockIds: overrides.outOfStockIds,
      };
      if (isAppwriteServerConfigured()) {
        if (forceRefresh || catalogSyncedAt === 0) {
          catalogSyncedAt = 0;
          catalogLastErrorAt = 0;
          await resolveActiveDatabaseId();
          appwriteReadStats.fullCatalogScans += 1;
          const snap = await fetchAppwriteCatalogSnapshot();
          appwriteReadStats.fullCatalogDocsRead +=
            snap.products.length + snap.categories.length + (snap.settings ? 1 : 0);
          const db = readStoreDb();
          if (snap.settings) {
            db.settings = { ...db.settings, ...snap.settings };
            const rUpd = (snap.settings as unknown as Record<string, unknown>).updatedAt;
            if (typeof rUpd === 'string' && rUpd.trim()) {
              catalogRemoteUpdatedAt = rUpd.trim();
            }
          }
          if (snap.categories.length > 0) {
            db.categories = (snap.categories as unknown as Array<Record<string, unknown>>).map((c) => ({
              ...c,
              id: String(c.id || c.key || '').trim(),
              key: String(c.key || c.id || '').trim(),
              parent: String(c.parent || '').trim(),
            }));
          }
          if (snap.products.length > 0) {
            db.products = deduplicateAndNormalizeProducts(
              snap.products as unknown as Array<Record<string, unknown>>,
              trashFilter,
            );
          }
          writeStoreDb(db);
          staticCatalogMemo = null;
          publicCatalogEtagMemo = null;
          catalogSyncedAt = Date.now();
          catalogVersionCheckedAt = Date.now();
          catalogLastSyncedIso = new Date().toISOString();
          catalogSource = 'appwrite-live';
          catalogLastErrorWasQuota = false;
          res.setHeader('X-Catalog-Cache', 'full-sync');
          res.json({
            source: 'appwrite-live',
            settings: db.settings,
            categories: deduplicateCategoriesList(db.categories || []),
            products: deduplicateAndNormalizeProducts(db.products || [], trashFilter),
            trashedProducts: overrides.trashedProducts,
            cacheVersion: catalogCacheVersion,
            versionSynced: !versionSyncDirty,
            syncedAt: catalogLastSyncedIso,
          });
          return;
        }
        // Serve warm server cache; check only 1 doc (store_settings/main.updatedAt) max once per 15s
        const changed = await checkRemoteCatalogVersion(false);
        const db = readStoreDb();
        res.setHeader('X-Catalog-Cache', changed ? 'version-sync' : 'memory-hit');
        res.json({
          source: catalogSource,
          settings: db.settings,
          categories: deduplicateCategoriesList(db.categories || []),
          products: deduplicateAndNormalizeProducts(db.products || [], trashFilter),
          trashedProducts: overrides.trashedProducts,
          cacheVersion: catalogCacheVersion,
          versionSynced: !versionSyncDirty,
          syncedAt: catalogLastSyncedIso || catalogCacheUpdatedAt,
        });
        return;
      }
      const db = readStoreDb();
      res.json({
        source: 'offline-fallback',
        settings: db.settings,
        categories: deduplicateCategoriesList(db.categories || []),
        products: deduplicateAndNormalizeProducts(db.products || [], trashFilter),
        trashedProducts: overrides.trashedProducts,
        cacheVersion: catalogCacheVersion,
        versionSynced: !versionSyncDirty,
        syncedAt: catalogLastSyncedIso || new Date().toISOString(),
      });
    }),
  );

  app.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res) => {
    const db = readStoreDb();
    res.setHeader('Cache-Control', 'no-store, private');
    res.json({ identity: req.authIdentity, orders: db.orders, managers: db.managers });
  });

  app.post(
    '/api/admin/cache/invalidate',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const reason = String(req.body?.reason || 'manual').trim().slice(0, 64);
      const forceResync = req.body?.forceResync !== false;
      const result = bumpCatalogCacheVersion(reason, forceResync);
      const syncRes = await stampCatalogVersionInAppwrite(reason, result.updatedAt);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, ...result, versionSynced: syncRes.versionSynced, syncWarning: syncRes.error || undefined });
    }),
  );

  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req: AuthedRequest, res) => {
      const db = readStoreDb();
      const patch = sanitizeSettingsPatch(req.body, db.settings, req.authIdentity?.role === 'owner');
      const nextSettings = { ...db.settings, ...patch, updatedAt: new Date().toISOString() };
      if (isAppwriteServerConfigured()) {
        await saveAppwriteSettingsFromServer(nextSettings as unknown as Partial<StoreSettings>);
      }
      db.settings = nextSettings;
      writeStoreDb(db);
      staticCatalogMemo = null;
      catalogSource = isAppwriteServerConfigured() ? 'appwrite-live' : 'offline-fallback';
      catalogLastSyncedIso = nextSettings.updatedAt;
      catalogSyncedAt = Date.now();
      const bumped = bumpCatalogCacheVersion('settings-updated', false);
      const syncRes = await stampCatalogVersionInAppwrite('settings-updated', nextSettings.updatedAt);
      res.json({
        settings: db.settings,
        persistedToAppwrite: isAppwriteServerConfigured(),
        cacheVersion: bumped.version,
        versionSynced: syncRes.versionSynced,
        syncWarning: syncRes.error || undefined,
      });
    }),
  );

  app.post(
    '/api/admin/products',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const prod = sanitizeProduct(req.body);
      if (!prod) {
        res.status(400).json({ error: 'اسم المنتج والكود والسعر مطلوبة وبصيغة صحيحة' });
        return;
      }
      const db = readStoreDb();
      const byIdIdx = hasId(prod.id) ? db.products.findIndex((p) => p.id === prod.id) : -1;
      const idx = byIdIdx >= 0 ? byIdIdx : db.products.findIndex((p) => p.sku === prod.sku);
      const existing = idx >= 0 ? db.products[idx] : null;
      const now = new Date().toISOString();
      const resolvedId = String(prod.id || existing?.id || prod.sku).trim();
      const resolvedSku = String(prod.sku || existing?.sku || resolvedId).trim();
      const resolvedOutOfStock = Boolean(prod.outOfStock);
      const record: Record<string, unknown> = {
        ...prod,
        id: resolvedId,
        sku: resolvedSku,
        outOfStock: resolvedOutOfStock,
        createdAt: existing ? (existing.createdAt ?? prod.createdAt ?? now) : (prod.createdAt || now),
      };
      if (
        typeof prod.sortOrder === 'number' &&
        Number.isFinite(prod.sortOrder)
      ) {
        record.sortOrder = Math.round(prod.sortOrder);
      } else if (existing && typeof existing.sortOrder === 'number' && Number.isFinite(existing.sortOrder)) {
        record.sortOrder = Math.round(existing.sortOrder);
      }
      if (existing) {
        if ((!Number(prod.rating) || Number(prod.rating) <= 0) && Number(existing.rating) > 0) {
          record.rating = Number(existing.rating);
        }
        if ((!Number(prod.ownerRating) || Number(prod.ownerRating) <= 0) && Number(existing.ownerRating) > 0) {
          record.ownerRating = Number(existing.ownerRating);
        }
        if ((!Number(prod.reviewCount) || Number(prod.reviewCount) <= 0) && Number(existing.reviewCount) > 0) {
          record.reviewCount = Number(existing.reviewCount);
        }
      }

      const overrides = readLocalOverrides();
      const oosSet = new Set<string>(overrides.outOfStockIds);
      if (resolvedOutOfStock) {
        oosSet.add(resolvedId);
        if (resolvedSku) oosSet.add(resolvedSku);
      } else {
        oosSet.delete(resolvedId);
        if (resolvedSku) oosSet.delete(resolvedSku);
      }
      overrides.outOfStockIds = Array.from(oosSet);
      writeLocalOverrides(overrides);

      let appwriteResult: { docId: string; created: boolean } | null = null;
      if (isAppwriteServerConfigured()) {
        appwriteResult = await upsertAppwriteProductFromServer(record as unknown as Product);
      }
      if (idx >= 0) {
        db.products[idx] = record;
      } else {
        db.products.unshift(record);
      }
      writeStoreDb(db);
      staticCatalogMemo = null;
      catalogSource = isAppwriteServerConfigured() ? 'appwrite-live' : 'offline-fallback';
      catalogLastSyncedIso = now;
      catalogSyncedAt = Date.now();
      const bumped = bumpCatalogCacheVersion(idx >= 0 ? 'product-updated' : 'product-added', false);
      const syncRes = await stampCatalogVersionInAppwrite(idx >= 0 ? 'product-updated' : 'product-added', now);
      res.json({
        product: record,
        persistedToAppwrite: isAppwriteServerConfigured(),
        docId: appwriteResult?.docId || null,
        cacheVersion: bumped.version,
        versionSynced: syncRes.versionSynced,
        syncWarning: syncRes.error || undefined,
      });
    }),
  );

  const collectProductMediaUrls = (product: Record<string, unknown> | undefined | null): string[] => {
    if (!product || typeof product !== 'object') return [];
    const urls: string[] = [];
    if (typeof product.image === 'string' && product.image.trim()) urls.push(product.image.trim());
    if (Array.isArray(product.images)) {
      for (const item of product.images) {
        if (typeof item === 'string' && item.trim()) urls.push(item.trim());
      }
    }
    return Array.from(new Set(urls));
  };

  const collectAllActiveMediaUrls = (
    products: Array<Record<string, unknown>>,
    categories: Array<Record<string, unknown>>,
    settings: Record<string, unknown> | undefined,
  ): string[] => {
    const refs = new Set<string>();
    for (const p of products) {
      for (const u of collectProductMediaUrls(p)) refs.add(u);
    }
    for (const c of categories) {
      if (typeof c?.iconImage === 'string' && c.iconImage.trim()) refs.add(c.iconImage.trim());
    }
    if (settings && typeof settings === 'object') {
      for (const key of ['logo', 'heroImage']) {
        const val = settings[key];
        if (typeof val === 'string' && val.trim()) refs.add(val.trim());
      }
      if (Array.isArray(settings.promoOffers)) {
        for (const offer of settings.promoOffers) {
          if (offer && typeof offer === 'object') {
            const mediaUrl = (offer as Record<string, unknown>).mediaUrl;
            if (typeof mediaUrl === 'string' && mediaUrl.trim()) refs.add(mediaUrl.trim());
          }
        }
      }
      if (settings.newYearOffer && typeof settings.newYearOffer === 'object') {
        const bannerImage = (settings.newYearOffer as Record<string, unknown>).bannerImage;
        if (typeof bannerImage === 'string' && bannerImage.trim()) refs.add(bannerImage.trim());
      }
    }
    return Array.from(refs);
  };

  app.delete(
    '/api/admin/products/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = str(req.params.id, 128);
      if (!id) {
        res.status(400).json({ error: 'معرّف المنتج مطلوب' });
        return;
      }
      const dbBefore = readStoreDb();
      const targetProd =
        dbBefore.products.find((p) => p.id === id) ||
        dbBefore.products.find((p) => p.sku === id);
      const candidateUrls = collectProductMediaUrls(targetProd);

      let deletedInAppwrite = false;
      if (isAppwriteServerConfigured()) {
        const delRes = await deleteAppwriteProductFromServer(id);
        deletedInAppwrite = delRes.deleted;
      }
      const db = readStoreDb();
      const matchedById = db.products.some((p) => p.id === id);
      db.products = db.products.filter((p) => (matchedById ? p.id !== id : p.sku !== id));
      writeStoreDb(db);

      let mediaCleanup: { deleted: number; skippedShared: number; failed: number } | undefined;
      if (isAppwriteServerConfigured() && candidateUrls.length > 0) {
        const activeRefs = collectAllActiveMediaUrls(db.products, db.categories, db.settings);
        mediaCleanup = await cleanupUnreferencedAppwriteFiles(candidateUrls, activeRefs);
      }

      staticCatalogMemo = null;
      catalogSource = isAppwriteServerConfigured() ? 'appwrite-live' : 'offline-fallback';
      catalogLastSyncedIso = new Date().toISOString();
      catalogSyncedAt = Date.now();
      const bumped = bumpCatalogCacheVersion('product-deleted', false);
      const syncRes = await stampCatalogVersionInAppwrite('product-deleted', catalogLastSyncedIso);
      res.json({
        ok: true,
        deletedInAppwrite,
        persistedToAppwrite: isAppwriteServerConfigured(),
        mediaCleanup,
        cacheVersion: bumped.version,
        versionSynced: syncRes.versionSynced,
        syncWarning: syncRes.error || undefined,
      });
    }),
  );

  app.post(
    '/api/admin/categories',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const cat = sanitizeCategory(req.body);
      if (!cat) {
        res.status(400).json({ error: 'اسم التصنيف والمفتاح مطلوبان' });
        return;
      }
      if (isAppwriteServerConfigured()) {
        await upsertAppwriteCategoryFromServer(cat as unknown as Category);
      }
      const db = readStoreDb();
      const idx = db.categories.findIndex(
        (c) => (hasId(cat.id) && c.id === cat.id) || c.key === cat.key,
      );
      if (idx >= 0) {
        db.categories[idx] = cat;
      } else {
        db.categories.push(cat);
      }
      writeStoreDb(db);
      staticCatalogMemo = null;
      catalogSource = isAppwriteServerConfigured() ? 'appwrite-live' : 'offline-fallback';
      catalogLastSyncedIso = new Date().toISOString();
      catalogSyncedAt = Date.now();
      const bumpedCat = bumpCatalogCacheVersion('category-updated', false);
      const syncResCat = await stampCatalogVersionInAppwrite('category-updated', catalogLastSyncedIso);
      res.json({
        category: cat,
        persistedToAppwrite: isAppwriteServerConfigured(),
        cacheVersion: bumpedCat.version,
        versionSynced: syncResCat.versionSynced,
        syncWarning: syncResCat.error || undefined,
      });
    }),
  );

  app.delete(
    '/api/admin/categories/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = str(req.params.id, 128);
      if (!id) {
        res.status(400).json({ error: 'معرّف التصنيف مطلوب' });
        return;
      }
      if (isAppwriteServerConfigured()) {
        await deleteAppwriteCategoryFromServer(id);
      }
      const db = readStoreDb();
      db.categories = db.categories.filter((c) => c.id !== id && c.key !== id);
      writeStoreDb(db);
      staticCatalogMemo = null;
      catalogSource = isAppwriteServerConfigured() ? 'appwrite-live' : 'offline-fallback';
      catalogLastSyncedIso = new Date().toISOString();
      catalogSyncedAt = Date.now();
      const bumpedCatDel = bumpCatalogCacheVersion('category-deleted', false);
      const syncResCatDel = await stampCatalogVersionInAppwrite('category-deleted', catalogLastSyncedIso);
      res.json({
        ok: true,
        persistedToAppwrite: isAppwriteServerConfigured(),
        cacheVersion: bumpedCatDel.version,
        versionSynced: syncResCatDel.versionSynced,
        syncWarning: syncResCatDel.error || undefined,
      });
    }),
  );

  app.patch(
    '/api/admin/orders/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const id = String(req.params.id || '').trim();
      const patch = (req.body || {}) as { status?: string; paymentVerified?: boolean };
      const db = readStoreDb();
      const idx = db.orders.findIndex((o) => o.id === id || o.orderNo === id);
      if (idx < 0) {
        res.status(404).json({ error: 'الطلب غير موجود' });
        return;
      }
      if (
        patch.status &&
        !['pending', 'new', 'pending_deposit', 'paid', 'preparing', 'shipped', 'done', 'incomplete', 'cancelled'].includes(
          patch.status,
        )
      ) {
        res.status(400).json({ error: 'حالة الطلب غير صالحة' });
        return;
      }
      db.orders[idx] = {
        ...db.orders[idx],
        ...(patch.status ? { status: patch.status } : {}),
        ...(typeof patch.paymentVerified === 'boolean' ? { paymentVerified: patch.paymentVerified } : {}),
        updatedAt: new Date().toISOString(),
      };
      writeStoreDb(db);
      if (isAppwriteServerConfigured()) {
        await updateAppwriteOrderFromServer(id, patch).catch((err) => {
          console.warn('[orders] Failed to update order in Appwrite:', err);
        });
      }
      res.json({ order: db.orders[idx] });
    }),
  );

  app.delete(
    '/api/admin/orders/:id',
    requireOwner,
    asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      const id = String(req.params.id || '').trim();
      const db = readStoreDb();
      const before = db.orders.length;
      db.orders = db.orders.filter((o) => o.id !== id && o.orderNo !== id);
      if (db.orders.length === before) {
        res.status(404).json({ error: 'الطلب غير موجود' });
        return;
      }
      writeStoreDb(db);
      if (isAppwriteServerConfigured()) {
        await deleteAppwriteOrderFromServer(id).catch((err) => {
          console.warn('[orders] Failed to delete order in Appwrite:', err);
        });
      }
      res.json({ ok: true, id });
    }),
  );

  app.post('/api/admin/managers', requireOwner, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = str(req.body?.name, 100);
    if (!/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email)) {
      res.status(400).json({ error: 'أدخل بريدًا إلكترونيًا صحيحًا' });
      return;
    }
    const db = readStoreDb();
    const record: ManagerRecord = {
      email,
      name: name || email.split('@')[0],
      role: 'manager',
      active: req.body?.active !== false,
      createdAt: new Date().toISOString(),
    };
    const idx = db.managers.findIndex((m) => m.email.toLowerCase() === email);
    if (idx >= 0) {
      db.managers[idx] = { ...db.managers[idx], ...record };
    } else {
      db.managers.push(record);
    }
    writeStoreDb(db);
    res.json({ managers: db.managers });
  });

  app.delete('/api/admin/managers/:email', requireOwner, (req, res) => {
    const email = safeDecode(req.params.email).toLowerCase();
    const db = readStoreDb();
    db.managers = db.managers.filter((m) => m.email.toLowerCase() !== email);
    writeStoreDb(db);
    res.json({ managers: db.managers });
  });

  app.post(
    '/api/admin/reset',
    requireOwner,
    asyncHandler(async (_req, res) => {
      const current = readStoreDb();
      const seed = loadSeedData();
      const nextDb: StoreDb = { ...seed, orders: current.orders, managers: current.managers };
      writeStoreDb(nextDb);
      staticCatalogMemo = null;
      catalogSyncedAt = Date.now();
      catalogLastSyncedIso = new Date().toISOString();
      const bumped = bumpCatalogCacheVersion('admin-reset', false);
      const syncRes = await stampCatalogVersionInAppwrite('admin-reset', catalogLastSyncedIso);
      res.json({
        settings: nextDb.settings,
        categories: nextDb.categories,
        products: nextDb.products,
        cacheVersion: bumped.version,
        versionSynced: syncRes.versionSynced,
        syncWarning: syncRes.error || undefined,
      });
    }),
  );

  // --- Promotional Media Upload (Video / Image up to 15MB) ---
  // requireAdmin runs BEFORE the 22mb parser so anonymous callers can't make us buffer 22MB.
  app.post('/api/admin/promo-media', requireAdmin, express.json({ limit: '22mb' }), (req, res) => {
    const dataUrl = String(req.body?.dataUrl || '');
    const marker = ';base64,';
    const markerIdx = dataUrl.indexOf(marker);
    if (!dataUrl.startsWith('data:') || markerIdx < 0 || markerIdx > 100) {
      res.status(400).json({ error: 'صيغة الملف غير مدعومة' });
      return;
    }
    const mime = dataUrl.slice(5, markerIdx).toLowerCase();
    const ext = ALLOWED_PROMO_MIME_EXT[mime];
    if (!ext) {
      res.status(400).json({ error: 'نوع الملف غير مسموح (استخدم MP4 أو WebM أو صورة)' });
      return;
    }
    const buffer = Buffer.from(dataUrl.slice(markerIdx + marker.length), 'base64');
    if (!buffer.length || buffer.length > 15 * 1024 * 1024) {
      res.status(400).json({ error: 'حجم الملف يجب ألا يتجاوز 15 ميجابايت' });
      return;
    }
    if (!matchesSignature(mime, buffer)) {
      res.status(400).json({ error: 'محتوى الملف لا يطابق نوعه' });
      return;
    }
    ensureDataDir();
    if (!fs.existsSync(PROMO_MEDIA_DIR)) {
      fs.mkdirSync(PROMO_MEDIA_DIR, { recursive: true });
    }
    const filename = `promo-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(PROMO_MEDIA_DIR, filename), buffer);
    res.json({ url: `/promo-media/${filename}`, mediaType: mime.startsWith('video/') ? 'video' : 'image' });
  });

  app.get('/promo-media/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^promo-[a-z0-9\-]+\.(mp4|webm|mov|jpg|png|webp|gif)$/i.test(filename)) {
      res.status(404).end();
      return;
    }
    const filePath = path.join(PROMO_MEDIA_DIR, filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    res.sendFile(filePath);
  });

  // --- Direct Public Store Media Upload (saves directly to public/store-images & dist/store-images) ---
  const PUBLIC_STORE_IMAGES_DIR = path.resolve(ROOT_DIR, 'public', 'store-images');
  const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
  const DIST_STORE_DIR = path.resolve(ROOT_DIR, 'dist-store');
  const DIST_STORE_IMAGES_DIR = path.resolve(DIST_DIR, 'store-images');
  const getExistingDistDirs = () => [DIST_DIR, DIST_STORE_DIR].filter((d) => fs.existsSync(d));
  const ALLOWED_STORE_IMAGE_MIME: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
  };
  const ALLOWED_MEDIA_FOLDERS = new Set(['products', 'categories', 'branding', 'offers']);

  const sanitizePublicMediaUrl = (raw: unknown): string => {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (val.startsWith('/') && !val.startsWith('//')) return val.slice(0, 600);
    if (val.startsWith('data:image/')) return val.slice(0, 500_000);
    try {
      const parsed = new URL(val);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString().slice(0, 1000);
      }
    } catch {
      // invalid URL
    }
    return '';
  };

  const writeFileAtomic = (targetPath: string, content: string) => {
    const resolved = path.resolve(targetPath);
    const parent = path.dirname(resolved);
    fs.mkdirSync(parent, { recursive: true });
    const tmpPath = path.join(parent, `.${path.basename(resolved)}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`);
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, resolved);
  };

  const writeBufferAtomic = (targetPath: string, buffer: Buffer) => {
    const resolved = path.resolve(targetPath);
    const parent = path.dirname(resolved);
    fs.mkdirSync(parent, { recursive: true });
    const tmpPath = path.join(parent, `.${path.basename(resolved)}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`);
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, resolved);
  };

  const escapeXml = (s: unknown): string =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const rebuildPublicSitemap = (
    categories: Array<Record<string, unknown>>,
    products: Array<Record<string, unknown>>,
  ) => {
    const origin = CANONICAL_ORIGIN || 'https://new-tech-sound.ai.studio';
    const urls: string[] = [
      `  <url><loc>${escapeXml(origin)}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
      `  <url><loc>${escapeXml(origin)}/shop</loc><changefreq>daily</changefreq><priority>0.9</priority></url>`,
    ];
    for (const c of categories) {
      const key = String(c.key || '').trim();
      if (!key) continue;
      urls.push(
        `  <url><loc>${escapeXml(`${origin}/shop?cat=${encodeURIComponent(key)}`)}</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`,
      );
    }
    for (const p of products) {
      const id = String(p.sku || p.id || '').trim();
      if (!id) continue;
      const img = String(p.image || '').trim();
      const imgAbs = img.startsWith('/') ? `${origin}${img}` : img;
      const imgTag =
        imgAbs && (imgAbs.startsWith('https://') || imgAbs.startsWith('http://'))
          ? `<image:image><image:loc>${escapeXml(imgAbs)}</image:loc><image:title>${escapeXml(p.name)}</image:title></image:image>`
          : '';
      urls.push(
        `  <url><loc>${escapeXml(`${origin}/product/${encodeURIComponent(id)}`)}</loc>${imgTag}<changefreq>weekly</changefreq><priority>0.8</priority></url>`,
      );
    }
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
      urls.join('\n') +
      '\n</urlset>\n';
    writeFileAtomic(path.join(ROOT_DIR, 'public', 'sitemap.xml'), xml);
    for (const distDir of getExistingDistDirs()) {
      writeFileAtomic(path.join(distDir, 'sitemap.xml'), xml);
    }
  };

  app.post(
    '/api/admin/store-media',
    requireAdmin,
    express.json({ limit: '10mb' }),
    asyncHandler(async (req, res) => {
      const dataUrl = String(req.body?.dataUrl || '').trim();
      const rawFolder = String(req.body?.folder || 'products').trim().toLowerCase();
      const folder = ALLOWED_MEDIA_FOLDERS.has(rawFolder) ? rawFolder : 'products';
      const rawProductId = String(req.body?.productId || '').trim();
      const safeProdTag = rawProductId
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24);
      const marker = ';base64,';
      const markerIdx = dataUrl.indexOf(marker);
      if (!dataUrl.startsWith('data:') || markerIdx < 0 || markerIdx > 100) {
        res.status(400).json({ error: 'صيغة الصورة غير مدعومة (يجب إرسال صورة Base64 صالحة)' });
        return;
      }
      const rawMime = dataUrl.slice(5, markerIdx).toLowerCase();
      const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const ext = ALLOWED_STORE_IMAGE_MIME[mime];
      if (!ext) {
        res.status(400).json({ error: 'نوع الصورة غير مسموح (استخدم JPG أو PNG أو WebP أو GIF)' });
        return;
      }
      const b64Payload = dataUrl.slice(markerIdx + marker.length).replace(/\s+/g, '');
      if (!b64Payload || !/^[A-Za-z0-9+/=]+$/.test(b64Payload)) {
        res.status(400).json({ error: 'بيانات الصورة تالفة أو غير صالحة' });
        return;
      }
      const buffer = Buffer.from(b64Payload, 'base64');
      if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'حجم الصورة يجب أن يكون أقل من 5 ميجابايت' });
        return;
      }
      if (!matchesSignature(mime, buffer)) {
        res.status(400).json({ error: 'محتوى الصورة لا يطابق نوع الملف المحدد' });
        return;
      }

      const tagPart = safeProdTag ? `${safeProdTag}-` : '';
      const localFilename = `${folder}-${tagPart}${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

      if (!isAppwriteServerConfigured()) {
        res.status(503).json({
          error: 'خدمة Appwrite Storage غير مهيّأة على الخادم — لا يمكن رفع الصورة حالياً',
        });
        return;
      }

      try {
        const uploaded = await uploadMediaBufferToAppwriteStorage(buffer, {
          mime,
          ext,
          folder,
          productId: rawProductId || undefined,
          filename: localFilename,
        });

        res.json({
          ok: true,
          url: uploaded.viewUrl,
          storageFileId: uploaded.fileId,
          bucketId: uploaded.bucketId,
          mediaType: 'image',
          filename: uploaded.filename,
          size: buffer.length,
          reused: Boolean(uploaded.reused),
          source: 'appwrite-storage',
          ...(rawProductId ? { productId: rawProductId } : {}),
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'تعذّر الاتصال بمساحة التخزين السحابية';
        console.error('store-media Appwrite upload failed:', err);
        res.status(502).json({
          error: `فشل رفع الصورة إلى Appwrite Storage: ${detail}`,
        });
      }
    }),
  );

  // --- Local-only Catalog Overrides (Private Trash Bin + Out-of-Stock IDs + New Year 2027 Config) ---
  // Stored strictly server-side in data/local-catalog-overrides.json — NEVER exposed publicly!
  const LOCAL_OVERRIDES_PATH = path.resolve(DATA_DIR, 'local-catalog-overrides.json');
  interface LocalCatalogOverrides {
    trashedProducts: Array<{ product: Record<string, unknown>; deletedAt: string; deletedBy?: string }>;
    permanentlyExcludedIds: string[];
    outOfStockIds: string[];
    newYearOffer?: Record<string, unknown>;
    paymentMethods?: Array<Record<string, unknown>>;
  }

  const sanitizeHexColor = (raw: unknown, fallback: string): string => {
    const val = String(raw || '').trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(val) ? val : fallback;
  };

  const sanitizeSafeLink = (raw: unknown, fallback: string): string => {
    const val = String(raw || '').trim();
    if (!val) return fallback;
    if (val.startsWith('/') && !val.startsWith('//')) return val.slice(0, 300);
    if (val.startsWith('#')) return val.slice(0, 120);
    try {
      const parsed = new URL(val);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString().slice(0, 500);
      }
    } catch {
      // invalid URL
    }
    return fallback;
  };

  const sanitizeDateInput = (raw: unknown): string => {
    const val = String(raw || '').trim();
    if (!val) return '';
    return /^\d{4}-\d{2}-\d{2}(T[\d:.Z+-]+)?$/.test(val) ? val.slice(0, 40) : '';
  };

  const sanitizeNewYearOffer = (raw: unknown): Record<string, unknown> => {
    const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const sectionsIn =
      src.sections && typeof src.sections === 'object'
        ? (src.sections as Record<string, unknown>)
        : {};
    const featuredIds = Array.isArray(src.featuredProductIds)
      ? Array.from(
          new Set(
            src.featuredProductIds
              .map((v) => str(v, 128))
              .filter(Boolean),
          ),
        ).slice(0, 48)
      : [];
    return {
      enabled: src.enabled !== false,
      badgeText: str(src.badgeText || 'عروض رأس السنة 2027', 100),
      title: str(src.title || 'استقبل 2027 بأقوى أنظمة الصوت من New Tech', 180),
      subtitle: str(
        src.subtitle || 'خصومات حصرية لفترة محدودة على الباقات المتكاملة والسماعات الاحترافية وأجهزة الأمبليفاير بضمان رسمي وتوصيل سريع لكل المحافظات.',
        500,
      ),
      primaryColor: sanitizeHexColor(src.primaryColor, '#E04550'),
      accentColor: sanitizeHexColor(src.accentColor, '#C99A2E'),
      bgColor: sanitizeHexColor(src.bgColor, '#FFF2F3'),
      bannerImage: sanitizePublicMediaUrl(src.bannerImage),
      heroCtaLabel: str(src.heroCtaLabel || 'الدخول لعروض 2027', 80),
      heroCtaLink: sanitizeSafeLink(src.heroCtaLink, '/shop?offers=2027'),
      enterStoreLabel: str(src.enterStoreLabel || 'دخول المتجر الكامل', 80),
      enterStoreLink: sanitizeSafeLink(src.enterStoreLink, '/shop'),
      offersSectionTitle: str(src.offersSectionTitle || 'عروض رأس السنة المختارة', 160),
      offersSectionSubtitle: str(src.offersSectionSubtitle || 'باقات ومنتجات بأسعار خاصة لفترة الحملة', 260),
      bestSellersTitle: str(src.bestSellersTitle || 'الأكثر مبيعًا في New Tech', 160),
      bestSellersSubtitle: str(src.bestSellersSubtitle || 'اختيارات عملائنا الأعلى تقييمًا', 260),
      categoriesTitle: str(src.categoriesTitle || 'تسوّق حسب التصنيف', 160),
      categoriesSubtitle: str(src.categoriesSubtitle || 'اختر ما يناسب احتياجك الصوتي', 260),
      featuredProductIds: featuredIds,
      sections: {
        hero: sectionsIn.hero !== false,
        offers: sectionsIn.offers !== false,
        bestSellers: sectionsIn.bestSellers !== false,
        categories: sectionsIn.categories !== false,
      },
      startDate: sanitizeDateInput(src.startDate),
      endDate: sanitizeDateInput(src.endDate),
      updatedAt: new Date().toISOString(),
    };
  };

  function readLocalOverrides(): LocalCatalogOverrides {
    try {
      if (fs.existsSync(LOCAL_OVERRIDES_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(LOCAL_OVERRIDES_PATH, 'utf8')) as Partial<LocalCatalogOverrides>;
        return {
          trashedProducts: Array.isArray(parsed.trashedProducts) ? parsed.trashedProducts : [],
          permanentlyExcludedIds: Array.isArray(parsed.permanentlyExcludedIds)
            ? parsed.permanentlyExcludedIds.map((v) => String(v || '').trim()).filter(Boolean)
            : [],
          outOfStockIds: Array.isArray(parsed.outOfStockIds)
            ? parsed.outOfStockIds.map((v) => String(v || '').trim()).filter(Boolean)
            : [],
          newYearOffer:
            parsed.newYearOffer && typeof parsed.newYearOffer === 'object'
              ? parsed.newYearOffer
              : undefined,
          paymentMethods: Array.isArray(parsed.paymentMethods)
            ? (parsed.paymentMethods as Array<Record<string, unknown>>)
            : undefined,
        };
      }
    } catch {
      // return empty safe defaults
    }
    return {
      trashedProducts: [],
      permanentlyExcludedIds: [],
      outOfStockIds: [],
    };
  }

  function writeLocalOverrides(data: LocalCatalogOverrides) {
    const clean: LocalCatalogOverrides = {
      trashedProducts: data.trashedProducts,
      permanentlyExcludedIds: Array.from(new Set(data.permanentlyExcludedIds.filter(Boolean))),
      outOfStockIds: Array.from(new Set(data.outOfStockIds.filter(Boolean))),
      ...(data.newYearOffer ? { newYearOffer: data.newYearOffer } : {}),
      ...(Array.isArray(data.paymentMethods) ? { paymentMethods: data.paymentMethods } : {}),
    };
    writeFileAtomic(LOCAL_OVERRIDES_PATH, JSON.stringify(clean, null, 2));
  }

  const sanitizeExternalPaymentUrl = (raw: unknown): string => {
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
  };

  const sanitizePaymentLogoUrl = (raw: unknown): string => {
    const val = String(raw || '').trim();
    if (!val) return '';
    if ((val.startsWith('/store-images/') || val.startsWith('/assets/aistudio/')) && !val.includes('..')) {
      return val.slice(0, 260);
    }
    return sanitizeExternalPaymentUrl(val);
  };

  const sanitizePaymentMethodsList = (rawList: unknown): Array<Record<string, unknown>> => {
    if (!Array.isArray(rawList)) return [];
    const seenKeys = new Set<string>();
    const out: Array<Record<string, unknown>> = [];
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
      const label = str(src.label, 80);
      if (!label) continue;
      const paymentUrl = sanitizeExternalPaymentUrl(src.paymentUrl);
      const checkoutUrl = sanitizeExternalPaymentUrl(src.checkoutUrl);
      const returnUrl = sanitizeExternalPaymentUrl(src.returnUrl);
      const isCod = rawKey === 'cod';
      const hasValidLink = Boolean(paymentUrl || checkoutUrl);
      const hasManualDetails = Boolean(str(src.details, 1000));
      // Allow enabling COD, methods with a real valid http/https link, or manual-transfer methods with real details.
      const enabled = isCod ? Boolean(src.enabled) : Boolean(src.enabled) && (hasValidLink || hasManualDetails);
      const orderNum = Number(src.order);
      out.push({
        key: rawKey,
        label,
        hint: str(src.hint, 160),
        details: str(src.details, 1000),
        logo: sanitizePaymentLogoUrl(src.logo),
        paymentUrl,
        checkoutUrl,
        returnUrl,
        passOrderParams: Boolean(src.passOrderParams),
        proof: Boolean(src.proof),
        enabled,
        order: Number.isFinite(orderNum) && orderNum >= 0 ? Math.round(orderNum) : i + 1,
      });
    }
    return out.sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999));
  };

  const listLocalStoreImages = (): string[] => {
    try {
      const results: string[] = [];
      const paymentsDir = path.resolve(PUBLIC_STORE_IMAGES_DIR, 'payments');
      if (paymentsDir.startsWith(PUBLIC_STORE_IMAGES_DIR + path.sep) && fs.existsSync(paymentsDir)) {
        const payFiles = fs.readdirSync(paymentsDir);
        payFiles
          .filter((f) => /\.(svg|webp|png|jpe?g|gif)$/i.test(f) && !f.includes('..') && !f.includes('/'))
          .sort()
          .forEach((f) => results.push(`/store-images/payments/${f}`));
      }
      if (fs.existsSync(PUBLIC_STORE_IMAGES_DIR)) {
        const files = fs.readdirSync(PUBLIC_STORE_IMAGES_DIR);
        files
          .filter((f) => /\.(webp|png|jpe?g|gif)$/i.test(f) && !f.includes('..') && !f.includes('/'))
          .sort()
          .slice(0, 500)
          .forEach((f) => results.push(`/store-images/${f}`));
      }
      return results;
    } catch {
      return [];
    }
  };

  // --- Appwrite-backed Payment Methods with Server Cache (single-flight + ETag + durable disk fallback) ---
  // Reuses existing Appwrite collection `store_settings`, document `main`, attribute `paymentMethodsJson` (50KB).
  const persistPaymentMethodsToCatalogMirror = (
    methods: Array<Record<string, unknown>> | unknown[],
    updatedAt: string,
  ): number => {
    try {
      const overrides = readLocalOverrides();
      overrides.paymentMethods = methods as Array<Record<string, unknown>>;
      writeLocalOverrides(overrides);

      const storeDb = readStoreDb();
      storeDb.settings = {
        ...(storeDb.settings || {}),
        paymentMethods: methods,
        updatedAt,
      };
      writeStoreDb(storeDb);
      staticCatalogMemo = null;
    } catch {
      // Do not fail cache update if mirror file write fails
    }
    const bumped = bumpCatalogCacheVersion('payment-methods-updated', false);
    void stampCatalogVersionInAppwrite('payment-methods-updated', updatedAt);
    return bumped.version;
  };

  const paymentMethodsService = createPaymentMethodsService({
    onPersistPublicCatalog: (methods, updatedAt) => {
      persistPaymentMethodsToCatalogMirror(methods, updatedAt);
    },
  });

  // Public cached endpoint consumed by CheckoutPage (zero repeated Appwrite reads per visitor).
  app.get('/api/payment-methods', async (req, res) => {
    try {
      const snap = await paymentMethodsService.getCached();
      const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
      res.setHeader('ETag', snap.etag);
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      res.setHeader('Vary', 'Accept-Encoding');
      if (ifNoneMatch && (ifNoneMatch === snap.etag || ifNoneMatch === `W/${snap.etag}`)) {
        res.status(304).end();
        return;
      }
      res.json(paymentMethodsService.getPublicPayload(snap));
    } catch {
      res.status(503).json({ error: 'تعذّر تحميل طرق الدفع حاليًا' });
    }
  });

  // Admin read endpoint (protected, never exposes secrets or API keys).
  app.get('/api/admin/payment-methods', requireAdmin, async (_req, res) => {
    try {
      await paymentMethodsService.getCached();
      res.setHeader('Cache-Control', 'no-store, private');
      res.json({ ok: true, ...paymentMethodsService.getAdminMeta() });
    } catch {
      res.status(503).json({ error: 'تعذّر قراءة طرق الدفع' });
    }
  });

  // Admin update endpoint: saves to Appwrite store_settings/main.paymentMethodsJson FIRST,
  // then immediately refreshes in-memory server cache, disk cache, ETag, and public mirror.
  app.put(
    '/api/admin/payment-methods',
    requireAdmin,
    express.json({ limit: '512kb' }),
    async (req: AuthedRequest, res) => {
      try {
        const snap = await paymentMethodsService.saveAndRefreshCache(req.body?.paymentMethods);
        res.setHeader('Cache-Control', 'no-store, private');
        res.setHeader('ETag', snap.etag);
        res.json({
          ok: true,
          ...paymentMethodsService.getPublicPayload(snap),
          catalogCacheVersion,
          source: snap.source,
          expiresAt: new Date(snap.expiresAt).toISOString(),
        });
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode) || 500
            : 500;
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        const msg = err instanceof Error ? err.message : 'تعذّر حفظ طرق الدفع';
        res.status(statusCode).json(code ? { error: msg, code } : { error: msg });
      }
    },
  );

  // Admin cache-sync endpoint: refreshes in-memory server cache, disk cache, ETag, and public mirror
  // immediately after an authenticated Admin session saves store_settings/main.paymentMethodsJson via Appwrite SDK.
  app.post(
    '/api/admin/payment-methods/sync',
    requireAdmin,
    express.json({ limit: '512kb' }),
    (req: AuthedRequest, res) => {
      try {
        const snap = paymentMethodsService.syncCacheAfterClientSave(req.body?.paymentMethods);
        res.setHeader('Cache-Control', 'no-store, private');
        res.setHeader('ETag', snap.etag);
        res.json({
          ok: true,
          ...paymentMethodsService.getPublicPayload(snap),
          catalogCacheVersion,
          source: snap.source,
          expiresAt: new Date(snap.expiresAt).toISOString(),
        });
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode) || 500
            : 500;
        const msg = err instanceof Error ? err.message : 'تعذّر تحديث كاش طرق الدفع';
        res.status(statusCode).json({ error: msg });
      }
    },
  );

  app.get('/api/admin/local-overrides', requireAdmin, (_req, res) => {
    const overrides = readLocalOverrides();
    const current = readPublicCatalogSource();
    const settingsOffer =
      current.settings && typeof current.settings.newYearOffer === 'object'
        ? (current.settings.newYearOffer as Record<string, unknown>)
        : undefined;
    const pmMeta = paymentMethodsService.getAdminMeta();
    res.setHeader('Cache-Control', 'no-store, private');
    res.json({
      ok: true,
      trashedProducts: overrides.trashedProducts,
      permanentlyExcludedIds: overrides.permanentlyExcludedIds,
      outOfStockIds: overrides.outOfStockIds,
      newYearOffer: overrides.newYearOffer || settingsOffer || null,
      paymentMethods: pmMeta.paymentMethods.length > 0 ? pmMeta.paymentMethods : (overrides.paymentMethods || null),
      localImages: listLocalStoreImages(),
    });
  });

  app.post('/api/admin/publish-catalog', requireAdmin, express.json({ limit: '4mb' }), async (req: AuthedRequest, res) => {
    const action = String(req.body?.action || '').trim();
    if (action === 'update-payment-methods' && Array.isArray(req.body?.paymentMethods)) {
      try {
        const snap = await paymentMethodsService.saveAndRefreshCache(req.body.paymentMethods);
        res.setHeader('Cache-Control', 'no-store, private');
        res.setHeader('ETag', snap.etag);
        res.json({
          ok: true,
          ...paymentMethodsService.getPublicPayload(snap),
          catalogCacheVersion,
          source: snap.source,
          expiresAt: new Date(snap.expiresAt).toISOString(),
        });
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode) || 500
            : 500;
        const msg = err instanceof Error ? err.message : 'تعذّر حفظ طرق الدفع';
        res.status(statusCode).json({ error: msg });
      }
      return;
    }
    const current = readPublicCatalogSource();
    const overrides = readLocalOverrides();
    const nextSettings: Record<string, unknown> = { ...(current.settings || {}) };
    let nextCategories: Array<Record<string, unknown>> = [...(current.categories || [])];
    let nextProducts: Array<Record<string, unknown>> = [...(current.products || [])];
    let overridesChanged = false;
    let mediaCleanup: { deleted: number; skippedShared: number; failed: number } | undefined;
    const outOfStockSet = new Set<string>(overrides.outOfStockIds);
    const permanentlyExcludedSet = new Set<string>(overrides.permanentlyExcludedIds);
    const actorName = String(req.authIdentity?.username || req.authIdentity?.email || req.authIdentity?.role || 'admin');

    const sanitizeProductRecord = (raw: Record<string, unknown>): Record<string, unknown> | null => {
      const id = str(raw.id || raw.sku, 128);
      const sku = str(raw.sku || raw.id, 128);
      const name = str(raw.name, 240);
      if (!id || !name) return null;
      const images = Array.isArray(raw.images)
        ? raw.images.map(sanitizePublicMediaUrl).filter(Boolean).slice(0, 12)
        : [];
      const mainImg = sanitizePublicMediaUrl(raw.image) || images[0] || '';
      const features = Array.isArray(raw.features)
        ? raw.features.map((f) => str(f, 240)).filter(Boolean).slice(0, 100)
        : [];
      const explicitOutOfStock = typeof raw.outOfStock === 'boolean' ? raw.outOfStock : undefined;
      const resolvedOutOfStock =
        explicitOutOfStock !== undefined
          ? explicitOutOfStock
          : outOfStockSet.has(id) || outOfStockSet.has(sku);
      const resolvedPrice = Math.max(0, Number(raw.price) || 0);
      const out: Record<string, unknown> = {
        id,
        sku,
        name,
        category: str(raw.category || 'headphones', 128),
        price: resolvedPrice,
        badge: str(raw.badge, 80),
        rating: Math.max(0, Math.min(5, Number(raw.rating) || 0)),
        ownerRating: Math.max(0, Math.min(5, Number(raw.ownerRating) || 0)),
        desc: str(raw.desc, 4000),
        features,
        image: mainImg,
        images: images.length ? images : (mainImg ? [mainImg] : []),
        credit: str(raw.credit || 'New Tech', 120),
        outOfStock: Boolean(resolvedOutOfStock),
        createdAt: str(raw.createdAt || new Date().toISOString(), 64),
      };
      const rawOld =
        raw.oldPrice !== undefined && raw.oldPrice !== null && String(raw.oldPrice).trim() !== ''
          ? Number(raw.oldPrice)
          : NaN;
      out.oldPrice = Number.isFinite(rawOld) && rawOld > resolvedPrice ? rawOld : null;
      if (typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder)) {
        out.sortOrder = Math.round(raw.sortOrder);
      }
      return out;
    };

    const sanitizeCategoryRecord = (raw: Record<string, unknown>): Record<string, unknown> | null => {
      const key = str(raw.key || raw.id, 128);
      const label = str(raw.label, 160);
      if (!key || !label) return null;
      return {
        id: str(raw.id || key, 128),
        key,
        label,
        blurb: str(raw.blurb, 240),
        icon: str(raw.icon || 'other', 60),
        iconImage: sanitizePublicMediaUrl(raw.iconImage),
        order: Number(raw.order) || 1,
        parent: str(raw.parent, 128),
      };
    };

    const matchesProductRef = (p: Record<string, unknown>, ref: string): boolean => {
      const cleanRef = ref.trim();
      if (!cleanRef) return false;
      return String(p.id || '').trim() === cleanRef || String(p.sku || '').trim() === cleanRef;
    };

    if (action === 'upsert-product' && req.body?.product && typeof req.body.product === 'object') {
      const rawProd = req.body.product as Record<string, unknown>;
      const clean = sanitizeProductRecord(rawProd);
      if (!clean) {
        res.status(400).json({ error: 'بيانات المنتج غير مكتملة' });
        return;
      }
      const cleanId = String(clean.id);
      const cleanSku = String(clean.sku);
      const isTrashed = overrides.trashedProducts.some(
        (t) => matchesProductRef(t.product, cleanId) || matchesProductRef(t.product, cleanSku),
      );
      if (isTrashed || permanentlyExcludedSet.has(cleanId) || permanentlyExcludedSet.has(cleanSku)) {
        res.status(409).json({ error: 'هذا المنتج موجود في سلة المحذوفات؛ استرجعه أولًا قبل التعديل' });
        return;
      }
      if (isAppwriteServerConfigured()) {
        try {
          await upsertAppwriteProductFromServer(clean as unknown as Product);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
          res.status(502).json({ error: `تعذّر حفظ المنتج في قاعدة البيانات (Appwrite): ${msg}` });
          return;
        }
      }
      if (typeof rawProd.outOfStock === 'boolean') {
        if (rawProd.outOfStock) {
          outOfStockSet.add(cleanId);
          outOfStockSet.add(cleanSku);
        } else {
          outOfStockSet.delete(cleanId);
          outOfStockSet.delete(cleanSku);
        }
        overrides.outOfStockIds = Array.from(outOfStockSet);
        overridesChanged = true;
      }
      const idx = nextProducts.findIndex(
        (p) => matchesProductRef(p, cleanId) || matchesProductRef(p, cleanSku),
      );
      if (idx >= 0) {
        nextProducts[idx] = clean;
      } else {
        nextProducts = [clean, ...nextProducts];
      }
    } else if (action === 'soft-delete-product' || action === 'delete-product') {
      const rawProd = req.body?.product && typeof req.body.product === 'object'
        ? (req.body.product as Record<string, unknown>)
        : null;
      const targetId = str(req.body?.id || rawProd?.id || rawProd?.sku, 128);
      if (!targetId) {
        res.status(400).json({ error: 'معرّف المنتج مطلوب' });
        return;
      }
      const existingProd =
        nextProducts.find((p) => matchesProductRef(p, targetId)) ||
        (rawProd ? sanitizeProductRecord(rawProd) : null);
      if (existingProd) {
        const eid = String(existingProd.id || targetId);
        const esku = String(existingProd.sku || targetId);
        const alreadyTrashed = overrides.trashedProducts.some(
          (t) => matchesProductRef(t.product, eid) || matchesProductRef(t.product, esku),
        );
        if (!alreadyTrashed) {
          overrides.trashedProducts.unshift({
            product: existingProd,
            deletedAt: new Date().toISOString(),
            deletedBy: actorName,
          });
          overridesChanged = true;
        }
        nextProducts = nextProducts.filter(
          (p) => !matchesProductRef(p, eid) && !matchesProductRef(p, esku),
        );
      } else {
        nextProducts = nextProducts.filter((p) => !matchesProductRef(p, targetId));
      }
    } else if (action === 'restore-product' || action === 'restore-products' || action === 'restore-all-products') {
      const idsToRestore: string[] =
        action === 'restore-all-products'
          ? overrides.trashedProducts.map((t) => String(t.product.id || t.product.sku || '')).filter(Boolean)
          : action === 'restore-products' && Array.isArray(req.body?.ids)
            ? (req.body.ids as unknown[]).map((v) => str(v, 128)).filter(Boolean)
            : [str(req.body?.id, 128)].filter(Boolean);
      if (idsToRestore.length === 0) {
        res.status(400).json({ error: 'لا توجد منتجات محددة للاسترجاع' });
        return;
      }
      const restoreSet = new Set(idsToRestore);
      const remainingTrash: typeof overrides.trashedProducts = [];
      for (const entry of overrides.trashedProducts) {
        const pid = String(entry.product.id || '').trim();
        const psku = String(entry.product.sku || '').trim();
        if (restoreSet.has(pid) || restoreSet.has(psku)) {
          const clean = sanitizeProductRecord({
            ...entry.product,
            outOfStock:
              Boolean(entry.product.outOfStock) || outOfStockSet.has(pid) || outOfStockSet.has(psku),
          });
          if (clean) {
            if (isAppwriteServerConfigured()) {
              try {
                await upsertAppwriteProductFromServer(clean as unknown as Product);
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
                res.status(502).json({ error: `تعذّر استرجاع المنتج إلى قاعدة البيانات (Appwrite): ${msg}` });
                return;
              }
            }
            const existsIdx = nextProducts.findIndex(
              (p) => matchesProductRef(p, String(clean.id)) || matchesProductRef(p, String(clean.sku)),
            );
            if (existsIdx >= 0) {
              nextProducts[existsIdx] = clean;
            } else {
              nextProducts = [clean, ...nextProducts];
            }
          }
          permanentlyExcludedSet.delete(pid);
          permanentlyExcludedSet.delete(psku);
          overridesChanged = true;
        } else {
          remainingTrash.push(entry);
        }
      }
      overrides.trashedProducts = remainingTrash;
      overrides.permanentlyExcludedIds = Array.from(permanentlyExcludedSet);
    } else if (action === 'permanent-delete-product') {
      const targetId = str(req.body?.id, 128);
      if (!targetId) {
        res.status(400).json({ error: 'معرّف المنتج مطلوب' });
        return;
      }
      const matchEntry = overrides.trashedProducts.find((t) => matchesProductRef(t.product, targetId));
      const matchedActive = nextProducts.find((p) => matchesProductRef(p, targetId));
      const candidateUrls = Array.from(
        new Set([
          ...collectProductMediaUrls(matchEntry?.product),
          ...collectProductMediaUrls(matchedActive),
        ]),
      );
      const pid = String(matchEntry?.product.id || matchedActive?.id || targetId).trim();
      const psku = String(matchEntry?.product.sku || matchedActive?.sku || targetId).trim();
      if (isAppwriteServerConfigured()) {
        try {
          await deleteAppwriteProductFromServer(pid || psku);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
          res.status(502).json({ error: `تعذّر حذف المنتج نهائيًا من قاعدة البيانات (Appwrite): ${msg}` });
          return;
        }
      }
      overrides.trashedProducts = overrides.trashedProducts.filter(
        (t) => !matchesProductRef(t.product, pid) && !matchesProductRef(t.product, psku),
      );
      permanentlyExcludedSet.add(pid);
      if (psku) permanentlyExcludedSet.add(psku);
      overrides.permanentlyExcludedIds = Array.from(permanentlyExcludedSet);
      nextProducts = nextProducts.filter(
        (p) => !matchesProductRef(p, pid) && !matchesProductRef(p, psku),
      );
      if (isAppwriteServerConfigured() && candidateUrls.length > 0) {
        const remainingActiveRefs = collectAllActiveMediaUrls(
          [
            ...nextProducts,
            ...overrides.trashedProducts.map((t) => t.product),
          ],
          nextCategories,
          nextSettings,
        );
        mediaCleanup = await cleanupUnreferencedAppwriteFiles(candidateUrls, remainingActiveRefs);
      }
      overridesChanged = true;
    } else if (action === 'set-out-of-stock') {
      const targetId = str(req.body?.id, 128);
      const isOut = Boolean(req.body?.outOfStock);
      if (!targetId) {
        res.status(400).json({ error: 'معرّف المنتج مطلوب' });
        return;
      }
      const idx = nextProducts.findIndex((p) => matchesProductRef(p, targetId));
      const matched = idx >= 0 ? nextProducts[idx] : null;
      const pid = String(matched?.id || targetId).trim();
      const psku = String(matched?.sku || targetId).trim();
      if (isOut) {
        outOfStockSet.add(pid);
        if (psku) outOfStockSet.add(psku);
      } else {
        outOfStockSet.delete(pid);
        if (psku) outOfStockSet.delete(psku);
      }
      overrides.outOfStockIds = Array.from(outOfStockSet);
      overridesChanged = true;
      if (idx >= 0) {
        nextProducts[idx] = { ...nextProducts[idx], outOfStock: isOut };
        if (isAppwriteServerConfigured()) {
          await upsertAppwriteProductFromServer(nextProducts[idx] as unknown as Product).catch((err) => {
            console.warn('[products] Failed to sync outOfStock to Appwrite:', err);
          });
        }
      }
    } else if (action === 'update-new-year-offer' && req.body?.newYearOffer && typeof req.body.newYearOffer === 'object') {
      const cleanOffer = sanitizeNewYearOffer(req.body.newYearOffer);
      nextSettings.newYearOffer = cleanOffer;
      overrides.newYearOffer = cleanOffer;
      overridesChanged = true;
    } else if (action === 'upsert-category' && req.body?.category && typeof req.body.category === 'object') {
      const clean = sanitizeCategoryRecord(req.body.category as Record<string, unknown>);
      if (!clean) {
        res.status(400).json({ error: 'بيانات القسم غير مكتملة' });
        return;
      }
      if (isAppwriteServerConfigured()) {
        try {
          await upsertAppwriteCategoryFromServer(clean as unknown as Category);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
          res.status(502).json({ error: `تعذّر حفظ القسم في قاعدة البيانات (Appwrite): ${msg}` });
          return;
        }
      }
      const idx = nextCategories.findIndex(
        (c) => String(c.id || '') === String(clean.id) || String(c.key || '') === String(clean.key),
      );
      if (idx >= 0) {
        nextCategories[idx] = clean;
      } else {
        nextCategories.push(clean);
      }
      nextCategories.sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    } else if (action === 'delete-category') {
      const targetId = str(req.body?.id, 128);
      if (!targetId) {
        res.status(400).json({ error: 'معرّف القسم مطلوب' });
        return;
      }
      if (isAppwriteServerConfigured()) {
        try {
          await deleteAppwriteCategoryFromServer(targetId);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
          res.status(502).json({ error: `تعذّر حذف القسم من قاعدة البيانات (Appwrite): ${msg}` });
          return;
        }
      }
      nextCategories = nextCategories.filter(
        (c) => String(c.id || '') !== targetId && String(c.key || '') !== targetId,
      );
    } else if (action === 'update-settings' && req.body?.settings && typeof req.body.settings === 'object') {
      const incoming = req.body.settings as Record<string, unknown>;
      const existingNewYearOffer = nextSettings.newYearOffer;
      const existingPaymentMethods = overrides.paymentMethods || nextSettings.paymentMethods;
      Object.assign(nextSettings, incoming);
      if (incoming.newYearOffer && typeof incoming.newYearOffer === 'object') {
        const cleanOffer = sanitizeNewYearOffer(incoming.newYearOffer);
        nextSettings.newYearOffer = cleanOffer;
        overrides.newYearOffer = cleanOffer;
        overridesChanged = true;
      } else if (existingNewYearOffer) {
        nextSettings.newYearOffer = existingNewYearOffer;
      }
      // Always preserve local extended payment methods (logos/direct URLs/order) when cloud settings save runs.
      if (Array.isArray(existingPaymentMethods) && existingPaymentMethods.length > 0) {
        const hasExtendedLocal = existingPaymentMethods.some(
          (m) =>
            m &&
            typeof m === 'object' &&
            ('logo' in (m as Record<string, unknown>) ||
              'paymentUrl' in (m as Record<string, unknown>) ||
              'checkoutUrl' in (m as Record<string, unknown>)),
        );
        const incomingHasExtended =
          Array.isArray(incoming.paymentMethods) &&
          incoming.paymentMethods.some(
            (m) =>
              m &&
              typeof m === 'object' &&
              ('logo' in (m as Record<string, unknown>) ||
                'paymentUrl' in (m as Record<string, unknown>) ||
                'checkoutUrl' in (m as Record<string, unknown>)),
          );
        if (hasExtendedLocal && !incomingHasExtended) {
          nextSettings.paymentMethods = existingPaymentMethods;
        }
      }
      nextSettings.logo = sanitizePublicMediaUrl(nextSettings.logo);
      nextSettings.heroImage = sanitizePublicMediaUrl(nextSettings.heroImage);
      nextSettings.promoPopupMediaUrl = sanitizePublicMediaUrl(nextSettings.promoPopupMediaUrl);
      if (Array.isArray(nextSettings.promoOffers)) {
        nextSettings.promoOffers = nextSettings.promoOffers.map((o) =>
          o && typeof o === 'object'
            ? { ...(o as Record<string, unknown>), mediaUrl: sanitizePublicMediaUrl((o as Record<string, unknown>).mediaUrl) }
            : o,
        );
      }
      if (isAppwriteServerConfigured()) {
        try {
          await saveAppwriteSettingsFromServer(nextSettings as unknown as Partial<StoreSettings>);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
          res.status(502).json({ error: `تعذّر حفظ الإعدادات في قاعدة البيانات (Appwrite): ${msg}` });
          return;
        }
      }
    } else if (action === 'reorder-products' && Array.isArray(req.body?.orderIds)) {
      const rank = new Map<string, number>();
      (req.body.orderIds as unknown[]).forEach((rawId, idx) => {
        const key = String(rawId || '').trim();
        if (key && !rank.has(key)) rank.set(key, idx);
      });
      nextProducts = nextProducts
        .map((p, idx) => {
          const r = rank.get(String(p.id || '')) ?? rank.get(String(p.sku || ''));
          return { ...p, sortOrder: r !== undefined ? r : rank.size + idx };
        })
        .sort((a, b) => Number(a.sortOrder ?? 999999) - Number(b.sortOrder ?? 999999));
      if (isAppwriteServerConfigured()) {
        try {
          await updateAppwriteProductsOrderFromServer(
            (req.body.orderIds as unknown[]).map((v) => String(v || '').trim()).filter(Boolean),
            nextProducts as unknown as Product[],
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'فشل الاتصال بقاعدة بيانات Appwrite';
          res.status(502).json({ error: `تعذّر حفظ ترتيب المنتجات في قاعدة البيانات (Appwrite): ${msg}` });
          return;
        }
      }
    } else {
      res.status(400).json({ error: 'نوع التحديث غير صالح' });
      return;
    }

    // Never allow trashed or permanently excluded IDs to leak into the public catalog.
    const allExcluded = new Set<string>([
      ...overrides.permanentlyExcludedIds,
      ...overrides.trashedProducts.flatMap((t) => [
        String(t.product?.id || '').trim(),
        String(t.product?.sku || '').trim(),
      ]),
    ]);
    nextProducts = deduplicateAndNormalizeProducts(nextProducts, overrides).filter(
      (p) => !allExcluded.has(String(p.id || '').trim()) && !allExcluded.has(String(p.sku || '').trim()),
    );
    nextCategories = deduplicateCategoriesList(nextCategories);

    if (overridesChanged) {
      writeLocalOverrides(overrides);
    }

    const exportedAt = new Date().toISOString();
    try {
      const storeDb = readStoreDb();
      storeDb.settings = nextSettings;
      storeDb.categories = nextCategories;
      storeDb.products = nextProducts;
      storeDb.seededAt = exportedAt;
      writeStoreDb(storeDb);
    } catch (err) {
      console.error('publish-catalog cache write failed:', err);
      res.status(500).json({ error: 'تعذّر تحديث كاش الكتالوج على الخادم' });
      return;
    }
    try {
      rebuildPublicSitemap(nextCategories, nextProducts);
    } catch {
      // non-fatal SEO rebuild
    }
    staticCatalogMemo = null;
    catalogSyncedAt = Date.now();
    catalogLastSyncedIso = exportedAt;
    catalogSource = isAppwriteServerConfigured() ? 'appwrite-live' : 'offline-fallback';
    const bumped = bumpCatalogCacheVersion(`publish-${action}`, false);
    const syncRes = await stampCatalogVersionInAppwrite(`publish-${action}`, exportedAt);

    res.json({
      ok: true,
      source: catalogSource,
      persistedToAppwrite: isAppwriteServerConfigured(),
      databaseId: APPWRITE_SERVER_CONFIG.databaseId,
      productsCount: nextProducts.length,
      categoriesCount: nextCategories.length,
      trashedCount: overrides.trashedProducts.length,
      outOfStockCount: overrides.outOfStockIds.length,
      trashedProducts: overrides.trashedProducts,
      outOfStockIds: overrides.outOfStockIds,
      permanentlyExcludedIds: overrides.permanentlyExcludedIds,
      newYearOffer: overrides.newYearOffer || nextSettings.newYearOffer || null,
      mediaCleanup,
      exportedAt,
      cacheVersion: bumped.version,
      versionSynced: syncRes.versionSynced,
      syncWarning: syncRes.error || undefined,
    });
  });

  // Retired static catalog fallback endpoint (kept on disk untouched; active runtime uses Appwrite via /api/store/public).
  app.get('/catalog-fallback.json', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(410).json({ error: 'تم إيقاف الاعتماد على catalog-fallback.json في التشغيل — استخدم /api/store/public' });
  });

  // Verified local media proxy: serves ONLY verified official-bucket files matching SHA-256 manifest,
  // falls back to streaming the original public Appwrite file (NO API key, NO image transformations).
  const ENABLE_OPTIMIZED_MEDIA_PROXY = process.env.ENABLE_OPTIMIZED_MEDIA_PROXY !== 'false';
  const VERIFIED_MEDIA_MANIFEST_PATH = path.resolve(ROOT_DIR, 'shared', 'verifiedLocalMedia.json');
  const MEDIA_FILE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;
  const ALLOWED_PROXY_IMAGE_MIMES = new Set([
    'image/webp',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/avif',
  ]);
  interface VerifiedMediaEntry {
    fileName: string;
    mime: string;
    bytes: number;
    sha256: string;
    v: string;
  }
  let verifiedMediaCache: { mtimeMs: number; bucketId: string; map: Map<string, VerifiedMediaEntry> } | null = null;
  const loadVerifiedMediaMap = () => {
    try {
      const st = fs.statSync(VERIFIED_MEDIA_MANIFEST_PATH);
      if (verifiedMediaCache && verifiedMediaCache.mtimeMs === st.mtimeMs) {
        return verifiedMediaCache;
      }
      const parsed = JSON.parse(fs.readFileSync(VERIFIED_MEDIA_MANIFEST_PATH, 'utf8')) as {
        bucketId?: string;
        files?: Record<string, VerifiedMediaEntry>;
      };
      const map = new Map<string, VerifiedMediaEntry>();
      for (const [fid, entry] of Object.entries(parsed.files || {})) {
        if (entry && typeof entry.fileName === 'string' && typeof entry.v === 'string') {
          map.set(fid, entry);
        }
      }
      verifiedMediaCache = { mtimeMs: st.mtimeMs, bucketId: String(parsed.bucketId || ''), map };
      return verifiedMediaCache;
    } catch {
      return null;
    }
  };
  const findVerifiedLocalFile = (fileName: string): string | null => {
    const safeName = path.basename(fileName);
    if (!safeName || safeName !== fileName || safeName.includes('..')) return null;
    const dirs = [PUBLIC_STORE_IMAGES_DIR, DIST_STORE_IMAGES_DIR, path.resolve(DIST_STORE_DIR, 'store-images')];
    for (const dir of dirs) {
      const candidate = path.resolve(dir, safeName);
      if (!candidate.startsWith(path.resolve(dir) + path.sep)) continue;
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // continue checking next dir
      }
    }
    return null;
  };

  app.get(
    '/api/store/media/:bucketId/:fileId',
    asyncHandler(async (req, res) => {
      const rawBucket = String(req.params.bucketId || '').trim();
      const rawFileId = String(req.params.fileId || '').trim();
      const manifest = loadVerifiedMediaMap();
      const manifestBucket = manifest?.bucketId ? String(manifest.bucketId).trim() : '';
      let officialBucket = manifestBucket;
      if (!officialBucket || rawBucket !== officialBucket) {
        try {
          const resolved = await resolveActiveMediaBucketId();
          officialBucket = String(resolved.bucketId || '').trim();
        } catch {
          officialBucket = manifestBucket || String(APPWRITE_SERVER_CONFIG.mediaBucketId || '').trim();
        }
      }

      if (
        !rawBucket ||
        !officialBucket ||
        rawBucket !== officialBucket ||
        rawBucket === APPWRITE_SERVER_CONFIG.backupBucketId
      ) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(403).json({ error: 'Forbidden bucket' });
        return;
      }
      if (/^ntbak_/i.test(rawFileId)) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(403).json({ error: 'Forbidden backup asset' });
        return;
      }
      if (!MEDIA_FILE_ID_RE.test(rawFileId) || rawFileId.includes('..')) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(400).json({ error: 'Invalid fileId' });
        return;
      }

      const queryVersion = typeof req.query?.v === 'string' ? req.query.v.trim() : '';
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (ENABLE_OPTIMIZED_MEDIA_PROXY) {
        const entry = manifest && manifest.bucketId === officialBucket ? manifest.map.get(rawFileId) : undefined;
        if (entry && ALLOWED_PROXY_IMAGE_MIMES.has(entry.mime)) {
          const diskPath = findVerifiedLocalFile(entry.fileName);
          if (diskPath) {
            const etag = `"lm-${entry.v}"`;
            const hashMatches = Boolean(queryVersion && queryVersion === entry.v);
            res.setHeader('ETag', etag);
            res.setHeader('Content-Type', entry.mime);
            res.setHeader(
              'Cache-Control',
              hashMatches
                ? 'public, max-age=2592000, immutable'
                : 'public, max-age=86400, stale-while-revalidate=604800',
            );
            res.setHeader('X-Media-Source', hashMatches ? 'local-verified' : 'local-verified-reval');
            const inm = String(req.headers['if-none-match'] || '').trim();
            if (inm && (inm === etag || inm === `W/${etag}`)) {
              appwriteReadStats.mediaLocal304 += 1;
              res.status(304).end();
              return;
            }
            appwriteReadStats.mediaLocalHits += 1;
            appwriteReadStats.mediaLocalBytes += Math.max(0, Number(entry.bytes) || 0);
            res.sendFile(diskPath);
            return;
          }
        }
      }

      // Stream original public Appwrite file (NO APPWRITE_API_KEY, NO transformations, NO immutable)
      const upstreamUrl = `${APPWRITE_SERVER_CONFIG.endpoint}/storage/buckets/${encodeURIComponent(officialBucket)}/files/${encodeURIComponent(rawFileId)}/view?project=${encodeURIComponent(APPWRITE_SERVER_CONFIG.projectId)}`;
      const upstreamHeaders: Record<string, string> = {};
      const inm = String(req.headers['if-none-match'] || '').trim();
      if (inm) upstreamHeaders['If-None-Match'] = inm;

      let upstreamResp: globalThis.Response;
      try {
        upstreamResp = await fetch(upstreamUrl, { headers: upstreamHeaders });
      } catch {
        appwriteReadStats.mediaProxyErrors += 1;
        res.setHeader('Cache-Control', 'no-store');
        res.status(502).json({ error: 'Upstream media unavailable' });
        return;
      }

      if (upstreamResp.status === 304) {
        appwriteReadStats.mediaAppwrite304 += 1;
        res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        res.setHeader('X-Media-Source', 'appwrite-proxy-304');
        res.status(304).end();
        return;
      }
      if (!upstreamResp.ok) {
        appwriteReadStats.mediaProxyErrors += 1;
        res.setHeader('Cache-Control', 'no-store');
        res.status(upstreamResp.status === 404 ? 404 : 502).json({ error: 'Media not found' });
        return;
      }

      const contentType = String(upstreamResp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_PROXY_IMAGE_MIMES.has(contentType)) {
        appwriteReadStats.mediaProxyErrors += 1;
        res.setHeader('Cache-Control', 'no-store');
        res.status(415).json({ error: 'Unsupported media type' });
        return;
      }

      const buf = Buffer.from(await upstreamResp.arrayBuffer());
      appwriteReadStats.mediaAppwriteHits += 1;
      appwriteReadStats.mediaAppwriteBytes += buf.length;
      const upstreamEtag = upstreamResp.headers.get('etag');
      const etag =
        upstreamEtag ||
        `"aw-${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
      res.setHeader('X-Media-Source', 'appwrite-proxy');
      res.send(buf);
    }),
  );

  // Serve store images cleanly from public/store-images and dist folders; NEVER fall through to SPA HTML on missing files!
  const storeImageStaticOpts = { index: false, fallthrough: true };
  app.use('/store-images', (_req, res, next) => {
    res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
    next();
  });
  app.use('/store-images', express.static(PUBLIC_STORE_IMAGES_DIR, storeImageStaticOpts));
  app.use('/store-images', express.static(DIST_STORE_IMAGES_DIR, storeImageStaticOpts));
  app.use('/store-images', express.static(path.resolve(DIST_STORE_DIR, 'store-images'), storeImageStaticOpts));
  app.use('/store-images', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).end();
  });

  let appwriteStartupState: {
    status: 'idle' | 'running' | 'completed' | 'skipped' | 'error';
    error?: string | null;
    result?: Record<string, unknown> | null;
  } = { status: 'idle', error: null, result: null };

  // --- Appwrite Provisioning, Safe Migration & Encrypted Daily Backup Routes (Owner Only) ---
  let cachedHealthCheck: { ts: number; quotaHit: boolean; data: Record<string, unknown> } | null = null;
  app.get(
    '/api/appwrite/health',
    asyncHandler(async (_req, res) => {
      const now = Date.now();
      const ttl = cachedHealthCheck?.quotaHit ? 15 * 60 * 1000 : 60 * 1000;
      const cacheStats = {
        ...appwriteReadStats,
        versionSyncDirty,
        versionSyncLastError,
        versionCheckIntervalMs: VERSION_CHECK_INTERVAL_MS,
        catalogSyncedAt,
        catalogVersionCheckedAt,
      };
      if (cachedHealthCheck && now - cachedHealthCheck.ts < ttl) {
        res.json({ ...cachedHealthCheck.data, startupBootstrap: appwriteStartupState, cacheStats });
        return;
      }
      const check = await testAppwriteCloudConnection();
      const quotaHit = Array.isArray(check.errors) && check.errors.some((e) => isAppwriteQuotaMessage(String(e)));
      cachedHealthCheck = { ts: now, quotaHit, data: check as unknown as Record<string, unknown> };
      res.json({ ...check, startupBootstrap: appwriteStartupState, cacheStats });
    }),
  );

  app.get(
    '/api/appwrite/status',
    requireOwner,
    asyncHandler(async (_req, res) => {
      const summary = getAppwriteStatusSummary();
      const backupStatus = await getEncryptedBackupStatus();
      res.json({ ...summary, backup: backupStatus });
    }),
  );

  // Admin-only persistent monthly Appwrite billing-cycle ledger (zero extra Appwrite reads, no secrets)
  const APPWRITE_USAGE_LEDGER_PATH = path.resolve(DATA_DIR, 'appwrite-usage-ledger.json');
  interface AppwriteUsageLedger {
    billingStartDay: number;
    bandwidthLimitGb: number;
    readsLimit: number;
    baselineBandwidthGb: number;
    baselineReads: number;
    cycleStartIso: string;
    trackedBandwidthBytes: number;
    trackedReads: number;
    updatedAt: string;
  }

  const computeBillingCycleBounds = (startDayRaw: number, nowMs = Date.now()) => {
    const startDay = Math.min(28, Math.max(1, Math.floor(Number(startDayRaw) || 17)));
    const now = new Date(nowMs);
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    const d = now.getUTCDate();

    const startDate =
      d >= startDay ? new Date(Date.UTC(y, m, startDay, 0, 0, 0)) : new Date(Date.UTC(y, m - 1, startDay, 0, 0, 0));
    const endDate =
      d >= startDay ? new Date(Date.UTC(y, m + 1, startDay, 0, 0, 0)) : new Date(Date.UTC(y, m, startDay, 0, 0, 0));

    const totalMs = Math.max(1, endDate.getTime() - startDate.getTime());
    const elapsedMs = Math.min(totalMs, Math.max(0, nowMs - startDate.getTime()));
    const remainingMs = Math.max(0, endDate.getTime() - nowMs);
    const daysTotal = Math.round(totalMs / 86_400_000);
    const daysElapsed = Math.min(daysTotal, Math.floor(elapsedMs / 86_400_000));
    const daysRemaining = Math.max(0, Math.ceil(remainingMs / 86_400_000));
    const elapsedPct = Math.min(100, Math.max(0, Number(((elapsedMs / totalMs) * 100).toFixed(1))));
    const remainingPct = Math.min(100, Math.max(0, Number((100 - elapsedPct).toFixed(1))));

    return {
      billingStartDay: startDay,
      cycleStartIso: startDate.toISOString(),
      cycleEndIso: endDate.toISOString(),
      daysTotal,
      daysElapsed,
      daysRemaining,
      elapsedPct,
      remainingPct,
    };
  };

  let usageLedgerMem: AppwriteUsageLedger | null = null;
  let lastLedgerSaveMs = 0;
  let lastFlushedAppwriteBytes = 0;
  let lastFlushedVersionChecks = 0;
  let lastFlushedFullDocsRead = 0;
  let lastFlushedPaymentReads = 0;

  const loadUsageLedger = (): AppwriteUsageLedger => {
    if (usageLedgerMem) return usageLedgerMem;
    const defaultBounds = computeBillingCycleBounds(17);
    const fallback: AppwriteUsageLedger = {
      billingStartDay: 17,
      bandwidthLimitGb: 10,
      readsLimit: 750_000,
      baselineBandwidthGb: 0,
      baselineReads: 0,
      cycleStartIso: defaultBounds.cycleStartIso,
      trackedBandwidthBytes: 0,
      trackedReads: 0,
      updatedAt: new Date().toISOString(),
    };
    try {
      if (fs.existsSync(APPWRITE_USAGE_LEDGER_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(APPWRITE_USAGE_LEDGER_PATH, 'utf8')) as Partial<AppwriteUsageLedger>;
        const startDay = Math.min(28, Math.max(1, Math.floor(Number(parsed.billingStartDay) || 17)));
        const bounds = computeBillingCycleBounds(startDay);
        const sameCycle = String(parsed.cycleStartIso || '') === bounds.cycleStartIso;
        usageLedgerMem = {
          billingStartDay: startDay,
          bandwidthLimitGb: Math.max(0.1, Number(parsed.bandwidthLimitGb) || 10),
          readsLimit: Math.max(100, Math.floor(Number(parsed.readsLimit) || 750_000)),
          baselineBandwidthGb: sameCycle ? Math.max(0, Number(parsed.baselineBandwidthGb) || 0) : 0,
          baselineReads: sameCycle ? Math.max(0, Math.floor(Number(parsed.baselineReads) || 0)) : 0,
          cycleStartIso: bounds.cycleStartIso,
          trackedBandwidthBytes: sameCycle ? Math.max(0, Number(parsed.trackedBandwidthBytes) || 0) : 0,
          trackedReads: sameCycle ? Math.max(0, Math.floor(Number(parsed.trackedReads) || 0)) : 0,
          updatedAt: String(parsed.updatedAt || new Date().toISOString()),
        };
        return usageLedgerMem;
      }
    } catch {
      // ignore corrupted ledger file and recreate cleanly
    }
    usageLedgerMem = fallback;
    return usageLedgerMem;
  };

  const saveUsageLedgerToDisk = (ledger: AppwriteUsageLedger, force = false) => {
    const now = Date.now();
    if (!force && now - lastLedgerSaveMs < 20_000) return;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(APPWRITE_USAGE_LEDGER_PATH, JSON.stringify(ledger, null, 2), 'utf8');
      lastLedgerSaveMs = now;
    } catch {
      // non-fatal disk persistence warning
    }
  };

  const flushUsageLedger = (paymentMethodReads: number, forceSave = false) => {
    const ledger = loadUsageLedger();
    const bounds = computeBillingCycleBounds(ledger.billingStartDay);
    let dirty = false;

    if (ledger.cycleStartIso !== bounds.cycleStartIso) {
      ledger.cycleStartIso = bounds.cycleStartIso;
      ledger.trackedBandwidthBytes = 0;
      ledger.trackedReads = 0;
      ledger.baselineBandwidthGb = 0;
      ledger.baselineReads = 0;
      dirty = true;
    }

    const dMediaBytes = Math.max(0, appwriteReadStats.mediaAppwriteBytes - lastFlushedAppwriteBytes);
    const dVerChecks = Math.max(0, appwriteReadStats.versionChecks - lastFlushedVersionChecks);
    const dFullDocsRead = Math.max(0, appwriteReadStats.fullCatalogDocsRead - lastFlushedFullDocsRead);
    const dPmReads = Math.max(0, paymentMethodReads - lastFlushedPaymentReads);

    const deltaBytes = dMediaBytes;
    // Actual Appwrite document reads ONLY (excludes writes like versionStamps)
    const deltaReads = dVerChecks + dFullDocsRead + dPmReads;

    if (deltaBytes > 0) {
      ledger.trackedBandwidthBytes += deltaBytes;
      lastFlushedAppwriteBytes = appwriteReadStats.mediaAppwriteBytes;
      dirty = true;
    }
    if (deltaReads > 0) {
      ledger.trackedReads += deltaReads;
      lastFlushedVersionChecks = appwriteReadStats.versionChecks;
      lastFlushedFullDocsRead = appwriteReadStats.fullCatalogDocsRead;
      lastFlushedPaymentReads = paymentMethodReads;
      dirty = true;
    }

    if (dirty || forceSave) {
      ledger.updatedAt = new Date().toISOString();
      saveUsageLedgerToDisk(ledger, forceSave);
    }

    const GB = 1024 * 1024 * 1024;
    const limitBytes = Math.max(1, ledger.bandwidthLimitGb * GB);
    const usedBytes = Math.round(ledger.baselineBandwidthGb * GB) + ledger.trackedBandwidthBytes;
    const remainingBytes = Math.max(0, limitBytes - usedBytes);
    const bandwidthUsedPct = Math.min(100, Number(((usedBytes / limitBytes) * 100).toFixed(2)));
    const bandwidthRemainingPct = Math.max(0, Number((100 - bandwidthUsedPct).toFixed(2)));

    const usedReads = ledger.baselineReads + ledger.trackedReads;
    const remainingReads = Math.max(0, ledger.readsLimit - usedReads);
    const readsUsedPct = Math.min(100, Number(((usedReads / Math.max(1, ledger.readsLimit)) * 100).toFixed(2)));
    const readsRemainingPct = Math.max(0, Number((100 - readsUsedPct).toFixed(2)));

    return {
      ...bounds,
      config: {
        billingStartDay: ledger.billingStartDay,
        bandwidthLimitGb: ledger.bandwidthLimitGb,
        readsLimit: ledger.readsLimit,
        baselineBandwidthGb: ledger.baselineBandwidthGb,
        baselineReads: ledger.baselineReads,
      },
      bandwidth: {
        usedBytes,
        limitBytes,
        remainingBytes,
        usedPct: bandwidthUsedPct,
        remainingPct: bandwidthRemainingPct,
        trackedBytes: ledger.trackedBandwidthBytes,
      },
      reads: {
        used: usedReads,
        limit: ledger.readsLimit,
        remaining: remainingReads,
        usedPct: readsUsedPct,
        remainingPct: readsRemainingPct,
        tracked: ledger.trackedReads,
      },
      updatedAt: ledger.updatedAt,
    };
  };

  app.get(
    '/api/admin/appwrite-stats',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = readStoreDb();
      const products = Array.isArray(db.products) ? db.products : [];
      const categories = Array.isArray(db.categories) ? db.categories : [];
      const orders = Array.isArray(db.orders) ? db.orders : [];

      let imageAppwrite = 0;
      let imageLocal = 0;
      let imageProxy = 0;
      let imageOther = 0;
      let outOfStockCount = 0;

      for (const p of products) {
        if (Boolean((p as Record<string, unknown>).outOfStock)) outOfStockCount += 1;
        const rawImg = String((p as Record<string, unknown>).image || '').trim();
        if (!rawImg) continue;
        if (rawImg.startsWith('/store-images/')) imageLocal += 1;
        else if (rawImg.startsWith('/api/store/media/')) imageProxy += 1;
        else if (/appwrite/i.test(rawImg) && /\/storage\/buckets\//i.test(rawImg)) imageAppwrite += 1;
        else imageOther += 1;
      }

      const manifest = loadVerifiedMediaMap();
      let verifiedManifestCount = 0;
      let verifiedManifestBytes = 0;
      if (manifest) {
        verifiedManifestCount = manifest.map.size;
        for (const entry of manifest.map.values()) {
          verifiedManifestBytes += Math.max(0, Number(entry.bytes) || 0);
        }
      }

      let storeDbBytes = 0;
      try {
        const dbPath = path.resolve(DATA_DIR, 'store-db.json');
        if (fs.existsSync(dbPath)) storeDbBytes = fs.statSync(dbPath).size;
      } catch {
        storeDbBytes = 0;
      }

      const totalCatalogReq = appwriteReadStats.catalogRequests200 + appwriteReadStats.catalogRequests304;
      const hitRate304 =
        totalCatalogReq > 0 ? Math.round((appwriteReadStats.catalogRequests304 / totalCatalogReq) * 100) : 0;

      const pmMeta = paymentMethodsService.getAdminMeta();
      const summary = getAppwriteStatusSummary();
      const billing = flushUsageLedger(pmMeta.appwriteReadCount || 0, false);

      res.setHeader('Cache-Control', 'no-store, private');
      res.json({
        ok: true,
        generatedAt: new Date().toISOString(),
        billing,
        connection: {
          configured: summary.configured,
          endpoint: summary.endpoint,
          databaseId: summary.databaseId,
          mediaBucketId: summary.mediaBucketId,
          sharedBackupBucket: summary.backupBucketId === summary.mediaBucketId,
          catalogSource,
          quotaExceeded: catalogLastErrorWasQuota,
          versionSynced: !versionSyncDirty,
          versionSyncDirty,
          versionSyncLastError,
          startupBootstrapStatus: appwriteStartupState.status,
          cacheVersion: catalogCacheVersion,
          lastCacheReason: catalogCacheLastReason,
        },
        reads: {
          startedAt: serverStartedAtIso,
          uptimeSeconds: Math.max(0, Math.floor((Date.now() - serverStartedAtMs) / 1000)),
          versionChecks: appwriteReadStats.versionChecks,
          fullCatalogScans: appwriteReadStats.fullCatalogScans,
          fullCatalogDocsRead: appwriteReadStats.fullCatalogDocsRead,
          versionStamps: appwriteReadStats.versionStamps,
          versionStampFailures: appwriteReadStats.versionStampFailures,
          paymentMethodReads: pmMeta.appwriteReadCount || 0,
          versionCheckIntervalMs: VERSION_CHECK_INTERVAL_MS,
          catalogTtlMs: CATALOG_TTL_MS,
          quotaBackoffMs: CATALOG_QUOTA_BACKOFF_MS,
          catalogSyncedAt: catalogSyncedAt ? new Date(catalogSyncedAt).toISOString() : null,
          catalogVersionCheckedAt: catalogVersionCheckedAt
            ? new Date(catalogVersionCheckedAt).toISOString()
            : null,
          lastFullSyncIso: catalogLastSyncedIso,
          remoteUpdatedAt: catalogRemoteUpdatedAt,
          lastErrorAt: catalogLastErrorAt ? new Date(catalogLastErrorAt).toISOString() : null,
          lastErrorMessage: appwriteReadStats.lastErrorMessage,
        },
        bandwidth: {
          catalog: {
            requests200: appwriteReadStats.catalogRequests200,
            requests304: appwriteReadStats.catalogRequests304,
            payloadBytes: publicCatalogEtagMemo?.byteLength || 0,
            bytesServed: appwriteReadStats.catalogBytesServed,
            bytesSaved304: appwriteReadStats.catalogBytesSaved304,
            hitRate304,
          },
          media: {
            localHits: appwriteReadStats.mediaLocalHits,
            local304: appwriteReadStats.mediaLocal304,
            localBytesServed: appwriteReadStats.mediaLocalBytes,
            appwriteHits: appwriteReadStats.mediaAppwriteHits,
            appwrite304: appwriteReadStats.mediaAppwrite304,
            appwriteBytesPulled: appwriteReadStats.mediaAppwriteBytes,
            proxyErrors: appwriteReadStats.mediaProxyErrors,
          },
        },
        footprint: {
          productsCount: products.length,
          categoriesCount: categories.length,
          ordersCount: orders.length,
          outOfStockCount,
          storeDbBytes,
          verifiedManifestCount,
          verifiedManifestBytes,
          images: {
            appwrite: imageAppwrite,
            local: imageLocal,
            proxy: imageProxy,
            other: imageOther,
          },
        },
      });
    }),
  );

  app.put(
    '/api/admin/appwrite-stats/billing-config',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as Partial<{
        billingStartDay: number;
        bandwidthLimitGb: number;
        readsLimit: number;
        baselineBandwidthGb: number;
        baselineReads: number;
      }>;
      const ledger = loadUsageLedger();

      const nextStartDay = Math.min(28, Math.max(1, Math.floor(Number(body.billingStartDay) || ledger.billingStartDay)));
      const nextBwLimit = Math.max(0.1, Number(body.bandwidthLimitGb));
      const nextReadsLimit = Math.max(100, Math.floor(Number(body.readsLimit)));
      const nextBaseBw = Number(body.baselineBandwidthGb);
      const nextBaseReads = Number(body.baselineReads);

      const newBounds = computeBillingCycleBounds(nextStartDay);
      ledger.billingStartDay = nextStartDay;
      ledger.cycleStartIso = newBounds.cycleStartIso;
      if (Number.isFinite(nextBwLimit) && nextBwLimit > 0) ledger.bandwidthLimitGb = Number(nextBwLimit.toFixed(2));
      if (Number.isFinite(nextReadsLimit) && nextReadsLimit >= 100) ledger.readsLimit = nextReadsLimit;
      if (Number.isFinite(nextBaseBw) && nextBaseBw >= 0) ledger.baselineBandwidthGb = Number(nextBaseBw.toFixed(3));
      if (Number.isFinite(nextBaseReads) && nextBaseReads >= 0) ledger.baselineReads = Math.floor(nextBaseReads);

      const pmMeta = paymentMethodsService.getAdminMeta();
      const billing = flushUsageLedger(pmMeta.appwriteReadCount || 0, true);
      res.setHeader('Cache-Control', 'no-store, private');
      res.json({ ok: true, billing });
    }),
  );

  app.post(
    '/api/appwrite/provision',
    requireOwner,
    asyncHandler(async (_req, res) => {
      const result = await ensureAppwriteSchema();
      res.json({ ok: true, ...result });
    }),
  );

  function loadAppwriteBootstrapBackupPayload(): BackupMigrationInput | null {
    const verifiedBackupFile = path.join(ROOT_DIR, 'backups', 'firebase-backup-2026-11-30.json');

    let backupPayload: BackupMigrationInput | null = null;
    if (fs.existsSync(verifiedBackupFile)) {
      const parsed = JSON.parse(fs.readFileSync(verifiedBackupFile, 'utf8')) as {
        data?: BackupMigrationInput;
        settings?: BackupMigrationInput['settings'];
        categories?: BackupMigrationInput['categories'];
        products?: BackupMigrationInput['products'];
      };
      backupPayload = parsed.data || parsed;
    }

    const db = readStoreDb();
    const mergedProductsMap = new Map<string, NonNullable<BackupMigrationInput['products']>[number]>();
    for (const source of [
      backupPayload?.products || [],
      (db.products as unknown as BackupMigrationInput['products']) || [],
    ]) {
      for (const p of source) {
        const key = String(p.id || p.sku || '').trim();
        if (key) mergedProductsMap.set(key, p);
      }
    }

    const mergedCatsMap = new Map<string, NonNullable<BackupMigrationInput['categories']>[number]>();
    for (const source of [
      backupPayload?.categories || [],
      (db.categories as unknown as BackupMigrationInput['categories']) || [],
    ]) {
      for (const c of source) {
        const key = String(c.key || c.id || '').trim();
        if (key) mergedCatsMap.set(key, c);
      }
    }

    const mergedSettings = {
      ...(backupPayload?.settings || {}),
      ...((db.settings as unknown as BackupMigrationInput['settings']) || {}),
    } as BackupMigrationInput['settings'];

    const mergedProducts = [...mergedProductsMap.values()];
    const mergedCategories = [...mergedCatsMap.values()];
    if (!mergedProducts.length && !mergedCategories.length) return null;

    return {
      settings: mergedSettings,
      categories: mergedCategories,
      products: mergedProducts,
      orders:
        Array.isArray(db.orders) && db.orders.length
          ? (db.orders as unknown as BackupMigrationInput['orders'])
          : backupPayload?.orders || [],
      managerEmails:
        Array.isArray(db.managers) && db.managers.length
          ? (db.managers as unknown as BackupMigrationInput['managerEmails'])
          : backupPayload?.managerEmails || [],
      users: backupPayload?.users || [],
      adminUsers: backupPayload?.adminUsers || [],
    };
  }

  app.post(
    '/api/appwrite/migrate',
    requireOwner,
    express.json({ limit: '25mb' }),
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as { backup?: BackupMigrationInput; uploadImagesToStorage?: boolean };
      const payload = body.backup || loadAppwriteBootstrapBackupPayload();

      if (!payload || (!payload.products?.length && !payload.categories?.length)) {
        res.status(400).json({ error: 'لا توجد بيانات نسخة احتياطية صالحة للنقل إلى Appwrite' });
        return;
      }

      const report = await migrateBackupToAppwrite(payload, {
        uploadImagesToStorage: body.uploadImagesToStorage !== false,
      });
      res.json(report);
    }),
  );

  app.post(
    '/api/appwrite/bootstrap-all',
    requireOwner,
    express.json({ limit: '25mb' }),
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as { backup?: BackupMigrationInput; uploadImagesToStorage?: boolean };
      const payload = body.backup || loadAppwriteBootstrapBackupPayload();
      if (!payload || (!payload.products?.length && !payload.categories?.length)) {
        res.status(400).json({ error: 'لا توجد بيانات نسخة احتياطية صالحة للتهيئة والنقل' });
        return;
      }
      const provision = await ensureAppwriteSchema();
      const migration = await migrateBackupToAppwrite(payload, {
        uploadImagesToStorage: body.uploadImagesToStorage !== false,
      });
      const encryptedBackup = isBackupEncryptionConfigured()
        ? await createEncryptedBackup('manual', 'initial-appwrite-cutover')
        : null;
      res.json({ ok: migration.ok, provision, migration, encryptedBackup });
    }),
  );

  app.get(
    '/api/appwrite/backups',
    requireOwner,
    asyncHandler(async (_req, res) => {
      const [status, backups] = await Promise.all([getEncryptedBackupStatus(), listEncryptedBackups()]);
      res.json({ status, backups });
    }),
  );

  app.post(
    '/api/appwrite/backups',
    requireOwner,
    asyncHandler(async (req, res) => {
      const label = str((req.body as { label?: unknown })?.label, 120);
      const created = await createEncryptedBackup('manual', label || undefined);
      res.status(201).json({ backup: created });
    }),
  );

  app.post(
    '/api/appwrite/backups/:fileId/restore',
    requireOwner,
    asyncHandler(async (req, res) => {
      const fileId = str(req.params.fileId, 64);
      if (!fileId) {
        res.status(400).json({ error: 'معرّف النسخة غير صالح' });
        return;
      }
      const result = await restoreEncryptedBackup(fileId);
      res.json(result);
    }),
  );

  app.post(
    '/api/appwrite/admin-users',
    requireOwner,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as {
        username?: string;
        email?: string;
        password?: string;
        name?: string;
        role?: 'owner' | 'manager';
      };
      const username = str(body.username, 80);
      const password = String(body.password || '');
      const role = body.role === 'owner' ? 'owner' : 'manager';
      const email = (
        body.email || (username.includes('@') ? username : `${username.toLowerCase()}@admin.newtech.local`)
      ).trim();

      if (username.length < 3 || password.length < 8) {
        res.status(400).json({ error: 'اسم المستخدم 3 أحرف على الأقل وكلمة المرور 8 أحرف على الأقل' });
        return;
      }
      const record = await provisionAppwriteAdminUser({
        username,
        email,
        password,
        name: str(body.name, 100) || username,
        role,
        addedByUid: req.authIdentity?.email || req.authIdentity?.username || 'owner',
      });
      res.json({ user: record });
    }),
  );

  // --- SEO Endpoints: robots.txt & sitemap.xml ---
  app.get('/robots.txt', (req, res) => {
    const origin = getRequestOrigin(req);
    const body = [
      'User-agent: *',
      'Allow: /',
      'Allow: /shop',
      'Allow: /product/',
      'Allow: /privacy',
      'Disallow: /admin',
      'Disallow: /admin/',
      'Disallow: /admin-app',
      'Disallow: /admin-app/',
      'Disallow: /owner',
      'Disallow: /owner/',
      'Disallow: /api/',
      'Disallow: /cart',
      'Disallow: /checkout',
      'Disallow: /orders',
      'Disallow: /favorites',
      'Disallow: /wishlist',
      'Disallow: /account',
      'Disallow: /profile',
      '',
      `Sitemap: ${origin}/sitemap.xml`,
      '',
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(body);
  });

  app.get('/sitemap.xml', (req, res) => {
    const xml = buildSitemapXml(getRequestOrigin(req), readStoreDb());
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(xml);
  });

  // --- Google Play Console TWA Digital Asset Links ---
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const db = readStoreDb();
    const packageName = String(
      db.settings?.androidPackageName || process.env.ANDROID_PACKAGE_NAME || 'com.newtech.store',
    ).trim();
    const rawSha = String(db.settings?.androidSha256 || process.env.ANDROID_SHA256_FINGERPRINT || '').trim();
    const fingerprints = rawSha
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  // Unknown /api/* routes return JSON 404 instead of the SPA HTML.
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'نقطة النهاية المطلوبة غير موجودة' });
  });

  const httpServer = http.createServer(app);

  // --- Vite / Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port: PORT,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    // Inject route-specific SEO HTML on SPA page requests before Vite's SPA fallback
    app.get('*', async (req, res, next) => {
      const p = req.path || '/';
      if (
        req.method !== 'GET' ||
        path.extname(p) !== '' ||
        p.startsWith('/api/') ||
        p.startsWith('/@') ||
        p.startsWith('/src/') ||
        p.startsWith('/node_modules/') ||
        p.startsWith('/__') ||
        p.startsWith('/.well-known/') ||
        p.startsWith('/store-images/') ||
        p.startsWith('/promo-media/')
      ) {
        return next();
      }
      const accept = String(req.headers.accept || '');
      if (accept && !accept.includes('text/html') && !accept.includes('*/*')) {
        return next();
      }
      try {
        if (p === '/admin-app' || p.startsWith('/admin-app/')) {
          res.redirect(302, '/admin');
          return;
        }
        const isAdminPagePath =
          p === '/admin' || p.startsWith('/admin/') || p === '/owner' || p.startsWith('/owner/');
        const indexPath = path.join(ROOT_DIR, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
        if (isAdminPagePath) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
          res.setHeader('Cache-Control', 'no-store, max-age=0');
          res.send(transformed);
          return;
        }
        const db = readStoreDb();
        res.send(injectRouteSeoHtml(transformed, req, db));
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const storeDistDir = fs.existsSync(path.join(ROOT_DIR, 'dist'))
      ? path.join(ROOT_DIR, 'dist')
      : path.join(ROOT_DIR, 'dist-store');
    const storeDistIndexPath = path.join(storeDistDir, 'index.html');

    const staticOptions = {
      index: false,
      setHeaders: (res: Response, filePath: string) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (/\.(png|jpe?g|webp|gif|svg|ico|woff2?)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
        }
      },
    };

    app.use(express.static(storeDistDir, staticOptions));

    app.get('*', (req, res) => {
      const p = req.path || '/';
      if (p === '/admin-app' || p.startsWith('/admin-app/')) {
        res.redirect(302, '/admin');
        return;
      }
      const isAdminPagePath =
        p === '/admin' || p.startsWith('/admin/') || p === '/owner' || p.startsWith('/owner/');
      if (fs.existsSync(storeDistIndexPath)) {
        if (isAdminPagePath) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
          res.setHeader('Cache-Control', 'no-store, max-age=0');
          res.sendFile(storeDistIndexPath);
          return;
        }
        const html = fs.readFileSync(storeDistIndexPath, 'utf8');
        const db = readStoreDb();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectRouteSeoHtml(html, req, db));
        return;
      }
      res.sendFile(storeDistIndexPath);
    });
  }

  // Global error handler — registered LAST so it also catches errors from Vite/static.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    if (res.headersSent) return;
    const tooLarge = (err as { type?: string })?.type === 'entity.too.large';
    res.status(tooLarge ? 413 : 500).json({
      error: tooLarge ? 'حجم الطلب كبير جدًا' : 'حدث خطأ داخلي في الخادم',
    });
  });

  if (!getEnvOwnerCredentials() && !readClaimedOwner() && !(process.env.OWNER_SETUP_TOKEN || '').trim()) {
    console.warn(
      '[security] No owner account configured and OWNER_SETUP_TOKEN is not set. ' +
        'Set OWNER_USERNAME/OWNER_PASSWORD or OWNER_SETUP_TOKEN to allow owner sign-in.',
    );
  }

  async function bootstrapAppwriteIfNeededOnStartup() {
    if (!isAppwriteServerConfigured()) {
      appwriteStartupState = { status: 'skipped', error: 'Appwrite credentials not set', result: null };
      return;
    }
    appwriteStartupState = { status: 'running', error: null, result: null };
    try {
      const schema = await ensureAppwriteSchema();
      const envOwner = getEnvOwnerCredentials();
      if (envOwner && !readClaimedOwner()) {
        await bootstrapAppwriteOwnerAccount(envOwner).catch((err) => {
          console.warn('[appwrite] Owner bootstrap skipped:', err instanceof Error ? err.message : err);
        });
      }
      const payload = loadAppwriteBootstrapBackupPayload();
      const { databases } = createAppwriteServerServices();
      const existingProducts = await databases
        .listDocuments(schema.databaseId, APPWRITE_COLLECTIONS.products, [Query.limit(1)])
        .catch(() => null);
      if (existingProducts && existingProducts.total > 0) {
        // Hydrate server catalog snapshot cleanly from resolved Appwrite DB on startup
        catalogSyncedAt = 0;
        await syncCatalogFromAppwrite();
        const syncedDb = readStoreDb();
        if (syncedDb.products.length > 0) {
          catalogLastSyncedIso = new Date().toISOString();
          catalogSource = 'appwrite-live';
          staticCatalogMemo = null;
        }
        let initialBackupId: string | null = null;
        if (isBackupEncryptionConfigured()) {
          const existingBackups = await listEncryptedBackups().catch(() => []);
          if (existingBackups.length === 0) {
            const b = await createEncryptedBackup('auto', 'initial-appwrite-cutover');
            initialBackupId = b.fileId;
          } else {
            initialBackupId = existingBackups[0].fileId;
          }
        }
        appwriteStartupState = {
          status: 'skipped',
          error: null,
          result: {
            databaseId: schema.databaseId,
            existingProducts: existingProducts.total,
            sharedBackupBucket: schema.sharedBackupBucket,
            mediaBucketId: schema.mediaBucketId,
            encryptedBackupFileId: initialBackupId,
          },
        };
        return;
      }
      if (!payload || (!payload.products?.length && !payload.categories?.length)) {
        appwriteStartupState = { status: 'skipped', error: 'No local backup payload found', result: null };
        return;
      }
      console.log('[appwrite] Auto-provisioning and migrating initial catalog to Appwrite Cloud...');
      const migration = await migrateBackupToAppwrite(payload, { uploadImagesToStorage: true });
      if (!migration.ok) {
        throw new Error(
          `Post-migration count verification mismatch (products=${migration.verification.productsInAppwrite}/${migration.productsMigrated}, categories=${migration.verification.categoriesInAppwrite}/${migration.categoriesMigrated})`,
        );
      }
      let backupMeta = null;
      if (isBackupEncryptionConfigured()) {
        backupMeta = await createEncryptedBackup('auto', 'initial-appwrite-cutover');
      }
      appwriteStartupState = {
        status: 'completed',
        error: null,
        result: {
          productsMigrated: migration.productsMigrated,
          productsVerifiedInAppwrite: migration.verification.productsInAppwrite,
          categoriesMigrated: migration.categoriesMigrated,
          categoriesVerifiedInAppwrite: migration.verification.categoriesInAppwrite,
          ordersMigrated: migration.ordersMigrated,
          uploadedImages: migration.uploadedImages,
          reusedImages: migration.reusedImages,
          roundTripMatch: migration.verification.roundTripMatch,
          sharedBackupBucket: schema.sharedBackupBucket,
          mediaBucketId: schema.mediaBucketId,
          encryptedBackupFileId: backupMeta?.fileId || null,
        },
      };
      console.log('[appwrite] Initial migration complete:', appwriteStartupState.result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appwriteStartupState = { status: 'error', error: msg, result: null };
      if (isAppwriteQuotaMessage(msg)) {
        console.log('[appwrite] Startup auto-bootstrap deferred (Appwrite bandwidth quota exceeded); using local store copy.');
      } else {
        console.warn('[appwrite] Startup auto-bootstrap skipped/failed:', msg);
      }
    }
  }

  startAppwriteBackupScheduler();
  void bootstrapAppwriteIfNeededOnStartup();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`New_Tech server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
