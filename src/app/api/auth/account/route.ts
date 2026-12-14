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

  // Collect all stored attachments & project files before cascading DB rows
  const [atts, pfiles] = await Promise.all([
    prisma.attachment.findMany({ where: { userId: uid }, select: { storagePath: true, thumbnailPath: true } }),
    prisma.projectFile.findMany({ where: { userId: uid }, select: { storagePath: true } }),
  ]);
  for (const a of atts) {
    await deleteStoredFile(a.storagePath);
    await deleteStoredFile(a.thumbnailPath);
  }
  for (const pf of pfiles) {
    await deleteStoredFile(pf.storagePath);
  }

  // Also sweep local dev directory if any orphaned local files exist
  if (process.env.VERCEL !== '1') {
    const dir = join(/*turbopackIgnore: true*/ process.cwd(), '.data', 'uploads', uid);
    await readdir(/*turbopackIgnore: true*/ dir).then(async (files) => {
      for (const f of files) await deleteStoredFile(join(/*turbopackIgnore: true*/ dir, f));
    }).catch(() => {});
  }

  await prisma.user.delete({ where: { id: uid } });
  await destroySession();
  return Response.json({ ok: true });
}
