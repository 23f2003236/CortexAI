import { prisma } from '@/lib/db';
import { requireUser, sameOrigin, sha256 } from '@/lib/auth';
import { z } from 'zod';

/** Clone a publicly shared conversation into the signed-in user's workspace. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = z.object({ token: z.string().min(8).max(200) }).safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid share token' }, { status: 400 });

  const share = await prisma.conversationShare.findUnique({
    where: { tokenHash: sha256(parsed.data.token) },
    include: {
      conversation: {
        include: {
          messages: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            include: {
              searchQuery: true,
              sources: { orderBy: { rank: 'asc' } },
            },
          },
        },
      },
    },
  });

  if (!share || share.revokedAt) {
    return Response.json({ error: 'Shared conversation not found or revoked' }, { status: 404 });
  }

  const src = share.conversation;
  const cloned = await prisma.conversation.create({
    data: {
      userId: guard.user.id,
      title: `${src.title} (Copy)`.slice(0, 120),
      model: src.model,
      effort: src.effort,
    },
  });

  const base = Date.now() - src.messages.length;
  for (const [i, m] of src.messages.entries()) {
    const createdMsg = await prisma.conversationMessage.create({
      data: {
        conversationId: cloned.id,
        role: m.role,
        content: m.content,
        thinking: m.thinking,
        model: m.model,
        effort: m.effort,
        stopped: m.stopped,
        error: m.error,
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
  }

  return Response.json({ conversationId: cloned.id }, { status: 201 });
}
