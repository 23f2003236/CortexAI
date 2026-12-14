import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';

/** "Use as template": copies the template content into the user's library. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const template = await prisma.artifact.findFirst({ where: { id, isTemplate: true }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
  if (!template) return Response.json({ error: 'Template not found' }, { status: 404 });

  const artifact = await prisma.artifact.create({
    data: {
      userId: guard.user.id,
      title: template.title,
      description: template.description,
      type: template.type,
      category: template.category,
      currentVersion: 1,
      versions: { create: { version: 1, title: template.title, content: template.versions[0]?.content ?? '', note: `Created from template "${template.title}"` } },
    },
  });
  return Response.json({ artifact }, { status: 201 });
}
