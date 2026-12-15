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

// Prefer direct postgres(ql):// URL over prisma+postgres:// so Prisma Client + db push work natively
const pgDirectUrl = candidates.find((u) => /^postgres(ql)?:\/\//i.test(u));
const dbUrl = pgDirectUrl || candidates[0] || '';
const isPostgres = /^postgres(ql)?:\/\//i.test(dbUrl);

if (process.env.VERCEL === '1' && !isPostgres) {
  console.error(
    '\n[vercel-build] ERROR: Direct PostgreSQL URL is missing!\n' +
      'Detected env vars: DATABASE_URL=' + (process.env.DATABASE_URL ? '[set]' : '[empty]') +
      ', POSTGRES_URL=' + (process.env.POSTGRES_URL ? '[set]' : '[empty]') + '\n' +
      'Click "Add" on Prisma Postgres in Vercel Integrations or set DATABASE_URL=postgresql://... in Environment Variables, then redeploy.\n',
  );
  process.exit(1);
}

const childEnv = { ...process.env, ...(dbUrl ? { DATABASE_URL: dbUrl } : {}) };

function run(cmd) {
  console.log(`[vercel-build] > ${cmd}`);
  execSync(cmd, { stdio: 'inherit', env: childEnv });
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
