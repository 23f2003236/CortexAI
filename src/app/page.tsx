import { redirect } from "next/navigation";
import Link from "next/link";
import { getSessionUser } from "@/lib/auth";
import { LandingHeader } from "@/components/LandingHeader";
import { LandingShowcaseTabs, LandingFaq } from "@/components/LandingInteractive";
import { MODELS } from "@/lib/providers/registry";
import {
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  FileCode2,
  FolderKanban,
  Ghost,
  GitBranch,
  Globe2,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  Plug,
  ScanEye,
  Share2,
  ShieldCheck,
  Sparkles,
  Swords,
  Terminal,
  Wand2,
  Zap,
} from "lucide-react";

export const dynamic = "force-dynamic";

const features = [
  {
    icon: Cpu,
    title: "Smart Auto Routing & 5 Models",
    body: "Switch freely between Nemotron 3.5 Super, Ultra (1M context), Nano Omni, Lightning, and Mistral Large 4 (1T), or let Auto route each turn intelligently.",
    tags: ["Auto Router", "1M Context", "Reasoning"],
  },
  {
    icon: Globe2,
    title: "Web Search & Deep Research",
    body: "Autonomous multi-query planning, full web page reading, gap checks, and numbered inline citations stored permanently with every message.",
    tags: ["Live Web", "Page Reads", "Citations"],
  },
  {
    icon: Sparkles,
    title: "Interactive Sandboxed Artifacts",
    body: "Generate HTML, React + Tailwind + Recharts, SVG, Mermaid diagrams, Code, and Markdown — preview live, diff versions, restore, and patch selections with AI.",
    tags: ["React + HTML", "Version Diff", "Sandboxed"],
  },
  {
    icon: Download,
    title: "PDF, DOCX & PPTX Export",
    body: "Export full conversations or generated reports as styled PDFs, Word (.docx) documents, Markdown files, or PowerPoint (.pptx) presentation decks.",
    tags: ["PDF", "Word (.docx)", "Slides (.pptx)"],
  },
  {
    icon: Terminal,
    title: "Python Code Interpreter",
    body: "Upload CSV, Excel, or JSON datasets and run real isolated Python with Pandas, NumPy, and Matplotlib inside an audit-hook guarded sandbox.",
    tags: ["Pandas & NumPy", "Charts", "Audit Sandbox"],
  },
  {
    icon: FolderKanban,
    title: "Projects & Private RAG",
    body: "Group threads with custom instructions and knowledge files (PDF, DOCX, XLSX, code). Hybrid retrieval injects the exact passages scoped per project.",
    tags: ["RAG Chunks", "Multi-format", "Isolated"],
  },
  {
    icon: Swords,
    title: "Side-by-Side Model Arena",
    body: "Send one prompt to two models at the same time in a split streaming view to compare reasoning speed, code quality, and depth head-to-head.",
    tags: ["2-Model Battle", "Real Streaming", "Latency"],
  },
  {
    icon: CalendarClock,
    title: "Autonomous Scheduled Tasks",
    body: "Run daily briefings, weekly research digests, or one-time background prompts automatically at your chosen time, delivered straight to your chat history.",
    tags: ["Daily / Weekly", "Background Run", "Web Grounded"],
  },
  {
    icon: Plug,
    title: "External Connectors (GitHub & MCP)",
    body: "Connect GitHub repositories, remote JSON-RPC MCP tool servers, and webhooks directly into chat with SSRF protection and server-only secrets.",
    tags: ["GitHub", "MCP HTTP", "Webhooks"],
  },
  {
    icon: ScanEye,
    title: "Vision (100 Images) & Documents",
    body: "Analyze up to 100 images per conversation via controlled visual manifests alongside extracted text from PDFs, DOCX, spreadsheets, and code.",
    tags: ["100 Images", "Batch Manifest", "Doc Extract"],
  },
  {
    icon: Mic,
    title: "Voice Dictation & Hands-Free Mode",
    body: "Record voice notes in crisp 16 kHz WAV transcribed natively via NVIDIA Nemotron Omni, with silence auto-send and one-click Read Aloud.",
    tags: ["Omni ASR", "Hands-Free VAD", "Read Aloud"],
  },
  {
    icon: Share2,
    title: "Share, Branch, Memory & Slash Bar",
    body: "Publish read-only /c/ links with one-click fork, branch edits without losing history, use / slash commands, persist user memory, or go Incognito.",
    tags: ["Public /c/ Share", "Forking", "Memory & Incognito"],
  },
];

const stats = [
  { value: "5", label: "Frontier AI Models + Auto" },
  { value: "1M", label: "Max Context Window" },
  { value: "100", label: "Images Per Conversation" },
  { value: "4 Formats", label: "MD · PDF · DOCX · PPTX" },
];

const steps = [
  {
    number: "01",
    icon: MessageSquare,
    title: "Ask, dictate, or battle",
    body: "Type with / slash shortcuts, attach up to 100 images or spreadsheets, dictate by voice, or pit two models against each other in Model Arena.",
  },
  {
    number: "02",
    icon: Layers,
    title: "Ground in web, RAG & tools",
    body: "Enable Web Search or Deep Research, scope answers to Project knowledge chunks, execute Python analysis, or call GitHub and MCP connectors.",
  },
  {
    number: "03",
    icon: Wand2,
    title: "Build, export & automate",
    body: "Iterate on live Artifacts with version history, export decks/reports to PDF, DOCX, or PPTX, share read-only chat links, or automate via Tasks.",
  },
];

export default async function LandingPage() {
  const user = await getSessionUser();
  if (user) redirect("/chat");

  return (
    <div className="landing-root min-h-screen" style={{ background: "var(--bg)" }}>
      <LandingHeader />

      {/* ---------------- Hero ---------------- */}
      <section className="relative overflow-hidden">
        <div className="landing-grid" aria-hidden />
        <div className="landing-orb w-[540px] h-[540px] -top-64 -left-40" style={{ background: "var(--accent)" }} aria-hidden />
        <div className="landing-orb w-[440px] h-[440px] -top-44 right-0" style={{ background: "var(--accent-2)" }} aria-hidden />

        <div className="page-container relative pt-14 sm:pt-20 pb-14 sm:pb-20">
          <div className="text-center max-w-4xl mx-auto">
            <div className="chip mx-auto mb-6 gap-2 px-3.5 py-1.5 text-xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60" style={{ background: "var(--accent)" }} />
                <span className="relative inline-flex rounded-full h-2 w-2" style={{ background: "var(--accent)" }} />
              </span>
              CORTEX 5+ · Complete AI Workspace
            </div>

            <h1
              className="font-display tracking-[-0.03em] leading-[1.03] text-[clamp(2.65rem,6.8vw,4.9rem)]"
              style={{ color: "var(--text)" }}
            >
              Think deeper.
              <br />
              <span className="text-gradient">One workspace for everything.</span>
            </h1>

            <p className="mt-6 text-base sm:text-lg leading-relaxed max-w-2xl mx-auto" style={{ color: "var(--text-2)" }}>
              Frontier reasoning models, deep web research, sandboxed React &amp; HTML artifacts, Python data analysis,
              Project RAG, Model Arena, GitHub &amp; MCP connectors, scheduled briefings, and PDF/DOCX/PPTX export —
              built private from day one.
            </p>

            <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
              <Link href="/register" className="btn btn-primary px-6 py-3 text-sm sm:text-base shadow-md">
                Start free <ArrowRight size={16} />
              </Link>
              <Link href="/login" className="btn btn-secondary px-6 py-3 text-sm sm:text-base">
                Sign in to workspace
              </Link>
            </div>

            <div className="mt-6 flex items-center justify-center gap-x-6 gap-y-2 flex-wrap text-xs" style={{ color: "var(--text-3)" }}>
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} style={{ color: "var(--ok)" }} /> Free local workspace</span>
              <span className="inline-flex items-center gap-1.5"><Lock size={13} style={{ color: "var(--ok)" }} /> Strict user isolation &amp; Incognito</span>
              <span className="inline-flex items-center gap-1.5"><Zap size={13} style={{ color: "var(--ok)" }} /> Real SSE streaming &amp; live tools</span>
            </div>
          </div>

          {/* Product Workbench Preview */}
          <div className="relative mt-12 sm:mt-16 mx-auto max-w-5xl">
            <div
              className="absolute -inset-x-10 -bottom-10 top-10 -z-10 rounded-[32px] blur-2xl opacity-25"
              style={{ background: "linear-gradient(120deg, var(--accent), var(--accent-2))" }}
              aria-hidden
            />
            <div className="card overflow-hidden shadow-lg" style={{ boxShadow: "var(--shadow-lg)" }}>
              {/* window chrome */}
              <div className="flex items-center gap-2 px-4 py-2.5 border-b" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#e07b72" }} />
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#e6c25a" }} />
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#6fbf77" }} />
                <span className="ml-3 text-[11px] truncate" style={{ color: "var(--text-3)" }}>
                  CORTEX 5+ — Research · Artifacts · Python · Connectors
                </span>
                <div className="ml-auto hidden sm:flex items-center gap-1.5">
                  <span className="chip text-[10px] gap-1"><GitBranch size={10} /> Branches</span>
                  <span className="chip text-[10px] gap-1"><Download size={10} /> PDF / PPTX</span>
                  <span className="chip text-[10px] gap-1"><Share2 size={10} /> Share</span>
                </div>
              </div>

              <div className="grid lg:grid-cols-[205px_minmax(0,1fr)_285px]">
                {/* sidebar preview */}
                <div className="hidden lg:flex flex-col gap-0.5 border-r p-3.5" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
                  <div className="flex items-center gap-2 mb-3 px-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/cortex-logo-sm.png" alt="" width={22} height={22} className="w-5.5 h-5.5 rounded-md" />
                    <span className="text-xs font-semibold" style={{ color: "var(--text)" }}>CORTEX 5+</span>
                  </div>
                  {[
                    { icon: MessageSquare, label: "New chat", active: true },
                    { icon: FolderKanban, label: "Projects" },
                    { icon: FileCode2, label: "Artifacts" },
                    { icon: Swords, label: "Arena" },
                    { icon: Bot, label: "Assistants" },
                    { icon: CalendarClock, label: "Tasks" },
                    { icon: Plug, label: "Connectors" },
                    { icon: Ghost, label: "Incognito" },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px]"
                      style={{ background: item.active ? "var(--surface-3)" : "transparent", color: item.active ? "var(--text)" : "var(--text-3)" }}
                    >
                      <item.icon size={12} /> {item.label}
                    </div>
                  ))}
                </div>

                {/* chat preview */}
                <div className="p-4 sm:p-5 min-w-0 flex flex-col justify-between gap-4" style={{ background: "var(--surface)" }}>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b" style={{ borderColor: "var(--border)" }}>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate" style={{ color: "var(--text)" }}>Q4 Infra Cost &amp; Market Benchmark</div>
                        <div className="text-[10px]" style={{ color: "var(--text-3)" }}>Auto · Nemotron 3.5 Super · Medium</div>
                      </div>
                      <span className="chip text-[9px] gap-1 hidden sm:inline-flex">
                        <span className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--ok)" }} /> grounded
                      </span>
                    </div>

                    <div className="flex justify-end">
                      <div className="rounded-2xl rounded-tr-sm px-3.5 py-2 text-[11px] leading-relaxed max-w-[90%]" style={{ background: "var(--accent-soft)", color: "var(--text)" }}>
                        Search latest GPU inference pricing, run payback math in Python, and build a dashboard.
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {[
                        { icon: Globe2, label: "Web search · 6 sources" },
                        { icon: Code2, label: "Python · exit 0" },
                        { icon: Plug, label: "GitHub MCP" },
                        { icon: Sparkles, label: "React artifact v2" },
                      ].map((item) => (
                        <span key={item.label} className="chip text-[9px] gap-1" style={{ color: "var(--accent)" }}>
                          <item.icon size={9} /> {item.label}
                        </span>
                      ))}
                    </div>

                    <p className="mt-3.5 text-xs leading-relaxed" style={{ color: "var(--text-2)" }}>
                      Hybrid MoE inference reduces median cost per million tokens by <strong style={{ color: "var(--text)" }}>41.2%</strong> compared
                      to dense baselines<span className="cite ml-1">1</span><span className="cite">2</span>. Python payback calculation confirms breakeven in{" "}
                      <strong style={{ color: "var(--text)" }}>4.6 months</strong>.
                    </p>
                  </div>

                  {/* Claude + Qwen composer preview */}
                  <div className="rounded-2xl border px-3 py-2.5 flex items-center gap-2" style={{ borderColor: "var(--border-strong)", background: "var(--surface-2)" }}>
                    <span className="w-6 h-6 rounded-full border flex items-center justify-center text-xs shrink-0" style={{ borderColor: "var(--border)", color: "var(--text-2)" }}>+</span>
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                      <Globe2 size={9} /> Web search ×
                    </span>
                    <span className="text-[11px] truncate flex-1" style={{ color: "var(--text-3)" }}>Reply to CORTEX… (/ for commands)</span>
                    <span className="text-[10px] hidden sm:inline" style={{ color: "var(--text-2)" }}>Auto medium</span>
                    <span className="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs shrink-0" style={{ background: "var(--accent)" }}>↑</span>
                  </div>
                </div>

                {/* artifact preview */}
                <div className="hidden md:flex flex-col border-l p-3.5" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-semibold" style={{ color: "var(--text)" }}>Inference Cost Dashboard</span>
                    <span className="chip text-[8px]">v2 · sandbox</span>
                  </div>
                  <div className="rounded-xl border p-3 flex-1" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[9px]" style={{ color: "var(--text-3)" }}>Monthly Savings Index</span>
                      <span className="text-[9px] font-medium" style={{ color: "var(--ok)" }}>−41.2% cost</span>
                    </div>
                    <div className="flex items-end gap-1.5 h-20">
                      {[34, 48, 42, 66, 59, 78, 72, 90, 82, 95].map((h, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-t-sm"
                          style={{ height: `${h}%`, background: i >= 6 ? "var(--accent)" : "var(--accent-soft)" }}
                        />
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 mt-3">
                      {["Throughput", "Breakeven", "Citations", "Export"].map((label, i) => (
                        <div key={label} className="rounded-lg border px-2 py-1" style={{ borderColor: "var(--border)" }}>
                          <div className="text-[8px]" style={{ color: "var(--text-3)" }}>{label}</div>
                          <div className="text-[10px] font-semibold" style={{ color: "var(--text)" }}>{["3.2×", "4.6 mo", "6 live", "PDF/PPTX"][i]}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between mt-2 text-[9px]" style={{ color: "var(--text-3)" }}>
                    <span className="inline-flex items-center gap-1"><Code2 size={9} /> Preview · Code · AI Patch</span>
                    <span>/s/ · /c/</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* stats strip */}
          <div className="mt-10 sm:mt-12 grid grid-cols-2 md:grid-cols-4 gap-3 max-w-4xl mx-auto">
            {stats.map((s) => (
              <div key={s.label} className="card px-4 py-4 text-center">
                <div className="stat-value" style={{ color: "var(--accent)" }}>{s.value}</div>
                <div className="text-[11px] mt-1.5" style={{ color: "var(--text-3)" }}>{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Interactive Workspace Showcase ---------------- */}
      <section id="showcase" className="border-y scroll-mt-16" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
        <div className="page-container py-16 sm:py-24">
          <div className="max-w-2xl mx-auto text-center mb-10">
            <div className="chip mb-4"><Layers size={12} /> Interactive tour</div>
            <h2 className="font-display text-3xl sm:text-4xl tracking-tight" style={{ color: "var(--text)" }}>
              Explore every mode in the workspace
            </h2>
            <p className="mt-3 text-sm sm:text-base" style={{ color: "var(--text-2)" }}>
              Switch tabs below to inspect how CORTEX handles research, runnable artifacts, Python analysis, and automation.
            </p>
          </div>
          <LandingShowcaseTabs />
        </div>
      </section>

      {/* ---------------- All Features Grid ---------------- */}
      <section id="features" className="page-container py-16 sm:py-24 scroll-mt-16">
        <div className="max-w-2xl mx-auto text-center mb-10 sm:mb-14">
          <div className="chip mb-4"><Sparkles size={12} /> Full capability suite</div>
          <h2 className="font-display text-3xl sm:text-4xl tracking-tight" style={{ color: "var(--text)" }}>
            Everything built into CORTEX 5+
          </h2>
          <p className="mt-3 text-sm sm:text-base" style={{ color: "var(--text-2)" }}>
            Twelve production-ready capabilities working seamlessly together — no third-party glue scripts needed.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {features.map((f) => (
            <div key={f.title} className="card card-hover p-5 sm:p-6 flex flex-col">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-4" style={{ background: "var(--accent-soft)" }}>
                <f.icon size={19} style={{ color: "var(--accent)" }} />
              </div>
              <h3 className="font-semibold mb-2 text-[15px]" style={{ color: "var(--text)" }}>{f.title}</h3>
              <p className="text-sm leading-relaxed flex-1" style={{ color: "var(--text-2)" }}>{f.body}</p>
              <div className="flex flex-wrap gap-1.5 mt-4">
                {f.tags.map((t) => <span key={t} className="chip text-[10px]">{t}</span>)}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- Frontier Models Roster ---------------- */}
      <section id="models" className="border-y scroll-mt-16" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
        <div className="page-container py-16 sm:py-24">
          <div className="max-w-2xl mx-auto text-center mb-10 sm:mb-12">
            <div className="chip mb-4"><Cpu size={12} /> Verified Models</div>
            <h2 className="font-display text-3xl sm:text-4xl tracking-tight" style={{ color: "var(--text)" }}>
              Powered by NVIDIA NIM &amp; Mistral
            </h2>
            <p className="mt-3 text-sm sm:text-base" style={{ color: "var(--text-2)" }}>
              Pick any model manually per message, enable Auto smart routing, or compare two live in Model Arena.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {MODELS.map((m) => (
              <div key={m.id} className="card p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="font-semibold text-sm" style={{ color: "var(--text)" }}>{m.name}</h3>
                    <span className="chip text-[10px]">{m.provider}</span>
                  </div>
                  <p className="text-xs leading-relaxed mb-4" style={{ color: "var(--text-2)" }}>{m.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t text-[10px]" style={{ borderColor: "var(--border)" }}>
                  <span className="chip text-[10px]">{m.contextNote}</span>
                  {m.vision && <span className="chip text-[10px]" style={{ color: "var(--accent)" }}>Vision</span>}
                  {m.thinking && <span className="chip text-[10px]">Reasoning</span>}
                  <span className="chip text-[10px] capitalize">{m.speed}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Workflow ---------------- */}
      <section id="workflow" className="page-container py-16 sm:py-24 scroll-mt-16">
        <div className="max-w-2xl mx-auto text-center mb-10 sm:mb-14">
          <div className="chip mb-4"><Zap size={12} /> How it works</div>
          <h2 className="font-display text-3xl sm:text-4xl tracking-tight" style={{ color: "var(--text)" }}>
            From first question to finished deliverable
          </h2>
          <p className="mt-3 text-sm sm:text-base" style={{ color: "var(--text-2)" }}>
            Sign up in seconds — every tool is already wired inside one coherent workspace.
          </p>
        </div>
        <div className="grid md:grid-cols-3 gap-4 sm:gap-5">
          {steps.map((s) => (
            <div key={s.number} className="card card-hover p-5 sm:p-6 relative overflow-hidden">
              <div className="absolute -top-5 -right-2 text-7xl font-bold select-none" style={{ color: "var(--surface-3)" }} aria-hidden>{s.number}</div>
              <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-4 relative" style={{ background: "var(--accent-soft)" }}>
                <s.icon size={19} style={{ color: "var(--accent)" }} />
              </div>
              <h3 className="font-semibold mb-2 relative" style={{ color: "var(--text)" }}>{s.title}</h3>
              <p className="text-sm leading-relaxed relative" style={{ color: "var(--text-2)" }}>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- Security ---------------- */}
      <section id="security" className="page-container pb-16 sm:pb-24 scroll-mt-16">
        <div className="card p-6 sm:p-10" style={{ background: "var(--surface-2)" }}>
          <div className="grid lg:grid-cols-[1.15fr_1fr] gap-8 items-center">
            <div>
              <div className="chip mb-4"><ShieldCheck size={12} /> Security &amp; privacy</div>
              <h2 className="font-display text-2xl sm:text-3xl tracking-tight mb-3" style={{ color: "var(--text)" }}>
                Built with real isolation &amp; zero compromises
              </h2>
              <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--text-2)" }}>
                Every chat, project file, memory, task, and connector belongs strictly to your authenticated session.
                Artifacts preview inside origin-isolated iframes, Python runs under audit hooks, and external URLs enforce SSRF checks.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {[
                "Salted scrypt + HTTP-only cookies",
                "Strict per-user DB query scoping",
                "SSRF-safe search, GitHub & MCP",
                "Python audit-hook sandbox",
                "Isolated iframe artifact previews",
                "Incognito + full JSON export/delete",
              ].map((item) => (
                <div key={item} className="flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: "var(--border)", background: "var(--surface)", color: "var(--text-2)" }}>
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0" style={{ color: "var(--ok)" }} /> {item}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- FAQ ---------------- */}
      <section id="faq" className="border-t scroll-mt-16" style={{ background: "var(--surface-2)", borderColor: "var(--border)" }}>
        <div className="page-container py-16 sm:py-24">
          <LandingFaq />
        </div>
      </section>

      {/* ---------------- Final CTA ---------------- */}
      <section className="page-container py-16 sm:py-24">
        <div
          className="relative overflow-hidden rounded-2xl border px-6 py-12 sm:px-12 sm:py-16 text-center"
          style={{ background: "linear-gradient(135deg, var(--accent) 0%, var(--accent-strong) 75%)", borderColor: "transparent" }}
        >
          <div className="absolute -top-24 -right-20 w-72 h-72 rounded-full bg-white/10 blur-2xl" aria-hidden />
          <div className="absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-black/15 blur-2xl" aria-hidden />
          <div className="relative">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium text-white mb-4">
              <Sparkles size={12} /> Ready inside your browser
            </div>
            <h2 className="font-display text-3xl sm:text-4xl tracking-tight text-white mb-3">
              Start your first workspace session
            </h2>
            <p className="text-sm sm:text-base text-white/85 max-w-xl mx-auto mb-7">
              Create your account and unlock live web research, interactive artifacts, Model Arena, Python execution,
              scheduled briefings, and multi-format exports.
            </p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <Link href="/register" className="btn bg-white text-[#141418] hover:bg-white/90 px-7 py-3 text-sm sm:text-base font-semibold">
                Create free account <ArrowRight size={16} />
              </Link>
              <Link href="/login" className="btn bg-white/15 text-white hover:bg-white/25 border border-white/20 px-6 py-3 text-sm sm:text-base">
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Footer ---------------- */}
      <footer className="border-t" style={{ borderColor: "var(--border)" }}>
        <div className="page-container py-10 sm:py-12">
          <div className="grid sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr] gap-8">
            <div>
              <div className="flex items-center gap-2 mb-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/cortex-logo-sm.png" alt="" width={28} height={28} className="w-7 h-7 rounded-lg" />
                <span className="font-semibold tracking-tight" style={{ color: "var(--text)" }}>CORTEX <span style={{ color: "var(--accent)" }}>5+</span></span>
              </div>
              <p className="text-xs leading-relaxed max-w-xs" style={{ color: "var(--text-3)" }}>
                Unified AI workspace for deep research, sandboxed artifacts, code execution, model battles, and autonomous tasks.
              </p>
            </div>
            <div>
              <div className="text-xs font-semibold mb-3" style={{ color: "var(--text)" }}>Product</div>
              <ul className="space-y-2 text-xs" style={{ color: "var(--text-3)" }}>
                <li><a href="#showcase" className="hover:underline">Workspace Tour</a></li>
                <li><a href="#features" className="hover:underline">All Features</a></li>
                <li><a href="#models" className="hover:underline">AI Models</a></li>
                <li><a href="#faq" className="hover:underline">FAQ</a></li>
              </ul>
            </div>
            <div>
              <div className="text-xs font-semibold mb-3" style={{ color: "var(--text)" }}>Workspace</div>
              <ul className="space-y-2 text-xs" style={{ color: "var(--text-3)" }}>
                <li><Link href="/login" className="hover:underline">Sign in</Link></li>
                <li><Link href="/register" className="hover:underline">Create account</Link></li>
                <li><Link href="/forgot-password" className="hover:underline">Reset password</Link></li>
              </ul>
            </div>
            <div>
              <div className="text-xs font-semibold mb-3" style={{ color: "var(--text)" }}>Architecture</div>
              <ul className="space-y-2 text-xs" style={{ color: "var(--text-3)" }}>
                <li>Next.js 16 · App Router</li>
                <li>Prisma · Postgres &amp; SQLite</li>
                <li>NVIDIA NIM · Mistral AI</li>
                <li>PDFKit · DOCX · PptxGenJS</li>
                <li>
                  <a href="https://github.com/23f2003236/CortexAI" target="_blank" rel="noopener noreferrer" className="hover:underline" style={{ color: "var(--accent)" }}>
                    GitHub Repository →
                  </a>
                </li>
              </ul>
            </div>
          </div>
          <div className="landing-divider my-7" />
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px]" style={{ color: "var(--text-3)" }}>
            <span>© {new Date().getFullYear()} CORTEX 5+ — Private Intelligent AI Workspace.</span>
            <span className="inline-flex items-center gap-1.5"><Ghost size={11} /> Midnight Snowfall · Incognito supported</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
