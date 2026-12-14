"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Plus, Loader2, MessageSquare, Trash2, Pencil, X, Sparkles, Globe2 } from "lucide-react";
import { MODELS, AUTO_MODEL } from "@/lib/providers/registry";
import { useToast } from "@/components/Toast";

interface Assistant {
  id: string;
  name: string;
  description: string | null;
  emoji: string;
  model: string | null;
  effort: string | null;
  systemPrompt?: string;
  webSearch: boolean;
  starters: string[];
  isPublic: boolean;
  own?: boolean;
  _count?: { conversations: number };
}

const EMPTY = {
  id: "",
  name: "",
  description: "",
  emoji: "✨",
  model: AUTO_MODEL,
  effort: "medium",
  systemPrompt: "",
  webSearch: false,
  starters: "",
  isPublic: false,
};

export default function AssistantsPage() {
  const { toast } = useToast();
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const res = await fetch("/api/assistants");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load assistants");
      setAssistants(data.assistants ?? []);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load assistants", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let alive = true;
    fetch("/api/assistants")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load assistants");
        return data;
      })
      .then((data) => {
        if (alive) setAssistants(data.assistants ?? []);
      })
      .catch((e) => {
        if (alive) toast(e instanceof Error ? e.message : "Could not load assistants", "error");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [toast]);

  async function edit(id: string) {
    try {
      const res = await fetch(`/api/assistants/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load assistant");
      const a = data.assistant as Assistant;
      setForm({
        id: a.id,
        name: a.name,
        description: a.description ?? "",
        emoji: a.emoji,
        model: a.model ?? AUTO_MODEL,
        effort: a.effort ?? "medium",
        systemPrompt: a.systemPrompt ?? "",
        webSearch: a.webSearch,
        starters: a.starters.join("\n"),
        isPublic: a.isPublic,
      });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load assistant", "error");
    }
  }

  async function save() {
    if (!form || !form.name.trim() || !form.systemPrompt.trim()) {
      toast("Name and instructions are required", "error");
      return;
    }
    setSaving(true);
    try {
      const body = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        emoji: form.emoji || "✨",
        model: form.model === AUTO_MODEL ? null : form.model,
        effort: form.effort || null,
        systemPrompt: form.systemPrompt.trim(),
        webSearch: form.webSearch,
        starters: form.starters.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 6),
        isPublic: form.isPublic,
      };
      const res = await fetch(form.id ? `/api/assistants/${form.id}` : "/api/assistants", {
        method: form.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      toast(form.id ? "Assistant updated" : "Assistant created", "success");
      setForm(null);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  async function remove(a: Assistant) {
    if (!confirm(`Delete “${a.name}”? Existing chats keep their messages.`)) return;
    const res = await fetch(`/api/assistants/${a.id}`, { method: "DELETE" });
    if (res.ok) {
      toast("Assistant deleted", "success");
      load();
    } else toast("Delete failed", "error");
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-center gap-2 mb-1.5">
          <Bot size={19} style={{ color: "var(--accent)" }} />
          <h1 className="text-lg font-semibold" style={{ color: "var(--text)" }}>Assistants</h1>
          <div className="flex-1" />
          <button className="btn btn-primary text-sm" onClick={() => setForm({ ...EMPTY })}>
            <Plus size={14} /> New assistant
          </button>
        </div>
        <p className="text-sm mb-6" style={{ color: "var(--text-2)" }}>
          Reusable personas with their own instructions, model defaults and starter prompts. Start a chat and the assistant&apos;s prompt is applied automatically.
        </p>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>
        ) : assistants.length === 0 ? (
          <div className="card border-dashed p-10 text-center">
            <Sparkles size={22} className="mx-auto mb-2" style={{ color: "var(--text-3)" }} />
            <p className="text-sm" style={{ color: "var(--text-2)" }}>No assistants yet. Create one for research, coding, writing, or your own workflow.</p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {assistants.map((a) => (
              <div key={a.id} className="card p-4 flex flex-col">
                <div className="flex items-start gap-2.5">
                  <span className="text-2xl shrink-0" aria-hidden>{a.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{a.name}</div>
                    <div className="text-[11px] line-clamp-2 mt-0.5" style={{ color: "var(--text-3)" }}>{a.description || "Custom assistant"}</div>
                  </div>
                  {a.isPublic && <Globe2 size={12} className="shrink-0" style={{ color: "var(--text-3)" }} aria-label="Public" />}
                </div>
                <div className="flex flex-wrap gap-1 mt-2">
                  {a.model && <span className="chip text-[9px]">{MODELS.find((m) => m.id === a.model)?.name ?? a.model}</span>}
                  {a.webSearch && <span className="chip text-[9px]">web search</span>}
                  {typeof a._count?.conversations === "number" && <span className="chip text-[9px]">{a._count.conversations} chats</span>}
                </div>
                <div className="flex-1" />
                <div className="flex items-center gap-1 mt-3 pt-2 border-t" style={{ borderColor: "var(--border)" }}>
                  <Link href={`/chat?assistant=${a.id}`} className="btn btn-primary text-xs">
                    <MessageSquare size={12} /> Chat
                  </Link>
                  {a.own && (
                    <>
                      <button className="btn btn-ghost text-xs" onClick={() => edit(a.id)}><Pencil size={12} /> Edit</button>
                      <button className="btn-ghost p-1.5 rounded ml-auto" onClick={() => remove(a)} style={{ color: "var(--danger)" }} aria-label={`Delete ${a.name}`}><Trash2 size={13} /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {form && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.45)" }} onMouseDown={(e) => { if (e.target === e.currentTarget) setForm(null); }}>
          <div className="card w-full max-w-lg max-h-[90vh] overflow-y-auto p-5" role="dialog" aria-modal="true" aria-label="Assistant editor">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="font-semibold" style={{ color: "var(--text)" }}>{form.id ? "Edit assistant" : "New assistant"}</h2>
              <div className="flex-1" />
              <button className="btn-ghost p-1.5 rounded" onClick={() => setForm(null)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-[72px_1fr] gap-2 mb-3">
              <label className="block">
                <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Emoji</span>
                <input className="input text-center" value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value.slice(0, 4) })} />
              </label>
              <label className="block">
                <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Name</span>
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
              </label>
            </div>
            <label className="block mb-3">
              <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Description</span>
              <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={400} />
            </label>
            <label className="block mb-3">
              <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Instructions (system prompt)</span>
              <textarea className="input min-h-[130px]" value={form.systemPrompt} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} placeholder="You are a… Always… Never…" />
            </label>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <label className="block">
                <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Model</span>
                <select className="input" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
                  <option value={AUTO_MODEL}>Auto</option>
                  {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Reasoning effort</span>
                <select className="input" value={form.effort} onChange={(e) => setForm({ ...form, effort: e.target.value })}>
                  <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                </select>
              </label>
            </div>
            <label className="block mb-3">
              <span className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Starter prompts (one per line)</span>
              <textarea className="input min-h-[70px]" value={form.starters} onChange={(e) => setForm({ ...form, starters: e.target.value })} />
            </label>
            <div className="flex flex-wrap items-center gap-4 mb-4 text-xs" style={{ color: "var(--text-2)" }}>
              <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.webSearch} onChange={(e) => setForm({ ...form, webSearch: e.target.checked })} /> Web search on by default</label>
              <label className="inline-flex items-center gap-2"><input type="checkbox" checked={form.isPublic} onChange={(e) => setForm({ ...form, isPublic: e.target.checked })} /> Public in gallery</label>
            </div>
            <div className="flex justify-end gap-2">
              <button className="btn btn-ghost" onClick={() => setForm(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={saving}>
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {saving ? "Saving…" : "Save assistant"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
