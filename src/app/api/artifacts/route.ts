import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

const IS_PG = Boolean(process.env.DATABASE_URL?.startsWith('postgres'));

export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const url = new URL(req.url);
  const q = url.searchParams.get('q') ?? '';
  const conversationId = url.searchParams.get('conversationId') ?? '';
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 30), 1), 60);
  const titleFilter = (IS_PG ? { contains: q, mode: 'insensitive' } : { contains: q }) as Prisma.StringFilter;

  const artifacts = await prisma.artifact.findMany({
    where: {
      userId: guard.user.id,
      isTemplate: false,
      ...(conversationId ? { conversationId } : {}),
      ...(q ? { title: titleFilter } : {}),
    },
    orderBy: { updatedAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { versions: { orderBy: { version: 'desc' }, take: 1, select: { version: true, createdAt: true } } },
  });
  const hasMore = artifacts.length > limit;
  const page = hasMore ? artifacts.slice(0, limit) : artifacts;
  return Response.json({ artifacts: page, nextCursor: hasMore ? page[page.length - 1].id : null });
}

const createSchema = z.object({
  title: z.string().min(1).max(120),
  type: z.enum(['html', 'react', 'markdown', 'svg', 'code', 'mermaid']),
  content: z.string().min(1).max(400_000),
  description: z.string().max(1000).optional().nullable(),
  conversationId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
});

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
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid body' }, { status: 400 });

  const artifact = await prisma.artifact.create({
    data: {
      userId: guard.user.id,
      title: parsed.data.title.trim(),
      type: parsed.data.type,
      description: parsed.data.description?.trim() || null,
      conversationId: parsed.data.conversationId ?? null,
      projectId: parsed.data.projectId ?? null,
      currentVersion: 1,
      versions: { create: { version: 1, title: parsed.data.title.trim(), content: parsed.data.content, note: 'Created' } },
    },
  });
  return Response.json({ artifact }, { status: 201 });
}
