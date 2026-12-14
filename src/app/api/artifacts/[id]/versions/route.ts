import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { z } from 'zod';

// GET version history
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const artifact = await prisma.artifact.findFirst({ where: { id, userId: guard.user.id } });
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  const versions = await prisma.artifactVersion.findMany({
    where: { artifactId: id },
    orderBy: { version: 'desc' },
    select: { id: true, version: true, title: true, note: true, createdAt: true },
  });
  return Response.json({ versions });
}

// restore an older version (creates a NEW version with that content)
const restoreSchema = z.object({ versionId: z.string() });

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
  const parsed = restoreSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: 'Invalid body' }, { status: 400 });

  const source = await prisma.artifactVersion.findFirst({ where: { id: parsed.data.versionId, artifactId: id } });
  if (!source) return Response.json({ error: 'Version not found' }, { status: 404 });

  const newVersion = artifact.currentVersion + 1;
  const updated = await prisma.artifact.update({
    where: { id },
    data: {
      currentVersion: newVersion,
      versions: {
        create: {
          version: newVersion,
          title: source.title,
          content: source.content,
          note: `Restored from version ${source.version}`,
        },
      },
    },
    include: { versions: { orderBy: { version: 'desc' } } },
  });
  return Response.json({ artifact: updated });
}
