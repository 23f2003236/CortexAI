"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X, Eye, Code2, Maximize2, Minimize2, RefreshCw, Download, Share2,
  History, Save, Link2, Trash2, Pencil, ArrowLeft, Wand2, ChevronDown, Copy, Check, GripVertical,
} from "lucide-react";
import { useToast } from "./Toast";
import { Markdown } from "./Markdown";

export interface ArtifactData {
  id: string;
  title: string;
  description: string | null;
  type: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  content: string;
  versions?: Array<{ id: string; version: number; title: string; note: string | null; createdAt: string }>;
  hasActiveShare?: boolean;
}

/**
 * Artifact workspace panel. Generated code NEVER runs inside the main app
 * origin: HTML/React artifacts execute in a sandboxed iframe with
 * `sandbox="allow-scripts"` and no same-origin access, so they cannot touch
 * cookies, storage or backend APIs of CORTEX itself.
 */
export function ArtifactPanel({
  artifact,
  onClose,
  onUpdated,
  variant = "docked",
}: {
  artifact: ArtifactData;
  onClose: () => void;
  onUpdated?: (a: ArtifactData) => void;
  variant?: "docked" | "page";
}) {
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [fullscreen, setFullscreen] = useState(false);
  const [content, setContent] = useState(artifact.content);
  const [title, setTitle] = useState(artifact.title);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<ArtifactData["versions"]>(artifact.versions ?? []);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [hasShare, setHasShare] = useState(Boolean(artifact.hasActiveShare));
  const [reloadKey, setReloadKey] = useState(0);
  const [loadedArtifactId, setLoadedArtifactId] = useState(artifact.id);
  const [selection, setSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  const [patchInstruction, setPatchInstruction] = useState("");
  const [patching, setPatching] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [panelWidthPx, setPanelWidthPx] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const saved = Number(localStorage.getItem("cortex-artifact-width"));
      return Number.isFinite(saved) && saved >= 340 && saved <= 1200 ? saved : null;
    } catch {
      return null;
    }
  });
  const [resizing, setResizing] = useState(false);
  const { toast } = useToast();
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const next = Math.round(window.innerWidth - e.clientX);
      const minW = 340;
      const maxW = Math.max(460, Math.round(window.innerWidth * 0.74));
      const clamped = Math.min(maxW, Math.max(minW, next));
      setPanelWidthPx(clamped);
    };
    const onUp = () => {
      setResizing(false);
      setPanelWidthPx((cur) => {
        if (cur) {
          try {
            localStorage.setItem("cortex-artifact-width", String(cur));
          } catch {
            // ignore
          }
        }
        return cur;
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizing]);

  function copyContent() {
    navigator.clipboard?.writeText(content).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1600);
      toast("Artifact content copied", "success");
    });
  }

  // Switching artifacts must not leak the previous artifact's content, share
  // link or editing state into the new one. Adjusting state during render is
  // the React-recommended alternative to a reset effect.
  if (loadedArtifactId !== artifact.id) {
    setLoadedArtifactId(artifact.id);
    setContent(artifact.content);
    setTitle(artifact.title);
    setVersions(artifact.versions ?? []);
    setReloadKey((k) => k + 1);
    setShareUrl(null);
    setHasShare(Boolean(artifact.hasActiveShare));
    setEditing(false);
    setVersionsOpen(false);
    setTab("preview");
    setSelection(null);
    setPatchInstruction("");
    setExportOpen(false);
  }

  const rendered = useMemo(() => buildPreviewHtml(artifact.type, content), [artifact.type, content]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/artifacts/${artifact.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content, note: "Manual edit" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      toast("Artifact saved as a new version", "success");
      setEditing(false);
      onUpdated?.({
        ...artifact,
        title: data.artifact.title,
        currentVersion: data.artifact.currentVersion,
        content,
        versions: data.artifact.versions,
      });
      setVersions(data.artifact.versions);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }, [artifact, content, title, toast, onUpdated]);

  async function applySelectionEdit() {
    if (!selection || !patchInstruction.trim() || patching) return;
    setPatching(true);
    try {
      const res = await fetch(`/api/artifacts/${artifact.id}/patch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: patchInstruction.trim(),
          selection: selection.text,
          contextBefore: content.slice(Math.max(0, selection.start - 1200), selection.start),
          contextAfter: content.slice(selection.end, selection.end + 1200),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Selection edit failed");
      const replacement = String(data.replacement ?? "");
      if (!replacement) throw new Error("The model returned an empty replacement");
      setContent(content.slice(0, selection.start) + replacement + content.slice(selection.end));
      setSelection(null);
      setPatchInstruction("");
      toast("Selection rewritten — review it, then save a version.", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Selection edit failed", "error");
    } finally {
      setPatching(false);
    }
  }

  async function restore(versionId: string) {
    try {
      const res = await fetch(`/api/artifacts/${artifact.id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Restore failed");
      const newest = data.artifact.versions[0];
      setContent(newest.content);
      setTitle(newest.title);
      setVersions(data.artifact.versions);
      setVersionsOpen(false);
      setReloadKey((k) => k + 1);
      toast(`Restored from version ${newest.note?.match(/\d+/)?.[0] ?? ""}`.trim(), "success");
      onUpdated?.({ ...artifact, content: newest.content, currentVersion: data.artifact.currentVersion, versions: data.artifact.versions });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Restore failed", "error");
    }
  }

  async function loadVersions() {
    setVersionsOpen((v) => !v);
    if (!versionsOpen) {
      const res = await fetch(`/api/artifacts/${artifact.id}/versions`);
      if (res.ok) {
        const data = await res.json();
        setVersions(data.versions);
      }
    }
  }

  async function download(format: "raw" | "pdf" | "docx" | "pptx" = "raw") {
    setExportOpen(false);
    if (downloadingFormat) return;
    setDownloadingFormat(format);
    try {
      const res = await fetch(`/api/artifacts/${artifact.id}/download?format=${format}`);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        toast(err?.error ? String(err.error) : `Download failed (${res.status})`, "error");
        return;
      }
      const blob = await res.blob();
      if (blob.size === 0) {
        toast("Export produced an empty file", "error");
        return;
      }
      const dispo = res.headers.get("Content-Disposition") ?? "";
      const match = dispo.match(/filename="([^"]+)"/);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const extMap: Record<string, string> = {
        html: "html",
        react: "jsx",
        markdown: "md",
        svg: "svg",
        mermaid: "mmd",
        code: "txt",
      };
      const ext = format === "raw" ? (extMap[artifact.type] ?? "txt") : format;
      a.download = match?.[1] ?? `${artifact.title}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast("Download started", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Download failed", "error");
    } finally {
      setDownloadingFormat(null);
    }
  }

  async function share() {
    try {
      if (hasShare && !shareUrl) {
        // revoke then re-create for a fresh link
        await fetch(`/api/artifacts/${artifact.id}/share`, { method: "DELETE" });
        setHasShare(false);
      }
      const res = await fetch(`/api/artifacts/${artifact.id}/share`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Share failed");
      setShareUrl(data.shareUrl);
      setHasShare(true);
      navigator.clipboard?.writeText(data.shareUrl).catch(() => {});
      toast("Share link created and copied", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Share failed", "error");
    }
  }

  async function revokeShare() {
    const res = await fetch(`/api/artifacts/${artifact.id}/share`, { method: "DELETE" });
    if (res.ok) {
      setHasShare(false);
      setShareUrl(null);
      toast("Share link revoked", "success");
    } else toast("Revoke failed", "error");
  }

  const page = variant === "page";
  const desktopWidthStyle =
    !page && !fullscreen
      ? ({
          "--artifact-w": panelWidthPx ? `${panelWidthPx}px` : "clamp(360px, 46vw, 760px)",
        } as React.CSSProperties)
      : undefined;

  return (
    <div
      className={`relative flex flex-col min-h-0 shrink-0 ${
        page
          ? "w-full h-full border-l"
          : fullscreen
            ? "fixed inset-0 z-[95] w-full h-dvh"
            : "fixed inset-0 z-[85] w-full border-l lg:static lg:z-auto lg:h-full lg:w-[var(--artifact-w)] lg:max-w-[74vw]"
      }`}
      style={{ background: "var(--surface)", borderColor: "var(--border)", ...desktopWidthStyle }}
      aria-label="Artifact workspace"
    >
      {resizing && <div className="fixed inset-0 z-[100] cursor-col-resize select-none" />}
      {!page && !fullscreen && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize artifact panel"
          title="Drag to resize artifact width"
          onMouseDown={(e) => {
            e.preventDefault();
            setResizing(true);
          }}
          className="hidden lg:flex items-center justify-center absolute -left-1.5 inset-y-0 w-3 cursor-col-resize z-30 group"
        >
          <span
            className="w-1 h-10 rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
            style={{ background: "var(--accent)" }}
          >
            <GripVertical size={10} className="text-white" />
          </span>
        </div>
      )}
      {/* header */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-12 border-b shrink-0" style={{ borderColor: "var(--border)" }}>
        {editing ? (
          <input className="input flex-1 py-1 min-w-[120px]" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Artifact title" />
        ) : (
          <div className="min-w-[120px] flex-1">
            <div className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{artifact.title}</div>
            <div className="text-[10px]" style={{ color: "var(--text-3)" }}>
              {artifact.type} · v{artifact.currentVersion}
            </div>
          </div>
        )}
        <button onClick={() => setEditing((v) => !v)} className="btn-ghost p-1.5 rounded shrink-0" title={editing ? "Cancel rename" : "Rename"} aria-label="Rename artifact">
          {editing ? <X size={14} /> : <Pencil size={14} />}
        </button>
        <button onClick={() => setReloadKey((k) => k + 1)} className="btn-ghost p-1.5 rounded shrink-0" title="Refresh preview" aria-label="Refresh preview">
          <RefreshCw size={14} />
        </button>
        <div className="flex rounded-lg overflow-hidden border shrink-0" style={{ borderColor: "var(--border)" }}>
          <button
            onClick={() => setTab("preview")}
            className="flex items-center gap-1 px-2 py-1.5 text-xs"
            style={{ background: tab === "preview" ? "var(--accent-soft)" : "transparent", color: tab === "preview" ? "var(--accent)" : "var(--text-2)" }}
            aria-label="Preview tab"
          >
            <Eye size={13} /> <span className="hidden sm:inline">Preview</span>
          </button>
          <button
            onClick={() => setTab("code")}
            className="flex items-center gap-1 px-2 py-1.5 text-xs border-l"
            style={{ background: tab === "code" ? "var(--accent-soft)" : "transparent", color: tab === "code" ? "var(--accent)" : "var(--text-2)", borderColor: "var(--border)" }}
            aria-label="Code tab"
          >
            <Code2 size={13} /> <span className="hidden sm:inline">Code</span>
          </button>
        </div>
        <button onClick={copyContent} className="btn-ghost px-2 py-1.5 rounded text-xs inline-flex items-center gap-1 shrink-0" title="Copy content" aria-label="Copy artifact content">
          {copiedCode ? <Check size={13} style={{ color: "var(--ok)" }} /> : <Copy size={13} />}
          <span className="hidden sm:inline">{copiedCode ? "Copied" : "Copy"}</span>
        </button>
        <button onClick={() => setFullscreen((v) => !v)} className="btn-ghost p-1.5 rounded shrink-0" title={fullscreen ? "Exit full screen" : "Full screen"} aria-label="Toggle full screen">
          {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        <button onClick={onClose} className="btn-ghost p-1.5 rounded shrink-0" title={page ? "Back to artifacts" : "Close panel"} aria-label={page ? "Back to artifacts" : "Close artifact panel"}>
          {page ? <ArrowLeft size={15} /> : <X size={15} />}
        </button>
      </div>

      {/* body */}
      <div className="flex-1 min-h-0 overflow-auto" style={{ background: tab === "preview" && artifact.type !== "markdown" ? "var(--surface-2)" : "var(--surface)" }}>
        {tab === "preview" ? (
          artifact.type === "markdown" ? (
            <div className="max-w-[700px] mx-auto px-5 sm:px-9 py-6 sm:py-8">
              <Markdown content={content} />
            </div>
          ) : artifact.type === "code" || artifact.type === "mermaid" ? (
            <div className="p-5">
              <Markdown content={fencedBlock(content, artifact.type === "mermaid" ? "mermaid" : "text")} />
            </div>
          ) : (
            <iframe
              key={reloadKey}
              ref={iframeRef}
              title={artifact.title}
              className="w-full h-full border-0"
              sandbox="allow-scripts allow-modals allow-popups"
              srcDoc={rendered}
            />
          )
        ) : (
          <div className="h-full min-h-0 flex flex-col">
            <textarea
              className="code-editor w-full flex-1 min-h-0 p-4 bg-transparent outline-none resize-none"
              style={{ color: "var(--text)" }}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                setSelection(null);
              }}
              onSelect={(e) => {
                const el = e.currentTarget;
                const start = el.selectionStart;
                const end = el.selectionEnd;
                if (end > start) setSelection({ start, end, text: content.slice(start, end) });
                else setSelection(null);
              }}
              spellCheck={false}
              aria-label="Artifact source code"
            />
            {selection && (
              <div className="border-t p-2 flex flex-wrap items-center gap-1.5 shrink-0" style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}>
                <span className="text-[10px] shrink-0" style={{ color: "var(--text-3)" }}>
                  {selection.text.length} chars selected
                </span>
                <input
                  className="input flex-1 min-w-[140px] py-1 text-xs"
                  placeholder="Tell CORTEX how to rewrite the selection…"
                  value={patchInstruction}
                  onChange={(e) => setPatchInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      applySelectionEdit();
                    }
                    if (e.key === "Escape") setSelection(null);
                  }}
                  aria-label="Selection edit instruction"
                />
                <button onClick={applySelectionEdit} className="btn btn-primary text-xs" disabled={patching || !patchInstruction.trim()}>
                  <Wand2 size={12} /> {patching ? "Rewriting…" : "Apply"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* footer actions */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-12 border-t shrink-0" style={{ borderColor: "var(--border)" }}>
        {(tab === "code" || editing) && (
          <button onClick={save} className="btn btn-primary text-xs" disabled={saving || (content === artifact.content && title === artifact.title)}>
            {saving ? "Saving…" : (<><Save size={13} /> Save version</>)}
          </button>
        )}
        <div className="relative">
          <button onClick={() => setExportOpen((v) => !v)} disabled={Boolean(downloadingFormat)} className="btn btn-secondary text-xs">
            <Download size={13} /> {downloadingFormat ? `Exporting ${downloadingFormat.toUpperCase()}…` : "Export"} <ChevronDown size={11} className="opacity-70" />
          </button>
          {exportOpen && (
            <>
              <div className="fixed inset-0 z-40" onMouseDown={() => setExportOpen(false)} />
              <div className="absolute left-0 bottom-10 z-50 card w-48 py-1 shadow-md" style={{ background: "var(--surface)" }}>
                {[
                  { id: "raw" as const, label: "Original file" },
                  { id: "pdf" as const, label: "PDF document (.pdf)" },
                  { id: "docx" as const, label: "Word document (.docx)" },
                  { id: "pptx" as const, label: "PowerPoint slides (.pptx)" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => download(opt.id)}
                    className="block w-full text-left px-3 py-2 text-xs hover:bg-[var(--surface-2)]"
                    style={{ color: "var(--text)" }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <button onClick={loadVersions} className="btn btn-secondary text-xs">
          <History size={13} /> Versions
        </button>
        {hasShare ? (
          <button onClick={revokeShare} className="btn btn-danger text-xs">
            <Trash2 size={13} /> Revoke share
          </button>
        ) : (
          <button onClick={share} className="btn btn-secondary text-xs">
            <Share2 size={13} /> Share
          </button>
        )}
        <div className="flex-1" />
        {hasShare && <Link2 size={13} style={{ color: "var(--ok)" }} aria-label="Shared" />}
      </div>

      {shareUrl && (
        <div className="px-3 pb-2 text-[11px] break-all" style={{ color: "var(--text-3)" }}>
          Public link: <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: "var(--accent)" }}>{shareUrl}</a>
        </div>
      )}

      {versionsOpen && (
        <div className="px-3 pb-3">
          <div className="card py-1 max-h-52 overflow-y-auto" style={{ background: "var(--surface)" }}>
            {(versions ?? []).map((v) => (
              <div key={v.id} className="flex items-center justify-between px-3 py-2 text-sm" style={{ color: "var(--text)" }}>
                <div className="min-w-0">
                  <div className="truncate">
                    v{v.version} · {v.note ?? "Saved"} · {new Date(v.createdAt).toLocaleString()}
                  </div>
                </div>
                {v.version !== artifact.currentVersion && (
                  <button onClick={() => restore(v.id)} className="btn btn-ghost text-xs">Restore</button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Wrap artifact content into a self-contained preview document. */
function fencedBlock(content: string, lang: string): string {
  const longestRun = (content.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `${fence}${lang}\n${content}\n${fence}`;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function buildPreviewHtml(type: string, content: string): string {
  const responsive = `<meta name="viewport" content="width=device-width, initial-scale=1"><style id="cortex-preview-base">html,body{max-width:100%}img,video,canvas,svg{max-width:100%;height:auto}pre{max-width:100%;overflow:auto}</style>`;
  const withBase = (doc: string) => {
    if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => m + responsive);
    if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, (m) => m + `<head>${responsive}</head>`);
    return `<!DOCTYPE html><html><head>${responsive}</head><body>${doc}</body></html>`;
  };
  if (type === "html") return withBase(content);
  if (type === "svg") return withBase(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="display:grid;place-items:center;min-height:100vh;margin:0;padding:12px;box-sizing:border-box">${content}</body></html>`);
  if (type === "react") {
    // Execute React artifacts inside the same sandboxed iframe via CDN React +
    // Babel. The source is base64-encoded so a `</script>` inside the artifact
    // can never break out of the wrapper element.
    const sourceB64 = utf8ToBase64(content);
    return withBase(`<!DOCTYPE html><html><head><meta charset="utf-8"><script src="https://cdn.tailwindcss.com"><\/script><script src="https://unpkg.com/react@18/umd/react.production.min.js"><\/script><script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"><\/script><script src="https://unpkg.com/recharts@2.12.7/umd/Recharts.min.js"><\/script><script src="https://unpkg.com/@babel/standalone/babel.min.js"><\/script></head><body style="margin:0"><div id="root"></div><script id="cortex-source" type="application/x-cortex-source">${sourceB64}</script><script>
(function () {
  var root = document.getElementById('root');
  var bytes = Uint8Array.from(atob(document.getElementById('cortex-source').textContent.trim()), function (c) { return c.charCodeAt(0); });
  var source = new TextDecoder().decode(bytes);
  var tail = \`
try {
  var Comp = typeof App !== 'undefined' ? App : (typeof Component !== 'undefined' ? Component : null);
  if (Comp) ReactDOM.createRoot(root).render(React.createElement(Comp));
  else root.innerHTML = '<p style="font-family:sans-serif;padding:16px">No <code>App</code> component found — define <code>function App() { ... }</code> at the top level.</p>';
} catch (e) {
  root.innerHTML = '<pre style="padding:16px;color:#b3453e">' + (e && e.message || e) + '</pre>';
}\`;
  try {
    var compiled = Babel.transform(source + tail, { presets: ['react'] }).code;
    new Function(compiled)();
  } catch (e) {
    root.innerHTML = '<pre style="padding:16px;color:#b3453e">' + (e && e.message || e) + '</pre>';
  }
})();
<\/script></body></html>`);
  }
  return withBase(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><pre>${content.replace(/</g, "&lt;")}</pre></body></html>`);
}
