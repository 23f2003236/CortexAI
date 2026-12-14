import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

/** Branch snapshots and conversation forking. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: guard.user.id },
    select: { id: true },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const branches = await prisma.conversationBranch.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, createdAt: true },
  });
  return Response.json({ branches });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = z
    .object({ messageId: z.string().optional(), name: z.string().max(120).optional() })
    .safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: guard.user.id },
    select: { id: true, title: true, model: true, effort: true, projectId: true, assistantId: true },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const allMessages = await prisma.conversationMessage.findMany({
    where: { conversationId: id },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      sources: { orderBy: { rank: 'asc' } },
      searchQuery: true,
      attachments: true,
    },
  });
  if (allMessages.length === 0) return Response.json({ error: 'This conversation has no messages to branch' }, { status: 400 });

  let cutoff = allMessages.length;
  if (parsed.data.messageId) {
    const index = allMessages.findIndex((m) => m.id === parsed.data.messageId);
    if (index === -1) return Response.json({ error: 'Message not found' }, { status: 404 });
    cutoff = index + 1;
  }
  const source = allMessages.slice(0, cutoff);

  const branchName = parsed.data.name?.trim() || `Branch of ${conversation.title}`.slice(0, 120);
  const snapshot = JSON.stringify({
    sourceConversationId: conversation.id,
    sourceTitle: conversation.title,
    cutoffMessageId: source[source.length - 1]?.id ?? null,
    messages: source.map((m) => ({
      role: m.role,
      content: m.content,
      thinking: m.thinking,
      model: m.model,
      effort: m.effort,
      createdAt: m.createdAt.toISOString(),
    })),
  });

  const branch = await prisma.conversationBranch.create({
    data: { conversationId: id, name: branchName, snapshot },
  });

  const forked = await prisma.conversation.create({
    data: {
      userId: guard.user.id,
      title: branchName,
      model: conversation.model,
      effort: conversation.effort,
      projectId: conversation.projectId,
      assistantId: conversation.assistantId,
    },
  });

  const base = Date.now() - source.length;
  for (const [i, m] of source.entries()) {
    const createdMsg = await prisma.conversationMessage.create({
      data: {
        conversationId: forked.id,
        role: m.role,
        content: m.content,
        thinking: m.thinking,
        model: m.model,
        effort: m.effort,
        stopped: m.stopped,
        error: m.error,
        meta: m.meta,
        createdAt: new Date(base + i),
      },
    });
    if (m.searchQuery) {
      await prisma.webSearchQuery.create({
        data: { messageId: createdMsg.id, query: m.searchQuery.query },
      });
    }
    if (m.sources.length > 0) {
      await prisma.webSearchSource.createMany({
        data: m.sources.map((s) => ({
          messageId: createdMsg.id,
          url: s.url,
          title: s.title,
          snippet: s.snippet,
          hostName: s.hostName,
          date: s.date,
          rank: s.rank,
        })),
      });
    }
    if (m.attachments.length > 0) {
      await prisma.attachment.createMany({
        data: m.attachments.map((a) => ({
          userId: guard.user.id,
          conversationId: forked.id,
          messageId: createdMsg.id,
          kind: a.kind,
          fileName: a.fileName,
          mimeType: a.mimeType,
          size: a.size,
          storagePath: a.storagePath,
          thumbnailPath: a.thumbnailPath,
          width: a.width,
          height: a.height,
          textContent: a.textContent,
          status: a.status,
          error: a.error,
        })),
      });
    }
  }

  await prisma.conversation.update({ where: { id: forked.id }, data: { updatedAt: new Date() } });

  return Response.json({ branchId: branch.id, conversationId: forked.id, title: forked.title });
}
