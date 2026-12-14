import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

async function owned(userId: string, id: string) {
  return prisma.artifact.findFirst({ where: { id, userId }, include: { versions: { orderBy: { version: 'desc' } } } });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await owned(guard.user.id, id);
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  const shares = await prisma.shareToken.findFirst({ where: { artifactId: id, revokedAt: null } });
  return Response.json({ artifact, hasActiveShare: Boolean(shares) });
}

const patchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(1000).nullable().optional(),
  content: z.string().max(400_000).optional(),
  note: z.string().max(300).optional(),
  /** Targeted edits applied to the current content. */
  patches: z
    .array(z.object({ find: z.string().min(1).max(20_000), replace: z.string().max(400_000), all: z.boolean().optional() }))
    .max(50)
    .optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await owned(guard.user.id, id);
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const current = artifact.versions[0];
  let nextContent = parsed.data.content;
  if (nextContent === undefined && parsed.data.patches?.length) {
    let base = current?.content ?? '';
    for (const patch of parsed.data.patches) {
      if (!base.includes(patch.find)) {
        return Response.json({ error: 'Patch text not found in the current artifact' }, { status: 400 });
      }
      base = patch.all ? base.split(patch.find).join(patch.replace) : base.replace(patch.find, patch.replace);
    }
    if (base.length > 400_000) return Response.json({ error: 'Patched artifact is too large' }, { status: 400 });
    nextContent = base;
  }
  const hasContent = nextContent !== undefined;
  // Only a content change creates a version. A title/description edit must not
  // advance currentVersion without a matching version row.
  const newVersion = hasContent
    ? Math.max(artifact.currentVersion, current?.version ?? 0) + 1
    : artifact.currentVersion;

  const updated = await prisma.artifact.update({
    where: { id },
    data: {
      title: parsed.data.title?.trim() || artifact.title,
      description: parsed.data.description === undefined ? artifact.description : parsed.data.description?.trim() || null,
      ...(hasContent
        ? {
            currentVersion: newVersion,
            versions: {
              create: {
                version: newVersion,
                title: parsed.data.title?.trim() || artifact.title,
                content: nextContent!,
                note: parsed.data.note?.slice(0, 300) ?? 'Manual edit',
              },
            },
          }
        : {}),
    },
    include: { versions: { orderBy: { version: 'desc' } } },
  });
  return Response.json({ artifact: updated });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await owned(guard.user.id, id);
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  await prisma.artifact.delete({ where: { id } }); // versions + shares cascade
  return Response.json({ ok: true });
}
