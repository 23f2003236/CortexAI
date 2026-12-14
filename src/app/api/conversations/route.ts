import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { z } from 'zod';

const IS_PG = Boolean(process.env.DATABASE_URL?.startsWith('postgres'));

// GET /api/conversations — paginated list with filters
// query params: filter=all|pinned|archived, q=search, cursor, limit, projectId
export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const url = new URL(req.url);
  const filter = url.searchParams.get('filter') ?? 'all';
  const q = url.searchParams.get('q') ?? '';
  const projectId = url.searchParams.get('projectId') ?? undefined;
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 30), 1), 60);

  const where: Record<string, unknown> = { userId: guard.user.id };
  if (filter === 'pinned') { where.pinned = true; where.archived = false; }
  else if (filter === 'archived') where.archived = true;
  else if (filter === 'all') where.archived = false;
  if (projectId) where.projectId = projectId;
  if (q) where.title = (IS_PG ? { contains: q, mode: 'insensitive' } : { contains: q }) as Prisma.StringFilter;

  const conversations = await prisma.conversation.findMany({
    where,
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true, title: true, pinned: true, archived: true, model: true, effort: true,
      projectId: true, createdAt: true, updatedAt: true,
      _count: { select: { messages: true } },
    },
  });

  const hasMore = conversations.length > limit;
  const page = hasMore ? conversations.slice(0, limit) : conversations;
  return Response.json({
    conversations: page,
    nextCursor: hasMore ? page[page.length - 1].id : null,
  });
}

const createSchema = z.object({
  title: z.string().max(120).optional(),
  projectId: z.string().optional().nullable(),
  model: z.string().max(120).optional(),
  effort: z.string().max(20).optional(),
  assistantId: z.string().optional().nullable(),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const rl = rateLimit(`conv-create:${guard.user.id}`, 40, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Slow down — too many new conversations.' }, { status: 429 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = createSchema.safeParse(body ?? {});
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  if (parsed.data.projectId) {
    const project = await prisma.project.findFirst({ where: { id: parsed.data.projectId, userId: guard.user.id } });
    if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });
  }
  if (parsed.data.assistantId) {
    const assistant = await prisma.assistant.findFirst({
      where: { id: parsed.data.assistantId, OR: [{ userId: guard.user.id }, { isPublic: true }] },
    });
    if (!assistant) return Response.json({ error: 'Assistant not found' }, { status: 404 });
  }

  const conversation = await prisma.conversation.create({
    data: {
      userId: guard.user.id,
      title: parsed.data.title ?? 'New conversation',
      projectId: parsed.data.projectId ?? null,
      model: parsed.data.model ?? null,
      effort: parsed.data.effort ?? null,
      assistantId: parsed.data.assistantId ?? null,
    },
  });
  return Response.json({ conversation }, { status: 201 });
}
