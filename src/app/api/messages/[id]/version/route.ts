import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

/**
 * Answer-version switching. Regenerating a response stores the previous answer
 * in the message's meta.versions array; this endpoint makes any stored version
 * current and demotes the current answer into the versions list. Conversation
 * context therefore always follows the version on screen.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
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
  const parsed = z.object({ version: z.number().int().min(0).max(20) }).safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid version' }, { status: 400 });

  const message = await prisma.conversationMessage.findFirst({
    where: { id, role: 'assistant', conversation: { userId: guard.user.id } },
    include: { sources: { orderBy: { rank: 'asc' } } },
  });
  if (!message) return Response.json({ error: 'Message not found' }, { status: 404 });

  let meta: Record<string, unknown> = {};
  if (message.meta) {
    try {
      const value = JSON.parse(message.meta) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value)) meta = value as Record<string, unknown>;
    } catch {
      meta = {};
    }
  }
  const versions = Array.isArray(meta.versions)
    ? (meta.versions as Array<Record<string, unknown>>).filter((v) => typeof v?.content === 'string')
    : [];
  const currentEntry: Record<string, unknown> = {
    content: message.content,
    thinking: message.thinking,
    model: message.model,
    stopped: message.stopped,
    truncated: Boolean(meta.truncated),
    codeRun: meta.codeRun,
    artifact: meta.artifact,
    artifacts: meta.artifacts,
    knowledge: meta.knowledge,
    sources: message.sources.map((s) => ({
      url: s.url,
      title: s.title,
      hostName: s.hostName,
      date: s.date ?? undefined,
      snippet: s.snippet,
    })),
    createdAt: message.updatedAt.toISOString(),
  };
  const series = [...versions, currentEntry];
  const index = parsed.data.version;
  if (index >= series.length) return Response.json({ error: 'Version not found' }, { status: 404 });

  const selected = series[index];
  const remaining = series.filter((_, i) => i !== index);
  const nextMeta: Record<string, unknown> = {
    ...meta,
    truncated: Boolean(selected.truncated),
    versions: remaining,
  };
  for (const key of ['codeRun', 'artifact', 'artifacts', 'knowledge'] as const) {
    if (selected[key] !== undefined) nextMeta[key] = selected[key];
    else delete nextMeta[key];
  }

  const nextSources = Array.isArray(selected.sources)
    ? (selected.sources as Array<Record<string, unknown>>)
    : null;

  const updated = await prisma.$transaction(async (tx) => {
    if (nextSources) {
      await tx.webSearchSource.deleteMany({ where: { messageId: id } });
      if (nextSources.length > 0) {
        await tx.webSearchSource.createMany({
          data: nextSources.map((s, i) => ({
            messageId: id,
            url: String(s.url ?? ''),
            title: String(s.title ?? '').slice(0, 500),
            snippet: String(s.snippet ?? '').slice(0, 1000),
            hostName: String(s.hostName ?? ''),
            date: s.date ? String(s.date) : null,
            rank: i,
          })),
        });
      }
    }
    return tx.conversationMessage.update({
      where: { id },
      data: {
        content: String(selected.content ?? ''),
        thinking: typeof selected.thinking === 'string' ? selected.thinking : null,
        model: typeof selected.model === 'string' ? selected.model : message.model,
        stopped: typeof selected.stopped === 'boolean' ? selected.stopped : false,
        meta: JSON.stringify(nextMeta),
      },
      include: { sources: { orderBy: { rank: 'asc' } } },
    });
  });

  return Response.json({
    message: {
      id: updated.id,
      content: updated.content,
      thinking: updated.thinking,
      model: updated.model,
      stopped: updated.stopped,
      meta: updated.meta,
      sources: updated.sources.map((s) => ({
        url: s.url,
        title: s.title,
        hostName: s.hostName,
        date: s.date ?? undefined,
        snippet: s.snippet,
      })),
    },
  });
}
