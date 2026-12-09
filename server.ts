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
import {
  APPWRITE_SERVER_CONFIG,
  bootstrapAppwriteOwnerAccount,
  createAppwriteServerServices,
  ensureAppwriteSchema,
  fetchAppwriteCatalogSnapshot,
  getAppwriteStatusSummary,
  isAppwriteServerConfigured,
  migrateBackupToAppwrite,
  provisionAppwriteAdminUser,
  testAppwriteCloudConnection,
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
const CATALOG_FALLBACK_PATH = path.join(ROOT_DIR, 'public', 'catalog-fallback.json');
const BACKUP_SEED_PATH = path.join(ROOT_DIR, 'backups', 'firestore-backup-pre-migration.json');

const RAW_APP_URL = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
const CANONICAL_ORIGIN = /^https?:\/\//i.test(RAW_APP_URL) ? RAW_APP_URL : 'https://new-tech-sound.ai.studio';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const ORDER_NO_RE = /^NT-[0-9]{6}-[0-9]{4}$/;
const AW_PREFIX = 'Bearer aw:';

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
  for (const candidatePath of [CATALOG_FALLBACK_PATH, SEED_PATH, BACKUP_SEED_PATH]) {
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

function signSessionToken(payload: { sub: string; role: 'owner'; ver?: number }): string {
  const body = {
    sub: payload.sub,
    role: payload.role,
    ver: payload.ver || 1,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): { sub: string; role: 'owner' } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: string;
      role?: 'owner';
      ver?: number;
      exp?: number;
    };
    if (!parsed.sub || parsed.role !== 'owner' || !parsed.exp || parsed.exp < Date.now()) return null;
    const claimed = readClaimedOwner();
    if (claimed && (claimed.tokenVersion || 1) !== (parsed.ver || 1)) return null;
    return { sub: parsed.sub, role: 'owner' };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Catalog cache: the SERVER reads Appwrite Cloud (at most once per TTL).
// ---------------------------------------------------------------------------
const CATALOG_TTL_MS = 10 * 60 * 1000;
const CATALOG_ERROR_BACKOFF_MS = 5 * 60 * 1000;
const CATALOG_QUOTA_BACKOFF_MS = 30 * 60 * 1000;
let catalogSyncedAt = 0;
let catalogLastErrorAt = 0;
let catalogLastErrorWasQuota = false;
let catalogQuotaLoggedOnce = false;
let catalogSyncPromise: Promise<void> | null = null;

function isAppwriteQuotaMessage(msg: string): boolean {
  return /bandwidth limit|billing cycle|budget cap|plan limit|quota/i.test(msg);
}

function syncCatalogFromAppwrite(): Promise<void> {
  const now = Date.now();
  if (now - catalogSyncedAt < CATALOG_TTL_MS) return Promise.resolve();
  const activeBackoff = catalogLastErrorWasQuota ? CATALOG_QUOTA_BACKOFF_MS : CATALOG_ERROR_BACKOFF_MS;
  if (now - catalogLastErrorAt < activeBackoff) return Promise.resolve();
  if (catalogSyncPromise) return catalogSyncPromise;

  catalogSyncPromise = (async () => {
    try {
      if (!isAppwriteServerConfigured()) return;
      const snap = await fetchAppwriteCatalogSnapshot();
      const db = readStoreDb();
      if (snap.settings) {
        db.settings = { ...db.settings, ...(snap.settings as unknown as Record<string, unknown>) };
      }
      if (snap.categories.length > 0) {
        db.categories = snap.categories as unknown as Array<Record<string, unknown>>;
      }
      if (snap.products.length > 0) {
        db.products = snap.products as unknown as Array<Record<string, unknown>>;
      }
      writeStoreDb(db);
      catalogSyncedAt = Date.now();
      catalogLastErrorWasQuota = false;
      catalogQuotaLoggedOnce = false;
    } catch (err) {
      catalogLastErrorAt = Date.now();
      const msg = (err as Error)?.message || String(err);
      catalogLastErrorWasQuota = isAppwriteQuotaMessage(msg);
      if (catalogLastErrorWasQuota) {
        if (!catalogQuotaLoggedOnce) {
          catalogQuotaLoggedOnce = true;
          console.log(
            '[appwrite] Bandwidth quota reached; serving local store copy cleanly for 30m:',
            msg,
          );
        }
      } else {
        console.log('[appwrite] Catalog sync paused; serving last saved copy:', msg);
      }
    } finally {
      catalogSyncPromise = null;
    }
  })();
  return catalogSyncPromise;
}

function extractAppwriteToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith(AW_PREFIX) ? authHeader.slice(AW_PREFIX.length).trim() : '';
}

// ---------------------------------------------------------------------------
// Authorization
// ---------------------------------------------------------------------------
async function resolveAdminIdentity(req: Request): Promise<AuthIdentity | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const rawToken = authHeader.slice(7).trim();

  if (rawToken.startsWith('aw:')) {
    const jwt = rawToken.slice(3);
    const awUser = await verifyAppwriteJwtIdentity(jwt);
    if (!awUser?.role) return null;
    return {
      role: awUser.role,
      email: awUser.email,
      via: 'credentials',
    };
  }

  const session = verifySessionToken(rawToken);
  if (session) return { role: 'owner', username: session.sub, via: 'credentials' };
  return null;
}

const requireAdmin = asyncHandler(async (req, res, next) => {
  const identity = await resolveAdminIdentity(req);
  if (!identity) {
    res.status(401).json({ error: 'غير مصرح بالدخول — يرجى تسجيل الدخول أولًا' });
    return;
  }
  req.authIdentity = identity;
  next();
});

const requireOwner = asyncHandler(async (req, res, next) => {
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
  const awToken = extractAppwriteToken(req);
  if (awToken) {
    const awUser = await verifyAppwriteJwtIdentity(awToken);
    if (
      awUser &&
      awUser.emailVerified &&
      typeof order.customerUid === 'string' &&
      order.customerUid &&
      awUser.uid === order.customerUid
    ) {
      return true;
    }
  }

  const providedPhone = normalizePhoneDigits(
    String(
      (req.body as Record<string, unknown> | undefined)?.phone ||
        req.query?.phone ||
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
  ]);
  allowed.delete('updatedAt');
  const out: Record<string, unknown> = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (!allowed.has(k)) continue;
    if (OWNER_ONLY_SETTING_KEYS.has(k) && !isOwner) continue;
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
  if (p.oldPrice !== undefined) {
    const old = Number(p.oldPrice);
    p.oldPrice = Number.isFinite(old) && old >= 0 ? old : 0;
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
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/png':
      return buf[0] === 0x89 && ascii(1, 4) === 'PNG';
    case 'image/gif':
      return ascii(0, 4) === 'GIF8';
    case 'image/webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'video/mp4':
    case 'video/quicktime':
      return ascii(4, 8) === 'ftyp';
    case 'video/webm':
      return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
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
  // The promo upload route is skipped: it authenticates FIRST, then parses 22mb.
  const defaultJsonParser = express.json({ limit: '6mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/promo-media' || req.path === '/api/appwrite/migrate') {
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

  app.get(
    '/api/auth/manager-check',
    asyncHandler(async (req, res) => {
      if (!extractAppwriteToken(req)) {
        res.json({ isAdmin: false, role: null });
        return;
      }
      const identity = await resolveAdminIdentity(req);
      if (!identity) {
        res.json({ isAdmin: false, role: null });
        return;
      }
      res.json({ isAdmin: true, role: identity.role, email: identity.email });
    }),
  );

  // --- Public Store Routes ---
  app.get(
    '/api/store/public',
    asyncHandler(async (_req, res) => {
      const cachedDb = readStoreDb();
      const isColdEmpty = cachedDb.products.length === 0 && cachedDb.categories.length === 0;
      if (catalogSyncedAt === 0 && isColdEmpty) {
        await syncCatalogFromAppwrite();
      } else {
        void syncCatalogFromAppwrite();
      }
      const db = isColdEmpty ? readStoreDb() : cachedDb;
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30, must-revalidate, stale-while-revalidate=300');
      res.json({ settings: db.settings, categories: db.categories, products: db.products });
    }),
  );

  // Paginated public product catalog endpoint to support on-demand page loading
  app.get(
    '/api/store/products',
    asyncHandler(async (req, res) => {
      const cachedDb = readStoreDb();
      const isColdEmpty = cachedDb.products.length === 0 && cachedDb.categories.length === 0;
      if (catalogSyncedAt === 0 && isColdEmpty) {
        await syncCatalogFromAppwrite();
      } else {
        void syncCatalogFromAppwrite();
      }
      const db = isColdEmpty ? readStoreDb() : cachedDb;

      const cat = String(req.query?.cat || 'all').trim();
      const q = String(req.query?.q || '').trim().toLowerCase();
      const sort = String(req.query?.sort || 'featured').trim();
      const rawLimit = Number(req.query?.limit);
      const limitCount = Number.isFinite(rawLimit) ? Math.min(48, Math.max(1, Math.floor(rawLimit))) : 12;
      const rawPage = Number(req.query?.page);

      let list = [...db.products];
      if (cat && cat !== 'all') {
        const scope = new Set<string>();
        const walk = (key: string) => {
          if (!key || scope.has(key)) return;
          scope.add(key);
          for (const c of db.categories) {
            if (String(c.parent || '') === key) walk(String(c.key || ''));
          }
        };
        walk(cat);
        list = list.filter((p) => scope.has(String(p.category || '')));
      }
      if (q) {
        list = list.filter((p) => {
          const catObj = db.categories.find((c) => String(c.key) === String(p.category));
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
      await syncCatalogFromAppwrite();

      const db = readStoreDb();

      // Never overwrite an existing order.
      const existing = db.orders.find((o) => String(o.orderNo || '').toUpperCase() === orderNo);
      if (existing) {
        const existingPhone = normalizePhoneDigits(
          String(((existing.customer || {}) as Record<string, unknown>).phone || ''),
        );
        if (phonesMatch(normalizePhoneDigits(customer.phone), existingPhone)) {
          // Idempotent retry from the same customer: return the original, change nothing.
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
        const qty = Math.floor(Number(rawItem?.qty));
        if (!ref || !Number.isFinite(qty) || qty < 1 || qty > 100) {
          res.status(400).json({ error: 'كمية أو معرف أحد المنتجات غير صالح' });
          return;
        }
        const prod = db.products.find((p) => String(p.id || '') === ref || String(p.sku || '') === ref);
        if (!prod) {
          res.status(400).json({ error: 'أحد المنتجات غير متوفر في المتجر' });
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
          image: String(prod.image || ''),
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
        status: 'new',
        placedAt: now, // server time, not client time
        updatedAt: now,
      };

      db.orders.unshift(cleanOrder);
      writeStoreDb(db);
      res.status(201).json({ tracking: buildPublicTracking(cleanOrder) });
    }),
  );

  app.get(
    '/api/orders/track/:orderNo',
    orderTrackLimiter,
    asyncHandler(async (req, res) => {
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
      // Identical response for "not found" and "wrong phone" -> no order-number enumeration.
      if (!found || !allowed) {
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
      const status = String(order.status || 'new');
      if (status === 'cancelled') {
        res.json({ tracking: buildPublicTracking(order) });
        return;
      }
      if (status !== 'new' && status !== 'preparing') {
        res.status(400).json({ error: 'لا يمكن إلغاء الطلب بعد شحنه أو إتمامه' });
        return;
      }
      db.orders[idx] = { ...order, status: 'cancelled', updatedAt: new Date().toISOString() };
      writeStoreDb(db);
      res.json({ tracking: buildPublicTracking(db.orders[idx]) });
    }),
  );

  // Customers cannot permanently delete orders; they can only cancel.
  app.delete('/api/orders/:orderNo', (_req, res) => {
    res.status(403).json({ error: 'لا يمكن للعميل حذف الطلب نهائياً، يمكنك إلغاء الطلب فقط.' });
  });

  // --- Protected Admin Routes ---
  app.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res) => {
    const db = readStoreDb();
    res.json({ identity: req.authIdentity, orders: db.orders, managers: db.managers });
  });

  app.put('/api/admin/settings', requireAdmin, (req: AuthedRequest, res) => {
    const db = readStoreDb();
    const patch = sanitizeSettingsPatch(req.body, db.settings, req.authIdentity?.role === 'owner');
    db.settings = { ...db.settings, ...patch, updatedAt: new Date().toISOString() };
    writeStoreDb(db);
    catalogSyncedAt = Date.now();
    res.json({ settings: db.settings });
  });

  app.post('/api/admin/products', requireAdmin, (req, res) => {
    const prod = sanitizeProduct(req.body);
    if (!prod) {
      res.status(400).json({ error: 'اسم المنتج والكود والسعر مطلوبة وبصيغة صحيحة' });
      return;
    }
    const db = readStoreDb();
    const idx = db.products.findIndex(
      (p) => (hasId(prod.id) && p.id === prod.id) || p.sku === prod.sku,
    );
    const now = new Date().toISOString();
    if (idx >= 0) {
      db.products[idx] = { ...prod, createdAt: db.products[idx].createdAt ?? prod.createdAt ?? now };
      writeStoreDb(db);
      catalogSyncedAt = Date.now();
      res.json({ product: db.products[idx] });
      return;
    }
    const created = { ...prod, createdAt: prod.createdAt || now };
    db.products.unshift(created);
    writeStoreDb(db);
    catalogSyncedAt = Date.now();
    res.json({ product: created });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    const db = readStoreDb();
    db.products = db.products.filter((p) => p.id !== id && p.sku !== id);
    writeStoreDb(db);
    catalogSyncedAt = Date.now();
    res.json({ ok: true });
  });

  app.post('/api/admin/categories', requireAdmin, (req, res) => {
    const cat = sanitizeCategory(req.body);
    if (!cat) {
      res.status(400).json({ error: 'اسم التصنيف والمفتاح مطلوبان' });
      return;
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
    catalogSyncedAt = Date.now();
    res.json({ category: cat });
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    const db = readStoreDb();
    db.categories = db.categories.filter((c) => c.id !== id && c.key !== id);
    writeStoreDb(db);
    catalogSyncedAt = Date.now();
    res.json({ ok: true });
  });

  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    const patch = (req.body || {}) as { status?: string; paymentVerified?: boolean };
    const db = readStoreDb();
    const idx = db.orders.findIndex((o) => o.id === id || o.orderNo === id);
    if (idx < 0) {
      res.status(404).json({ error: 'الطلب غير موجود' });
      return;
    }
    if (patch.status && !['new', 'preparing', 'shipped', 'done', 'cancelled'].includes(patch.status)) {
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
    res.json({ order: db.orders[idx] });
  });

  app.delete('/api/admin/orders/:id', requireOwner, (req, res) => {
    const id = String(req.params.id || '').trim();
    const db = readStoreDb();
    const before = db.orders.length;
    db.orders = db.orders.filter((o) => o.id !== id && o.orderNo !== id);
    if (db.orders.length === before) {
      res.status(404).json({ error: 'الطلب غير موجود' });
      return;
    }
    writeStoreDb(db);
    res.json({ ok: true, id });
  });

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

  app.post('/api/admin/reset', requireOwner, (_req, res) => {
    const current = readStoreDb();
    const seed = loadSeedData();
    const nextDb: StoreDb = { ...seed, orders: current.orders, managers: current.managers };
    writeStoreDb(nextDb);
    catalogSyncedAt = Date.now();
    res.json({ settings: nextDb.settings, categories: nextDb.categories, products: nextDb.products });
  });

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
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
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
      if (cachedHealthCheck && now - cachedHealthCheck.ts < ttl) {
        res.json({ ...cachedHealthCheck.data, startupBootstrap: appwriteStartupState });
        return;
      }
      const check = await testAppwriteCloudConnection();
      const quotaHit = Array.isArray(check.errors) && check.errors.some((e) => isAppwriteQuotaMessage(String(e)));
      cachedHealthCheck = { ts: now, quotaHit, data: check as unknown as Record<string, unknown> };
      res.json({ ...check, startupBootstrap: appwriteStartupState });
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
    const catalogFallbackFile = path.join(ROOT_DIR, 'public', 'catalog-fallback.json');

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

    let fallbackPayload: {
      settings?: BackupMigrationInput['settings'];
      categories?: BackupMigrationInput['categories'];
      products?: BackupMigrationInput['products'];
    } | null = null;
    if (fs.existsSync(catalogFallbackFile)) {
      fallbackPayload = JSON.parse(fs.readFileSync(catalogFallbackFile, 'utf8')) as {
        settings?: BackupMigrationInput['settings'];
        categories?: BackupMigrationInput['categories'];
        products?: BackupMigrationInput['products'];
      };
    }

    const db = readStoreDb();
    const mergedProductsMap = new Map<string, NonNullable<BackupMigrationInput['products']>[number]>();
    for (const source of [
      backupPayload?.products || [],
      fallbackPayload?.products || [],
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
      fallbackPayload?.categories || [],
      (db.categories as unknown as BackupMigrationInput['categories']) || [],
    ]) {
      for (const c of source) {
        const key = String(c.key || c.id || '').trim();
        if (key) mergedCatsMap.set(key, c);
      }
    }

    const mergedSettings = {
      ...(backupPayload?.settings || {}),
      ...(fallbackPayload?.settings || {}),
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
        const indexPath = path.join(ROOT_DIR, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const db = readStoreDb();
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectRouteSeoHtml(transformed, req, db));
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    const distIndexPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      if (fs.existsSync(distIndexPath)) {
        const html = fs.readFileSync(distIndexPath, 'utf8');
        const db = readStoreDb();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectRouteSeoHtml(html, req, db));
        return;
      }
      res.sendFile(distIndexPath);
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
      if (envOwner) {
        await bootstrapAppwriteOwnerAccount(envOwner).catch((err) => {
          console.warn('[appwrite] Owner bootstrap skipped:', err instanceof Error ? err.message : err);
        });
      }
      const payload = loadAppwriteBootstrapBackupPayload();
      const expectedProductsCount = Math.max(48, payload?.products?.length || 0);
      const { databases } = createAppwriteServerServices();
      const existingProducts = await databases
        .listDocuments(schema.databaseId, APPWRITE_COLLECTIONS.products, [Query.limit(100)])
        .catch(() => null);
      if (existingProducts && existingProducts.total >= expectedProductsCount) {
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
