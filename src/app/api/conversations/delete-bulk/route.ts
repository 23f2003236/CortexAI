import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { deleteStoredFile } from '@/lib/storage';
import { z } from 'zod';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = z.object({ ids: z.array(z.string()).min(1).max(100) }).safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const conversations = await prisma.conversation.findMany({ where: { id: { in: parsed.data.ids }, userId: guard.user.id } });
  const ownedIds = conversations.map((c) => c.id);
  if (ownedIds.length === 0) return Response.json({ error: 'No matching conversations' }, { status: 404 });

  const atts = await prisma.attachment.findMany({
    where: { conversationId: { in: ownedIds }, userId: guard.user.id },
    select: { storagePath: true, thumbnailPath: true },
  });
  for (const a of atts) {
    await deleteStoredFile(a.storagePath);
    await deleteStoredFile(a.thumbnailPath);
  }

  await prisma.artifact.updateMany({ where: { conversationId: { in: ownedIds }, userId: guard.user.id }, data: { conversationId: null } });
  const result = await prisma.conversation.deleteMany({ where: { id: { in: ownedIds }, userId: guard.user.id } });
  return Response.json({ ok: true, deleted: result.count });
}
