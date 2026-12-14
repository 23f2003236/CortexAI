import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { testConnector } from '@/lib/connectors';

/** Test live reachability (GitHub metadata, MCP tools/list, or Webhook response). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const connector = await prisma.connector.findFirst({ where: { id, userId: guard.user.id } });
  if (!connector) return Response.json({ error: 'Connector not found' }, { status: 404 });

  try {
    const result = await testConnector(connector);
    return Response.json(result, { status: result.ok ? 200 : 502 });
  } catch (e) {
    return Response.json({ ok: false, summary: e instanceof Error ? e.message : 'Test failed' }, { status: 502 });
  }
}
