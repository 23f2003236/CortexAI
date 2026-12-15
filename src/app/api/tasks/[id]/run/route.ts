import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { executeScheduledTask } from '@/lib/scheduler';

export const maxDuration = 300;

/** Trigger an immediate execution of a scheduled task. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const task = await prisma.scheduledTask.findFirst({ where: { id, userId: guard.user.id }, select: { id: true } });
  if (!task) return Response.json({ error: 'Scheduled task not found' }, { status: 404 });

  const outcome = await executeScheduledTask(id, { manual: true });
  if (!outcome) {
    return Response.json({ error: 'Task is already running. Please wait a moment.' }, { status: 409 });
  }
  const updated = await prisma.scheduledTask.findUnique({ where: { id } });
  return Response.json({ ok: true, outcome, task: updated });
}
