import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Build entrypoint for Vercel & production hosts.
 * When DATABASE_URL points to PostgreSQL (postgres:// or postgresql://),
 * switches Prisma datasource provider to "postgresql", generates the client,
 * pushes schema non-destructively (prisma db push), and runs next build.
 * Locally with SQLite (file:...), generates client and runs next build cleanly.
 */
const schemaPath = path.join(process.cwd(), 'prisma', 'schema.prisma');
const originalSchema = readFileSync(schemaPath, 'utf8');
const dbUrl = (process.env.DATABASE_URL ?? '').trim();
const isPostgres = /^postgres(ql)?:\/\//i.test(dbUrl);

function run(cmd) {
  console.log(`[vercel-build] > ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: process.env });
}

try {
  if (isPostgres) {
    console.log('[vercel-build] PostgreSQL DATABASE_URL detected — switching Prisma provider to postgresql');
    const pgSchema = originalSchema.replace(/provider\s*=\s*"sqlite"/, 'provider = "postgresql"');
    writeFileSync(schemaPath, pgSchema, 'utf8');
    run('npx prisma generate');
    run('npx prisma db push --skip-generate');
    try {
      run('node scripts/seed-templates.mjs');
    } catch (e) {
      console.warn('[vercel-build] Template seeding skipped/warned:', e?.message ?? e);
    }
  } else {
    console.log('[vercel-build] SQLite mode detected — generating Prisma client');
    run('npx prisma generate');
  }

  run('npx next build');
} finally {
  if (isPostgres) {
    // Keep working tree clean after build if run locally against a remote Postgres URL
    if (!process.env.VERCEL) {
      writeFileSync(schemaPath, originalSchema, 'utf8');
    }
  }
}
