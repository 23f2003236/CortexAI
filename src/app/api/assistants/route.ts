import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { z } from 'zod';

const assistantSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(400).nullable().optional(),
  emoji: z.string().max(8).optional(),
  model: z.string().max(120).nullable().optional(),
  effort: z.string().max(20).nullable().optional(),
  systemPrompt: z.string().min(1).max(20_000),
  webSearch: z.boolean().optional(),
  starters: z.array(z.string().max(500)).max(6).optional(),
  isPublic: z.boolean().optional(),
});

/** List the user's assistants plus public gallery entries from other users. */
export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const assistants = await prisma.assistant.findMany({
    where: { OR: [{ userId: guard.user.id }, { isPublic: true }] },
    orderBy: [{ userId: 'desc' }, { updatedAt: 'desc' }],
    select: {
      id: true, userId: true, name: true, description: true, emoji: true, model: true,
      effort: true, webSearch: true, starters: true, isPublic: true, createdAt: true, updatedAt: true,
      _count: { select: { conversations: true } },
    },
  });
  return Response.json({
    assistants: assistants.map((a) => ({
      ...a,
      own: a.userId === guard.user.id,
      starters: a.starters ? JSON.parse(a.starters) : [],
    })),
  });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const rl = rateLimit(`assistant-create:${guard.user.id}`, 20, 60_000);
  if (!rl.ok) return Response.json({ error: 'Too many assistants created — wait a moment.' }, { status: 429 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = assistantSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid body' }, { status: 400 });
  const data = parsed.data;
  const assistant = await prisma.assistant.create({
    data: {
      userId: guard.user.id,
      name: data.name.trim(),
      description: data.description?.trim() || null,
      emoji: data.emoji || '✨',
      model: data.model || null,
      effort: data.effort || null,
      systemPrompt: data.systemPrompt,
      webSearch: data.webSearch ?? false,
      starters: data.starters?.length ? JSON.stringify(data.starters.filter((s) => s.trim())) : null,
      isPublic: data.isPublic ?? false,
    },
  });
  return Response.json({ assistant }, { status: 201 });
}
