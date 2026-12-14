import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const projects = await prisma.project.findMany({
    where: { userId: guard.user.id, archived: false },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { conversations: true, files: true } } },
  });
  return Response.json({ projects });
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional().nullable(),
  icon: z.string().max(40).optional(),
  instructions: z.string().max(8000).optional().nullable(),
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

  const project = await prisma.project.create({
    data: {
      userId: guard.user.id,
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      icon: parsed.data.icon || 'folder',
      instructions: parsed.data.instructions?.trim() || null,
    },
  });
  return Response.json({ project }, { status: 201 });
}
