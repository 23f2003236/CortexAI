import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { chatComplete } from '@/lib/providers/nvidia';
import { DEFAULT_MODEL, getModel } from '@/lib/providers/registry';
import { recordUsage } from '@/lib/titles';
import { z } from 'zod';

export const maxDuration = 300;

/**
 * AI-assisted selection edit for artifacts. The browser sends the selected
 * fragment and an instruction; the model returns only the replacement text and
 * the client applies it locally, so the user reviews before saving a version.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await prisma.artifact.findFirst({ where: { id, userId: guard.user.id } });
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = z
    .object({
      instruction: z.string().min(1).max(2000),
      selection: z.string().min(1).max(40_000),
      contextBefore: z.string().max(4000).optional(),
      contextAfter: z.string().max(4000).optional(),
      model: z.string().max(120).optional(),
    })
    .safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid edit request' }, { status: 400 });

  const patchModel = parsed.data.model ? getModel(parsed.data.model).id : DEFAULT_MODEL;
  try {
    const result = await chatComplete({
      model: patchModel,
      maxTokens: 4000,
      messages: [
        {
          role: 'system',
          content:
            `You are editing a selected fragment of a ${artifact.type} artifact. ` +
            'Rewrite ONLY the selected fragment according to the user instruction. ' +
            'Return the complete replacement fragment only — no explanation, no markdown fences, no surrounding document. ' +
            'Preserve the original indentation and coding style.',
        },
        {
          role: 'user',
          content:
            `Instruction: ${parsed.data.instruction}\n\n` +
            (parsed.data.contextBefore ? `Before selection:\n${parsed.data.contextBefore}\n\n` : '') +
            `Selected fragment:\n${parsed.data.selection}\n\n` +
            (parsed.data.contextAfter ? `After selection:\n${parsed.data.contextAfter}` : ''),
        },
      ],
      onUsage: (usage) => {
        void recordUsage(guard.user.id, 'artifact', patchModel, usage.prompt, usage.completion);
      },
    });
    let replacement = result.trim();
    const fence = replacement.match(/^```[\w-]*\n([\s\S]*?)\n```$/);
    if (fence) replacement = fence[1];
    return Response.json({ replacement });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Selection edit failed' }, { status: 502 });
  }
}
