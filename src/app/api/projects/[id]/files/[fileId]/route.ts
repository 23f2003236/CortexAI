import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { deleteStoredFile } from '@/lib/storage';

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string; fileId: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id, fileId } = await ctx.params;

  const file = await prisma.projectFile.findFirst({ where: { id: fileId, projectId: id, userId: guard.user.id } });
  if (!file) return Response.json({ error: 'File not found' }, { status: 404 });

  await prisma.projectFile.delete({ where: { id: fileId } }); // chunks cascade
  await deleteStoredFile(file.storagePath);
  return Response.json({ ok: true });
}
