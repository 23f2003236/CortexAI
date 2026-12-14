import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { deleteStoredFile } from '@/lib/storage';
import { z } from 'zod';

async function owned(userId: string, conversationId: string) {
  return prisma.conversation.findFirst({ where: { id: conversationId, userId } });
}

// GET conversation with messages (cursor-paginated, newest last)
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await owned(guard.user.id, id);
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const url = new URL(req.url);
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 60), 1), 100);

  const messages = await prisma.conversationMessage.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'desc' },
    take: limit,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      attachments: { select: { id: true, fileName: true, kind: true, mimeType: true, thumbnailPath: true, size: true, status: true } },
      sources: true,
      searchQuery: true,
      feedback: { select: { value: true } },
    },
  });

  const project = conversation.projectId
    ? await prisma.project.findFirst({ where: { id: conversation.projectId, userId: guard.user.id }, select: { id: true, name: true, instructions: true } })
    : null;

  const nextCursor = messages.length === limit ? messages[messages.length - 1].id : null;

  return Response.json({
    conversation,
    project,
    messages: messages.reverse(),
    nextCursor,
  });
}

const patchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  model: z.string().max(120).nullable().optional(),
  effort: z.string().max(20).nullable().optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await owned(guard.user.id, id);
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const updated = await prisma.conversation.update({
    where: { id },
    data: parsed.data,
  });
  return Response.json({ conversation: updated });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await owned(guard.user.id, id);
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  // clean up attachment files before cascading
  const atts = await prisma.attachment.findMany({
    where: { conversationId: id, userId: guard.user.id },
    select: { storagePath: true, thumbnailPath: true },
  });
  for (const a of atts) {
    await deleteStoredFile(a.storagePath);
    await deleteStoredFile(a.thumbnailPath);
  }

  // detach artifacts owned by this user before cascading
  await prisma.artifact.updateMany({ where: { conversationId: id, userId: guard.user.id }, data: { conversationId: null } });
  await prisma.conversation.delete({ where: { id } });
  return Response.json({ ok: true });
}
