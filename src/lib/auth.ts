import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { prisma } from './db';

export const SESSION_COOKIE = 'cortex_session';
const SESSION_DAYS = 30;

// ---------- password hashing (scrypt, per-user random salt) ----------

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [scheme, salt, hash] = stored.split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const candidate = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

// ---------- sessions ----------

export async function createSession(userId: string, userAgent?: string | null): Promise<string> {
  const token = randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: { id: sha256(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null },
  });
  const jar = await cookies();
  const isVercel = process.env.VERCEL === '1';
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isVercel, // enforce Secure cookies on Vercel HTTPS; keep HTTP localhost working locally
    path: '/',
    expires: expiresAt,
  });
  return token;
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  customInstructions: string | null;
  memoryEnabled: boolean;
  appearance: string;
  createdAt: Date;
};

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: sha256(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  const u = session.user;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    customInstructions: u.customInstructions,
    memoryEnabled: u.memoryEnabled,
    appearance: u.appearance,
    createdAt: u.createdAt,
  };
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { id: sha256(token) } }).catch(() => {});
  }
  jar.delete(SESSION_COOKIE);
}

// ---------- request guards ----------

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return Response.json({ error: message, ...extra }, { status });
}

/**
 * CSRF defense-in-depth: for state-changing requests, the Origin header (when
 * present) must match the Host the server serves for. Combined with
 * SameSite=Lax cookies this blocks cross-site form posts and fetches.
 */
export function sameOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = req.headers.get('origin');
  const secFetchSite = req.headers.get('sec-fetch-site');
  if (!origin) {
    // Browsers always attach Sec-Fetch-Site to initiated requests. Non-browser
    // clients (curl, server-to-server) send neither header. An Origin-less
    // browser request that is explicitly cross-site must be rejected.
    return !secFetchSite || secFetchSite === 'same-origin' || secFetchSite === 'none';
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const host = (req.headers.get('host') ?? '').toLowerCase();
    if (originHost === host) return true;
    // Forwarded hosts are only trusted when a proxy is explicitly configured;
    // otherwise a spoofed header would defeat this check.
    const trustProxy = process.env.CORTEX_TRUST_PROXY === '1' || process.env.VERCEL === '1';
    const forwarded = trustProxy
      ? (req.headers.get('x-forwarded-host') ?? '').split(',')[0].trim().toLowerCase()
      : '';
    return Boolean(forwarded) && originHost === forwarded;
  } catch {
    return false;
  }
}

/**
 * Absolute origin for links we hand back to the client (shares, password reset).
 * `CORTEX_PUBLIC_URL` wins; otherwise the request host is used only when it is
 * loopback or explicitly allow-listed in production. This blocks Host-header
 * injection into generated links.
 */
export function appOrigin(req: Request): string | null {
  const configured = (process.env.CORTEX_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  const trustProxy = process.env.CORTEX_TRUST_PROXY === '1' || process.env.VERCEL === '1';
  const forwarded = trustProxy
    ? (req.headers.get('x-forwarded-host') ?? '').split(',')[0].trim()
    : '';
  const candidate = forwarded || req.headers.get('host') || '';
  if (!candidate || !/^[a-z0-9.\-:[\]]+$/i.test(candidate)) return null;

  const allowed = (process.env.CORTEX_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.trim().toLowerCase());
  const lower = candidate.toLowerCase();
  const isLoopback = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(candidate);
  const isVercelDeployment = process.env.VERCEL === '1' && (vercelHosts.includes(lower) || /\.vercel\.app$/i.test(lower));
  if (process.env.NODE_ENV === 'production' && !isLoopback && !isVercelDeployment && !allowed.includes(lower)) {
    return null;
  }

  const proto = trustProxy
    ? (req.headers.get('x-forwarded-proto') ?? '').split(',')[0].trim().toLowerCase() === 'https' || process.env.VERCEL === '1'
      ? 'https'
      : 'http'
    : new URL(req.url).protocol === 'https:'
      ? 'https'
      : 'http';
  return `${proto}://${candidate}`;
}

export async function requireUser(req: Request): Promise<{ user: SessionUser } | { response: Response }> {
  if (!sameOrigin(req)) return { response: jsonError('Cross-origin request rejected', 403) };
  const user = await getSessionUser();
  if (!user) return { response: jsonError('Authentication required', 401) };
  return { user };
}
