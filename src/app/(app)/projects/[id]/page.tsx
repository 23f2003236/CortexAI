"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Upload, FileText, Trash2, Loader2, MessageSquarePlus, Search, FolderKanban, Save, Plus } from "lucide-react";
import { useToast } from "@/components/Toast";
import { ConversationView } from "@/components/ConversationView";

type Tab = "chat" | "knowledge" | "settings";

interface ProjectDetail {
  project: { id: string; name: string; description: string | null; icon: string; instructions: string | null };
  files: Array<{ id: string; fileName: string; size: number; charCount: number; chunkCount: number; status: string; error: string | null; createdAt: string }>;
  conversations: Array<{ id: string; title: string; updatedAt: string; _count: { messages: number } }>;
  artifacts: Array<{ id: string; title: string; type: string; updatedAt: string }>;
}

export default function ProjectWorkspacePage() {
  return (
    <Suspense fallback={<div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>}>
      <ProjectWorkspaceInner />
    </Suspense>
  );
}

function ProjectWorkspaceInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const initialFileId = searchParams.get("file");
  const projectId = params.id;
  const router = useRouter();
  const { toast } = useToast();
  const [data, setData] = useState<ProjectDetail | null>(null);
  const [tab, setTab] = useState<Tab>(initialFileId ? "knowledge" : "chat");
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [retrievalQuery, setRetrievalQuery] = useState("");
  const [retrievalResults, setRetrievalResults] = useState<Array<{ text: string; fileName: string; idx: number }>>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [highlightFile, setHighlightFile] = useState<string | null>(initialFileId);
  const [prevFileParam, setPrevFileParam] = useState<string | null>(initialFileId);
  const fileInput = useRef<HTMLInputElement>(null);

  if (initialFileId !== prevFileParam) {
    setPrevFileParam(initialFileId);
    if (initialFileId) {
      setTab("knowledge");
      setHighlightFile(initialFileId);
    }
  }

  const load = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`);
    if (!res.ok) {
      toast("Project not found", "error");
      router.push("/projects");
      return;
    }
    const d = await res.json();
    setData(d);
    setName(d.project.name);
    setDescription(d.project.description ?? "");
    setInstructions(d.project.instructions ?? "");
  }, [projectId, router, toast]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/projects/${projectId}`)
      .then(async (res) => {
        if (!res.ok) {
          toast("Project not found", "error");
          router.push("/projects");
          return null;
        }
        return res.json();
      })
      .then((d) => {
        if (!alive || !d) return;
        setData(d);
        setName(d.project.name);
        setDescription(d.project.description ?? "");
        setInstructions(d.project.instructions ?? "");
      })
      .catch(() => {
        if (alive) toast("Project not found", "error");
      });
    const obs = () => {
      void load();
    };
    window.addEventListener("cortex:conversations-updated", obs);
    return () => {
      alive = false;
      window.removeEventListener("cortex:conversations-updated", obs);
    };
  }, [projectId, router, toast, load]);

  useEffect(() => {
    if (tab !== "knowledge" || !highlightFile) return;
    const el = document.getElementById(`knowledge-file-${highlightFile}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [tab, highlightFile, data]);

  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(files)) fd.append("files", f);
      const res = await fetch(`/api/projects/${projectId}/files`, { method: "POST", body: fd });
      const d = await res.json();
      for (const r of d.results ?? []) {
        if (r.status === "ready") toast(`${r.fileName}: ${r.chunkCount} chunks indexed`, "success");
        else toast(`${r.fileName}: ${r.error}`, "error");
      }
      await load();
    } catch {
      toast("Upload failed", "error");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function removeFile(fileId: string) {
    const res = await fetch(`/api/projects/${projectId}/files/${fileId}`, { method: "DELETE" });
    if (res.ok) {
      toast("File removed", "success");
      load();
    } else toast("Remove failed", "error");
  }

  async function saveSettings() {
    setSavingSettings(true);
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || undefined, description: description.trim() || null, instructions: instructions.trim() || null }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast("Project updated", "success");
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSavingSettings(false);
    }
  }

  async function testRetrieval() {
    if (!retrievalQuery.trim()) return;
    const res = await fetch(`/api/projects/${projectId}/search?q=${encodeURIComponent(retrievalQuery.trim())}`);
    const d = await res.json();
    setRetrievalResults(d.results ?? []);
  }

  async function deleteProject() {
    if (!data) return;
    if (!confirm(`Delete “${data.project.name}” and all its chats, files and artifacts?`)) return;
    const res = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
    if (res.ok) router.push("/projects");
  }

  if (!data) {
    return <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>;
  }

  const activeConversation = data.conversations.find((c) => c.id === activeChat);

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col">
      {/* header */}
      <div className="min-h-12 shrink-0 flex flex-wrap items-center gap-x-2 gap-y-1 px-3 sm:px-4 py-1.5 border-b" style={{ borderColor: "var(--border)" }}>
        <Link href="/projects" className="btn-ghost p-1.5 rounded shrink-0" aria-label="Back to projects"><ArrowLeft size={15} /></Link>
        <FolderKanban size={15} className="shrink-0" style={{ color: "var(--accent)" }} />
        <span className="text-sm font-medium truncate max-w-[45vw] sm:max-w-xs" style={{ color: "var(--text)" }}>{data.project.name}</span>
        <div className="flex-1" />
        <div className="flex rounded-lg overflow-hidden border shrink-0" style={{ borderColor: "var(--border)" }}>
          {(["chat", "knowledge", "settings"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => { setTab(t); setActiveChat(null); }}
              className="px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs capitalize border-l first:border-l-0"
              style={{ background: tab === t ? "var(--accent-soft)" : "transparent", color: tab === t ? "var(--accent)" : "var(--text-2)", borderColor: "var(--border)" }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {tab === "chat" && (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* desktop chat list */}
          <div className="hidden md:block w-60 shrink-0 border-r overflow-y-auto p-2.5" style={{ borderColor: "var(--border)" }}>
            <button onClick={() => setActiveChat(null)} className="btn btn-primary w-full text-xs mb-2">
              <MessageSquarePlus size={13} /> New project chat
            </button>
            <div
              className="rounded-lg border px-2.5 py-2 mb-2.5 text-[11px] leading-snug"
              style={{ borderColor: "var(--border)", background: "var(--surface-2)", color: "var(--text-3)" }}
            >
              Connected workspace: instructions, files &amp; sibling chats are shared across all threads here.
            </div>
            {data.conversations.length === 0 && <p className="text-xs px-1 py-2" style={{ color: "var(--text-3)" }}>No chats in this project yet.</p>}
            {data.conversations.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveChat(c.id)}
                className="block w-full text-left rounded-lg px-2.5 py-2 hover:bg-[var(--surface-3)]"
                style={{ background: activeChat === c.id ? "var(--surface-3)" : undefined }}
              >
                <div className="text-xs truncate" style={{ color: "var(--text)" }}>{c.title}</div>
                <div className="text-[10px]" style={{ color: "var(--text-3)" }}>{new Date(c.updatedAt).toLocaleString()}</div>
              </button>
            ))}
          </div>

          {/* mobile chat picker */}
          <div className="md:hidden shrink-0 border-b px-2 py-2 flex gap-1.5 overflow-x-auto no-scrollbar" style={{ borderColor: "var(--border)" }}>
            <button
              onClick={() => setActiveChat(null)}
              className="btn btn-primary text-[11px] py-1.5 px-2.5 shrink-0"
            >
              <Plus size={12} /> New
            </button>
            {data.conversations.map((c) => (
              <button
                key={c.id}
                onClick={() => setActiveChat(c.id)}
                className="chip shrink-0 max-w-[180px]"
                style={{ background: activeChat === c.id ? "var(--accent-soft)" : undefined, color: activeChat === c.id ? "var(--accent)" : undefined }}
              >
                <span className="truncate">{c.title}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 min-w-0 min-h-0 flex">
            {activeConversation ? (
              <ConversationView
                key={activeConversation.id}
                mode="normal"
                navigateOnCreate={false}
                autoLoad
                conversation={{ id: activeConversation.id, title: activeConversation.title, model: null, effort: null, projectId }}
                projectName={data.project.name}
              />
            ) : (
              <ConversationView
                key="new-project-chat"
                mode="normal"
                navigateOnCreate={false}
                conversation={{ id: "", title: "New project chat", model: null, effort: null, projectId }}
                projectName={data.project.name}
                onCreated={(newId) => {
                  setActiveChat(newId);
                  void load();
                }}
              />
            )}
          </div>
        </div>
      )}

      {tab === "knowledge" && (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 max-w-3xl w-full mx-auto">
          <h2 className="font-semibold mb-1" style={{ color: "var(--text)" }}>Project knowledge</h2>
          <p className="text-sm mb-5 leading-relaxed" style={{ color: "var(--text-2)" }}>
            Upload documents — PDF, DOCX, TXT, MD, CSV, JSON, HTML, XLSX or code files. They are chunked, indexed, and the
            most relevant passages are injected into this project&apos;s chats.
          </p>

          <div
            className="card border-dashed p-8 text-center cursor-pointer mb-6 hover:bg-[var(--surface-2)] transition-colors"
            onClick={() => fileInput.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); uploadFiles(e.dataTransfer.files); }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInput.current?.click(); }}
            aria-label="Upload knowledge files"
          >
            <input ref={fileInput} type="file" multiple hidden onChange={(e) => uploadFiles(e.target.files)} />
            {uploading ? (
              <div className="flex items-center justify-center gap-2 text-sm" style={{ color: "var(--accent)" }}>
                <Loader2 size={16} className="animate-spin" /> Extracting and indexing…
              </div>
            ) : (
              <>
                <Upload size={22} className="mx-auto mb-2" style={{ color: "var(--text-3)" }} />
                <p className="text-sm" style={{ color: "var(--text-2)" }}>Click to upload or drag files here</p>
              </>
            )}
          </div>

          {data.files.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--text-3)" }}>No knowledge files yet.</p>
          ) : (
            <div className="space-y-2">
              {data.files.map((f) => (
                <div key={f.id} id={`knowledge-file-${f.id}`} className="flex items-center gap-3 card px-4 py-3" style={highlightFile === f.id ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px var(--accent-soft)" } : undefined}>
                  <FileText size={16} style={{ color: f.status === "ready" ? "var(--accent)" : "var(--danger)" }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm truncate" style={{ color: "var(--text)" }}>{f.fileName}</div>
                    <div className="text-xs" style={{ color: "var(--text-3)" }}>
                      {f.status === "ready" ? `${(f.size / 1024).toFixed(0)} KB · ${f.charCount.toLocaleString()} chars · ${f.chunkCount} chunks` : `Error: ${f.error}`}
                    </div>
                  </div>
                  <button onClick={() => removeFile(f.id)} className="btn-ghost p-1.5 rounded" style={{ color: "var(--danger)" }} aria-label={`Remove ${f.fileName}`}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {data.files.length > 0 && (
            <div className="mt-8">
              <h3 className="text-sm font-medium mb-2" style={{ color: "var(--text)" }}>Test retrieval</h3>
              <div className="flex gap-2">
                <input className="input" placeholder="Ask a question to preview which chunks would be retrieved…" value={retrievalQuery} onChange={(e) => setRetrievalQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && testRetrieval()} />
                <button onClick={testRetrieval} className="btn btn-secondary shrink-0" aria-label="Run retrieval test"><Search size={14} /></button>
              </div>
              {retrievalResults.length > 0 && (
                <div className="mt-3 space-y-2">
                  {retrievalResults.map((r, i) => (
                    <div key={i} className="card p-3">
                      <div className="text-xs mb-1" style={{ color: "var(--accent)" }}>{r.fileName} · chunk {r.idx + 1}</div>
                      <div className="text-xs line-clamp-4" style={{ color: "var(--text-2)" }}>{r.text}</div>
                    </div>
                  ))}
                </div>
              )}
              {retrievalQuery && retrievalResults.length === 0 && (
                <p className="text-xs mt-2" style={{ color: "var(--text-3)" }}>No matching chunks found for that query.</p>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "settings" && (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 max-w-2xl w-full mx-auto space-y-4">
          <h2 className="font-semibold" style={{ color: "var(--text)" }}>Project settings</h2>
          <label className="block">
            <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block">
            <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Description</span>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="block">
            <span className="block text-sm font-medium mb-1.5" style={{ color: "var(--text)" }}>Custom instructions</span>
            <textarea className="input min-h-[110px]" placeholder="Applied to every chat in this project…" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button onClick={saveSettings} className="btn btn-primary" disabled={savingSettings}>
              {savingSettings ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save changes
            </button>
            <button onClick={deleteProject} className="btn btn-danger"><Trash2 size={14} /> Delete project</button>
          </div>
        </div>
      )}
    </div>
  );
}
