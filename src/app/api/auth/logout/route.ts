import { destroySession, sameOrigin, jsonError } from '@/lib/auth';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  await destroySession();
  return Response.json({ ok: true });
}
