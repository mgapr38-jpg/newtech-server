import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  APPWRITE_SERVER_CONFIG,
  ensureAppwriteSchema,
  isAppwriteServerConfigured,
  migrateBackupToAppwrite,
  type BackupMigrationInput,
} from '../server/appwriteAdmin';
import {
  createEncryptedBackup,
  isBackupEncryptionConfigured,
  listEncryptedBackups,
} from '../server/appwriteBackup';
import type { ManagerRecord, Order } from '../src/types';

dotenv.config();

async function main() {
  const endpoint = (
    process.env.APPWRITE_ENDPOINT ||
    process.env.VITE_APPWRITE_ENDPOINT ||
    APPWRITE_SERVER_CONFIG.endpoint ||
    'https://fra.cloud.appwrite.io/v1'
  ).trim();

  if (!isAppwriteServerConfigured()) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          endpoint,
          error: 'Appwrite server environment variables are not configured.',
          missing: [
            !APPWRITE_SERVER_CONFIG.projectId ? 'APPWRITE_PROJECT_ID' : null,
            !APPWRITE_SERVER_CONFIG.apiKey ? 'APPWRITE_API_KEY' : null,
          ].filter(Boolean),
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }

  const rootDir = process.cwd();
  const storeDbPath = path.join(rootDir, 'data', 'store-db.json');
  const backupPath = path.join(rootDir, 'backups', 'firebase-backup-2026-11-30.json');

  let payload: BackupMigrationInput = {};

  if (fs.existsSync(storeDbPath)) {
    const storeDb = JSON.parse(fs.readFileSync(storeDbPath, 'utf8')) as {
      settings?: BackupMigrationInput['settings'];
      categories?: BackupMigrationInput['categories'];
      products?: BackupMigrationInput['products'];
      orders?: Order[];
      managers?: ManagerRecord[];
    };
    payload.settings = storeDb.settings;
    payload.categories = storeDb.categories || [];
    payload.products = storeDb.products || [];
    payload.orders = storeDb.orders || [];
    payload.managerEmails = storeDb.managers || [];
  }

  if ((!payload.products || payload.products.length === 0) && fs.existsSync(backupPath)) {
    const parsedBackup = JSON.parse(fs.readFileSync(backupPath, 'utf8')) as {
      data?: BackupMigrationInput;
      settings?: BackupMigrationInput['settings'];
      categories?: BackupMigrationInput['categories'];
      products?: BackupMigrationInput['products'];
      orders?: BackupMigrationInput['orders'];
      managerEmails?: BackupMigrationInput['managerEmails'];
    };
    const fallbackPayload = parsedBackup.data || parsedBackup;
    if (!payload.settings) payload.settings = fallbackPayload.settings;
    if (!payload.categories?.length) payload.categories = fallbackPayload.categories;
    if (!payload.products?.length) payload.products = fallbackPayload.products;
    if (!payload.orders?.length) payload.orders = fallbackPayload.orders;
    if (!payload.managerEmails?.length) payload.managerEmails = fallbackPayload.managerEmails;
  }

  console.log('Step 1/3: Provisioning Appwrite Cloud schema (database, 8 collections, 2 buckets, admins team)...');
  const provision = await ensureAppwriteSchema();

  console.log('Step 2/3: Migrating catalog, images, settings, orders, and managers to Appwrite Cloud...');
  const migration = await migrateBackupToAppwrite(payload, { uploadImagesToStorage: true });

  let backupMeta = null;
  let existingEncryptedCount = 0;
  if (isBackupEncryptionConfigured()) {
    console.log('Step 3/3: Creating first AES-256-GCM encrypted backup in store_backups_encrypted...');
    backupMeta = await createEncryptedBackup('manual', 'initial-appwrite-cutover');
    const listed = await listEncryptedBackups();
    existingEncryptedCount = listed.length;
  } else {
    console.warn('Step 3/3 skipped: BACKUP_ENCRYPTION_KEY (min 16 chars) is not set.');
  }

  console.log(
    JSON.stringify(
      {
        ok: migration.ok,
        provision,
        migration,
        encryptedBackup: backupMeta,
        existingEncryptedCount,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error('Appwrite setup failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
