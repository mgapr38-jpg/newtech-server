import crypto from 'crypto';
import { Client, Databases, Query, Storage } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';

const COLLECTIONS = [
  { key: 'settings', id: 'store_settings' },
  { key: 'categories', id: 'categories' },
  { key: 'products', id: 'products' },
  { key: 'orders', id: 'orders' },
  { key: 'orderTracking', id: 'order_tracking' },
  { key: 'users', id: 'users' },
  { key: 'adminUsers', id: 'admin_users' },
  { key: 'managerEmails', id: 'manager_emails' },
];

async function listAll(databases, dbId, collectionId) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 40; i++) {
    const queries = [Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await databases.listDocuments(dbId, collectionId, queries);
    out.push(...page.documents);
    if (page.documents.length < 100) break;
    cursor = page.documents[page.documents.length - 1].$id;
  }
  return out;
}

const BACKUP_FILENAME_RE = /^ntbak_(auto|manual|pre-restore)_.+\.enc\.json$/i;

async function listAllBucketFiles(storage, bucketId) {
  const files = [];
  let cursor = null;
  for (let i = 0; i < 20; i++) {
    const queries = [Query.orderDesc('$createdAt'), Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await storage.listFiles(bucketId, queries);
    files.push(...(page.files || []));
    if ((page.files || []).length < 100) break;
    cursor = page.files[page.files.length - 1].$id;
  }
  return files;
}

export default async ({ res, log, error }) => {
  try {
    const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT || 'https://fra.cloud.appwrite.io/v1';
    const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID;
    const apiKey = process.env.APPWRITE_API_KEY;
    const dbId = process.env.APPWRITE_DATABASE_ID || 'new_tech_db';
    const mediaBucketId = process.env.APPWRITE_MEDIA_BUCKET_ID || 'store_media';
    const backupBucketId = process.env.APPWRITE_BACKUP_BUCKET_ID || mediaBucketId;
    const secret = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
    const maxRetained = Math.max(7, Number(process.env.BACKUP_MAX_RETAINED || 7));

    if (!projectId || !apiKey || secret.length < 16) {
      throw new Error('Missing APPWRITE_API_KEY or BACKUP_ENCRYPTION_KEY (>= 16 chars).');
    }

    const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
    const databases = new Databases(client);
    const storage = new Storage(client);

    const data = {};
    for (const col of COLLECTIONS) {
      data[col.key] = await listAll(databases, dbId, col.id).catch(() => []);
    }
    const allMediaFiles = await listAllBucketFiles(storage, mediaBucketId).catch(() => []);
    data.mediaManifest = allMediaFiles
      .filter((f) => !BACKUP_FILENAME_RE.test(f.name))
      .map((f) => ({
        fileId: f.$id,
        name: f.name,
        sizeOriginal: f.sizeOriginal,
        mimeType: f.mimeType,
      }));

    const nowIso = new Date().toISOString();
    const payload = {
      version: 3,
      provider: 'appwrite',
      trigger: 'auto',
      createdAt: nowIso,
      counts: {
        products: data.products.length,
        categories: data.categories.length,
        orders: data.orders.length,
        mediaFiles: data.mediaManifest.length,
      },
      data,
    };

    const plaintext = JSON.stringify(payload);
    const checksumSha256 = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
    const key = crypto.createHash('sha256').update(`newtech-backup-v1:${secret}`, 'utf8').digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const envelope = {
      format: 'newtech-encrypted-backup-v1',
      algorithm: 'aes-256-gcm',
      ivBase64: iv.toString('base64'),
      authTagBase64: authTag.toString('base64'),
      plaintextSha256: checksumSha256,
      ciphertextBase64: encrypted.toString('base64'),
      meta: {
        trigger: 'auto',
        createdAt: nowIso,
        productsCount: data.products.length,
        categoriesCount: data.categories.length,
        ordersCount: data.orders.length,
      },
    };

    const stamp = nowIso.replace(/[:.]/g, '-').slice(0, 19);
    const filename = `ntbak_auto_${stamp}_p${data.products.length}_c${data.categories.length}_o${data.orders.length}_${checksumSha256.slice(0, 12)}.enc.json`;
    const fileId = `bak-auto-${Date.now().toString(36)}`;
    const uploaded = await storage.createFile({
      bucketId: backupBucketId,
      fileId,
      file: InputFile.fromBuffer(Buffer.from(JSON.stringify(envelope), 'utf8'), filename),
      permissions: [],
    });
    await storage.getFile(backupBucketId, uploaded.$id);

    const existingFiles = await listAllBucketFiles(storage, backupBucketId);
    const existingBackups = existingFiles.filter((f) => BACKUP_FILENAME_RE.test(f.name));
    if (existingBackups.length > maxRetained) {
      for (const old of existingBackups.slice(maxRetained)) {
        await storage.deleteFile(backupBucketId, old.$id).catch(() => {});
      }
    }

    log(`Encrypted backup saved: ${uploaded.$id} (${filename})`);
    return res.json({ ok: true, fileId: uploaded.$id, filename, checksumSha256 });
  } catch (err) {
    error(err instanceof Error ? err.message : String(err));
    return res.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
};
