export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function validateImageFile(file: File): void {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    throw new Error('ملف الصورة فارغ أو غير صالح');
  }
  const mime = String(file.type || '').toLowerCase().trim();
  const extMatch = String(file.name || '')
    .toLowerCase()
    .match(/\.(jpg|jpeg|png|webp|gif)$/);
  if (mime && !ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    throw new Error('نوع الصورة غير مدعوم — يُسمح فقط بـ PNG وJPG وWEBP وGIF');
  }
  if (!mime && !extMatch) {
    throw new Error('امتداد الصورة غير مدعوم — يُسمح فقط بـ PNG وJPG وWEBP وGIF');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('حجم الصورة يتجاوز الحد المسموح (15 ميجابايت)');
  }
}

export async function readImageFileAsDataUrl(
  file: File,
  maxWidth = 1200,
  quality = 0.84,
): Promise<string> {
  validateImageFile(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
        reject(new Error('ملف الصورة غير صالح'));
        return;
      }

      if (file.type === 'image/gif' && file.size <= 2 * 1024 * 1024) {
        resolve(dataUrl);
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('تعذّر فك تشفير الصورة — تأكد أن الملف سليم'));
      img.onload = () => {
        try {
          const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
          const targetW = Math.max(1, Math.round(img.width * ratio));
          const targetH = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);

          // Prefer compact WebP (supports transparency & respects quality), fallback to JPEG/PNG
          let out = canvas.toDataURL('image/webp', quality);
          if (!out.startsWith('data:image/webp')) {
            const fallbackMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            out = canvas.toDataURL(fallbackMime, quality);
            if (out.startsWith('data:image/png') && out.length > 350_000) {
              ctx.globalCompositeOperation = 'destination-over';
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, targetW, targetH);
              out = canvas.toDataURL('image/jpeg', quality);
            }
          }
          if (out.length < dataUrl.length || dataUrl.length > 1_000_000) {
            resolve(out);
          } else {
            resolve(dataUrl);
          }
        } catch {
          resolve(dataUrl);
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function sanitizeExternalUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}
