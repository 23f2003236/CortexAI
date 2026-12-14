"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, FolderKanban, Loader2, Search, Trash2, Pencil } from "lucide-react";
import { useToast } from "@/components/Toast";

interface Project {
  id: string;
  name: string;
  description: string | null;
  icon: string;
  instructions: string | null;
  updatedAt: string;
  _count?: { conversations: number; files: number };
}

const ICONS = ["folder", "brain", "flask", "code", "book", "target", "rocket", "graduation"];

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("folder");
  const [instructions, setInstructions] = useState("");
  const [q, setQ] = useState("");
  const { toast } = useToast();
  const router = useRouter();

  useEffect(() => {
    fetch("/api/projects").then((r) => r.json()).then((d) => setProjects(d.projects ?? [])).finally(() => setLoading(false));
  }, []);

  async function create() {
    if (!name.trim()) {
      toast("Give the project a name first.", "error");
      return;
    }
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: description.trim() || null, icon, instructions: instructions.trim() || null }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error ?? "Create failed", "error");
      return;
    }
    setCreating(false);
    setName("");
    setDescription("");
    setInstructions("");
    toast("Project created", "success");
    router.push(`/projects/${data.project.id}`);
  }

  async function remove(id: string, projectName: string) {
    if (!confirm(`Delete “${projectName}”? Its conversations, knowledge files and artifacts will be removed. This cannot be undone.`)) return;
    const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
    if (res.ok) {
      setProjects((p) => p.filter((x) => x.id !== id));
      toast("Project deleted", "success");
    } else toast("Delete failed", "error");
  }

  const filtered = projects.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="page-container py-6 sm:py-8 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
          <h1 className="text-2xl font-semibold tracking-tight" style={{ color: "var(--text)" }}>Projects</h1>
          <button onClick={() => setCreating((v) => !v)} className="btn btn-primary">
            <Plus size={15} /> New project
          </button>
        </div>
        <p className="text-sm mb-6" style={{ color: "var(--text-2)" }}>
          Group chats, instructions and knowledge files so every answer has the right context.
        </p>

        {creating && (
          <div className="card p-4 sm:p-5 mb-6 space-y-3 fade-in">
            <input className="input" placeholder="Project name (e.g. AI Engineering)" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <input className="input" placeholder="Short description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
            <textarea className="input min-h-[70px]" placeholder="Custom instructions applied to every chat in this project, e.g. “Always explain ML concepts with simple examples and PyTorch code.”" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm" style={{ color: "var(--text-2)" }}>Icon:</span>
              {ICONS.map((i) => (
                <button key={i} onClick={() => setIcon(i)} className="chip" style={{ borderColor: icon === i ? "var(--accent)" : undefined, color: icon === i ? "var(--accent)" : undefined }}>
                  {i}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={create} className="btn btn-primary">Create project</button>
              <button onClick={() => setCreating(false)} className="btn btn-ghost">Cancel</button>
            </div>
          </div>
        )}

        <div className="relative mb-5">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-3)" }} />
          <input className="input pl-9" placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16">
            <FolderKanban size={36} className="mx-auto mb-3" style={{ color: "var(--text-3)" }} />
            <p className="text-sm mb-4" style={{ color: "var(--text-2)" }}>
              {q ? "No projects match your search." : "No projects yet. Create one to organize chats, knowledge files and artifacts."}
            </p>
            {!q && <button onClick={() => setCreating(true)} className="btn btn-primary"><Plus size={14} /> Create your first project</button>}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {filtered.map((p) => (
              <div key={p.id} className="card card-hover p-4 sm:p-5 group relative">
                <Link href={`/projects/${p.id}`} className="block pr-16">
                  <div className="flex items-center gap-2.5 mb-2">
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: "var(--accent-soft)" }}>
                      <FolderKanban size={17} style={{ color: "var(--accent)" }} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-medium truncate" style={{ color: "var(--text)" }}>{p.name}</div>
                      <div className="text-xs" style={{ color: "var(--text-3)" }}>
                        {p._count?.conversations ?? 0} chats · {p._count?.files ?? 0} files · updated {new Date(p.updatedAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  {p.description && <p className="text-sm line-clamp-2 pr-2" style={{ color: "var(--text-2)" }}>{p.description}</p>}
                </Link>
                <div className="absolute top-3 right-3 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <Link href={`/projects/${p.id}`} className="btn-ghost p-1.5 rounded" title="Edit / open" aria-label={`Open ${p.name}`}>
                    <Pencil size={14} />
                  </Link>
                  <button onClick={() => remove(p.id, p.name)} className="btn-ghost p-1.5 rounded" style={{ color: "var(--danger)" }} title="Delete project" aria-label={`Delete ${p.name}`}>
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
