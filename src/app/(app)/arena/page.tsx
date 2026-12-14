"use client";

import { useState } from "react";
import { Swords, Loader2, Copy, Check, Sparkles } from "lucide-react";
import { MODELS, DEFAULT_MODEL } from "@/lib/providers/registry";
import { Markdown } from "@/components/Markdown";
import { useToast } from "@/components/Toast";

interface ArenaResult {
  model: string;
  text: string;
  ms: number;
  tokens: number;
  error?: string;
}

export default function ArenaPage() {
  const { toast } = useToast();
  const [prompt, setPrompt] = useState("");
  const [modelA, setModelA] = useState(DEFAULT_MODEL);
  const [modelB, setModelB] = useState(MODELS[3]?.id ?? DEFAULT_MODEL);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<{ a: ArenaResult; b: ArenaResult } | null>(null);
  const [vote, setVote] = useState<"a" | "b" | null>(null);
  const [copied, setCopied] = useState<"a" | "b" | null>(null);

  async function run() {
    if (!prompt.trim() || running) return;
    setRunning(true);
    setResults(null);
    setVote(null);
    try {
      const res = await fetch("/api/arena", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.trim(), modelA, modelB }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Arena run failed");
      setResults({ a: data.a, b: data.b });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Arena run failed", "error");
    } finally {
      setRunning(false);
    }
  }

  function copy(side: "a" | "b", text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(side);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  const label = (id: string) => MODELS.find((m) => m.id === id)?.name ?? id;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex items-center gap-2 mb-1.5">
          <Swords size={19} style={{ color: "var(--accent)" }} />
          <h1 className="text-lg font-semibold" style={{ color: "var(--text)" }}>Model arena</h1>
        </div>
        <p className="text-sm mb-6" style={{ color: "var(--text-2)" }}>
          Ask once, compare two live NVIDIA models side by side. Votes stay in this tab; nothing is saved to a conversation.
        </p>

        <div className="card p-3 sm:p-4">
          <textarea
            className="input min-h-[110px]"
            placeholder="Ask both models the same question…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run();
            }}
          />
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <select className="input w-auto py-1.5 text-xs" value={modelA} onChange={(e) => setModelA(e.target.value)} aria-label="First model">
              {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <span className="text-xs" style={{ color: "var(--text-3)" }}>vs</span>
            <select className="input w-auto py-1.5 text-xs" value={modelB} onChange={(e) => setModelB(e.target.value)} aria-label="Second model">
              {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <div className="flex-1" />
            <button onClick={run} disabled={running || !prompt.trim()} className="btn btn-primary text-sm">
              {running ? <Loader2 size={14} className="animate-spin" /> : <Swords size={14} />} {running ? "Running both…" : "Run arena"}
            </button>
          </div>
        </div>

        {results && (
          <div className="grid md:grid-cols-2 gap-4 mt-6">
            {(["a", "b"] as const).map((side) => {
              const r = results[side];
              const isWinner = vote === side;
              return (
                <div
                  key={side}
                  className="card p-4 min-w-0 flex flex-col"
                  style={isWinner ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px var(--accent-soft)" } : undefined}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles size={14} style={{ color: "var(--accent)" }} />
                    <span className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{label(r.model)}</span>
                    <span className="text-[10px] ml-auto shrink-0" style={{ color: "var(--text-3)" }}>
                      {(r.ms / 1000).toFixed(1)}s · {r.tokens} tok
                    </span>
                  </div>
                  {r.error ? (
                    <p className="text-xs rounded-lg p-3" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>{r.error}</p>
                  ) : (
                    <div className="flex-1 min-h-0 overflow-y-auto max-h-[60vh] pr-1">
                      <Markdown content={r.text} />
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-3 pt-2 border-t" style={{ borderColor: "var(--border)" }}>
                    <button className="btn btn-secondary text-xs" onClick={() => copy(side, r.text)} disabled={!r.text}>
                      {copied === side ? <Check size={12} /> : <Copy size={12} />} {copied === side ? "Copied" : "Copy"}
                    </button>
                    <button
                      className={`btn text-xs ${isWinner ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => {
                        setVote(side);
                        toast(`${label(r.model)} wins this round`, "success");
                      }}
                      disabled={Boolean(r.error)}
                    >
                      {isWinner ? "Winner" : "This one is better"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
