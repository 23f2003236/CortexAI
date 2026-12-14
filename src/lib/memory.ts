import { prisma } from './db';
import { chatComplete, extractJson } from './providers/nvidia';
import { UTILITY_MODEL } from './providers/registry';

/**
 * Automatic long-term memory.
 *
 * A small utility model reads memory-worthy user turns and returns concise,
 * standalone facts. Explicit requests ("remember that…", "set in memory…",
 * "yaad rakho…") always produce a deterministic fallback if the model is
 * unavailable, so the feature never silently drops a direct instruction.
 *
 * This module is never called from incognito chat and the caller must check
 * `user.memoryEnabled` first.
 */

const EXPLICIT_MEMORY =
  /\b(?:remember|memorize|memory|save\s+(?:this|that|it)|note\s+(?:this|that)|keep\s+in\s+mind|don'?t\s+forget|do\s+not\s+forget|yaad\s+rakh(?:o|na)?|memory\s+(?:me|mein))\b/i;

const MEMORY_CANDIDATE = new RegExp(
  [
    EXPLICIT_MEMORY.source,
    String.raw`my\s+name\s+is`,
    String.raw`i\s*(?:'m|am)\s+(?:a|an|from|based|working|studying|learning|preparing|building|pursuing|doing)\b`,
    String.raw`i\s+(?:live|work|study|learn|prefer|like|love|use|want|need|have|grew)\b`,
    String.raw`my\s+(?:goal|dream|job|role|profession|company|city|country|favorite|preferred|background|experience|age|birthday)\b`,
    String.raw`i(?:'ve| have)\s+(?:\d+\s+years?|been)\b`,
    String.raw`\b(?:mera|meri)\s+(?:naam|kaam|goal|role|company|city|shehar|pasand|age|birthday)\b`,
    String.raw`\bmain\s+(?:ek\s+)?[\p{L}\p{N}_]+(?:\s+[\p{L}\p{N}_]+){0,3}\s+(?:rehta|rehti|kaam|padhai|padhta|padhti|hoon|hun)\b`,
    String.raw`\bmujhe\s+[\p{L}\p{N}_]+(?:\s+[\p{L}\p{N}_]+){0,3}\s+(?:pasand|chahiye|prefer)\b`,
  ].join('|'),
  'iu',
);

/** True when the user explicitly asks the assistant to store something. */
export function looksLikeMemoryRequest(text: string): boolean {
  return EXPLICIT_MEMORY.test(text);
}

/** Broad pre-filter: skip the utility call unless the turn could hold a fact. */
export function shouldConsiderMemory(text: string): boolean {
  if (!text || text.length > 4000) return false;
  return MEMORY_CANDIDATE.test(text);
}

/** Best-effort removal of the command wrapper for deterministic fallback. */
function stripMemoryCommand(text: string): string {
  return text
    .replace(
      /^\s*(?:please\s+|pls\s+|can you\s+|could you\s+)?(?:set\s+(?:this|it|that)?\s*(?:in|to)\s+memory(?:\s+that)?|save\s+(?:this|that|it)?\s*(?:in|to)\s+memory(?:\s+that)?|add\s+(?:this|that|it)?\s*(?:in|to)\s+memory(?:\s+that)?|remember\s+(?:this|that)?\s*[:,]?\s*(?:that\s+)?|memorize\s+(?:this|that)?\s*[:,]?\s*(?:that\s+)?|note\s+(?:this|that)?\s*[:,]?\s*(?:that\s+)?|keep\s+in\s+mind\s+(?:that\s+)?|don'?t\s+forget\s+(?:that\s+)?|yaad\s+rakh(?:o|na)?\s*(?:ki\s+)?|memory\s+(?:me|mein)\s+(?:set\s+kar\s+do\s+(?:ki\s+)?)?)\s*/i,
      '',
    )
    .trim();
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function duplicateOf(fact: string, existing: string[]): boolean {
  const n = normalize(fact);
  if (!n) return true;
  return existing.some((e) => {
    const other = normalize(e);
    return Boolean(other) && (other === n || other.includes(n) || n.includes(other));
  });
}

function timeoutOrAbort(ms: number, parent?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (!parent) return timeout;
  const anyFn = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  if (anyFn) return anyFn.call(AbortSignal, [parent, timeout]);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (parent.aborted) controller.abort();
  else parent.addEventListener('abort', abort, { once: true });
  timeout.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

async function extractWithModel(
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  existing: string[],
  onUsage?: (usage: { prompt: number; completion: number }) => void,
  parentSignal?: AbortSignal,
): Promise<string[]> {
  const conversation = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 1200)}`)
    .join('\n');

  const messages = [
    {
      role: 'system' as const,
      content:
        'You maintain long-term memory for an AI assistant. Return JSON exactly as {"memories":["..."]}. ' +
        'Only store durable facts the user has stated about themselves: identity, location, work, studies, skills, goals, preferences, ongoing projects and constraints. ' +
        'If the user explicitly asks to remember something, include exactly that fact. ' +
        'Write each memory as a concise standalone first-person statement under 240 characters (for example: "I am preparing for AI engineering."). ' +
        'Never include questions, one-off tasks, temporary moods, or facts about the assistant. ' +
        'Do not duplicate a known memory. Return an empty array when nothing is worth keeping.',
    },
    {
      role: 'user' as const,
      content: `Known memories:\n${existing.length ? existing.map((m) => `- ${m}`).join('\n') : '(none)'}\n\nRecent conversation:\n${conversation || '(none)'}\n\nLatest user message:\n${message.slice(0, 4000)}`,
    },
  ];

  // Bolt is the usual utility model; Lightning keeps memory working during a
  // Bolt deployment outage. Both calls are bounded so chat is never blocked.
  const signal = timeoutOrAbort(20_000, parentSignal);
  let raw = '';
  try {
    raw = await chatComplete({ model: UTILITY_MODEL, messages, json: true, maxTokens: 700, signal, onUsage });
  } catch {
    if (parentSignal?.aborted) return [];
    raw = await chatComplete({
      model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      messages,
      json: true,
      maxTokens: 700,
      signal: timeoutOrAbort(20_000, parentSignal),
      onUsage,
    });
  }

  const parsed = extractJson<{ memories?: unknown[] }>(raw);
  if (!parsed || !Array.isArray(parsed.memories)) return [];
  return parsed.memories
    .filter((m): m is string => typeof m === 'string')
    .map((m) => m.replace(/\s+/g, ' ').trim())
    .filter((m) => m.length >= 2 && m.length <= 500);
}

/**
 * Extract and persist durable memories from a user turn. Returns the newly
 * saved statements so the route can emit them to the UI.
 */
export async function rememberFromMessage(opts: {
  userId: string;
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  signal?: AbortSignal;
  onUsage?: (usage: { prompt: number; completion: number }) => void;
}): Promise<string[]> {
  const text = opts.message?.trim() ?? '';
  if (!shouldConsiderMemory(text) || opts.signal?.aborted) return [];

  let existing: string[] = [];
  try {
    const rows = await prisma.memory.findMany({
      where: { userId: opts.userId },
      orderBy: { updatedAt: 'desc' },
      select: { content: true },
      take: 100,
    });
    existing = rows.map((m) => m.content);
  } catch {
    return [];
  }

  let facts: string[] = [];
  try {
    facts = await extractWithModel(text, opts.history ?? [], existing, opts.onUsage, opts.signal);
  } catch {
    // Fall through to the deterministic explicit-request fallback.
  }

  if (opts.signal?.aborted) return [];
  if (facts.length === 0 && looksLikeMemoryRequest(text)) {
    const fallback = stripMemoryCommand(text).replace(/\s+/g, ' ').trim();
    if (fallback.length >= 2) facts = [fallback.slice(0, 500)];
  }

  const saved: string[] = [];
  for (const fact of facts.slice(0, 5)) {
    if (duplicateOf(fact, existing)) continue;
    try {
      const memory = await prisma.memory.create({ data: { userId: opts.userId, content: fact.slice(0, 500) } });
      existing.push(memory.content);
      saved.push(memory.content);
    } catch {
      // A failed memory write must never break the chat response.
    }
  }
  return saved;
}
