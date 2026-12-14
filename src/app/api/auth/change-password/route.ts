import { prisma } from '@/lib/db';
import { requireUser, verifyPassword, hashPassword, jsonError, sameOrigin, destroySession } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const rl = rateLimit(`changepw:${guard.user.id}`, 6, 15 * 60 * 1000);
  if (!rl.ok) return jsonError('Too many attempts. Try again later.', 429);

  let body: { currentPassword?: string; newPassword?: string; confirmPassword?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }

  const user = await prisma.user.findUnique({ where: { id: guard.user.id } });
  if (!user) return jsonError('Authentication required', 401);

  if (!verifyPassword(body.currentPassword ?? '', user.passwordHash)) {
    return Response.json({ errors: { currentPassword: 'Current password is incorrect.' } }, { status: 400 });
  }
  const newPassword = body.newPassword ?? '';
  if (newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    return Response.json({ errors: { newPassword: 'New password must be at least 8 characters with letters and numbers.' } }, { status: 400 });
  }
  if (newPassword !== (body.confirmPassword ?? '')) {
    return Response.json({ errors: { confirmPassword: 'Passwords do not match.' } }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(newPassword) } }),
    // invalidate every other session for security
    prisma.session.deleteMany({ where: { userId: user.id } }),
  ]);
  // Clear the current browser cookie as well; otherwise it points at a deleted
  // session and the user appears half-signed-in.
  await destroySession();

  return Response.json({ ok: true, note: 'All sessions were signed out. Please sign in again.' });
}
