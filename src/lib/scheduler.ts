import { prisma } from './db';
import { runEngine } from './chatEngine';
import { createArtifactFromParsed, parseArtifactTags } from './artifacts';
import { recordUsage } from './titles';

const SCHEDULER_KEY = '__cortexSchedulerState';

interface SchedulerState {
  started: boolean;
  running: Set<string>;
  timer?: NodeJS.Timeout;
}

function getState(): SchedulerState {
  const g = globalThis as unknown as Record<string, SchedulerState | undefined>;
  if (!g[SCHEDULER_KEY]) {
    g[SCHEDULER_KEY] = { started: false, running: new Set() };
  }
  return g[SCHEDULER_KEY]!;
}

/** Parse "HH:MM" into [hour, minute], falling back to 08:00. */
export function parseTimeOfDay(raw: string): { hour: number; minute: number; normalized: string } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  const hour = m ? Math.min(23, Math.max(0, Number(m[1]))) : 8;
  const minute = m ? Math.min(59, Math.max(0, Number(m[2]))) : 0;
  return {
    hour,
    minute,
    normalized: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/** Compute the next run timestamp strictly after `from`. */
export function computeNextRunAt(frequency: string, timeOfDay: string, from = new Date()): Date {
  const { hour, minute } = parseTimeOfDay(timeOfDay);
  const candidate = new Date(from);
  candidate.setSeconds(0, 0);
  candidate.setHours(hour, minute, 0, 0);

  if (candidate.getTime() <= from.getTime() + 15_000) {
    const days = frequency === 'weekly' ? 7 : 1;
    candidate.setDate(candidate.getDate() + days);
  }
  return candidate;
}

/** Execute a scheduled task immediately and persist its output as a new conversation. */
export async function executeScheduledTask(taskId: string, opts: { manual?: boolean } = {}): Promise<{
  conversationId: string;
  title: string;
  error?: string;
} | null> {
  const state = getState();
  if (state.running.has(taskId)) return null;
  state.running.add(taskId);

  try {
    const task = await prisma.scheduledTask.findUnique({
      where: { id: taskId },
      include: {
        user: {
          select: {
            id: true,
            customInstructions: true,
            memoryEnabled: true,
            memories: { orderBy: { updatedAt: 'desc' }, take: 30, select: { content: true } },
          },
        },
      },
    });
    if (!task || !task.user) return null;

    const systemParts: Array<{ label: string; text: string }> = [
      {
        label: 'Scheduled task',
        text: `This run was triggered automatically for recurring task "${task.name}" (${task.frequency} at ${task.timeOfDay}). Deliver a crisp, ready-to-read briefing or output.`,
      },
    ];
    if (task.user.customInstructions) {
      systemParts.push({ label: 'User custom instructions', text: task.user.customInstructions });
    }
    if (task.user.memoryEnabled && task.user.memories.length > 0) {
      systemParts.push({
        label: 'Remembered about the user',
        text: task.user.memories.map((m) => `- ${m.content}`).join('\n'),
      });
    }

    const title = `${task.name} · ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`.slice(0, 120);
    const conversation = await prisma.conversation.create({
      data: {
        userId: task.userId,
        title,
        model: task.model,
        effort: task.effort,
      },
    });

    await prisma.conversationMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'user',
        content: task.prompt,
      },
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 180_000);
    const result = await runEngine(
      {
        userContent: task.prompt,
        history: [],
        imageAttachments: [],
        docAttachments: [],
        webSearch: task.webSearch,
        research: false,
        codeInterpreter: false,
        effort: task.effort,
        model: task.model,
        systemParts,
        userId: task.userId,
        signal: controller.signal,
      },
      () => {},
    ).finally(() => clearTimeout(timeout));

    const parsedArt = parseArtifactTags(result.content);
    const createdArtifacts: Array<{ id: string; title: string; type: string; version: number }> = [];
    for (const art of parsedArt.artifacts) {
      const created = await createArtifactFromParsed(art, {
        userId: task.userId,
        conversationId: conversation.id,
      });
      if (created) createdArtifacts.push(created);
    }
    const cleanText = parsedArt.artifacts.length > 0 ? parsedArt.content || result.content : result.content;

    const assistantMsg = await prisma.conversationMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'assistant',
        content: cleanText || (result.error ? '' : '(No output)'),
        thinking: result.thinking || null,
        model: result.model,
        effort: task.effort,
        stopped: result.stopped,
        error: result.error ?? null,
        meta: createdArtifacts.length > 0 ? JSON.stringify({ artifact: createdArtifacts[0], artifacts: createdArtifacts }) : null,
      },
    });

    if (task.webSearch && result.sources.length > 0) {
      await prisma.webSearchQuery.create({ data: { messageId: assistantMsg.id, query: task.prompt.slice(0, 200) } });
      await prisma.webSearchSource.createMany({
        data: result.sources.map((s, idx) => ({
          messageId: assistantMsg.id,
          url: s.url,
          title: s.title,
          snippet: s.snippet ?? '',
          hostName: s.hostName ?? '',
          date: s.date ?? null,
          rank: idx,
        })),
      });
    }

    if (result.tokensIn || result.tokensOut) {
      await recordUsage(task.userId, 'scheduled', result.model, result.tokensIn, result.tokensOut);
    }

    const now = new Date();
    const shouldDisable = task.frequency === 'once' && !opts.manual;
    const nextRunAt =
      task.frequency === 'once'
        ? task.nextRunAt
        : computeNextRunAt(task.frequency, task.timeOfDay, now);

    await prisma.scheduledTask
      .update({
        where: { id: task.id },
        data: {
          lastRunAt: now,
          lastConversationId: conversation.id,
          enabled: shouldDisable ? false : task.enabled,
          nextRunAt,
        },
      })
      .catch(() => {});

    return { conversationId: conversation.id, title, error: result.error };
  } finally {
    state.running.delete(taskId);
  }
}

export async function tickDueTasks(): Promise<number> {
  const now = new Date();
  const due = await prisma.scheduledTask.findMany({
    where: { enabled: true, nextRunAt: { lte: now } },
    orderBy: { nextRunAt: 'asc' },
    take: 5,
    select: { id: true },
  });
  let ran = 0;
  for (const t of due) {
    const res = await executeScheduledTask(t.id).catch(() => null);
    if (res) ran++;
  }
  return ran;
}

export function ensureSchedulerStarted(): void {
  // Vercel serverless freezes after response; Vercel Cron triggers /api/cron/tasks instead.
  if (process.env.VERCEL === '1') return;
  const state = getState();
  if (state.started) return;
  state.started = true;
  state.timer = setInterval(() => {
    void tickDueTasks().catch(() => {});
  }, 60_000);
  state.timer.unref?.();
}
