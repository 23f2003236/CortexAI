"use client";

import { useEffect, useState } from "react";
import {
  Plug, Plus, Trash2, Pencil, X, Loader2, Power, CheckCircle2,
  GitBranch, Webhook, Cpu, RefreshCw, KeyRound,
} from "lucide-react";
import { useToast } from "@/components/Toast";

interface ConnectorItem {
  id: string;
  name: string;
  type: "github" | "webhook" | "mcp";
  url: string;
  hasToken: boolean;
  config: { method?: string };
  enabled: boolean;
}

const EMPTY = {
  id: "",
  name: "",
  type: "github" as "github" | "webhook" | "mcp",
  url: "",
  token: "",
  method: "POST" as "POST" | "GET",
  enabled: true,
  hasToken: false,
};

export default function ConnectorsPage() {
  const { toast } = useToast();
  const [connectors, setConnectors] = useState<ConnectorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; summary: string }>>({});

  useEffect(() => {
    let alive = true;
    fetch("/api/connectors")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? "Failed to load connectors");
        return d;
      })
      .then((d) => alive && setConnectors(d.connectors ?? []))
      .catch((e) => alive && toast(e instanceof Error ? e.message : "Failed to load connectors", "error"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [toast]);

  async function reload() {
    const res = await fetch("/api/connectors");
    if (res.ok) {
      const d = await res.json();
      setConnectors(d.connectors ?? []);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    try {
      const isEdit = Boolean(form.id);
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        type: form.type,
        url: form.url.trim(),
        config: form.type === "webhook" ? { method: form.method } : {},
        enabled: form.enabled,
      };
      if (!isEdit || form.token.trim()) {
        body.token = form.token.trim() || null;
      }
      const res = await fetch(isEdit ? `/api/connectors/${form.id}` : "/api/connectors", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      toast(isEdit ? "Connector updated" : "Connector added", "success");
      setForm(null);
      await reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  async function runTest(id: string) {
    setTestingId(id);
    try {
      const res = await fetch(`/api/connectors/${id}/test`, { method: "POST" });
      const data = await res.json();
      setTestResults((prev) => ({ ...prev, [id]: { ok: Boolean(data.ok), summary: data.summary ?? "No response" } }));
      if (data.ok) toast("Connector verified", "success");
      else toast(data.summary ?? "Connection check failed", "error");
    } catch {
      toast("Connection test failed", "error");
    } finally {
      setTestingId(null);
    }
  }

  async function toggleEnabled(c: ConnectorItem) {
    const res = await fetch(`/api/connectors/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !c.enabled }),
    });
    if (res.ok) {
      toast(!c.enabled ? "Connector enabled" : "Connector disabled", "success");
      await reload();
    }
  }

  async function remove(id: string) {
    if (!confirm("Remove this connector?")) return;
    const res = await fetch(`/api/connectors/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast("Connector deleted", "success");
      setConnectors((prev) => prev.filter((c) => c.id !== id));
    } else toast("Delete failed", "error");
  }

  const TypeIcon = (t: string) => (t === "github" ? GitBranch : t === "mcp" ? Cpu : Webhook);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl flex items-center gap-2.5" style={{ color: "var(--text)" }}>
              <Plug size={24} style={{ color: "var(--accent)" }} /> Connectors
            </h1>
            <p className="text-sm mt-1" style={{ color: "var(--text-3)" }}>
              Connect GitHub repositories, remote HTTP MCP tool servers, or webhooks to use directly inside chat.
            </p>
          </div>
          <button onClick={() => setForm({ ...EMPTY })} className="btn btn-primary text-xs">
            <Plus size={14} /> Add connector
          </button>
        </div>

        {form && (
          <form onSubmit={submit} className="card p-5 mb-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium" style={{ color: "var(--text)" }}>
                {form.id ? "Edit connector" : "New connector"}
              </h2>
              <button type="button" onClick={() => setForm(null)} className="btn-ghost p-1.5 rounded">
                <X size={15} />
              </button>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Name</label>
                <input
                  required
                  className="input text-sm"
                  placeholder="Next.js Docs / Team MCP"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>Type</label>
                <select
                  className="input text-sm"
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value as "github" | "webhook" | "mcp" })}
                >
                  <option value="github">GitHub repository</option>
                  <option value="mcp">MCP (JSON-RPC HTTP)</option>
                  <option value="webhook">Webhook (REST JSON)</option>
                </select>
              </div>
              {form.type === "webhook" && (
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>HTTP Method</label>
                  <select
                    className="input text-sm"
                    value={form.method}
                    onChange={(e) => setForm({ ...form, method: e.target.value as "POST" | "GET" })}
                  >
                    <option value="POST">POST (JSON query)</option>
                    <option value="GET">GET</option>
                  </select>
                </div>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>
                  {form.type === "github" ? "Repository (owner/repo or URL)" : "Endpoint URL (https://...)"}
                </label>
                <input
                  required
                  className="input text-sm"
                  placeholder={form.type === "github" ? "vercel/next.js" : "https://example.com/mcp"}
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-2)" }}>
                  Bearer token {form.hasToken ? "(leave blank to keep current)" : "(optional)"}
                </label>
                <input
                  type="password"
                  className="input text-sm"
                  placeholder="ghp_... or secret bearer token"
                  value={form.token}
                  onChange={(e) => setForm({ ...form, token: e.target.value })}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setForm(null)} className="btn btn-secondary text-xs">Cancel</button>
              <button type="submit" disabled={saving} className="btn btn-primary text-xs">
                {saving && <Loader2 size={13} className="animate-spin" />}
                {form.id ? "Save connector" : "Create connector"}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm" style={{ color: "var(--text-3)" }}>Loading connectors…</div>
        ) : connectors.length === 0 ? (
          <div className="card p-8 text-center">
            <p className="text-sm" style={{ color: "var(--text-2)" }}>
              No connectors configured yet. Add a GitHub repo, MCP server, or webhook to empower your chats.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {connectors.map((c) => {
              const Icon = TypeIcon(c.type);
              const test = testResults[c.id];
              return (
                <div key={c.id} className="card p-4 flex flex-col gap-2">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                        <Icon size={17} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-sm" style={{ color: "var(--text)" }}>{c.name}</span>
                          <span className="chip text-[10px] uppercase">{c.type}</span>
                          {c.hasToken && (
                            <span className="chip text-[10px]"><KeyRound size={10} /> Token set</span>
                          )}
                          <span
                            className="chip text-[10px]"
                            style={c.enabled ? { color: "var(--accent)", background: "var(--accent-soft)" } : undefined}
                          >
                            {c.enabled ? "Enabled" : "Disabled"}
                          </span>
                        </div>
                        <div className="text-xs truncate mt-0.5" style={{ color: "var(--text-3)" }}>{c.url}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => runTest(c.id)}
                        disabled={testingId === c.id}
                        className="btn btn-secondary text-xs"
                      >
                        {testingId === c.id ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                        Test
                      </button>
                      <button onClick={() => toggleEnabled(c)} className="btn-ghost p-2 rounded" title={c.enabled ? "Disable" : "Enable"}>
                        <Power size={14} style={{ color: c.enabled ? "var(--accent)" : "var(--text-3)" }} />
                      </button>
                      <button
                        onClick={() =>
                          setForm({
                            id: c.id,
                            name: c.name,
                            type: c.type,
                            url: c.url,
                            token: "",
                            method: c.config?.method === "GET" ? "GET" : "POST",
                            enabled: c.enabled,
                            hasToken: c.hasToken,
                          })
                        }
                        className="btn-ghost p-2 rounded"
                        title="Edit connector"
                      >
                        <Pencil size={14} />
                      </button>
                      <button onClick={() => remove(c.id)} className="btn-ghost p-2 rounded" style={{ color: "var(--danger)" }} title="Delete">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {test && (
                    <div
                      className="text-xs rounded-lg px-3 py-1.5 flex items-center gap-2"
                      style={{
                        background: test.ok ? "var(--accent-soft)" : "var(--danger-soft)",
                        color: test.ok ? "var(--text)" : "var(--danger)",
                      }}
                    >
                      <CheckCircle2 size={13} className="shrink-0" />
                      <span>{test.summary}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
