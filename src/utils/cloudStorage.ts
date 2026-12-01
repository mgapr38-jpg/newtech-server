import { uploadFileToAppwriteStorage } from '../lib/appwrite';
import { readImageFileAsDataUrl } from './imageUpload';

export type CloudStorageStatus = 'available' | 'unknown' | 'bucket-missing';

let cachedStorageStatus: CloudStorageStatus = 'available';

export async function checkCloudStorageAvailability(_force = false): Promise<CloudStorageStatus> {
  cachedStorageStatus = 'available';
  return cachedStorageStatus;
}

export interface CloudMediaUploadResult {
  url: string;
  mediaType: 'image' | 'video';
  source: 'appwrite-storage' | 'inline' | 'server-fallback';
  warning?: string;
}

export async function uploadImageForCloudStore(
  file: File,
  folder: string,
  options?: { maxWidth?: number; quality?: number },
): Promise<CloudMediaUploadResult> {
  const maxWidth = options?.maxWidth ?? 1100;
  const quality = options?.quality ?? 0.82;

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const uploaded = await uploadFileToAppwriteStorage(file, folder);
      return { url: uploaded.url, mediaType: 'image', source: 'appwrite-storage' };
    } catch {
      // Fallback to compressed inline if Appwrite storage is unreachable
    }
  }

  let dataUrl = await readImageFileAsDataUrl(file, maxWidth, quality);
  if (dataUrl.length > 430_000) {
    dataUrl = await readImageFileAsDataUrl(file, Math.min(820, maxWidth), 0.68);
  }
  return {
    url: dataUrl,
    mediaType: 'image',
    source: 'inline',
  };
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
