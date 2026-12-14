import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { prisma } from './db';

/**
 * Unified storage adapter supporting three backends automatically:
 *   1. Vercel Blob (when BLOB_READ_WRITE_TOKEN is configured)
 *   2. PostgreSQL / DB StoredBlob fallback (on read-only Vercel serverless when Blob token is absent)
 *   3. Local disk under .data/uploads/<userId>/... (local dev & Docker/VPS)
 */

const BASE_DIR = process.env.CORTEX_STORAGE_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), '.data', 'uploads');
const STORAGE_ROOT = path.resolve(/*turbopackIgnore: true*/ BASE_DIR);

function isDbRef(p: string): boolean {
  return p.startsWith('db://');
}

function isRemoteUrl(p: string): boolean {
  return /^https?:\/\//i.test(p);
}

function isBlobStoreEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function isDbBlobFallbackEnabled(): boolean {
  return !isBlobStoreEnabled() && (process.env.VERCEL === '1' || process.env.CORTEX_STORAGE_MODE === 'db');
}

function isInsideStorage(resolved: string): boolean {
  const rel = path.relative(STORAGE_ROOT, resolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function sanitizeFileName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_').trim();
  return (base || 'file').slice(0, 180);
}

export async function saveBuffer(
  userId: string,
  buf: Buffer,
  fileName: string,
  mimeType = 'application/octet-stream',
): Promise<{ storagePath: string; relPath: string }> {
  const id = crypto.randomUUID();
  const safeName = sanitizeFileName(fileName);
  const ext = path.extname(safeName).toLowerCase().slice(0, 12) || '';

  if (isBlobStoreEnabled()) {
    const { put } = await import('@vercel/blob');
    const pathname = `uploads/${userId}/${id}${ext}`;
    const preferredAccess = process.env.BLOB_ACCESS === 'public' ? 'public' : 'private';
    try {
      const res = await put(pathname, buf, { access: preferredAccess, contentType: mimeType, addRandomSuffix: true });
      return { storagePath: res.url, relPath: res.pathname };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (preferredAccess === 'private' && /public/i.test(msg)) {
        const res = await put(pathname, buf, { access: 'public', contentType: mimeType, addRandomSuffix: true });
        return { storagePath: res.url, relPath: res.pathname };
      }
      throw err;
    }
  }

  if (isDbBlobFallbackEnabled()) {
    const row = await prisma.storedBlob.create({
      data: { userId, mimeType, data: new Uint8Array(buf) },
      select: { id: true },
    });
    return { storagePath: `db://${row.id}`, relPath: `db://${row.id}` };
  }

  const dir = path.join(/*turbopackIgnore: true*/ BASE_DIR, userId);
  await mkdir(dir, { recursive: true });
  const fileNameOnDisk = `${id}${ext}`;
  const abs = path.join(/*turbopackIgnore: true*/ dir, fileNameOnDisk);
  await writeFile(abs, buf);
  return { storagePath: abs, relPath: path.join(userId, fileNameOnDisk) };
}

export function resolvePath(storagePath: string): string {
  if (isDbRef(storagePath) || isRemoteUrl(storagePath)) return storagePath;
  const abs = path.isAbsolute(storagePath) ? storagePath : path.join(/*turbopackIgnore: true*/ STORAGE_ROOT, storagePath);
  const resolved = path.resolve(/*turbopackIgnore: true*/ abs);
  if (!isInsideStorage(resolved)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

export async function readStoredFile(storagePath: string): Promise<Buffer> {
  if (isDbRef(storagePath)) {
    const row = await prisma.storedBlob.findUnique({ where: { id: storagePath.slice(5) }, select: { data: true } });
    if (!row) throw new Error('File not found in database storage');
    return Buffer.from(row.data);
  }

  if (isRemoteUrl(storagePath)) {
    if (isBlobStoreEnabled()) {
      try {
        const { get } = await import('@vercel/blob');
        const res = await get(storagePath, { access: 'private' });
        if (res && res.statusCode === 200 && res.stream) {
          return Buffer.from(await new Response(res.stream).arrayBuffer());
        }
      } catch {
        // Store might be configured as public; fall through to direct fetch
      }
    }
    const r = await fetch(storagePath, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`Remote file fetch failed (${r.status})`);
    return Buffer.from(await r.arrayBuffer());
  }

  return readFile(resolvePath(storagePath));
}

export async function deleteStoredFile(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    if (isDbRef(storagePath)) {
      await prisma.storedBlob.deleteMany({ where: { id: storagePath.slice(5) } });
      return;
    }
    if (isRemoteUrl(storagePath)) {
      if (isBlobStoreEnabled()) {
        const { del } = await import('@vercel/blob');
        await del(storagePath);
      }
      return;
    }
    const p = resolvePath(storagePath);
    if (existsSync(p)) await unlink(p);
  } catch {
    // best-effort cleanup
  }
}

// ---------- thumbnails (sharp) ----------

export async function generateThumbnailFromBuffer(
  userId: string,
  buf: Buffer,
  fileName: string,
  mime: string,
): Promise<{ thumbnailPath: string | null; width?: number; height?: number }> {
  if (!mime.startsWith('image/') && !/\.(png|jpe?g|webp|gif)$/i.test(fileName)) return { thumbnailPath: null };
  try {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(buf).metadata();
    const thumbBuf = await sharp(buf)
      .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    const saved = await saveBuffer(userId, thumbBuf, `${sanitizeFileName(fileName)}.thumb.webp`, 'image/webp');
    return { thumbnailPath: saved.storagePath, width: meta.width, height: meta.height };
  } catch {
    return { thumbnailPath: null };
  }
}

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
let warnedMissingSecret = false;

function secretKey(): string {
  const secret = process.env.CORTEX_SECRET?.trim();
  if (secret) {
    if (secret.length < 16) throw new Error('CORTEX_SECRET must be at least 16 characters');
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    const seed = `${process.env.DATABASE_URL ?? ''}|${process.env.NVIDIA_API_KEY ?? ''}|${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? ''}`;
    if (seed.replace(/\|/g, '').length > 8) {
      if (!warnedMissingSecret) {
        warnedMissingSecret = true;
        console.warn('[storage] CORTEX_SECRET not set; using deployment-derived key. Set CORTEX_SECRET (16+ chars) in production.');
      }
      return crypto.createHash('sha256').update(seed).digest('hex');
    }
    throw new Error('CORTEX_SECRET is required in production');
  }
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
