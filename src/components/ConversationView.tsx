"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Composer, type ComposerHandle, type ComposerSendPayload } from "./Composer";
import { MessageItem, type UiMessage, type UiSource, type UiArtifact } from "./MessageItem";
import { ArtifactPanel, type ArtifactData } from "./ArtifactPanel";
import {
  Ghost, Sparkles, FolderKanban, PanelLeftClose, ArrowUpRight, FileCode2,
  ChevronRight, ChevronUp, Loader2, Gauge,
  Share2, Download, GitBranch, Copy, Check, Trash2, X,
} from "lucide-react";
import { useToast } from "./Toast";
import { useWorkspace } from "./WorkspaceProvider";
import { getModel, AUTO_MODEL } from "@/lib/providers/registry";

/**
 * The conversation surface used for new chats, existing conversations and
 * incognito sessions. Streams model output over SSE; abort = real stop with
 * partial persistence on the server.
 */

interface ConversationViewProps {
  mode: "normal" | "incognito";
  conversation?: {
    id: string;
    title: string;
    model: string | null;
    effort: string | null;
    projectId: string | null;
  } | null;
  initialMessages?: UiMessage[];
  initialNextCursor?: string | null;
  projectName?: string | null;
  /** Update the URL when a new conversation is created (disable inside embedded contexts). */
  navigateOnCreate?: boolean;
  /** Fetch messages for an existing conversation on mount (used by the project workspace). */
  autoLoad?: boolean;
  /** Called after a brand-new conversation is created so parent views can refresh their lists. */
  onCreated?: (id: string) => void;
  /** Optional custom assistant for a new chat. */
  assistant?: {
    id: string;
    name: string;
    emoji: string;
    model: string | null;
    effort: string | null;
    webSearch: boolean;
    starters?: string[];
  } | null;
}

interface StatusEvent { stage: string; label: string; detail?: string }

interface ArtifactSummary {
  id: string;
  title: string;
  type: string;
  currentVersion: number;
  updatedAt: string;
}

/**
 * A brand-new chat navigates from /chat to /chat/[id] after the first response.
 * That remount would drop the open artifact panel, so the artifact id is handed
 * to the destination route and restored there.
 */
const PENDING_ARTIFACT_KEY = "cortex:pending-artifact";

function mapServerMessage(m: Record<string, unknown>): UiMessage {
  let meta: Record<string, unknown> | null = null;
  if (typeof m.meta === "string" && m.meta) {
    try {
      meta = JSON.parse(m.meta);
    } catch {
      meta = null;
    }
  } else if (m.meta && typeof m.meta === "object") {
    meta = m.meta as Record<string, unknown>;
  }
  const sources = Array.isArray(m.sources)
    ? (m.sources as Array<Record<string, unknown>>).map((s) => ({
        url: String(s.url ?? ""),
        title: String(s.title ?? ""),
        hostName: String(s.hostName ?? ""),
        date: s.date ? String(s.date) : undefined,
        snippet: s.snippet ? String(s.snippet) : undefined,
      }))
    : [];
  return {
    id: String(m.id),
    role: m.role as "user" | "assistant",
    content: String(m.content ?? ""),
    thinking: (m.thinking as string) ?? null,
    thoughtSeconds: typeof (meta as { thoughtSeconds?: unknown } | null)?.thoughtSeconds === "number"
      ? (meta as { thoughtSeconds: number }).thoughtSeconds
      : undefined,
    steps: Array.isArray((meta as { steps?: unknown } | null)?.steps)
      ? ((meta as { steps: Array<{ kind: string; label: string; detail?: string }> }).steps)
      : undefined,
    model: (m.model as string) ?? null,
    effort: (m.effort as string) ?? null,
    stopped: Boolean(m.stopped),
    truncated: Boolean((meta as { truncated?: boolean } | null)?.truncated),
    error: (m.error as string) ?? null,
    meta,
    attachments: m.attachments as UiMessage["attachments"],
    sources,
    feedback: (m.feedback as { value: string } | null)?.value ?? null,
    createdAt: m.createdAt ? String(m.createdAt) : undefined,
    artifact: (meta?.artifact as UiArtifact | undefined) ?? null,
    artifacts: Array.isArray(meta?.artifacts) ? (meta.artifacts as UiArtifact[]) : undefined,
  };
}

function computeContextTokens(msgs: UiMessage[]): number {
  const chars = msgs.reduce((sum, m) => sum + m.content.length + (m.thinking?.length ?? 0), 0);
  const charEst = Math.ceil(chars / 4);
  const reportedTurnMax = msgs.reduce((mx, m) => {
    const meta = m.meta as { tokensIn?: number; tokensOut?: number } | null | undefined;
    const inTok = typeof meta?.tokensIn === "number" ? meta.tokensIn : 0;
    const outTok = typeof meta?.tokensOut === "number" ? meta.tokensOut : 0;
    return Math.max(mx, inTok + outTok);
  }, 0);
  return Math.max(charEst, reportedTurnMax);
}

function readStoredPeakTokens(convKey: string | null): number {
  if (!convKey || typeof window === "undefined") return 0;
  try {
    const n = Number(sessionStorage.getItem(`cortex_ctx_peak_${convKey}`));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeStoredPeakTokens(convKey: string | null, tokens: number) {
  if (!convKey || typeof window === "undefined" || tokens <= 0) return;
  try {
    sessionStorage.setItem(`cortex_ctx_peak_${convKey}`, String(tokens));
  } catch {
    // storage may be unavailable
  }
}

export function ConversationView({ mode, conversation, initialMessages = [], initialNextCursor = null, projectName, navigateOnCreate = true, autoLoad = false, onCreated, assistant = null }: ConversationViewProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useWorkspace();
  const incognito = mode === "incognito";

  const [convId, setConvId] = useState<string | null>(conversation?.id ?? null);
  const [title, setTitle] = useState(conversation?.title ?? "New conversation");
  const [messages, setMessages] = useState<UiMessage[]>(initialMessages);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<StatusEvent | null>(null);
  const [artifact, setArtifact] = useState<ArtifactData | null>(null);
  const [model, setModel] = useState<string | null>(conversation?.model ?? null);
  const [effort, setEffort] = useState<string | null>(conversation?.effort ?? null);
  const [existingImageCount, setExistingImageCount] = useState(() =>
    initialMessages.flatMap((m) => m.attachments ?? []).filter((a) => a.kind === "image").length,
  );
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [recentArtifacts, setRecentArtifacts] = useState<ArtifactSummary[]>([]);
  const [conversationArtifacts, setConversationArtifacts] = useState<ArtifactSummary[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareActive, setShareActive] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [branchesOpen, setBranchesOpen] = useState(false);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; createdAt: string }>>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [peakTokens, setPeakTokens] = useState<number>(() =>
    Math.max(computeContextTokens(initialMessages), readStoredPeakTokens(conversation?.id ?? null)),
  );

  const isModelLocked = !incognito && messages.length > 0;

  const handleSettingsChange = useCallback(
    (settings: { model: string; effort: string }) => {
      setModel((prev) => (!incognito && messages.length > 0 && prev ? prev : settings.model));
      setEffort(settings.effort);
    },
    [incognito, messages.length],
  );

  const composerRef = useRef<ComposerHandle>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const streamingIdRef = useRef<string | null>(null);
  const loadedRef = useRef<string | null>(null);
  const lastArtifactRef = useRef<{ id: string; title: string; type: string; version: number } | null>(null);
  const activeArtifactIdRef = useRef<string | null>(null);
  const deltaBufRef = useRef<{ id: string; delta: string; thinking: string } | null>(null);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    activeArtifactIdRef.current = artifact?.id ?? null;
  }, [artifact?.id]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = messagesRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  const lastContentLength = messages.length > 0 ? (messages[messages.length - 1]?.content?.length ?? 0) : 0;

  useEffect(() => {
    // Don't scroll the empty state out of view on a brand-new chat; follow new
    // messages and streaming tokens once a conversation has started.
    if (messages.length > 0) scrollToBottom(false);
  }, [messages.length, lastContentLength, scrollToBottom]);

  // Image-slot accounting is seeded from the SSR transcript above; no duplicate
  // GET /api/conversations/:id on mount (autoLoad fetches once when needed).

  // Artifact cards live inside the conversation transcript. Newly generated
  // artifacts carry metadata on their assistant message; older conversations
  // are hydrated from the artifact list so every artifact stays reachable.
  useEffect(() => {
    if (!convId || incognito) return;
    let alive = true;
    fetch(`/api/artifacts?conversationId=${encodeURIComponent(convId)}&limit=30`)
      .then((r) => (r.ok ? r.json() : { artifacts: [] }))
      .then((d) => alive && setConversationArtifacts(d.artifacts ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [convId, incognito]);

  // Claude-style recent work on the empty welcome screen.
  useEffect(() => {
    if (messages.length > 0) return;
    let alive = true;
    fetch("/api/artifacts?limit=3")
      .then((r) => (r.ok ? r.json() : { artifacts: [] }))
      .then((d) => alive && setRecentArtifacts(d.artifacts ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [messages.length]);

  // Load an existing conversation when used outside the server-rendered chat page
  // (e.g. the project workspace). The server passes initialMessages on /chat/[id].
  useEffect(() => {
    const id = conversation?.id;
    if (!autoLoad || !id || initialMessages.length > 0 || loadedRef.current === id) return;
    loadedRef.current = id;
    fetch(`/api/conversations/${id}?limit=100`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not load conversation"))))
      .then((d) => {
        const mapped = (d.messages ?? []).map(mapServerMessage) as UiMessage[];
        setMessages(mapped);
        setNextCursor(d.nextCursor ?? null);
        if (d.conversation?.title) setTitle(String(d.conversation.title));
        if (d.conversation?.model) setModel(String(d.conversation.model));
        if (d.conversation?.effort) setEffort(String(d.conversation.effort));
        const loadedTokens = computeContextTokens(mapped);
        setPeakTokens((prev) => {
          const next = Math.max(prev, loadedTokens, readStoredPeakTokens(id));
          writeStoredPeakTokens(id, next);
          return next;
        });
        setExistingImageCount(
          (d.messages ?? []).flatMap((m: { attachments?: Array<{ kind: string }> }) => (m.attachments ?? []).filter((a) => a.kind === "image")).length,
        );
      })
      .catch(() => {
        loadedRef.current = null;
        toast("Could not load this conversation.", "error");
      });
  }, [autoLoad, conversation?.id, initialMessages.length, toast]);

  // Reopen an artifact created by the first message of a new chat. The /chat →
  // /chat/[id] navigation remounts this component, so the artifact id travels
  // through sessionStorage and is restored once the destination conversation
  // is mounted. Expired or mismatched entries are discarded.
  useEffect(() => {
    if (incognito) return;
    const id = conversation?.id;
    if (!id) return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(PENDING_ARTIFACT_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    let pending: { id?: string; conversationId?: string; at?: number } | null = null;
    try {
      pending = JSON.parse(raw) as { id?: string; conversationId?: string; at?: number };
    } catch {
      pending = null;
    }
    if (!pending?.id || pending.conversationId !== id || !pending.at || Date.now() - pending.at > 120_000) {
      try {
        sessionStorage.removeItem(PENDING_ARTIFACT_KEY);
      } catch {
        // storage may be unavailable
      }
      return;
    }

    let cancelled = false;
    fetch(`/api/artifacts/${pending.id}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d.artifact || d.artifact.conversationId !== id) return;
        setArtifact({
          ...d.artifact,
          content: d.artifact.versions?.[0]?.content ?? "",
          versions: d.artifact.versions,
          hasActiveShare: d.hasActiveShare,
        });
        // Keep the handoff briefly: the App Router can mount this page twice
        // around the /chat → /chat/[id] transition. A remount needs the id too.
        window.setTimeout(() => {
          try {
            sessionStorage.removeItem(PENDING_ARTIFACT_KEY);
          } catch {
            // storage may be unavailable
          }
        }, 5000);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [conversation?.id, incognito]);

  const upsertMessage = useCallback((id: string, patch: Partial<UiMessage>) => {
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === id);
      if (idx === -1) return [...prev, { id, role: "assistant", content: "", ...patch } as UiMessage];
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  }, []);

  const flushStreamBuffers = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const buf = deltaBufRef.current;
    if (!buf || (!buf.delta && !buf.thinking)) return;
    deltaBufRef.current = null;
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === buf.id);
      if (idx === -1) return prev;
      const next = [...prev];
      next[idx] = {
        ...next[idx],
        content: buf.delta ? next[idx].content + buf.delta : next[idx].content,
        thinking: buf.thinking ? (next[idx].thinking ?? "") + buf.thinking : next[idx].thinking,
      };
      return next;
    });
  }, []);

  const queueStreamChunk = useCallback(
    (id: string, kind: "delta" | "thinking", text: string) => {
      if (!text) return;
      const cur = deltaBufRef.current;
      if (!cur || cur.id !== id) {
        if (cur) flushStreamBuffers();
        deltaBufRef.current = { id, delta: kind === "delta" ? text : "", thinking: kind === "thinking" ? text : "" };
      } else {
        if (kind === "delta") cur.delta += text;
        else cur.thinking += text;
      }
      if (!flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => {
          flushTimerRef.current = null;
          flushStreamBuffers();
        }, 24);
      }
    },
    [flushStreamBuffers],
  );

  useEffect(() => () => {
    if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
  }, []);

  // Instant 0ms reset when clicking "New chat" while already on /chat
  useEffect(() => {
    if (incognito) return;
    const onNewChat = () => {
      abortRef.current?.abort();
      abortRef.current = null;
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      deltaBufRef.current = null;
      streamingIdRef.current = null;
      loadedRef.current = null;
      lastArtifactRef.current = null;
      setBusy(false);
      setStatus(null);
      setConvId(null);
      setTitle("New conversation");
      setMessages([]);
      setArtifact(null);
      setConversationArtifacts([]);
      setNextCursor(null);
      setExistingImageCount(0);
      setPeakTokens(0);
      setModel(null);
      setEffort(null);
      composerRef.current?.clear();
      composerRef.current?.focus();
    };
    window.addEventListener("cortex:new-chat", onNewChat);
    return () => window.removeEventListener("cortex:new-chat", onNewChat);
  }, [incognito]);

  // ---------- SSE reader ----------
  const streamChat = useCallback(
    async (url: string, body: Record<string, unknown>, signal: AbortSignal, assistantId: string) => {
      streamingIdRef.current = assistantId;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      let sawError = false;
      let sawDone = false;

      const handleEvent = (payload: string) => {
        if (payload === "[DONE]") {
          done = true;
          return;
        }
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(payload);
        } catch {
          return;
        }
        const type = ev.type as string;
        if (type === "start") {
          setStatus(null);
          // A continue reuses an existing assistant message; clear the previous
          // stop/truncation state before new tokens arrive.
          upsertMessage(assistantId, { stopped: false, truncated: false, error: null });
        } else if (type === "status") {
          setStatus({ stage: ev.stage as string, label: ev.label as string, detail: ev.detail as string | undefined });
        } else if (type === "delta") {
          setStatus(null);
          queueStreamChunk(assistantId, "delta", String(ev.text ?? ""));
        } else if (type === "thinking") {
          setStatus(null);
          queueStreamChunk(assistantId, "thinking", String(ev.text ?? ""));
        } else if (type === "thought_done") {
          const sec = typeof ev.seconds === "number" ? ev.seconds : undefined;
          if (sec) upsertMessage(assistantId, { thoughtSeconds: sec });
        } else if (type === "step") {
          const st = ev.step as { kind: string; label: string; detail?: string } | undefined;
          if (st) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, steps: [...(m.steps ?? []), st] }
                  : m,
              ),
            );
          }
        } else if (type === "sources") {
          upsertMessage(assistantId, { sources: ev.sources as UiSource[] });
        } else if (type === "codeRun") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, meta: { ...(m.meta ?? {}), codeRun: ev.run as Record<string, unknown> } }
                : m,
            ),
          );
        } else if (type === "meta") {
          const meta = (ev.meta as Record<string, unknown>) ?? {};
          upsertMessage(assistantId, { meta });
          if (meta.thinking) upsertMessage(assistantId, { thinking: String(meta.thinking) });
        } else if (type === "artifacts_ready") {
          flushStreamBuffers();
          const readyList = Array.isArray(ev.artifacts)
            ? (ev.artifacts as Array<{ id: string; title: string; type: string; version: number }>)
            : ev.artifact
              ? [ev.artifact as { id: string; title: string; type: string; version: number }]
              : [];
          if (readyList.length > 0) {
            const primary = readyList[0];
            lastArtifactRef.current = primary;
            upsertMessage(assistantId, { artifact: primary, artifacts: readyList });
            setConversationArtifacts((prev) => {
              const added = readyList
                .filter((info) => !prev.some((a) => a.id === info.id))
                .map((info) => ({ ...info, currentVersion: info.version, updatedAt: new Date().toISOString() }));
              return added.length > 0 ? [...added, ...prev] : prev;
            });
            fetch(`/api/artifacts/${primary.id}`)
              .then((r) => r.json())
              .then((d) => {
                if (d.artifact) {
                  setArtifact({
                    ...d.artifact,
                    content: d.artifact.versions?.[0]?.content ?? "",
                    versions: d.artifact.versions,
                    hasActiveShare: d.hasActiveShare,
                  });
                  toast(
                    readyList.length > 1
                      ? `${readyList.length} artifacts created`
                      : `Artifact: ${primary.title}`,
                    "success",
                  );
                }
              })
              .catch(() => {});
          }
        } else if (type === "error") {
          flushStreamBuffers();
          sawError = true;
          toast(String(ev.message ?? "Generation failed"), "error");
          upsertMessage(assistantId, { error: String(ev.message ?? "Generation failed") });
        } else if (type === "memory") {
          const memories = Array.isArray(ev.memories)
            ? (ev.memories as unknown[]).filter((m): m is string => typeof m === "string")
            : [];
          if (memories.length > 0) {
            const label = memories.length === 1 ? `Saved to memory: ${memories[0]}` : `Saved ${memories.length} memories`;
            toast(label.length > 150 ? `${label.slice(0, 147)}…` : label, "success");
            window.dispatchEvent(new Event("cortex:memories-updated"));
          }
        } else if (type === "done") {
          flushStreamBuffers();
          sawDone = true;
          if (ev.title) setTitle(String(ev.title));
          if (ev.codeRun) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, meta: { ...(m.meta ?? {}), codeRun: ev.codeRun as Record<string, unknown> } }
                  : m,
              ),
            );
          }
          if (ev.stopped !== undefined) upsertMessage(assistantId, { stopped: Boolean(ev.stopped) });
          upsertMessage(assistantId, {
            truncated: Boolean(ev.truncated),
            ...(typeof ev.thoughtSeconds === "number" ? { thoughtSeconds: ev.thoughtSeconds } : {}),
            ...(Array.isArray(ev.steps) ? { steps: ev.steps as Array<{ kind: string; label: string; detail?: string }> } : {}),
          });
          if (Array.isArray(ev.knowledge) && ev.knowledge.length > 0) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, meta: { ...(m.meta ?? {}), knowledge: ev.knowledge } }
                  : m,
              ),
            );
          }
          const doneArtifacts = Array.isArray(ev.artifacts)
            ? (ev.artifacts as Array<{ id: string; title: string; type: string; version: number }>)
            : ev.artifact
              ? [ev.artifact as { id: string; title: string; type: string; version: number }]
              : [];
          if (doneArtifacts.length > 0) {
            const primary = doneArtifacts[0];
            const changedId = lastArtifactRef.current?.id !== primary.id;
            const refreshedSame = Boolean(ev.continued) || activeArtifactIdRef.current === primary.id;
            if (changedId || refreshedSame) {
              lastArtifactRef.current = primary;
              upsertMessage(assistantId, { artifact: primary, artifacts: doneArtifacts });
              setConversationArtifacts((prev) => {
                const merged = new Map(prev.map((a) => [a.id, a]));
                for (const info of doneArtifacts) {
                  merged.set(info.id, { ...info, currentVersion: info.version, updatedAt: new Date().toISOString() });
                }
                return Array.from(merged.values());
              });
              fetch(`/api/artifacts/${primary.id}`)
                .then((r) => r.json())
                .then((d) => {
                  if (d.artifact) {
                    setArtifact({
                      ...d.artifact,
                      content: d.artifact.versions?.[0]?.content ?? "",
                      versions: d.artifact.versions,
                      hasActiveShare: d.hasActiveShare,
                    });
                    if (changedId) {
                      toast(
                        doneArtifacts.length > 1
                          ? `${doneArtifacts.length} artifacts created`
                          : `Artifact created: ${primary.title}`,
                        "success",
                      );
                    }
                  }
                })
                .catch(() => {});
            }
          }
        }
      };

      const handleFrame = (frame: string) => {
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
        }
      };
      try {
        for (;;) {
          const { done: rdDone, value } = await reader.read();
          if (rdDone) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.search(/\r?\n\r?\n/)) !== -1) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + buffer.slice(idx).match(/^\r?\n\r?\n/)![0].length);
            handleFrame(frame);
          }
          if (signal.aborted) {
            reader.cancel().catch(() => {});
            break;
          }
          if (done) {
            reader.cancel().catch(() => {});
            break;
          }
        }
        // Providers may close the stream without a trailing blank line; flush
        // the last frame so a final done/artifacts event is never lost.
        buffer += decoder.decode();
        if (buffer.trim()) handleFrame(buffer);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) throw e;
      } finally {
        flushStreamBuffers();
        streamingIdRef.current = null;
      }
      if (!sawDone && !sawError && !signal.aborted) {
        upsertMessage(assistantId, {
          stopped: true,
          truncated: true,
          error: "Stream disconnected before completion — press Continue or Retry.",
        });
      }
      return { sawError, sawDone };
    },
    [flushStreamBuffers, queueStreamChunk, toast, upsertMessage]
  );

  // ---------- send ----------
  const handleSend = useCallback(
    async (payload: ComposerSendPayload, opts?: { reviseMessageId?: string; regenerate?: boolean }) => {
      if (busy) return;
      setBusy(true);
      // Keep later edit/regenerate turns on the model and effort the user just used.
      setModel(payload.model ?? model);
      setEffort(payload.effort ?? effort);
      setStatus({ stage: "thinking", label: "Starting…" });
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        let targetConvId = convId;
        let createdNew = false;

        if (mode === "incognito") {
          // ephemeral — no persistence. Editing/regenerating truncates the
          // local transcript instead of appending a duplicate exchange.
          let baseMessages = messages;
          if (opts?.reviseMessageId) {
            const idx = messages.findIndex((m) => m.id === opts.reviseMessageId);
            if (idx >= 0) baseMessages = messages.slice(0, idx);
          } else if (opts?.regenerate) {
            if (baseMessages[baseMessages.length - 1]?.role === "assistant") baseMessages = baseMessages.slice(0, -1);
          }
          let historyMessages = baseMessages;
          if (opts?.regenerate && historyMessages[historyMessages.length - 1]?.role === "user") {
            historyMessages = historyMessages.slice(0, -1);
          }
          const assistantId = `inc-${Date.now()}`;
          const userMsg: UiMessage = {
            id: `inc-u-${Date.now()}`,
            role: "user",
            content: payload.content,
            attachments: payload.imagesData?.map((i) => ({ id: i.id, fileName: i.name, kind: "image", mimeType: i.mimeType, size: 0, status: "ready" })),
          };
          setMessages([...baseMessages, userMsg, { id: assistantId, role: "assistant", content: "" }]);
          const { sawError } = await streamChat(
            "/api/incognito/chat",
            {
              content: payload.content,
              history: historyMessages.filter((m) => m.content).map((m) => ({ role: m.role, content: m.content })),
              images: payload.imagesData ?? [],
              webSearch: payload.webSearch,
              research: payload.research,
              codeInterpreter: payload.codeInterpreter,
              effort: payload.effort,
              model: payload.model,
            },
            controller.signal,
            assistantId,
          );
          if (!sawError) composerRef.current?.clear();
        } else {
          // create the conversation on first send
          if (!targetConvId) {
            const res = await fetch("/api/conversations", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ projectId: conversation?.projectId ?? undefined, model: payload.model, effort: payload.effort, assistantId: assistant?.id }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error ?? "Could not create conversation");
            const newId = String(data.conversation.id);
            targetConvId = newId;
            createdNew = true;
            setConvId(newId);
          }

          // upload/collect attachments (only from composer for fresh sends; preserve existing ids on edit/regenerate)
          const isEditOrRegen = Boolean(opts?.reviseMessageId || opts?.regenerate);
          const prepared = isEditOrRegen ? undefined : await composerRef.current?.prepareSend(targetConvId);
          if (prepared?.failedCount) {
            toast(`${prepared.failedCount} attachment(s) failed to upload and were skipped.`, "error");
          }
          const combinedAttachmentIds = Array.from(
            new Set([...(payload.attachmentIds ?? []), ...(prepared?.attachmentIds ?? [])]),
          );

          if (opts?.reviseMessageId) {
            setMessages((prev) => {
              const idx = prev.findIndex((m) => m.id === opts.reviseMessageId);
              if (idx === -1) return prev;
              const revised = {
                ...prev[idx],
                content: payload.content,
                ...(prepared?.attachmentsMeta?.length ? { attachments: prepared.attachmentsMeta } : {}),
              };
              return [...prev.slice(0, idx), revised];
            });
          } else if (!opts?.regenerate) {
            const userMsg: UiMessage = {
              id: `tmp-u-${Date.now()}`,
              role: "user",
              content: payload.content,
              attachments: prepared?.attachmentsMeta?.length ? prepared.attachmentsMeta : undefined,
            };
            setMessages((prev) => [...prev, userMsg]);
          } else {
            // drop the trailing assistant message; server recreates it
            setMessages((prev) => (prev[prev.length - 1]?.role === "assistant" ? prev.slice(0, -1) : prev));
          }

          const assistantId = `tmp-a-${Date.now()}`;
          setMessages((prev) => [...prev, { id: assistantId, role: "assistant", content: "" }]);

          const { sawError, sawDone } = await streamChat(
            `/api/conversations/${targetConvId}/messages`,
            {
              content: payload.content,
              attachmentIds: combinedAttachmentIds,
              webSearch: payload.webSearch,
              research: payload.research,
              codeInterpreter: payload.codeInterpreter,
              connectorIds: payload.connectorIds,
              effort: payload.effort,
              model: payload.model,
              reviseMessageId: opts?.reviseMessageId,
              regenerate: opts?.regenerate,
            },
            controller.signal,
            assistantId,
          );

          // replace temp ids with real persisted state (preserving streamed text if stream ended abruptly)
          if (targetConvId) {
            if (createdNew && navigateOnCreate && lastArtifactRef.current) {
              // Preserve the freshly created artifact across the route remount.
              try {
                sessionStorage.setItem(
                  PENDING_ARTIFACT_KEY,
                  JSON.stringify({ ...lastArtifactRef.current, conversationId: targetConvId, at: Date.now() }),
                );
              } catch {
                // storage may be unavailable
              }
            }
            let streamedSnapshot: UiMessage | undefined;
            setMessages((prev) => {
              streamedSnapshot = prev.find((m) => m.id === assistantId);
              return prev;
            });
            const convRes = await fetch(`/api/conversations/${targetConvId}?limit=100`);
            if (convRes.ok) {
              const d = await convRes.json();
              const serverMsgs = (d.messages ?? []).map(mapServerMessage) as UiMessage[];
              if (d.conversation?.model) setModel(String(d.conversation.model));
              if (!sawDone && !controller.signal.aborted && streamedSnapshot) {
                const lastServer = serverMsgs[serverMsgs.length - 1];
                if (lastServer && lastServer.role === "assistant" && (!lastServer.content || lastServer.content.length < streamedSnapshot.content.length || /<cortex[-_]artifact\b[^>]*>/i.test(lastServer.content)) && !lastServer.error) {
                  serverMsgs[serverMsgs.length - 1] = {
                    ...lastServer,
                    content: lastServer.content && lastServer.content.length >= streamedSnapshot.content.length ? lastServer.content : streamedSnapshot.content,
                    thinking: streamedSnapshot.thinking || lastServer.thinking,
                    stopped: true,
                    truncated: true,
                    error: streamedSnapshot.error ?? "Response interrupted before finishing — press Continue or Retry.",
                  };
                }
              }
              const convKey = targetConvId;
              const serverTok = computeContextTokens(serverMsgs);
              const cachedTok = readStoredPeakTokens(convKey);
              setPeakTokens((prev) => {
                const next = Math.max(prev, serverTok, cachedTok);
                writeStoredPeakTokens(convKey, next);
                return next;
              });
              setMessages(serverMsgs);
              setNextCursor(d.nextCursor ?? null);
              setExistingImageCount((d.messages ?? []).flatMap((m: { attachments?: Array<{ kind: string }> }) => (m.attachments ?? []).filter((a: { kind: string }) => a.kind === "image")).length);
              fetch(`/api/artifacts?conversationId=${encodeURIComponent(targetConvId)}&limit=30`)
                .then((r) => (r.ok ? r.json() : null))
                .then((ad) => {
                  if (ad?.artifacts) setConversationArtifacts(ad.artifacts);
                })
                .catch(() => {});
            } else if (sawError) {
              // leave streamed content visible
            }
            if (!sawError && !isEditOrRegen) composerRef.current?.clear();
            window.dispatchEvent(new Event("cortex:conversations-updated"));
          }

          // Only change route after the stream and the persisted messages are
          // in place. Refreshing during streaming resets the local conversation
          // view and can leave the new chat showing an empty state.
          if (createdNew) {
            if (navigateOnCreate) router.replace(`/chat/${targetConvId}`);
            else onCreated?.(targetConvId);
          }
        }
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          toast(e instanceof Error ? e.message : "Send failed", "error");
        } else {
          // user pressed stop — finalize local state
          setMessages((prev) => prev.map((m) => (m.id === streamingIdRef.current ? { ...m, stopped: true } : m)));
        }
      } finally {
        setBusy(false);
        setStatus(null);
        abortRef.current = null;
      }
    },
    [busy, convId, mode, conversation?.projectId, assistant?.id, messages, streamChat, toast, router, navigateOnCreate, onCreated, model, effort]
  );

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setStatus(null);
  }, []);

  // Resume a truncated answer. The server appends to the same assistant message
  // and reuses the original model/effort, so the transcript stays seamless.
  const handleContinue = useCallback(
    async (messageId: string) => {
      if (busy || incognito || !convId) return;
      if (!messages.some((m) => m.id === messageId)) return;
      setBusy(true);
      setStatus({ stage: "thinking", label: "Continuing…" });
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const { sawError } = await streamChat(
          `/api/conversations/${convId}/messages`,
          { content: "", continueMessageId: messageId },
          controller.signal,
          messageId,
        );
        if (controller.signal.aborted) {
          upsertMessage(messageId, { stopped: true, truncated: false });
        } else if (!sawError) {
          // Sync the authoritative final content (including artifact metadata).
          const [res, artRes] = await Promise.all([
            fetch(`/api/conversations/${convId}?limit=100`),
            fetch(`/api/artifacts?conversationId=${encodeURIComponent(convId)}&limit=30`),
          ]);
          if (artRes.ok) {
            const ad = await artRes.json().catch(() => null);
            if (ad?.artifacts) setConversationArtifacts(ad.artifacts);
          }
          if (res.ok) {
            const data = await res.json();
            const persisted = (data.messages ?? []).find((m: { id?: string }) => m.id === messageId);
            if (persisted) {
              const mapped = mapServerMessage(persisted);
              setMessages((prev) => prev.map((m) => (m.id === messageId ? mapped : m)));
              const updatedId = mapped.artifacts?.[0]?.id ?? mapped.artifact?.id;
              if (updatedId && activeArtifactIdRef.current === updatedId) {
                fetch(`/api/artifacts/${updatedId}`)
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d) => {
                    if (d?.artifact) {
                      setArtifact({
                        ...d.artifact,
                        content: d.artifact.versions?.[0]?.content ?? "",
                        versions: d.artifact.versions,
                        hasActiveShare: d.hasActiveShare,
                      });
                    }
                  })
                  .catch(() => {});
              }
            }
          }
        }
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          toast(e instanceof Error ? e.message : "Continue failed", "error");
        }
      } finally {
        setBusy(false);
        setStatus(null);
        abortRef.current = null;
      }
    },
    [busy, convId, incognito, messages, streamChat, toast, upsertMessage],
  );

  // ---------- answer versions & branches ----------
  const handleSwitchVersion = useCallback(
    async (messageId: string, version: number) => {
      if (incognito) return;
      try {
        const res = await fetch(`/api/messages/${messageId}/version`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not switch version");
        let meta: Record<string, unknown> | null = null;
        try {
          meta = data.message.meta ? JSON.parse(data.message.meta) : null;
        } catch {
          meta = null;
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  content: String(data.message.content ?? ""),
                  thinking: data.message.thinking ?? null,
                  model: data.message.model ?? m.model,
                  stopped: typeof data.message.stopped === "boolean" ? data.message.stopped : m.stopped,
                  truncated: Boolean(meta?.truncated),
                  sources: Array.isArray(data.message.sources) ? (data.message.sources as UiSource[]) : m.sources,
                  artifact: (meta?.artifact as UiArtifact | undefined) ?? null,
                  artifacts: Array.isArray(meta?.artifacts) ? (meta.artifacts as UiArtifact[]) : undefined,
                  meta: meta ?? m.meta,
                }
              : m,
          ),
        );
        toast(`Showing answer v${version + 1}`, "success");
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not switch version", "error");
      }
    },
    [incognito, toast],
  );

  const handleBranch = useCallback(
    async (messageId: string) => {
      if (incognito || !convId) return;
      try {
        const res = await fetch(`/api/conversations/${convId}/branches`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not create branch");
        toast("Conversation branched", "success");
        window.dispatchEvent(new Event("cortex:conversations-updated"));
        router.push(`/chat/${data.conversationId}`);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not create branch", "error");
      }
    },
    [convId, incognito, router, toast],
  );

  const loadOlder = useCallback(async () => {
    if (!convId || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const el = messagesRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const res = await fetch(`/api/conversations/${convId}?limit=50&cursor=${encodeURIComponent(nextCursor)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not load earlier messages");
      const older = (data.messages ?? []).map(mapServerMessage);
      setMessages((prev) => [...older, ...prev]);
      setNextCursor(data.nextCursor ?? null);
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight;
      });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load earlier messages", "error");
    } finally {
      setLoadingOlder(false);
    }
  }, [convId, nextCursor, loadingOlder, toast]);

  const toggleShareMenu = useCallback(async () => {
    const next = !shareOpen;
    setShareOpen(next);
    setExportOpen(false);
    setBranchesOpen(false);
    if (next && convId) {
      setShareLoading(true);
      try {
        const res = await fetch(`/api/conversations/${convId}/share`);
        if (res.ok) {
          const d = await res.json();
          setShareActive(Boolean(d.active));
        }
      } finally {
        setShareLoading(false);
      }
    }
  }, [shareOpen, convId]);

  const createConversationShare = useCallback(async () => {
    if (!convId) return;
    setShareLoading(true);
    try {
      const res = await fetch(`/api/conversations/${convId}/share`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Share failed");
      setShareUrl(data.shareUrl);
      setShareActive(true);
      navigator.clipboard?.writeText(data.shareUrl).catch(() => {});
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
      toast("Conversation share link created and copied", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Share failed", "error");
    } finally {
      setShareLoading(false);
    }
  }, [convId, toast]);

  const revokeConversationShare = useCallback(async () => {
    if (!convId) return;
    setShareLoading(true);
    try {
      const res = await fetch(`/api/conversations/${convId}/share`, { method: "DELETE" });
      if (!res.ok) throw new Error("Revoke failed");
      setShareActive(false);
      setShareUrl(null);
      toast("Conversation share link revoked", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Revoke failed", "error");
    } finally {
      setShareLoading(false);
    }
  }, [convId, toast]);

  const toggleBranchesMenu = useCallback(async () => {
    const next = !branchesOpen;
    setBranchesOpen(next);
    setShareOpen(false);
    setExportOpen(false);
    if (next && convId) {
      setBranchesLoading(true);
      try {
        const res = await fetch(`/api/conversations/${convId}/branches`);
        if (res.ok) {
          const d = await res.json();
          setBranches(d.branches ?? []);
        }
      } finally {
        setBranchesLoading(false);
      }
    }
  }, [branchesOpen, convId]);

  const downloadConversation = useCallback(
    async (format: "md" | "pdf" | "docx") => {
      if (!convId) return;
      setExportOpen(false);
      try {
        const res = await fetch(`/api/conversations/${convId}/export?format=${format}`);
        if (!res.ok) throw new Error("Export failed");
        const blob = await res.blob();
        const dispo = res.headers.get("Content-Disposition") ?? "";
        const match = dispo.match(/filename="([^"]+)"/);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = match?.[1] ?? `conversation.${format}`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast(`Exported as ${format.toUpperCase()}`, "success");
      } catch (e) {
        toast(e instanceof Error ? e.message : "Export failed", "error");
      }
    },
    [convId, toast],
  );

  const openArtifactById = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/artifacts/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not open artifact");
      setArtifact({
        ...data.artifact,
        content: data.artifact.versions?.[0]?.content ?? "",
        versions: data.artifact.versions,
        hasActiveShare: data.hasActiveShare,
      });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not open artifact", "error");
    }
  }, [toast]);

  const handleEdit = useCallback(
    (messageId: string, content: string) => {
      const target = messages.find((m) => m.id === messageId);
      const settings = composerRef.current?.getSettings();
      handleSend(
        {
          content,
          attachmentIds: target?.attachments?.map((a) => a.id) ?? [],
          webSearch: settings?.webSearch ?? false,
          research: settings?.research ?? false,
          codeInterpreter: settings?.codeInterpreter ?? false,
          connectorIds: settings?.connectorIds,
          effort: settings?.effort ?? effort ?? "medium",
          model: settings?.model ?? model ?? undefined,
        },
        { reviseMessageId: messageId },
      );
    },
    [handleSend, effort, model, messages]
  );

  const handleRegenerate = useCallback(() => {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    const settings = composerRef.current?.getSettings();
    handleSend(
      {
        content: lastUser.content,
        attachmentIds: lastUser.attachments?.map((a) => a.id) ?? [],
        webSearch: settings?.webSearch ?? false,
        research: settings?.research ?? false,
        codeInterpreter: settings?.codeInterpreter ?? false,
        connectorIds: settings?.connectorIds,
        effort: settings?.effort ?? effort ?? "medium",
        model: settings?.model ?? model ?? undefined,
      },
      { regenerate: true },
    );
  }, [messages, handleSend, effort, model]);

  const shownArtifacts = messages.flatMap((m) => [
    ...(m.artifact ? [m.artifact] : []),
    ...(m.artifacts ?? []),
    ...((m.meta as { artifact?: { id?: string; title?: string; type?: string } } | null | undefined)?.artifact
      ? [(m.meta as { artifact: { id?: string; title?: string; type?: string } }).artifact]
      : []),
    ...((m.meta as { artifacts?: Array<{ id?: string; title?: string; type?: string }> } | null | undefined)?.artifacts ?? []),
  ]);
  const shownArtifactIds = new Set(shownArtifacts.map((a) => a.id).filter(Boolean));
  const shownArtifactKeys = new Set(
    shownArtifacts
      .filter((a) => a.title && a.type)
      .map((a) => `${String(a.type).toLowerCase()}:${String(a.title).trim().replace(/\s+/g, " ").toLowerCase()}`),
  );
  const orphanArtifacts = conversationArtifacts.filter((a) => {
    if (shownArtifactIds.has(a.id)) return false;
    const key = `${a.type.toLowerCase()}:${a.title.trim().replace(/\s+/g, " ").toLowerCase()}`;
    return !shownArtifactKeys.has(key);
  });
  const disclaimer = "CORTEX is an AI and can make mistakes.";

  // Monotonic context usage across turns & reloads: always pinned to the
  // conversation's locked model and tracks the peak of reported provider
  // tokens or character estimate so the percentage never drops backward.
  const firstAssistantModel = messages.find((m) => m.role === "assistant" && m.model)?.model ?? null;
  const pinnedContextModel = isModelLocked ? (conversation?.model || firstAssistantModel || model) : model;
  const contextTokens = Math.max(peakTokens, computeContextTokens(messages));
  const contextWindow = getModel(pinnedContextModel === AUTO_MODEL ? null : pinnedContextModel).contextWindow;
  const contextPct = contextTokens > 0 ? Math.min(100, Math.max(1, Math.round((contextTokens / contextWindow) * 100))) : 0;

  return (
    <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
      <div className={`flex-1 min-w-0 min-h-0 flex flex-col overflow-x-hidden ${incognito ? "incognito-surface" : ""}`}>
        {/* header */}
        <div
          className={`h-11 sm:h-12 shrink-0 items-center gap-2 px-3 sm:px-5 ${
            incognito
              ? "incognito-banner border-b flex"
              : messages.length > 0 || projectName || assistant || artifact
                ? "flex border-b lg:border-b-0"
                : "hidden lg:flex"
          }`}
          style={{ borderColor: "var(--border)" }}
        >
          {incognito && <Ghost size={15} className="shrink-0" />}
          <div className="flex-1 min-w-0 flex items-center gap-2">
            <span className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>
              {incognito ? "Incognito" : title}
            </span>
            {projectName && (
              <span className="chip shrink-0 hidden sm:inline-flex">
                <FolderKanban size={11} /> {projectName}
              </span>
            )}
            {assistant && (
              <span className="chip shrink-0 hidden sm:inline-flex" title={`Assistant: ${assistant.name}`}>
                <span aria-hidden>{assistant.emoji}</span> {assistant.name}
              </span>
            )}
            {!incognito && messages.length > 0 && (
              <span
                className="chip shrink-0 hidden md:inline-flex"
                style={contextPct >= 80 ? { color: "var(--warning)" } : undefined}
                title={`Approx. ${contextTokens.toLocaleString()} of ${contextWindow.toLocaleString()} context tokens used`}
              >
                <Gauge size={11} /> {contextPct}%
              </span>
            )}
            {incognito && (
              <span className="chip shrink-0 hidden sm:inline-flex" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
                Not saved
              </span>
            )}
          </div>
          {artifact && (
            <button onClick={() => setArtifact(null)} className="btn btn-ghost text-xs shrink-0" aria-label="Hide artifact panel">
              <PanelLeftClose size={14} /> <span className="hidden sm:inline">Hide artifact</span>
            </button>
          )}
          {!incognito && convId && messages.length > 0 && (
            <div className="flex items-center gap-1.5 relative shrink-0">
              {/* Branches */}
              <div className="relative">
                <button
                  type="button"
                  onClick={toggleBranchesMenu}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--surface-2)]"
                  style={{ borderColor: "var(--border)", color: "var(--text-2)" }}
                  title="Conversation branches"
                >
                  <GitBranch size={13} />
                  <span className="hidden xl:inline">Branches</span>
                </button>
                {branchesOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onMouseDown={() => setBranchesOpen(false)} />
                    <div className="absolute right-0 top-10 z-50 card w-72 p-3 shadow-md space-y-2" style={{ background: "var(--surface)" }}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium" style={{ color: "var(--text)" }}>Branches &amp; forks</span>
                        <button type="button" onClick={() => setBranchesOpen(false)} className="btn-ghost p-1 rounded"><X size={12} /></button>
                      </div>
                      <button
                        type="button"
                        onClick={() => { setBranchesOpen(false); void handleBranch(messages[messages.length - 1].id); }}
                        className="btn btn-secondary text-xs w-full justify-center"
                      >
                        <GitBranch size={12} /> Fork entire conversation
                      </button>
                      {branchesLoading ? (
                        <div className="text-xs py-2 text-center" style={{ color: "var(--text-3)" }}>Loading…</div>
                      ) : branches.length === 0 ? (
                        <div className="text-xs py-2" style={{ color: "var(--text-3)" }}>No branches saved yet.</div>
                      ) : (
                        <div className="max-h-48 overflow-y-auto divide-y" style={{ borderColor: "var(--border)" }}>
                          {branches.map((b) => (
                            <div key={b.id} className="py-1.5 text-xs">
                              <div className="truncate font-medium" style={{ color: "var(--text)" }}>{b.name}</div>
                              <div className="text-[10px]" style={{ color: "var(--text-3)" }}>{new Date(b.createdAt).toLocaleString()}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Export */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setExportOpen((v) => !v); setShareOpen(false); setBranchesOpen(false); }}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--surface-2)]"
                  style={{ borderColor: "var(--border)", color: "var(--text-2)" }}
                  title="Export conversation"
                >
                  <Download size={13} />
                  <span className="hidden xl:inline">Export</span>
                </button>
                {exportOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onMouseDown={() => setExportOpen(false)} />
                    <div className="absolute right-0 top-10 z-50 card w-44 py-1 shadow-md" style={{ background: "var(--surface)" }}>
                      {[
                        { id: "pdf" as const, label: "Export as PDF" },
                        { id: "docx" as const, label: "Export as Word (.docx)" },
                        { id: "md" as const, label: "Export as Markdown" },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => downloadConversation(opt.id)}
                          className="block w-full text-left px-3 py-2 text-xs hover:bg-[var(--surface-2)]"
                          style={{ color: "var(--text)" }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* Share */}
              <div className="relative">
                <button
                  type="button"
                  onClick={toggleShareMenu}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--surface-2)]"
                  style={{ borderColor: shareActive ? "var(--accent)" : "var(--border)", color: shareActive ? "var(--accent)" : "var(--text-2)" }}
                  title="Share conversation link"
                >
                  <Share2 size={13} />
                  <span className="hidden xl:inline">Share</span>
                </button>
                {shareOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onMouseDown={() => setShareOpen(false)} />
                    <div className="absolute right-0 top-10 z-50 card w-72 p-3.5 shadow-md space-y-2.5" style={{ background: "var(--surface)" }}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium" style={{ color: "var(--text)" }}>Share read-only link</span>
                        <button type="button" onClick={() => setShareOpen(false)} className="btn-ghost p-1 rounded"><X size={12} /></button>
                      </div>
                      <p className="text-[11px]" style={{ color: "var(--text-3)" }}>
                        {shareActive && !shareUrl
                          ? "An unlisted share link is already active. Create a new link to copy one, or revoke access."
                          : "Anyone with the link can view this conversation without signing in."}
                      </p>
                      {shareUrl && (
                        <div className="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px]" style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}>
                          <span className="truncate flex-1" style={{ color: "var(--text)" }}>{shareUrl}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(shareUrl).catch(() => {});
                              setCopiedShare(true);
                              setTimeout(() => setCopiedShare(false), 1800);
                            }}
                            className="btn-ghost p-1 rounded"
                            aria-label="Copy link"
                          >
                            {copiedShare ? <Check size={12} style={{ color: "var(--ok)" }} /> : <Copy size={12} />}
                          </button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={createConversationShare}
                          disabled={shareLoading}
                          className="btn btn-primary text-xs flex-1 justify-center"
                        >
                          {shareLoading ? <Loader2 size={12} className="animate-spin" /> : <Share2 size={12} />}
                          {shareActive ? "Create new link" : "Create link"}
                        </button>
                        {shareActive && (
                          <button
                            type="button"
                            onClick={revokeConversationShare}
                            disabled={shareLoading}
                            className="btn btn-danger text-xs"
                            title="Revoke active links"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          <Link
            href={incognito ? "/chat" : "/incognito"}
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--surface-2)] shrink-0"
            style={{ borderColor: "var(--border)", color: "var(--text-2)" }}
            title={incognito ? "Exit incognito" : "Start an incognito chat"}
            aria-label={incognito ? "Exit incognito" : "Start an incognito chat"}
          >
            <Ghost size={14} />
            <span className="hidden sm:inline">{incognito ? "Exit incognito" : "Incognito"}</span>
          </Link>
        </div>

        {messages.length === 0 ? (
          /* ---------- Claude-style minimal welcome screen ---------- */
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="max-w-[720px] mx-auto px-4 sm:px-6 min-h-full flex flex-col justify-center py-8 sm:py-12">
              <div className="text-center mb-6 sm:mb-7">
                <div className="inline-flex items-center justify-center gap-3.5 max-w-full flex-wrap">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/cortex-logo-sm.png"
                    alt="CORTEX 5+"
                    width={40}
                    height={40}
                    className="welcome-mark w-9 h-9 sm:w-10 sm:h-10 rounded-xl shrink-0"
                  />
                  <h1 className="font-display text-[28px] sm:text-[36px] leading-[1.12] break-words" style={{ color: "var(--text)" }}>
                    {incognito ? (
                      "Private session"
                    ) : assistant ? (
                      assistant.name
                    ) : (
                      <span suppressHydrationWarning>
                        {greetingPrefix()}, {user.name}
                      </span>
                    )}
                  </h1>
                </div>
                {(incognito || assistant) && (
                  <p className="mt-2 text-sm" style={{ color: "var(--text-3)" }}>
                    {incognito ? "What would you like to explore? Nothing here is saved." : "What would you like to think through today?"}
                  </p>
                )}
              </div>

              <div className="w-full max-w-[680px] mx-auto">
                <Composer
                  ref={composerRef}
                  mode={mode}
                  busy={busy}
                  onStop={handleStop}
                  onSend={(p) => handleSend(p)}
                  onSettingsChange={handleSettingsChange}
                  existingImageCount={existingImageCount}
                  conversationId={convId}
                  defaultModel={model ?? conversation?.model ?? (assistant ? (assistant.model ?? AUTO_MODEL) : undefined)}
                  defaultEffort={effort ?? conversation?.effort ?? assistant?.effort ?? undefined}
                  defaultWebSearch={assistant?.webSearch ?? false}
                  modelLocked={isModelLocked}
                  autoFocus
                  placeholder={incognito ? "Ask privately — nothing is saved…" : assistant ? `Ask ${assistant.name} anything…` : "How can I help you today?"}
                />
                {incognito ? (
                  <p className="text-[11px] mt-2.5 text-center max-w-xl mx-auto" style={{ color: "var(--text-3)" }}>
                    Incognito messages vanish when you close this session. Provider processing follows the provider&apos;s privacy policy.
                  </p>
                ) : (
                  <p className="text-[11px] mt-2.5 text-center opacity-75" style={{ color: "var(--text-3)" }}>
                    {disclaimer}
                  </p>
                )}
              </div>

              {assistant?.starters && assistant.starters.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2 mt-5 max-w-[680px] mx-auto">
                  {assistant.starters.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => {
                        composerRef.current?.setContent(prompt);
                        composerRef.current?.focus();
                      }}
                      className="inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs transition-colors hover:bg-[var(--surface-2)] max-w-full"
                      style={{ borderColor: "var(--border)", background: "color-mix(in srgb, var(--surface) 55%, transparent)", color: "var(--text-2)" }}
                    >
                      <Sparkles size={13} className="shrink-0" style={{ color: "var(--accent)" }} />
                      <span className="truncate">{prompt}</span>
                    </button>
                  ))}
                </div>
              )}

              {!incognito && recentArtifacts.length > 0 && (
                <div className="w-full max-w-[680px] mx-auto mt-10">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-xs font-medium" style={{ color: "var(--text-3)" }}>Recent artifacts</h2>
                    <Link href="/artifacts" className="inline-flex items-center gap-1 text-xs hover:underline" style={{ color: "var(--text-3)" }}>
                      View all <ChevronRight size={12} />
                    </Link>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {recentArtifacts.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => openArtifactById(a.id)}
                        className="recent-art-card card p-2.5 text-left rounded-xl overflow-hidden"
                        title={`Open ${a.title}`}
                      >
                        <div
                          className="h-16 sm:h-20 rounded-lg mb-2 flex items-center justify-center relative overflow-hidden"
                          style={{ background: "linear-gradient(135deg, var(--accent-soft), var(--surface-2) 70%)" }}
                        >
                          <FileCode2 size={20} style={{ color: "var(--accent)", opacity: 0.85 }} />
                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[8px] capitalize" style={{ background: "var(--surface)", color: "var(--text-3)", border: "1px solid var(--border)" }}>
                            {a.type}
                          </span>
                        </div>
                        <div className="text-[11px] sm:text-xs font-medium truncate" style={{ color: "var(--text)" }}>{a.title}</div>
                        <div className="text-[10px] mt-0.5" style={{ color: "var(--text-3)" }}>
                          {new Date(a.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ---------- conversation ---------- */
          <>
            <div ref={messagesRef} className="flex-1 min-h-0 overflow-y-auto">
              <div className="max-w-[760px] mx-auto px-4 sm:px-6 py-7 sm:py-9">
                <div className="space-y-8">
                  {nextCursor && (
                    <div className="flex justify-center">
                      <button onClick={loadOlder} disabled={loadingOlder} className="btn btn-ghost text-xs">
                        {loadingOlder ? <Loader2 size={13} className="animate-spin" /> : <ChevronUp size={13} />}
                        {loadingOlder ? "Loading…" : "Load earlier messages"}
                      </button>
                    </div>
                  )}
                  {messages.map((m, i) => (
                    <MessageItem
                      key={m.id}
                      message={m}
                      streaming={busy && m.id === streamingIdRef.current}
                      isLastAssistant={i === messages.length - 1 && m.role === "assistant"}
                      onEdit={handleEdit}
                      onRegenerate={i === messages.length - 1 && m.role === "assistant" && !busy ? handleRegenerate : undefined}
                      onOpenArtifact={openArtifactById}
                      onContinue={i === messages.length - 1 && m.role === "assistant" && !busy && !incognito ? handleContinue : undefined}
                      onBranch={!incognito && m.role === "assistant" && !busy ? handleBranch : undefined}
                      onSwitchVersion={!incognito && m.role === "assistant" && !busy ? handleSwitchVersion : undefined}
                      conversationId={convId}
                      onArtifactSaved={(msgId, saved) => {
                        upsertMessage(msgId, { artifact: saved, artifacts: [saved] });
                        setConversationArtifacts((prev) =>
                          prev.some((a) => a.id === saved.id)
                            ? prev
                            : [{ ...saved, currentVersion: saved.version, updatedAt: new Date().toISOString() }, ...prev],
                        );
                      }}
                      onFollowUp={!busy ? (q) => {
                        const s = composerRef.current?.getSettings();
                        void handleSend({
                          content: q,
                          attachmentIds: [],
                          webSearch: false,
                          research: false,
                          codeInterpreter: false,
                          effort: s?.effort ?? effort ?? undefined,
                          model: s?.model ?? model ?? undefined,
                        });
                      } : undefined}
                      ephemeral={incognito}
                    />
                  ))}
                </div>

                {orphanArtifacts.length > 0 && (
                  <div className="mt-5 space-y-2">
                    {orphanArtifacts.map((a) => (
                      <div key={a.id} className="artifact-inline flex items-center gap-3 rounded-2xl border p-3" style={{ borderColor: "var(--border)", background: "var(--surface)" }}>
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                          <FileCode2 size={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>{a.title}</div>
                          <div className="text-[11px] capitalize" style={{ color: "var(--text-3)" }}>{a.type} · v{a.currentVersion}</div>
                        </div>
                        <button onClick={() => openArtifactById(a.id)} className="btn btn-secondary text-xs shrink-0">
                          Open <ArrowUpRight size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {status && (
                  <div className="ml-0 sm:ml-9 mt-4 flex items-center gap-2 text-sm fade-in" style={{ color: "var(--accent)" }} role="status">
                    <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: "var(--accent)", borderTopColor: "transparent" }} />
                    {status.label}
                    {status.detail && <span style={{ color: "var(--text-3)" }}>· {status.detail}</span>}
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0 px-3 sm:px-4 pb-3 pt-2">
              <div className="max-w-[760px] mx-auto">
                <Composer
                  ref={composerRef}
                  mode={mode}
                  busy={busy}
                  onStop={handleStop}
                  onSend={(p) => handleSend(p)}
                  onSettingsChange={handleSettingsChange}
                  existingImageCount={existingImageCount}
                  conversationId={convId}
                  defaultModel={model ?? conversation?.model ?? (assistant ? (assistant.model ?? AUTO_MODEL) : undefined)}
                  defaultEffort={effort ?? conversation?.effort ?? assistant?.effort ?? undefined}
                  defaultWebSearch={assistant?.webSearch ?? false}
                  modelLocked={isModelLocked}
                  autoFocus
                  placeholder={incognito ? "Incognito message — nothing is saved…" : assistant ? `Message ${assistant.name}…` : "Reply to CORTEX…"}
                />
                <p className="text-[11px] mt-2 text-center" style={{ color: "var(--text-3)" }}>
                  {disclaimer}
                </p>
                {incognito && (
                  <p className="text-[11px] mt-1 text-center" style={{ color: "var(--text-3)" }}>
                    Nothing in this session is saved to history or memory.
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {artifact && (
        <ArtifactPanel
          artifact={artifact}
          variant="docked"
          onClose={() => setArtifact(null)}
          onUpdated={(a) => setArtifact(a)}
        />
      )}
    </div>
  );
}

function greetingPrefix(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
