import { tickDueTasks } from '@/lib/scheduler';

export const maxDuration = 60;

/**
 * Vercel Cron endpoint to execute due scheduled tasks in serverless deployments.
 * Set CRON_SECRET in Vercel env vars for bearer authentication; Vercel's cron
 * runner sends `Authorization: Bearer <CRON_SECRET>` automatically.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get('authorization');

  if (secret) {
    if (auth !== `Bearer ${secret}`) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === 'production' && req.headers.get('x-vercel-cron') !== '1') {
    return Response.json({ error: 'CRON_SECRET is required for unauthenticated cron triggers' }, { status: 401 });
  }

  const ran = await tickDueTasks();
  return Response.json({ ok: true, executed: ran, at: new Date().toISOString() });
}
