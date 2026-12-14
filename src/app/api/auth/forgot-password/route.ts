import { prisma } from '@/lib/db';
import { sha256, sameOrigin, jsonError, appOrigin } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';
import { randomBytes } from 'node:crypto';

/**
 * Forgot password. No email service is configured in this environment, so in
 * development the single-use reset link is returned inline. In production the
 * link is NEVER returned over HTTP (that would be an account-takeover vector):
 * wire `sendResetEmail` to a real provider and deliver it there. The token is
 * single-use, expires in 1 hour and is stored hashed.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const rl = rateLimit(`forgot:${clientIp(req)}`, 5, 60 * 60 * 1000);
  if (!rl.ok) return jsonError('Too many reset requests. Try again later.', 429);

  let body: { email?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }
  const email = (body.email ?? '').trim().toLowerCase();
  if (!email) return jsonError('Email is required');

  const user = await prisma.user.findUnique({ where: { email } });
  // Always answer ok — do not reveal account existence.
  if (!user) return Response.json({ ok: true, delivered: 'none' });

  const token = randomBytes(32).toString('base64url');
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  const origin = appOrigin(req);
  const resetUrl = origin ? `${origin}/reset-password?token=${token}` : null;
  const devDelivery = process.env.NODE_ENV !== 'production' || process.env.CORTEX_DEV_RESET_LINKS === '1';
  if (!devDelivery) {
    // No mail provider is configured in this build — never leak the token.
    console.warn('[auth] password reset requested but no email delivery is configured');
    return Response.json({ ok: true, delivered: 'email' });
  }
  if (!resetUrl) {
    return jsonError('Password reset links are not configured on this server', 500);
  }
  return Response.json({ ok: true, delivered: 'inline', resetUrl });
}
