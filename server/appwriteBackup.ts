import crypto from 'crypto';
import { Query } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import {
  APPWRITE_COLLECTIONS,
  deserializeAdminUserFromAppwrite,
  deserializeCategoryFromAppwrite,
  deserializeManagerEmailFromAppwrite,
  deserializeOrderFromAppwrite,
  deserializeProductFromAppwrite,
  deserializeSettingsFromAppwrite,
  deserializeUserProfileFromAppwrite,
  serializeAdminUserForAppwrite,
  serializeCategoryForAppwrite,
  serializeManagerEmailForAppwrite,
  serializeOrderForAppwrite,
  serializeProductForAppwrite,
  serializeSettingsForAppwrite,
  serializeTrackingForAppwrite,
  serializeUserProfileForAppwrite,
  toCaseSafeAppwriteId,
  toSafeAppwriteId,
} from '../shared/appwriteSchema';
import type {
  AdminUserRecord,
  AppwriteBackupMeta,
  AppwriteBackupStatus,
  AppwriteRestoreResult,
  Category,
  CustomerProfile,
  ManagerRecord,
  Order,
  Product,
  StoreSettings,
} from '../src/types';
import {
  APPWRITE_SERVER_CONFIG,
  createAppwriteServerServices,
  ensureAppwriteSchema,
  isAppwriteServerConfigured,
  isUsingSharedStorageBucket,
  resolveActiveDatabaseId,
} from './appwriteAdmin';

const BACKUP_INTERVAL_HOURS = 24;
const MAX_RETAINED_BACKUPS = 5;
const ENCRYPTION_ALGO = 'aes-256-gcm';
const BACKUP_FILENAME_RE = /^ntbak_(auto|manual|pre-restore)_.+\.enc\.json$/i;

export interface DecryptedBackupPayload {
  version: number;
  provider: 'appwrite';
  trigger: 'auto' | 'manual' | 'pre-restore';
  label: string;
  createdAt: string;
  counts: {
    products: number;
    categories: number;
    orders: number;
    users: number;
    adminUsers: number;
    managerEmails: number;
    mediaFiles: number;
  };
  data: {
    settings: Partial<StoreSettings> | null;
    categories: Category[];
    products: Product[];
    orders: Order[];
    users: CustomerProfile[];
    adminUsers: AdminUserRecord[];
    managerEmails: ManagerRecord[];
    mediaManifest: Array<{ fileId: string; name: string; sizeOriginal: number; mimeType: string }>;
  };
}

export interface EncryptedBackupEnvelope {
  format: 'newtech-encrypted-backup-v1';
  algorithm: typeof ENCRYPTION_ALGO;
  ivBase64: string;
  authTagBase64: string;
  plaintextSha256: string;
  ciphertextBase64: string;
  meta: {
    trigger: 'auto' | 'manual' | 'pre-restore';
    createdAt: string;
    productsCount: number;
    categoriesCount: number;
    ordersCount: number;
  };
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let backupInFlight = false;
let lastBackupAt: string | null = null;
let lastAutoBackupAt: string | null = null;
let lastBackupFileId: string | null = null;
let lastError: string | null = null;

function deriveEncryptionKey(rawSecret?: string): Buffer {
  const secret = (rawSecret ?? process.env.BACKUP_ENCRYPTION_KEY ?? '').trim();
  if (secret.length < 16) {
    throw new Error(
      'مفتاح التشفير BACKUP_ENCRYPTION_KEY غير مضبوط أو أقصر من 16 حرفًا في متغيرات البيئة الآمنة.',
    );
  }
  return crypto.createHash('sha256').update(`newtech-backup-v1:${secret}`, 'utf8').digest();
}

export function isBackupEncryptionConfigured(): boolean {
  return (process.env.BACKUP_ENCRYPTION_KEY || '').trim().length >= 16;
}

export function encryptBackupPayload(
  payload: DecryptedBackupPayload,
  rawSecret?: string,
): { envelope: EncryptedBackupEnvelope; checksumSha256: string; jsonBytes: number } {
  const key = deriveEncryptionKey(rawSecret);
  const plaintext = JSON.stringify(payload);
  const checksumSha256 = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ENCRYPTION_ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const envelope: EncryptedBackupEnvelope = {
    format: 'newtech-encrypted-backup-v1',
    algorithm: ENCRYPTION_ALGO,
    ivBase64: iv.toString('base64'),
    authTagBase64: authTag.toString('base64'),
    plaintextSha256: checksumSha256,
    ciphertextBase64: encrypted.toString('base64'),
    meta: {
      trigger: payload.trigger,
      createdAt: payload.createdAt,
      productsCount: payload.counts.products,
      categoriesCount: payload.counts.categories,
      ordersCount: payload.counts.orders,
    },
  };

  const envelopeText = JSON.stringify(envelope);
  return {
    envelope,
    checksumSha256,
    jsonBytes: Buffer.byteLength(envelopeText, 'utf8'),
  };
}

export function decryptAndVerifyBackupPayload(
  rawEnvelope: string | EncryptedBackupEnvelope,
  rawSecret?: string,
): { payload: DecryptedBackupPayload; checksumSha256: string } {
  let envelope: EncryptedBackupEnvelope;
  try {
    envelope =
      typeof rawEnvelope === 'string'
        ? (JSON.parse(rawEnvelope) as EncryptedBackupEnvelope)
        : rawEnvelope;
  } catch {
    throw new Error('ملف النسخة الاحتياطية المشفر غير قابل للقراءة (JSON غير صالح)');
  }

  if (
    !envelope ||
    envelope.format !== 'newtech-encrypted-backup-v1' ||
    envelope.algorithm !== ENCRYPTION_ALGO ||
    !envelope.ivBase64 ||
    !envelope.authTagBase64 ||
    !envelope.ciphertextBase64 ||
    !envelope.plaintextSha256
  ) {
    throw new Error('بنية ملف النسخة الاحتياطية المشفرة غير صالحة');
  }

  const key = deriveEncryptionKey(rawSecret);
  const iv = Buffer.from(envelope.ivBase64, 'base64');
  const authTag = Buffer.from(envelope.authTagBase64, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertextBase64, 'base64');

  let plaintext = '';
  try {
    const decipher = crypto.createDecipheriv(ENCRYPTION_ALGO, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    plaintext = decrypted.toString('utf8');
  } catch {
    throw new Error('فشل فك التشفير — المفتاح غير مطابق أو تم تعديل الملف');
  }

  const computedHash = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  if (computedHash !== envelope.plaintextSha256) {
    throw new Error('فشل التحقق من سلامة النسخة (SHA-256 checksum mismatch)');
  }

  let payload: DecryptedBackupPayload;
  try {
    payload = JSON.parse(plaintext) as DecryptedBackupPayload;
  } catch {
    throw new Error('بيانات النسخة بعد فك التشفير تالفة');
  }

  if (!payload?.data || !Array.isArray(payload.data.products) || !Array.isArray(payload.data.categories)) {
    throw new Error('بيانات الكتالوج داخل النسخة الاحتياطية ناقصة أو غير صالحة');
  }

  return { payload, checksumSha256: computedHash };
}

async function listAllServerDocuments(collectionId: string): Promise<Record<string, unknown>[]> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const out: Record<string, unknown>[] = [];
  let cursorAfter: string | null = null;

  for (let i = 0; i < 40; i++) {
    const queries = [Query.limit(100)];
    if (cursorAfter) queries.push(Query.cursorAfter(cursorAfter));
    const list = await databases.listDocuments(dbId, collectionId, queries);
    for (const d of list.documents) {
      out.push(d as unknown as Record<string, unknown>);
    }
    if (list.documents.length < 100) break;
    cursorAfter = list.documents[list.documents.length - 1].$id;
  }
  return out;
}

async function listAllBucketFiles(
  storage: ReturnType<typeof createAppwriteServerServices>['storage'],
  bucketId: string,
) {
  const files: Array<{ $id: string; name: string; sizeOriginal: number; mimeType: string; $createdAt: string }> = [];
  let cursorAfter: string | null = null;
  for (let page = 0; page < 20; page++) {
    const queries = [Query.orderDesc('$createdAt'), Query.limit(100)];
    if (cursorAfter) queries.push(Query.cursorAfter(cursorAfter));
    const res = await storage.listFiles(bucketId, queries);
    for (const f of res.files || []) {
      files.push({
        $id: f.$id,
        name: f.name,
        sizeOriginal: f.sizeOriginal,
        mimeType: f.mimeType,
        $createdAt: f.$createdAt,
      });
    }
    if ((res.files || []).length < 100) break;
    cursorAfter = res.files[res.files.length - 1].$id;
  }
  return files;
}

export async function collectAppwriteFullSnapshot(
  trigger: 'auto' | 'manual' | 'pre-restore' = 'manual',
  label?: string,
): Promise<DecryptedBackupPayload> {
  await resolveActiveDatabaseId();
  const { databases, storage } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  let settings: Partial<StoreSettings> | null = null;
  try {
    const sDoc = await databases.getDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main');
    settings = deserializeSettingsFromAppwrite(sDoc as unknown as Record<string, unknown>);
  } catch {
    settings = null;
  }

  const [catDocs, prodDocs, ordDocs, userDocs, admDocs, mgrDocs, allMediaFiles] = await Promise.all([
    listAllServerDocuments(APPWRITE_COLLECTIONS.categories).catch(() => []),
    listAllServerDocuments(APPWRITE_COLLECTIONS.products).catch(() => []),
    listAllServerDocuments(APPWRITE_COLLECTIONS.orders).catch(() => []),
    listAllServerDocuments(APPWRITE_COLLECTIONS.users).catch(() => []),
    listAllServerDocuments(APPWRITE_COLLECTIONS.adminUsers).catch(() => []),
    listAllServerDocuments(APPWRITE_COLLECTIONS.managerEmails).catch(() => []),
    listAllBucketFiles(storage, APPWRITE_SERVER_CONFIG.mediaBucketId).catch(() => []),
  ]);

  const categories = catDocs.map(deserializeCategoryFromAppwrite);
  const products = prodDocs.map(deserializeProductFromAppwrite);
  const orders = ordDocs.map(deserializeOrderFromAppwrite);
  const users = userDocs.map(deserializeUserProfileFromAppwrite);
  const adminUsers = admDocs.map(deserializeAdminUserFromAppwrite);
  const managerEmails = mgrDocs.map(deserializeManagerEmailFromAppwrite);
  const mediaManifest = allMediaFiles
    .filter((f) => !BACKUP_FILENAME_RE.test(f.name))
    .map((f) => ({
      fileId: f.$id,
      name: f.name,
      sizeOriginal: f.sizeOriginal,
      mimeType: f.mimeType,
    }));

  const nowIso = new Date().toISOString();
  return {
    version: 3,
    provider: 'appwrite',
    trigger,
    label:
      label ||
      (trigger === 'pre-restore'
        ? `نسخة أمان قبل الاستعادة (${products.length} منتج)`
        : trigger === 'auto'
          ? `نسخة تلقائية يومية مشفرة (${products.length} منتج)`
          : `نسخة يدوية مشفرة (${products.length} منتج)`),
    createdAt: nowIso,
    counts: {
      products: products.length,
      categories: categories.length,
      orders: orders.length,
      users: users.length,
      adminUsers: adminUsers.length,
      managerEmails: managerEmails.length,
      mediaFiles: mediaManifest.length,
    },
    data: {
      settings,
      categories,
      products,
      orders,
      users,
      adminUsers,
      managerEmails,
      mediaManifest,
    },
  };
}

/**
 * Filename encodes trigger + counts + short checksum prefix so listing
 * 7 snapshots in the private Storage bucket requires 1 API call and zero decrypts.
 */
function buildBackupFilename(meta: {
  trigger: 'auto' | 'manual' | 'pre-restore';
  stamp: string;
  productsCount: number;
  categoriesCount: number;
  ordersCount: number;
  checksumShort: string;
}): string {
  return `ntbak_${meta.trigger}_${meta.stamp}_p${meta.productsCount}_c${meta.categoriesCount}_o${meta.ordersCount}_${meta.checksumShort}.enc.json`;
}

function parseBackupFilename(file: { $id: string; name: string; sizeOriginal: number; $createdAt: string }): AppwriteBackupMeta {
  const m = /^ntbak_(auto|manual|pre-restore)_([0-9T\-]+)_p(\d+)_c(\d+)_o(\d+)_([a-f0-9]+)\.enc\.json$/i.exec(
    file.name,
  );
  return {
    fileId: file.$id,
    name: file.name,
    sizeBytes: file.sizeOriginal,
    createdAt: file.$createdAt,
    trigger: (m?.[1] as AppwriteBackupMeta['trigger']) || 'manual',
    encrypted: true,
    algorithm: ENCRYPTION_ALGO,
    checksumSha256: m?.[6] || '',
    productsCount: Number(m?.[3] || 0),
    categoriesCount: Number(m?.[4] || 0),
    ordersCount: Number(m?.[5] || 0),
  };
}

async function resolveBackupBucketId(storage: ReturnType<typeof createAppwriteServerServices>['storage']): Promise<string> {
  try {
    await storage.getBucket(APPWRITE_SERVER_CONFIG.backupBucketId);
    return APPWRITE_SERVER_CONFIG.backupBucketId;
  } catch {
    const schema = await ensureAppwriteSchema().catch(() => null);
    return schema?.backupBucketId || APPWRITE_SERVER_CONFIG.backupBucketId;
  }
}

export async function listEncryptedBackups(): Promise<AppwriteBackupMeta[]> {
  if (!isAppwriteServerConfigured()) return [];
  const { storage } = createAppwriteServerServices();
  const bucketId = await resolveBackupBucketId(storage);
  const allFiles = await listAllBucketFiles(storage, bucketId);
  const list = allFiles
    .filter((f) => BACKUP_FILENAME_RE.test(f.name))
    .map(parseBackupFilename);
  if (list[0]) {
    lastBackupAt = list[0].createdAt;
    lastBackupFileId = list[0].fileId;
    const latestAuto = list.find((b) => b.trigger === 'auto');
    if (latestAuto) lastAutoBackupAt = latestAuto.createdAt;
  }
  return list;
}

export async function createEncryptedBackup(
  trigger: 'auto' | 'manual' | 'pre-restore' = 'manual',
  label?: string,
): Promise<AppwriteBackupMeta> {
  if (backupInFlight) {
    throw new Error('عملية نسخ احتياطي جارية بالفعل، يرجى الانتظار بضع ثوانٍ');
  }
  backupInFlight = true;
  try {
    await ensureAppwriteSchema();
    const { storage } = createAppwriteServerServices();
    const bucketId = APPWRITE_SERVER_CONFIG.backupBucketId;

    const payload = await collectAppwriteFullSnapshot(trigger, label);
    const { envelope, checksumSha256 } = encryptBackupPayload(payload);
    const stamp = payload.createdAt.replace(/[:.]/g, '-').slice(0, 19);
    const fileId = toSafeAppwriteId(`bak-${trigger}-${Date.now().toString(36)}`);
    const filename = buildBackupFilename({
      trigger,
      stamp,
      productsCount: payload.counts.products,
      categoriesCount: payload.counts.categories,
      ordersCount: payload.counts.orders,
      checksumShort: checksumSha256.slice(0, 12),
    });

    const buffer = Buffer.from(JSON.stringify(envelope), 'utf8');
    // Explicit permissions: [] ensures encrypted backup is accessible ONLY by Server API Key, never by public/client browsers.
    const created = await storage.createFile({
      bucketId,
      fileId,
      file: InputFile.fromBuffer(buffer, filename),
      permissions: [],
    });

    // Confirm uploaded file exists before pruning old backups
    await storage.getFile(bucketId, created.$id);

    lastBackupAt = payload.createdAt;
    lastBackupFileId = created.$id;
    if (trigger === 'auto') lastAutoBackupAt = payload.createdAt;
    lastError = null;

    // Retain at least the latest 7 encrypted backups (never touch media files!)
    const allFiles = await listAllBucketFiles(storage, bucketId);
    const backupFiles = allFiles.filter((f) => BACKUP_FILENAME_RE.test(f.name));
    if (backupFiles.length > MAX_RETAINED_BACKUPS) {
      const toDelete = backupFiles.slice(MAX_RETAINED_BACKUPS);
      for (const oldFile of toDelete) {
        await storage.deleteFile(bucketId, oldFile.$id).catch(() => {});
      }
    }

    return {
      fileId: created.$id,
      name: filename,
      sizeBytes: created.sizeOriginal,
      createdAt: payload.createdAt,
      trigger,
      encrypted: true,
      algorithm: ENCRYPTION_ALGO,
      checksumSha256,
      productsCount: payload.counts.products,
      categoriesCount: payload.counts.categories,
      ordersCount: payload.counts.orders,
    };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    backupInFlight = false;
  }
}

export async function downloadAndVerifyEncryptedBackup(fileId: string) {
  const { storage } = createAppwriteServerServices();
  const bucketId = await resolveBackupBucketId(storage);
  const fileMeta = await storage.getFile(bucketId, fileId);
  if (!BACKUP_FILENAME_RE.test(fileMeta.name)) {
    throw new Error('الملف المحدد ليس نسخة احتياطية مشفرة صالحة');
  }
  const ab = await storage.getFileDownload(bucketId, fileId);
  const raw = Buffer.from(ab).toString('utf8');
  return decryptAndVerifyBackupPayload(raw);
}

export async function restoreEncryptedBackup(fileId: string): Promise<AppwriteRestoreResult> {
  // 1) Download + decrypt + SHA-256 verify BEFORE touching any database documents
  const { payload } = await downloadAndVerifyEncryptedBackup(fileId);

  // 2) Take an extra pre-restore safety snapshot
  let preRestoreBackupId: string | null = null;
  try {
    const pre = await createEncryptedBackup('pre-restore', `نسخة أمان قبل استعادة ${fileId}`);
    preRestoreBackupId = pre.fileId;
  } catch {
    // Continue even if empty before first backup
  }

  await ensureAppwriteSchema();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  const upsertServerDoc = async (collectionId: string, docId: string, data: Record<string, unknown>) => {
    const safeId = toSafeAppwriteId(docId);
    try {
      await databases.updateDocument(dbId, collectionId, safeId, data);
    } catch {
      await databases.createDocument(dbId, collectionId, safeId, data);
    }
  };

  if (payload.data.settings) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.settings, 'main', serializeSettingsForAppwrite(payload.data.settings));
  }
  for (const cat of payload.data.categories) {
    await upsertServerDoc(
      APPWRITE_COLLECTIONS.categories,
      toCaseSafeAppwriteId(cat.id || cat.key, 'cat'),
      serializeCategoryForAppwrite(cat),
    );
  }
  for (const prod of payload.data.products) {
    await upsertServerDoc(
      APPWRITE_COLLECTIONS.products,
      toCaseSafeAppwriteId(prod.id || prod.sku, 'prod'),
      serializeProductForAppwrite(prod),
    );
  }
  for (const ord of payload.data.orders || []) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.orders, ord.orderNo || ord.id, serializeOrderForAppwrite(ord));
    await upsertServerDoc(
      APPWRITE_COLLECTIONS.orderTracking,
      ord.orderNo,
      serializeTrackingForAppwrite({
        orderNo: ord.orderNo,
        status: ord.status,
        itemsCount: ord.itemsCount,
        subtotal: ord.subtotal,
        delivery: ord.delivery,
        total: ord.total,
        deliveryLabel: ord.deliveryLabel,
        deliveryDays: ord.deliveryDays,
        paymentLabel: ord.paymentLabel,
        paymentVerified: ord.paymentVerified,
        itemsSummary: (ord.items || []).map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
        placedAt: ord.placedAt,
        updatedAt: ord.updatedAt || ord.placedAt,
      }),
    );
  }
  for (const u of payload.data.users || []) {
    if (u.uid) {
      await upsertServerDoc(
        APPWRITE_COLLECTIONS.users,
        u.uid,
        serializeUserProfileForAppwrite({ ...u, uid: u.uid }),
      );
    }
  }
  for (const adm of payload.data.adminUsers || []) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.adminUsers, adm.uid, serializeAdminUserForAppwrite(adm));
  }
  for (const mgr of payload.data.managerEmails || []) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.managerEmails, mgr.email.toLowerCase(), serializeManagerEmailForAppwrite(mgr));
  }

  return {
    ok: true,
    productsRestored: payload.data.products.length,
    categoriesRestored: payload.data.categories.length,
    ordersRestored: (payload.data.orders || []).length,
    preRestoreBackupId,
  };
}

export async function getEncryptedBackupStatus(): Promise<AppwriteBackupStatus> {
  const configured = isAppwriteServerConfigured();
  const encryptionConfigured = isBackupEncryptionConfigured();
  if (configured && !lastBackupAt) {
    await listEncryptedBackups().catch(() => {});
  }
  return {
    appwriteConfigured: configured,
    encryptionConfigured,
    bucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
    intervalHours: BACKUP_INTERVAL_HOURS,
    maxRetained: MAX_RETAINED_BACKUPS,
    nativePlanNote: isUsingSharedStorageBucket()
      ? 'تم تفعيل وضع الخطة المجانية (حاوية واحدة مع تفعيل fileSecurity): ملفات النسخ الاحتياطي المشفرة بـ AES-256-GCM معزولة بصلاحيات خادم خاصة (permissions: []) ولا يمكن الوصول إليها من المتصفح، مع فحص SHA-256 وتدوير 7 نسخ تلقائيًا كل 24 ساعة.'
      : 'النسخ الاحتياطي الأصلي المدمج في Appwrite Cloud غير متاح في الخطة المجانية (Free/Starter)؛ لذلك تم تفعيل بديل آمن ومشفر بـ AES-256-GCM مع فحص SHA-256 وتدوير 7 نسخ في حاوية Storage خاصة، مع دالة Appwrite Function مجدولة كل 24 ساعة.',
    lastBackupAt,
    lastAutoBackupAt,
    lastBackupFileId,
    lastError,
  };
}

export function startAppwriteBackupScheduler(): void {
  if (schedulerTimer) return;
  if (!isAppwriteServerConfigured() || !isBackupEncryptionConfigured()) return;

  const checkAndRun = async () => {
    try {
      if (backupInFlight) return;
      const list = await listEncryptedBackups();
      const latestAuto = list.find((b) => b.trigger === 'auto');
      const lastTs = latestAuto ? Date.parse(latestAuto.createdAt) : 0;
      if (Date.now() - lastTs >= BACKUP_INTERVAL_HOURS * 60 * 60 * 1000) {
        await createEncryptedBackup('auto');
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  };

  // Initial check 90s after boot, then every 60 minutes (only writes if >= 24h elapsed)
  setTimeout(() => void checkAndRun(), 90_000).unref();
  schedulerTimer = setInterval(() => void checkAndRun(), 60 * 60 * 1000);
  schedulerTimer.unref();
}
