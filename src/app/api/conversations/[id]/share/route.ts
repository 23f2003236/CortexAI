import { prisma } from '@/lib/db';
import { appOrigin, requireUser, sameOrigin, sha256 } from '@/lib/auth';
import { randomBytes } from 'node:crypto';

/** Inspect active public share status for a conversation. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: guard.user.id },
    select: { id: true },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const activeCount = await prisma.conversationShare.count({
    where: { conversationId: id, revokedAt: null },
  });
  return Response.json({ active: activeCount > 0, activeCount });
}

/** Create an unlisted read-only share link for a conversation. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: guard.user.id },
    include: { _count: { select: { messages: true } } },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });
  if (conversation._count.messages === 0) {
    return Response.json({ error: 'Cannot share an empty conversation' }, { status: 400 });
  }

  const origin = appOrigin(req);
  if (!origin) {
    return Response.json(
      { error: 'Public links are not configured. Set CORTEX_PUBLIC_URL (or CORTEX_ALLOWED_HOSTS) on the server.' },
      { status: 500 },
    );
  }

  const token = randomBytes(24).toString('base64url');
  await prisma.conversationShare.create({
    data: { tokenHash: sha256(token), conversationId: id, createdBy: guard.user.id },
  });

  return Response.json({ shareUrl: `${origin}/c/${token}` }, { status: 201 });
}

/** Revoke all active public share links for this conversation. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: guard.user.id },
    select: { id: true },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const result = await prisma.conversationShare.updateMany({
    where: { conversationId: id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return Response.json({ ok: true, revoked: result.count });
}
