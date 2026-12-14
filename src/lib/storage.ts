import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Local development storage adapter (object-storage-style layout).
 * Files live under .data/uploads/<userId>/<fileId>.<ext>; binaries never go
 * into database rows. Swap this module for S3/GCS in production — the rest of
 * the app only depends on these functions.
 */

const BASE_DIR = process.env.CORTEX_STORAGE_DIR || path.join(process.cwd(), '.data', 'uploads');
const STORAGE_ROOT = path.resolve(BASE_DIR);

function isInsideStorage(resolved: string): boolean {
  const rel = path.relative(STORAGE_ROOT, resolved);
  // `..` or an absolute path means it escaped the root; a sibling such as
  // `.data/uploads-evil` yields `../uploads-evil`, so it is rejected too.
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim();
  return (base || 'file').slice(0, 180);
}

export async function saveBuffer(userId: string, buf: Buffer, fileName: string): Promise<{ storagePath: string; relPath: string }> {
  const id = crypto.randomUUID();
  const ext = path.extname(sanitizeFileName(fileName)).toLowerCase().slice(0, 12) || '';
  const dir = path.join(BASE_DIR, userId);
  await mkdir(dir, { recursive: true });
  const fileNameOnDisk = `${id}${ext}`;
  const abs = path.join(dir, fileNameOnDisk);
  await writeFile(abs, buf);
  return { storagePath: abs, relPath: path.join(userId, fileNameOnDisk) };
}

export function resolvePath(storagePath: string): string {
  const abs = path.isAbsolute(storagePath) ? storagePath : path.join(STORAGE_ROOT, storagePath);
  // prevent traversal outside the storage root
  const resolved = path.resolve(abs);
  if (!isInsideStorage(resolved)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

export async function readStoredFile(storagePath: string): Promise<Buffer> {
  return readFile(resolvePath(storagePath));
}

export function storedFileStream(storagePath: string): ReturnType<typeof createReadStream> {
  return createReadStream(resolvePath(storagePath));
}

export async function deleteStoredFile(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    const p = resolvePath(storagePath);
    if (existsSync(p)) await unlink(p);
  } catch {
    // best-effort; orphaned files are cleaned by the retention job
  }
}

// ---------- thumbnails (sharp) ----------

export async function generateThumbnail(absPath: string, mime: string): Promise<{ thumbnailPath: string | null; width?: number; height?: number }> {
  if (!mime.startsWith('image/') && !/\.(png|jpe?g|webp|gif)$/i.test(absPath)) return { thumbnailPath: null };
  try {
    const sharp = (await import('sharp')).default;
    const outName = `${absPath}.thumb.webp`;
    const meta = await sharp(absPath).metadata();
    await sharp(absPath)
      .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(outName);
    return { thumbnailPath: outName, width: meta.width, height: meta.height };
  } catch {
    return { thumbnailPath: null };
  }
}

// ---------- HMAC signing for private file access ----------

let devSecret: string | null = null;

function secretKey(): string {
  const secret = process.env.CORTEX_SECRET;
  if (secret) {
    if (secret.length < 16) throw new Error('CORTEX_SECRET must be at least 16 characters');
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    // A hardcoded fallback would let anyone forge file-access tokens.
    throw new Error('CORTEX_SECRET is required in production');
  }
  // Development-only random secret: never the same across processes/deploys.
  devSecret ??= crypto.randomBytes(32).toString('hex');
  return devSecret;
}

export function signFileToken(fileId: string, userId: string, expiresMs: number): string {
  const exp = Math.floor(expiresMs / 1000);
  const payload = `${fileId}.${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', secretKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyFileToken(token: string): { fileId: string; userId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [fileId, userId, exp, sig] = parts;
  const expected = crypto.createHmac('sha256', secretKey()).update(`${fileId}.${userId}.${exp}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(exp) * 1000 < Date.now()) return null;
  return { fileId, userId };
}
