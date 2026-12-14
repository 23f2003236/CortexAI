import { prisma } from './db';
import { chatComplete, type TokenUsage } from './providers/nvidia';
import { UTILITY_MODEL } from './providers/registry';

/** Real generated titles via the utility model; deterministic fallback otherwise. */
export async function generateConversationTitle(
  firstMessage: string,
  assistantSnippet: string,
  signal?: AbortSignal,
  onUsage?: (usage: TokenUsage) => void,
): Promise<string> {
  try {
    const raw = await chatComplete({
      model: UTILITY_MODEL,
      messages: [
        { role: 'system', content: 'Generate a short conversation title (3-6 words, no quotes, no trailing period, title case). It must describe the topic.' },
        { role: 'user', content: `User: ${firstMessage.slice(0, 400)}\n\nAssistant: ${assistantSnippet.slice(0, 400)}` },
      ],
      signal,
      onUsage,
    });
    const title = raw.trim().replace(/^["'#\s]+|["'.\s]+$/g, '').split('\n')[0].slice(0, 80);
    if (title && title.length >= 3) return title;
  } catch {
    // fall through to deterministic title
  }
  return fallbackTitle(firstMessage);
}

export function fallbackTitle(firstMessage: string): string {
  const clean = firstMessage.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New conversation';
  return clean.slice(0, 48) + (clean.length > 48 ? '…' : '');
}

export async function recordUsage(userId: string, kind: string, model?: string, tokensIn?: number, tokensOut?: number) {
  try {
    await prisma.usageRecord.create({
      data: { userId, kind, model: model ?? null, tokensIn: tokensIn ?? null, tokensOut: tokensOut ?? null },
    });
  } catch {
    // usage tracking must never break the main flow
  }
}

export function detectUrls(text: string): string[] {
  const re = /https?:\/\/[^\s<>"')\]]+/g;
  const matches = text.match(re) ?? [];
  const out: string[] = [];
  for (const m of matches) {
    try {
      const u = new URL(m);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.push(m.replace(/[.,;]+$/, ''));
    } catch {
      // ignore
    }
    if (out.length >= 3) break;
  }
  return out;
}
