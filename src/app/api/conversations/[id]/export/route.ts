import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { cleanExportMarkdown, markdownToDocxBuffer, markdownToPdfBuffer, type ExportSection } from '@/lib/exporters';

export const maxDuration = 60;

function safeSlug(input: string): string {
  return input.replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-').toLowerCase() || 'conversation';
}

/** Export a conversation transcript as Markdown, PDF, or DOCX. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;
  const { id } = await ctx.params;

  const url = new URL(req.url);
  const format = (url.searchParams.get('format') ?? 'md').toLowerCase();
  if (!['md', 'pdf', 'docx'].includes(format)) {
    return Response.json({ error: 'Unsupported format. Use md, pdf, or docx.' }, { status: 400 });
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: guard.user.id },
    include: {
      project: { select: { name: true } },
      assistant: { select: { name: true, emoji: true } },
      messages: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          attachments: { select: { fileName: true, kind: true } },
          sources: { orderBy: { rank: 'asc' }, select: { title: true, url: true, hostName: true } },
        },
      },
    },
  });
  if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });

  const slug = safeSlug(conversation.title);
  const subtitleParts = [
    `Updated ${conversation.updatedAt.toISOString().slice(0, 10)}`,
    conversation.project ? `Project: ${conversation.project.name}` : null,
    conversation.assistant ? `Assistant: ${conversation.assistant.emoji} ${conversation.assistant.name}` : null,
  ].filter(Boolean);
  const subtitle = subtitleParts.join(' · ');

  if (format === 'md') {
    const lines = [`# ${conversation.title}`, `_${subtitle}_`, ''];
    for (const m of conversation.messages) {
      const speaker = m.role === 'user' ? 'User' : 'CORTEX';
      const meta = [m.model ? m.model.split('/').pop() : null, m.createdAt.toISOString()].filter(Boolean).join(' · ');
      lines.push(`## ${speaker}`, `_${meta}_`, '');
      if (m.attachments.length > 0) {
        lines.push(`**Attachments:** ${m.attachments.map((a) => `${a.fileName} (${a.kind})`).join(', ')}`, '');
      }
      lines.push(cleanExportMarkdown(m.content), '');
      if (m.sources.length > 0) {
        lines.push('**Sources:**');
        for (const [idx, s] of m.sources.entries()) {
          lines.push(`${idx + 1}. [${s.title}](${s.url}) (${s.hostName})`);
        }
        lines.push('');
      }
      lines.push('---', '');
    }
    return new Response(lines.join('\n'), {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slug}.md"`,
      },
    });
  }

  const sections: ExportSection[] = conversation.messages.map((m) => {
    const parts: string[] = [];
    if (m.attachments.length > 0) {
      parts.push(`*Attachments:* ${m.attachments.map((a) => a.fileName).join(', ')}`);
    }
    parts.push(m.content);
    if (m.sources.length > 0) {
      parts.push(
        `### Sources\n${m.sources.map((s, i) => `${i + 1}. [${s.title}](${s.url})`).join('\n')}`,
      );
    }
    return {
      heading: m.role === 'user' ? 'You' : 'CORTEX',
      meta: [m.model ? m.model.split('/').pop() : null, m.createdAt.toLocaleString()].filter(Boolean).join(' · '),
      body: parts.join('\n\n'),
    };
  });

  try {
    if (format === 'pdf') {
      const pdf = await markdownToPdfBuffer({ title: conversation.title, subtitle, sections });
      return new Response(new Uint8Array(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${slug}.pdf"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const docx = await markdownToDocxBuffer({ title: conversation.title, subtitle, sections });
    return new Response(new Uint8Array(docx), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${slug}.docx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error(`[conversation export ${format}] failed for ${id}:`, err);
    const message = err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()}`;
    return Response.json({ error: message }, { status: 500 });
  }
}
