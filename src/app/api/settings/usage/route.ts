import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';

/** Real usage statistics from the database. No invented quotas or percentages. */
export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const uid = guard.user.id;

  const [chats, messages, artifacts, projects, memories, usageByKind, byModel, storageAgg] = await Promise.all([
    prisma.conversation.count({ where: { userId: uid } }),
    prisma.conversationMessage.count({ where: { conversation: { userId: uid } } }),
    prisma.artifact.count({ where: { userId: uid, isTemplate: false } }),
    prisma.project.count({ where: { userId: uid } }),
    prisma.memory.count({ where: { userId: uid } }),
    prisma.usageRecord.groupBy({ by: ['kind'], where: { userId: uid }, _count: { kind: true } }),
    prisma.usageRecord.groupBy({ by: ['model'], where: { userId: uid }, _count: { model: true }, _sum: { tokensIn: true, tokensOut: true } }),
    prisma.attachment.aggregate({ where: { userId: uid }, _sum: { size: true }, _count: { size: true } }),
  ]);

  return Response.json({
    chats,
    messages,
    artifacts,
    projects,
    memories,
    usageByKind: usageByKind.map((u) => ({ kind: u.kind, count: u._count.kind })),
    byModel: byModel
      .filter((m) => m.model)
      .map((m) => ({ model: m.model, count: m._count.model, tokensIn: m._sum.tokensIn ?? 0, tokensOut: m._sum.tokensOut ?? 0 })),
    storageBytes: storageAgg._sum.size ?? 0,
    fileCount: storageAgg._count.size ?? 0,
  });
}
