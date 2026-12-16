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

function normalizeArtifactTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function parseArtifactTags(
  content: string,
  opts?: { recoverUnclosed?: boolean },
): { content: string; artifacts: ParsedArtifact[] } {
  const openRe = /<cortex[-_]artifact\b([^>]*)>/i;
  const closeRe = /<\/cortex[-_]artifact>/i;
  const rawArtifacts: ParsedArtifact[] = [];
  let cleaned = '';
  let cursor = 0;

  for (;;) {
    const open = openRe.exec(content.slice(cursor));
    if (!open) break;
    const openStart = cursor + open.index;
    const tagEnd = openStart + open[0].length;
    const closeMatch = closeRe.exec(content.slice(tagEnd));
    const closeIdx = closeMatch ? tagEnd + closeMatch.index : -1;
    const recover = Boolean(opts?.recoverUnclosed) && closeIdx === -1;
    // An unterminated tag stays visible during streaming or when tiny; only
    // recover it when generation ended/truncated after emitting real body content.
    if (closeIdx === -1 && (!recover || content.slice(tagEnd).trim().length < 40)) break;

    const attrsRaw = open[1] ?? '';
    const typeMatch = attrsRaw.match(/type\s*=\s*["']([a-z]+)["']/i);
    const titleMatch = attrsRaw.match(/title\s*=\s*["']([^"']*)["']/i);
    const type = (typeMatch?.[1]?.toLowerCase() ?? 'html') as ArtifactType;
    const title = (titleMatch?.[1] ?? 'Untitled artifact').slice(0, 120);
    const code = (closeIdx === -1 ? content.slice(tagEnd) : content.slice(tagEnd, closeIdx)).trim();
    const validType: ArtifactType = (ARTIFACT_TYPES as readonly string[]).includes(type) ? type : 'html';

    cleaned += content.slice(cursor, openStart);
    rawArtifacts.push({ type: validType, title, code });
    cursor = closeIdx === -1 ? content.length : closeIdx + (closeMatch?.[0].length ?? 18);
  }

  if (rawArtifacts.length === 0) return { content, artifacts: [] };
  cleaned += content.slice(cursor);

  // If the model emitted an incomplete draft block and later emitted a
  // complete block with the same type + title in the same response, keep only
  // the final/most complete version for each (type, title) pair.
  const dedupedReversed: ParsedArtifact[] = [];
  const seenKeys = new Set<string>();
  for (let i = rawArtifacts.length - 1; i >= 0; i--) {
    const item = rawArtifacts[i];
    const key = `${item.type}:${normalizeArtifactTitle(item.title)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    dedupedReversed.push(item);
  }
  const artifacts = dedupedReversed.reverse();
  return { content: cleaned.trim(), artifacts };
}

export function parseArtifactTag(content: string): { content: string; artifact: ParsedArtifact | null } {
  const { content: cleaned, artifacts } = parseArtifactTags(content);
  return { content: cleaned, artifact: artifacts[0] ?? null };
}

export async function createArtifactFromParsed(
  parsed: ParsedArtifact,
  ctx: {
    userId: string;
    conversationId?: string | null;
    projectId?: string | null;
    /** Update this specific artifact ID in-place (used when continuing an interrupted artifact). */
    targetArtifactId?: string | null;
    /** Allow follow-up edits in the same chat to bump v2+ instead of duplicating rows. */
    isFollowUpTurn?: boolean;
  },
): Promise<{ id: string; title: string; type: ArtifactType; version: number } | null> {
  if (!parsed.code || parsed.code.length < 10) return null;

  let existing: {
    id: string;
    title: string;
    type: string;
    currentVersion: number;
    createdAt: Date;
    versions: Array<{ id: string; version: number; content: string }>;
  } | null = null;

  if (ctx.targetArtifactId) {
    existing = await prisma.artifact.findFirst({
      where: { id: ctx.targetArtifactId, userId: ctx.userId, isTemplate: false },
      include: { versions: { orderBy: { version: 'desc' }, take: 1, select: { id: true, version: true, content: true } } },
    });
  }

  if (!existing && ctx.conversationId) {
    const candidates = await prisma.artifact.findMany({
      where: {
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        type: parsed.type,
        isTemplate: false,
      },
      orderBy: { updatedAt: 'desc' },
      take: 12,
      include: { versions: { orderBy: { version: 'desc' }, take: 1, select: { id: true, version: true, content: true } } },
    });
    const wantTitle = normalizeArtifactTitle(parsed.title);
    existing = candidates.find((c) => normalizeArtifactTitle(c.title) === wantTitle) ?? null;
  }

  if (existing) {
    const latest = existing.versions[0];
    if (latest?.content === parsed.code) {
      return { id: existing.id, title: existing.title, type: existing.type as ArtifactType, version: existing.currentVersion };
    }
    const ageMs = Date.now() - existing.createdAt.getTime();
    const shouldReplaceDraftInPlace =
      Boolean(ctx.targetArtifactId) ||
      (!ctx.isFollowUpTurn &&
        existing.currentVersion === 1 &&
        ageMs < 5 * 60_000 &&
        latest &&
        (parsed.code.length >= latest.content.length || latest.content.length < 4000));

    if (shouldReplaceDraftInPlace && latest) {
      await prisma.$transaction([
        prisma.artifactVersion.update({
          where: { id: latest.id },
          data: { title: parsed.title, content: parsed.code },
        }),
        prisma.artifact.update({
          where: { id: existing.id },
          data: { title: parsed.title, updatedAt: new Date() },
        }),
      ]);
      return { id: existing.id, title: parsed.title, type: existing.type as ArtifactType, version: existing.currentVersion };
    }

    const nextVersion = Math.max(existing.currentVersion, latest?.version ?? 0) + 1;
    const updated = await prisma.artifact.update({
      where: { id: existing.id },
      data: {
        title: parsed.title,
        currentVersion: nextVersion,
        versions: {
          create: {
            version: nextVersion,
            title: parsed.title,
            content: parsed.code,
            note: 'Updated in chat',
          },
        },
      },
    });
    return { id: updated.id, title: updated.title, type: updated.type as ArtifactType, version: updated.currentVersion };
  }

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

/**
 * Remove stale artifacts belonging solely to replaced/regenerated assistant
 * messages so regenerating an incomplete turn never leaves orphan duplicates.
 */
export async function cleanupAbandonedConversationArtifacts(
  candidateIds: string[],
  ctx: { userId: string; conversationId: string },
): Promise<void> {
  const unique = Array.from(new Set(candidateIds.filter(Boolean)));
  if (unique.length === 0) return;

  const remainingMsgs = await prisma.conversationMessage.findMany({
    where: { conversationId: ctx.conversationId, role: 'assistant' },
    select: { meta: true },
  });
  const stillReferenced = new Set<string>();
  for (const m of remainingMsgs) {
    if (!m.meta) continue;
    try {
      const meta = JSON.parse(m.meta) as { artifact?: { id?: string }; artifacts?: Array<{ id?: string }> };
      if (meta.artifact?.id) stillReferenced.add(meta.artifact.id);
      if (Array.isArray(meta.artifacts)) {
        for (const a of meta.artifacts) if (a?.id) stillReferenced.add(a.id);
      }
    } catch {
      // ignore malformed meta
    }
  }

  const staleIds = unique.filter((id) => !stillReferenced.has(id));
  if (staleIds.length === 0) return;

  const shared = await prisma.shareToken.findMany({
    where: { artifactId: { in: staleIds }, revokedAt: null },
    select: { artifactId: true },
  });
  const protectedIds = new Set(shared.map((s) => s.artifactId).filter((x): x is string => Boolean(x)));
  const deletable = staleIds.filter((id) => !protectedIds.has(id));
  if (deletable.length === 0) return;

  await prisma.artifact.deleteMany({
    where: {
      id: { in: deletable },
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      isTemplate: false,
    },
  }).catch(() => {});
}

function inferCategory(parsed: ParsedArtifact): string {
  const t = parsed.type;
  if (t === 'mermaid' || /flowchart|diagram|sequence/i.test(parsed.title)) return 'Design';
  if (t === 'markdown') return 'Education';
  if (/chart|dashboard|visual/i.test(parsed.title)) return 'Data Visualization';
  return 'Development';
}

export function artifactSystemPrompt(): string {
  return `ARTIFACTS: When the user asks for a substantial, reusable, or downloadable file/deliverable (an HTML app, React component, Markdown/.md guide/document/report, SVG, diagram, or complete source file), ALWAYS place its full body inside an artifact block instead of printing raw markdown/code directly in chat:

<cortex-artifact type="html|react|markdown|svg|code|mermaid" title="Short title">
(full complete content here)
</cortex-artifact>

Rules:
- ALWAYS emit a brief 1-sentence intro before <cortex-artifact>, and ALWAYS close the block with </cortex-artifact>.
- Emit AT MOST ONE <cortex-artifact> block per requested deliverable — complete the full content inside that single block rather than creating a partial draft followed by a second block.
- type=html: a COMPLETE standalone HTML document (include <!DOCTYPE html>, CSS and JS inside). No external network calls except fonts/libs via https CDN.
- type=react: a single-file React component in JSX (no imports of local files; assume React + Tailwind-like inline styles are available; use plain JSX + inline styles or <style> tag).
- type=markdown: a structured Markdown (.md) document (headings, math, code snippets, tables — keep it crisp, complete, and well-structured so it exports cleanly to PDF/DOCX).
- type=svg: complete <svg> markup.
- type=code: any other source code as plain text.
- type=mermaid: mermaid diagram source (graph TB ... etc).
- After </cortex-artifact>, add 1-2 short sentences summarizing what was created and offering follow-ups.
- For small snippets (<15 lines) or quick conversational Q&A, answer normally WITHOUT the tag.
- When updating an existing artifact, re-emit the complete updated content inside the same tag.`;
}
