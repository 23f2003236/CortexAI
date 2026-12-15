import { chatComplete, extractJson, chatStream, type ChatMessage } from './providers/nvidia';
import { webSearch, readPage, type WebSearchResult, type PageContent } from './providers/search';

/**
 * Deep Research: an iterative, real workflow.
 *   1. plan — the model decomposes the question into 3-4 sub-queries
 *   2. search — each sub-query runs against the live search API
 *   3. read — the most relevant, previously-unseen pages are fetched in full
 *   4. follow-up — the model identifies gaps and runs up to 2 more searches
 *   5. synthesize — a structured report is streamed with numbered citations
 * Progress is reported through SSE events; the user can cancel at any time
 * and partial work is reported honestly (never "completed" unless it is).
 */

export interface ResearchStep {
  at: string;
  kind: 'plan' | 'search' | 'read' | 'followup' | 'synthesize' | 'error';
  label: string;
  detail?: string;
}

export interface ResearchSource {
  url: string;
  title: string;
  hostName: string;
  date: string;
  snippet: string;
}

export interface ResearchHandlers {
  onStep: (step: ResearchStep) => void;
  onDelta?: (text: string) => void;
  onThinking?: (text: string) => void;
}

export interface ResearchOutcome {
  report: string;
  thinking?: string;
  thoughtSeconds?: number;
  stopped: boolean;
  sources: ResearchSource[];
  steps: ResearchStep[];
  searchesRun: number;
  pagesRead: number;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  error?: string;
}

const MAX_PAGES = 8;
const MAX_FOLLOWUPS = 2;

function now() {
  return new Date().toISOString();
}

export interface ResearchOptions {
  recencyDays?: number;
  /** User-selected model and effort for the synthesis step. */
  model?: string;
  effort?: string | null;
  /** Full persona/system prompt (custom instructions, memory, project rules). */
  systemPrompt?: string;
  /** Project knowledge, documents and recent conversation context. */
  extraContext?: string;
  /** Reports token usage of internal planning calls. */
  onUsage?: (usage: { prompt: number; completion: number }) => void;
}

export async function runResearch(
  query: string,
  signal: AbortSignal,
  handlers: ResearchHandlers,
  options: ResearchOptions = {},
): Promise<ResearchOutcome> {
  const { recencyDays, model, effort, systemPrompt, extraContext } = options;
  const steps: ResearchStep[] = [];
  const sources: ResearchSource[] = [];
  const seenUrls = new Set<string>();
  let searchesRun = 0;
  let pagesRead = 0;
  let stopped = false;
  let error: string | undefined;

  const step: ResearchHandlers['onStep'] = (s) => {
    steps.push(s);
    handlers.onStep(s);
  };

  const pageCache = new Map<string, PageContent>();

  async function searchAndCollect(q: string, num = 6): Promise<WebSearchResult[]> {
    try {
      const results = await webSearch(q, num, recencyDays);
      searchesRun++;
      step({ at: now(), kind: 'search', label: `Searched: “${q}”`, detail: `${results.length} results` });
      const fresh = results.filter((r) => !seenUrls.has(r.url));
      for (const r of fresh.slice(0, 4)) {
        seenUrls.add(r.url);
        sources.push({ url: r.url, title: r.title, hostName: r.hostName, date: r.date, snippet: r.snippet });
      }
      return fresh;
    } catch (e) {
      if (signal.aborted) throw e;
      step({ at: now(), kind: 'error', label: `Search skipped: ${e instanceof Error ? e.message.slice(0, 100) : 'unavailable'}`, detail: q.slice(0, 60) });
      return [];
    }
  }

  async function readTopPages(candidates: WebSearchResult[], count: number, signal: AbortSignal): Promise<void> {
    let read = 0;
    for (const r of candidates) {
      if (read >= count || pagesRead >= MAX_PAGES || signal.aborted) break;
      try {
        step({ at: now(), kind: 'read', label: `Reading: ${r.title || r.url}`, detail: r.hostName });
        const page = await readPage(r.url);
        pageCache.set(r.url, page);
        pagesRead++;
        read++;
      } catch (e) {
        step({ at: now(), kind: 'error', label: `Could not read ${r.hostName || r.url}: ${e instanceof Error ? e.message.slice(0, 120) : 'failed'}` });
      }
    }
  }

  try {
    // 1. Plan
    step({ at: now(), kind: 'plan', label: 'Planning research', detail: query.slice(0, 120) });
    const planPrompt: ChatMessage[] = [
      {
        role: 'system',
        content:
          (systemPrompt ? `${systemPrompt.slice(0, 6000)}\n\n---\n\n` : '') +
          'You are a research planner. Turn the user question into 3 focused English web-search queries (JSON array of strings only) covering foundations, mechanisms, and practical applications. Always expand ambiguous acronyms into full technical phrases (e.g. "ML" -> "machine learning algorithms", "DL" -> "deep learning neural networks"), and omit fluff like "like a pro" or "complete detailed".',
      },
      {
        role: 'user',
        content: `${extraContext ? `Context:\n${extraContext.slice(0, 8000)}\n\n` : ''}Question: ${query}`,
      },
    ];
    let subQueries: string[] = [];
    try {
      const planRaw = await chatComplete({ messages: planPrompt, json: true, signal, onUsage: options.onUsage });
      subQueries = extractJson<string[]>(planRaw) ?? [];
    } catch (err) {
      if (signal.aborted) throw err;
    }
    if (!Array.isArray(subQueries) || subQueries.length === 0) {
      subQueries = [query];
    }
    subQueries = subQueries.slice(0, 4).map((q) => String(q).slice(0, 220));

    // 2+3. Search & read
    for (const sq of subQueries) {
      if (signal.aborted) break;
      const results = await searchAndCollect(sq);
      await readTopPages(results, 2, signal);
    }

    // Build evidence context from pages actually read
    const buildEvidence = () => {
      const blocks: string[] = [];
      for (const [i, s] of sources.entries()) {
        const page = pageCache.get(s.url);
        if (page) {
          blocks.push(`[${i + 1}] TITLE: ${page.title}\nURL: ${page.url}\nPUBLISHED: ${page.publishedTime ?? s.date ?? 'unknown'}\nCONTENT:\n${page.text.slice(0, 6000)}`);
        } else {
          blocks.push(`[${i + 1}] TITLE: ${s.title}\nURL: ${s.url}\nPUBLISHED: ${s.date || 'unknown'}\nSNIPPET ONLY:\n${s.snippet}`);
        }
      }
      return blocks.join('\n\n=====\n\n');
    };

    // 4. Follow-ups for gaps
    if (!signal.aborted && sources.length > 0) {
      step({ at: now(), kind: 'followup', label: 'Checking for gaps' });
      const gapPrompt: ChatMessage[] = [
        { role: 'system', content: 'You are assessing research coverage. Given the question and collected evidence titles/snippets, decide whether important aspects are missing. Return JSON: {"followups": ["query1", "query2"]} (max 2, empty array if coverage is adequate).' },
        { role: 'user', content: `Question: ${query}\n\nCollected sources:\n${sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.snippet.slice(0, 160)}`).join('\n')}` },
      ];
      let followups: string[] = [];
      try {
        const gapRaw = await chatComplete({ messages: gapPrompt, json: true, signal, onUsage: options.onUsage });
        const gap = extractJson<{ followups?: string[] }>(gapRaw);
        followups = (gap?.followups ?? []).slice(0, MAX_FOLLOWUPS).map((f) => String(f).slice(0, 220));
      } catch (err) {
        if (signal.aborted) throw err;
      }
      for (const fq of followups) {
        if (signal.aborted) break;
        const results = await searchAndCollect(fq, 5);
        await readTopPages(results, 1, signal);
      }
    }

    // 5. Synthesize (streamed)
    if (signal.aborted) {
      stopped = true;
    } else {
      step({ at: now(), kind: 'synthesize', label: 'Writing the report', detail: `${searchesRun} searches, ${pagesRead} pages read, ${sources.length} sources` });
      const evidence = buildEvidence() || 'No external web pages could be retrieved; synthesize cleanly from domain expertise and state retrieval limitations clearly in ## Limitations.';
      const sys =
        'You are a world-class principal research analyst. Write a deep, authoritative Markdown report answering the user question directly and thoroughly. ' +
        'Ground claims with inline citations [1], [2] matching the numbered web evidence whenever those sources are relevant; ignore any off-topic or disambiguation noise that does not match the question, and complement sparse web snippets with rigorous verified domain mastery (formulas, algorithms, worked examples, architectures, trade-offs) instead of refusing to answer. ' +
        'Use this clear structure: ## Executive summary\n## Methodology\n## Core concepts & architecture\n## Detailed analysis\n## Practical implementation\n## Limitations\n## Sources\n. ' +
        'In "Limitations" state honestly what relied on retrieved pages vs established domain knowledge. ' +
        'In "Sources" list only the relevant cited sources as `[n] Title — host — url`.';
      const messages: ChatMessage[] = [
        { role: 'system', content: systemPrompt ? `${systemPrompt.slice(0, 6000)}\n\n---\n\n${sys}` : sys },
        ...(extraContext
          ? [{ role: 'system' as const, content: `Project, document and conversation context (respect it, but do not present it as web evidence):\n\n${extraContext.slice(0, 12_000)}` }]
          : []),
        { role: 'user', content: `Research question: ${query}\n\nEvidence collected (${sources.length} sources):\n\n${evidence}` },
      ];
      let thinkStart = 0;
      let firstDeltaAt = 0;
      const res = await chatStream({
        messages,
        model: model || undefined,
        effort: effort ?? 'high',
        signal,
        onDelta: (t) => {
          if (!firstDeltaAt && thinkStart) firstDeltaAt = Date.now();
          handlers.onDelta?.(t);
        },
        onThinking: (t) => {
          if (!thinkStart) thinkStart = Date.now();
          handlers.onThinking?.(t);
        },
      });
      const thoughtSeconds = thinkStart ? Math.max(1, Math.round(((firstDeltaAt || Date.now()) - thinkStart) / 1000)) : undefined;
      return {
        report: res.content,
        thinking: res.thinking,
        thoughtSeconds,
        stopped: res.stopped || signal.aborted,
        sources,
        steps,
        searchesRun,
        pagesRead,
        model: res.model,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
      };
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    if (!signal.aborted) {
      step({ at: now(), kind: 'error', label: `Research failed: ${error.slice(0, 200)}` });
    }
  }

  if (signal.aborted) stopped = true;

  // Cancellation or failure: persist what was gathered
  const partial = sources.length
    ? `## Research interrupted\n\n${error ? `Reason: ${error}\n\n` : ''}Before cancellation, ${searchesRun} search(es) were run and ${sources.length} source(s) were collected:\n\n${sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})`).join('\n')}`
    : `## Research interrupted\n\n${error ?? 'Cancelled before any sources were collected.'}`;

  return { report: partial, stopped, sources, steps, searchesRun, pagesRead, error };
}
