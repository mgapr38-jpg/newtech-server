import { ID, Permission, Query, Role } from 'appwrite';
import {
  APPWRITE_COLLECTIONS,
  deserializeAdminUserFromAppwrite,
  deserializeCategoryFromAppwrite,
  deserializeManagerEmailFromAppwrite,
  deserializeOrderFromAppwrite,
  deserializeProductFromAppwrite,
  deserializeSettingsFromAppwrite,
  deserializeTrackingFromAppwrite,
  serializeCategoryForAppwrite,
  serializeOrderForAppwrite,
  serializeProductForAppwrite,
  serializeSettingsForAppwrite,
  serializeTrackingForAppwrite,
  serializeUserProfileForAppwrite,
  sortProductsForDisplay,
  toCaseSafeAppwriteId,
  toSafeAppwriteId,
} from '../../shared/appwriteSchema';
import type {
  AdminUserRecord,
  Category,
  CustomerProfile,
  ManagerRecord,
  Order,
  OrderTrackingInfo,
  Product,
  StoreSettings,
} from '../types';
import {
  APPWRITE_CONFIG,
  appwriteAccount,
  appwriteDatabases,
  hydrateAppwriteRuntimeConfig,
  usernameToAppwriteAdminEmail,
} from './appwrite';
import {
  canBackgroundRevalidate,
  checkServerCacheVersion,
  coalesceCatalogFetch,
  readCatalogMeta,
  type CacheInvalidationReason,
} from './catalogCache';

const getDbId = () => APPWRITE_CONFIG.databaseId;

export interface AppwriteAdminSession {
  role: 'owner' | 'manager';
  username?: string;
  email?: string;
  uid?: string;
  via: 'credentials';
}

async function listAllDocuments(collectionId: string, baseQueries: string[] = []): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  let cursorAfter: string | null = null;
  for (let page = 0; page < 25; page++) {
    const queries = [...baseQueries, Query.limit(100)];
    if (cursorAfter) queries.push(Query.cursorAfter(cursorAfter));
    const res = await appwriteDatabases.listDocuments(getDbId(), collectionId, queries);
    for (const d of res.documents) {
      out.push(d as unknown as Record<string, unknown>);
    }
    if (res.documents.length < 100) break;
    cursorAfter = res.documents[res.documents.length - 1].$id;
  }
  return out;
}

export async function fetchAppwritePublicCatalog(): Promise<{
  settings: Partial<StoreSettings> | null;
  categories: Category[];
  products: Product[];
}> {
  return coalesceCatalogFetch(async () => {
    await hydrateAppwriteRuntimeConfig();
    let settings: Partial<StoreSettings> | null = null;
    try {
      const doc = await appwriteDatabases.getDocument(getDbId(), APPWRITE_COLLECTIONS.settings, 'main');
      settings = deserializeSettingsFromAppwrite(doc as unknown as Record<string, unknown>);
    } catch {
      settings = null;
    }

    const [catDocs, prodDocs] = await Promise.all([
      listAllDocuments(APPWRITE_COLLECTIONS.categories),
      listAllDocuments(APPWRITE_COLLECTIONS.products),
    ]);

    const categories = catDocs
      .map(deserializeCategoryFromAppwrite)
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));

    const products = sortProductsForDisplay(
      prodDocs.map(deserializeProductFromAppwrite),
    );

    return { settings, categories, products };
  });
}

type SyncTopic = 'settings' | 'categories' | 'products' | 'orders';
const SYNC_CHANNEL_NAME = 'newtech_appwrite_sync_v1';

interface SyncBroadcastMessage {
  topic: SyncTopic;
  ts: number;
  invalidated?: boolean;
  reason?: CacheInvalidationReason;
  version?: number;
}

function broadcastSyncTopic(
  topic: SyncTopic,
  options?: { invalidated?: boolean; reason?: CacheInvalidationReason; version?: number },
): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    const msg: SyncBroadcastMessage = {
      topic,
      ts: Date.now(),
      invalidated: options?.invalidated ?? true,
      reason: options?.reason,
      version: options?.version,
    };
    ch.postMessage(msg);
    ch.close();
  } catch {
    // Ignore environments without BroadcastChannel support
  }
}

export function subscribeAppwriteCatalog(handlers: {
  onSettingsChanged: () => void;
  onCategoriesChanged: () => void;
  onProductsChanged: () => void;
  onOrdersChanged?: () => void;
  onCacheInvalidated?: (reason?: CacheInvalidationReason, version?: number) => void;
}): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let disposed = false;
  let lastTriggerAt = 0;

  const triggerSync = (
    topic?: SyncTopic,
    meta?: { invalidated?: boolean; reason?: CacheInvalidationReason; version?: number },
  ) => {
    if (disposed) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    // Immediate execution on explicit cache invalidation from admin
    if (!meta?.invalidated && !topic && now - lastTriggerAt < 5000) return;
    lastTriggerAt = now;

    if (topic === 'orders') {
      handlers.onOrdersChanged?.();
      return;
    }

    if (meta?.invalidated && handlers.onCacheInvalidated) {
      handlers.onCacheInvalidated(meta.reason, meta.version);
      return;
    }

    if (topic === 'categories') {
      handlers.onCategoriesChanged();
      return;
    }
    if (topic === 'products') {
      handlers.onProductsChanged();
      return;
    }
    if (handlers.onOrdersChanged) {
      handlers.onOrdersChanged();
    } else {
      handlers.onSettingsChanged();
    }
  };

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(SYNC_CHANNEL_NAME);
      bc.onmessage = (ev: MessageEvent<SyncBroadcastMessage>) => {
        triggerSync(ev.data?.topic, {
          invalidated: ev.data?.invalidated,
          reason: ev.data?.reason,
          version: ev.data?.version,
        });
      };
    }
  } catch {
    bc = null;
  }

  const onSameTabInvalidation = (ev: Event) => {
    const detail = (ev as CustomEvent<SyncBroadcastMessage>).detail;
    triggerSync(detail?.topic, {
      invalidated: detail?.invalidated ?? true,
      reason: detail?.reason,
      version: detail?.version,
    });
  };
  window.addEventListener('newtech:catalog-invalidated', onSameTabInvalidation);

  const checkRemoteVersionAndSync = async (force = false) => {
    if (disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    if (handlers.onOrdersChanged) {
      triggerSync('orders');
      return;
    }

    // Check tiny /api/store/cache-version endpoint first (0 Appwrite DB reads!)
    const remoteVer = await checkServerCacheVersion(force);
    const localMeta = readCatalogMeta();
    if (remoteVer) {
      const knownServerVer = localMeta?.serverVersion ?? 0;
      if (!localMeta || remoteVer.version > knownServerVer) {
        triggerSync('products', {
          invalidated: true,
          reason: (remoteVer.lastReason as CacheInvalidationReason) || 'manual',
          version: remoteVer.version,
        });
      }
      // Server version checked — skip Appwrite DB read completely!
      return;
    }

    // Fallback when running on static hosting without /api/store/cache-version:
    // Respect background revalidate cooldown & avoid spamming Appwrite
    if (!remoteVer && canBackgroundRevalidate(false)) {
      const ageMs = localMeta?.ts ? Date.now() - localMeta.ts : Infinity;
      if (ageMs >= 10 * 60 * 1000) {
        triggerSync();
      }
    }
  };

  const onVisibilityOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void checkRemoteVersionAndSync(false);
  };

  window.addEventListener('focus', onVisibilityOrFocus);
  window.addEventListener('online', onVisibilityOrFocus);
  document.addEventListener('visibilitychange', onVisibilityOrFocus);

  // Admin orders poll every 30s; public storefront checks lightweight cache-version every 2m (0 Appwrite reads if unchanged)
  const intervalMs = handlers.onOrdersChanged ? 30_000 : 120_000;
  const timerId = window.setInterval(() => {
    void checkRemoteVersionAndSync(false);
  }, intervalMs);

  return () => {
    disposed = true;
    window.clearInterval(timerId);
    window.removeEventListener('focus', onVisibilityOrFocus);
    window.removeEventListener('online', onVisibilityOrFocus);
    window.removeEventListener('newtech:catalog-invalidated', onSameTabInvalidation);
    document.removeEventListener('visibilitychange', onVisibilityOrFocus);
    if (bc) {
      try {
        bc.close();
      } catch {
        // ignore
      }
    }
  };
}

export async function resolveAppwriteSession(): Promise<{
  user: { uid: string; email: string; name: string; emailVerified: boolean } | null;
  adminSession: AppwriteAdminSession | null;
  profile: CustomerProfile | null;
}> {
  await hydrateAppwriteRuntimeConfig();

  let acc: Awaited<ReturnType<typeof appwriteAccount.get>>;
  try {
    acc = await appwriteAccount.get();
  } catch {
    return { user: null, adminSession: null, profile: null };
  }

  const uid = acc.$id;
  const emailLower = (acc.email || '').toLowerCase();
  const emailVerified = Boolean(acc.emailVerification);
  const name = acc.name || '';

  let adminSession: AppwriteAdminSession | null = null;

  try {
    const adminDoc = await appwriteDatabases.getDocument(
      getDbId(),
      APPWRITE_COLLECTIONS.adminUsers,
      toSafeAppwriteId(uid),
    );
    const rec = deserializeAdminUserFromAppwrite(adminDoc as unknown as Record<string, unknown>);
    if (rec.active) {
      adminSession = {
        role: rec.role,
        username: rec.username,
        email: rec.email || emailLower,
        uid,
        via: 'credentials',
      };
    }
  } catch {
    if (emailLower) {
      try {
        const byEmail = await appwriteDatabases.listDocuments(getDbId(), APPWRITE_COLLECTIONS.adminUsers, [
          Query.equal('email', emailLower),
          Query.limit(1),
        ]);
        const foundDoc = byEmail.documents[0] as unknown as Record<string, unknown> | undefined;
        if (foundDoc) {
          const rec = deserializeAdminUserFromAppwrite(foundDoc);
          if (rec.active) {
            adminSession = {
              role: rec.role,
              username: rec.username,
              email: rec.email || emailLower,
              uid,
              via: 'credentials',
            };
          }
        }
      } catch {
        // Ignore query failure
      }
    }
  }

  if (!adminSession) {
    await appwriteAccount.deleteSession('current').catch(() => {});
    return { user: null, adminSession: null, profile: null };
  }

  return {
    user: { uid, email: emailLower, name, emailVerified },
    adminSession,
    profile: null,
  };
}

async function clearStaleAppwriteSession(): Promise<void> {
  try {
    const current = await appwriteAccount.get();
    if (current?.$id) {
      await appwriteAccount.deleteSession('current');
    }
  } catch {
    // No active session or session already invalid
  }
}

function isSessionConflictError(err: unknown): boolean {
  const type =
    typeof err === 'object' && err !== null && 'type' in err
      ? String((err as { type?: unknown }).type || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return type === 'user_session_already_exists' || /session is active/i.test(msg);
}

export async function loginAppwriteAdminCredentials(
  username: string,
  password: string,
): Promise<AppwriteAdminSession> {
  await hydrateAppwriteRuntimeConfig();
  if (!APPWRITE_CONFIG.projectId) {
    throw new Error('لم يتم العثور على معرّف مشروع Appwrite في إعدادات التشغيل.');
  }

  const email = usernameToAppwriteAdminEmail(username);
  if (!email || !password) {
    throw new Error('أدخل البريد الإلكتروني أو اسم المستخدم وكلمة المرور');
  }

  clearCachedAppwriteJWT();
  await clearStaleAppwriteSession();

  try {
    await appwriteAccount.createEmailPasswordSession(email, password);
  } catch (err) {
    if (isSessionConflictError(err)) {
      await appwriteAccount.deleteSession('current').catch(() => {});
      await appwriteAccount.deleteSessions().catch(() => {});
      await appwriteAccount.createEmailPasswordSession(email, password);
    } else {
      throw err;
    }
  }

  const resolved = await resolveAppwriteSession();
  if (!resolved.adminSession) {
    await appwriteAccount.deleteSession('current').catch(() => {});
    throw new Error(
      'تم التحقق من الحساب، لكن هذا الحساب غير مفعّل أو غير مصرح له بصلاحيات الإدارة في Appwrite.',
    );
  }
  return resolved.adminSession;
}

const APPWRITE_JWT_CACHE_TTL_MS = 10 * 60 * 1000; // 10m (Appwrite JWT expires at 15m)
let cachedAppwriteJwt: { token: string; expiresAt: number } | null = null;
let inFlightJwtPromise: Promise<string> | null = null;

export function clearCachedAppwriteJWT(): void {
  cachedAppwriteJwt = null;
  inFlightJwtPromise = null;
}

export async function logoutAppwriteSession(): Promise<void> {
  clearCachedAppwriteJWT();
  await appwriteAccount.deleteSession('current').catch(() => {});
}

export async function createAppwriteJWT(forceRefresh = false): Promise<string> {
  const now = Date.now();
  if (!forceRefresh && cachedAppwriteJwt && cachedAppwriteJwt.expiresAt > now) {
    return cachedAppwriteJwt.token;
  }
  if (!forceRefresh && inFlightJwtPromise) {
    return inFlightJwtPromise;
  }
  inFlightJwtPromise = (async () => {
    try {
      const jwt = await appwriteAccount.createJWT();
      if (!jwt?.jwt) {
        throw new Error('لم يُرجِع Appwrite رمز تحقق صالح (JWT)');
      }
      cachedAppwriteJwt = {
        token: jwt.jwt,
        expiresAt: Date.now() + APPWRITE_JWT_CACHE_TTL_MS,
      };
      return jwt.jwt;
    } catch (err) {
      cachedAppwriteJwt = null;
      throw err;
    } finally {
      inFlightJwtPromise = null;
    }
  })();
  return inFlightJwtPromise;
}

async function upsertDoc(
  collectionId: string,
  docId: string,
  data: Record<string, unknown>,
  permissions?: string[],
): Promise<void> {
  const safeId = toSafeAppwriteId(docId);
  try {
    await appwriteDatabases.updateDocument(getDbId(), collectionId, safeId, data, permissions);
  } catch {
    await appwriteDatabases.createDocument(getDbId(), collectionId, safeId, data, permissions);
  }
}

export async function saveAppwriteSettings(
  settings: StoreSettings,
  options: { broadcast?: boolean } = {},
): Promise<void> {
  const payload = serializeSettingsForAppwrite(settings);
  await upsertDoc(APPWRITE_COLLECTIONS.settings, 'main', payload);
  if (options.broadcast !== false) {
    broadcastSyncTopic('settings', { invalidated: true, reason: 'settings-updated' });
  }
}

export async function upsertAppwriteProduct(
  product: Product,
  isNew = false,
  options: { broadcast?: boolean } = {},
): Promise<void> {
  const safeId = toCaseSafeAppwriteId(product.id || product.sku, 'prod');
  await upsertDoc(APPWRITE_COLLECTIONS.products, safeId, serializeProductForAppwrite(product));
  if (options.broadcast !== false) {
    broadcastSyncTopic('products', {
      invalidated: true,
      reason: isNew ? 'product-added' : 'product-updated',
    });
  }
}

export async function deleteAppwriteProduct(
  id: string,
  options: { broadcast?: boolean } = {},
): Promise<void> {
  await appwriteDatabases.deleteDocument(getDbId(), APPWRITE_COLLECTIONS.products, toCaseSafeAppwriteId(id, 'prod'));
  if (options.broadcast !== false) {
    broadcastSyncTopic('products', { invalidated: true, reason: 'product-deleted' });
  }
}

export async function updateAppwriteProductsOrder(
  orderedProducts: Product[],
  previousOrderMap?: Map<string, number | undefined>,
  options: { broadcast?: boolean } = {},
): Promise<number> {
  await hydrateAppwriteRuntimeConfig();
  const toUpdate: Array<{ product: Product; nextOrder: number }> = [];
  orderedProducts.forEach((product, idx) => {
    const prevOrder = previousOrderMap
      ? previousOrderMap.get(product.id || product.sku)
      : product.sortOrder;
    if (typeof prevOrder !== 'number' || !Number.isFinite(prevOrder) || Math.round(prevOrder) !== idx) {
      toUpdate.push({ product: { ...product, sortOrder: idx }, nextOrder: idx });
    }
  });

  if (toUpdate.length === 0) return 0;

  const updateOne = async (item: { product: Product; nextOrder: number }) => {
    const safeId = toCaseSafeAppwriteId(item.product.id || item.product.sku, 'prod');
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await appwriteDatabases.updateDocument(
          getDbId(),
          APPWRITE_COLLECTIONS.products,
          safeId,
          { sortOrder: item.nextOrder },
        );
        return;
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? Number((err as { code?: unknown }).code)
            : 0;
        if (code === 429 && attempt < 2) {
          await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
          continue;
        }
        if (code === 404) {
          await upsertDoc(
            APPWRITE_COLLECTIONS.products,
            safeId,
            serializeProductForAppwrite(item.product),
          );
          return;
        }
        throw err;
      }
    }
  };

  const BATCH_SIZE = 5;
  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const batch = toUpdate.slice(i, i + BATCH_SIZE);
    await Promise.all(batch.map(updateOne));
  }

  if (options.broadcast !== false) {
    broadcastSyncTopic('products', { invalidated: true, reason: 'products-reordered' });
  }
  return toUpdate.length;
}

export async function upsertAppwriteCategory(
  category: Category,
  options: { broadcast?: boolean } = {},
): Promise<void> {
  const safeId = toCaseSafeAppwriteId(category.id || category.key, 'cat');
  await upsertDoc(APPWRITE_COLLECTIONS.categories, safeId, serializeCategoryForAppwrite(category));
  if (options.broadcast !== false) {
    broadcastSyncTopic('categories', { invalidated: true, reason: 'category-updated' });
  }
}

export async function deleteAppwriteCategory(
  id: string,
  options: { broadcast?: boolean } = {},
): Promise<void> {
  await appwriteDatabases.deleteDocument(getDbId(), APPWRITE_COLLECTIONS.categories, toCaseSafeAppwriteId(id, 'cat'));
  if (options.broadcast !== false) {
    broadcastSyncTopic('categories', { invalidated: true, reason: 'category-deleted' });
  }
}

export async function placeAppwriteOrder(order: Order): Promise<void> {
  const docId = toSafeAppwriteId(order.orderNo);
  const ownerUid = typeof order.customerUid === 'string' ? order.customerUid.trim() : '';
  const docPermissions = ownerUid
    ? [
        Permission.read(Role.user(ownerUid)),
        Permission.read(Role.team('admins')),
        Permission.update(Role.team('admins')),
        Permission.delete(Role.team('admins')),
      ]
    : [
        Permission.read(Role.team('admins')),
        Permission.update(Role.team('admins')),
        Permission.delete(Role.team('admins')),
      ];

  await upsertDoc(
    APPWRITE_COLLECTIONS.orders,
    docId,
    serializeOrderForAppwrite({ ...order, customerUid: ownerUid }),
    docPermissions,
  );

  const tracking: OrderTrackingInfo = {
    orderNo: order.orderNo,
    status: order.status,
    itemsCount: order.itemsCount,
    subtotal: order.subtotal,
    delivery: order.delivery,
    total: order.total,
    deliveryLabel: order.deliveryLabel,
    deliveryDays: order.deliveryDays,
    paymentLabel: order.paymentLabel,
    paymentVerified: order.paymentVerified,
    itemsSummary: order.items.map((it) => ({ name: it.name, qty: it.qty, price: it.price })),
    placedAt: order.placedAt,
    updatedAt: new Date().toISOString(),
  };

  await upsertDoc(
    APPWRITE_COLLECTIONS.orderTracking,
    docId,
    serializeTrackingForAppwrite(tracking),
    docPermissions,
  );
  broadcastSyncTopic('orders');
}

export async function trackAppwriteOrder(orderNo: string): Promise<OrderTrackingInfo | null> {
  try {
    const doc = await appwriteDatabases.getDocument(
      getDbId(),
      APPWRITE_COLLECTIONS.orderTracking,
      toSafeAppwriteId(orderNo.toUpperCase()),
    );
    return deserializeTrackingFromAppwrite(doc as unknown as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function updateAppwriteOrder(orderId: string, patch: Partial<Order>): Promise<void> {
  const safeId = toSafeAppwriteId(orderId);
  const updatedAt = new Date().toISOString();
  const payload: Record<string, unknown> = { updatedAt };
  if (patch.status) payload.status = patch.status;
  if (typeof patch.paymentVerified === 'boolean') payload.paymentVerified = patch.paymentVerified;

  await appwriteDatabases.updateDocument(getDbId(), APPWRITE_COLLECTIONS.orders, safeId, payload);
  await appwriteDatabases.updateDocument(getDbId(), APPWRITE_COLLECTIONS.orderTracking, safeId, payload).catch(() => {});
  broadcastSyncTopic('orders');
}

export async function deleteAppwriteOrder(orderNo: string): Promise<void> {
  const safeId = toSafeAppwriteId(orderNo.toUpperCase());
  await appwriteDatabases.deleteDocument(getDbId(), APPWRITE_COLLECTIONS.orderTracking, safeId).catch(() => {});
  await appwriteDatabases.deleteDocument(getDbId(), APPWRITE_COLLECTIONS.orders, safeId);
  broadcastSyncTopic('orders');
}

export async function fetchAppwriteAdminOverview(): Promise<{
  orders: Order[];
  managers: ManagerRecord[];
  credentialManagers: AdminUserRecord[];
}> {
  const [orderDocs, mgrDocs, adminDocs] = await Promise.all([
    listAllDocuments(APPWRITE_COLLECTIONS.orders, [Query.orderDesc('placedAt')]),
    listAllDocuments(APPWRITE_COLLECTIONS.managerEmails),
    listAllDocuments(APPWRITE_COLLECTIONS.adminUsers),
  ]);
  return {
    orders: orderDocs.map(deserializeOrderFromAppwrite),
    managers: mgrDocs.map(deserializeManagerEmailFromAppwrite),
    credentialManagers: adminDocs
      .map(deserializeAdminUserFromAppwrite)
      .filter((u) => u.role === 'manager')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
  };
}

export async function fetchAppwriteOrdersOnly(): Promise<Order[]> {
  const orderDocs = await listAllDocuments(APPWRITE_COLLECTIONS.orders, [Query.orderDesc('placedAt')]);
  return orderDocs.map(deserializeOrderFromAppwrite);
}

export async function fetchAppwriteCustomerOrders(uid: string): Promise<Order[]> {
  const safeUid = String(uid || '').trim();
  if (!safeUid) return [];
  const docs = await listAllDocuments(APPWRITE_COLLECTIONS.orders, [
    Query.equal('customerUid', safeUid),
    Query.orderDesc('placedAt'),
  ]);
  return docs
    .map(deserializeOrderFromAppwrite)
    .filter((o) => String(o.customerUid || '').trim() === safeUid);
}

export async function saveAppwriteCustomerProfile(
  uid: string,
  profile: CustomerProfile,
): Promise<void> {
  const safeId = toSafeAppwriteId(uid);
  await upsertDoc(
    APPWRITE_COLLECTIONS.users,
    safeId,
    serializeUserProfileForAppwrite({ ...profile, uid }),
    [
      Permission.read(Role.user(uid)),
      Permission.update(Role.user(uid)),
      Permission.read(Role.team('admins')),
    ],
  );
}

export async function toggleAppwriteCredentialManager(uid: string, active: boolean): Promise<void> {
  await appwriteDatabases.updateDocument(getDbId(), APPWRITE_COLLECTIONS.adminUsers, toSafeAppwriteId(uid), {
    active,
    updatedAt: new Date().toISOString(),
  });
}

export async function removeAppwriteCredentialManager(uid: string): Promise<void> {
  await appwriteDatabases.deleteDocument(getDbId(), APPWRITE_COLLECTIONS.adminUsers, toSafeAppwriteId(uid));
}

export { ID };
