import { prisma } from './db';

/**
 * Artifact protocol.
 *
 * The model is instructed (via system prompt) to emit substantial, reusable
 * deliverables inside an <cortex-artifact type="..." title="...">...</cortex-artifact>
 * tag. The parser below works on both the server (persistence) and the client
 * (rendering) so a streamed message always shows an artifact card instead of
 * raw markup.
 */

export const ARTIFACT_TYPES = ['html', 'react', 'markdown', 'svg', 'code', 'mermaid'] as const;
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];

export interface ParsedArtifact {
  type: ArtifactType;
  title: string;
  code: string;
}

export function parseArtifactTags(
  content: string,
  opts?: { recoverUnclosed?: boolean },
): { content: string; artifacts: ParsedArtifact[] } {
  const openRe = /<cortex-artifact\b([^>]*)>/i;
  const closeTag = '</cortex-artifact>';
  const artifacts: ParsedArtifact[] = [];
  let cleaned = '';
  let cursor = 0;

  for (;;) {
    const open = openRe.exec(content.slice(cursor));
    if (!open) break;
    const openStart = cursor + open.index;
    const tagEnd = openStart + open[0].length;
    const closeIdx = content.indexOf(closeTag, tagEnd);
    const recover = Boolean(opts?.recoverUnclosed) && closeIdx === -1;
    // An unterminated tag stays visible during streaming or when tiny; only
    // recover it when the run stopped/truncated after emitting real body content.
    if (closeIdx === -1 && (!recover || content.slice(tagEnd).trim().length < 40)) break;

    const attrsRaw = open[1] ?? '';
    const typeMatch = attrsRaw.match(/type\s*=\s*["']([a-z]+)["']/i);
    const titleMatch = attrsRaw.match(/title\s*=\s*["']([^"']*)["']/i);
    const type = (typeMatch?.[1]?.toLowerCase() ?? 'html') as ArtifactType;
    const title = (titleMatch?.[1] ?? 'Untitled artifact').slice(0, 120);
    const code = (closeIdx === -1 ? content.slice(tagEnd) : content.slice(tagEnd, closeIdx)).trim();
    const validType: ArtifactType = (ARTIFACT_TYPES as readonly string[]).includes(type) ? type : 'html';

    cleaned += content.slice(cursor, openStart);
    artifacts.push({ type: validType, title, code });
    cursor = closeIdx === -1 ? content.length : closeIdx + closeTag.length;
  }

  if (artifacts.length === 0) return { content, artifacts };
  cleaned += content.slice(cursor);
  return { content: cleaned.trim(), artifacts };
}

export function parseArtifactTag(content: string): { content: string; artifact: ParsedArtifact | null } {
  const { content: cleaned, artifacts } = parseArtifactTags(content);
  return { content: cleaned, artifact: artifacts[0] ?? null };
}

export async function createArtifactFromParsed(
  parsed: ParsedArtifact,
  ctx: { userId: string; conversationId?: string | null; projectId?: string | null },
): Promise<{ id: string; title: string; type: ArtifactType; version: number } | null> {
  if (!parsed.code || parsed.code.length < 10) return null;
  const artifact = await prisma.artifact.create({
    data: {
      userId: ctx.userId,
      conversationId: ctx.conversationId ?? null,
      projectId: ctx.projectId ?? null,
      title: parsed.title,
      type: parsed.type,
      description: null,
      category: inferCategory(parsed),
      currentVersion: 1,
      versions: {
        create: { version: 1, title: parsed.title, content: parsed.code, note: 'Initial version' },
      },
    },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
  });
  return { id: artifact.id, title: artifact.title, type: artifact.type as ArtifactType, version: artifact.currentVersion };
}

function inferCategory(parsed: ParsedArtifact): string {
  const t = parsed.type;
  if (t === 'mermaid' || /flowchart|diagram|sequence/i.test(parsed.title)) return 'Design';
  if (t === 'markdown') return 'Education';
  if (/chart|dashboard|visual/i.test(parsed.title)) return 'Data Visualization';
  return 'Development';
}

export function artifactSystemPrompt(): string {
  return `ARTIFACTS: When the user asks for a substantial, reusable or interactive deliverable (a web app, HTML page, interactive visual, dashboard, diagram, document/report worth saving, chart from data), you SHOULD create it as an artifact rather than printing a large code block. To do so, after a short intro sentence, emit exactly one block:

<cortex-artifact type="html|react|markdown|svg|code|mermaid" title="Short title">
(full content here — complete, working, self-contained)
</cortex-artifact>

Rules:
- type=html: a COMPLETE standalone HTML document (include <!DOCTYPE html>, CSS and JS inside). No external network calls except fonts/libs via https CDN.
- type=react: a single-file React component in JSX (no imports of local files; assume React + Tailwind-like inline styles are available; use plain JSX + inline styles or <style> tag).
- type=markdown: a structured Markdown document.
- type=svg: complete <svg> markup.
- type=code: any other source code as plain text.
- type=mermaid: mermaid diagram source (graph TB ... etc).
- After the artifact, add 1-3 sentences on what it does and offer follow-up changes.
- For small snippets (<15 lines) or quick answers, answer normally WITHOUT the tag.
- When a user asks to modify an artifact that is open in the conversation, re-emit the full updated artifact inside the same tag.`;
}
