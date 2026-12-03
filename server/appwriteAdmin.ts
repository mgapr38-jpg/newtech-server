import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  Account,
  Client,
  Compression,
  Databases,
  DatabasesIndexType,
  ID,
  OrderBy,
  Permission,
  Query,
  Role,
  Storage,
  Teams,
  Users,
} from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import {
  APPWRITE_COLLECTIONS,
  deserializeCategoryFromAppwrite,
  deserializeProductFromAppwrite,
  deserializeSettingsFromAppwrite,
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
  usernameToAppwriteAdminEmail,
} from '../shared/appwriteSchema';
import type {
  AdminUserRecord,
  Category,
  CustomerProfile,
  ManagerRecord,
  Order,
  OrderTrackingInfo,
  Product,
  StoreSettings,
} from '../src/types';

export const APPWRITE_SERVER_CONFIG = {
  endpoint: (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1').trim(),
  projectId: (process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID || '6b0c9f530016e1a1b5c7').trim(),
  apiKey: (process.env.APPWRITE_API_KEY || '').trim(),
  databaseId: (process.env.APPWRITE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || 'newtech_db').trim(),
  mediaBucketId: (process.env.APPWRITE_MEDIA_BUCKET_ID || process.env.VITE_APPWRITE_MEDIA_BUCKET_ID || 'store_media').trim(),
  backupBucketId: (process.env.APPWRITE_BACKUP_BUCKET_ID || 'store_backups_encrypted').trim(),
};

export function isAppwriteServerConfigured(): boolean {
  return Boolean(APPWRITE_SERVER_CONFIG.projectId && APPWRITE_SERVER_CONFIG.apiKey);
}

export function getAppwriteStatusSummary() {
  const backupKeySet = (process.env.BACKUP_ENCRYPTION_KEY || '').trim().length >= 16;
  return {
    configured: isAppwriteServerConfigured(),
    endpoint: APPWRITE_SERVER_CONFIG.endpoint,
    projectIdSet: Boolean(APPWRITE_SERVER_CONFIG.projectId),
    apiKeySet: Boolean(APPWRITE_SERVER_CONFIG.apiKey),
    backupKeyConfigured: backupKeySet,
    databaseId: APPWRITE_SERVER_CONFIG.databaseId,
    mediaBucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
    backupBucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
    activeDataProvider:
      (process.env.DATA_PROVIDER || (isAppwriteServerConfigured() ? 'appwrite' : 'firebase'))
        .trim()
        .toLowerCase() === 'appwrite' && isAppwriteServerConfigured()
        ? 'appwrite'
        : 'firebase',
  };
}

export function isPlanLimitError(err: unknown): boolean {
  const type =
    err && typeof err === 'object' && 'type' in err ? String((err as { type?: unknown }).type || '') : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    /resource_limit_exceeded/i.test(type) ||
    /maximum number of .* reached/i.test(msg) ||
    /upgrade to increase the limit/i.test(msg)
  );
}

export function isUsingSharedStorageBucket(): boolean {
  return APPWRITE_SERVER_CONFIG.backupBucketId === APPWRITE_SERVER_CONFIG.mediaBucketId;
}

export async function testAppwriteCloudConnection() {
  const summary = getAppwriteStatusSummary();
  const envFlags = {
    APPWRITE_PROJECT_ID: Boolean((process.env.APPWRITE_PROJECT_ID || '').trim()),
    APPWRITE_API_KEY: Boolean((process.env.APPWRITE_API_KEY || '').trim()),
    APPWRITE_ENDPOINT: Boolean((process.env.APPWRITE_ENDPOINT || '').trim()),
    BACKUP_ENCRYPTION_KEY: (process.env.BACKUP_ENCRYPTION_KEY || '').trim().length >= 16,
    VITE_APPWRITE_PROJECT_ID: Boolean((process.env.VITE_APPWRITE_PROJECT_ID || '').trim()),
    VITE_APPWRITE_ENDPOINT: Boolean((process.env.VITE_APPWRITE_ENDPOINT || '').trim()),
  };

  if (!summary.configured) {
    return {
      ok: false,
      cloudReachable: false,
      endpoint: summary.endpoint,
      targetDatabaseId: APPWRITE_SERVER_CONFIG.databaseId,
      resolvedMediaBucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
      resolvedBackupBucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
      sharedStorageBucket: isUsingSharedStorageBucket(),
      envFlags,
      databasesFound: [] as Array<{ id: string; name: string; collections: string[] }>,
      databaseExists: false,
      collectionsFound: [] as string[],
      bucketsFound: [] as Array<{ id: string; name: string; fileSecurity: boolean; enabled: boolean }>,
      buckets: { mediaExists: false, backupsExists: false },
      counts: { products: 0, categories: 0, orders: 0 },
      teamExists: false,
      errors: ['APPWRITE_PROJECT_ID or APPWRITE_API_KEY is missing in server process.env'],
    };
  }

  const errors: string[] = [];
  let cloudReachable = false;
  const databasesFound: Array<{ id: string; name: string; collections: string[] }> = [];
  let databaseExists = false;
  let collectionsFound: string[] = [];
  let bucketsFound: Array<{ id: string; name: string; fileSecurity: boolean; enabled: boolean }> = [];
  let mediaExists = false;
  let backupsExists = false;
  let teamExists = false;
  const counts = { products: 0, categories: 0, orders: 0 };

  try {
    const { databases, storage, teams } = createAppwriteServerServices();

    try {
      const dbList = await databases.list();
      cloudReachable = true;
      for (const d of dbList.databases || []) {
        const cols = await databases.listCollections(d.$id).catch(() => null);
        const colIds = (cols?.collections || []).map((c) => c.$id);
        databasesFound.push({ id: d.$id, name: d.name, collections: colIds });
        if (d.$id === APPWRITE_SERVER_CONFIG.databaseId) {
          databaseExists = true;
          collectionsFound = colIds;
        }
      }
      if (!databaseExists && databasesFound.length === 1) {
        databaseExists = true;
        collectionsFound = databasesFound[0].collections;
      }
    } catch (e) {
      errors.push(`databases.list: ${e instanceof Error ? e.message : String(e)}`);
    }

    if (databaseExists && collectionsFound.includes(APPWRITE_COLLECTIONS.products)) {
      const [prodsRes, catsRes, ordsRes] = await Promise.all([
        databases.listDocuments(APPWRITE_SERVER_CONFIG.databaseId, APPWRITE_COLLECTIONS.products, [Query.limit(1)]).catch(() => null),
        databases.listDocuments(APPWRITE_SERVER_CONFIG.databaseId, APPWRITE_COLLECTIONS.categories, [Query.limit(1)]).catch(() => null),
        databases.listDocuments(APPWRITE_SERVER_CONFIG.databaseId, APPWRITE_COLLECTIONS.orders, [Query.limit(1)]).catch(() => null),
      ]);
      counts.products = prodsRes?.total || 0;
      counts.categories = catsRes?.total || 0;
      counts.orders = ordsRes?.total || 0;
    }

    try {
      const bucketList = await storage.listBuckets();
      cloudReachable = true;
      bucketsFound = (bucketList.buckets || []).map((b) => ({
        id: b.$id,
        name: b.name,
        fileSecurity: Boolean(b.fileSecurity),
        enabled: Boolean(b.enabled),
      }));
      mediaExists = bucketsFound.some((b) => b.id === APPWRITE_SERVER_CONFIG.mediaBucketId);
      backupsExists = bucketsFound.some((b) => b.id === APPWRITE_SERVER_CONFIG.backupBucketId);
    } catch (e) {
      errors.push(`storage.listBuckets: ${e instanceof Error ? e.message : String(e)}`);
    }

    try {
      const adminsTeam = await teams.get('admins');
      cloudReachable = true;
      teamExists = Boolean(adminsTeam?.$id);
    } catch (e) {
      errors.push(`teams.get(admins): ${e instanceof Error ? e.message : String(e)}`);
    }

    return {
      ok: cloudReachable && databaseExists && mediaExists && backupsExists,
      cloudReachable,
      endpoint: summary.endpoint,
      projectId: APPWRITE_SERVER_CONFIG.projectId,
      targetDatabaseId: APPWRITE_SERVER_CONFIG.databaseId,
      resolvedMediaBucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
      resolvedBackupBucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
      sharedStorageBucket: isUsingSharedStorageBucket(),
      envFlags,
      databasesFound,
      databaseExists,
      collectionsFound,
      bucketsFound,
      buckets: { mediaExists, backupsExists },
      counts,
      teamExists,
      errors,
    };
  } catch (err) {
    return {
      ok: false,
      cloudReachable: false,
      endpoint: summary.endpoint,
      targetDatabaseId: APPWRITE_SERVER_CONFIG.databaseId,
      resolvedMediaBucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
      resolvedBackupBucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
      sharedStorageBucket: isUsingSharedStorageBucket(),
      envFlags,
      databasesFound,
      databaseExists,
      collectionsFound,
      bucketsFound,
      buckets: { mediaExists, backupsExists },
      counts,
      teamExists,
      errors: [...errors, err instanceof Error ? err.message : 'Appwrite connection failed'],
    };
  }
}

export function createAppwriteServerServices() {
  if (!isAppwriteServerConfigured()) {
    throw new Error(
      'إعدادات Appwrite Server غير مكتملة (APPWRITE_PROJECT_ID و APPWRITE_API_KEY مطلوبة في متغيرات البيئة الآمنة).',
    );
  }
  const client = new Client()
    .setEndpoint(APPWRITE_SERVER_CONFIG.endpoint)
    .setProject(APPWRITE_SERVER_CONFIG.projectId)
    .setKey(APPWRITE_SERVER_CONFIG.apiKey);

  return {
    client,
    databases: new Databases(client),
    storage: new Storage(client),
    users: new Users(client),
    teams: new Teams(client),
  };
}

async function waitForAttributeAvailable(databases: Databases, dbId: string, collectionId: string, key: string) {
  for (let i = 0; i < 30; i++) {
    try {
      const col = await databases.getCollection(dbId, collectionId);
      const attr = (col.attributes || []).find(
        (a) => (a as unknown as { key?: string; status?: string }).key === key,
      ) as unknown as { status?: string } | undefined;
      if (attr?.status === 'available') return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
}

async function waitForAttributeDeleted(databases: Databases, dbId: string, collectionId: string, key: string) {
  for (let i = 0; i < 30; i++) {
    try {
      const col = await databases.getCollection(dbId, collectionId);
      const exists = (col.attributes || []).some(
        (a) => (a as unknown as { key?: string }).key === key,
      );
      if (!exists) return;
    } catch {
      return;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
}

type AttrSpec =
  | { type: 'string'; key: string; size: number; required?: boolean }
  | { type: 'integer'; key: string; required?: boolean }
  | { type: 'float'; key: string; required?: boolean }
  | { type: 'boolean'; key: string; required?: boolean };

interface CollectionSpec {
  id: string;
  name: string;
  permissions: string[];
  documentSecurity: boolean;
  attributes: AttrSpec[];
  indexes?: Array<{ key: string; type: DatabasesIndexType; attributes: string[]; orders?: OrderBy[] }>;
}

const COLLECTION_SPECS: CollectionSpec[] = [
  {
    id: APPWRITE_COLLECTIONS.settings,
    name: 'Store Settings',
    permissions: [
      Permission.read(Role.any()),
      Permission.create(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: false,
    attributes: [
      { type: 'string', key: 'storeName', size: 120, required: true },
      { type: 'string', key: 'tagline', size: 200 },
      { type: 'string', key: 'logo', size: 500000 },
      { type: 'string', key: 'announce', size: 200 },
      { type: 'string', key: 'currency', size: 20 },
      { type: 'float', key: 'deliveryFee' },
      { type: 'float', key: 'freeFrom' },
      { type: 'string', key: 'heroBadge', size: 100 },
      { type: 'string', key: 'heroTitle', size: 160 },
      { type: 'string', key: 'heroAccent', size: 200 },
      { type: 'string', key: 'heroText', size: 500 },
      { type: 'string', key: 'heroImage', size: 500000 },
      { type: 'string', key: 'heroCta', size: 80 },
      { type: 'string', key: 'heroCta2', size: 80 },
      { type: 'string', key: 'catsTitle', size: 120 },
      { type: 'string', key: 'catsSubtitle', size: 200 },
      { type: 'string', key: 'bestTitle', size: 120 },
      { type: 'string', key: 'bestSubtitle', size: 200 },
      { type: 'string', key: 'allTitle', size: 120 },
      { type: 'string', key: 'allSubtitle', size: 200 },
      { type: 'string', key: 'servicesTitle', size: 120 },
      { type: 'string', key: 'servicesSubtitle', size: 200 },
      { type: 'string', key: 'servicesJson', size: 100000 },
      { type: 'string', key: 'supportTitle', size: 120 },
      { type: 'string', key: 'supportSubtitle', size: 250 },
      { type: 'string', key: 'supportNote', size: 200 },
      { type: 'string', key: 'supportPhonesJson', size: 50000 },
      { type: 'string', key: 'footerNote', size: 300 },
      { type: 'string', key: 'phone', size: 40 },
      { type: 'string', key: 'whatsapp', size: 40 },
      { type: 'boolean', key: 'whatsappButton' },
      { type: 'string', key: 'whatsappMessage', size: 300 },
      { type: 'string', key: 'facebookUrl', size: 400 },
      { type: 'boolean', key: 'facebookButton' },
      { type: 'string', key: 'paymentMethodsJson', size: 50000 },
      { type: 'string', key: 'deliveryMethodsJson', size: 50000 },
      { type: 'string', key: 'androidPackageName', size: 160 },
      { type: 'string', key: 'androidSha256', size: 200 },
      { type: 'boolean', key: 'promoPopupEnabled' },
      { type: 'string', key: 'promoPopupTitle', size: 160 },
      { type: 'string', key: 'promoPopupSubtitle', size: 600 },
      { type: 'string', key: 'promoPopupBadge', size: 80 },
      { type: 'string', key: 'promoPopupMediaType', size: 16 },
      { type: 'string', key: 'promoPopupMediaUrl', size: 600000 },
      { type: 'string', key: 'promoPopupCtaLabel', size: 80 },
      { type: 'string', key: 'promoPopupCtaLink', size: 400 },
      { type: 'string', key: 'promoOffersJson', size: 150000 },
      { type: 'string', key: 'updatedAt', size: 64 },
    ],
  },
  {
    id: APPWRITE_COLLECTIONS.categories,
    name: 'Categories',
    permissions: [
      Permission.read(Role.any()),
      Permission.create(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: false,
    attributes: [
      { type: 'string', key: 'id', size: 128, required: true },
      { type: 'string', key: 'key', size: 128, required: true },
      { type: 'string', key: 'label', size: 160, required: true },
      { type: 'string', key: 'blurb', size: 240 },
      { type: 'string', key: 'icon', size: 60 },
      { type: 'string', key: 'iconImage', size: 500000 },
      { type: 'integer', key: 'order' },
      { type: 'string', key: 'parent', size: 128 },
    ],
    indexes: [{ key: 'idx_cat_order', type: DatabasesIndexType.Key, attributes: ['order'], orders: [OrderBy.Asc] }],
  },
  {
    id: APPWRITE_COLLECTIONS.products,
    name: 'Products',
    permissions: [
      Permission.read(Role.any()),
      Permission.create(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: false,
    attributes: [
      { type: 'string', key: 'id', size: 128, required: true },
      { type: 'string', key: 'sku', size: 128, required: true },
      { type: 'string', key: 'name', size: 240, required: true },
      { type: 'string', key: 'category', size: 128, required: true },
      { type: 'float', key: 'price', required: true },
      { type: 'float', key: 'oldPrice' },
      { type: 'string', key: 'badge', size: 80 },
      { type: 'float', key: 'rating' },
      { type: 'float', key: 'ownerRating' },
      { type: 'integer', key: 'reviewCount' },
      { type: 'string', key: 'desc', size: 4000 },
      { type: 'string', key: 'featuresJson', size: 25000 },
      { type: 'string', key: 'image', size: 500000 },
      { type: 'string', key: 'imagesJson', size: 250000 },
      { type: 'string', key: 'credit', size: 120 },
      { type: 'string', key: 'createdAt', size: 64 },
    ],
    indexes: [
      { key: 'idx_prod_cat', type: DatabasesIndexType.Key, attributes: ['category'] },
      { key: 'idx_prod_created', type: DatabasesIndexType.Key, attributes: ['createdAt'], orders: [OrderBy.Desc] },
    ],
  },
  {
    id: APPWRITE_COLLECTIONS.orders,
    name: 'Orders',
    permissions: [
      Permission.create(Role.any()),
      Permission.read(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: true,
    attributes: [
      { type: 'string', key: 'id', size: 128, required: true },
      { type: 'string', key: 'orderNo', size: 64, required: true },
      { type: 'string', key: 'customerUid', size: 128 },
      { type: 'string', key: 'itemsJson', size: 200000, required: true },
      { type: 'integer', key: 'itemsCount' },
      { type: 'float', key: 'subtotal' },
      { type: 'float', key: 'delivery' },
      { type: 'float', key: 'total' },
      { type: 'string', key: 'deliveryKey', size: 64 },
      { type: 'string', key: 'deliveryLabel', size: 160 },
      { type: 'string', key: 'deliveryDays', size: 120 },
      { type: 'string', key: 'customerJson', size: 20000, required: true },
      { type: 'string', key: 'payment', size: 64 },
      { type: 'string', key: 'paymentLabel', size: 160 },
      { type: 'string', key: 'paymentRef', size: 160 },
      { type: 'string', key: 'paymentProof', size: 500000 },
      { type: 'boolean', key: 'paymentVerified' },
      { type: 'string', key: 'status', size: 24, required: true },
      { type: 'string', key: 'placedAt', size: 64, required: true },
      { type: 'string', key: 'updatedAt', size: 64 },
    ],
    indexes: [
      { key: 'idx_ord_placed', type: DatabasesIndexType.Key, attributes: ['placedAt'], orders: [OrderBy.Desc] },
      { key: 'idx_ord_uid', type: DatabasesIndexType.Key, attributes: ['customerUid'] },
    ],
  },
  {
    id: APPWRITE_COLLECTIONS.orderTracking,
    name: 'Order Tracking',
    permissions: [
      Permission.create(Role.any()),
      Permission.read(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: true,
    attributes: [
      { type: 'string', key: 'orderNo', size: 64, required: true },
      { type: 'string', key: 'status', size: 24, required: true },
      { type: 'integer', key: 'itemsCount' },
      { type: 'float', key: 'subtotal' },
      { type: 'float', key: 'delivery' },
      { type: 'float', key: 'total' },
      { type: 'string', key: 'deliveryLabel', size: 160 },
      { type: 'string', key: 'deliveryDays', size: 120 },
      { type: 'string', key: 'paymentLabel', size: 160 },
      { type: 'boolean', key: 'paymentVerified' },
      { type: 'string', key: 'itemsSummaryJson', size: 100000 },
      { type: 'string', key: 'placedAt', size: 64 },
      { type: 'string', key: 'updatedAt', size: 64 },
    ],
  },
  {
    id: APPWRITE_COLLECTIONS.users,
    name: 'Customer Profiles',
    permissions: [
      Permission.create(Role.users()),
      Permission.read(Role.team('admins')),
    ],
    documentSecurity: true,
    attributes: [
      { type: 'string', key: 'uid', size: 128, required: true },
      { type: 'string', key: 'email', size: 180 },
      { type: 'string', key: 'name', size: 120 },
      { type: 'string', key: 'phone', size: 40 },
      { type: 'string', key: 'city', size: 100 },
      { type: 'string', key: 'address', size: 300 },
      { type: 'string', key: 'favoritesJson', size: 25000 },
      { type: 'string', key: 'updatedAt', size: 64 },
    ],
  },
  {
    id: APPWRITE_COLLECTIONS.adminUsers,
    name: 'Admin Users',
    permissions: [
      Permission.read(Role.users()),
      Permission.create(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: false,
    attributes: [
      { type: 'string', key: 'uid', size: 128, required: true },
      { type: 'string', key: 'username', size: 100, required: true },
      { type: 'string', key: 'email', size: 180, required: true },
      { type: 'string', key: 'name', size: 120 },
      { type: 'string', key: 'role', size: 24, required: true },
      { type: 'boolean', key: 'active', required: true },
      { type: 'string', key: 'addedByUid', size: 128 },
      { type: 'string', key: 'createdAt', size: 64 },
      { type: 'string', key: 'updatedAt', size: 64 },
    ],
    indexes: [{ key: 'idx_admin_email', type: DatabasesIndexType.Key, attributes: ['email'] }],
  },
  {
    id: APPWRITE_COLLECTIONS.managerEmails,
    name: 'Manager Emails',
    permissions: [
      Permission.read(Role.users()),
      Permission.create(Role.team('admins')),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
    documentSecurity: false,
    attributes: [
      { type: 'string', key: 'email', size: 180, required: true },
      { type: 'string', key: 'name', size: 120 },
      { type: 'string', key: 'role', size: 24, required: true },
      { type: 'boolean', key: 'active', required: true },
      { type: 'string', key: 'addedByUid', size: 128 },
      { type: 'string', key: 'createdAt', size: 64 },
    ],
  },
];

export async function ensureAppwriteSchema(): Promise<{
  databaseCreated: boolean;
  databaseId: string;
  mediaBucketId: string;
  backupBucketId: string;
  sharedBackupBucket: boolean;
  collectionsEnsured: string[];
  bucketsEnsured: string[];
}> {
  const { databases, storage, teams } = createAppwriteServerServices();

  let databaseCreated = false;
  try {
    await databases.get(APPWRITE_SERVER_CONFIG.databaseId);
  } catch {
    try {
      await databases.create(APPWRITE_SERVER_CONFIG.databaseId, 'New Tech Store DB', true);
      databaseCreated = true;
    } catch (createDbErr) {
      if (!isPlanLimitError(createDbErr)) throw createDbErr;
      const dbList = await databases.list();
      if (!dbList.databases?.length) throw createDbErr;
      APPWRITE_SERVER_CONFIG.databaseId = dbList.databases[0].$id;
    }
  }
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  try {
    await teams.get('admins');
  } catch {
    await teams.create('admins', 'Store Admins').catch(() => {});
  }

  const bucketsEnsured: string[] = [];

  // 1) Media bucket (adopts existing bucket automatically on Free plan's 1-bucket limit)
  try {
    await storage.getBucket(APPWRITE_SERVER_CONFIG.mediaBucketId);
  } catch {
    try {
      await storage.createBucket({
        bucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
        name: 'New Tech Store Media',
        permissions: [
          Permission.read(Role.any()),
          Permission.create(Role.team('admins')),
          Permission.update(Role.team('admins')),
          Permission.delete(Role.team('admins')),
        ],
        fileSecurity: false,
        enabled: true,
        maximumFileSize: 15 * 1024 * 1024,
        allowedFileExtensions: [],
        compression: Compression.None,
        encryption: true,
        antivirus: true,
      });
    } catch (bucketErr) {
      if (!isPlanLimitError(bucketErr)) throw bucketErr;
      const bucketList = await storage.listBuckets();
      if (!bucketList.buckets?.length) throw bucketErr;
      APPWRITE_SERVER_CONFIG.mediaBucketId = bucketList.buckets[0].$id;
    }
  }
  bucketsEnsured.push(APPWRITE_SERVER_CONFIG.mediaBucketId);

  // 2) Encrypted backups bucket (falls back to single-bucket per-file isolation if plan allows 1 bucket)
  if (APPWRITE_SERVER_CONFIG.backupBucketId !== APPWRITE_SERVER_CONFIG.mediaBucketId) {
    try {
      await storage.getBucket(APPWRITE_SERVER_CONFIG.backupBucketId);
      bucketsEnsured.push(APPWRITE_SERVER_CONFIG.backupBucketId);
    } catch {
      try {
        await storage.createBucket({
          bucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
          name: 'New Tech Encrypted Backups',
          permissions: [],
          fileSecurity: false,
          enabled: true,
          maximumFileSize: 50 * 1024 * 1024,
          allowedFileExtensions: ['json', 'enc'],
          compression: Compression.Gzip,
          encryption: true,
          antivirus: true,
        });
        bucketsEnsured.push(APPWRITE_SERVER_CONFIG.backupBucketId);
      } catch (backupBucketErr) {
        if (!isPlanLimitError(backupBucketErr)) throw backupBucketErr;
        APPWRITE_SERVER_CONFIG.backupBucketId = APPWRITE_SERVER_CONFIG.mediaBucketId;
      }
    }
  }

  const sharedBackupBucket = APPWRITE_SERVER_CONFIG.backupBucketId === APPWRITE_SERVER_CONFIG.mediaBucketId;
  if (sharedBackupBucket) {
    // CRITICAL SECURITY CONFIGURATION for single-bucket Free plan:
    // Remove bucket-level public read and enforce fileSecurity=true so ONLY explicitly labeled
    // media files are publicly readable while encrypted backups keep permissions=[] (Server API Key only).
    const existing = await storage.getBucket(APPWRITE_SERVER_CONFIG.mediaBucketId);
    await storage.updateBucket({
      bucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
      name: existing.name || 'New Tech Store Storage',
      permissions: [
        Permission.create(Role.team('admins')),
        Permission.update(Role.team('admins')),
        Permission.delete(Role.team('admins')),
      ],
      fileSecurity: true,
      enabled: true,
      maximumFileSize: Math.max(Number(existing.maximumFileSize || 0), 25 * 1024 * 1024),
      allowedFileExtensions: [],
      compression: Compression.None,
      encryption: true,
      antivirus: true,
    });
  }

  const collectionsEnsured: string[] = [];
  for (const spec of COLLECTION_SPECS) {
    let existingAttrs = new Set<string>();
    const processingAttrs: string[] = [];
    let existingIndexes = new Set<string>();
    try {
      const col = await databases.getCollection(dbId, spec.id);
      const specAttrMap = new Map(spec.attributes.map((a) => [a.key, a]));
      for (const rawAttr of col.attributes || []) {
        const attrObj = rawAttr as unknown as { key?: string; status?: string; size?: number };
        const key = String(attrObj.key || '');
        if (!key) continue;
        const matchedSpec = specAttrMap.get(key);
        const needsOffPageTextUpgrade =
          matchedSpec?.type === 'string' &&
          matchedSpec.size >= 16384 &&
          Number(attrObj.size || 0) > 0 &&
          Number(attrObj.size || 0) < 16384;

        if (attrObj.status === 'failed' || needsOffPageTextUpgrade) {
          await databases.deleteAttribute(dbId, spec.id, key).catch(() => {});
          await waitForAttributeDeleted(databases, dbId, spec.id, key);
          continue;
        }
        existingAttrs.add(key);
        if (attrObj.status && attrObj.status !== 'available') {
          processingAttrs.push(key);
        }
      }
      existingIndexes = new Set(
        (col.indexes || []).map((idx) => String((idx as unknown as { key?: string }).key || '')),
      );
    } catch {
      await databases.createCollection(dbId, spec.id, spec.name, spec.permissions, spec.documentSecurity, true);
    }

    const newlyCreatedKeys: string[] = [...processingAttrs];
    for (const attr of spec.attributes) {
      if (existingAttrs.has(attr.key)) continue;
      if (attr.type === 'string') {
        await databases.createStringAttribute(dbId, spec.id, attr.key, attr.size, Boolean(attr.required));
      } else if (attr.type === 'integer') {
        await databases.createIntegerAttribute(dbId, spec.id, attr.key, Boolean(attr.required));
      } else if (attr.type === 'float') {
        await databases.createFloatAttribute(dbId, spec.id, attr.key, Boolean(attr.required));
      } else if (attr.type === 'boolean') {
        await databases.createBooleanAttribute(dbId, spec.id, attr.key, Boolean(attr.required));
      }
      newlyCreatedKeys.push(attr.key);
    }

    for (const key of newlyCreatedKeys) {
      await waitForAttributeAvailable(databases, dbId, spec.id, key);
    }

    for (const idx of spec.indexes || []) {
      if (existingIndexes.has(idx.key)) continue;
      await databases
        .createIndex(dbId, spec.id, idx.key, idx.type, idx.attributes, idx.orders)
        .catch(() => {});
    }
    collectionsEnsured.push(spec.id);
  }

  return {
    databaseCreated,
    databaseId: dbId,
    mediaBucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
    backupBucketId: APPWRITE_SERVER_CONFIG.backupBucketId,
    sharedBackupBucket,
    collectionsEnsured,
    bucketsEnsured,
  };
}

function parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer; ext: string } | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };
  return { mime, buffer, ext: extMap[mime] || 'jpg' };
}

export interface MigrationReport {
  ok: boolean;
  uploadedImages: number;
  reusedImages: number;
  settingsMigrated: boolean;
  categoriesMigrated: number;
  productsMigrated: number;
  ordersMigrated: number;
  usersMigrated: number;
  adminUsersMigrated: number;
  managerEmailsMigrated: number;
  verification: {
    categoriesInAppwrite: number;
    productsInAppwrite: number;
    roundTripMatch: boolean;
  };
}

export interface BackupMigrationInput {
  settings?: Partial<StoreSettings>;
  categories?: Category[];
  products?: Product[];
  orders?: Order[];
  orderTracking?: OrderTrackingInfo[];
  users?: Array<CustomerProfile & { uid: string }>;
  adminUsers?: AdminUserRecord[];
  managerEmails?: ManagerRecord[];
}

export async function migrateBackupToAppwrite(
  input: BackupMigrationInput,
  options: { uploadImagesToStorage?: boolean } = {},
): Promise<MigrationReport> {
  await ensureAppwriteSchema();
  const { databases, storage } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const mediaBucketId = APPWRITE_SERVER_CONFIG.mediaBucketId;
  const uploadImages = options.uploadImagesToStorage !== false;

  const uploadedByHash = new Map<string, string>();
  let uploadedImages = 0;
  let reusedImages = 0;

  async function resolveMediaUrl(rawUrl: unknown, prefix: string): Promise<string> {
    const val = String(rawUrl || '').trim();
    if (!val) return '';
    if (!uploadImages) return val;
    if (/^https?:\/\//i.test(val) && val.includes(`/buckets/${mediaBucketId}/`)) return val;

    let buffer: Buffer | null = null;
    let filename = `${prefix}.jpg`;

    if (val.startsWith('/store-images/')) {
      const localPath = path.join(process.cwd(), 'public', val.replace(/^\/+/, ''));
      if (fs.existsSync(localPath)) {
        buffer = fs.readFileSync(localPath);
        filename = path.basename(localPath);
      }
    } else if (val.startsWith('data:')) {
      const parsed = parseDataUrl(val);
      if (parsed) {
        buffer = parsed.buffer;
        filename = `${prefix}-${Date.now().toString(36)}.${parsed.ext}`;
      }
    }

    if (!buffer || buffer.length === 0) return val;

    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20);
    const cachedUrl = uploadedByHash.get(hash);
    if (cachedUrl) {
      reusedImages += 1;
      return cachedUrl;
    }

    const mediaFilePermissions = [
      Permission.read(Role.any()),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ];
    const fileId = toSafeAppwriteId(`media-${hash}`, 'media');
    try {
      const existingFile = await storage.getFile(mediaBucketId, fileId);
      if (isUsingSharedStorageBucket() && !existingFile.$permissions?.includes(Permission.read(Role.any()))) {
        await storage
          .updateFile({ bucketId: mediaBucketId, fileId, permissions: mediaFilePermissions })
          .catch(() => {});
      }
      reusedImages += 1;
    } catch {
      await storage.createFile({
        bucketId: mediaBucketId,
        fileId,
        file: InputFile.fromBuffer(buffer, filename),
        permissions: mediaFilePermissions,
      });
      uploadedImages += 1;
    }

    const viewUrl = `${APPWRITE_SERVER_CONFIG.endpoint}/storage/buckets/${mediaBucketId}/files/${fileId}/view?project=${encodeURIComponent(APPWRITE_SERVER_CONFIG.projectId)}`;
    uploadedByHash.set(hash, viewUrl);
    return viewUrl;
  }

  async function upsertServerDoc(collectionId: string, docId: string, data: Record<string, unknown>, perms?: string[]) {
    const safeId = toSafeAppwriteId(docId);
    try {
      await databases.updateDocument(dbId, collectionId, safeId, data, perms);
    } catch {
      await databases.createDocument(dbId, collectionId, safeId, data, perms);
    }
  }

  let settingsMigrated = false;
  if (input.settings) {
    const clonedSettings: Partial<StoreSettings> = { ...input.settings };
    clonedSettings.logo = await resolveMediaUrl(clonedSettings.logo, 'logo');
    clonedSettings.heroImage = await resolveMediaUrl(clonedSettings.heroImage, 'hero');
    if (clonedSettings.promoPopupMediaUrl) {
      clonedSettings.promoPopupMediaUrl = await resolveMediaUrl(clonedSettings.promoPopupMediaUrl, 'promo');
    }
    if (Array.isArray(clonedSettings.promoOffers)) {
      clonedSettings.promoOffers = await Promise.all(
        clonedSettings.promoOffers.map(async (offer, idx) => ({
          ...offer,
          mediaUrl: await resolveMediaUrl(offer.mediaUrl, `offer-${idx + 1}`),
        })),
      );
    }
    await upsertServerDoc(APPWRITE_COLLECTIONS.settings, 'main', serializeSettingsForAppwrite(clonedSettings));
    settingsMigrated = true;
  }

  async function cleanupStaleCaseIds(
    collectionId: string,
    prefix: string,
    getRawKey: (doc: Record<string, unknown>) => string,
  ) {
    const existing = await databases.listDocuments(dbId, collectionId, [Query.limit(100)]).catch(() => null);
    for (const d of existing?.documents || []) {
      const rec = d as unknown as Record<string, unknown>;
      const rawKey = getRawKey(rec);
      if (!rawKey) continue;
      const expected = toCaseSafeAppwriteId(rawKey, prefix);
      if (d.$id !== expected) {
        await databases.deleteDocument(dbId, collectionId, d.$id).catch(() => {});
      }
    }
  }

  let categoriesMigrated = 0;
  if ((input.categories || []).length > 0) {
    await cleanupStaleCaseIds(
      APPWRITE_COLLECTIONS.categories,
      'cat',
      (d) => String(d.id || d.key || ''),
    );
  }
  for (const cat of input.categories || []) {
    const nextCat: Category = {
      ...cat,
      iconImage: await resolveMediaUrl(cat.iconImage, `cat-${cat.key || cat.id}`),
    };
    await upsertServerDoc(
      APPWRITE_COLLECTIONS.categories,
      toCaseSafeAppwriteId(nextCat.id || nextCat.key, 'cat'),
      serializeCategoryForAppwrite(nextCat),
    );
    categoriesMigrated += 1;
  }

  let productsMigrated = 0;
  if ((input.products || []).length > 0) {
    await cleanupStaleCaseIds(
      APPWRITE_COLLECTIONS.products,
      'prod',
      (d) => String(d.id || d.sku || ''),
    );
  }
  for (const prod of input.products || []) {
    const rawImgs = Array.isArray(prod.images) && prod.images.length ? prod.images : prod.image ? [prod.image] : [];
    const migratedImgs = await Promise.all(
      rawImgs.map((img, i) => resolveMediaUrl(img, `prod-${prod.sku || prod.id}-${i}`)),
    );
    const mainImg = migratedImgs[0] || (await resolveMediaUrl(prod.image, `prod-${prod.sku || prod.id}`));
    const nextProd: Product = {
      ...prod,
      image: mainImg,
      images: migratedImgs.length ? migratedImgs : mainImg ? [mainImg] : [],
    };
    await upsertServerDoc(
      APPWRITE_COLLECTIONS.products,
      toCaseSafeAppwriteId(nextProd.id || nextProd.sku, 'prod'),
      serializeProductForAppwrite(nextProd),
    );
    productsMigrated += 1;
  }

  let ordersMigrated = 0;
  for (const ord of input.orders || []) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.orders, ord.orderNo || ord.id, serializeOrderForAppwrite(ord));
    const tracking: OrderTrackingInfo = {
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
      itemsSummary: (ord.items || []).map((it) => ({ name: it.name, qty: it.qty, price: it.price })),
      placedAt: ord.placedAt,
      updatedAt: ord.updatedAt || ord.placedAt,
    };
    await upsertServerDoc(APPWRITE_COLLECTIONS.orderTracking, ord.orderNo, serializeTrackingForAppwrite(tracking));
    ordersMigrated += 1;
  }

  let usersMigrated = 0;
  for (const u of input.users || []) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.users, u.uid, serializeUserProfileForAppwrite(u));
    usersMigrated += 1;
  }

  let adminUsersMigrated = 0;
  for (const adm of input.adminUsers || []) {
    await upsertServerDoc(APPWRITE_COLLECTIONS.adminUsers, adm.uid, serializeAdminUserForAppwrite(adm));
    adminUsersMigrated += 1;
  }

  let managerEmailsMigrated = 0;
  for (const mgr of input.managerEmails || []) {
    await upsertServerDoc(
      APPWRITE_COLLECTIONS.managerEmails,
      mgr.email.toLowerCase(),
      serializeManagerEmailForAppwrite(mgr),
    );
    managerEmailsMigrated += 1;
  }

  // Post-migration verification
  const [catList, prodList, checkSettings] = await Promise.all([
    databases.listDocuments(dbId, APPWRITE_COLLECTIONS.categories, [Query.limit(100)]),
    databases.listDocuments(dbId, APPWRITE_COLLECTIONS.products, [Query.limit(100)]),
    databases.getDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main').catch(() => null),
  ]);

  const roundTripOk =
    catList.total >= categoriesMigrated &&
    prodList.total >= productsMigrated &&
    (!settingsMigrated || Boolean(checkSettings && deserializeSettingsFromAppwrite(checkSettings).storeName)) &&
    prodList.documents.every((d) => Boolean(deserializeProductFromAppwrite(d).sku)) &&
    catList.documents.every((d) => Boolean(deserializeCategoryFromAppwrite(d).key));

  return {
    ok: roundTripOk,
    uploadedImages,
    reusedImages,
    settingsMigrated,
    categoriesMigrated,
    productsMigrated,
    ordersMigrated,
    usersMigrated,
    adminUsersMigrated,
    managerEmailsMigrated,
    verification: {
      categoriesInAppwrite: catList.total,
      productsInAppwrite: prodList.total,
      roundTripMatch: roundTripOk,
    },
  };
}

export async function verifyAppwriteJwtIdentity(jwt: string): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  role: 'owner' | 'manager' | null;
} | null> {
  if (!APPWRITE_SERVER_CONFIG.projectId || !jwt) return null;
  try {
    const jwtClient = new Client()
      .setEndpoint(APPWRITE_SERVER_CONFIG.endpoint)
      .setProject(APPWRITE_SERVER_CONFIG.projectId)
      .setJWT(jwt);
    const acc = new Account(jwtClient);
    const user = await acc.get();
    const emailLower = (user.email || '').toLowerCase();
    const emailVerified = Boolean(user.emailVerification);

    let role: 'owner' | 'manager' | null = null;
    if (isAppwriteServerConfigured()) {
      const { databases } = createAppwriteServerServices();
      try {
        const adm = await databases.getDocument(
          APPWRITE_SERVER_CONFIG.databaseId,
          APPWRITE_COLLECTIONS.adminUsers,
          toSafeAppwriteId(user.$id),
        );
        if (adm.active === true) {
          role = adm.role === 'owner' ? 'owner' : 'manager';
        }
      } catch {
        // not an active admin_users record
      }
    }

    return { uid: user.$id, email: emailLower, emailVerified, role };
  } catch {
    return null;
  }
}

export async function provisionAppwriteAdminUser(params: {
  username: string;
  email: string;
  password: string;
  name: string;
  role: 'owner' | 'manager';
  addedByUid: string;
}): Promise<AdminUserRecord> {
  const { users, databases, teams } = createAppwriteServerServices();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanUser = params.username.trim();
  const safeName = params.name.trim() || cleanUser;

  let userId = '';
  const existing = await users.list([Query.equal('email', cleanEmail)]);
  if (existing.total > 0) {
    userId = existing.users[0].$id;
    await users.updatePassword(userId, params.password);
    await users.updateName(userId, safeName);
  } else {
    const created = await users.create(ID.unique(), cleanEmail, undefined, params.password, safeName);
    userId = created.$id;
    await users.updateEmailVerification(userId, true).catch(() => {});
  }

  await teams
    .createMembership({
      teamId: 'admins',
      roles: [params.role],
      userId,
    })
    .catch(() => {});

  const nowIso = new Date().toISOString();
  const record: AdminUserRecord = {
    uid: userId,
    username: cleanUser,
    email: cleanEmail,
    name: safeName,
    role: params.role,
    active: true,
    addedByUid: params.addedByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const docId = toSafeAppwriteId(userId);
  const serialized = serializeAdminUserForAppwrite(record);
  try {
    await databases.updateDocument(APPWRITE_SERVER_CONFIG.databaseId, APPWRITE_COLLECTIONS.adminUsers, docId, serialized);
  } catch {
    await databases.createDocument(APPWRITE_SERVER_CONFIG.databaseId, APPWRITE_COLLECTIONS.adminUsers, docId, serialized);
  }

  return record;
}

async function listAllServerDocuments(
  databases: Databases,
  dbId: string,
  collectionId: string,
): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  let cursorAfter: string | null = null;
  for (let page = 0; page < 25; page++) {
    const queries = [Query.limit(100)];
    if (cursorAfter) queries.push(Query.cursorAfter(cursorAfter));
    const list = await databases.listDocuments(dbId, collectionId, queries);
    for (const doc of list.documents || []) {
      out.push(doc as unknown as Record<string, unknown>);
    }
    if ((list.documents || []).length < 100) break;
    cursorAfter = list.documents[list.documents.length - 1].$id;
  }
  return out;
}

export async function fetchAppwriteCatalogSnapshot(): Promise<{
  settings: Partial<StoreSettings> | null;
  categories: Category[];
  products: Product[];
}> {
  if (!isAppwriteServerConfigured()) {
    throw new Error('Appwrite server config is missing');
  }
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  const [settingsDoc, catDocs, prodDocs] = await Promise.all([
    databases.getDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main').catch(() => null),
    listAllServerDocuments(databases, dbId, APPWRITE_COLLECTIONS.categories),
    listAllServerDocuments(databases, dbId, APPWRITE_COLLECTIONS.products),
  ]);

  const settings = settingsDoc ? deserializeSettingsFromAppwrite(settingsDoc) : null;
  const categories = catDocs
    .map((d) => deserializeCategoryFromAppwrite(d))
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  const products = prodDocs
    .map((d) => deserializeProductFromAppwrite(d))
    .sort((a, b) => (Date.parse(String(b.createdAt || '')) || 0) - (Date.parse(String(a.createdAt || '')) || 0));

  return { settings, categories, products };
}

export async function bootstrapAppwriteOwnerAccount(params: {
  username: string;
  password: string;
}): Promise<AdminUserRecord | null> {
  if (!isAppwriteServerConfigured()) return null;
  const cleanUsername = params.username.trim();
  const password = String(params.password || '');
  const email = usernameToAppwriteAdminEmail(cleanUsername);
  if (!cleanUsername || !email || password.length < 8) return null;

  return provisionAppwriteAdminUser({
    username: cleanUsername,
    email,
    password,
    name: cleanUsername,
    role: 'owner',
    addedByUid: 'system-bootstrap',
  });
}


