import { prisma } from './db';
import { chatComplete } from './providers/nvidia';
import { UTILITY_MODEL } from './providers/registry';

/**
 * Rolling long-chat summariser.
 *
 * Every conversation keeps the last RECENT_MESSAGES verbatim. Older turns are
 * folded into a compact summary stored on the conversation row, so long chats
 * keep their decisions/facts without resending the whole transcript to the
 * model. The summary is refreshed only when enough new turns have accumulated.
 */

export const SUMMARY_RECENT_MESSAGES = 16;
const SUMMARY_TRIGGER = 6;
const MIN_FIRST_SUMMARY = 10;
const MAX_TRANSCRIPT_CHARS = 38_000;

export interface SummaryMessage {
  id: string;
  role: string;
  content: string;
}

export interface RollingSummaryState {
  summary: string | null;
  summaryMessageId: string | null;
  /** First index of the verbatim recent window. */
  cutoff: number;
  refreshed: boolean;
}

export async function refreshRollingSummary(
  conversationId: string,
  messages: SummaryMessage[],
  current: { summary: string | null; summaryMessageId: string | null },
  signal?: AbortSignal,
  onUsage?: (usage: { prompt: number; completion: number }) => void,
): Promise<RollingSummaryState> {
  const cutoff = Math.max(0, messages.length - SUMMARY_RECENT_MESSAGES);
  const priorIndex = current.summaryMessageId
    ? messages.findIndex((m) => m.id === current.summaryMessageId)
    : -1;
  const base = priorIndex + 1;
  const fresh = cutoff - base;
  const needed = current.summary ? SUMMARY_TRIGGER : MIN_FIRST_SUMMARY;
  if (cutoff <= 0 || fresh < needed) {
    return { summary: current.summary, summaryMessageId: current.summaryMessageId, cutoff: Math.max(0, base), refreshed: false };
  }

  const transcript: string[] = [];
  let used = 0;
  // Walk backwards from the cutoff so the most recent pre-window turns are
  // always represented, then restore chronological order.
  for (let i = cutoff - 1; i >= base; i--) {
    const m = messages[i];
    const text = m.content.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const block = `${m.role === 'user' ? 'User' : 'Assistant'}: ${text.slice(0, 1400)}`;
    if (used + block.length > MAX_TRANSCRIPT_CHARS) break;
    transcript.unshift(block);
    used += block.length;
  }
  if (transcript.length === 0) {
    return { summary: current.summary, summaryMessageId: current.summaryMessageId, cutoff: Math.max(0, base), refreshed: false };
  }

  try {
    const summary = await chatComplete({
      model: UTILITY_MODEL,
      maxTokens: 900,
      signal,
      onUsage,
      messages: [
        {
          role: 'system',
          content:
            'You maintain a rolling memory of a long conversation. Merge the existing summary with the new turns into one compact brief (max 1600 characters). ' +
            'Preserve: user goals and constraints, decisions agreed, factual details (names, numbers, dates), open questions and tasks, and artifact/file titles. ' +
            'Do not invent facts. Write plain text with short labelled bullets. Do not mention that this is a summary request.',
        },
        {
          role: 'user',
          content: `Existing summary:\n${current.summary ?? '(none — this is the first summary)'}\n\nNew turns:\n${transcript.join('\n')}`,
        },
      ],
    });
    const clean = summary.trim().slice(0, 2400);
    if (!clean) return { summary: current.summary, summaryMessageId: current.summaryMessageId, cutoff: Math.max(0, base), refreshed: false };

    const lastCovered = messages[cutoff - 1]?.id ?? null;
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { summary: clean, summaryMessageId: lastCovered, summaryUpdatedAt: new Date() },
    });
    return { summary: clean, summaryMessageId: lastCovered, cutoff, refreshed: true };
  } catch {
    // Utility failure must never block the chat; fall back to existing state.
    return { summary: current.summary, summaryMessageId: current.summaryMessageId, cutoff: Math.max(0, base), refreshed: false };
  }
}
