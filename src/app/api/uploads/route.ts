import { prisma } from '@/lib/db';
import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { saveBuffer, generateThumbnailFromBuffer, sanitizeFileName, deleteStoredFile } from '@/lib/storage';
import { extractTextFromBuffer, isImageMime, MAX_EXTRACT_CHARS } from '@/lib/providers/extract';

export const maxDuration = 60;

/**
 * Upload endpoint. One or many files per request (the client sends them in
 * small batches with per-file progress). Limits:
 *   - images: 12MB each, up to 100 per conversation (enforced client-side
 *     counter + re-checked when the message is sent)
 *   - documents: 30MB each, text extracted immediately
 * Everything is stored on disk with metadata in the database — never binaries
 * in DB rows.
 */

const IMAGE_MAX = 12 * 1024 * 1024;
const DOC_MAX = 30 * 1024 * 1024;

const DOC_EXTS = ['pdf', 'docx', 'txt', 'md', 'markdown', 'csv', 'json', 'html', 'htm', 'xml', 'xlsx', 'xls', 'ts', 'tsx', 'js', 'jsx', 'py', 'java', 'c', 'cpp', 'h', 'go', 'rs', 'rb', 'php', 'sql', 'yml', 'yaml', 'css'];

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const user = guard.user;

  const rl = rateLimit(`upload:${user.id}`, 200, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Too many uploads in a minute. Please wait a moment.' }, { status: 429 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: 'Invalid upload payload' }, { status: 400 });
  }

  const conversationId = (form.get('conversationId') as string | null)?.trim() || null;
  const projectId = (form.get('projectId') as string | null)?.trim() || null;

  if (conversationId) {
    const conv = await prisma.conversation.findFirst({ where: { id: conversationId, userId: user.id } });
    if (!conv) return Response.json({ error: 'Conversation not found' }, { status: 404 });
  }
  if (projectId) {
    const project = await prisma.project.findFirst({ where: { id: projectId, userId: user.id } });
    if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });
  }

  const files = form.getAll('files').filter((f): f is File => f instanceof File);
  if (files.length === 0) return Response.json({ error: 'No files provided' }, { status: 400 });
  if (files.length > 20) return Response.json({ error: 'Send at most 20 files per request' }, { status: 400 });

  // per-conversation image cap check
  if (conversationId) {
    const existingImages = await prisma.attachment.count({ where: { conversationId, userId: user.id, kind: 'image' } });
    const incomingImages = files.filter((f) => isImageMime(f.type, f.name)).length;
    if (existingImages + incomingImages > 100) {
      return Response.json(
        { error: `This conversation already has ${existingImages} image(s). A conversation supports up to 100 images. (${incomingImages} new would exceed the limit.)` },
        { status: 413 },
      );
    }
  }

  const results = [];
  for (const file of files) {
    const fileName = sanitizeFileName(file.name || 'file');
    const mime = file.type || guessMime(fileName);
    const isImage = isImageMime(mime, fileName);
    const ext = fileName.toLowerCase().split('.').pop() ?? '';
    const isDoc = DOC_EXTS.includes(ext);

    if (!isImage && !isDoc) {
      results.push({ fileName, status: 'error', error: `Unsupported file type (${mime || ext}). Supported: images (jpg, png, webp, gif) and documents (${DOC_EXTS.slice(0, 12).join(', ')}…).` });
      continue;
    }
    if (isImage && file.size > IMAGE_MAX) {
      results.push({ fileName, status: 'error', error: `Image is too large (${(file.size / 1048576).toFixed(1)}MB, limit 12MB).` });
      continue;
    }
    if (!isImage && file.size > DOC_MAX) {
      results.push({ fileName, status: 'error', error: `Document is too large (${(file.size / 1048576).toFixed(1)}MB, limit 30MB).` });
      continue;
    }

    let savedPath: string | null = null;
    let savedThumbPath: string | null = null;
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const { storagePath } = await saveBuffer(user.id, buf, fileName, mime);
      savedPath = storagePath;

      let thumbnailPath: string | null = null;
      let width: number | undefined;
      let height: number | undefined;
      let textContent: string | null = null;
      let status = 'ready';
      let error: string | null = null;

      if (isImage) {
        const thumb = await generateThumbnailFromBuffer(user.id, buf, fileName, mime);
        thumbnailPath = thumb.thumbnailPath;
        savedThumbPath = thumb.thumbnailPath;
        width = thumb.width;
        height = thumb.height;
      } else {
        try {
          const extracted = await extractTextFromBuffer(buf, fileName, mime);
          textContent = extracted.text;
          if (extracted.truncated) {
            error = `Document truncated at ${MAX_EXTRACT_CHARS} characters for context limits.`;
          }
        } catch (e) {
          status = 'error';
          error = e instanceof Error ? e.message : 'Extraction failed';
        }
      }

      const attachment = await prisma.attachment.create({
        data: {
          userId: user.id,
          conversationId,
          kind: isImage ? 'image' : 'document',
          fileName,
          mimeType: mime,
          size: file.size,
          storagePath,
          thumbnailPath,
          width,
          height,
          textContent,
          status,
          error,
        },
      });
      results.push({
        id: attachment.id,
        fileName,
        kind: attachment.kind,
        mimeType: mime,
        size: file.size,
        status,
        error,
        width,
        height,
      });
    } catch (e) {
      await deleteStoredFile(savedPath);
      await deleteStoredFile(savedThumbPath);
      results.push({ fileName, status: 'error', error: e instanceof Error ? e.message : 'Upload failed' });
    }
  }

  const okCount = results.filter((r) => r.status === 'ready').length;
  return Response.json({ results, okCount }, { status: okCount > 0 ? 201 : 422 });
}

function guessMime(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
    html: 'text/html', htm: 'text/html', xml: 'application/xml',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
  };
  return map[ext] ?? 'application/octet-stream';
}
