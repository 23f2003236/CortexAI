import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { verifyFileToken, readStoredFile } from '@/lib/storage';

/**
 * Private file serving across local disk, Vercel Blob, and DB blob storage.
 * Access requires EITHER the owning user's session OR a valid short-lived
 * signed HMAC token.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const variant = url.searchParams.get('variant') ?? 'original';
  const token = url.searchParams.get('token');

  const attachment = await prisma.attachment.findUnique({ where: { id } });
  if (!attachment) return new Response('Not found', { status: 404 });

  let authorized = false;
  if (token) {
    const payload = verifyFileToken(token);
    if (payload && payload.fileId === attachment.id && payload.userId === attachment.userId) authorized = true;
  }
  if (!authorized) {
    const user = await getSessionUser();
    if (user && user.id === attachment.userId) authorized = true;
  }
  if (!authorized) return new Response('Forbidden', { status: 403 });

  const targetPath = variant === 'thumb' && attachment.thumbnailPath ? attachment.thumbnailPath : attachment.storagePath;
  let data: Buffer;
  try {
    data = await readStoredFile(targetPath);
  } catch {
    return new Response('File missing', { status: 404 });
  }

  const mime = variant === 'thumb' ? 'image/webp' : attachment.mimeType;
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': mime,
      'Content-Length': String(data.length),
      'Cache-Control': 'private, max-age=3600',
      'Content-Disposition': `inline; filename="${encodeURIComponent(attachment.fileName)}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
