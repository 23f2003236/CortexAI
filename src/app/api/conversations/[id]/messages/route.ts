import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { sseStream } from '@/lib/sse';
import { runEngine, type EngineEvent } from '@/lib/chatEngine';
import { parseArtifactTags, createArtifactFromParsed, cleanupAbandonedConversationArtifacts } from '@/lib/artifacts';
import { generateConversationTitle, recordUsage } from '@/lib/titles';
import { looksLikeMemoryRequest, rememberFromMessage } from '@/lib/memory';
import { retrieveFromProject, buildKnowledgeContext, retrieveProjectWorkspaceDigest } from '@/lib/rag';
import { refreshRollingSummary } from '@/lib/summary';
import { resolvePath } from '@/lib/storage';
import type { ImageForAnalysis } from '@/lib/vision';
import { z } from 'zod';

export const maxDuration = 300;

const bodySchema = z.object({
  // Empty only when continueMessageId is supplied.
  content: z.string().max(60_000).optional(),
  attachmentIds: z.array(z.string()).max(150).optional(),
  webSearch: z.boolean().optional(),
  research: z.boolean().optional(),
  codeInterpreter: z.boolean().optional(),
  connectorIds: z.array(z.string()).max(5).optional(),
  effort: z.string().max(20).nullable().optional(),
  model: z.string().max(120).nullable().optional(),
  // edit an existing user message in place, truncate everything after, and regenerate
  reviseMessageId: z.string().optional(),
  // regenerate the answer for the last user message (assistant id optional)
  regenerate: z.boolean().optional(),
  // resume a truncated assistant response, appending to the same message
  continueMessageId: z.string().optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const user = guard.user;
  const { id: conversationId } = await ctx.params;

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId: user.id },
    include: { project: true, assistant: true },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const rl = rateLimit(`chat:${user.id}`, 25, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Rate limit: too many messages in a minute. Please wait a moment.' }, { status: 429 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid body' }, { status: 400 });
  const {
    content: rawContent,
    attachmentIds,
    webSearch,
    research,
    codeInterpreter,
    connectorIds,
    effort,
    model,
    reviseMessageId,
    regenerate,
    continueMessageId,
  } = parsed.data;
  const isContinue = Boolean(continueMessageId);
  const content = rawContent?.trim() ?? '';
  if (!isContinue && !content) return Response.json({ error: 'Message is empty' }, { status: 400 });

  // ---------- load + validate attachments ----------
  const attachments = attachmentIds?.length
    ? await prisma.attachment.findMany({ where: { id: { in: attachmentIds }, userId: user.id, conversationId } })
    : [];
  const imageAtts = attachments.filter((a) => a.kind === 'image' && a.status === 'ready');
  const docAtts = attachments.filter((a) => a.kind === 'document' && a.status === 'ready');

  // ---------- edit/regenerate bookkeeping ----------
  let historyRows = await prisma.conversationMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: 'asc' },
    include: { sources: { orderBy: { rank: 'asc' } } },
  });

  // ---------- continue a truncated answer ----------
  let continueTarget: (typeof historyRows)[number] | null = null;
  if (isContinue) {
    if (reviseMessageId || regenerate) {
      return Response.json({ error: 'continueMessageId cannot be combined with edit or regenerate' }, { status: 400 });
    }
    continueTarget = historyRows.find((m) => m.id === continueMessageId && m.role === 'assistant') ?? null;
    if (!continueTarget) return Response.json({ error: 'Response not found' }, { status: 404 });
    if (historyRows[historyRows.length - 1]?.id !== continueTarget.id) {
      return Response.json({ error: 'Only the latest response can be continued' }, { status: 400 });
    }
  }

  let convSummary = conversation.summary;
  let convSummaryMessageId = conversation.summaryMessageId;
  const abandonedArtifactIds: string[] = [];

  if (!isContinue && reviseMessageId) {
    const idx = historyRows.findIndex((m) => m.id === reviseMessageId && m.role === 'user');
    if (idx === -1) return Response.json({ error: 'Message not found' }, { status: 404 });
    const target = historyRows[idx];
    if (target.content !== content) {
      await prisma.messageRevision.create({ data: { messageId: target.id, content: target.content } });
    }
    for (const removed of historyRows.slice(idx + 1)) {
      if (removed.role === 'assistant') {
        const rmMeta = parseMessageMeta(removed.meta);
        if ((rmMeta.artifact as { id?: string } | undefined)?.id) {
          abandonedArtifactIds.push(String((rmMeta.artifact as { id: string }).id));
        }
        if (Array.isArray(rmMeta.artifacts)) {
          for (const a of rmMeta.artifacts as Array<{ id?: string }>) {
            if (a?.id) abandonedArtifactIds.push(String(a.id));
          }
        }
      }
    }
    // delete everything after this message (cascade removes revisions/sources)
    const toDelete = historyRows.slice(idx + 1).map((m) => m.id);
    if (toDelete.length > 0) {
      await prisma.conversationMessage.deleteMany({ where: { id: { in: toDelete }, conversationId } });
    }
    await prisma.conversationMessage.update({ where: { id: target.id }, data: { content } });
    historyRows = historyRows.slice(0, idx + 1).map((m) => (m.id === target.id ? { ...m, content } : m));

    if (convSummary && (!convSummaryMessageId || !historyRows.some((m) => m.id === convSummaryMessageId))) {
      convSummary = null;
      convSummaryMessageId = null;
      await prisma.conversation.update({
        where: { id: conversationId },
        data: { summary: null, summaryMessageId: null, summaryUpdatedAt: null },
      });
    }
  }

  // Prior answer versions survive regeneration so the user can flip back and
  // forth between answers to the same prompt.
  let retainedVersions: Array<Record<string, unknown>> = [];

  if (!isContinue && regenerate) {
    // remove the trailing assistant message; the last user message stays
    const last = historyRows[historyRows.length - 1];
    if (last?.role === 'assistant') {
      const previousMeta = parseMessageMeta(last.meta);
      if ((previousMeta.artifact as { id?: string } | undefined)?.id) {
        abandonedArtifactIds.push(String((previousMeta.artifact as { id: string }).id));
      }
      if (Array.isArray(previousMeta.artifacts)) {
        for (const a of previousMeta.artifacts as Array<{ id?: string }>) {
          if (a?.id) abandonedArtifactIds.push(String(a.id));
        }
      }
      const versions = Array.isArray(previousMeta.versions) ? previousMeta.versions : [];
      if (last.content.trim()) {
        retainedVersions = [
          ...versions,
          {
            content: last.content,
            thinking: last.thinking,
            model: last.model,
            stopped: last.stopped,
            truncated: Boolean(previousMeta.truncated),
            codeRun: previousMeta.codeRun,
            knowledge: previousMeta.knowledge,
            sources: last.sources.map((s) => ({
              url: s.url,
              title: s.title,
              hostName: s.hostName,
              date: s.date ?? undefined,
              snippet: s.snippet,
            })),
            createdAt: last.createdAt.toISOString(),
          },
        ].slice(-8);
      } else {
        retainedVersions = versions.slice(-8);
      }
      await prisma.conversationMessage.delete({ where: { id: last.id } });
      historyRows = historyRows.slice(0, -1);
    }
  }

  if (abandonedArtifactIds.length > 0) {
    await cleanupAbandonedConversationArtifacts(abandonedArtifactIds, { userId: user.id, conversationId });
  }

  const isRegenOnly = Boolean(regenerate) && !reviseMessageId && historyRows[historyRows.length - 1]?.role === 'user' && historyRows[historyRows.length - 1]?.content === content;

  // Lock the conversation model once at least one message already exists;
  // effort remains adjustable on every turn.
  const firstAssistantModel = historyRows.find((m) => m.role === 'assistant' && m.model)?.model ?? null;
  const existingModelLock = historyRows.length > 0 ? (conversation.model || firstAssistantModel) : null;
  const effectiveModel = existingModelLock ?? model ?? conversation.model ?? conversation.assistant?.model ?? null;

  // ---------- persist user message (unless continue / pure regenerate) ----------
  let userMessage;
  if (isContinue) {
    userMessage = [...historyRows].reverse().find((m) => m.role === 'user');
    if (!userMessage) return Response.json({ error: 'There is no user message to continue from' }, { status: 400 });
  } else if (isRegenOnly) {
    userMessage = historyRows[historyRows.length - 1];
  } else if (reviseMessageId) {
    userMessage = historyRows[historyRows.length - 1];
    if (attachmentIds?.length) {
      await prisma.attachment.updateMany({ where: { id: { in: attachmentIds }, userId: user.id }, data: { messageId: userMessage.id } });
    }
  } else {
    userMessage = await prisma.conversationMessage.create({
      data: { conversationId, role: 'user', content, model: effectiveModel, effort: effort ?? null },
    });
    if (attachmentIds?.length) {
      await prisma.attachment.updateMany({ where: { id: { in: attachmentIds }, userId: user.id, conversationId }, data: { messageId: userMessage.id } });
    }
    await prisma.conversation.update({ where: { id: conversationId }, data: { model: effectiveModel, effort: effort ?? conversation.effort } });
  }

  // ---------- history for the model ----------
  const historyExcludedId = isContinue ? continueTarget!.id : userMessage.id;
  const history = historyRows
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .filter((m) => m.id !== historyExcludedId)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  // A continuation belongs to the same user turn, so retrieval uses that turn.
  const promptContent = isContinue ? userMessage.content : content;

  // ---------- project knowledge (RAG) + interconnected sibling chats ----------
  let knowledgeContext: string | null = null;
  let knowledgeSources: Array<{ n: number; fileId: string; fileName: string; idx: number; href: string }> | null = null;
  let projectWorkspaceDigest: string | null = null;
  if (conversation.projectId) {
    try {
      const [retrieved, digest] = await Promise.all([
        retrieveFromProject(conversation.projectId, user.id, promptContent, 8),
        retrieveProjectWorkspaceDigest(conversation.projectId, conversationId, user.id, promptContent),
      ]);
      if (retrieved.length > 0) {
        knowledgeContext = buildKnowledgeContext(retrieved);
        knowledgeSources = retrieved.map((r, i) => ({
          n: i + 1,
          fileId: r.fileId,
          fileName: r.fileName,
          idx: r.idx,
          href: `/projects/${conversation.projectId}?file=${r.fileId}`,
        }));
      }
      projectWorkspaceDigest = digest;
    } catch {
      // retrieval failure must not break the chat
    }
  }

  // ---------- static system parts ----------
  const baseSystemParts: Array<{ label: string; text: string }> = [];
  if (user.customInstructions) baseSystemParts.push({ label: 'User custom instructions', text: user.customInstructions });
  if (conversation.assistant?.systemPrompt) {
    baseSystemParts.push({
      label: `Assistant instructions (${conversation.assistant.name})`,
      text: conversation.assistant.systemPrompt,
    });
  }
  if (user.memoryEnabled) {
    const memories = await prisma.memory.findMany({ where: { userId: user.id }, orderBy: { updatedAt: 'desc' }, take: 40 });
    if (memories.length > 0) baseSystemParts.push({ label: 'Saved memories about the user', text: memories.map((m) => `- ${m.content}`).join('\n') });
  }
  if (conversation.project?.instructions) baseSystemParts.push({ label: 'Project instructions', text: conversation.project.instructions });
  if (projectWorkspaceDigest) {
    baseSystemParts.push({
      label: 'Connected project workspace (sibling chats & artifacts)',
      text: `This chat belongs to the Project "${conversation.project?.name ?? 'Project'}". You can reference context from sibling threads and deliverables in this project when relevant:\n\n${projectWorkspaceDigest}`,
    });
  }
  if (user.memoryEnabled && !isContinue && looksLikeMemoryRequest(content)) {
    baseSystemParts.push({
      label: 'Memory behavior',
      text: 'The user explicitly asked you to remember something. The workspace saves such facts to their long-term memory automatically. Acknowledge it briefly and naturally; never claim that you are unable to remember across chats.',
    });
  }

  // ---------- image payloads ----------
  const imageForAnalysis: ImageForAnalysis[] = imageAtts.map((a) => ({
    id: a.id,
    fileName: a.fileName,
    mimeType: a.mimeType,
    storagePath: resolvePath(a.storagePath),
  }));
  const docForEngine = docAtts.map((a) => ({ id: a.id, fileName: a.fileName, textContent: a.textContent }));

  // When continuing an interrupted turn that cut off mid-artifact, feed the partial
  // artifact draft back into continueFrom so continuation updates the same artifact.
  const continuePriorMeta = isContinue && continueTarget ? parseMessageMeta(continueTarget.meta) : {};
  let continueDraftContext: { artifactId: string; type: string; title: string; body: string } | null = null;
  if (isContinue && continueTarget && !/<cortex[-_]artifact\b/i.test(continueTarget.content)) {
    const targetId =
      typeof continuePriorMeta.incompleteArtifactId === 'string'
        ? continuePriorMeta.incompleteArtifactId
        : undefined;
    if (targetId) {
      const incompleteArt = await prisma.artifact.findFirst({
        where: { id: targetId, userId: user.id },
        include: { versions: { orderBy: { version: 'desc' }, take: 1, select: { content: true } } },
      });
      if (incompleteArt && incompleteArt.versions[0]?.content) {
        continueDraftContext = {
          artifactId: incompleteArt.id,
          type: incompleteArt.type,
          title: incompleteArt.title,
          body: incompleteArt.versions[0].content,
        };
      }
    }
  }

  const assistantMessage = isContinue && continueTarget
    ? continueTarget
    : await prisma.conversationMessage.create({
        data: { conversationId, role: 'assistant', content: '', model: effectiveModel ?? null, effort: effort ?? null },
      });

  return sseStream(async (send, signal) => {
    let engineResult: Awaited<ReturnType<typeof runEngine>> | null = null;
    let streamedContent = isContinue && continueTarget ? continueTarget.content : '';
    let streamedThinking = isContinue && continueTarget?.thinking ? continueTarget.thinking : '';
    let lastCheckpointAt = 0;
    let checkpointChain = Promise.resolve();
    try {
      send({ type: 'start', userMessageId: userMessage.id, assistantMessageId: assistantMessage.id, continue: isContinue });

      // Extraction starts once the stream is open so abort cancels it cleanly
      // and it runs in parallel with summary/generation without delaying start.
      const memoryPromise: Promise<string[]> =
        !isContinue && user.memoryEnabled && content
          ? rememberFromMessage({
              userId: user.id,
              message: content,
              history,
              signal,
              onUsage: (usage) => void recordUsage(user.id, 'memory', undefined, usage.prompt, usage.completion),
            }).catch(() => [])
          : Promise.resolve([]);

      const rolling = await refreshRollingSummary(
        conversationId,
        historyRows.map((m) => ({ id: m.id, role: m.role, content: m.content })),
        { summary: convSummary, summaryMessageId: convSummaryMessageId },
        signal,
        (usage) => void recordUsage(user.id, 'summary', undefined, usage.prompt, usage.completion),
      );
      const historyForModel = rolling.summary
        ? historyRows
            .slice(rolling.cutoff)
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .filter((m) => m.id !== historyExcludedId)
            .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
        : history;
      const systemParts = rolling.summary
        ? [
            {
              label: 'Rolling conversation summary (older turns)',
              text: `The earlier part of this conversation was condensed. Treat these notes as established context; the most recent turns are provided verbatim.\n\n${rolling.summary}`,
            },
            ...baseSystemParts,
          ]
        : baseSystemParts;

      const flushCheckpoint = (force = false) => {
        const now = Date.now();
        if (!force && now - lastCheckpointAt < 2500) return;
        lastCheckpointAt = now;
        const contentSnapshot = streamedContent;
        const thinkingSnapshot = streamedThinking ? streamedThinking.slice(0, 20_000) : null;
        checkpointChain = checkpointChain
          .then(() =>
            prisma.conversationMessage.update({
              where: { id: assistantMessage.id },
              data: { content: contentSnapshot, thinking: thinkingSnapshot },
            }),
          )
          .catch(() => {}) as Promise<void>;
      };

      const effectiveContinueFrom = isContinue && continueTarget
        ? continueDraftContext
          ? `${continueTarget.content}\n\n<cortex-artifact type="${continueDraftContext.type}" title="${continueDraftContext.title}">\n${continueDraftContext.body}`.trim()
          : continueTarget.content
        : null;

      engineResult = await runEngine(
        {
          userContent: isContinue ? userMessage.content : isRegenOnly || reviseMessageId ? (historyRows[historyRows.length - 1]?.content ?? content) : content,
          history: historyForModel,
          imageAttachments: isContinue ? [] : imageForAnalysis,
          docAttachments: isContinue ? [] : docForEngine,
          webSearch: isContinue ? false : Boolean(webSearch) || Boolean(conversation.assistant?.webSearch),
          research: isContinue ? false : Boolean(research),
          codeInterpreter: isContinue ? false : Boolean(codeInterpreter),
          connectorIds: isContinue ? [] : connectorIds,
          effort: isContinue ? (effort ?? continueTarget?.effort ?? conversation.effort) : (effort ?? conversation.effort ?? conversation.assistant?.effort),
          model: isContinue ? (existingModelLock ?? continueTarget?.model ?? effectiveModel) : effectiveModel,
          systemParts,
          knowledgeContext,
          continueFrom: effectiveContinueFrom,
          userId: user.id,
          signal,
        },
        (e: EngineEvent) => {
          if (e.type === 'delta') {
            streamedContent += e.text;
            flushCheckpoint(false);
          } else if (e.type === 'thinking') {
            streamedThinking += e.text;
            flushCheckpoint(false);
          }
          send(e as unknown as Record<string, unknown>);
        },
      );
      await checkpointChain;

      // ---------- artifact handling (deduplicates & updates existing conversation artifacts) ----------
      const rawArtifactInput =
        isContinue && continueDraftContext && !/<cortex[-_]artifact\b/i.test(engineResult.content)
          ? `<cortex-artifact type="${continueDraftContext.type}" title="${continueDraftContext.title}">\n${joinContinuation(continueDraftContext.body, engineResult.content)}`
          : engineResult.content;
      const hadUnclosedArtifact =
        /<cortex[-_]artifact\b/i.test(rawArtifactInput) && !/<\/cortex[-_]artifact>/i.test(rawArtifactInput);
      const parsedArt = parseArtifactTags(rawArtifactInput, { recoverUnclosed: true });
      const createdArtifacts: Array<{ id: string; title: string; type: string; version: number }> = [];
      for (const parsedItem of parsedArt.artifacts) {
        const created = await createArtifactFromParsed(parsedItem, {
          userId: user.id,
          conversationId,
          projectId: conversation.projectId ?? null,
          targetArtifactId: isContinue ? (continueDraftContext?.artifactId ?? null) : null,
          isFollowUpTurn: history.length > 0 && !isContinue && !isRegenOnly,
        });
        if (created) createdArtifacts.push(created);
      }

      // Merge artifact lists cleanly by id (no duplicate cards when updating v1 in-place or bumping v2+).
      const priorMeta = parseMessageMeta(continueTarget?.meta);
      const priorArtifacts = Array.isArray(priorMeta.artifacts)
        ? (priorMeta.artifacts as Array<{ id: string; title: string; type: string; version: number }>)
        : [];
      const mergedMap = new Map<string, { id: string; title: string; type: string; version: number }>();
      for (const a of priorArtifacts) mergedMap.set(a.id, a);
      for (const a of createdArtifacts) mergedMap.set(a.id, a);
      const allArtifacts = Array.from(mergedMap.values());
      const resolvedPrimaryArtifact = createdArtifacts[0] ?? allArtifacts[0] ?? null;
      if (allArtifacts.length > 0) {
        send({ type: 'artifacts_ready', artifact: resolvedPrimaryArtifact, artifacts: allArtifacts });
      }

      // ---------- persist final content ----------
      const priorContent = isContinue && continueTarget ? continueTarget.content : '';
      const rawAssistantProse =
        isContinue && continueDraftContext && !/<cortex[-_]artifact\b/i.test(engineResult.content)
          ? ''
          : parsedArt.content;
      const finalContent = isContinue ? joinContinuation(priorContent, rawAssistantProse) : parsedArt.content;
      const effectiveError =
        engineResult.error ??
        (!finalContent.trim() && createdArtifacts.length === 0
          ? 'The model completed without returning visible output. Please retry or lower Effort.'
          : null);
      const priorTokensIn = typeof priorMeta.tokensIn === 'number' ? priorMeta.tokensIn : 0;
      const priorTokensOut = typeof priorMeta.tokensOut === 'number' ? priorMeta.tokensOut : 0;
      const combinedThinking = isContinue
        ? [continueTarget?.thinking, engineResult.thinking].filter(Boolean).join('\n\n').slice(0, 20_000) || null
        : engineResult.thinking
          ? engineResult.thinking.slice(0, 20_000)
          : null;

      // Lock conversation.model to the resolved concrete model on the first completed turn.
      if (!conversation.model && engineResult.model) {
        await prisma.conversation.update({
          where: { id: conversationId },
          data: { model: engineResult.model },
        }).catch(() => {});
      }

      const turnSteps = [
        ...(engineResult.steps ?? []),
        ...createdArtifacts.map((a) => ({ kind: 'artifact' as const, label: `Created artifact: ${a.title}`, detail: a.type })),
      ];
      const stillIncompleteArtifactId =
        (hadUnclosedArtifact || engineResult.truncated) && createdArtifacts[0]?.id
          ? createdArtifacts[0].id
          : null;

      await prisma.conversationMessage.update({
        where: { id: assistantMessage.id },
        data: {
          content: finalContent,
          thinking: combinedThinking,
          error: effectiveError ? effectiveError.slice(0, 500) : null,
          model: engineResult.model,
          effort: effort ?? (isContinue ? (continueTarget?.effort ?? null) : null),
          stopped: engineResult.stopped,
          meta: JSON.stringify({
            ...priorMeta,
            vision: engineResult.vision ?? priorMeta.vision,
            research: engineResult.research ?? priorMeta.research,
            ...(engineResult.thoughtSeconds ? { thoughtSeconds: engineResult.thoughtSeconds } : {}),
            ...(turnSteps.length > 0 ? { steps: turnSteps } : {}),
            tokensIn: priorTokensIn + (engineResult.tokensIn ?? 0) || undefined,
            tokensOut: priorTokensOut + (engineResult.tokensOut ?? 0) || undefined,
            truncated: engineResult.truncated,
            finishReason: engineResult.finishReason ?? null,
            incompleteArtifactId: stillIncompleteArtifactId,
            ...(engineResult.codeRun ? { codeRun: engineResult.codeRun } : {}),
            ...(resolvedPrimaryArtifact ? { artifact: resolvedPrimaryArtifact } : {}),
            ...(allArtifacts.length > 0 ? { artifacts: allArtifacts } : {}),
            ...(knowledgeSources ? { knowledge: knowledgeSources } : {}),
            ...(retainedVersions.length > 0 ? { versions: retainedVersions } : {}),
          }),
        },
      });

      // persist search query + sources for the message
      if (webSearch && engineResult.sources.length > 0) {
        await prisma.webSearchQuery.create({ data: { messageId: assistantMessage.id, query: content.slice(0, 300) } });
      }
      if (engineResult.sources.length > 0) {
        for (const [i, s] of engineResult.sources.entries()) {
          await prisma.webSearchSource.create({
            data: {
              messageId: assistantMessage.id,
              url: s.url,
              title: s.title.slice(0, 500),
              snippet: (s.snippet ?? '').slice(0, 1000),
              hostName: s.hostName ?? '',
              date: s.date ?? null,
              rank: i,
            },
          });
        }
      }

      // ---------- research session record ----------
      if (research) {
        const convResearch = await prisma.researchSession.create({
          data: {
            userId: user.id,
            conversationId,
            messageId: assistantMessage.id,
            query: content.slice(0, 500),
            status: engineResult.stopped ? 'cancelled' : 'done',
            steps: JSON.stringify(engineResult.research?.steps ?? []),
            finishedAt: new Date(),
          },
        });
        send({ type: 'researchSession', id: convResearch.id });
      }

      // ---------- usage ----------
      await recordUsage(user.id, research ? 'research' : imageAtts.length > 0 ? 'vision' : 'chat', engineResult.model, engineResult.tokensIn, engineResult.tokensOut);
      if (webSearch) await recordUsage(user.id, 'search');

      // ---------- automatic memory + auto title (in parallel, tight cap so SSE closes fast) ----------
      let title: string | null = null;
      const [savedMemories, nextTitle] = await Promise.all([
        !signal.aborted
          ? Promise.race([memoryPromise, new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 2500))])
          : Promise.resolve<string[]>([]),
        (async () => {
          const conv = await prisma.conversation.findUnique({ where: { id: conversationId }, select: { title: true } });
          if (!isContinue && conv && (conv.title === 'New conversation' || !conv.title)) {
            const t = await Promise.race([
              generateConversationTitle(content, finalContent.slice(0, 500), signal, (usage) => {
                void recordUsage(user.id, 'title', undefined, usage.prompt, usage.completion);
              }),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
            ]);
            const resolvedTitle = t || (content.trim().slice(0, 60) || 'New conversation');
            await prisma.conversation.update({ where: { id: conversationId }, data: { title: resolvedTitle } }).catch(() => {});
            return resolvedTitle;
          }
          return null;
        })(),
      ]);
      if (savedMemories.length > 0) send({ type: 'memory', memories: savedMemories });
      title = nextTitle;

      send({
        type: 'done',
        messageId: assistantMessage.id,
        stopped: engineResult.stopped,
        truncated: engineResult.truncated,
        finishReason: engineResult.finishReason ?? null,
        title,
        artifact: resolvedPrimaryArtifact,
        artifacts: allArtifacts.length > 0 ? allArtifacts : undefined,
        vision: engineResult.vision,
        codeRun: engineResult.codeRun,
        knowledge: knowledgeSources,
        thoughtSeconds: engineResult.thoughtSeconds,
        steps: turnSteps.length > 0 ? turnSteps : undefined,
        model: engineResult.model,
        continued: isContinue,
      });
    } catch (e) {
      await checkpointChain.catch(() => {});
      // Persist whatever we streamed so partial text & artifacts are never lost.
      const rawPartial = engineResult?.content ?? (isContinue && continueTarget ? streamedContent.slice(continueTarget.content.length) : streamedContent);
      const failure = e instanceof Error ? e.message.slice(0, 300) : 'Stream failed';
      const parsedPartial = parseArtifactTags(rawPartial, { recoverUnclosed: true });
      const recoveredArts: Array<{ id: string; title: string; type: string; version: number }> = [];
      for (const item of parsedPartial.artifacts) {
        const created = await createArtifactFromParsed(item, {
          userId: user.id,
          conversationId,
          projectId: conversation.projectId ?? null,
          targetArtifactId: isContinue ? (continueDraftContext?.artifactId ?? null) : null,
          isFollowUpTurn: history.length > 0 && !isContinue && !isRegenOnly,
        }).catch(() => null);
        if (created) recoveredArts.push(created);
      }
      const cleanPartial = parsedPartial.content;
      const catchPriorMeta = isContinue && continueTarget ? parseMessageMeta(continueTarget.meta) : {};
      const catchPriorArts = Array.isArray(catchPriorMeta.artifacts)
        ? (catchPriorMeta.artifacts as Array<{ id: string; title: string; type: string; version: number }>)
        : [];
      const catchMerged = Array.from(
        new Map([...catchPriorArts, ...recoveredArts].map((a) => [a.id, a])).values(),
      );

      if (isContinue) {
        const prior = continueTarget?.content ?? '';
        await prisma.conversationMessage.update({
          where: { id: assistantMessage.id },
          data: {
            content: joinContinuation(prior, cleanPartial),
            stopped: true,
            error: failure,
            ...(catchMerged.length > 0
              ? {
                  meta: JSON.stringify({
                    ...catchPriorMeta,
                    artifact: recoveredArts[0] ?? catchMerged[0],
                    artifacts: catchMerged,
                    incompleteArtifactId: recoveredArts[0]?.id ?? catchPriorMeta.incompleteArtifactId ?? null,
                  }),
                }
              : {}),
          },
        }).catch(() => {});
      } else if (cleanPartial || recoveredArts.length > 0) {
        await prisma.conversationMessage.update({
          where: { id: assistantMessage.id },
          data: {
            content: cleanPartial,
            thinking: streamedThinking ? streamedThinking.slice(0, 20_000) : null,
            stopped: true,
            error: failure,
            ...(recoveredArts.length > 0
              ? {
                  meta: JSON.stringify({
                    artifact: recoveredArts[0],
                    artifacts: recoveredArts,
                    incompleteArtifactId: recoveredArts[0].id,
                  }),
                }
              : {}),
          },
        }).catch(() => {});
      } else {
        await prisma.conversationMessage.delete({ where: { id: assistantMessage.id } }).catch(() => {});
      }
      if (catchMerged.length > 0) {
        send({ type: 'artifacts_ready', artifact: recoveredArts[0] ?? catchMerged[0], artifacts: catchMerged });
      }
      send({ type: 'error', message: e instanceof Error ? e.message : 'Stream failed' });
      send({ type: 'done', messageId: assistantMessage.id, failed: true, truncated: Boolean(cleanPartial || recoveredArts.length > 0) });
    }
  }, req.signal);
}

/** Parse stored message metadata without letting malformed JSON break a turn. */
function parseMessageMeta(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Append a continuation exactly where the answer stopped. A newline is only
 * removed when both sides already carry one, so mid-word and mid-code-block
 * continuations stay byte-accurate.
 */
function joinContinuation(base: string, addition: string): string {
  if (!base) return addition;
  if (!addition) return base;
  let next = addition;
  if (base.endsWith('\n') && next.startsWith('\n')) next = next.replace(/^\n+/, '');
  if (base.endsWith(' ') && next.startsWith(' ')) next = next.replace(/^ +/, '');
  return base + next;
}
