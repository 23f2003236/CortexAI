import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { chatComplete } from '@/lib/providers/nvidia';
import { MODELS, DEFAULT_MODEL, UTILITY_MODEL } from '@/lib/providers/registry';
import { recordUsage } from '@/lib/titles';
import { z } from 'zod';

export const maxDuration = 300;

/**
 * Arena mode: the same prompt goes to two models in parallel, and each answer
 * is returned with its latency. No conversation is persisted; the point is
 * side-by-side comparison of live NVIDIA models.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const limited = rateLimit(`arena:${guard.user.id}`, 20, 60_000);
  if (!limited.ok) return Response.json({ error: 'Too many arena runs — wait a moment.' }, { status: 429 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = z
    .object({
      prompt: z.string().min(1).max(20_000),
      modelA: z.string().max(120).optional(),
      modelB: z.string().max(120).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const valid = new Set(MODELS.map((m) => m.id));
  const pick = (id: string | undefined) => (id && valid.has(id) ? id : DEFAULT_MODEL);
  const { prompt } = parsed.data;
  const userId = guard.user.id;
  const modelA = pick(parsed.data.modelA);
  let modelB = pick(parsed.data.modelB);
  if (modelA === modelB) {
    modelB = MODELS.find((m) => m.id !== modelA)?.id ?? UTILITY_MODEL;
  }

  async function run(model: string) {
    const started = Date.now();
    const usage = { prompt: 0, completion: 0 };
    try {
      const text = await chatComplete({
        model,
        maxTokens: 4096,
        messages: [
          { role: 'system', content: 'You are a concise, capable assistant. Answer the user directly in Markdown.' },
          { role: 'user', content: prompt },
        ],
        onUsage: (u) => {
          usage.prompt = u.prompt;
          usage.completion = u.completion;
        },
      });
      void recordUsage(userId, 'arena', model, usage.prompt, usage.completion);
      return { model, text, ms: Date.now() - started, tokens: usage.completion };
    } catch (e) {
      return { model, text: '', error: e instanceof Error ? e.message : 'Generation failed', ms: Date.now() - started, tokens: 0 };
    }
  }

  const [a, b] = await Promise.all([run(modelA), run(modelB)]);
  return Response.json({ a, b });
}
