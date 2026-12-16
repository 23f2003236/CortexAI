"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Markdown } from "./Markdown";
import {
  ThumbsUp, ThumbsDown, Copy, Check, Pencil, RefreshCw, FileText,
  Image as ImageIcon, Volume2, VolumeX, ArrowUpRight, ArrowRight, FileCode2,
  Terminal, CheckCircle2, XCircle, GitBranch, ChevronRight, ChevronDown,
  Sparkles, Globe, BookOpen, Brain,
} from "lucide-react";
import { useToast } from "./Toast";
import { modelLabel } from "@/lib/providers/registry";

/** Retry backend speech after a cooldown instead of permanently disabling it on one blip. */
let backendTtsFailedAt = 0;
const TTS_COOLDOWN_MS = 60_000;

function ttsCooldownReady(): boolean {
  return Date.now() - backendTtsFailedAt > TTS_COOLDOWN_MS;
}

function markTtsCooldown(): void {
  backendTtsFailedAt = Date.now();
}

function clearTtsCooldown(): void {
  backendTtsFailedAt = 0;
}

type InlineArtifactDraft = {
  type: "html" | "react" | "markdown" | "svg" | "code" | "mermaid";
  title: string;
  body: string;
};

function parseInlineArtifactTag(rawContent: string): {
  artifactOpen: number;
  artifactClosed: boolean;
  draft: InlineArtifactDraft | null;
} {
  const openTagMatch = /<cortex[-_]artifact\b([^>]*)>/i.exec(rawContent);
  if (!openTagMatch) return { artifactOpen: -1, artifactClosed: false, draft: null };
  const artifactOpen = openTagMatch.index;
  const openTagEnd = artifactOpen + openTagMatch[0].length;
  const closeTagMatch = /<\/cortex[-_]artifact>/i.exec(rawContent.slice(openTagEnd));
  const artifactClosed = Boolean(closeTagMatch);
  const attrs = openTagMatch[1] ?? "";
  const typeMatch = /type\s*=\s*["']([a-z]+)["']/i.exec(attrs);
  const titleMatch = /title\s*=\s*["']([^"']*)["']/i.exec(attrs);
  const rawType = (typeMatch?.[1]?.toLowerCase() ?? "markdown") as InlineArtifactDraft["type"];
  const validType: InlineArtifactDraft["type"] = ["html", "react", "markdown", "svg", "code", "mermaid"].includes(rawType)
    ? rawType
    : "markdown";
  const body = (closeTagMatch ? rawContent.slice(openTagEnd, openTagEnd + closeTagMatch.index) : rawContent.slice(openTagEnd)).trim();
  return {
    artifactOpen,
    artifactClosed,
    draft: {
      type: validType,
      title: (titleMatch?.[1] ?? "Untitled artifact").slice(0, 120),
      body,
    },
  };
}

export interface UiSource {
  url: string;
  title: string;
  hostName: string;
  date?: string;
  snippet?: string;
}

export interface UiArtifact {
  id: string;
  title: string;
  type: string;
  version: number;
}

export interface UiTurnStep {
  kind: string;
  label: string;
  detail?: string;
}

export interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string | null;
  thoughtSeconds?: number;
  steps?: UiTurnStep[];
  model?: string | null;
  effort?: string | null;
  stopped?: boolean;
  /** Provider stopped at the output ceiling; the answer can be continued. */
  truncated?: boolean;
  error?: string | null;
  meta?: Record<string, unknown> | null;
  attachments?: Array<{ id: string; fileName: string; kind: string; mimeType: string; size: number; status: string; thumbnailPath?: string | null }>;
  sources?: UiSource[];
  feedback?: string | null;
  createdAt?: string;
  artifact?: UiArtifact | null;
  artifacts?: UiArtifact[];
}

function artifactFilename(title: string, type: string): string {
  const extMap: Record<string, string> = {
    markdown: "md",
    html: "html",
    react: "jsx",
    svg: "svg",
    mermaid: "mmd",
    code: "txt",
  };
  const ext = extMap[type] ?? "txt";
  const clean = title.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 46) || "Document";
  return clean.toLowerCase().endsWith(`.${ext}`) ? clean : `${clean}.${ext}`;
}

function buildFollowUps(content: string, hasArtifact: boolean): string[] {
  const out: string[] = [];
  if (hasArtifact) {
    out.push("Add worked examples & edge cases to this artifact");
  } else if (/```/.test(content)) {
    out.push("Walk through the code line-by-line & optimize");
    out.push("Turn this into a standalone artifact");
  } else {
    out.push("Give a concrete worked example");
    out.push("Summarize key takeaways in a structured table");
  }
  if (!hasArtifact) out.push("Create a downloadable .md guide on this");
  else out.push("Explain the core trade-offs briefly");
  return out.slice(0, 3);
}

function ThinkingTrace({
  thinking,
  isActivelyThinking,
  storedSeconds,
}: {
  thinking: string;
  isActivelyThinking: boolean;
  storedSeconds?: number;
}) {
  const [open, setOpen] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!isActivelyThinking) return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isActivelyThinking]);

  const fallbackSec = Math.max(1, Math.round(thinking.length / 260));
  const displaySec = storedSeconds ?? (elapsed > 0 ? elapsed : fallbackSec);

  return (
    <div className="mb-3 ml-0 sm:ml-9">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-xs font-medium py-1 px-1.5 -ml-1.5 rounded-lg hover:bg-[var(--surface-2)] transition-colors focus:outline-none focus-visible:ring-1"
        style={{ color: isActivelyThinking ? "var(--text)" : "var(--text-2)" }}
      >
        <Sparkles size={13} className={isActivelyThinking ? "animate-pulse shrink-0" : "shrink-0"} style={{ color: "var(--accent)" }} />
        <span>
          {isActivelyThinking
            ? `Thinking${elapsed > 0 ? `… ${elapsed}s` : "…"}`
            : `Thought for ${displaySec} ${displaySec === 1 ? "second" : "seconds"}`}
        </span>
        {open ? <ChevronDown size={13} className="opacity-70" /> : <ChevronRight size={13} className="opacity-70" />}
      </button>
      {isActivelyThinking && !open && thinking.length > 0 && (
        <div
          className="mt-1 ml-1 pl-3 border-l-2 text-[11.5px] leading-relaxed line-clamp-2"
          style={{ borderColor: "var(--border-strong)", color: "var(--text-3)" }}
        >
          {thinking.slice(-240).trim()}
        </div>
      )}
      {open && (
        <div
          className="mt-1.5 ml-1 pl-3 border-l-2 text-xs whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto"
          style={{ borderColor: "var(--border-strong)", color: "var(--text-3)" }}
        >
          {thinking}
        </div>
      )}
    </div>
  );
}

function CreatingArtifactRow({ title, type, chars }: { title: string; type: string; chars: number }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const fileLabel = artifactFilename(title, type);

  return (
    <div className="mt-2.5 flex items-center gap-2.5 text-xs py-1.5" style={{ color: "var(--text-2)" }}>
      <span
        className="w-5 h-5 rounded-md flex items-center justify-center shrink-0 animate-pulse"
        style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
      >
        <FileCode2 size={12} />
      </span>
      <span className="font-medium truncate" style={{ color: "var(--text)" }}>
        Creating {fileLabel}
      </span>
      <span className="tabular-nums text-[11px] shrink-0" style={{ color: "var(--text-3)" }}>
        {secs > 0 ? `${secs}s` : "writing…"} · {chars.toLocaleString()} chars
      </span>
    </div>
  );
}

export function MessageItem({
  message,
  streaming,
  onEdit,
  onRegenerate,
  onOpenArtifact,
  onContinue,
  onBranch,
  onSwitchVersion,
  conversationId,
  onArtifactSaved,
  onFollowUp,
  isLastAssistant = false,
  ephemeral = false,
}: {
  message: UiMessage;
  streaming?: boolean;
  onEdit?: (id: string, content: string) => void;
  onRegenerate?: (id: string) => void;
  onOpenArtifact?: (id: string) => void;
  onContinue?: (id: string) => void;
  onBranch?: (id: string) => void;
  onSwitchVersion?: (id: string, version: number) => void;
  conversationId?: string | null;
  onArtifactSaved?: (messageId: string, artifact: UiArtifact) => void;
  onFollowUp?: (prompt: string) => void;
  isLastAssistant?: boolean;
  /** Incognito messages are not persisted, so server-backed feedback is hidden. */
  ephemeral?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [savingInlineArt, setSavingInlineArt] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(message.feedback ?? null);
  const [speaking, setSpeaking] = useState(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ttsUrlRef = useRef<string | null>(null);
  const speechId = useId();
  const { toast } = useToast();
  const isUser = message.role === "user";

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    if (ttsUrlRef.current) {
      URL.revokeObjectURL(ttsUrlRef.current);
      ttsUrlRef.current = null;
    }
  }, []);

  // Only one response can be read at a time. Starting playback elsewhere stops
  // this message's indicator, and unmounting tears the utterance down.
  useEffect(() => {
    const onOtherSpeech = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== speechId) {
        setSpeaking(false);
        stopAudio();
      }
    };
    const onCancelAll = () => {
      setSpeaking(false);
      stopAudio();
    };
    window.addEventListener("cortex:speech-start", onOtherSpeech);
    window.addEventListener("cortex:speech-stop", onCancelAll);
    return () => {
      window.removeEventListener("cortex:speech-start", onOtherSpeech);
      window.removeEventListener("cortex:speech-stop", onCancelAll);
      stopAudio();
      if (utteranceRef.current && typeof window !== "undefined" && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechId, stopAudio]);

  const singleArtifact: UiArtifact | null =
    message.artifact ??
    ((message.meta as { artifact?: UiArtifact } | null | undefined)?.artifact ?? null);
  const metaArtifacts = (message.meta as { artifacts?: UiArtifact[] } | null | undefined)?.artifacts;
  const rawArtifactsList: UiArtifact[] =
    message.artifacts && message.artifacts.length > 0
      ? message.artifacts
      : Array.isArray(metaArtifacts) && metaArtifacts.length > 0
        ? metaArtifacts
        : singleArtifact
          ? [singleArtifact]
          : [];
  const artifactsList: UiArtifact[] = Array.from(new Map(rawArtifactsList.map((a) => [a.id, a])).values());

  const rawContent = message.content;
  const { artifactOpen, artifactClosed, draft: inlineArtMeta } = parseInlineArtifactTag(rawContent);
  const buildingArtifact = Boolean(streaming && artifactOpen !== -1 && !artifactClosed);
  const hasSavedMatchingArtifact =
    Boolean(inlineArtMeta) &&
    artifactsList.some(
      (a) =>
        a.type === inlineArtMeta!.type &&
        a.title.trim().toLowerCase() === inlineArtMeta!.title.trim().toLowerCase(),
    );
  const unsavedInlineArtifact = Boolean(
    !streaming &&
      inlineArtMeta &&
      inlineArtMeta.body.length >= 20 &&
      artifactsList.length === 0 &&
      !hasSavedMatchingArtifact,
  );
  const visibleContent =
    artifactOpen !== -1 && !artifactClosed
      ? rawContent.slice(0, artifactOpen).trim()
      : rawContent.replace(/<cortex[-_]artifact\b[^>]*>[\s\S]*?<\/cortex[-_]artifact>/gi, "").trim();

  async function saveInlineArtifact() {
    if (!inlineArtMeta || savingInlineArt) return;
    setSavingInlineArt(true);
    try {
      const res = await fetch("/api/artifacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: inlineArtMeta.title,
          type: inlineArtMeta.type,
          content: inlineArtMeta.body,
          conversationId: conversationId ?? undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.artifact?.id) throw new Error(data.error ?? "Could not save artifact");
      const saved: UiArtifact = {
        id: data.artifact.id,
        title: data.artifact.title,
        type: data.artifact.type,
        version: data.artifact.currentVersion ?? 1,
      };
      onArtifactSaved?.(message.id, saved);
      onOpenArtifact?.(saved.id);
      toast(`Artifact saved: ${saved.title}`, "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save artifact", "error");
    } finally {
      setSavingInlineArt(false);
    }
  }

  async function copy() {
    await navigator.clipboard?.writeText(visibleContent || message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function speakWithBrowser(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      toast("Read aloud is not supported in this browser.", "error");
      setSpeaking(false);
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 1;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    utteranceRef.current = utterance;
    synth.speak(utterance);
  }

  async function toggleReadAloud() {
    if (speaking) {
      stopAudio();
      if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
      setSpeaking(false);
      window.dispatchEvent(new Event("cortex:speech-stop"));
      return;
    }
    const text = toPlainText(visibleContent || message.content);
    if (!text) return;
    stopAudio();
    if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
    window.dispatchEvent(new CustomEvent("cortex:speech-start", { detail: speechId }));
    setSpeaking(true);

    if (ttsCooldownReady()) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        const res = await fetch("/api/voice/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: text.slice(0, 3900) }),
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));
        if (res.ok) {
          const blob = await res.blob();
          if (blob.size > 0) {
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            audioRef.current = audio;
            ttsUrlRef.current = url;
            audio.onended = () => {
              setSpeaking(false);
              stopAudio();
              window.dispatchEvent(new Event("cortex:speech-stop"));
            };
            audio.onerror = () => {
              markTtsCooldown();
              stopAudio();
              speakWithBrowser(text);
            };
            await audio.play();
            clearTtsCooldown();
            return;
          }
        }
        markTtsCooldown();
      } catch {
        markTtsCooldown();
      }
    }
    speakWithBrowser(text);
  }

  async function sendFeedback(value: "up" | "down") {
    const next = feedback === value ? "none" : value;
    setFeedback(next === "none" ? null : next);
    const res = await fetch(`/api/messages/${message.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: next }),
    });
    if (!res.ok) toast("Feedback failed to save", "error");
  }

  function submitEdit() {
    setEditing(false);
    if (draft.trim() && draft !== message.content) onEdit?.(message.id, draft.trim());
  }

  const vision = (message.meta as { vision?: { mode: string; count: number; processed: number; failed: string[] } } | undefined)?.vision;
  const codeRun = (message.meta as {
    codeRun?: {
      ok: boolean;
      code: string;
      stdout: string;
      stderr: string;
      durationMs: number;
      error?: string;
      files?: string[];
      artifacts?: Array<{ name: string; text?: string; dataUrl?: string }>;
    };
  } | undefined)?.codeRun;
  const knowledge = (message.meta as {
    knowledge?: Array<{ n: number; fileId: string; fileName: string; idx: number; href: string }>;
  } | undefined)?.knowledge;
  const versions = (message.meta as {
    versions?: Array<{ content: string; createdAt?: string }>;
  } | undefined)?.versions ?? [];
  // Older messages stored provider failures in the thinking field. Surface
  // those as a real error instead of a collapsed "Reasoning summary".
  const thinkingError =
    !message.error && message.thinking && /^error:/i.test(message.thinking)
      ? message.thinking.replace(/^error:\s*/i, "").trim()
      : null;
  const displayError = message.error || thinkingError;
  const truncated = Boolean(
    message.truncated ?? (message.meta as { truncated?: boolean } | null | undefined)?.truncated,
  );

  const stepsList: UiTurnStep[] = useMemo(() => {
    const fromMeta = (message.meta as { steps?: UiTurnStep[] } | null | undefined)?.steps;
    const raw = message.steps && message.steps.length > 0 ? message.steps : Array.isArray(fromMeta) ? fromMeta : [];
    return raw;
  }, [message.meta, message.steps]);

  const storedThoughtSeconds =
    message.thoughtSeconds ??
    ((message.meta as { thoughtSeconds?: number } | null | undefined)?.thoughtSeconds);

  const trimmedVisible = visibleContent.trim();
  const visibleWordCount = trimmedVisible ? trimmedVisible.split(/\s+/).length : 0;
  const followUps =
    streaming || !isLastAssistant || !onFollowUp || visibleWordCount < 18
      ? []
      : buildFollowUps(visibleContent, artifactsList.length > 0);

  const isActivelyThinking = Boolean(streaming && message.thinking && !visibleContent && !buildingArtifact);

  return (
    <div className="group fade-in">
      {isUser ? (
        <div className="flex justify-end">
          <div className="max-w-[85%]">
            {message.attachments && message.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 justify-end mb-2">
                {message.attachments.map((a) =>
                  a.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={a.id}
                      src={`/api/files/${a.id}?variant=thumb`}
                      alt={a.fileName}
                      className="rounded-lg border object-cover cursor-pointer hover:opacity-90"
                      style={{ borderColor: "var(--border)", width: 92, height: 92 }}
                      loading="lazy"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = "/file.svg";
                      }}
                    />
                  ) : (
                    <a
                      key={a.id}
                      href={`/api/files/${a.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs"
                      style={{ borderColor: "var(--border)", background: "var(--surface)" }}
                    >
                      <FileText size={13} style={{ color: "var(--accent)" }} /> {a.fileName}
                    </a>
                  ),
                )}
              </div>
            )}
            {editing ? (
              <div className="card p-2">
                <textarea
                  className="input min-h-[80px]"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitEdit();
                    if (e.key === "Escape") setEditing(false);
                  }}
                  autoFocus
                />
                <div className="flex gap-2 justify-end mt-2">
                  <button className="btn btn-ghost text-xs" onClick={() => setEditing(false)}>Cancel</button>
                  <button className="btn btn-primary text-xs" onClick={submitEdit}>Save &amp; regenerate</button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl rounded-tr-md px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap break-words" style={{ background: "var(--accent-soft)", color: "var(--text)" }}>
                {message.content}
              </div>
            )}
            {!editing && (
              <div className="flex items-center gap-1 justify-end mt-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                <IconButton label="Edit message" onClick={() => { setDraft(message.content); setEditing(true); }}>
                  <Pencil size={13} />
                </IconButton>
                <IconButton label="Copy" onClick={copy}>
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                </IconButton>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="max-w-full">
          <div className="flex items-center gap-2 mb-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/cortex-logo-sm.png" alt="" width={26} height={26} className="w-[26px] h-[26px] rounded-lg shrink-0" />
            <span className="text-xs font-semibold tracking-wide" style={{ color: "var(--text-2)" }}>CORTEX</span>
            {message.model && <span className="text-[11px]" style={{ color: "var(--text-3)" }}>{modelLabel(message.model)}</span>}
            {truncated ? (
              <span className="chip text-[10px]" style={{ color: "var(--warning)" }}>response limit</span>
            ) : message.stopped ? (
              <span className="chip text-[10px]" style={{ color: "var(--warning)" }}>stopped</span>
            ) : null}
            {vision && (
              <span className="chip text-[10px]" title={vision.failed?.length ? `Failed: ${vision.failed.join(", ")}` : undefined}>
                <ImageIcon size={10} /> {vision.processed}/{vision.count} images {vision.mode === "batched" ? "batched" : "analysed"}
              </span>
            )}
          </div>

          {message.thinking && !thinkingError && (
            <ThinkingTrace
              thinking={message.thinking}
              isActivelyThinking={isActivelyThinking}
              storedSeconds={storedThoughtSeconds}
            />
          )}

          {stepsList.length > 0 && (
            <div className="mb-2.5 ml-0 sm:ml-9 flex flex-wrap items-center gap-x-3 gap-y-1">
              {stepsList.map((st, idx) => (
                <span key={idx} className="inline-flex items-center gap-1.5 text-[11.5px]" style={{ color: "var(--text-3)" }}>
                  {st.kind === "search" ? (
                    <Globe size={11} />
                  ) : st.kind === "read" ? (
                    <BookOpen size={11} />
                  ) : st.kind === "artifact" ? (
                    <FileCode2 size={11} />
                  ) : (
                    <Brain size={11} />
                  )}
                  <span>{st.label}</span>
                  {st.detail && <span className="opacity-70">· {st.detail}</span>}
                </span>
              ))}
            </div>
          )}

          {visibleContent || artifactsList.length > 0 || unsavedInlineArtifact ? (
            <div className="ml-0 sm:ml-9 min-w-0">
              {visibleContent && <Markdown content={visibleContent} sources={message.sources} knowledge={knowledge} />}
              {codeRun && (
                <details className="mt-3 rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}>
                  <summary className="flex items-center gap-2 px-3.5 py-2.5 text-xs cursor-pointer select-none" style={{ color: "var(--text-2)" }}>
                    <Terminal size={13} style={{ color: codeRun.ok ? "var(--ok)" : "var(--danger)" }} />
                    Python analysis run
                    <span className="text-[11px]" style={{ color: "var(--text-3)" }}>
                      {(codeRun.durationMs / 1000).toFixed(1)}s
                    </span>
                    {codeRun.ok ? <CheckCircle2 size={12} style={{ color: "var(--ok)" }} /> : <XCircle size={12} style={{ color: "var(--danger)" }} />}
                  </summary>
                  <div className="border-t px-3.5 py-3 space-y-2" style={{ borderColor: "var(--border)" }}>
                    <pre className="text-[11px] overflow-auto max-h-56 p-2 rounded-lg" style={{ background: "var(--surface-3)", color: "var(--text-2)" }}>{codeRun.code}</pre>
                    {codeRun.stdout && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide mb-1" style={{ color: "var(--text-3)" }}>Output</div>
                        <pre className="text-[11px] overflow-auto max-h-56 whitespace-pre-wrap" style={{ color: "var(--text-2)" }}>{codeRun.stdout}</pre>
                      </div>
                    )}
                    {codeRun.artifacts?.filter((a) => a.dataUrl).map((a) => (
                      <figure key={a.name} className="rounded-lg overflow-hidden border" style={{ borderColor: "var(--border)" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={a.dataUrl} alt={a.name} className="w-full h-auto" />
                        <figcaption className="px-2 py-1 text-[10px]" style={{ color: "var(--text-3)", background: "var(--surface)" }}>{a.name}</figcaption>
                      </figure>
                    ))}
                    {(codeRun.stderr || codeRun.error) && (
                      <pre className="text-[11px] overflow-auto max-h-40 whitespace-pre-wrap" style={{ color: "var(--danger)" }}>{codeRun.stderr || codeRun.error}</pre>
                    )}
                    {codeRun.files && codeRun.files.length > 0 && (
                      <div className="text-[10px]" style={{ color: "var(--text-3)" }}>Created: {codeRun.files.join(", ")}</div>
                    )}
                  </div>
                </details>
              )}
              {buildingArtifact && (
                <CreatingArtifactRow
                  title={inlineArtMeta?.title ?? "Generating document"}
                  type={inlineArtMeta?.type ?? "markdown"}
                  chars={inlineArtMeta?.body.length ?? 0}
                />
              )}
              {unsavedInlineArtifact && inlineArtMeta && (
                <div className="mt-3 rounded-2xl border p-3.5 space-y-2.5" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                      <FileCode2 size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{inlineArtMeta.title}</div>
                      <div className="text-[11px] capitalize" style={{ color: "var(--text-3)" }}>
                        {inlineArtMeta.type} · {(inlineArtMeta.body.length).toLocaleString()} chars (draft)
                      </div>
                    </div>
                    {!ephemeral && (
                      <button
                        type="button"
                        onClick={saveInlineArtifact}
                        disabled={savingInlineArt}
                        className="btn btn-primary text-xs shrink-0"
                      >
                        {savingInlineArt ? "Saving…" : <>Open Artifact <ArrowUpRight size={13} /></>}
                      </button>
                    )}
                  </div>
                  {inlineArtMeta.type === "markdown" && (
                    <div className="border-t pt-2.5 max-h-72 overflow-y-auto" style={{ borderColor: "var(--border)" }}>
                      <Markdown content={inlineArtMeta.body} />
                    </div>
                  )}
                </div>
              )}
              {message.sources && message.sources.length > 0 && (
                <div className="mt-4 space-y-1.5">
                  <div className="text-xs font-medium" style={{ color: "var(--text-3)" }}>Sources</div>
                  {message.sources.map((s, i) => (
                    <a
                      key={s.url + i}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-2 rounded-xl border px-3 py-2 hover:bg-[var(--surface-2)] transition-colors"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <span className="cite mt-0.5">{i + 1}</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate" style={{ color: "var(--text)" }}>{s.title}</span>
                        <span className="block text-[11px] truncate" style={{ color: "var(--text-3)" }}>
                          {s.hostName} {s.date ? `· ${s.date}` : ""}
                        </span>
                      </span>
                    </a>
                  ))}
                </div>
              )}
              {artifactsList.map((art) => (
                <div
                  key={art.id}
                  onClick={() => onOpenArtifact?.(art.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenArtifact?.(art.id);
                    }
                  }}
                  className="artifact-inline mt-4 flex items-center gap-3 rounded-2xl border p-3.5 cursor-pointer"
                  style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}
                >
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                    <FileCode2 size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{art.title}</div>
                    <div className="text-[11px]" style={{ color: "var(--text-3)" }}>
                      {art.type === "markdown" ? "Document" : "Artifact"} · {art.type.toUpperCase()} · v{art.version ?? 1}
                    </div>
                  </div>
                  {onOpenArtifact && (
                    <span className="btn btn-secondary text-xs shrink-0">
                      Open <ArrowUpRight size={13} />
                    </span>
                  )}
                </div>
              ))}
              {displayError && (
                <div className="mt-2 rounded-lg px-3 py-2 text-xs break-words" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
                  {displayError}
                </div>
              )}
            </div>
          ) : displayError ? (
            <div className="ml-0 sm:ml-9 rounded-lg px-3 py-2 text-xs break-words" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
              {displayError}
            </div>
          ) : buildingArtifact ? (
            <div className="ml-0 sm:ml-9">
              <CreatingArtifactRow
                title={inlineArtMeta?.title ?? "Generating document"}
                type={inlineArtMeta?.type ?? "markdown"}
                chars={inlineArtMeta?.body.length ?? 0}
              />
            </div>
          ) : streaming ? (
            <div className="ml-0 sm:ml-9 text-sm" style={{ color: "var(--text-3)" }}>
              <span className="inline-block w-2 h-4 animate-pulse rounded" style={{ background: "var(--accent)" }} />
            </div>
          ) : null}

          {!streaming && (visibleContent || artifactsList.length > 0 || displayError || truncated || message.stopped) && (
            <div className="ml-0 sm:ml-9 mt-2">
              {truncated && (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {onContinue && (
                    <button
                      type="button"
                      onClick={() => onContinue(message.id)}
                      className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-opacity hover:opacity-90"
                      style={{ background: "var(--accent)", color: "#fff" }}
                    >
                      Continue <ArrowRight size={13} />
                    </button>
                  )}
                  <span className="text-[11px]" style={{ color: "var(--text-3)" }}>
                    The response hit the output limit — continue exactly where it stopped.
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                <IconButton label="Copy response" onClick={copy}>
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                </IconButton>
                <IconButton label={speaking ? "Stop reading aloud" : "Read aloud"} active={speaking} onClick={toggleReadAloud}>
                  {speaking ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </IconButton>
                {!ephemeral && (
                  <>
                    <IconButton label="Good response" active={feedback === "up"} onClick={() => sendFeedback("up")}>
                      <ThumbsUp size={13} />
                    </IconButton>
                    <IconButton label="Poor response" active={feedback === "down"} onClick={() => sendFeedback("down")}>
                      <ThumbsDown size={13} />
                    </IconButton>
                  </>
                )}
                {onRegenerate && (
                  <IconButton label="Regenerate response" onClick={() => onRegenerate(message.id)}>
                    <RefreshCw size={13} />
                  </IconButton>
                )}
                {onSwitchVersion && versions.length > 0 && (
                  <label className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px]" style={{ color: "var(--text-3)", background: "var(--surface-2)" }} title="Switch answer version">
                    <span>Version</span>
                    <select
                      value={versions.length}
                      onChange={(e) => onSwitchVersion(message.id, Number(e.target.value))}
                      className="bg-transparent outline-none cursor-pointer"
                      style={{ color: "var(--text-2)" }}
                      aria-label="Answer version"
                    >
                      {versions.map((v, i) => (
                        <option key={i} value={i}>
                          v{i + 1}{v.createdAt ? ` · ${new Date(v.createdAt).toLocaleDateString()}` : ""}
                        </option>
                      ))}
                      <option value={versions.length}>v{versions.length + 1} (current)</option>
                    </select>
                  </label>
                )}
                {onBranch && (
                  <IconButton label="Branch conversation from here" onClick={() => onBranch(message.id)}>
                    <GitBranch size={13} />
                  </IconButton>
                )}
                {visibleWordCount >= 40 && (
                  <span className="ml-2 text-[10.5px] tabular-nums" style={{ color: "var(--text-3)" }}>
                    {visibleWordCount.toLocaleString()} words · {Math.max(1, Math.round(visibleWordCount / 220))}m read
                  </span>
                )}
              </div>
              {followUps.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {followUps.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onFollowUp?.(q)}
                      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] transition-colors hover:bg-[var(--surface-2)]"
                      style={{ borderColor: "var(--border)", color: "var(--text-2)" }}
                    >
                      <ArrowRight size={11} style={{ color: "var(--accent)" }} /> {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function IconButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className="p-1.5 rounded-md hover:bg-[var(--surface-3)] transition-colors"
      style={{ color: active ? "var(--accent)" : "var(--text-3)" }}
    >
      {children}
    </button>
  );
}

/** Convert Markdown into readable plain text for the speech synthesiser. */
function toPlainText(markdown: string): string {
  return markdown
    .replace(/<cortex-artifact[\s\S]*?<\/cortex-artifact>/gi, " ")
    .replace(/```[\s\S]*?```/g, " Code block. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_>#~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
