import { prisma } from '@/lib/db';
import { requireUser, verifyPassword, destroySession, jsonError, sameOrigin } from '@/lib/auth';
import { deleteStoredFile } from '@/lib/storage';
import { join } from 'node:path';
import { readdir } from 'node:fs/promises';

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return jsonError('Cross-origin request rejected', 403);
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  let body: { password?: string };
  try {
    body = await req.json();
  } catch {
    return jsonError('Invalid request body');
  }
  const user = await prisma.user.findUnique({ where: { id: guard.user.id } });
  if (!user || !verifyPassword(body.password ?? '', user.passwordHash)) {
    return Response.json({ errors: { password: 'Password is incorrect.' } }, { status: 400 });
  }

  const uid = user.id;

  // remove stored files from disk (DB rows cascade)
  const dirs = [join(process.cwd(), '.data', 'uploads', uid)];
  for (const dir of dirs) {
    await readdir(dir).then(async (files) => {
      for (const f of files) await deleteStoredFile(join(dir, f));
    }).catch(() => {});
  }

  await prisma.user.delete({ where: { id: uid } });
  await destroySession();
  return Response.json({ ok: true });
}
