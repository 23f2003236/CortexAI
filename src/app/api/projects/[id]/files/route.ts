import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { saveBuffer, sanitizeFileName, deleteStoredFile } from '@/lib/storage';
import { extractTextFromBuffer, isImageMime } from '@/lib/providers/extract';
import { chunkText } from '@/lib/rag';

/**
 * Project knowledge upload. Documents are extracted, chunked and stored for
 * BM25 retrieval. Ownership is enforced here so retrieval can never leak
 * across users or projects.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const project = await prisma.project.findFirst({ where: { id, userId: guard.user.id } });
  if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: 'Invalid upload payload' }, { status: 400 });
  }

  const files = form.getAll('files').filter((f): f is File => f instanceof File);
  if (files.length === 0) return Response.json({ error: 'No files provided' }, { status: 400 });
  if (files.length > 10) return Response.json({ error: 'Send at most 10 knowledge files per request' }, { status: 400 });

  const results = [];
  for (const file of files) {
    const fileName = sanitizeFileName(file.name || 'file');
    const mime = file.type || 'application/octet-stream';

    if (isImageMime(mime, fileName)) {
      results.push({ fileName, status: 'error', error: 'Images are not supported as project knowledge yet — use text documents.' });
      continue;
    }
    if (file.size > 30 * 1024 * 1024) {
      results.push({ fileName, status: 'error', error: 'File exceeds the 30MB limit.' });
      continue;
    }

    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const { storagePath } = await saveBuffer(guard.user.id, buf, fileName, mime);
      let projectFileId: string | null = null;

      try {
        const { text, truncated } = await extractTextFromBuffer(buf, fileName, mime);
        const chunks = chunkText(text);

        const projectFile = await prisma.projectFile.create({
          data: {
            projectId: id,
            userId: guard.user.id,
            fileName,
            mimeType: mime,
            size: file.size,
            storagePath,
            charCount: text.length,
            chunkCount: chunks.length,
            status: 'ready',
          },
        });
        projectFileId = projectFile.id;

        // chunk rows in batches
        for (let i = 0; i < chunks.length; i += 100) {
          await prisma.projectChunk.createMany({
            data: chunks.slice(i, i + 100).map((c, j) => ({
              fileId: projectFile.id,
              projectId: id,
              idx: i + j,
              text: c,
            })),
          });
        }

        results.push({
          id: projectFile.id,
          fileName,
          charCount: text.length,
          chunkCount: chunks.length,
          truncated,
          status: 'ready',
        });
      } catch (e) {
        // Never leave an orphaned binary or half-built knowledge entry behind
        // when extraction, chunking or DB insertion fails.
        if (projectFileId) {
          await prisma.projectChunk.deleteMany({ where: { fileId: projectFileId } }).catch(() => {});
          await prisma.projectFile.delete({ where: { id: projectFileId } }).catch(() => {});
        }
        await deleteStoredFile(storagePath);
        results.push({ fileName, status: 'error', error: e instanceof Error ? e.message : 'Processing failed' });
      }
    } catch (e) {
      results.push({ fileName, status: 'error', error: e instanceof Error ? e.message : 'Processing failed' });
    }
  }

  const okCount = results.filter((r) => r.status === 'ready').length;
  return Response.json({ results, okCount }, { status: okCount > 0 ? 201 : 422 });
}
