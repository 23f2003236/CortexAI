import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { deleteStoredFile } from '@/lib/storage';

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const attachment = await prisma.attachment.findFirst({ where: { id, userId: guard.user.id } });
  if (!attachment) return Response.json({ error: 'Attachment not found' }, { status: 404 });

  await prisma.attachment.delete({ where: { id } });
  await deleteStoredFile(attachment.storagePath);
  await deleteStoredFile(attachment.thumbnailPath);
  return Response.json({ ok: true });
}
