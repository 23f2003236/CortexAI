import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

const patchSchema = z.object({ content: z.string().min(2).max(500) });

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
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Memory must be 2-500 characters' }, { status: 400 });

  const existing = await prisma.memory.findFirst({ where: { id, userId: guard.user.id } });
  if (!existing) return Response.json({ error: 'Memory not found' }, { status: 404 });

  const memory = await prisma.memory.update({ where: { id }, data: { content: parsed.data.content.trim() } });
  return Response.json({ memory });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const existing = await prisma.memory.findFirst({ where: { id, userId: guard.user.id } });
  if (!existing) return Response.json({ error: 'Memory not found' }, { status: 404 });

  await prisma.memory.delete({ where: { id } });
  return Response.json({ ok: true });
}
