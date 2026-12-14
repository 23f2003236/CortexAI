import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';

/** Full data export as a downloadable JSON file. */
export async function GET(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const [user, conversations, projects, artifacts, memories, assistants, scheduledTasks, connectors, usage] = await Promise.all([
    prisma.user.findUnique({ where: { id: guard.user.id }, select: { id: true, email: true, name: true, createdAt: true, customInstructions: true, memoryEnabled: true, appearance: true } }),
    prisma.conversation.findMany({
      where: { userId: guard.user.id },
      include: {
        messages: { orderBy: { createdAt: 'asc' }, select: { id: true, role: true, content: true, model: true, effort: true, createdAt: true } },
        branches: { orderBy: { createdAt: 'desc' }, select: { id: true, name: true, snapshot: true, createdAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.project.findMany({ where: { userId: guard.user.id }, include: { files: { select: { id: true, fileName: true, createdAt: true } } } }),
    prisma.artifact.findMany({ where: { userId: guard.user.id }, include: { versions: { select: { version: true, title: true, content: true, note: true, createdAt: true } } } }),
    prisma.memory.findMany({ where: { userId: guard.user.id } }),
    prisma.assistant.findMany({ where: { userId: guard.user.id }, orderBy: { updatedAt: 'desc' } }),
    prisma.scheduledTask.findMany({ where: { userId: guard.user.id }, orderBy: { createdAt: 'desc' } }),
    prisma.connector.findMany({
      where: { userId: guard.user.id },
      select: { id: true, name: true, type: true, url: true, config: true, enabled: true, createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.usageRecord.findMany({ where: { userId: guard.user.id }, orderBy: { createdAt: 'desc' }, take: 1000 }),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    product: 'CORTEX 5+',
    user,
    conversations,
    projects,
    artifacts,
    memories,
    assistants,
    scheduledTasks,
    connectors,
    usage,
  };

  const date = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="cortex-export-${date}.json"`,
    },
  });
}
