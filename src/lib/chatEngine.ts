import { chatStream, visionStream, chatComplete, extractJson, type ChatMessage, type VisionContentItem } from './providers/nvidia';
import { UTILITY_MODEL, AUTO_MODEL, routeModel, getModel } from './providers/registry';
import { webSearch, readPage } from './providers/search';
import { detectUrls, recordUsage } from './titles';
import { runResearch } from './research';
import { buildImageManifest, type ImageForAnalysis } from './vision';
import { artifactSystemPrompt } from './artifacts';
import { dataFilesFromDocs, runPython, type CodeRunResult } from './codeInterpreter';
import { runConnectorsForTurn } from './connectors';

/**
 * The chat engine: shared pipeline for persisted conversations AND incognito
 * mode. It assembles context (instructions, memory, project knowledge,
 * documents, images, search evidence) and emits model output as live events —
 * deltas arrive exactly when the provider streams them.
 */

export interface TurnStep {
  kind: 'thought' | 'plan' | 'search' | 'read' | 'synthesize' | 'memory' | 'knowledge' | 'code' | 'connector' | 'artifact';
  label: string;
  detail?: string;
}

export type EngineEvent =
  | { type: 'status'; stage: 'searching' | 'reading' | 'researching' | 'vision' | 'thinking'; label: string; detail?: string }
  | { type: 'step'; step: TurnStep }
  | { type: 'thought_done'; seconds: number }
  | { type: 'delta'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'sources'; sources: Array<{ url: string; title: string; hostName: string; date?: string; snippet?: string }> }
  | { type: 'codeRun'; run: CodeRunResult }
  | { type: 'error'; message: string; code?: string };

export interface EngineResult {
  content: string;
  thinking: string;
  /** Elapsed thinking time in seconds when the model reasoned. */
  thoughtSeconds?: number;
  /** Structured Claude/GPT-style execution trace for this turn. */
  steps?: TurnStep[];
  /** User-facing failure reason when the provider/request fails. */
  error?: string;
  model: string;
  stopped: boolean;
  /** True only when the provider cut the response off at `max_tokens`. */
  truncated: boolean;
  finishReason?: string | null;
  sources: Array<{ url: string; title: string; hostName: string; date?: string; snippet?: string }>;
  vision?: { mode: 'direct' | 'batched'; count: number; processed: number; failed: string[]; batches?: number };
  research?: { searchesRun: number; pagesRead: number; steps: unknown[]; stopped: boolean; sources: Array<{ url: string; title: string; hostName: string; date?: string; snippet?: string }> };
  codeRun?: CodeRunResult;
  tokensIn?: number;
  tokensOut?: number;
}

export interface EngineDocAttachment {
  id: string;
  fileName: string;
  textContent: string | null;
}

export interface EngineInput {
  userContent: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  imageAttachments: ImageForAnalysis[];
  docAttachments: EngineDocAttachment[];
  webSearch: boolean;
  research: boolean;
  /** Run the Python code-interpreter tool before answering (data analysis). */
  codeInterpreter?: boolean;
  /** Enabled connector ids to invoke for live external context. */
  connectorIds?: string[];
  effort?: string | null;
  model?: string | null;
  systemParts: Array<{ label: string; text: string }>; // custom instructions, memories, project instructions
  knowledgeContext?: string | null; // pre-assembled RAG context
  /** When set, resume this assistant response instead of starting a new turn. */
  continueFrom?: string | null;
  /** Owner of the request, used to attribute utility-call token usage. */
  userId?: string;
  signal: AbortSignal;
}

const HISTORY_MESSAGE_CAP = 24;
const HISTORY_CHAR_CAP = 90_000;
const DOC_CONTEXT_CAP = 40_000;

export function buildSystemPrompt(input: Pick<EngineInput, 'systemParts' | 'knowledgeContext'>): string {
  const parts = [
    'You are CORTEX, the assistant of CORTEX 5+, a professional AI workspace. Be precise, helpful and thorough. Use Markdown with headings, lists, tables and fenced code blocks (with language tags). Use LaTeX ($...$ inline, $$...$$ display) for math when it helps. When web sources are provided below, cite them inline as [1], [2] matching the numbering. Never invent sources, URLs or facts.',
  ];
  for (const p of input.systemParts) {
    if (p.text?.trim()) parts.push(`## ${p.label}\n${p.text.trim()}`);
  }
  if (input.knowledgeContext) {
    parts.push(
      `## Project knowledge (retrieved excerpts)\nUse these excerpts from the project's knowledge files when relevant. Reference them as [K1], [K2] where helpful. Do not claim knowledge of file content beyond these excerpts.\n${input.knowledgeContext}`,
    );
  }
  parts.push(artifactSystemPrompt());
  return parts.join('\n\n');
}

export async function runEngine(input: EngineInput, emit: (e: EngineEvent) => void): Promise<EngineResult> {
  const { signal } = input;
  const chosenModel =
    input.model === AUTO_MODEL
      ? routeModel({
          content: input.userContent,
          hasImages: input.imageAttachments.length > 0,
          research: input.research,
          webSearch: input.webSearch,
          codeInterpreter: input.codeInterpreter === true,
          historyChars: input.history.reduce((sum, m) => sum + m.content.length, 0),
        })
      : getModel(input.model).id;
  const result: EngineResult = {
    content: '',
    thinking: '',
    steps: [],
    model: chosenModel,
    stopped: false,
    truncated: false,
    finishReason: null,
    sources: [],
  };

  const addStep = (step: TurnStep) => {
    result.steps!.push(step);
    emit({ type: 'step', step });
  };

  // Utility calls (query planning, research planning, batched vision) are
  // billed by the provider too. Record them instead of silently dropping the
  // usage from the dashboard.
  const trackUtilityUsage = (usage: { prompt: number; completion: number }) => {
    if (!input.userId || (!usage.prompt && !usage.completion)) return;
    void recordUsage(input.userId, 'utility', UTILITY_MODEL, usage.prompt, usage.completion);
  };

  try {
    const systemPrompt = buildSystemPrompt(input);
    const trimmedHistory = trimHistory(input.history);

    // ---------- document text context ----------
    let docContext = '';
    const docs = input.docAttachments.filter((d) => d.textContent && d.textContent.trim().length > 0);
    if (docs.length > 0) {
      let used = 0;
      const blocks: string[] = [];
      for (const d of docs) {
        const slice = d.textContent!.slice(0, Math.max(0, DOC_CONTEXT_CAP - used));
        used += slice.length;
        blocks.push(`[DOC ${d.id}: ${d.fileName}]\n${slice}`);
        if (used >= DOC_CONTEXT_CAP) break;
      }
      docContext = blocks.join('\n\n');
    }

    // ---------- deep research mode ----------
    if (input.research) {
      emit({ type: 'status', stage: 'researching', label: 'Starting deep research' });
      const historyBlock =
        trimmedHistory.length > 0
          ? `Conversation so far:\n${trimmedHistory
              .slice(-8)
              .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 1200)}`)
              .join('\n')}`
          : '';
      const researchContext = [docContext && `Attached documents:\n${docContext}`, historyBlock].filter(Boolean).join('\n\n');
      const seenStepKeys = new Set<string>();
      const outcome = await runResearch(input.userContent, signal, {
        onStep: (step) => {
          emit({ type: 'status', stage: 'researching', label: step.label, detail: step.detail });
          if (step.kind === 'error') return;
          const kind: TurnStep['kind'] = step.kind === 'followup' ? 'search' : step.kind;
          const key = `${kind}:${step.label}`;
          if (!seenStepKeys.has(key)) {
            seenStepKeys.add(key);
            addStep({ kind, label: step.label, detail: step.detail });
          }
        },
        onDelta: (t) => emit({ type: 'delta', text: t }),
        onThinking: (t) => {
          result.thinking += t;
          emit({ type: 'thinking', text: t });
        },
      }, {
        model: chosenModel,
        effort: input.effort,
        systemPrompt,
        extraContext: researchContext,
        onUsage: trackUtilityUsage,
      });
      result.content = outcome.report;
      result.thoughtSeconds = outcome.thoughtSeconds;
      result.sources = outcome.sources;
      result.stopped = outcome.stopped;
      result.model = outcome.model ?? chosenModel;
      result.tokensIn = outcome.tokensIn;
      result.tokensOut = outcome.tokensOut;
      result.research = { searchesRun: outcome.searchesRun, pagesRead: outcome.pagesRead, steps: outcome.steps, stopped: outcome.stopped, sources: outcome.sources };
      if (outcome.thoughtSeconds) {
        emit({ type: 'thought_done', seconds: outcome.thoughtSeconds });
      }
      if (outcome.sources.length > 0) {
        addStep({ kind: 'search', label: `Researched ${outcome.sources.length} web sources`, detail: `${outcome.pagesRead} pages read` });
      }
      if (outcome.error) result.thinking = `Research error: ${outcome.error}`;
      if (outcome.sources.length > 0) {
        emit({ type: 'sources', sources: outcome.sources.map((s) => ({ url: s.url, title: s.title, hostName: s.hostName, date: s.date, snippet: s.snippet })) });
      }
      return result;
    }

    // ---------- web search ----------
    let searchEvidence = '';
    const urlsInMessage = detectUrls(input.userContent);

    if (input.webSearch || urlsInMessage.length > 0) {
      if (input.webSearch) {
        emit({ type: 'status', stage: 'searching', label: 'Searching the web' });
        let queries = [input.userContent.slice(0, 120)];
        try {
          const plan = await chatComplete({
            messages: [
              { role: 'system', content: 'Turn the user request into 1-2 concise web search queries. Return JSON: {"queries": ["..."]}' },
              { role: 'user', content: input.userContent.slice(0, 800) },
            ],
            json: true,
            signal,
            onUsage: trackUtilityUsage,
          });
          const planned = extractJson<{ queries?: string[] }>(plan)?.queries?.map((q) => String(q).trim()).filter(Boolean).slice(0, 2);
          if (planned?.length) queries = planned;
        } catch (err) {
          if (signal.aborted) throw err;
        }

        const allSources: EngineResult['sources'] = [];
        let lastSearchErr = '';
        for (const q of queries) {
          if (signal.aborted) break;
          try {
            const results = await webSearch(String(q), 6);
            emit({ type: 'status', stage: 'searching', label: `Searched: “${String(q).slice(0, 60)}”`, detail: `${results.length} results` });
            for (const r of results.slice(0, 4)) {
              if (!allSources.some((s) => s.url === r.url)) {
                allSources.push({ url: r.url, title: r.title, hostName: r.hostName, date: r.date, snippet: r.snippet });
              }
            }
          } catch (e) {
            if (signal.aborted) throw e;
            lastSearchErr = e instanceof Error ? e.message : String(e);
          }
        }

        if (allSources.length > 0) {
          emit({ type: 'status', stage: 'reading', label: 'Reading sources', detail: `${allSources.length} pages` });
          const evidenceBlocks: string[] = [];
          let readCount = 0;
          for (const s of allSources) {
            if (readCount >= 3 || signal.aborted) break;
            try {
              const page = await readPage(s.url);
              evidenceBlocks.push(`[${evidenceBlocks.length + 1}] TITLE: ${page.title}\nURL: ${page.url}\nPUBLISHED: ${page.publishedTime ?? s.date ?? 'unknown'}\nCONTENT:\n${page.text.slice(0, 6000)}`);
              readCount++;
            } catch {
              evidenceBlocks.push(`[${evidenceBlocks.length + 1}] TITLE: ${s.title}\nURL: ${s.url}\nSNIPPET ONLY:\n${s.snippet}`);
            }
          }
          if (evidenceBlocks.length === 0) {
            for (const s of allSources.slice(0, 5)) {
              evidenceBlocks.push(`[${evidenceBlocks.length + 1}] TITLE: ${s.title}\nURL: ${s.url}\nSNIPPET ONLY:\n${s.snippet}`);
            }
          }
          result.sources = allSources.slice(0, 10);
          addStep({ kind: 'search', label: `Searched the web · ${result.sources.length} sources`, detail: readCount > 0 ? `Read ${readCount} page(s)` : undefined });
          if (result.sources.length > 0) emit({ type: 'sources', sources: result.sources });
          searchEvidence = `## Web search evidence (numbered)\nUse these sources; cite them inline as [n]. Answer from this evidence when it is relevant; say when information is missing.\n\n${evidenceBlocks.join('\n\n=====\n\n')}`;
        } else {
          emit({ type: 'status', stage: 'searching', label: 'Live search unavailable — answering from knowledge' });
          searchEvidence = `## Web search note\nLive web search returned no accessible sources (${lastSearchErr || 'unavailable'}). Answer honestly using established knowledge, and clearly tell the user if real-time live verification could not be fetched.`;
        }
      }

      // URL fetch (works even when the search toggle is off)
      if (urlsInMessage.length > 0 && !signal.aborted) {
        emit({ type: 'status', stage: 'reading', label: 'Reading linked pages' });
        const urlBlocks: string[] = [];
        for (const u of urlsInMessage.slice(0, 3)) {
          try {
            const page = await readPage(u);
            urlBlocks.push(`URL: ${page.url}\nTITLE: ${page.title}\nCONTENT:\n${page.text.slice(0, 8000)}`);
          } catch (e) {
            urlBlocks.push(`URL: ${u}\n(Could not be fetched: ${e instanceof Error ? e.message.slice(0, 120) : 'failed'})`);
          }
        }
        if (urlBlocks.length > 0) {
          addStep({ kind: 'read', label: `Read ${urlBlocks.length} linked page(s)` });
          searchEvidence = `${searchEvidence ? searchEvidence + '\n\n' : ''}## User-linked pages\n${urlBlocks.join('\n\n=====\n\n')}`;
        }
      }
    }

    // ---------- code interpreter ----------
    let codeContext = '';
    if (input.codeInterpreter && !signal.aborted) {
      const dataFiles = dataFilesFromDocs(input.docAttachments);
      emit({
        type: 'status',
        stage: 'thinking',
        label: 'Writing analysis code',
        detail: dataFiles.length > 0 ? `${dataFiles.length} data file(s)` : undefined,
      });
      const fileList = dataFiles.map((f) => f.name).join(', ') || '(no files — analyse data pasted in the question)';
      const sample = dataFiles.map((f) => `--- ${f.name} ---\n${f.content.slice(0, 5000)}`).join('\n\n');
      const recentTurns = trimmedHistory.length > 0
        ? `Recent conversation:\n${trimmedHistory.slice(-6).map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 800)}`).join('\n')}\n\n`
        : '';
      const planRaw = await chatComplete({
        model: chosenModel,
        messages: [
          {
            role: 'system',
            content:
              'You are a careful Python data analyst. Write a single self-contained Python 3 script for the user request. ' +
              'The script runs in a temporary directory with pandas and numpy available, and usually matplotlib as plt (check `plt is not None`). ' +
              'Read local files by their exact names. Print the exact numbers/answer and a compact table. ' +
              'If a chart helps, save it as chart.png with plt.savefig (never plt.show). No network access, subprocess or writes outside the current directory. ' +
              'Return strict JSON: {"code": "...", "explanation": "one sentence"}. No markdown fences.',
          },
          {
            role: 'user',
            content: `${recentTurns}Data files available: ${fileList}\n\n${sample ? `Data preview:\n${sample}\n\n` : ''}${input.knowledgeContext ? `Project knowledge:\n${input.knowledgeContext.slice(0, 4000)}\n\n` : ''}Request: ${input.userContent}`,
          },
        ],
        json: true,
        maxTokens: 3500,
        signal,
        onUsage: trackUtilityUsage,
      });
      const plan = extractJson<{ code?: string; explanation?: string }>(planRaw);
      if (plan?.code && plan.code.trim()) {
        emit({ type: 'status', stage: 'thinking', label: 'Running Python in sandbox' });
        const run = await runPython(plan.code, dataFiles);
        result.codeRun = run;
        const output = [run.stdout, run.stderr, run.error].filter(Boolean).join('\n').slice(0, 12_000);
        codeContext =
          `## Code interpreter result\n${plan.explanation ?? ''}\n` +
          `The user's Python analysis was executed locally. Use the actual output below as authoritative; never guess different numbers.\n` +
          '```python\n' + run.code.slice(0, 8000) + '\n```\n' +
          'Execution output:\n```text\n' + (output || '(no output)') + '\n```\n' +
          (run.artifacts?.length ? `Files created: ${run.artifacts.map((f) => f.name).join(', ')}.\n` : '');
        emit({ type: 'codeRun', run });
      } else {
        codeContext = '## Code interpreter\nThe analysis code could not be generated. Answer without claiming execution.';
      }
    }

    // ---------- external connectors (GitHub, MCP, Webhook) ----------
    let connectorContext = '';
    if (input.connectorIds?.length && input.userId && !signal.aborted) {
      const connRes = await runConnectorsForTurn({
        userId: input.userId,
        connectorIds: input.connectorIds,
        query: input.userContent,
        signal,
        onStatus: (label, detail) => emit({ type: 'status', stage: 'searching', label, detail }),
        onUsage: trackUtilityUsage,
      });
      connectorContext = connRes.context;
    }

    // ---------- vision ----------
    const hasImages = input.imageAttachments.length > 0;
    let imageManifest = '';

    if (hasImages && !signal.aborted) {
      if (input.imageAttachments.length <= 12) {
        emit({ type: 'status', stage: 'vision', label: `Analysing ${input.imageAttachments.length} image(s)` });
        const items: VisionContentItem[] = [];
        const contextText = [docContext && `Documents attached:\n${docContext}`, searchEvidence, codeContext, connectorContext].filter(Boolean).join('\n\n');
        if (contextText) items.push({ type: 'text', text: contextText });
        if (trimmedHistory.length > 0) {
          items.push({ type: 'text', text: `Conversation so far:\n${trimmedHistory.slice(-6).map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 700)}`).join('\n')}` });
        }
        items.push({
          type: 'text',
          text: `The user attached ${input.imageAttachments.length} image(s). Image IDs in order: ${input.imageAttachments.map((i) => i.id).join(', ')}. File names: ${input.imageAttachments.map((i) => `${i.id}="${i.fileName}"`).join(', ')}.\n\nUser message: ${input.userContent}`,
        });
        for (const img of input.imageAttachments) {
          const url = img.inlineBase64
            ? `data:${img.mimeType};base64,${img.inlineBase64}`
            : `data:${img.mimeType};base64,${(await (await import('./storage')).readStoredFile(img.storagePath)).toString('base64')}`;
          items.push({ type: 'image_url', image_url: { url } });
        }
        let visionThinkStart = 0;
        let visionDeltaAt = 0;
        const res = await visionStream({
          items,
          system: systemPrompt,
          model: chosenModel,
          effort: input.effort,
          signal,
          onDelta: (t) => {
            if (visionThinkStart && !visionDeltaAt) {
              visionDeltaAt = Date.now();
              const sec = Math.max(1, Math.round((visionDeltaAt - visionThinkStart) / 1000));
              result.thoughtSeconds = sec;
              emit({ type: 'thought_done', seconds: sec });
            }
            result.content += t;
            emit({ type: 'delta', text: t });
          },
          onThinking: (t) => {
            if (!visionThinkStart) visionThinkStart = Date.now();
            result.thinking += t;
            emit({ type: 'thinking', text: t });
          },
        });
        if (visionThinkStart && !visionDeltaAt) {
          const sec = Math.max(1, Math.round((Date.now() - visionThinkStart) / 1000));
          result.thoughtSeconds = sec;
          emit({ type: 'thought_done', seconds: sec });
        }
        result.model = res.model;
        result.stopped = res.stopped;
        result.truncated = res.truncated;
        result.finishReason = res.finishReason ?? null;
        result.tokensIn = res.tokensIn;
        result.tokensOut = res.tokensOut;
        result.vision = { mode: 'direct', count: input.imageAttachments.length, processed: input.imageAttachments.length, failed: [] };
        return result;
      }

      // >12 images: controlled batching per spec
      emit({ type: 'status', stage: 'vision', label: `Analysing ${input.imageAttachments.length} images in batches` });
      const manifest = await buildImageManifest(input.imageAttachments, input.userContent, signal, {
        model: chosenModel,
        effort: input.effort,
        systemPrompt,
        onUsage: trackUtilityUsage,
      });
      imageManifest = manifest.manifest;
      result.vision = { mode: 'batched', count: input.imageAttachments.length, processed: manifest.processedCount, failed: manifest.failedIds, batches: manifest.batches };
    }

    // ---------- final text answer ----------
    const contextBlocks = [searchEvidence, docContext, codeContext, connectorContext, imageManifest && `## Attached images\n${imageManifest}`].filter(Boolean).join('\n\n');
    const continuation = input.continueFrom != null;
    const priorContent = input.continueFrom?.trim() ?? '';
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...trimmedHistory,
      ...(contextBlocks ? [{ role: 'system' as const, content: `Reference material for this turn:\n\n${contextBlocks}` }] : []),
    ];
    if (continuation) {
      // Assistant prefill + an explicit continuation instruction resumes the
      // exact response instead of asking the model to start a new answer.
      if (priorContent) messages.push({ role: 'assistant', content: priorContent });
      messages.push({
        role: 'user',
        content:
          'The assistant response above was cut off by the output limit. Continue it from the exact point where it stopped. Output only the continuation: do not repeat any earlier text, do not add a preamble such as "Sure" or "Continuing", and keep Markdown and code blocks seamless.',
      });
    } else {
      messages.push({ role: 'user', content: input.userContent });
    }

    emit({ type: 'status', stage: 'thinking', label: continuation ? 'Continuing response' : 'Preparing response' });
    let thinkStart = 0;
    let firstDeltaAt = 0;
    const res = await chatStream({
      messages,
      model: chosenModel,
      effort: input.effort,
      signal,
      onDelta: (t) => {
        if (thinkStart && !firstDeltaAt) {
          firstDeltaAt = Date.now();
          const sec = Math.max(1, Math.round((firstDeltaAt - thinkStart) / 1000));
          result.thoughtSeconds = sec;
          emit({ type: 'thought_done', seconds: sec });
        }
        result.content += t;
        emit({ type: 'delta', text: t });
      },
      onThinking: (t) => {
        if (!thinkStart) thinkStart = Date.now();
        result.thinking += t;
        emit({ type: 'thinking', text: t });
      },
    });
    if (thinkStart && !firstDeltaAt) {
      const sec = Math.max(1, Math.round((Date.now() - thinkStart) / 1000));
      result.thoughtSeconds = sec;
      emit({ type: 'thought_done', seconds: sec });
    }
    result.model = res.model;
    result.stopped = res.stopped;
    result.truncated = res.truncated;
    result.finishReason = res.finishReason ?? null;
    result.tokensIn = res.tokensIn;
    result.tokensOut = res.tokensOut;
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (signal.aborted) {
      result.stopped = true;
      return result;
    }
    const friendly = /NVIDIA_API_KEY|provider_config|nvidia api key is not configured/i.test(msg)
      ? 'The NVIDIA API key is not configured on this server. Add NVIDIA_API_KEY to .env and restart.'
      : msg;
    emit({ type: 'error', message: friendly, code: /rate.?limit|429/i.test(msg) ? 'rate_limited' : undefined });
    result.stopped = true;
    result.error = friendly;
    return result;
  }
}

function trimHistory(history: Array<{ role: 'user' | 'assistant'; content: string }>): Array<{ role: 'user' | 'assistant'; content: string }> {
  let out = history.slice(-HISTORY_MESSAGE_CAP);
  let total = out.reduce((s, m) => s + m.content.length, 0);
  while (total > HISTORY_CHAR_CAP && out.length > 2) {
    out = out.slice(1);
    total = out.reduce((s, m) => s + m.content.length, 0);
  }
  return out;
}
