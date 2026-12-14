import { prisma } from '@/lib/db';
import { requireUser, sameOrigin, appOrigin } from '@/lib/auth';
import { sha256 } from '@/lib/auth';
import { randomBytes } from 'node:crypto';

/** Create or replace the unlisted share link for an artifact (opt-in only). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await prisma.artifact.findFirst({ where: { id, userId: guard.user.id, isTemplate: false } });
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  const token = randomBytes(24).toString('base64url');
  await prisma.shareToken.create({
    data: { tokenHash: sha256(token), artifactId: id, createdBy: guard.user.id },
  });

  const origin = appOrigin(req);
  if (!origin) {
    return Response.json(
      { error: 'Public links are not configured. Set CORTEX_PUBLIC_URL (or CORTEX_ALLOWED_HOSTS) on the server.' },
      { status: 500 },
    );
  }
  return Response.json({ shareUrl: `${origin}/s/${token}` }, { status: 201 });
}

/** Revoke all active share links for the artifact. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await prisma.artifact.findFirst({ where: { id, userId: guard.user.id } });
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  const result = await prisma.shareToken.updateMany({ where: { artifactId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  return Response.json({ ok: true, revoked: result.count });
}
