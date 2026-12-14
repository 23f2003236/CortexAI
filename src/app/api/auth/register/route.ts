import { prisma } from '@/lib/db';
import { hashPassword, createSession, sameOrigin, jsonError } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const rl = rateLimit(`register:${clientIp(req)}`, 20, 60 * 60 * 1000);
  if (!rl.ok) return jsonError('Too many registration attempts. Try again later.', 429, { retryAfter: rl.retryAfterSec });

  let body: { name?: string; email?: string; password?: string; confirmPassword?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }

  const name = (body.name ?? '').trim();
  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  const confirmPassword = body.confirmPassword ?? '';

  const errors: Record<string, string> = {};
  if (name.length < 2 || name.length > 80) errors.name = 'Name must be 2-80 characters.';
  if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
  if (password.length < 8) errors.password = 'Password must be at least 8 characters.';
  else if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) errors.password = 'Password must include letters and numbers.';
  if (password !== confirmPassword) errors.confirmPassword = 'Passwords do not match.';
  if (Object.keys(errors).length > 0) return Response.json({ errors }, { status: 400 });

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return Response.json({ errors: { email: 'An account with this email already exists.' } }, { status: 409 });

  const user = await prisma.user.create({
    data: { email, name, passwordHash: hashPassword(password), appearance: 'midnight' },
    select: { id: true, email: true, name: true },
  });

  await createSession(user.id, req.headers.get('user-agent'));
  return Response.json({ user }, { status: 201 });
}
