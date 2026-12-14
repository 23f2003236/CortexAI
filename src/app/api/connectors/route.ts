import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { normalizeConnectorUrl, serializeConnector } from '@/lib/connectors';
import { z } from 'zod';

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(['github', 'webhook', 'mcp']),
  url: z.string().trim().min(1).max(1000),
  token: z.string().max(1000).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
});

export async function GET(req: Request) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const connectors = await prisma.connector.findMany({
    where: { userId: guard.user.id },
    orderBy: [{ enabled: 'desc' }, { updatedAt: 'desc' }],
  });
  return Response.json({ connectors: connectors.map(serializeConnector) });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const count = await prisma.connector.count({ where: { userId: guard.user.id } });
  if (count >= 25) return Response.json({ error: 'Maximum of 25 connectors reached' }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid connector' }, { status: 400 });

  const d = parsed.data;
  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeConnectorUrl(d.type, d.url);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Invalid URL' }, { status: 400 });
  }

  const created = await prisma.connector.create({
    data: {
      userId: guard.user.id,
      name: d.name,
      type: d.type,
      url: normalizedUrl,
      token: d.token?.trim() || null,
      config: d.config ? JSON.stringify(d.config) : null,
      enabled: d.enabled ?? true,
    },
  });

  return Response.json({ connector: serializeConnector(created) }, { status: 201 });
}
