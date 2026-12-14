import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import type { Prisma } from '@prisma/client';

const IS_PG = /^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL ?? '');

function textContains(q: string): Prisma.StringFilter {
  return (IS_PG ? { contains: q, mode: 'insensitive' } : { contains: q }) as Prisma.StringFilter;
}

/**
 * Universal search (Ctrl/Cmd+K). Searches conversation titles, message
 * contents, projects and artifacts — always scoped to the requesting user.
 */
export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 120);
  if (q.length < 2) return Response.json({ conversations: [], messages: [], projects: [], artifacts: [] });

  const filter = textContains(q);
  const [conversations, messages, projects, artifacts] = await Promise.all([
    prisma.conversation.findMany({
      where: { userId: guard.user.id, archived: false, title: filter },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: { id: true, title: true, updatedAt: true, pinned: true },
    }),
    prisma.conversationMessage.findMany({
      where: { conversation: { userId: guard.user.id, archived: false }, content: filter },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, conversationId: true, role: true, content: true, createdAt: true, conversation: { select: { title: true } } },
    }),
    prisma.project.findMany({
      where: { userId: guard.user.id, archived: false, OR: [{ name: filter }, { description: filter }] },
      orderBy: { updatedAt: 'desc' },
      take: 6,
      select: { id: true, name: true, description: true, icon: true, updatedAt: true },
    }),
    prisma.artifact.findMany({
      where: { userId: guard.user.id, isTemplate: false, title: filter },
      orderBy: { updatedAt: 'desc' },
      take: 6,
      select: { id: true, title: true, type: true, updatedAt: true },
    }),
  ]);

  const snip = (s: string) => {
    const i = s.toLowerCase().indexOf(q.toLowerCase());
    const start = Math.max(0, i - 40);
    return (start > 0 ? '…' : '') + s.slice(start, start + 160).replace(/\s+/g, ' ') + (start + 160 < s.length ? '…' : '');
  };

  return Response.json({
    conversations,
    messages: messages.map((m) => ({ ...m, snippet: snip(m.content), content: undefined })),
    projects,
    artifacts,
  });
}
