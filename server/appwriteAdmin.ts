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
  deserializeOrderFromAppwrite,
  deserializeProductFromAppwrite,
  deserializeSettingsFromAppwrite,
  extractAppwriteFileRef,
  serializeAdminUserForAppwrite,
  serializeCategoryForAppwrite,
  serializeManagerEmailForAppwrite,
  serializeOrderForAppwrite,
  serializeProductForAppwrite,
  serializeSettingsForAppwrite,
  serializeTrackingForAppwrite,
  serializeUserProfileForAppwrite,
  sortProductsForDisplay,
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

const rawConfiguredDatabaseId = (
  process.env.APPWRITE_DATABASE_ID ||
  process.env.VITE_APPWRITE_DATABASE_ID ||
  'new_tech_db'
).trim();

const rawConfiguredMediaBucketId = (
  process.env.APPWRITE_MEDIA_BUCKET_ID ||
  process.env.APPWRITE_BUCKET_ID ||
  process.env.VITE_APPWRITE_MEDIA_BUCKET_ID ||
  ''
).trim();

export const APPWRITE_SERVER_CONFIG = {
  endpoint: (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1').trim(),
  projectId: (process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID || '6b0c9f530016e1a1b5c7').trim(),
  apiKey: (process.env.APPWRITE_API_KEY || '').trim(),
  configuredDatabaseId: rawConfiguredDatabaseId,
  databaseId: rawConfiguredDatabaseId,
  configuredMediaBucketId: rawConfiguredMediaBucketId,
  mediaBucketId: rawConfiguredMediaBucketId || '6b0cb04e002b79f27ad9',
  backupBucketId: (process.env.APPWRITE_BACKUP_BUCKET_ID || 'store_backups_encrypted').trim(),
};

let resolvedDbDone = false;
let resolveDbPromise: Promise<string> | null = null;
let resolvedMediaBucketInfo: { bucketId: string; fileSecurity: boolean } | null = null;
let resolveMediaBucketPromise: Promise<{ bucketId: string; fileSecurity: boolean }> | null = null;

export async function resolveActiveDatabaseId(): Promise<string> {
  if (!isAppwriteServerConfigured()) return APPWRITE_SERVER_CONFIG.databaseId;
  if (resolvedDbDone) return APPWRITE_SERVER_CONFIG.databaseId;
  if (resolveDbPromise) return resolveDbPromise;

  resolveDbPromise = (async () => {
    try {
      const { databases } = createAppwriteServerServices();
      const dbList = await databases.list();
      const found = dbList.databases || [];
      const hasNewTech = found.some((d) => d.$id === 'new_tech_db');
      const hasConfigured = found.some((d) => d.$id === APPWRITE_SERVER_CONFIG.configuredDatabaseId);

      if (hasNewTech && APPWRITE_SERVER_CONFIG.configuredDatabaseId === '6b0cadb500331695d017') {
        const probe = await databases
          .listDocuments('new_tech_db', APPWRITE_COLLECTIONS.products, [Query.limit(1)])
          .catch(() => null);
        if ((probe?.total || 0) >= 121) {
          APPWRITE_SERVER_CONFIG.databaseId = 'new_tech_db';
          resolvedDbDone = true;
          return APPWRITE_SERVER_CONFIG.databaseId;
        }
      }

      if (!hasConfigured && hasNewTech) {
        APPWRITE_SERVER_CONFIG.databaseId = 'new_tech_db';
      } else if (!hasConfigured && found.length === 1) {
        APPWRITE_SERVER_CONFIG.databaseId = found[0].$id;
      }
      resolvedDbDone = true;
    } catch {
      // Keep configured fallback if offline/transient error
    } finally {
      resolveDbPromise = null;
    }
    return APPWRITE_SERVER_CONFIG.databaseId;
  })();

  return resolveDbPromise;
}

export async function resolveActiveMediaBucketId(): Promise<{ bucketId: string; fileSecurity: boolean }> {
  if (!isAppwriteServerConfigured()) {
    return { bucketId: APPWRITE_SERVER_CONFIG.mediaBucketId, fileSecurity: true };
  }
  if (resolvedMediaBucketInfo) return resolvedMediaBucketInfo;
  if (resolveMediaBucketPromise) return resolveMediaBucketPromise;

  resolveMediaBucketPromise = (async () => {
    try {
      const { storage } = createAppwriteServerServices();
      const bucketList = await storage.listBuckets();
      const enabledBuckets = (bucketList.buckets || []).filter((b) => Boolean(b.enabled));
      const byId = new Map(enabledBuckets.map((b) => [b.$id, b]));

      const preferred =
        (APPWRITE_SERVER_CONFIG.configuredMediaBucketId && byId.get(APPWRITE_SERVER_CONFIG.configuredMediaBucketId)) ||
        byId.get('6b0cb04e002b79f27ad9') ||
        byId.get('store_media') ||
        enabledBuckets.find((b) => b.$id !== APPWRITE_SERVER_CONFIG.backupBucketId) ||
        enabledBuckets[0];

      if (preferred) {
        APPWRITE_SERVER_CONFIG.mediaBucketId = preferred.$id;
        resolvedMediaBucketInfo = {
          bucketId: preferred.$id,
          fileSecurity: Boolean(preferred.fileSecurity),
        };
        return resolvedMediaBucketInfo;
      }
    } catch {
      // Keep configured fallback if transient error
    } finally {
      resolveMediaBucketPromise = null;
    }
    return {
      bucketId: APPWRITE_SERVER_CONFIG.mediaBucketId,
      fileSecurity: APPWRITE_SERVER_CONFIG.mediaBucketId === '6b0cb04e002b79f27ad9',
    };
  })();

  return resolveMediaBucketPromise;
}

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
    configuredDatabaseId: APPWRITE_SERVER_CONFIG.configuredDatabaseId,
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
  if (isAppwriteServerConfigured()) {
    await Promise.all([resolveActiveDatabaseId(), resolveActiveMediaBucketId()]);
  }
  const summary = getAppwriteStatusSummary();
  const envFlags = {
    APPWRITE_PROJECT_ID: Boolean((process.env.APPWRITE_PROJECT_ID || '').trim()),
    APPWRITE_API_KEY: Boolean((process.env.APPWRITE_API_KEY || '').trim()),
    APPWRITE_ENDPOINT: Boolean((process.env.APPWRITE_ENDPOINT || '').trim()),
    APPWRITE_DATABASE_ID: Boolean((process.env.APPWRITE_DATABASE_ID || '').trim()),
    APPWRITE_BUCKET_ID: Boolean((process.env.APPWRITE_BUCKET_ID || process.env.APPWRITE_MEDIA_BUCKET_ID || '').trim()),
    BACKUP_ENCRYPTION_KEY: (process.env.BACKUP_ENCRYPTION_KEY || '').trim().length >= 16,
    VITE_APPWRITE_PROJECT_ID: Boolean((process.env.VITE_APPWRITE_PROJECT_ID || '').trim()),
    VITE_APPWRITE_ENDPOINT: Boolean((process.env.VITE_APPWRITE_ENDPOINT || '').trim()),
  };

  if (!summary.configured) {
    return {
      ok: false,
      cloudReachable: false,
      endpoint: summary.endpoint,
      configuredDatabaseId: APPWRITE_SERVER_CONFIG.configuredDatabaseId,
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
      configuredDatabaseId: APPWRITE_SERVER_CONFIG.configuredDatabaseId,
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
      configuredDatabaseId: APPWRITE_SERVER_CONFIG.configuredDatabaseId,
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
      { type: 'string', key: 'footerConfigJson', size: 50000 },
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
      { type: 'boolean', key: 'outOfStock' },
      { type: 'integer', key: 'sortOrder' },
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
  await Promise.all([resolveActiveDatabaseId(), resolveActiveMediaBucketId()]);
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
      const preferred =
        dbList.databases.find((d) => d.$id === 'new_tech_db' || /new\s*tech\s*store/i.test(d.name || '')) ||
        dbList.databases[0];
      APPWRITE_SERVER_CONFIG.databaseId = preferred.$id;
    }
  }
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  try {
    await teams.get('admins');
  } catch {
    await teams.create('admins', 'Store Admins').catch(() => {});
  }

  const bucketsEnsured: string[] = [];

  // 1) Media bucket (adopts existing bucket without modifying permissions or config)
  let mediaBucketExisted = false;
  try {
    await storage.getBucket(APPWRITE_SERVER_CONFIG.mediaBucketId);
    mediaBucketExisted = true;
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
      mediaBucketExisted = true;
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
  if (sharedBackupBucket && !mediaBucketExisted) {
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
    let collectionExisted = false;
    try {
      const col = await databases.getCollection(dbId, spec.id);
      collectionExisted = true;
      for (const rawAttr of col.attributes || []) {
        const attrObj = rawAttr as unknown as { key?: string; status?: string };
        const key = String(attrObj.key || '');
        if (!key) continue;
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
    if (collectionExisted && newlyCreatedKeys.length === 0) {
      collectionsEnsured.push(spec.id);
      continue;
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
    if (isAppwriteServerConfigured()) {
      await resolveActiveDatabaseId();
    }
    const jwtClient = new Client()
      .setEndpoint(APPWRITE_SERVER_CONFIG.endpoint)
      .setProject(APPWRITE_SERVER_CONFIG.projectId)
      .setJWT(jwt);
    const acc = new Account(jwtClient);
    const user = await acc.get();
    const emailLower = (user.email || '').toLowerCase();
    const emailVerified = Boolean(user.emailVerification);

    let role: 'owner' | 'manager' | null = null;
    const serverServices = isAppwriteServerConfigured() ? createAppwriteServerServices() : null;
    const databases = serverServices ? serverServices.databases : new Databases(jwtClient);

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
      if (emailLower) {
        try {
          const byEmail = await databases.listDocuments(
            APPWRITE_SERVER_CONFIG.databaseId,
            APPWRITE_COLLECTIONS.adminUsers,
            [Query.equal('email', emailLower), Query.limit(1)],
          );
          const found = byEmail.documents[0] as unknown as { active?: unknown; role?: unknown } | undefined;
          if (found?.active === true) {
            role = found.role === 'owner' ? 'owner' : 'manager';
          }
        } catch {
          // not found in admin_users by email
        }
      }
    }

    if (!role && serverServices) {
      try {
        const memberships = await serverServices.teams.listMemberships('admins', [
          Query.equal('userId', user.$id),
          Query.limit(1),
        ]);
        const mem = memberships.memberships?.[0];
        if (mem && mem.confirm) {
          role = Array.isArray(mem.roles) && mem.roles.includes('owner') ? 'owner' : 'manager';
        }
      } catch {
        // not a member of admins team
      }
    }

    if (!role) {
      console.warn('[auth] Verified Appwrite user lacks active admin role:', { uid: user.$id, hasEmail: Boolean(emailLower) });
    }
    return { uid: user.$id, email: emailLower, emailVerified, role };
  } catch (err) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code?: unknown }).code : undefined;
    const type = typeof err === 'object' && err !== null && 'type' in err ? (err as { type?: unknown }).type : undefined;
    console.warn('[auth] Appwrite JWT verification failed:', { code, type });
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
  await resolveActiveDatabaseId();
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
  const products = sortProductsForDisplay(
    prodDocs.map((d) => deserializeProductFromAppwrite(d)),
  );

  return { settings, categories, products };
}

const uploadedMediaHashCache = new Map<string, { fileId: string; bucketId: string; viewUrl: string; filename: string }>();

export async function uploadMediaBufferToAppwriteStorage(
  buffer: Buffer,
  options: {
    mime: string;
    ext: string;
    folder: string;
    productId?: string;
    filename?: string;
  },
): Promise<{ fileId: string; bucketId: string; viewUrl: string; filename: string; reused?: boolean }> {
  if (!isAppwriteServerConfigured()) {
    throw new Error('إعدادات Appwrite Server غير مكتملة لرفع الصور إلى التخزين السحابي');
  }
  const { bucketId } = await resolveActiveMediaBucketId();
  const { storage } = createAppwriteServerServices();
  const fullHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const cacheKey = `${bucketId}:${fullHash}`;
  const cached = uploadedMediaHashCache.get(cacheKey);
  if (cached) {
    const exists = await storage.getFile(cached.bucketId, cached.fileId).catch(() => null);
    if (exists?.$id) {
      return { ...cached, reused: true };
    }
    uploadedMediaHashCache.delete(cacheKey);
  }

  const safeFolder = String(options.folder || 'products')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 14) || 'media';
  const tag = String(options.productId || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 10);
  const hashPart = fullHash.slice(0, 12);
  // Deterministic content-hash fileId prevents duplicate uploads on retries
  const rawFileId = `${safeFolder}-${tag ? `${tag}-` : ''}${hashPart}`;
  const fileId = toSafeAppwriteId(rawFileId, safeFolder);
  const filename = options.filename || `${rawFileId}.${options.ext || 'jpg'}`;
  const permissions = [
    Permission.read(Role.any()),
    Permission.update(Role.team('admins')),
    Permission.delete(Role.team('admins')),
  ];

  const viewUrl = `${APPWRITE_SERVER_CONFIG.endpoint}/storage/buckets/${bucketId}/files/${fileId}/view?project=${encodeURIComponent(APPWRITE_SERVER_CONFIG.projectId)}`;

  const existingFile = await storage.getFile(bucketId, fileId).catch(() => null);
  if (existingFile?.$id) {
    const result = { fileId: existingFile.$id, bucketId, viewUrl, filename: existingFile.name || filename };
    uploadedMediaHashCache.set(cacheKey, result);
    return { ...result, reused: true };
  }

  await storage.createFile({
    bucketId,
    fileId,
    file: InputFile.fromBuffer(buffer, filename),
    permissions,
  });

  const result = { fileId, bucketId, viewUrl, filename };
  uploadedMediaHashCache.set(cacheKey, result);
  return { ...result, reused: false };
}

async function resolveExistingDocId(
  collectionId: string,
  lookups: Array<{ field: string; value: string }>,
  candidateDocIds: string[],
): Promise<string | null> {
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  for (const cid of candidateDocIds) {
    const cleanCid = String(cid || '').trim();
    if (!cleanCid || cleanCid.length > 36) continue;
    const hit = await databases.getDocument(dbId, collectionId, cleanCid).catch(() => null);
    if (hit?.$id) return hit.$id;
  }

  for (const l of lookups) {
    const cleanVal = String(l.value || '').trim();
    if (!cleanVal) continue;
    const res = await databases
      .listDocuments(dbId, collectionId, [Query.equal(l.field, cleanVal), Query.limit(1)])
      .catch(() => null);
    if (res?.documents?.[0]?.$id) {
      return res.documents[0].$id;
    }
  }
  return null;
}

let outOfStockAttrEnsured = false;
let outOfStockAttrPromise: Promise<boolean> | null = null;

export async function ensureProductOutOfStockAttribute(): Promise<boolean> {
  if (outOfStockAttrEnsured) return true;
  if (!isAppwriteServerConfigured()) return false;
  if (outOfStockAttrPromise) return outOfStockAttrPromise;

  outOfStockAttrPromise = (async () => {
    try {
      await resolveActiveDatabaseId();
      const { databases } = createAppwriteServerServices();
      const dbId = APPWRITE_SERVER_CONFIG.databaseId;
      const col = await databases.getCollection(dbId, APPWRITE_COLLECTIONS.products);
      const attrs = (col.attributes || []) as Array<{ key?: string; status?: string }>;
      const existing = attrs.find((a) => a?.key === 'outOfStock');
      if (existing) {
        if (existing.status === 'available') {
          outOfStockAttrEnsured = true;
          return true;
        }
        await waitForAttributeAvailable(databases, dbId, APPWRITE_COLLECTIONS.products, 'outOfStock');
        outOfStockAttrEnsured = true;
        return true;
      }
      await databases.createBooleanAttribute(dbId, APPWRITE_COLLECTIONS.products, 'outOfStock', false);
      await waitForAttributeAvailable(databases, dbId, APPWRITE_COLLECTIONS.products, 'outOfStock');
      outOfStockAttrEnsured = true;
      return true;
    } catch {
      return false;
    } finally {
      outOfStockAttrPromise = null;
    }
  })();

  return outOfStockAttrPromise;
}

export async function upsertAppwriteProductFromServer(product: Product): Promise<{ docId: string; created: boolean }> {
  await resolveActiveDatabaseId();
  const hasOutOfStockAttr = await ensureProductOutOfStockAttribute().catch(() => false);
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const serialized = serializeProductForAppwrite(product);
  if (!hasOutOfStockAttr) {
    delete serialized.outOfStock;
  }
  const pid = String(product.id || product.sku || '').trim();
  const psku = String(product.sku || product.id || '').trim();
  const caseSafeId = toCaseSafeAppwriteId(pid || psku, 'prod');
  const legacySafeId = toSafeAppwriteId(pid || psku, 'prod');

  const existingId = await resolveExistingDocId(
    APPWRITE_COLLECTIONS.products,
    [
      { field: 'id', value: pid },
      { field: 'sku', value: psku },
    ],
    [caseSafeId, legacySafeId],
  );

  const writeDoc = async (payload: Record<string, unknown>) => {
    if (existingId) {
      await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.products, existingId, payload);
      return { docId: existingId, created: false };
    }
    await databases.createDocument(dbId, APPWRITE_COLLECTIONS.products, caseSafeId, payload);
    return { docId: caseSafeId, created: true };
  };

  try {
    return await writeDoc(serialized);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if ('outOfStock' in serialized && /outOfStock|unknown attribute|attribute/i.test(msg)) {
      const fallbackPayload = { ...serialized };
      delete fallbackPayload.outOfStock;
      outOfStockAttrEnsured = false;
      return await writeDoc(fallbackPayload);
    }
    throw err;
  }
}

export async function deleteAppwriteProductFromServer(idOrSku: string): Promise<{ deleted: boolean; docId: string | null }> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const clean = String(idOrSku || '').trim();
  if (!clean) return { deleted: false, docId: null };

  const existingId = await resolveExistingDocId(
    APPWRITE_COLLECTIONS.products,
    [
      { field: 'id', value: clean },
      { field: 'sku', value: clean },
    ],
    [toCaseSafeAppwriteId(clean, 'prod'), toSafeAppwriteId(clean, 'prod')],
  );
  if (!existingId) return { deleted: false, docId: null };
  await databases.deleteDocument(dbId, APPWRITE_COLLECTIONS.products, existingId);
  return { deleted: true, docId: existingId };
}

export async function cleanupUnreferencedAppwriteFiles(
  candidateUrls: string[],
  activeReferenceUrls: Iterable<string>,
): Promise<{ deleted: number; skippedShared: number; failed: number }> {
  if (!isAppwriteServerConfigured() || !candidateUrls.length) {
    return { deleted: 0, skippedShared: 0, failed: 0 };
  }
  const activeRefs = new Set<string>();
  for (const url of activeReferenceUrls) {
    const ref = extractAppwriteFileRef(url);
    if (ref) activeRefs.add(`${ref.bucketId}/${ref.fileId}`);
  }
  const seenCandidates = new Set<string>();
  const { storage } = createAppwriteServerServices();
  let deleted = 0;
  let skippedShared = 0;
  let failed = 0;
  for (const url of candidateUrls) {
    const ref = extractAppwriteFileRef(url);
    if (!ref) continue;
    const key = `${ref.bucketId}/${ref.fileId}`;
    if (seenCandidates.has(key)) continue;
    seenCandidates.add(key);
    if (activeRefs.has(key)) {
      skippedShared += 1;
      continue;
    }
    try {
      await storage.deleteFile(ref.bucketId, ref.fileId);
      deleted += 1;
    } catch {
      failed += 1;
    }
  }
  return { deleted, skippedShared, failed };
}

export async function upsertAppwriteCategoryFromServer(category: Category): Promise<{ docId: string; created: boolean }> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const serialized = serializeCategoryForAppwrite(category);
  const cid = String(category.id || category.key || '').trim();
  const ckey = String(category.key || category.id || '').trim();
  const caseSafeId = toCaseSafeAppwriteId(cid || ckey, 'cat');
  const legacySafeId = toSafeAppwriteId(cid || ckey, 'cat');

  const existingId = await resolveExistingDocId(
    APPWRITE_COLLECTIONS.categories,
    [
      { field: 'key', value: ckey },
      { field: 'id', value: cid },
    ],
    [caseSafeId, legacySafeId],
  );

  if (existingId) {
    await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.categories, existingId, serialized);
    return { docId: existingId, created: false };
  }
  await databases.createDocument(dbId, APPWRITE_COLLECTIONS.categories, caseSafeId, serialized);
  return { docId: caseSafeId, created: true };
}

export async function deleteAppwriteCategoryFromServer(idOrKey: string): Promise<boolean> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const clean = String(idOrKey || '').trim();
  if (!clean) return false;

  const existingId = await resolveExistingDocId(
    APPWRITE_COLLECTIONS.categories,
    [
      { field: 'id', value: clean },
      { field: 'key', value: clean },
    ],
    [toCaseSafeAppwriteId(clean, 'cat'), toSafeAppwriteId(clean, 'cat')],
  );
  if (!existingId) return false;
  await databases.deleteDocument(dbId, APPWRITE_COLLECTIONS.categories, existingId);
  return true;
}

let footerConfigAttrEnsured = false;
let footerConfigAttrPromise: Promise<boolean> | null = null;

export async function ensureFooterConfigAttribute(): Promise<boolean> {
  if (footerConfigAttrEnsured) return true;
  if (!isAppwriteServerConfigured()) return false;
  if (footerConfigAttrPromise) return footerConfigAttrPromise;

  footerConfigAttrPromise = (async () => {
    try {
      await resolveActiveDatabaseId();
      const { databases } = createAppwriteServerServices();
      const dbId = APPWRITE_SERVER_CONFIG.databaseId;
      const col = await databases.getCollection(dbId, APPWRITE_COLLECTIONS.settings);
      const attrs = (col.attributes || []) as Array<{ key?: string; status?: string }>;
      const existing = attrs.find((a) => a?.key === 'footerConfigJson');
      if (existing) {
        if (existing.status === 'available') {
          footerConfigAttrEnsured = true;
          return true;
        }
        await waitForAttributeAvailable(databases, dbId, APPWRITE_COLLECTIONS.settings, 'footerConfigJson');
        footerConfigAttrEnsured = true;
        return true;
      }
      await databases.createStringAttribute(dbId, APPWRITE_COLLECTIONS.settings, 'footerConfigJson', 50000, false);
      await waitForAttributeAvailable(databases, dbId, APPWRITE_COLLECTIONS.settings, 'footerConfigJson');
      footerConfigAttrEnsured = true;
      return true;
    } catch (err) {
      console.error('[Appwrite] Failed to ensure footerConfigJson attribute:', err);
      return false;
    } finally {
      footerConfigAttrPromise = null;
    }
  })();

  return footerConfigAttrPromise;
}

export async function saveAppwriteSettingsFromServer(settings: Partial<StoreSettings>): Promise<void> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const existingDoc = await databases
    .getDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main')
    .catch(() => null);

  const existingDeserialized = existingDoc ? deserializeSettingsFromAppwrite(existingDoc) : null;
  const merged: Partial<StoreSettings> = {
    ...(existingDeserialized || {}),
    ...settings,
    updatedAt: new Date().toISOString(),
  };

  if (
    existingDoc &&
    typeof existingDoc.paymentMethodsJson === 'string' &&
    existingDoc.paymentMethodsJson.trim() &&
    (!Array.isArray(settings.paymentMethods) || settings.paymentMethods.length === 0)
  ) {
    merged.paymentMethods = existingDeserialized?.paymentMethods;
  }

  if (settings.footerConfig === undefined && existingDeserialized?.footerConfig) {
    merged.footerConfig = existingDeserialized.footerConfig;
  }

  const serialized = serializeSettingsForAppwrite(merged);
  const writingFooter = 'footerConfigJson' in serialized;
  if (writingFooter && !footerConfigAttrEnsured) {
    const ready = await ensureFooterConfigAttribute();
    if (!ready) {
      throw new Error('تعذر تجهيز حقل إعدادات التذييل (footerConfigJson) داخل قاعدة بيانات Appwrite.');
    }
  }

  const persist = async () => {
    if (existingDoc) {
      await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main', serialized);
    } else {
      await databases.createDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main', serialized);
    }
  };

  try {
    await persist();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (writingFooter && /unknown attribute.*footerConfigJson/i.test(msg)) {
      footerConfigAttrEnsured = false;
      const ready = await ensureFooterConfigAttribute();
      if (!ready) throw err;
      await persist();
      return;
    }
    throw err;
  }
}

export async function updateAppwriteProductsOrderFromServer(
  orderIds: string[],
  products: Product[],
): Promise<number> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;

  const rank = new Map<string, number>();
  orderIds.forEach((rawId, idx) => {
    const clean = String(rawId || '').trim();
    if (clean && !rank.has(clean)) rank.set(clean, idx);
  });

  const existingDocs = await listAllServerDocuments(databases, dbId, APPWRITE_COLLECTIONS.products);
  const docByKey = new Map<string, { $id: string; sortOrder?: unknown }>();
  for (const d of existingDocs) {
    const pid = String(d.id || '').trim();
    const psku = String(d.sku || '').trim();
    const info = { $id: String(d.$id || ''), sortOrder: d.sortOrder };
    if (pid) docByKey.set(pid, info);
    if (psku) docByKey.set(psku, info);
  }

  let updated = 0;
  for (let i = 0; i < products.length; i += 1) {
    const prod = products[i];
    const pid = String(prod.id || '').trim();
    const psku = String(prod.sku || '').trim();
    const nextOrder = rank.get(pid) ?? rank.get(psku) ?? rank.size + i;
    const match = docByKey.get(pid) || docByKey.get(psku);
    if (!match?.$id) continue;
    if (Number(match.sortOrder) === nextOrder) continue;
    await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.products, match.$id, {
      sortOrder: nextOrder,
    });
    updated += 1;
  }
  return updated;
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

export async function saveAppwriteOrderFromServer(order: Order): Promise<{ docId: string }> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const orderNo = String(order.orderNo || order.id || '').trim().toUpperCase();
  const docId = toSafeAppwriteId(orderNo || order.id, 'ord');
  const ownerUid = typeof order.customerUid === 'string' ? order.customerUid.trim() : '';

  const docPermissions = [
    Permission.read(Role.team('admins')),
    Permission.update(Role.team('admins')),
    Permission.delete(Role.team('admins')),
    ...(ownerUid ? [Permission.read(Role.user(ownerUid))] : []),
  ];

  const serializedOrder = serializeOrderForAppwrite({
    ...order,
    id: order.id || orderNo,
    orderNo,
    customerUid: ownerUid,
  });

  try {
    await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.orders, docId, serializedOrder, docPermissions);
  } catch {
    await databases.createDocument(dbId, APPWRITE_COLLECTIONS.orders, docId, serializedOrder, docPermissions);
  }

  const tracking: OrderTrackingInfo = {
    orderNo,
    status: order.status || 'pending',
    itemsCount: Math.max(1, Number(order.itemsCount) || order.items?.length || 1),
    subtotal: Number(order.subtotal) || 0,
    delivery: Number(order.delivery) || 0,
    total: Number(order.total) || 0,
    deliveryLabel: String(order.deliveryLabel || ''),
    deliveryDays: String(order.deliveryDays || ''),
    paymentLabel: String(order.paymentLabel || ''),
    paymentVerified: Boolean(order.paymentVerified),
    itemsSummary: Array.isArray(order.items)
      ? order.items.map((it) => ({ name: it.name, qty: it.qty, price: it.price }))
      : [],
    placedAt: String(order.placedAt || new Date().toISOString()),
    updatedAt: String(order.updatedAt || order.placedAt || new Date().toISOString()),
  };
  const serializedTracking = serializeTrackingForAppwrite(tracking);

  try {
    await databases.updateDocument(
      dbId,
      APPWRITE_COLLECTIONS.orderTracking,
      docId,
      serializedTracking,
      docPermissions,
    );
  } catch {
    await databases
      .createDocument(dbId, APPWRITE_COLLECTIONS.orderTracking, docId, serializedTracking, docPermissions)
      .catch(() => {});
  }

  return { docId };
}

export async function listAppwriteOrdersFromServer(): Promise<Order[]> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const docs = await listAllServerDocuments(databases, dbId, APPWRITE_COLLECTIONS.orders);
  return docs
    .map(deserializeOrderFromAppwrite)
    .sort((a, b) => new Date(b.placedAt || 0).getTime() - new Date(a.placedAt || 0).getTime());
}

export async function listAppwriteCustomerOrdersFromServer(customerUid: string): Promise<Order[]> {
  const safeUid = String(customerUid || '').trim();
  if (!safeUid) return [];
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const out: Record<string, unknown>[] = [];
  let cursorAfter: string | null = null;
  for (let page = 0; page < 25; page++) {
    const queries = [Query.equal('customerUid', safeUid), Query.limit(100)];
    if (cursorAfter) queries.push(Query.cursorAfter(cursorAfter));
    const list = await databases.listDocuments(dbId, APPWRITE_COLLECTIONS.orders, queries);
    for (const doc of list.documents || []) {
      out.push(doc as unknown as Record<string, unknown>);
    }
    if ((list.documents || []).length < 100) break;
    cursorAfter = list.documents[list.documents.length - 1].$id;
  }
  return out
    .map(deserializeOrderFromAppwrite)
    .filter((o) => String(o.customerUid || '').trim() === safeUid)
    .sort((a, b) => new Date(b.placedAt || 0).getTime() - new Date(a.placedAt || 0).getTime());
}

export async function updateAppwriteOrderFromServer(
  idOrOrderNo: string,
  patch: { status?: string; paymentVerified?: boolean },
): Promise<boolean> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const clean = String(idOrOrderNo || '').trim();
  if (!clean) return false;

  const existingId = await resolveExistingDocId(
    APPWRITE_COLLECTIONS.orders,
    [
      { field: 'orderNo', value: clean.toUpperCase() },
      { field: 'id', value: clean },
    ],
    [toSafeAppwriteId(clean.toUpperCase(), 'ord'), toSafeAppwriteId(clean, 'ord')],
  );
  if (!existingId) return false;

  const payload: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (patch.status) payload.status = patch.status;
  if (typeof patch.paymentVerified === 'boolean') payload.paymentVerified = patch.paymentVerified;

  await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.orders, existingId, payload);
  await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.orderTracking, existingId, payload).catch(() => {});
  return true;
}

export async function deleteAppwriteOrderFromServer(idOrOrderNo: string): Promise<boolean> {
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const clean = String(idOrOrderNo || '').trim();
  if (!clean) return false;

  const existingId = await resolveExistingDocId(
    APPWRITE_COLLECTIONS.orders,
    [
      { field: 'orderNo', value: clean.toUpperCase() },
      { field: 'id', value: clean },
    ],
    [toSafeAppwriteId(clean.toUpperCase(), 'ord'), toSafeAppwriteId(clean, 'ord')],
  );
  if (!existingId) return false;

  await databases.deleteDocument(dbId, APPWRITE_COLLECTIONS.orderTracking, existingId).catch(() => {});
  await databases.deleteDocument(dbId, APPWRITE_COLLECTIONS.orders, existingId);
  return true;
}

/**
 * Reads ONLY the `updatedAt` field of `store_settings/main` (1 Appwrite document read)
 * so separate Cloud Run instances can check freshness without scanning ~160 catalog docs.
 */
export async function readAppwriteSettingsUpdatedAt(): Promise<string | null> {
  if (!isAppwriteServerConfigured()) return null;
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const doc = (await databases.getDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main')) as unknown as Record<
    string,
    unknown
  >;
  const raw = typeof doc?.updatedAt === 'string' ? doc.updatedAt.trim() : '';
  return raw || (typeof doc?.$updatedAt === 'string' ? doc.$updatedAt.trim() : null);
}

/**
 * Stamps `store_settings/main.updatedAt` after any catalog/settings/category/product mutation
 * so every Cloud Run instance detects the new catalog version on its next lightweight check.
 */
export async function touchAppwriteCatalogVersion(iso?: string): Promise<string> {
  if (!isAppwriteServerConfigured()) {
    return iso || new Date().toISOString();
  }
  await resolveActiveDatabaseId();
  const { databases } = createAppwriteServerServices();
  const dbId = APPWRITE_SERVER_CONFIG.databaseId;
  const nextIso = iso && iso.trim() ? iso.trim() : new Date().toISOString();
  await databases.updateDocument(dbId, APPWRITE_COLLECTIONS.settings, 'main', {
    updatedAt: nextIso,
  });
  return nextIso;
}
