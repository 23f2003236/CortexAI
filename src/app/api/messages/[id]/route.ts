import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

/** Message feedback (up/down). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = z.object({ value: z.enum(['up', 'down', 'none']) }).safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid value' }, { status: 400 });

  const message = await prisma.conversationMessage.findFirst({ where: { id, conversation: { userId: guard.user.id } } });
  if (!message) return Response.json({ error: 'Message not found' }, { status: 404 });

  if (parsed.data.value === 'none') {
    await prisma.feedback.deleteMany({ where: { messageId: id } });
    return Response.json({ ok: true, value: null });
  }

  const feedback = await prisma.feedback.upsert({
    where: { messageId: id },
    create: { messageId: id, userId: guard.user.id, value: parsed.data.value },
    update: { value: parsed.data.value },
  });
  return Response.json({ ok: true, value: feedback.value });
}

/** Edit a user message (with revision history) — truncates and returns new state. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = z.object({ content: z.string().min(1).max(60_000) }).safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid content' }, { status: 400 });

  const message = await prisma.conversationMessage.findFirst({ where: { id, conversation: { userId: guard.user.id }, role: 'user' } });
  if (!message) return Response.json({ error: 'Message not found' }, { status: 404 });

  const updated = await prisma.conversationMessage.update({ where: { id }, data: { content: parsed.data.content } });
  return Response.json({ message: updated });
}
