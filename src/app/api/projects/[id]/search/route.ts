import { retrieveFromProject } from '@/lib/rag';
import { requireUser } from '@/lib/auth';

/** Live retrieval preview for a project (used by the knowledge UI and tests). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const url = new URL(req.url);
  const q = url.searchParams.get('q') ?? '';
  if (!q.trim()) return Response.json({ results: [] });

  try {
    const retrieved = await retrieveFromProject(id, guard.user.id, q, 8);
    return Response.json({ results: retrieved });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : 'Retrieval failed' }, { status: 400 });
  }
}
