import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { normalizeConnectorUrl, serializeConnector } from '@/lib/connectors';
import { z } from 'zod';

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  type: z.enum(['github', 'webhook', 'mcp']).optional(),
  url: z.string().trim().min(1).max(1000).optional(),
  token: z.string().max(1000).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const existing = await prisma.connector.findFirst({ where: { id, userId: guard.user.id } });
  if (!existing) return Response.json({ error: 'Connector not found' }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid update' }, { status: 400 });

  const d = parsed.data;
  const nextType = (d.type ?? existing.type) as 'github' | 'webhook' | 'mcp';
  let nextUrl = existing.url;
  if (d.url !== undefined || d.type !== undefined) {
    try {
      nextUrl = normalizeConnectorUrl(nextType, d.url ?? existing.url);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : 'Invalid URL' }, { status: 400 });
    }
  }

  const updated = await prisma.connector.update({
    where: { id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.type !== undefined ? { type: d.type } : {}),
      ...(d.url !== undefined || d.type !== undefined ? { url: nextUrl } : {}),
      ...(d.token !== undefined ? { token: d.token?.trim() || null } : {}),
      ...(d.config !== undefined ? { config: JSON.stringify(d.config) } : {}),
      ...(d.enabled !== undefined ? { enabled: d.enabled } : {}),
    },
  });

  return Response.json({ connector: serializeConnector(updated) });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const existing = await prisma.connector.findFirst({ where: { id, userId: guard.user.id }, select: { id: true } });
  if (!existing) return Response.json({ error: 'Connector not found' }, { status: 404 });

  await prisma.connector.delete({ where: { id } });
  return Response.json({ ok: true });
}
