import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const PUBLIC_IMAGES_DIR = path.resolve(ROOT_DIR, 'public', 'store-images');
const DIST_IMAGES_DIR = path.resolve(ROOT_DIR, 'dist', 'store-images');
const DIST_STORE_IMAGES_DIR = path.resolve(ROOT_DIR, 'dist-store', 'store-images');
const MANIFEST_PATH = path.resolve(ROOT_DIR, 'shared', 'verifiedLocalMedia.json');
const OFFICIAL_BUCKET_ID = '6b0cb04e002b79f27ad9';
const LOCAL_STORE_DB_PATH = path.resolve(ROOT_DIR, 'data', 'store-db.json');

interface VerifiedEntry {
  fileName: string;
  mime: string;
  bytes: number;
  sha256: string;
  v: string;
}

interface VerifiedManifest {
  bucketId: string;
  generatedAt: string;
  stats: {
    activeAppwriteRefs: number;
    verifiedMatched: number;
    unmatchedOrRejected: number;
    orphanLocalFiles: number;
    duplicateStems: number;
    totalVerifiedBytes: number;
  };
  rejected: Array<{ fileId: string; reason: string }>;
  files: Record<string, VerifiedEntry>;
}

const EXT_TO_MIME: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
};

function detectMimeByMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF: GIF87a or GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return 'image/gif';
  }
  // AVIF: ....ftypavif / ftypavis
  const ftyp = buf.subarray(4, 12).toString('ascii');
  if (ftyp === 'ftypavif' || ftyp === 'ftypavis') {
    return 'image/avif';
  }
  return null;
}

function extractFileRef(raw: unknown): { bucketId: string; fileId: string } | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  const m = s.match(/\/storage\/buckets\/([^/?#]+)\/files\/([^/?#]+)\/(?:view|download|preview)/i);
  if (!m) return null;
  return {
    bucketId: decodeURIComponent(m[1]),
    fileId: decodeURIComponent(m[2]),
  };
}

function collectActiveRefs(catalog: {
  products?: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>;
  settings?: Record<string, unknown>;
}): Array<{ bucketId: string; fileId: string }> {
  const seen = new Map<string, { bucketId: string; fileId: string }>();
  const add = (val: unknown) => {
    const ref = extractFileRef(val);
    if (ref && !seen.has(`${ref.bucketId}:${ref.fileId}`)) {
      seen.set(`${ref.bucketId}:${ref.fileId}`, ref);
    }
  };
  for (const p of catalog.products || []) {
    add(p.image);
    if (Array.isArray(p.images)) {
      for (const im of p.images) add(im);
    }
  }
  for (const c of catalog.categories || []) {
    add(c.iconImage);
  }
  const s = catalog.settings || {};
  add(s.logo);
  add(s.heroImage);
  if (Array.isArray(s.promoOffers)) {
    for (const o of s.promoOffers) {
      if (o && typeof o === 'object') add((o as Record<string, unknown>).mediaUrl);
    }
  }
  if (s.newYearOffer && typeof s.newYearOffer === 'object') {
    add((s.newYearOffer as Record<string, unknown>).bannerImage);
  }
  return Array.from(seen.values());
}

async function loadActiveCatalog() {
  try {
    const r = await fetch('http://127.0.0.1:3000/api/store/public');
    if (r.ok) {
      return (await r.json()) as {
        products?: Array<Record<string, unknown>>;
        categories?: Array<Record<string, unknown>>;
        settings?: Record<string, unknown>;
      };
    }
  } catch {
    // Fallback to local snapshot file if server not reachable
  }
  const raw = fs.readFileSync(LOCAL_STORE_DB_PATH, 'utf8');
  return JSON.parse(raw) as {
    products?: Array<Record<string, unknown>>;
    categories?: Array<Record<string, unknown>>;
    settings?: Record<string, unknown>;
  };
}

function checkDistDirectory(manifest: VerifiedManifest, dir: string, label: string): { ok: boolean; checked: number; missing: number; hashMismatch: number } {
  if (!fs.existsSync(dir)) {
    console.log(`[check-dist] ${label} not present, skipping.`);
    return { ok: true, checked: 0, missing: 0, hashMismatch: 0 };
  }
  let checked = 0;
  let missing = 0;
  let hashMismatch = 0;
  for (const [fileId, entry] of Object.entries(manifest.files)) {
    const full = path.join(dir, entry.fileName);
    if (!fs.existsSync(full)) {
      console.error(`[check-dist] MISSING in ${label}: ${entry.fileName} (fileId=${fileId})`);
      missing += 1;
      continue;
    }
    const buf = fs.readFileSync(full);
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (sha !== entry.sha256) {
      console.error(`[check-dist] HASH MISMATCH in ${label}: ${entry.fileName} (fileId=${fileId})`);
      hashMismatch += 1;
      continue;
    }
    checked += 1;
  }
  const ok = missing === 0 && hashMismatch === 0;
  console.log(`[check-dist] ${label}: checked=${checked} missing=${missing} hashMismatch=${hashMismatch} ok=${ok}`);
  return { ok, checked, missing, hashMismatch };
}

async function main() {
  const checkDistOnly = process.argv.includes('--check-dist');
  if (checkDistOnly) {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as VerifiedManifest;
    const r1 = checkDistDirectory(manifest, DIST_IMAGES_DIR, 'dist/store-images');
    const r2 = checkDistDirectory(manifest, DIST_STORE_IMAGES_DIR, 'dist-store/store-images');
    if (!r1.ok || !r2.ok) process.exit(1);
    return;
  }

  const catalog = await loadActiveCatalog();
  const refs = collectActiveRefs(catalog);

  // Index local files by exact filename stem; reject duplicate stems!
  const localFiles = fs.existsSync(PUBLIC_IMAGES_DIR) ? fs.readdirSync(PUBLIC_IMAGES_DIR) : [];
  const stemMap = new Map<string, string[]>();
  for (const fileName of localFiles) {
    const ext = path.extname(fileName).toLowerCase();
    if (!EXT_TO_MIME[ext]) continue;
    const stem = fileName.slice(0, fileName.length - ext.length);
    const arr = stemMap.get(stem) || [];
    arr.push(fileName);
    stemMap.set(stem, arr);
  }

  const duplicateStems = Array.from(stemMap.values()).filter((arr) => arr.length > 1).length;
  const usedFiles = new Set<string>();
  const verified: Record<string, VerifiedEntry> = {};
  const rejected: Array<{ fileId: string; reason: string }> = [];
  let totalVerifiedBytes = 0;

  for (const ref of refs) {
    if (ref.bucketId !== OFFICIAL_BUCKET_ID) {
      rejected.push({ fileId: ref.fileId, reason: `unexpected-bucket:${ref.bucketId}` });
      continue;
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(ref.fileId) || /^ntbak_/i.test(ref.fileId)) {
      rejected.push({ fileId: ref.fileId, reason: 'invalid-or-reserved-fileId' });
      continue;
    }
    const candidates = stemMap.get(ref.fileId) || [];
    if (candidates.length === 0) {
      rejected.push({ fileId: ref.fileId, reason: 'no-exact-local-file' });
      continue;
    }
    if (candidates.length > 1) {
      rejected.push({ fileId: ref.fileId, reason: `duplicate-local-stems:${candidates.join(',')}` });
      continue;
    }
    const fileName = candidates[0];
    const ext = path.extname(fileName).toLowerCase();
    const expectedMime = EXT_TO_MIME[ext];
    const fullPath = path.join(PUBLIC_IMAGES_DIR, fileName);
    const buf = fs.readFileSync(fullPath);
    if (buf.length === 0) {
      rejected.push({ fileId: ref.fileId, reason: 'zero-byte-file' });
      continue;
    }
    const detectedMime = detectMimeByMagicBytes(buf);
    if (!detectedMime || detectedMime !== expectedMime) {
      rejected.push({
        fileId: ref.fileId,
        reason: `magic-byte-mismatch:expected=${expectedMime},detected=${detectedMime || 'unknown'}`,
      });
      continue;
    }
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    verified[ref.fileId] = {
      fileName,
      mime: detectedMime,
      bytes: buf.length,
      sha256,
      v: sha256.slice(0, 10),
    };
    usedFiles.add(fileName);
    totalVerifiedBytes += buf.length;
  }

  const orphanLocalFiles = localFiles.filter((f) => {
    const ext = path.extname(f).toLowerCase();
    return Boolean(EXT_TO_MIME[ext]) && !usedFiles.has(f);
  }).length;

  const manifest: VerifiedManifest = {
    bucketId: OFFICIAL_BUCKET_ID,
    generatedAt: new Date().toISOString(),
    stats: {
      activeAppwriteRefs: refs.length,
      verifiedMatched: Object.keys(verified).length,
      unmatchedOrRejected: rejected.length,
      orphanLocalFiles,
      duplicateStems,
      totalVerifiedBytes,
    },
    rejected,
    files: verified,
  };

  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest.stats, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
