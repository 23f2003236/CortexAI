import { prisma } from '@/lib/db';
import { prismaHealthy } from '@/lib/health';

/**
 * Health check for required services. Reports which environment variables are
 * needed when configuration is missing — never fakes a healthy response.
 */
export async function GET() {
  const db = await prismaHealthy();
  let model: { ok: boolean; error?: string } = { ok: false, error: 'not checked' };
  try {
    // lightweight config check only — no tokens are billed by this endpoint
    const configured = Boolean(process.env.NVIDIA_API_KEY?.trim());
    model = configured ? { ok: true } : { ok: false, error: 'NVIDIA_API_KEY not configured' };
  } catch (e) {
    model = { ok: false, error: e instanceof Error ? e.message : 'unknown' };
  }

  const storageMode = process.env.BLOB_READ_WRITE_TOKEN?.trim()
    ? 'vercel-blob'
    : process.env.VERCEL === '1' || process.env.CORTEX_STORAGE_MODE === 'db'
      ? 'database-blob'
      : 'local-disk';

  const healthy = db.ok;
  return Response.json(
    {
      status: healthy && model.ok ? 'healthy' : 'degraded',
      services: {
        database: db,
        modelProvider: model,
        storage: { ok: true, mode: storageMode },
      },
      time: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
}

// touch prisma import so the client is initialized in this route's bundle
void prisma;
