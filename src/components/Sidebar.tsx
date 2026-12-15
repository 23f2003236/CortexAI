"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useWorkspace } from "./WorkspaceProvider";
import {
  Plus, Search, FolderKanban, Sparkles, Compass, Pin,
  MessageSquare, Settings, LogOut, Swords, Bot, CalendarClock, Plug,
  UserRound, Ghost, MoreHorizontal, Pencil, Archive, Trash2, X,
} from "lucide-react";
import { useToast } from "./Toast";

interface Conv {
  id: string;
  title: string;
  pinned: boolean;
  archived?: boolean;
  updatedAt: string;
}

export function Sidebar() {
  const { user, sidebarCollapsed, setPaletteOpen, mobileNavOpen, setMobileNavOpen } = useWorkspace();
  const pathname = usePathname();
  const incognito = pathname === "/incognito";
  const router = useRouter();
  const { toast } = useToast();
  const [pinned, setPinned] = useState<Conv[]>([]);
  const [recent, setRecent] = useState<Conv[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [recentLimit, setRecentLimit] = useState(14);

  const expanded = !sidebarCollapsed || hovered || mobileNavOpen;

  useEffect(() => {
    let alive = true;
    fetch("/api/conversations?filter=pinned&limit=8")
      .then((r) => r.json())
      .then((d) => alive && setPinned(d.conversations ?? []))
      .catch(() => {});
    fetch(`/api/conversations?filter=all&limit=${recentLimit}`)
      .then((r) => r.json())
      .then((d) => alive && setRecent(d.conversations ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname, recentLimit]);

  // Refresh recent/pinned chats after a message creates or renames a conversation.
  useEffect(() => {
    const onUpdated = () => {
      fetch("/api/conversations?filter=pinned&limit=8").then((r) => r.json()).then((d) => setPinned(d.conversations ?? [])).catch(() => {});
      fetch(`/api/conversations?filter=all&limit=${recentLimit}`).then((r) => r.json()).then((d) => setRecent(d.conversations ?? [])).catch(() => {});
    };
    window.addEventListener("cortex:conversations-updated", onUpdated);
    return () => window.removeEventListener("cortex:conversations-updated", onUpdated);
  }, [recentLimit]);

  // Close the mobile drawer whenever the route changes or Esc is pressed.
  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname, setMobileNavOpen]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileNavOpen, setMobileNavOpen]);

  // Close the conversation menu on an outside click. It must not close on
  // mouseleave: the menu sits below the row, so moving the pointer down to it
  // used to dismiss it before the user could click anything.
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-conv-menu]") || target?.closest("[data-conv-menu-trigger]")) return;
      setMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menu]);

  function refresh() {
    fetch("/api/conversations?filter=pinned&limit=8").then((r) => r.json()).then((d) => setPinned(d.conversations ?? [])).catch(() => {});
    fetch(`/api/conversations?filter=all&limit=${recentLimit}`).then((r) => r.json()).then((d) => setRecent(d.conversations ?? [])).catch(() => {});
  }

  async function action(id: string, act: "pin" | "unpin" | "archive" | "delete") {
    try {
      if (act === "delete") {
        if (!confirm("Delete this conversation? This cannot be undone.")) return;
        const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error((await res.json()).error);
        toast("Conversation deleted", "success");
        if (pathname === `/chat/${id}`) router.push("/chat");
      } else if (act === "archive") {
        const res = await fetch(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: true }) });
        if (!res.ok) throw new Error((await res.json()).error);
        toast("Conversation archived", "success");
        if (pathname === `/chat/${id}`) router.push("/chat");
      } else {
        const res = await fetch(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: act === "pin" }) });
        if (!res.ok) throw new Error((await res.json()).error);
      }
      refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed", "error");
    }
    setMenu(null);
  }

  async function submitRename(id: string) {
    const title = renameValue.trim();
    setRenaming(null);
    if (!title) return;
    const res = await fetch(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
    if (res.ok) {
      toast("Renamed", "success");
      refresh();
      router.refresh();
    } else toast("Rename failed", "error");
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const activePath = pathname;

  function renderNavItem({ href, icon: Icon, label, onClick }: { href?: string; icon: React.ComponentType<{ size?: number }>; label: string; onClick?: () => void }) {
    const active = href && (activePath === href || (href !== "/chat" && activePath.startsWith(href)));
    const className = `group/nav flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-sm transition-colors w-full ${
      expanded ? "" : "justify-center px-0"
    } ${active ? "font-medium" : ""}`;
    const style = {
      background: active ? "var(--surface-3)" : undefined,
      color: active ? "var(--text)" : "var(--text-2)",
    };
    const content = (
      <>
        <Icon size={17} />
        <span className={expanded ? "truncate" : "sr-only"}>{label}</span>
      </>
    );
    if (href) {
      return (
        <Link
          href={href}
          prefetch
          onClick={(e) => {
            if (href === "/chat" && pathname === "/chat") {
              e.preventDefault();
              window.dispatchEvent(new Event("cortex:new-chat"));
            }
            onClick?.();
            setMobileNavOpen(false);
          }}
          className={className}
          style={style}
          title={!expanded ? label : undefined}
          aria-current={active ? "page" : undefined}
        >
          {content}
        </Link>
      );
    }
    return (
      <button
        type="button"
        onClick={() => { onClick?.(); setMobileNavOpen(false); }}
        className={className}
        style={style}
        title={!expanded ? label : undefined}
      >
        {content}
      </button>
    );
  }

  function renderConvRow(conv: Conv) {
    const active = activePath === `/chat/${conv.id}`;
    return (
      <div key={conv.id} className="relative group">
        {renaming === conv.id ? (
          <input
            autoFocus
            className="input py-1 text-sm"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitRename(conv.id);
              if (e.key === "Escape") setRenaming(null);
            }}
            onBlur={() => submitRename(conv.id)}
          />
        ) : (
          <Link
            href={`/chat/${conv.id}`}
            onClick={() => setMobileNavOpen(false)}
            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm hover:bg-[var(--surface-3)] transition-colors"
            style={{ background: active ? "var(--surface-3)" : undefined, color: active ? "var(--text)" : "var(--text-2)" }}
            title={!expanded ? conv.title : undefined}
          >
            <MessageSquare size={15} className="shrink-0" />
            <span className={expanded ? "truncate flex-1" : "sr-only"}>{conv.title}</span>
            <button
              className={`p-1 rounded hover:bg-[var(--surface)] opacity-100 lg:opacity-0 lg:group-hover:opacity-100 ${expanded ? "" : "hidden"}`}
              data-conv-menu-trigger
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu(menu === conv.id ? null : conv.id);
              }}
              aria-label="Conversation actions"
            >
              <MoreHorizontal size={14} />
            </button>
          </Link>
        )}
        {menu === conv.id && (
          <div
            className="absolute right-1 top-8 z-50 card py-1 w-40 shadow-md"
            style={{ background: "var(--surface)" }}
            data-conv-menu
          >
            {[
              { label: "Rename", icon: Pencil, act: () => { setRenaming(conv.id); setRenameValue(conv.title); setMenu(null); } },
              { label: conv.pinned ? "Unpin" : "Pin", icon: Pin, act: () => action(conv.id, conv.pinned ? "unpin" : "pin") },
              { label: "Archive", icon: Archive, act: () => action(conv.id, "archive") },
            ].map((item) => (
              <button key={item.label} onClick={item.act} className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-[var(--surface-2)]" style={{ color: "var(--text)" }}>
                <item.icon size={14} /> {item.label}
              </button>
            ))}
            <button
              onClick={() => action(conv.id, "delete")}
              className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-[var(--surface-2)]"
              style={{ color: "var(--danger)" }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {mobileNavOpen && (
        <button
          type="button"
          className="fixed inset-0 z-[75] lg:hidden"
          style={{ background: "rgba(0, 0, 0, 0.45)", backdropFilter: "blur(2px)" }}
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside
        className={`sidebar-shell flex flex-col h-full border-r shrink-0 fixed inset-y-0 left-0 z-[80] w-[280px] ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        } lg:translate-x-0 lg:z-40 ${expanded ? "lg:w-[276px]" : "lg:w-[58px]"}`}
        style={{
          background: incognito ? "#141312" : "var(--surface-2)",
          borderColor: incognito ? "#2c2c2c" : expanded ? "var(--border)" : "transparent",
          boxShadow: expanded ? "14px 0 46px -32px rgba(0,0,0,0.55)" : "none",
        }}
        aria-label="Workspace navigation"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocusCapture={() => setHovered(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setHovered(false);
        }}
      >
        {/* Brand / toggle */}
        <div className={`flex items-center h-16 shrink-0 ${expanded ? "justify-between px-3" : "justify-center px-2"}`}>
          {expanded ? (
            <>
              <Link href="/chat" className="flex items-center gap-2.5 min-w-0" onClick={() => setMobileNavOpen(false)} aria-label="CORTEX 5+ home">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/cortex-logo-sm.png" alt="" width={32} height={32} className="w-8 h-8 rounded-[9px] shrink-0 shadow-sm" />
                <span className="font-semibold tracking-tight truncate" style={{ color: incognito ? "#d6d3cd" : "var(--text)" }}>
                  CORTEX <span style={{ color: incognito ? "#8b7cff" : "var(--accent)" }}>5+</span>
                </span>
              </Link>
              <button
                onClick={() => setMobileNavOpen(false)}
                className="btn-ghost p-1.5 rounded-lg lg:hidden"
                aria-label="Close navigation"
              >
                <X size={17} />
              </button>
            </>
          ) : (
            <Link
              href="/chat"
              className="rounded-[10px] p-0.5 hover:ring-2 transition-shadow"
              style={{ boxShadow: "0 8px 22px -10px rgba(124,92,245,0.65)" }}
              aria-label="CORTEX 5+ home"
              title="CORTEX 5+"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/cortex-logo-sm.png" alt="" width={34} height={34} className="w-[34px] h-[34px] rounded-[9px]" />
            </Link>
          )}
        </div>

        {/* Primary nav */}
        <div className={`mt-1 space-y-0.5 ${expanded ? "px-2.5" : "px-2"}`}>
          {renderNavItem({ href: "/chat", icon: Plus, label: "New chat" })}
          {renderNavItem({ icon: Search, label: "Search", onClick: () => setPaletteOpen(true) })}
          {renderNavItem({ href: "/projects", icon: FolderKanban, label: "Projects" })}
          {renderNavItem({ href: "/artifacts", icon: Sparkles, label: "Artifacts" })}
          {renderNavItem({ href: "/explore", icon: Compass, label: "Explore" })}
          {renderNavItem({ href: "/arena", icon: Swords, label: "Arena" })}
          {renderNavItem({ href: "/assistants", icon: Bot, label: "Assistants" })}
          {renderNavItem({ href: "/tasks", icon: CalendarClock, label: "Tasks" })}
          {renderNavItem({ href: "/connectors", icon: Plug, label: "Connectors" })}
          {renderNavItem({ href: "/incognito", icon: Ghost, label: incognito ? "Incognito (active)" : "Incognito" })}
        </div>

        {/* Pinned */}
        {expanded && pinned.length > 0 && (
          <div className="mt-5 px-2.5 fade-in">
            <div className="flex items-center gap-1.5 px-1.5 mb-1 text-[10.5px] font-medium uppercase tracking-[0.08em]" style={{ color: "var(--text-3)" }}>
              <Pin size={11} /> Pinned
            </div>
            <div className="space-y-0.5">{pinned.map((c) => renderConvRow(c))}</div>
          </div>
        )}

        {/* Recents */}
        {expanded ? (
          <div className="mt-5 px-2.5 flex-1 min-h-0 overflow-y-auto pb-2 fade-in">
            {recent.length > 0 && (
              <>
                <div className="px-1.5 mb-1 text-[10.5px] font-medium uppercase tracking-[0.08em]" style={{ color: "var(--text-3)" }}>
                  Recent
                </div>
                <div className="space-y-0.5">{recent.map((c) => renderConvRow(c))}</div>
                {recent.length >= recentLimit && (
                  <button
                    onClick={() => setRecentLimit((n) => n + 14)}
                    className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--surface-3)] transition-colors"
                    style={{ color: "var(--text-3)" }}
                  >
                    Show more chats
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* User */}
        <div className={`border-t shrink-0 relative ${expanded ? "p-2.5" : "p-2"}`} style={{ borderColor: incognito ? "#2c2c2c" : "var(--border)" }}>
          {userMenuOpen && expanded && (
            <div className="absolute bottom-14 left-2.5 right-2.5 card py-1 shadow-md z-50" style={{ background: "var(--surface)" }}>
              <Link href="/settings" onClick={() => { setUserMenuOpen(false); setMobileNavOpen(false); }} className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-[var(--surface-2)]" style={{ color: "var(--text)" }}>
                <UserRound size={15} /> Profile &amp; settings
              </Link>
              <Link href="/settings?tab=appearance" onClick={() => { setUserMenuOpen(false); setMobileNavOpen(false); }} className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-[var(--surface-2)]" style={{ color: "var(--text)" }}>
                <Settings size={15} /> Appearance
              </Link>
              <button onClick={logout} className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-[var(--surface-2)]" style={{ color: "var(--danger)" }}>
                <LogOut size={15} /> Sign out
              </button>
            </div>
          )}
          <button
            onClick={() => setUserMenuOpen((v) => !v)}
            className={`flex items-center gap-2.5 w-full rounded-xl transition-colors hover:bg-[var(--surface-3)] ${expanded ? "px-2 py-2" : "justify-center p-1.5"}`}
            aria-label="Account menu"
            aria-expanded={userMenuOpen}
            title={!expanded ? user.name : undefined}
          >
            <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0" style={{ background: "var(--accent)", color: "#fff" }}>
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            {expanded && (
              <div className="min-w-0 text-left flex-1">
                <div className="text-sm font-medium truncate" style={{ color: incognito ? "#d6d3cd" : "var(--text)" }}>{user.name}</div>
                <div className="text-[11px] truncate" style={{ color: "var(--text-3)" }}>{user.email}</div>
              </div>
            )}
            {expanded && <MoreHorizontal size={14} className="shrink-0" style={{ color: "var(--text-3)" }} />}
          </button>
        </div>
      </aside>
    </>
  );
}
