"use client";

import { useState } from "react";
import {
  Globe2, Sparkles, Code2, Swords, ChevronDown, CheckCircle2,
  FileText, Terminal, CalendarClock, Plug, Search, HelpCircle,
} from "lucide-react";

const SHOWCASE_TABS = [
  {
    id: "research",
    label: "Deep Research",
    icon: Globe2,
    badge: "Grounded web citations",
    headline: "Multi-query search and full page synthesis",
    summary:
      "CORTEX plans sub-queries, fetches live web articles, checks for coverage gaps, and writes cited answers with stored source links and exportable reports.",
    bullets: [
      "Autonomous 3–4 sub-query planner with gap follow-ups",
      "Reads full web pages directly (not shallow snippets)",
      "Inline numbered citations [1] [2] stored in conversation history",
    ],
  },
  {
    id: "artifacts",
    label: "Live Artifacts & Export",
    icon: Sparkles,
    badge: "Sandboxed preview + PDF / DOCX / PPTX",
    headline: "Turn any prompt into runnable apps, slides & reports",
    summary:
      "Generate HTML, React + Tailwind + Recharts, SVG, Mermaid diagrams, Markdown, or source code side-by-side with version restore, AI selection edits, public links, and instant document export.",
    bullets: [
      "Sandboxed iframe preview with fullscreen & selection-level AI patching",
      "Complete version history with instant one-click restore",
      "Export conversations & artifacts to PDF, Word (.docx), or PowerPoint (.pptx)",
    ],
  },
  {
    id: "code",
    label: "Python & Vision",
    icon: Code2,
    badge: "Audit-guarded sandbox + 100 images",
    headline: "Execute Python data analysis and inspect up to 100 images",
    summary:
      "Upload CSVs, Excel workbooks, PDFs, or screenshots. CORTEX writes and executes isolated Python with NumPy, Pandas, and Matplotlib, or batches multi-image visual reasoning.",
    bullets: [
      "Python 3 audit-hook sandbox blocking subprocess, sockets & external writes",
      "Returns authoritative stdout, stderr & generated chart PNG artifacts",
      "Batched vision manifests analyze up to 100 images per conversation",
    ],
  },
  {
    id: "arena",
    label: "Arena, Tasks & MCP",
    icon: Swords,
    badge: "Autonomous workflows & tools",
    headline: "Compare models head-to-head, automate briefings, and connect tools",
    summary:
      "Pit two models side-by-side in Model Arena, schedule recurring daily/weekly research digests, and wire GitHub repos, webhooks, or HTTP MCP servers right into chat.",
    bullets: [
      "Side-by-side streaming Model Arena across NVIDIA & Mistral flagships",
      "In-process scheduler executes daily/weekly tasks into new chats",
      "SSRF-protected GitHub, REST Webhook & JSON-RPC MCP tool calling",
    ],
  },
] as const;

export function LandingShowcaseTabs() {
  const [active, setActive] = useState<(typeof SHOWCASE_TABS)[number]["id"]>("research");
  const current = SHOWCASE_TABS.find((t) => t.id === active) ?? SHOWCASE_TABS[0];

  return (
    <div>
      {/* tab pills */}
      <div className="flex flex-wrap justify-center gap-2 mb-8">
        {SHOWCASE_TABS.map((t) => {
          const isActive = t.id === active;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActive(t.id)}
              className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-medium transition-all"
              style={{
                background: isActive ? "var(--accent)" : "var(--surface)",
                color: isActive ? "#ffffff" : "var(--text-2)",
                border: isActive ? "1px solid var(--accent)" : "1px solid var(--border)",
                boxShadow: isActive ? "0 8px 24px -10px color-mix(in srgb, var(--accent) 65%, transparent)" : undefined,
              }}
            >
              <t.icon size={15} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* showcase card */}
      <div className="card p-6 sm:p-8 lg:p-10 grid lg:grid-cols-[1.05fr_1fr] gap-8 lg:gap-12 items-center" style={{ background: "var(--surface)" }}>
        <div>
          <div className="chip mb-4 text-[11px]" style={{ color: "var(--accent)", background: "var(--accent-soft)", borderColor: "transparent" }}>
            <current.icon size={12} /> {current.badge}
          </div>
          <h3 className="font-display text-2xl sm:text-3xl leading-snug mb-3" style={{ color: "var(--text)" }}>
            {current.headline}
          </h3>
          <p className="text-sm sm:text-base leading-relaxed mb-5" style={{ color: "var(--text-2)" }}>
            {current.summary}
          </p>
          <ul className="space-y-2.5">
            {current.bullets.map((b) => (
              <li key={b} className="flex items-start gap-2.5 text-sm" style={{ color: "var(--text-2)" }}>
                <CheckCircle2 size={15} className="mt-0.5 shrink-0" style={{ color: "var(--ok)" }} />
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* visual panel matching active tab */}
        <div className="rounded-2xl border p-4 sm:p-5" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
          {active === "research" && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b" style={{ borderColor: "var(--border)" }}>
                <Search size={14} style={{ color: "var(--accent)" }} />
                <span className="text-xs font-medium" style={{ color: "var(--text)" }}>Deep Research · 4 sub-queries · 8 pages</span>
                <span className="ml-auto chip text-[10px]">Cited</span>
              </div>
              <p className="text-xs sm:text-sm leading-relaxed" style={{ color: "var(--text-2)" }}>
                Enterprise adoption of reasoning models accelerated in 2026 as hybrid sparse MoE inference lowered token latency by 3.2×
                <span className="cite ml-1">1</span><span className="cite">2</span>.
              </p>
              <div className="space-y-2 pt-1">
                {[
                  { n: 1, title: "Hybrid Mamba-Transformer Scaling Benchmarks", host: "arxiv.org" },
                  { n: 2, title: "Production Agent Tool-Calling Latency Report", host: "developer.nvidia.com" },
                  { n: 3, title: "Enterprise RAG Grounding & Evaluation Standards", host: "ieee.org" },
                ].map((s) => (
                  <div key={s.n} className="flex items-center gap-2.5 rounded-xl border px-3 py-2" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                    <span className="cite">{s.n}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate" style={{ color: "var(--text)" }}>{s.title}</div>
                      <div className="text-[10px]" style={{ color: "var(--text-3)" }}>{s.host}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {active === "artifacts" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center gap-2">
                  <span className="chip text-[10px]">React + Tailwind</span>
                  <span className="text-xs font-medium" style={{ color: "var(--text)" }}>Revenue Forecast Model</span>
                </div>
                <span className="chip text-[10px]">v3</span>
              </div>
              <div className="rounded-xl border p-4" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[11px]" style={{ color: "var(--text-3)" }}>ARR Projection (Q1–Q4)</span>
                  <span className="text-xs font-semibold" style={{ color: "var(--ok)" }}>+42.8% YoY</span>
                </div>
                <div className="flex items-end gap-2 h-24">
                  {[36, 48, 55, 64, 71, 82, 94, 100].map((v, i) => (
                    <div key={i} className="flex-1 rounded-t-md" style={{ height: `${v}%`, background: i >= 5 ? "var(--accent)" : "var(--accent-soft)" }} />
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
                {["Original", "PDF", "DOCX", "PPTX"].map((fmt) => (
                  <div key={fmt} className="rounded-lg border py-1.5 font-medium" style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text-2)" }}>
                    <FileText size={11} className="inline mr-1" style={{ color: "var(--accent)" }} />
                    {fmt}
                  </div>
                ))}
              </div>
            </div>
          )}

          {active === "code" && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 pb-2.5 border-b" style={{ borderColor: "var(--border)" }}>
                <Terminal size={14} style={{ color: "var(--accent)" }} />
                <span className="text-xs font-medium" style={{ color: "var(--text)" }}>Python 3 · Audit Sandbox</span>
                <span className="ml-auto chip text-[10px]" style={{ color: "var(--ok)" }}>Isolated</span>
              </div>
              <pre className="rounded-xl border p-3 text-[11px] leading-relaxed overflow-x-auto" style={{ background: "var(--code-bg)", borderColor: "var(--border)", color: "var(--text)" }}>
{`import pandas as pd
df = pd.read_csv("metrics.csv")
cohort = df.groupby("tier")["retention"].mean()
print(cohort.round(3))`}
              </pre>
              <div className="rounded-xl border p-3 text-[11px] font-mono" style={{ background: "var(--surface)", borderColor: "var(--border)", color: "var(--text-2)" }}>
                <div className="text-[10px] uppercase tracking-wider mb-1" style={{ color: "var(--text-3)" }}>Execution output</div>
                Pro: 0.942 · Enterprise: 0.978 · Artifact: chart.png saved
              </div>
            </div>
          )}

          {active === "arena" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { name: "Nemotron 3.5 Super", speed: "1.8s", tag: "Winner" },
                  { name: "Mistral Large 4 1T", speed: "2.4s", tag: "Contender" },
                ].map((m, idx) => (
                  <div key={m.name} className="rounded-xl border p-3" style={{ background: "var(--surface)", borderColor: idx === 0 ? "var(--accent)" : "var(--border)" }}>
                    <div className="text-xs font-semibold truncate" style={{ color: "var(--text)" }}>{m.name}</div>
                    <div className="flex items-center justify-between mt-1.5 text-[10px]">
                      <span style={{ color: "var(--text-3)" }}>{m.speed}</span>
                      <span style={{ color: idx === 0 ? "var(--accent)" : "var(--text-3)" }}>{m.tag}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border p-3 flex items-center gap-3" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <CalendarClock size={16} style={{ color: "var(--accent)" }} className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium truncate" style={{ color: "var(--text)" }}>Daily AI &amp; Engineering Digest</div>
                  <div className="text-[10px]" style={{ color: "var(--text-3)" }}>Scheduled daily at 08:00 · Web search active</div>
                </div>
              </div>
              <div className="rounded-xl border p-3 flex items-center gap-3" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                <Plug size={16} style={{ color: "var(--accent)" }} className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium truncate" style={{ color: "var(--text)" }}>GitHub &amp; Remote MCP Servers</div>
                  <div className="text-[10px]" style={{ color: "var(--text-3)" }}>tools/list discovery + live repository context</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const FAQS = [
  {
    q: "What makes CORTEX 5+ different from a standard single-box AI chat?",
    a: "CORTEX 5+ unifies frontier reasoning models, live multi-step web research with verified page reads, a Python Code Interpreter sandbox, RAG knowledge Projects, interactive Artifacts, 2-model Arena battles, Scheduled Tasks, and GitHub/MCP Connectors inside one private workspace.",
  },
  {
    q: "Which AI models are available, and how does Auto routing work?",
    a: "You can choose between Nemotron 3.5 Super, Nemotron 3 Ultra (1M context), Nemotron 3 Nano Omni (vision & audio), Nemotron 3.5 Lightning, Nemotron 3.5 Bolt, and Mistral Large 4 (1T), or pick Auto so the server routes each message to the optimal model for coding, vision, long context, or speed.",
  },
  {
    q: "Are interactive Artifacts safe to run and share?",
    a: "Yes. HTML and React artifacts render inside an isolated iframe with sandboxed permissions and no access to your session cookies or backend APIs. You can edit versions, restore history, export to PDF/DOCX/PPTX, or publish a read-only link and revoke it anytime.",
  },
  {
    q: "How do Exports work for chats and deliverables?",
    a: "Every conversation can be exported cleanly as formatted Markdown, PDF, or Word (.docx) straight from the chat header. Artifacts can also be downloaded in their raw format (.html, .jsx, .svg, .md, .mmd) or converted directly into PDF, DOCX, or PowerPoint (.pptx) slides.",
  },
  {
    q: "How does the Python Code Interpreter handle security?",
    a: "Python scripts run in a dedicated temporary working directory with a strict Python 3 sys.addaudithook guard that blocks subprocess spawning, network sockets, browser launches, and writes outside the working directory while returning exact stdout tables and matplotlib chart artifacts.",
  },
  {
    q: "How do Connectors (GitHub, MCP, Webhooks) work?",
    a: "In the Connectors workspace you can link public or private GitHub repositories, JSON-RPC HTTP MCP tool servers, or REST webhooks. Access tokens stay encrypted/server-side and are never returned to browsers, and every external URL is protected against SSRF before execution.",
  },
  {
    q: "What do Scheduled Tasks do?",
    a: "You can schedule any prompt to run once, daily, or weekly at your chosen time with optional live web search. An in-process background scheduler executes the task automatically and saves the full cited briefing as a new conversation in your sidebar.",
  },
  {
    q: "How private is Incognito mode and account data?",
    a: "Incognito streams answers without saving messages, attachments, or memories to the database or disk. Normal chats, uploaded project files, and memories are strictly isolated per user account, and you can export all your data as JSON or permanently delete your account anytime.",
  },
  {
    q: "Can I use voice dictation and upload multiple images or files?",
    a: "Yes. Voice dictation converts mic recordings cleanly to 16 kHz WAV and transcribes via NVIDIA Nemotron 3 Nano Omni. You can also attach up to 100 images per conversation alongside PDF, DOCX, XLSX, CSV, Markdown, and source code files.",
  },
  {
    q: "Can I share entire conversations or compare model outputs?",
    a: "Yes. Use the Share menu in any conversation to create or revoke a public read-only /c/ link where signed-in visitors can click 'Continue in CORTEX' to fork the thread, or open Model Arena to stream two models side-by-side on the same prompt.",
  },
];

export function LandingFaq() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className="max-w-3xl mx-auto">
      <div className="text-center mb-10 sm:mb-12">
        <div className="chip mb-4"><HelpCircle size={12} /> FAQ</div>
        <h2 className="font-display text-3xl sm:text-4xl tracking-tight" style={{ color: "var(--text)" }}>
          Frequently asked questions
        </h2>
        <p className="mt-3 text-sm sm:text-base" style={{ color: "var(--text-2)" }}>
          Everything about models, privacy, code execution, exports, and automation.
        </p>
      </div>

      <div className="space-y-2.5">
        {FAQS.map((item, idx) => {
          const open = openIdx === idx;
          return (
            <div
              key={item.q}
              className="card overflow-hidden transition-colors"
              style={{
                background: "var(--surface)",
                borderColor: open ? "var(--border-strong)" : "var(--border)",
              }}
            >
              <button
                type="button"
                onClick={() => setOpenIdx(open ? null : idx)}
                className="flex items-center justify-between gap-4 w-full px-5 py-4 text-left"
                aria-expanded={open}
              >
                <span className="text-sm sm:text-[15px] font-medium" style={{ color: "var(--text)" }}>
                  {item.q}
                </span>
                <ChevronDown
                  size={16}
                  className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
                  style={{ color: open ? "var(--accent)" : "var(--text-3)" }}
                />
              </button>
              {open && (
                <div
                  className="px-5 pb-4 pt-0 text-sm leading-relaxed fade-in"
                  style={{ color: "var(--text-2)" }}
                >
                  {item.a}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
