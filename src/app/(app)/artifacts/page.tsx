"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, Search, Loader2, Trash2, ExternalLink } from "lucide-react";
import { useToast } from "@/components/Toast";

interface Artifact {
  id: string;
  title: string;
  description: string | null;
  type: string;
  currentVersion: number;
  updatedAt: string;
  versions?: Array<{ version: number }>;
}

export default function ArtifactsPage() {
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const { toast } = useToast();

  useEffect(() => {
    fetch("/api/artifacts").then((r) => r.json()).then((d) => setArtifacts(d.artifacts ?? [])).finally(() => setLoading(false));
  }, []);

  async function remove(id: string, title: string) {
    if (!confirm(`Delete artifact “${title}”? Its version history and share links are removed too.`)) return;
    const res = await fetch(`/api/artifacts/${id}`, { method: "DELETE" });
    if (res.ok) {
      setArtifacts((a) => a.filter((x) => x.id !== id));
      toast("Artifact deleted", "success");
    } else toast("Delete failed", "error");
  }

  const filtered = artifacts.filter((a) => a.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="page-container py-6 sm:py-8 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
          <h1 className="text-2xl font-semibold tracking-tight" style={{ color: "var(--text)" }}>Artifacts</h1>
          <Link href="/explore" className="btn btn-secondary"><Sparkles size={14} /> Explore templates</Link>
        </div>
        <p className="text-sm mb-6" style={{ color: "var(--text-2)" }}>
          Living apps, diagrams and documents created with CORTEX — editable, versioned and shareable.
        </p>

        <div className="relative mb-5">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-3)" }} />
          <input className="input pl-9" placeholder="Search artifacts" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16">
            <Sparkles size={36} className="mx-auto mb-3" style={{ color: "var(--text-3)" }} />
            <p className="text-sm mb-4" style={{ color: "var(--text-2)" }}>
              {q ? "No artifacts match your search." : "No artifacts yet. Ask CORTEX to build something — “Create a pomodoro timer as an artifact”."}
            </p>
            <Link href="/chat" className="btn btn-primary">Start a chat</Link>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((a) => (
              <div key={a.id} className="card card-hover p-4 group relative">
                <Link href={`/artifacts/${a.id}`} className="block pr-14">
                  <div className="chip mb-2">{a.type} · v{a.currentVersion}</div>
                  <div className="font-medium truncate mb-1" style={{ color: "var(--text)" }}>{a.title}</div>
                  <div className="text-xs line-clamp-2 mb-2" style={{ color: "var(--text-2)" }}>{a.description ?? "No description"}</div>
                  <div className="text-[11px]" style={{ color: "var(--text-3)" }}>Updated {new Date(a.updatedAt).toLocaleString()}</div>
                </Link>
                <div className="absolute top-3 right-3 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <Link href={`/artifacts/${a.id}`} className="btn-ghost p-1.5 rounded" title="Open" aria-label={`Open ${a.title}`}><ExternalLink size={14} /></Link>
                  <button onClick={() => remove(a.id, a.title)} className="btn-ghost p-1.5 rounded" style={{ color: "var(--danger)" }} title="Delete" aria-label={`Delete ${a.title}`}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
