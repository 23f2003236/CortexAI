import { prisma } from '@/lib/db';
import { requireUser, jsonError, sameOrigin } from '@/lib/auth';

const APPEARANCES = new Set([
  'midnight', 'obsidian', 'nord', 'emerald', 'ocean', 'crimson', 'cyber',
  'dark', 'sepia', 'light', 'system',
]);

export async function PATCH(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  let body: { name?: string; customInstructions?: string; appearance?: string; memoryEnabled?: boolean };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }

  const data: Record<string, string | boolean | null> = {};
  if (typeof body.name === 'string') {
    const name = body.name.trim();
    if (name.length < 2 || name.length > 80) return jsonError('Name must be 2-80 characters', 400);
    data.name = name;
  }
  if (typeof body.customInstructions === 'string') {
    if (body.customInstructions.length > 4000) return jsonError('Custom instructions are limited to 4000 characters', 400);
    data.customInstructions = body.customInstructions.trim() || null;
  }
  if (typeof body.appearance === 'string') {
    if (!APPEARANCES.has(body.appearance)) return jsonError('Invalid appearance value', 400);
    data.appearance = body.appearance;
  }
  if (typeof body.memoryEnabled === 'boolean') {
    data.memoryEnabled = body.memoryEnabled;
  }

  const user = await prisma.user.update({
    where: { id: guard.user.id },
    data,
    select: { id: true, email: true, name: true, customInstructions: true, appearance: true, memoryEnabled: true },
  });
  return Response.json({ user });
}
