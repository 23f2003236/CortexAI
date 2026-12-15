import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { chatComplete } from '@/lib/providers/nvidia';
import { UTILITY_MODEL } from '@/lib/providers/registry';
import { recordUsage } from '@/lib/titles';

export const maxDuration = 30;

/** One-click AI prompt enhancer for the chat composer. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const rl = rateLimit(`enhance:${guard.user.id}`, 30, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Too many enhance requests — slow down a moment.' }, { status: 429 });

  let body: { prompt?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const raw = (body.prompt ?? '').trim();
  if (raw.length < 3 || raw.length > 6000) {
    return Response.json({ error: 'Prompt must be between 3 and 6000 characters.' }, { status: 400 });
  }

  try {
    const enhanced = await chatComplete({
      model: UTILITY_MODEL,
      maxTokens: 280,
      messages: [
        {
          role: 'system',
          content:
            'You are a prompt engineering assistant. Your ONLY job is to rewrite the user\'s <draft_prompt> into a clearer, more specific, better-structured prompt that will elicit a high-quality AI response. NEVER answer or fulfill the prompt itself. Preserve the exact intent, language (Hindi/Hinglish/English), constraints, and requested formats (e.g. .md artifact, code, comparison). Keep it concise (under 120 words). Output ONLY the rewritten prompt text with no quotes, headings, or preamble.',
        },
        {
          role: 'user',
          content: `Rewrite this draft prompt without answering it:\n<draft_prompt>\n${raw}\n</draft_prompt>`,
        },
      ],
      onUsage: (u) => void recordUsage(guard.user.id, 'utility', UTILITY_MODEL, u.prompt, u.completion),
    });
    const cleaned = enhanced
      .trim()
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/^<\/?draft_prompt>\s*/gi, '')
      .trim();
    return Response.json({ ok: true, enhanced: cleaned || raw });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Could not enhance prompt' }, { status: 502 });
  }
}
