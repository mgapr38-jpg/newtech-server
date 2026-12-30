import { Account, Client, Databases, ID, Permission, Role, Storage } from 'appwrite';
import verifiedLocalMedia from '../../shared/verifiedLocalMedia.json';
import {
  APPWRITE_COLLECTIONS,
  extractAppwriteFileRef,
  usernameToAppwriteAdminEmail,
} from '../../shared/appwriteSchema';

const env = (import.meta as { env?: Record<string, string | undefined> }).env || {};

export const APPWRITE_CONFIG: {
  endpoint: string;
  projectId: string;
  databaseId: string;
  mediaBucketId: string;
} = {
  endpoint: (env.VITE_APPWRITE_ENDPOINT || 'https://fra.cloud.appwrite.io/v1').trim(),
  projectId: (env.VITE_APPWRITE_PROJECT_ID || '6b0c9f530016e1a1b5c7').trim(),
  databaseId: (env.VITE_APPWRITE_DATABASE_ID || 'new_tech_db').trim(),
  mediaBucketId: (env.VITE_APPWRITE_MEDIA_BUCKET_ID || 'store_media').trim(),
};

export const IS_APPWRITE_CONFIGURED = true;

export const DATA_PROVIDER = 'appwrite' as const;

export { APPWRITE_COLLECTIONS };

export const appwriteClient = new Client().setEndpoint(APPWRITE_CONFIG.endpoint);
if (APPWRITE_CONFIG.projectId) {
  appwriteClient.setProject(APPWRITE_CONFIG.projectId);
}

export const appwriteAccount = new Account(appwriteClient);
export const appwriteDatabases = new Databases(appwriteClient);
export const appwriteStorage = new Storage(appwriteClient);

let runtimeHydratePromise: Promise<void> | null = null;
let runtimeHydrated = false;

export async function hydrateAppwriteRuntimeConfig(): Promise<void> {
  if (runtimeHydrated && APPWRITE_CONFIG.projectId) return;
  if (typeof window === 'undefined' || !IS_APPWRITE_CONFIGURED) return;
  if (runtimeHydratePromise) return runtimeHydratePromise;
  runtimeHydratePromise = (async () => {
    try {
      const resp = await fetch('/api/appwrite/health', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        endpoint?: string;
        projectId?: string;
        targetDatabaseId?: string;
        resolvedMediaBucketId?: string;
        databaseExists?: boolean;
        databasesFound?: Array<{ id: string }>;
        bucketsFound?: Array<{ id: string }>;
      };
      if (data.endpoint && data.endpoint.trim()) {
        APPWRITE_CONFIG.endpoint = data.endpoint.trim();
        appwriteClient.setEndpoint(APPWRITE_CONFIG.endpoint);
      }
      if (data.projectId && data.projectId.trim()) {
        APPWRITE_CONFIG.projectId = data.projectId.trim();
        appwriteClient.setProject(APPWRITE_CONFIG.projectId);
      }
      if (data.targetDatabaseId) {
        APPWRITE_CONFIG.databaseId = data.targetDatabaseId;
      } else if (data.databasesFound?.[0]?.id) {
        APPWRITE_CONFIG.databaseId = data.databasesFound[0].id;
      }
      if (data.resolvedMediaBucketId) {
        APPWRITE_CONFIG.mediaBucketId = data.resolvedMediaBucketId;
      } else if (data.bucketsFound?.[0]?.id) {
        APPWRITE_CONFIG.mediaBucketId = data.bucketsFound[0].id;
      }
      if (APPWRITE_CONFIG.projectId) {
        runtimeHydrated = true;
      }
    } catch {
      // Keep build-time / default values when offline or static hosting
    } finally {
      runtimeHydratePromise = null;
    }
  })();
  return runtimeHydratePromise;
}

export { usernameToAppwriteAdminEmail };

export function isAppwriteBandwidthOrQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? Number((error as { code?: unknown }).code)
      : 0;
  const msg = error instanceof Error ? error.message : String(error);
  return code === 402 || /bandwidth limit|billing cycle|budget cap|budget limit|budget_limit_exceeded|plan limit|quota/i.test(msg);
}

export function formatAppwriteErrorForUser(error: unknown, fallback = 'حدث خطأ أثناء الاتصال بخدمة Appwrite'): string {
  if (!error) return fallback;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? Number((error as { code?: unknown }).code)
      : 0;
  const type =
    typeof error === 'object' && error !== null && 'type' in error
      ? String((error as { type?: unknown }).type || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);

  if (isAppwriteBandwidthOrQuotaError(error)) {
    return 'تم تجاوز حد استهلاك البيانات الشهري (Bandwidth) في Appwrite Cloud حاليًا — يعمل المتجر من النسخة المحفوظة مؤقتًا';
  }
  if (type === 'user_session_already_exists' || /session is active/i.test(msg)) {
    return 'توجد جلسة تسجيل دخول نشطة حاليًا، يرجى إعادة المحاولة مرة أخرى';
  }
  if (type === 'user_invalid_credentials' || (code === 401 && /invalid credentials/i.test(msg))) {
    return 'البريد الإلكتروني أو اسم المستخدم أو كلمة المرور غير صحيحة';
  }
  if (type === 'user_not_found') {
    return 'لم يتم العثور على حساب إدارة مطابق لهذه البيانات في Appwrite';
  }
  if (type === 'user_blocked') {
    return 'هذا الحساب موقوف حاليًا، يرجى التواصل مع مالك المتجر';
  }
  if (code === 401) {
    return 'تعذّر التحقق من بيانات الدخول في Appwrite (تأكد من البريد الإلكتروني وكلمة المرور)';
  }
  if (code === 403 || type === 'user_unauthorized') {
    return 'ليس لديك صلاحية تنفيذ هذا الإجراء في Appwrite (تحقق من صلاحيات الإدارة)';
  }
  if (type === 'project_not_found' || /project.*not found/i.test(msg)) {
    return 'معرّف مشروع Appwrite غير مضبوط بشكل صحيح';
  }
  if (type === 'general_argument_invalid') {
    return 'بيانات غير صالحة — تأكد من البريد الإلكتروني وأن كلمة المرور 8 أحرف على الأقل';
  }
  if (code === 409 || type === 'user_already_exists' || type === 'document_already_exists') {
    return 'هذا السجل أو الحساب موجود بالفعل';
  }
  if (code === 429 || type === 'general_rate_limit_exceeded') {
    return 'تم إرسال طلبات كثيرة في وقت قصير، يرجى الانتظار قليلاً ثم المحاولة مجددًا';
  }
  if (/failed to fetch|networkerror|network request failed/i.test(msg)) {
    return 'تعذّر الاتصال بخادم Appwrite Cloud، تحقق من اتصال الإنترنت';
  }
  return msg || fallback;
}

export async function uploadFileToAppwriteStorage(
  file: File,
  folder = 'products',
): Promise<{ url: string; fileId: string }> {
  if (!IS_APPWRITE_CONFIGURED) {
    throw new Error('لم يتم ضبط إعدادات Appwrite Storage بعد');
  }
  await hydrateAppwriteRuntimeConfig();
  const safePrefix = folder.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 14) || 'media';
  const fileId = `${safePrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`.slice(0, 36);
  const created = await appwriteStorage.createFile({
    bucketId: APPWRITE_CONFIG.mediaBucketId,
    fileId: fileId || ID.unique(),
    file,
    permissions: [
      Permission.read(Role.any()),
      Permission.update(Role.team('admins')),
      Permission.delete(Role.team('admins')),
    ],
  });
  const viewUrl = appwriteStorage.getFileView({
    bucketId: APPWRITE_CONFIG.mediaBucketId,
    fileId: created.$id,
  });
  return { url: viewUrl, fileId: created.$id };
}

/**
 * Returns the direct Appwrite Storage file view URL (getFileView).
 * Appwrite Image Transformations (/preview, width, height, quality, gravity, output)
 * are strictly disabled across the entire app to prevent paid transformation usage.
 * Any legacy /preview URL is automatically normalized to /view without modifying Storage.
 */
export function getAppwriteFileViewUrl(rawUrl: string): string {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  const ref = extractAppwriteFileRef(input);
  if (!ref) return input;
  try {
    return appwriteStorage.getFileView({
      bucketId: ref.bucketId,
      fileId: ref.fileId,
    });
  } catch {
    return input;
  }
}

let localMediaMapCache: Record<string, string> | null = null;
let localMediaMapPromise: Promise<Record<string, string>> | null = null;

async function fetchLocalMediaMapOnce(): Promise<Record<string, string>> {
  if (localMediaMapCache) return localMediaMapCache;
  if (localMediaMapPromise) return localMediaMapPromise;
  localMediaMapPromise = (async () => {
    try {
      const resp = await fetch('/api/store/local-media-map', { cache: 'default' });
      if (!resp.ok) return {};
      const data = (await resp.json()) as { map?: Record<string, string> };
      localMediaMapCache = data && data.map && typeof data.map === 'object' ? data.map : {};
      return localMediaMapCache;
    } catch {
      return {};
    } finally {
      localMediaMapPromise = null;
    }
  })();
  return localMediaMapPromise;
}

const verifiedMediaMap = new Map<string, string>(
  Object.entries((verifiedLocalMedia as { files?: Record<string, { v?: string }> }).files || {})
    .filter(([, entry]) => entry && typeof entry.v === 'string' && entry.v.length > 0)
    .map(([fileId, entry]) => [fileId, String(entry.v)]),
);
const VERIFIED_MEDIA_BUCKET_ID = String(
  (verifiedLocalMedia as { bucketId?: string }).bucketId || APPWRITE_CONFIG.mediaBucketId || '',
).trim();
const MEDIA_FILE_ID_SAFE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

/**
 * Read-only display resolver: maps official-bucket Appwrite URLs to our safe local proxy:
 * - Verified local WebP/JPEG files include `?v=<sha256_10>` (safe long-term immutable caching).
 * - Unverified files proxy to Appwrite with revalidation (NO immutable).
 * - Stored Appwrite DB URLs are NEVER modified, and setting VITE_ENABLE_OPTIMIZED_MEDIA_PROXY=false restores direct URLs instantly.
 */
export function resolveOptimizedMediaUrl(rawUrl: string): string {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  if (import.meta.env.VITE_ENABLE_OPTIMIZED_MEDIA_PROXY === 'false') {
    return getAppwriteFileViewUrl(input);
  }
  const ref = extractAppwriteFileRef(input);
  if (!ref) return input;
  if (
    ref.bucketId !== VERIFIED_MEDIA_BUCKET_ID ||
    !MEDIA_FILE_ID_SAFE_RE.test(ref.fileId) ||
    /^ntbak_/i.test(ref.fileId)
  ) {
    return getAppwriteFileViewUrl(input);
  }
  const verifiedHash = verifiedMediaMap.get(ref.fileId);
  if (verifiedHash) {
    return `/api/store/media/${encodeURIComponent(ref.bucketId)}/${encodeURIComponent(ref.fileId)}?v=${encodeURIComponent(verifiedHash)}`;
  }
  return `/api/store/media/${encodeURIComponent(ref.bucketId)}/${encodeURIComponent(ref.fileId)}`;
}

export async function resolveLocalMediaFallback(rawUrl: string): Promise<string | null> {
  const input = String(rawUrl || '').trim();
  if (!input) return null;
  const ref = extractAppwriteFileRef(input);
  if (!ref) return null;
  const map = await fetchLocalMediaMapOnce();
  return map[ref.fileId] || null;
}

export { ID, extractAppwriteFileRef };
