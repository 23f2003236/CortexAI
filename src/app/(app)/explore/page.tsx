"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Compass, Search, Loader2, Copy, Sparkles } from "lucide-react";
import { useToast } from "@/components/Toast";

interface Template {
  id: string;
  title: string;
  description: string | null;
  type: string;
  category: string | null;
}

export default function ExplorePage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [using, setUsing] = useState<string | null>(null);
  const { toast } = useToast();
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/explore?${category ? `category=${encodeURIComponent(category)}&` : ""}${q ? `q=${encodeURIComponent(q)}` : ""}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((d) => {
          if (controller.signal.aborted) return;
          setTemplates(d.templates ?? []);
          setCategories(d.categories ?? []);
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [category, q]);

  async function applyTemplate(id: string) {
    setUsing(id);
    try {
      const res = await fetch(`/api/explore/${id}/use`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not copy the template");
      toast("Template saved to your artifacts", "success");
      router.push(`/artifacts/${data.artifact.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setUsing(null);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="page-container py-6 sm:py-8 max-w-5xl">
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <Compass size={20} style={{ color: "var(--accent)" }} />
            <h1 className="text-2xl font-semibold tracking-tight" style={{ color: "var(--text)" }}>Explore</h1>
          </div>
          <p className="text-sm" style={{ color: "var(--text-2)" }}>
            Curated artifacts and templates — copy any of them into your library and make it yours.
          </p>
        </div>

        {/* featured */}
        <div className="card p-5 sm:p-6 mb-6" style={{ background: "var(--accent-soft)" }}>
          <div className="flex items-center gap-2 mb-1 text-xs font-medium" style={{ color: "var(--accent)" }}>
            <Sparkles size={13} /> Featured
          </div>
          <div className="text-lg font-semibold mb-1" style={{ color: "var(--text)" }}>Neural Network Playground</div>
          <p className="text-sm mb-3 max-w-2xl leading-relaxed" style={{ color: "var(--text-2)" }}>
            An interactive network you can wire up, train on a toy dataset and watch learn — a hands-on way to build intuition for how learning works.
          </p>
          <button onClick={() => applyTemplate(templates.find((t) => t.title.includes("Neural"))?.id ?? "")} className="btn btn-primary text-sm" disabled={!templates.some((t) => t.title.includes("Neural")) || using !== null}>
            {using ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />} Use this template
          </button>
        </div>

        {/* filters */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-5">
          <div className="relative flex-1 min-w-0">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-3)" }} />
            <input className="input pl-9" placeholder="Search templates" value={q} onChange={(e) => { setLoading(true); setQ(e.target.value); }} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pb-1 sm:pb-0 sm:justify-end">
            <button onClick={() => { setLoading(true); setCategory(""); }} className="chip shrink-0" style={{ borderColor: !category ? "var(--accent)" : undefined, color: !category ? "var(--accent)" : undefined }}>All</button>
            {categories.map((c) => (
              <button key={c} onClick={() => { setLoading(true); setCategory(c); }} className="chip shrink-0" style={{ borderColor: category === c ? "var(--accent)" : undefined, color: category === c ? "var(--accent)" : undefined }}>
                {c}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin" style={{ color: "var(--text-3)" }} /></div>
        ) : templates.length === 0 ? (
          <p className="text-sm text-center py-16" style={{ color: "var(--text-3)" }}>No templates match.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.map((t) => (
              <div key={t.id} className="card card-hover p-4 flex flex-col">
                <div className="chip mb-2 self-start">{t.category ?? "General"} · {t.type}</div>
                <div className="font-medium mb-1" style={{ color: "var(--text)" }}>{t.title}</div>
                <p className="text-xs flex-1 mb-3 leading-relaxed" style={{ color: "var(--text-2)" }}>{t.description ?? ""}</p>
                <button onClick={() => applyTemplate(t.id)} className="btn btn-secondary text-xs w-full" disabled={using !== null}>
                  {using === t.id ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />} Create my version
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="text-[11px] mt-8 text-center max-w-2xl mx-auto" style={{ color: "var(--text-3)" }}>
          Templates are curated and trusted. User-submitted public artifacts run in the same sandboxed preview as your own.
        </p>
      </div>
    </div>
  );
}
