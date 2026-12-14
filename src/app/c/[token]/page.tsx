import { prisma } from "@/lib/db";
import { sha256 } from "@/lib/auth";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/Markdown";
import { ShareCloneButton } from "@/components/ShareCloneButton";
import { modelLabel } from "@/lib/providers/registry";
import { Globe, Sparkles, FileCode2 } from "lucide-react";

export const dynamic = "force-dynamic";

function cleanSharedContent(raw: string): string {
  return raw
    .replace(/<cortex-artifact\b[^>]*title="([^"]*)"[^>]*>[\s\S]*?<\/cortex-artifact>/gi, (_, title) => `\n> **Artifact generated:** ${title || "Untitled"}\n`)
    .replace(/<cortex-artifact\b[^>]*>[\s\S]*?<\/cortex-artifact>/gi, "\n> **Artifact generated**\n")
    .trim();
}

function extractMetaArtifacts(rawMeta: string | null): Array<{ id: string; title: string; type: string }> {
  if (!rawMeta) return [];
  try {
    const parsed = JSON.parse(rawMeta) as {
      artifact?: { id?: string; title?: string; type?: string };
      artifacts?: Array<{ id?: string; title?: string; type?: string }>;
    };
    const list = Array.isArray(parsed.artifacts) && parsed.artifacts.length > 0
      ? parsed.artifacts
      : parsed.artifact
        ? [parsed.artifact]
        : [];
    return list
      .filter((a) => a && a.title)
      .map((a, idx) => ({ id: String(a.id ?? idx), title: String(a.title), type: String(a.type ?? "artifact") }));
  } catch {
    return [];
  }
}

/** Public read-only shared conversation page. No owner cookies or private attachments exposed. */
export default async function SharedConversationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await prisma.conversationShare.findUnique({
    where: { tokenHash: sha256(token) },
    include: {
      conversation: {
        select: {
          title: true,
          updatedAt: true,
          assistant: { select: { name: true, emoji: true } },
          messages: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              role: true,
              content: true,
              thinking: true,
              model: true,
              meta: true,
              createdAt: true,
              sources: { orderBy: { rank: "asc" }, select: { id: true, url: true, title: true, hostName: true } },
            },
          },
        },
      },
    },
  });

  if (!share || share.revokedAt) notFound();

  const conv = share.conversation;

  return (
    <main className="min-h-dvh flex flex-col" style={{ background: "var(--surface-2)" }}>
      <header
        className="sticky top-0 z-20 border-b px-4 sm:px-6 h-14 flex items-center justify-between gap-3"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: "var(--accent)" }}>
            <span className="text-white text-xs font-bold">C</span>
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate" style={{ color: "var(--text)" }}>
              {conv.title}
            </div>
            <div className="text-[11px] truncate" style={{ color: "var(--text-3)" }}>
              Shared from CORTEX 5+ · {conv.messages.length} messages · updated {conv.updatedAt.toLocaleDateString()}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {conv.assistant && (
            <span className="chip text-[11px] hidden sm:inline-flex">
              <Sparkles size={11} /> {conv.assistant.emoji} {conv.assistant.name}
            </span>
          )}
          <ShareCloneButton token={token} />
        </div>
      </header>

      <div className="flex-1 w-full max-w-[780px] mx-auto px-4 sm:px-6 py-8 space-y-7">
        {conv.messages.map((m) => {
          const artifacts = m.role === "assistant" ? extractMetaArtifacts(m.meta) : [];
          return (
            <article key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
              {m.role === "user" ? (
                <div
                  className="max-w-[85%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap"
                  style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }}
                >
                  {m.content}
                </div>
              ) : (
                <div className="space-y-3">
                  {m.thinking && (
                    <details className="rounded-xl border px-3.5 py-2 text-xs" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                      <summary className="cursor-pointer font-medium select-none" style={{ color: "var(--text-2)" }}>
                        Reasoning summary
                      </summary>
                      <div className="mt-2 whitespace-pre-wrap leading-relaxed" style={{ color: "var(--text-3)" }}>
                        {m.thinking}
                      </div>
                    </details>
                  )}

                  <div className="rounded-2xl p-4 sm:p-5 border space-y-3" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                    {cleanSharedContent(m.content) && <Markdown content={cleanSharedContent(m.content)} />}
                    {artifacts.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {artifacts.map((art) => (
                          <div
                            key={art.id}
                            className="inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
                            style={{ borderColor: "var(--border)", background: "var(--surface-2)", color: "var(--text)" }}
                          >
                            <FileCode2 size={14} style={{ color: "var(--accent)" }} />
                            <span className="font-medium">{art.title}</span>
                            <span className="text-[10px] capitalize" style={{ color: "var(--text-3)" }}>({art.type})</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.model && (
                      <div className="pt-2.5 border-t text-[11px]" style={{ borderColor: "var(--border)", color: "var(--text-3)" }}>
                        Model: {modelLabel(m.model)}
                      </div>
                    )}
                  </div>

                  {m.sources.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.sources.map((s, idx) => (
                        <a
                          key={s.id}
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] hover:underline"
                          style={{ borderColor: "var(--border)", background: "var(--surface)", color: "var(--text-2)" }}
                        >
                          <Globe size={11} style={{ color: "var(--accent)" }} />
                          <span>
                            [{idx + 1}] {s.hostName || s.title}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}
