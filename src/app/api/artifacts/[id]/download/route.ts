import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { markdownToDocxBuffer, markdownToPdfBuffer, markdownToPptxBuffer } from '@/lib/exporters';

export const maxDuration = 60;

/** Real file download by artifact type, or formatted conversion (?format=pdf|docx|pptx). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const format = (new URL(req.url).searchParams.get('format') ?? 'raw').toLowerCase();
  if (!['raw', 'pdf', 'docx', 'pptx'].includes(format)) {
    return Response.json({ error: 'Unsupported format. Use raw, pdf, docx, or pptx.' }, { status: 400 });
  }

  const artifact = await prisma.artifact.findFirst({
    where: { id, userId: guard.user.id },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
  });
  if (!artifact) return Response.json({ error: 'Artifact not found' }, { status: 404 });

  const content = artifact.versions[0]?.content ?? '';
  const safeTitle = artifact.title.replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-').toLowerCase() || 'artifact';

  if (format === 'raw') {
    const map: Record<string, { mime: string; ext: string }> = {
      html: { mime: 'text/html; charset=utf-8', ext: 'html' },
      react: { mime: 'text/plain; charset=utf-8', ext: 'jsx' },
      markdown: { mime: 'text/markdown; charset=utf-8', ext: 'md' },
      svg: { mime: 'image/svg+xml', ext: 'svg' },
      code: { mime: 'text/plain; charset=utf-8', ext: 'txt' },
      mermaid: { mime: 'text/plain; charset=utf-8', ext: 'mmd' },
    };
    const info = map[artifact.type] ?? { mime: 'text/plain; charset=utf-8', ext: 'txt' };

    return new Response(content, {
      headers: {
        'Content-Type': info.mime,
        'Content-Disposition': `attachment; filename="${safeTitle}.${info.ext}"`,
      },
    });
  }

  const normalizedBody = artifact.type === 'markdown' ? content : `\`\`\`${artifact.type}\n${content}\n\`\`\``;
  const subtitle = `${artifact.type} · version ${artifact.currentVersion}`;

  try {
    if (format === 'pdf') {
      const pdf = await markdownToPdfBuffer({
        title: artifact.title,
        subtitle,
        sections: [{ body: normalizedBody }],
      });
      return new Response(new Uint8Array(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${safeTitle}.pdf"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (format === 'docx') {
      const docx = await markdownToDocxBuffer({
        title: artifact.title,
        subtitle,
        sections: [{ body: normalizedBody }],
      });
      return new Response(new Uint8Array(docx), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition': `attachment; filename="${safeTitle}.docx"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const pptx = await markdownToPptxBuffer({
      title: artifact.title,
      subtitle,
      body: normalizedBody,
    });
    return new Response(new Uint8Array(pptx), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'Content-Disposition': `attachment; filename="${safeTitle}.pptx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error(`[artifact download ${format}] failed for ${id}:`, err);
    const message = err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()}`;
    return Response.json({ error: message }, { status: 500 });
  }
}
