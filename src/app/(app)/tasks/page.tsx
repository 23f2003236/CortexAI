"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarClock, Plus, Play, Trash2, Pencil, X, Loader2, Globe,
  ArrowUpRight, Power, Sparkles,
} from "lucide-react";
import { MODELS, AUTO_MODEL, modelLabel } from "@/lib/providers/registry";
import { useToast } from "@/components/Toast";

interface TaskItem {
  id: string;
  name: string;
  prompt: string;
  model: string | null;
  effort: string | null;
  webSearch: boolean;
  frequency: "once" | "daily" | "weekly";
  timeOfDay: string;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastConversationId: string | null;
}

const EMPTY_FORM = {
  id: "",
  name: "",
  prompt: "",
  model: AUTO_MODEL,
  effort: "medium" as "low" | "medium" | "high",
  webSearch: true,
  frequency: "daily" as "once" | "daily" | "weekly",
  timeOfDay: "08:00",
  enabled: true,
};

const TASK_TEMPLATES = [
  {
    name: "Morning AI & Tech Briefing",
    prompt: "Search the web for the top 5 AI, LLM, and software engineering breakthroughs from the last 24 hours. Summarize with sources and why each matters.",
    webSearch: true,
    frequency: "daily" as const,
    timeOfDay: "08:00",
  },
  {
    name: "Weekly Security & CVE Digest",
    prompt: "Search for critical web, Node.js, and cloud security advisories from this past week and provide remediation steps.",
    webSearch: true,
    frequency: "weekly" as const,
    timeOfDay: "09:00",
  },
];

export default function TasksPage() {
  const { toast } = useToast();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null);
  const [saving, setSaving] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/tasks")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? "Failed to load tasks");
        return d;
      })
      .then((d) => alive && setTasks(d.tasks ?? []))
      .catch((e) => alive && toast(e instanceof Error ? e.message : "Failed to load tasks", "error"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [toast]);

  async function reload() {
    const res = await fetch("/api/tasks");
    if (res.ok) {
      const d = await res.json();
      setTasks(d.tasks ?? []);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    try {
      const isEdit = Boolean(form.id);
      const res = await fetch(isEdit ? `/api/tasks/${form.id}` : "/api/tasks", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          prompt: form.prompt.trim(),
          model: form.model,
          effort: form.effort,
          webSearch: form.webSearch,
          frequency: form.frequency,
          timeOfDay: form.timeOfDay,
          enabled: form.enabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      toast(isEdit ? "Scheduled task updated" : "Scheduled task created", "success");
      setForm(null);
      await reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled(t: TaskItem) {
    const res = await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !t.enabled }),
    });
    if (res.ok) {
      toast(!t.enabled ? "Task enabled" : "Task paused", "success");
      await reload();
    }
  }

  async function runNow(t: TaskItem) {
    if (runningId) return;
    setRunningId(t.id);
    toast(`Running “${t.name}”…`, "info");
    try {
      const res = await fetch(`/api/tasks/${t.id}/run`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Run failed");
      toast("Task finished — output saved as a conversation", "success");
      window.dispatchEvent(new Event("cortex:conversations-updated"));
      await reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Run failed", "error");
    } finally {
      setRunningId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this scheduled task?")) return;
    const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast("Task deleted", "success");
      setTasks((prev) => prev.filter((t) => t.id !== id));
    } else toast("Delete failed", "error");
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl flex items-center gap-2.5" style={{ color: "var(--text)" }}>
              <CalendarClock size={24} style={{ color: "var(--accent)" }} /> Scheduled Tasks
            </h1>
            <p className="text-sm mt-1" style={{ color: "var(--text-3)" }}>
              Run recurring AI briefings, research digests, and automated reports in the background.
            </p>
          </div>
          <button onClick={() => setForm({ ...EMPTY_FORM })} className="btn btn-primary text-xs">
            <Plus size={14} /> New scheduled task
          </button>
        </div>

        {/* quick templates */}
        {!form && tasks.length === 0 && !loading && (
          <div className="grid sm:grid-cols-2 gap-3 mb-6">
            {TASK_TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => setForm({ ...EMPTY_FORM, ...tpl })}
                className="card p-4 text-left hover:border-[var(--accent)] transition-colors"
              >
                <div className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text)" }}>
                  <Sparkles size={14} style={{ color: "var(--accent)" }} /> {tpl.name}
                </div>
                <p className="text-xs mt-1.5 line-clamp-2" style={{ color: "var(--text-3)" }}>{tpl.prompt}</p>
                <div className="text-[11px] mt-2" style={{ color: "var(--accent)" }}>
                  Use template · {tpl.frequency} at {tpl.timeOfDay}
                </div>
              </button>
            ))}
          </div>
        )}

        {form && (
          <form onSubmit={submit} className="card p-5 mb-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium" style={{ color: "var(--text)" }}>
                {form.id ? "Edit scheduled task" : "Create scheduled task"}
              </h2>
              <button type="button" onClick={() => setForm(null)} className="btn-ghost p-1.5 rounded">
                <X size={15} />
              </button>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Task name</label>
                <input
                  required
                  className="input text-sm"
                  placeholder="Morning AI Briefing"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Frequency</label>
                <select
                  className="input text-sm"
                  value={form.frequency}
                  onChange={(e) => setForm({ ...form, frequency: e.target.value as "once" | "daily" | "weekly" })}
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="once">Once</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Run time (local)</label>
                <input
                  type="time"
                  required
                  className="input text-sm"
                  value={form.timeOfDay}
                  onChange={(e) => setForm({ ...form, timeOfDay: e.target.value })}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Prompt</label>
              <textarea
                required
                rows={4}
                className="input text-sm"
                placeholder="What should CORTEX research, write, or analyze each run?"
                value={form.prompt}
                onChange={(e) => setForm({ ...form, prompt: e.target.value })}
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Model</label>
                <select className="input text-sm" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>
                  <option value={AUTO_MODEL}>Auto (recommended)</option>
                  {MODELS.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Effort</label>
                <select
                  className="input text-sm"
                  value={form.effort}
                  onChange={(e) => setForm({ ...form, effort: e.target.value as "low" | "medium" | "high" })}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm py-2 cursor-pointer" style={{ color: "var(--text-2)" }}>
                <input
                  type="checkbox"
                  checked={form.webSearch}
                  onChange={(e) => setForm({ ...form, webSearch: e.target.checked })}
                />
                Enable live web search
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForm(null)} className="btn btn-secondary text-xs">Cancel</button>
              <button type="submit" disabled={saving} className="btn btn-primary text-xs">
                {saving && <Loader2 size={13} className="animate-spin" />}
                {form.id ? "Save changes" : "Schedule task"}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm" style={{ color: "var(--text-3)" }}>Loading scheduled tasks…</div>
        ) : tasks.length === 0 ? (
          <div className="card p-8 text-center">
            <p className="text-sm" style={{ color: "var(--text-2)" }}>No scheduled tasks yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.map((t) => (
              <div key={t.id} className="card p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-sm" style={{ color: "var(--text)" }}>{t.name}</span>
                    <span className="chip text-[10px] capitalize">{t.frequency} · {t.timeOfDay}</span>
                    {t.webSearch && (
                      <span className="chip text-[10px]"><Globe size={10} /> Web</span>
                    )}
                    <span
                      className="chip text-[10px]"
                      style={t.enabled ? { color: "var(--accent)", background: "var(--accent-soft)" } : undefined}
                    >
                      {t.enabled ? "Active" : "Paused"}
                    </span>
                  </div>
                  <p className="text-xs mt-1.5 line-clamp-2" style={{ color: "var(--text-2)" }}>{t.prompt}</p>
                  <div className="flex flex-wrap gap-3 mt-2 text-[11px]" style={{ color: "var(--text-3)" }}>
                    <span>Model: {t.model === AUTO_MODEL ? "Auto" : modelLabel(t.model)}</span>
                    <span>Next run: {new Date(t.nextRunAt).toLocaleString()}</span>
                    {t.lastRunAt && <span>Last run: {new Date(t.lastRunAt).toLocaleString()}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {t.lastConversationId && (
                    <Link href={`/chat/${t.lastConversationId}`} className="btn btn-secondary text-xs">
                      Latest output <ArrowUpRight size={13} />
                    </Link>
                  )}
                  <button
                    onClick={() => runNow(t)}
                    disabled={runningId !== null}
                    className="btn btn-secondary text-xs"
                    title="Run now"
                  >
                    {runningId === t.id ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                    Run now
                  </button>
                  <button onClick={() => toggleEnabled(t)} className="btn-ghost p-2 rounded" title={t.enabled ? "Pause" : "Enable"}>
                    <Power size={14} style={{ color: t.enabled ? "var(--accent)" : "var(--text-3)" }} />
                  </button>
                  <button
                    onClick={() =>
                      setForm({
                        id: t.id,
                        name: t.name,
                        prompt: t.prompt,
                        model: t.model ?? AUTO_MODEL,
                        effort: (t.effort as "low" | "medium" | "high") ?? "medium",
                        webSearch: t.webSearch,
                        frequency: t.frequency,
                        timeOfDay: t.timeOfDay,
                        enabled: t.enabled,
                      })
                    }
                    className="btn-ghost p-2 rounded"
                    title="Edit task"
                  >
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => remove(t.id)} className="btn-ghost p-2 rounded" style={{ color: "var(--danger)" }} title="Delete task">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
