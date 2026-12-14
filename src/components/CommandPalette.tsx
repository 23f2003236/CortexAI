"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace } from "./WorkspaceProvider";
import { Search, MessageSquare, FolderKanban, Sparkles, Loader2, X, CalendarClock, Plug, Bot, Swords } from "lucide-react";

interface Results {
  conversations: Array<{ id: string; title: string; updatedAt: string }>;
  messages: Array<{ id: string; conversationId: string; role: string; snippet: string; conversation: { title: string } }>;
  projects: Array<{ id: string; name: string; description: string | null }>;
  artifacts: Array<{ id: string; title: string; type: string }>;
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useWorkspace();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [wasOpen, setWasOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  // Opening the palette starts from a clean slate. Adjusting state during
  // render (instead of an effect) avoids an extra paint with the old query.
  if (paletteOpen && !wasOpen) {
    setWasOpen(true);
    setQ("");
    setResults(null);
    setActive(0);
  } else if (!paletteOpen && wasOpen) {
    setWasOpen(false);
  }

  useEffect(() => {
    if (!paletteOpen) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [paletteOpen]);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((d) => {
          if (controller.signal.aborted) return;
          setResults(d);
          setActive(0);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [q]);

  function flatItems(): Array<{ label: string; sub?: string; icon: "conv" | "msg" | "proj" | "art"; href: string }> {
    if (!results || q.trim().length < 2) return [];
    const out: Array<{ label: string; sub?: string; icon: "conv" | "msg" | "proj" | "art"; href: string }> = [];
    for (const c of results.conversations) out.push({ label: c.title, icon: "conv", href: `/chat/${c.id}` });
    for (const m of results.messages) out.push({ label: m.snippet, sub: m.conversation.title, icon: "msg", href: `/chat/${m.conversationId}` });
    for (const p of results.projects) out.push({ label: p.name, sub: p.description ?? "", icon: "proj", href: `/projects/${p.id}` });
    for (const a of results.artifacts) out.push({ label: a.title, sub: a.type, icon: "art", href: `/artifacts/${a.id}` });
    return out;
  }

  const items = flatItems();

  function go(i: number) {
    const item = items[i];
    if (!item) return;
    setPaletteOpen(false);
    router.push(item.href);
  }

  if (!paletteOpen) return null;

  const icons = { conv: MessageSquare, msg: Search, proj: FolderKanban, art: Sparkles };

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center pt-[12vh] px-4" style={{ background: "rgba(0,0,0,0.45)" }} onMouseDown={() => setPaletteOpen(false)}>
      <div
        className="card w-full max-w-xl overflow-hidden shadow-md fade-in"
        style={{ background: "var(--surface)" }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Search"
      >
        <div className="flex items-center gap-2.5 px-4 border-b" style={{ borderColor: "var(--border)" }}>
          <Search size={16} style={{ color: "var(--text-3)" }} />
          <input
            ref={inputRef}
            className="flex-1 py-3.5 bg-transparent outline-none text-[15px]"
            placeholder="Search conversations, messages, projects, artifacts…"
            value={q}
            onChange={(e) => { setResults(null); setQ(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === "Enter" && items.length > 0) go(active);
              if (e.key === "Escape") setPaletteOpen(false);
            }}
          />
          {loading && <Loader2 size={15} className="animate-spin" style={{ color: "var(--text-3)" }} />}
          <button onClick={() => setPaletteOpen(false)} className="btn-ghost p-1" aria-label="Close search">
            <X size={15} />
          </button>
        </div>
        <div className="max-h-[46vh] overflow-y-auto py-1.5">
          {q.trim().length >= 2 && items.length === 0 && !loading && (
            <div className="px-4 py-6 text-sm text-center" style={{ color: "var(--text-3)" }}>No results for “{q}”</div>
          )}
          {q.trim().length < 2 && (
            <div className="px-3 py-2 space-y-1">
              <div className="px-1.5 py-1 text-[10px] font-medium uppercase tracking-wider" style={{ color: "var(--text-3)" }}>
                Quick jump · or type to search
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {[
                  { label: "New Chat", href: "/chat", Icon: MessageSquare },
                  { label: "Tasks", href: "/tasks", Icon: CalendarClock },
                  { label: "Connectors", href: "/connectors", Icon: Plug },
                  { label: "Assistants", href: "/assistants", Icon: Bot },
                  { label: "Projects", href: "/projects", Icon: FolderKanban },
                  { label: "Arena", href: "/arena", Icon: Swords },
                ].map((nav) => (
                  <button
                    key={nav.href}
                    type="button"
                    onClick={() => {
                      setPaletteOpen(false);
                      router.push(nav.href);
                    }}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-left hover:bg-[var(--surface-2)] transition-colors"
                    style={{ color: "var(--text)" }}
                  >
                    <nav.Icon size={14} style={{ color: "var(--accent)" }} />
                    <span>{nav.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {items.map((item, i) => {
            const Icon = icons[item.icon];
            return (
              <button
                key={`${item.href}-${i}`}
                onClick={() => go(i)}
                onMouseEnter={() => setActive(i)}
                className="flex items-start gap-2.5 w-full px-4 py-2.5 text-left"
                style={{ background: i === active ? "var(--surface-2)" : undefined }}
              >
                <Icon size={15} className="mt-0.5 shrink-0" style={{ color: "var(--text-3)" }} />
                <div className="min-w-0">
                  <div className="text-sm truncate" style={{ color: "var(--text)" }}>{item.label}</div>
                  {item.sub && <div className="text-xs truncate" style={{ color: "var(--text-3)" }}>{item.sub}</div>}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
