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
  mediaType: 'image' | 'video';
  source: 'public-local' | 'appwrite-storage' | 'inline' | 'server-fallback';
  warning?: string;
}

export async function uploadImageForCloudStore(
  file: File,
  folder: string,
  options?: {
    maxWidth?: number;
    quality?: number;
    productId?: string;
    authHeaderProvider?: () => Promise<string | null>;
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

  // Primary: upload through authenticated Server API -> Appwrite Storage
  if (options?.authHeaderProvider) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('لا يوجد اتصال بالإنترنت — تعذّر رفع الصورة إلى الخادم');
    }
    const authHeader = await options.authHeaderProvider();
    if (!authHeader) {
      throw new Error('انتهت جلسة التحقق — أعد تسجيل الدخول إلى لوحة التحكم ثم أعد رفع الصورة');
    }

    options?.onStage?.('uploading');
    let endpointMissing = false;
    const resp = await fetch('/api/admin/store-media', {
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
          ? `تعذّر الاتصال بخادم رفع الصور: ${err.message}`
          : 'تعذّر الاتصال بخادم رفع الصور',
      );
    });

    const json = (await resp.json().catch(() => null)) as {
      url?: string;
      error?: string;
      source?: string;
    } | null;
    if (resp.ok && json?.url) {
      options?.onStage?.('done');
      return {
        url: json.url,
        mediaType: 'image',
        source: json.source === 'appwrite-storage' ? 'appwrite-storage' : 'public-local',
      };
    }
    if (resp.status === 404) {
      endpointMissing = true;
    }
    if (!endpointMissing) {
      throw new Error(json?.error || `فشل رفع الصورة على الخادم (${resp.status})`);
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      options?.onStage?.('uploading');
      const uploaded = await uploadFileToAppwriteStorage(file, folder);
      options?.onStage?.('done');
      return { url: uploaded.url, mediaType: 'image', source: 'appwrite-storage' };
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message
          ? `تعذّر رفع الصورة: ${err.message}`
          : 'تعذّر رفع الصورة إلى مساحة التخزين',
      );
    }
  }

  throw new Error('لا يوجد اتصال بالإنترنت لتنفيذ الرفع السحابي');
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
