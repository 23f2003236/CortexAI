import { PrismaClient } from '@prisma/client';

/**
 * Prefer a direct postgres:// / postgresql:// URL when available (e.g. Vercel's
 * Prisma Postgres or Neon integrations inject POSTGRES_URL alongside
 * prisma+postgres:// DATABASE_URL). Also covers POSTGRES_PRISMA_URL / custom storage prefixes.
 */
function resolveDatabaseUrl(): string | undefined {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.POSTGRES_URL,
    process.env.STORAGE_POSTGRES_URL,
    process.env.STORAGE_DATABASE_URL,
    ...Object.entries(process.env)
      .filter(([k]) => /^(?:.*_)?(?:DATABASE_URL|POSTGRES.*URL|DIRECT_URL)$/i.test(k))
      .map(([, v]) => v),
  ]
    .map((v) => (v ?? '').trim())
    .filter(Boolean);

  return candidates.find((u) => /^postgres(ql)?:\/\//i.test(u)) ?? candidates[0];
}

const resolvedUrl = resolveDatabaseUrl();
if (resolvedUrl && (!process.env.DATABASE_URL || !/^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL))) {
  if (/^postgres(ql)?:\/\//i.test(resolvedUrl) || !process.env.DATABASE_URL) {
    process.env.DATABASE_URL = resolvedUrl;
  }
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(resolvedUrl && /^postgres(ql)?:\/\//i.test(resolvedUrl) ? { datasourceUrl: resolvedUrl } : {}),
    log: process.env.CORTEX_DB_LOG === '1' ? ['warn', 'error'] : ['error'],
  });

// Reuse singleton client across warm serverless invocations as well as local dev.
globalForPrisma.prisma = prisma;
