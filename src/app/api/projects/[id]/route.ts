import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { deleteStoredFile } from '@/lib/storage';
import { z } from 'zod';

async function owned(userId: string, id: string) {
  return prisma.project.findFirst({ where: { id, userId } });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const project = await owned(guard.user.id, id);
  if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });

  const [files, conversations, artifacts] = await Promise.all([
    prisma.projectFile.findMany({ where: { projectId: id }, orderBy: { createdAt: 'desc' } }),
    prisma.conversation.findMany({
      where: { projectId: id, userId: guard.user.id, archived: false },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, pinned: true, updatedAt: true, _count: { select: { messages: true } } },
    }),
    prisma.artifact.findMany({ where: { projectId: id, userId: guard.user.id }, orderBy: { updatedAt: 'desc' }, take: 12 }),
  ]);

  return Response.json({ project, files, conversations, artifacts });
}

const patchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  icon: z.string().max(40).optional(),
  instructions: z.string().max(8000).nullable().optional(),
  archived: z.boolean().optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const project = await owned(guard.user.id, id);
  if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const updated = await prisma.project.update({
    where: { id },
    data: {
      ...parsed.data,
      description: parsed.data.description === undefined ? undefined : parsed.data.description?.trim() || null,
      instructions: parsed.data.instructions === undefined ? undefined : parsed.data.instructions?.trim() || null,
    },
  });
  return Response.json({ project: updated });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const project = await owned(guard.user.id, id);
  if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });

  const [pfiles, atts] = await Promise.all([
    prisma.projectFile.findMany({ where: { projectId: id, userId: guard.user.id }, select: { storagePath: true } }),
    prisma.attachment.findMany({ where: { conversation: { projectId: id }, userId: guard.user.id }, select: { storagePath: true, thumbnailPath: true } }),
  ]);
  for (const pf of pfiles) await deleteStoredFile(pf.storagePath);
  for (const a of atts) {
    await deleteStoredFile(a.storagePath);
    await deleteStoredFile(a.thumbnailPath);
  }

  // cascade removes conversations, files, chunks, artifacts
  await prisma.project.delete({ where: { id } });
  return Response.json({ ok: true });
}
