import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { AUTO_MODEL, getModel } from '@/lib/providers/registry';
import { computeNextRunAt, ensureSchedulerStarted, parseTimeOfDay, tickDueTasks } from '@/lib/scheduler';
import { z } from 'zod';

export const maxDuration = 60;

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(8000),
  model: z.string().max(120).nullable().optional(),
  effort: z.enum(['low', 'medium', 'high']).nullable().optional(),
  webSearch: z.boolean().optional(),
  frequency: z.enum(['once', 'daily', 'weekly']).default('daily'),
  timeOfDay: z.string().regex(/^\d{1,2}:\d{2}$/).default('08:00'),
  enabled: z.boolean().optional(),
});

export async function GET(req: Request) {
  ensureSchedulerStarted();
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  // On serverless Vercel, opportunistically tick any due task for this user when visiting /tasks.
  if (process.env.VERCEL === '1') {
    const dueCount = await prisma.scheduledTask.count({
      where: { userId: guard.user.id, enabled: true, nextRunAt: { lte: new Date() } },
    });
    if (dueCount > 0) {
      await tickDueTasks().catch(() => {});
    }
  }

  const tasks = await prisma.scheduledTask.findMany({
    where: { userId: guard.user.id },
    orderBy: [{ enabled: 'desc' }, { nextRunAt: 'asc' }],
  });
  return Response.json({ tasks });
}

export async function POST(req: Request) {
  ensureSchedulerStarted();
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const count = await prisma.scheduledTask.count({ where: { userId: guard.user.id } });
  if (count >= 40) return Response.json({ error: 'Maximum of 40 scheduled tasks reached' }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid task' }, { status: 400 });

  const d = parsed.data;
  const normalizedTime = parseTimeOfDay(d.timeOfDay).normalized;
  const resolvedModel = d.model === null || d.model === undefined ? AUTO_MODEL : d.model === AUTO_MODEL ? AUTO_MODEL : getModel(d.model).id;

  const task = await prisma.scheduledTask.create({
    data: {
      userId: guard.user.id,
      name: d.name,
      prompt: d.prompt,
      model: resolvedModel,
      effort: d.effort ?? 'medium',
      webSearch: d.webSearch ?? false,
      frequency: d.frequency,
      timeOfDay: normalizedTime,
      enabled: d.enabled ?? true,
      nextRunAt: computeNextRunAt(d.frequency, normalizedTime),
    },
  });

  return Response.json({ task }, { status: 201 });
}
