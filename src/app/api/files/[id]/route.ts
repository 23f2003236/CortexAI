import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { verifyFileToken, resolvePath } from '@/lib/storage';
import { createReadStream, statSync } from 'node:fs';

/**
 * Private file serving. Access requires EITHER the owning user's session OR
 * a valid short-lived signed token (HMAC). No public access by default.
 * GET /api/files/<attachmentId>?variant=thumb|original&token=<signed>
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

  const path = variant === 'thumb' && attachment.thumbnailPath ? attachment.thumbnailPath : attachment.storagePath;
  let abs: string;
  try {
    abs = resolvePath(path);
  } catch {
    return new Response('Invalid path', { status: 400 });
  }

  let stat;
  try {
    stat = statSync(abs);
  } catch {
    return new Response('File missing', { status: 404 });
  }

  const mime = variant === 'thumb' ? 'image/webp' : attachment.mimeType;
  const stream = createReadStream(abs) as unknown as ReadableStream;
  return new Response(stream, {
    headers: {
      'Content-Type': mime,
      'Content-Length': String(stat.size),
      'Cache-Control': 'private, max-age=3600',
      'Content-Disposition': `inline; filename="${encodeURIComponent(attachment.fileName)}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
