/**
 * In-memory sliding-window rate limiter.
 * Suitable for a single-instance deployment; for horizontal scaling swap the
 * store for Redis. Cleared on process restart by design.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) {
    const retryAfterMs = windowMs - (now - arr[0]);
    buckets.set(key, arr);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 10_000) {
    // opportunistic cleanup
    for (const [k, v] of buckets) {
      if (v.every((t) => now - t >= windowMs)) buckets.delete(k);
    }
  }
  return { ok: true, retryAfterSec: 0 };
}

export function clientIp(req: Request): string {
  // Forwarded headers are client-controlled unless a reverse proxy is known to
  // overwrite them. Trust them only when explicitly configured, and take the
  // right-most hop (the one appended by our proxy), never the client-supplied
  // left-most value.
  if (process.env.CORTEX_TRUST_PROXY !== '1' && process.env.VERCEL !== '1') return 'local';
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const hops = fwd
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }
  return req.headers.get('x-real-ip')?.trim() || 'local';
}
