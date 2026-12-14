import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const memories = await prisma.memory.findMany({ where: { userId: guard.user.id }, orderBy: { updatedAt: 'desc' } });
  return Response.json({ memories });
}

const createSchema = z.object({ content: z.string().min(2).max(500) });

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
  if (!parsed.success) return Response.json({ error: 'Memory must be 2-500 characters' }, { status: 400 });

  const memory = await prisma.memory.create({ data: { userId: guard.user.id, content: parsed.data.content.trim() } });
  return Response.json({ memory }, { status: 201 });
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const result = await prisma.memory.deleteMany({ where: { userId: guard.user.id } });
  return Response.json({ ok: true, deleted: result.count });
}
