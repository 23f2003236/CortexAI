"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, MessageSquare, FolderKanban, Sparkles, Loader2 } from "lucide-react";

interface Results {
  conversations: Array<{ id: string; title: string; updatedAt: string; pinned?: boolean }>;
  messages: Array<{ id: string; conversationId: string; role: string; snippet: string; conversation: { title: string }; createdAt: string }>;
  projects: Array<{ id: string; name: string; description: string | null }>;
  artifacts: Array<{ id: string; title: string; type: string }>;
}

/** Full-page history search with server-side filtering (the Ctrl+K palette links here too). */
export default function SearchPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-16"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>}>
      <SearchPageInner />
    </Suspense>
  );
}

function SearchPageInner() {
  const params = useSearchParams();
  const paramQuery = params.get("q") ?? "";
  // Remount when the palette navigates here with a different query so the
  // input always starts from the deep-linked value.
  return <SearchView key={paramQuery} initialQuery={paramQuery} />;
}

function SearchView({ initialQuery }: { initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<"recent" | "title">("recent");
  const [conversations, setConversations] = useState<Results["conversations"]>([]);

  useEffect(() => {
    fetch("/api/conversations?filter=all&limit=40")
      .then((r) => r.json())
      .then((d) => setConversations(d.conversations ?? []));
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((d) => {
          if (!controller.signal.aborted) setResults(d);
        })
        .catch((e) => {
          if (!(e instanceof DOMException && e.name === "AbortError")) setResults(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [q]);

  const sorted = [...conversations].sort((a, b) =>
    sort === "title" ? a.title.localeCompare(b.title) : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  const totalResults = results
    ? results.conversations.length + results.messages.length + results.projects.length + results.artifacts.length
    : 0;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="page-container py-6 sm:py-8 max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight mb-1" style={{ color: "var(--text)" }}>Search history</h1>
        <p className="text-sm mb-5" style={{ color: "var(--text-2)" }}>Find any conversation, message, project or artifact across your workspace.</p>
        <div className="relative mb-7">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-3)" }} />
          <input className="input pl-9 py-2.5" autoFocus placeholder="Search conversations, messages, projects and artifacts…" value={q} onChange={(e) => { setLoading(true); setResults(null); setQ(e.target.value); }} />
        </div>

        {q.trim().length < 2 ? (
          <>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-medium" style={{ color: "var(--text-2)" }}>All conversations</h2>
              <button onClick={() => setSort(sort === "recent" ? "title" : "recent")} className="chip">
                Sort: {sort === "recent" ? "most recent" : "by title"}
              </button>
            </div>
            <div className="space-y-1">
              {sorted.length === 0 && <p className="text-sm py-4" style={{ color: "var(--text-3)" }}>No conversations yet — start one from the sidebar.</p>}
              {sorted.map((c) => (
                <Link key={c.id} href={`/chat/${c.id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 hover:bg-[var(--surface-2)]">
                  <MessageSquare size={15} className="shrink-0" style={{ color: "var(--text-3)" }} />
                  <span className="text-sm flex-1 truncate" style={{ color: "var(--text)" }}>{c.title}</span>
                  {c.pinned && <span className="chip text-[10px] shrink-0">pinned</span>}
                  <span className="text-[11px] hidden sm:inline shrink-0" style={{ color: "var(--text-3)" }}>{new Date(c.updatedAt).toLocaleString()}</span>
                </Link>
              ))}
            </div>
          </>
        ) : loading ? (
          <div className="flex justify-center py-12"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>
        ) : results ? (
          totalResults === 0 ? (
            <p className="text-sm text-center py-12" style={{ color: "var(--text-3)" }}>No results for “{q.trim()}”.</p>
          ) : (
            <div className="space-y-7">
              <Section title="Conversations" empty={results.conversations.length === 0}>
                {results.conversations.map((c) => (
                  <Link key={c.id} href={`/chat/${c.id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 hover:bg-[var(--surface-2)]">
                    <MessageSquare size={15} className="shrink-0" style={{ color: "var(--text-3)" }} />
                    <span className="text-sm flex-1 truncate" style={{ color: "var(--text)" }}>{c.title}</span>
                  </Link>
                ))}
              </Section>
              <Section title="Messages" empty={results.messages.length === 0}>
                {results.messages.map((m) => (
                  <Link key={m.id} href={`/chat/${m.conversationId}`} className="block rounded-lg px-3 py-2.5 hover:bg-[var(--surface-2)]">
                    <div className="text-xs mb-0.5 truncate" style={{ color: "var(--text-3)" }}>{m.conversation.title}</div>
                    <div className="text-sm break-words" style={{ color: "var(--text-2)" }}>{m.snippet}</div>
                  </Link>
                ))}
              </Section>
              <Section title="Projects" empty={results.projects.length === 0}>
                {results.projects.map((p) => (
                  <Link key={p.id} href={`/projects/${p.id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 hover:bg-[var(--surface-2)]">
                    <FolderKanban size={15} className="shrink-0" style={{ color: "var(--text-3)" }} />
                    <span className="text-sm flex-1 truncate" style={{ color: "var(--text)" }}>{p.name}</span>
                  </Link>
                ))}
              </Section>
              <Section title="Artifacts" empty={results.artifacts.length === 0}>
                {results.artifacts.map((a) => (
                  <Link key={a.id} href={`/artifacts/${a.id}`} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 hover:bg-[var(--surface-2)]">
                    <Sparkles size={15} className="shrink-0" style={{ color: "var(--text-3)" }} />
                    <span className="text-sm flex-1 truncate" style={{ color: "var(--text)" }}>{a.title}</span>
                    <span className="chip text-[10px] shrink-0">{a.type}</span>
                  </Link>
                ))}
              </Section>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

function Section({ title, empty, children }: { title: string; empty: boolean; children: React.ReactNode }) {
  if (empty) return null;
  return (
    <div>
      <h2 className="text-sm font-medium mb-2" style={{ color: "var(--text-2)" }}>{title}</h2>
      <div className="space-y-1">{children}</div>
    </div>
  );
}
