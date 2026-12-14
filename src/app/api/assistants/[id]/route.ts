import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

async function findAssistant(userId: string, id: string) {
  return prisma.assistant.findFirst({ where: { id, OR: [{ userId }, { isPublic: true }] } });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;
  const assistant = await findAssistant(guard.user.id, id);
  if (!assistant) return Response.json({ error: 'Assistant not found' }, { status: 404 });
  return Response.json({
    assistant: { ...assistant, own: assistant.userId === guard.user.id, starters: assistant.starters ? JSON.parse(assistant.starters) : [] },
  });
}

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(400).nullable().optional(),
  emoji: z.string().max(8).optional(),
  model: z.string().max(120).nullable().optional(),
  effort: z.string().max(20).nullable().optional(),
  systemPrompt: z.string().min(1).max(20_000).optional(),
  webSearch: z.boolean().optional(),
  starters: z.array(z.string().max(500)).max(6).optional(),
  isPublic: z.boolean().optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const assistant = await prisma.assistant.findFirst({ where: { id, userId: guard.user.id } });
  if (!assistant) return Response.json({ error: 'Assistant not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid body' }, { status: 400 });
  const data = parsed.data;

  const updated = await prisma.assistant.update({
    where: { id },
    data: {
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
      ...(data.emoji ? { emoji: data.emoji } : {}),
      ...(data.model !== undefined ? { model: data.model || null } : {}),
      ...(data.effort !== undefined ? { effort: data.effort || null } : {}),
      ...(data.systemPrompt ? { systemPrompt: data.systemPrompt } : {}),
      ...(data.webSearch !== undefined ? { webSearch: data.webSearch } : {}),
      ...(data.starters !== undefined ? { starters: data.starters.length ? JSON.stringify(data.starters.filter((s) => s.trim())) : null } : {}),
      ...(data.isPublic !== undefined ? { isPublic: data.isPublic } : {}),
    },
  });
  return Response.json({ assistant: updated });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const assistant = await prisma.assistant.findFirst({ where: { id, userId: guard.user.id } });
  if (!assistant) return Response.json({ error: 'Assistant not found' }, { status: 404 });
  await prisma.assistant.delete({ where: { id } });
  return Response.json({ ok: true });
}
