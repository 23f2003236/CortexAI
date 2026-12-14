import { PrismaClient } from '@prisma/client';

// Support standard Vercel Postgres / Neon marketplace env var aliases seamlessly.
if (!process.env.DATABASE_URL) {
  const fallback = process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL;
  if (fallback) process.env.DATABASE_URL = fallback;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.CORTEX_DB_LOG === '1' ? ['warn', 'error'] : ['error'],
  });

// Reuse singleton client across warm serverless invocations as well as local dev.
globalForPrisma.prisma = prisma;
