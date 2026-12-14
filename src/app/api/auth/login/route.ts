import { prisma } from '@/lib/db';
import { verifyPassword, createSession, sameOrigin, jsonError } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const ip = clientIp(req);

  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';

  if (!email || !password) return jsonError('Email and password are required', 400);

  // Brute-force protection: per-IP and per-account limits.
  const ipRl = rateLimit(`login:ip:${ip}`, 30, 15 * 60 * 1000);
  const acctRl = rateLimit(`login:acct:${email}`, 8, 15 * 60 * 1000);
  if (!ipRl.ok || !acctRl.ok) {
    return jsonError('Too many login attempts. Please wait a few minutes and try again.', 429);
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // Uniform error message — do not reveal whether the account exists.
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return jsonError('Invalid email or password', 401);
  }

  await createSession(user.id, req.headers.get('user-agent'));
  return Response.json({ user: { id: user.id, email: user.email, name: user.name } });
}
