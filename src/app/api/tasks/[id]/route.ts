import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { AUTO_MODEL, getModel } from '@/lib/providers/registry';
import { computeNextRunAt, parseTimeOfDay } from '@/lib/scheduler';
import { z } from 'zod';

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  prompt: z.string().trim().min(1).max(8000).optional(),
  model: z.string().max(120).nullable().optional(),
  effort: z.enum(['low', 'medium', 'high']).nullable().optional(),
  webSearch: z.boolean().optional(),
  frequency: z.enum(['once', 'daily', 'weekly']).optional(),
  timeOfDay: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
  enabled: z.boolean().optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const existing = await prisma.scheduledTask.findFirst({ where: { id, userId: guard.user.id } });
  if (!existing) return Response.json({ error: 'Scheduled task not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid update' }, { status: 400 });

  const d = parsed.data;
  const nextFreq = d.frequency ?? existing.frequency;
  const nextTime = d.timeOfDay ? parseTimeOfDay(d.timeOfDay).normalized : existing.timeOfDay;
  const scheduleChanged = Boolean(d.frequency || d.timeOfDay || (d.enabled === true && !existing.enabled));

  const task = await prisma.scheduledTask.update({
    where: { id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.prompt !== undefined ? { prompt: d.prompt } : {}),
      ...(d.model !== undefined
        ? { model: d.model === null || d.model === AUTO_MODEL ? AUTO_MODEL : getModel(d.model).id }
        : {}),
      ...(d.effort !== undefined ? { effort: d.effort } : {}),
      ...(d.webSearch !== undefined ? { webSearch: d.webSearch } : {}),
      ...(d.frequency !== undefined ? { frequency: d.frequency } : {}),
      ...(d.timeOfDay !== undefined ? { timeOfDay: nextTime } : {}),
      ...(d.enabled !== undefined ? { enabled: d.enabled } : {}),
      ...(scheduleChanged ? { nextRunAt: computeNextRunAt(nextFreq, nextTime) } : {}),
    },
  });

  return Response.json({ task });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const existing = await prisma.scheduledTask.findFirst({ where: { id, userId: guard.user.id }, select: { id: true } });
  if (!existing) return Response.json({ error: 'Scheduled task not found' }, { status: 404 });

  await prisma.scheduledTask.delete({ where: { id } });
  return Response.json({ ok: true });
}
