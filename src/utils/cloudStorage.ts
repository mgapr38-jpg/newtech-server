import { uploadFileToAppwriteStorage } from '../lib/appwrite';
import { readImageFileAsDataUrl, validateImageFile } from './imageUpload';

export type CloudStorageStatus = 'available' | 'unknown' | 'bucket-missing';

let cachedStorageStatus: CloudStorageStatus = 'available';

export async function checkCloudStorageAvailability(_force = false): Promise<CloudStorageStatus> {
  cachedStorageStatus = 'available';
  return cachedStorageStatus;
}

export interface CloudMediaUploadResult {
  url: string;
  fileId?: string;
  bucketId?: string;
  reused?: boolean;
  mediaType: 'image' | 'video';
  source: 'appwrite-storage' | 'inline' | 'server-fallback';
  warning?: string;
}

export async function uploadImageForCloudStore(
  file: File,
  folder: string,
  options?: {
    maxWidth?: number;
    quality?: number;
    productId?: string;
    authHeaderProvider?: (forceRefresh?: boolean) => Promise<string | null>;
    onStage?: (stage: 'preparing' | 'uploading' | 'done') => void;
  },
): Promise<CloudMediaUploadResult> {
  validateImageFile(file);

  const maxWidth = options?.maxWidth ?? 900;
  const quality = options?.quality ?? 0.78;
  options?.onStage?.('preparing');

  // Compress client-side once so upload stays fast & within 5MB server limit
  let compressedDataUrl = await readImageFileAsDataUrl(file, maxWidth, quality);
  if (compressedDataUrl.length > 1_800_000) {
    compressedDataUrl = await readImageFileAsDataUrl(file, Math.min(820, maxWidth), 0.7);
  }
  if (!compressedDataUrl || !compressedDataUrl.startsWith('data:image/')) {
    throw new Error('تعذّر تجهيز الصورة للرفع');
  }

  // Primary & only durable target: authenticated Server API -> Appwrite Storage
  if (options?.authHeaderProvider) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('لا يوجد اتصال بالإنترنت — تعذّر رفع الصورة إلى Appwrite Storage');
    }

    const doUploadRequest = async (forceRefresh: boolean) => {
      const authHeader = await options.authHeaderProvider!(forceRefresh);
      if (!authHeader) {
        throw new Error('انتهت جلسة التحقق — أعد تسجيل الدخول إلى لوحة التحكم ثم أعد رفع الصورة');
      }
      options?.onStage?.('uploading');
      return fetch('/api/admin/store-media', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify({
          dataUrl: compressedDataUrl,
          folder,
          ...(options.productId ? { productId: options.productId } : {}),
        }),
      }).catch((err) => {
        throw new Error(
          err instanceof Error && err.message
            ? `تعذّر الاتصال بخادم رفع الصور (Appwrite): ${err.message}`
            : 'تعذّر الاتصال بخادم رفع الصور (Appwrite)',
        );
      });
    };

    let resp = await doUploadRequest(false);
    if (resp.status === 401) {
      resp = await doUploadRequest(true);
    }

    const json = (await resp.json().catch(() => null)) as {
      url?: string;
      storageFileId?: string;
      bucketId?: string;
      reused?: boolean;
      error?: string;
      source?: string;
    } | null;
    if (resp.ok && json?.url && json.source === 'appwrite-storage') {
      options?.onStage?.('done');
      return {
        url: json.url,
        fileId: json.storageFileId,
        bucketId: json.bucketId,
        reused: Boolean(json.reused),
        mediaType: 'image',
        source: 'appwrite-storage',
      };
    }
    throw new Error(json?.error || `فشل رفع الصورة إلى Appwrite Storage (${resp.status})`);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      options?.onStage?.('uploading');
      const uploaded = await uploadFileToAppwriteStorage(file, folder);
      options?.onStage?.('done');
      return {
        url: uploaded.url,
        fileId: uploaded.fileId,
        mediaType: 'image',
        source: 'appwrite-storage',
      };
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message
          ? `تعذّر رفع الصورة إلى Appwrite Storage: ${err.message}`
          : 'تعذّر رفع الصورة إلى Appwrite Storage',
      );
    }
  }

  throw new Error('لا يوجد اتصال بالإنترنت لتنفيذ الرفع إلى Appwrite Storage');
}

export async function uploadVideoForCloudStore(
  file: File,
  folder: string,
  serverFallbackFn?: (dataUrl: string) => Promise<{ url: string; mediaType: 'image' | 'video' }>,
): Promise<CloudMediaUploadResult> {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('الحد الأقصى لحجم الفيديو المرفوع 15 ميجابايت — يمكنك أيضًا لصق رابط YouTube أو MP4');
  }

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const uploaded = await uploadFileToAppwriteStorage(file, folder);
      return { url: uploaded.url, mediaType: 'video', source: 'appwrite-storage' };
    } catch {
      // Fallback below
    }
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الفيديو'));
    reader.readAsDataURL(file);
  });

  if (rawDataUrl.length <= 420_000) {
    return {
      url: rawDataUrl,
      mediaType: 'video',
      source: 'inline',
    };
  }

  if (serverFallbackFn) {
    try {
      const res = await serverFallbackFn(rawDataUrl);
      return {
        url: res.url,
        mediaType: 'video',
        source: 'server-fallback',
      };
    } catch {
      // Static hosting fallback
    }
  }

  throw new Error('للفيديوهات الكبيرة، الصق رابط YouTube أو رابط MP4 مباشر.');
}
