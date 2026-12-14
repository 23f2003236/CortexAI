import { prisma } from '@/lib/db';
import { sha256, hashPassword, sameOrigin, jsonError } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const rl = rateLimit(`reset:${clientIp(req)}`, 10, 60 * 60 * 1000);
  if (!rl.ok) return jsonError('Too many attempts. Try again later.', 429);

  let body: { token?: string; password?: string; confirmPassword?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }

  const token = (body.token ?? '').trim();
  if (!token) return jsonError('Reset token is missing');

  const password = body.password ?? '';
  if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return Response.json({ errors: { password: 'Password must be at least 8 characters with letters and numbers.' } }, { status: 400 });
  }
  if (password !== (body.confirmPassword ?? '')) {
    return Response.json({ errors: { confirmPassword: 'Passwords do not match.' } }, { status: 400 });
  }

  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    return jsonError('This reset link is invalid or has expired. Request a new one.', 400);
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash: hashPassword(password) } }),
    prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    // invalidate all sessions after a successful reset
    prisma.session.deleteMany({ where: { userId: record.userId } }),
  ]);

  return Response.json({ ok: true });
}
