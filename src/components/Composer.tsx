"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp, Square, Plus, Globe, Telescope, Mic, X, ChevronRight, ChevronLeft,
  ChevronDown, RefreshCw, FileText, Loader2, Code2, Sparkles, AudioLines, Plug, Paperclip, Check, Lock, Wand2,
} from "lucide-react";
import { MODELS, getModel, AUTO_MODEL } from "@/lib/providers/registry";
import { useToast } from "./Toast";

export const IMAGE_LIMIT_PER_CONVERSATION = 100;

interface PendingAttachment {
  localId: string;
  name: string;
  size: number;
  kind: "image" | "document";
  previewUrl?: string;
  status: "queued" | "uploading" | "done" | "error";
  progress: number;
  serverId?: string;
  error?: string;
  xhr?: XMLHttpRequest;
  base64?: string; // incognito mode payload
  mimeTypeForIncognito?: string;
  file?: File; // kept client-side for (re)upload
}

export interface ComposerSendPayload {
  content: string;
  attachmentIds: string[];
  imagesData?: Array<{ id: string; name: string; mimeType: string; base64: string }>;
  webSearch: boolean;
  research: boolean;
  codeInterpreter?: boolean;
  connectorIds?: string[];
  effort?: string;
  model?: string;
}

interface ActiveConnector {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
}

const SLASH_COMMANDS = [
  { cmd: "/summarize", label: "Summarize", hint: "Key points & action items", template: "Summarize the key points, decisions, and action items clearly with bullets:\n\n" },
  { cmd: "/explain", label: "Explain", hint: "Step-by-step with examples", template: "Explain clearly step by step with concrete examples:\n\n" },
  { cmd: "/code", label: "Write Code", hint: "Clean production implementation", template: "Write clean, production-grade code with brief explanations for:\n\n" },
  { cmd: "/debug", label: "Debug", hint: "Find root cause and exact fix", template: "Diagnose the root cause and provide the exact fix for:\n\n" },
  { cmd: "/table", label: "Compare Table", hint: "Structured pros & cons", template: "Compare the options in a structured Markdown table covering pros, cons, and best use case:\n\n" },
  { cmd: "/slides", label: "Slide Outline", hint: "Markdown presentation deck (PPTX ready)", template: "Create a structured presentation deck as a Markdown artifact using ## slide headings about:\n\n" },
  { cmd: "/research", label: "Deep Web Check", hint: "Live search with citations", template: "Search the web and provide a well-cited analysis about:\n\n", enableWeb: true },
  { cmd: "/python", label: "Python Analysis", hint: "Run in sandboxed interpreter", template: "Analyze this using Python in the code interpreter and show exact computed results:\n\n", enableCode: true },
];

const IMAGE_MIMES = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
const MAX_IMAGE_MB = 12;
const MAX_DOC_MB = 30;
const MAX_DIRECT_IMAGE_BYTES = 3.8 * 1024 * 1024;

/** Shrink oversized photos in-browser so large phone images stay under Vercel's 4.5MB body ceiling. */
async function prepareImageForUpload(file: File): Promise<File> {
  const mime = file.type.toLowerCase();
  if (file.size <= MAX_DIRECT_IMAGE_BYTES || mime === "image/gif" || !mime.startsWith("image/")) {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const maxDim = 2200;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const outMime = mime === "image/webp" ? "image/webp" : "image/jpeg";
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, outMime, 0.86));
      if (!blob || blob.size >= file.size) return file;
      const ext = outMime === "image/webp" ? "webp" : "jpg";
      const baseName = file.name.replace(/\.[^.]+$/, "");
      return new File([blob], `${baseName}.${ext}`, { type: outMime });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

/** Chunked base64: spreading a whole recording into String.fromCharCode blows
 *  the JS call stack once audio passes ~100 KB. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/** Decode any browser-recorded Blob (WebM/Opus/MP4) to 16 kHz mono 16-bit PCM WAV for universal ASR accuracy. */
async function encodeAudioToWavBase64(blob: Blob): Promise<{ base64: string; mimeType: string }> {
  const raw = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { base64: bytesToBase64(new Uint8Array(raw)), mimeType: blob.type || "audio/webm" };
  }
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const targetRate = 16_000;
    const targetLen = Math.max(1, Math.round(decoded.duration * targetRate));
    const channels = decoded.numberOfChannels;
    const mono = new Float32Array(targetLen);
    const ratio = decoded.sampleRate / targetRate;
    for (let ch = 0; ch < channels; ch++) {
      const chData = decoded.getChannelData(ch);
      for (let i = 0; i < targetLen; i++) {
        const srcIdx = Math.min(chData.length - 1, Math.floor(i * ratio));
        mono[i] += chData[srcIdx] / channels;
      }
    }
    const wav = new ArrayBuffer(44 + targetLen * 2);
    const view = new DataView(wav);
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + targetLen * 2, true);
    writeStr(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, targetLen * 2, true);
    for (let i = 0; i < targetLen; i++) {
      const s = Math.max(-1, Math.min(1, mono[i]));
      view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return { base64: bytesToBase64(new Uint8Array(wav)), mimeType: "audio/wav" };
  } catch {
    return { base64: bytesToBase64(new Uint8Array(raw)), mimeType: blob.type || "audio/webm" };
  } finally {
    ctx.close().catch(() => {});
  }
}

interface ComposerProps {
  mode: "normal" | "incognito";
  onSend: (payload: ComposerSendPayload) => void;
  busy: boolean;
  onStop: () => void;
  existingImageCount?: number;
  defaultModel?: string | null;
  defaultEffort?: string | null;
  defaultWebSearch?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  /** Lock model selection once a conversation already has messages (effort remains adjustable). */
  modelLocked?: boolean;
  /** Existing conversation id — enables immediate background uploads. Null on the new-chat screen (uploads start on send). */
  conversationId?: string | null;
  /** Notify the parent when the selected model/effort changes so edit and regenerate use them. */
  onSettingsChange?: (settings: { model: string; effort: string }) => void;
}

export interface ComposerHandle {
  /** Upload any pending attachments (against conversationId when provided) and resolve with server ids + ephemeral payloads. */
  prepareSend: (conversationId: string | null) => Promise<{
    attachmentIds: string[];
    attachmentsMeta: Array<{ id: string; fileName: string; kind: string; mimeType: string; size: number; status: string }>;
    imagesData?: Array<{ id: string; name: string; mimeType: string; base64: string }>;
    failedCount: number;
  }>;
  clear: () => void;
  /** Fill the composer (used by the suggested prompts on the empty state). */
  setContent: (text: string) => void;
  focus: () => void;
  /** Currently selected model + reasoning effort + tool toggles (used by edit/regenerate). */
  getSettings: () => { model: string; effort: string; webSearch: boolean; research: boolean; codeInterpreter: boolean; connectorIds: string[] };
}

export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  { mode, onSend, busy, onStop, existingImageCount = 0, defaultModel, defaultEffort, defaultWebSearch = false, autoFocus, placeholder, modelLocked = false, conversationId = null, onSettingsChange },
  ref,
) {
  const [content, setContent] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [webSearch, setWebSearch] = useState(defaultWebSearch);
  const [research, setResearch] = useState(false);
  const [codeInterpreter, setCodeInterpreter] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const vadCleanup = useRef<(() => void) | null>(null);
  const [effort, setEffort] = useState(defaultEffort ?? "medium");
  const [model, setModel] = useState(defaultModel === AUTO_MODEL ? AUTO_MODEL : getModel(defaultModel).id);
  const resolvedDefaultModel = defaultModel === AUTO_MODEL ? AUTO_MODEL : getModel(defaultModel).id;
  const displayModel = modelLocked && defaultModel ? resolvedDefaultModel : model;
  const [modelOpen, setModelOpen] = useState(false);
  const [effortMenuOpen, setEffortMenuOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [plusSubmenu, setPlusSubmenu] = useState<"main" | "connectors">("main");
  const [dragOver, setDragOver] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [connectors, setConnectors] = useState<ActiveConnector[]>([]);
  const [selectedConnectors, setSelectedConnectors] = useState<string[]>([]);
  const [slashIdx, setSlashIdx] = useState(0);

  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const inflightUploads = useRef(new Map<string, Promise<{ localId: string; serverId: string | null }>>());
  const { toast } = useToast();

  // autosize textarea
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 260) + "px";
  }, [content]);

  // Focus without letting the browser scroll the app shell (overflow containers
  // can otherwise shift the whole layout when a composer mounts).
  useEffect(() => {
    if (autoFocus) taRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    onSettingsChange?.({ model: displayModel, effort });
  }, [displayModel, effort, onSettingsChange]);

  useEffect(() => () => {
    vadCleanup.current?.();
    vadCleanup.current = null;
  }, []);

  useEffect(() => {
    if (mode !== "normal") return;
    let alive = true;
    fetch("/api/connectors")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.connectors) {
          setConnectors((d.connectors as ActiveConnector[]).filter((c) => c.enabled));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [mode]);

  const matchingSlash = useMemo(() => {
    const trimmed = content.trimStart();
    if (!/^\/[a-z]*$/i.test(trimmed)) return [];
    const q = trimmed.toLowerCase();
    return SLASH_COMMANDS.filter((c) => c.cmd.startsWith(q));
  }, [content]);

  const applySlashCommand = useCallback(
    (item: (typeof SLASH_COMMANDS)[number]) => {
      setContent(item.template);
      if (item.enableWeb && !research) setWebSearch(true);
      if (item.enableCode) setCodeInterpreter(true);
      setSlashIdx(0);
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (ta) {
          ta.focus({ preventScroll: true });
          ta.selectionStart = ta.selectionEnd = ta.value.length;
        }
      });
    },
    [research],
  );

  const imageCount = attachments.filter((a) => a.kind === "image").length;
  // Queued files are uploaded by prepareSend when the message is sent (new
  // conversations have no id yet), so only block sending while an upload is
  // actually in flight. Counting queued files here deadlocks first messages
  // with attachments: the send button stays disabled and uploads never start.
  const uploading = attachments.some((a) => a.status === "uploading");

  // ---------- uploads ----------
  const uploadOne = useCallback(
    async (item: PendingAttachment, conversationId: string | null): Promise<{ localId: string; serverId: string | null }> => {
      if (item.serverId) return { localId: item.localId, serverId: item.serverId };
      const update = (patch: Partial<PendingAttachment>) =>
        setAttachments((prev) => prev.map((a) => (a.localId === item.localId ? { ...a, ...patch } : a)));

      const fd = new FormData();
      if (!item.base64) {
        if (conversationId) fd.append("conversationId", conversationId);
        const rawFile = item.file;
        if (!rawFile) {
          update({ status: "error", error: "File data missing" });
          return { localId: item.localId, serverId: null };
        }
        const uploadFile = item.kind === "image" ? await prepareImageForUpload(rawFile) : rawFile;
        fd.append("files", uploadFile, uploadFile.name || item.name);
      }

      return new Promise<{ localId: string; serverId: string | null }>((resolve) => {
        const xhr = new XMLHttpRequest();
        update({ status: "uploading", progress: 0, xhr });
        xhr.open("POST", "/api/uploads");
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) update({ progress: Math.round((e.loaded / e.total) * 100) });
        };
        xhr.onload = () => {
          try {
            const data = JSON.parse(xhr.responseText);
            const result = data.results?.[0];
            if (xhr.status >= 200 && xhr.status < 300 && result?.status === "ready" && result?.id) {
              update({ status: "done", progress: 100, serverId: result.id, error: result.error });
              resolve({ localId: item.localId, serverId: String(result.id) });
            } else {
              update({ status: "error", error: result?.error ?? data.error ?? `Upload failed (${xhr.status})` });
              resolve({ localId: item.localId, serverId: null });
            }
          } catch {
            const msg =
              xhr.status === 413
                ? "File exceeds Vercel's 4.5MB upload limit (add BLOB_READ_WRITE_TOKEN or use a smaller file)."
                : `Upload failed (${xhr.status || "invalid server response"})`;
            update({ status: "error", error: msg });
            resolve({ localId: item.localId, serverId: null });
          }
        };
        xhr.onerror = () => {
          update({ status: "error", error: "Network error during upload" });
          resolve({ localId: item.localId, serverId: null });
        };
        xhr.onabort = () => resolve({ localId: item.localId, serverId: null });
        xhr.send(fd);
      });
    },
    []
  );

  const queueUploads = useCallback(
    (items: PendingAttachment[], convId: string | null) => {
      if (mode === "incognito") return [] as Array<Promise<{ localId: string; serverId: string | null }>>;
      return items.map((item) => {
        const existing = inflightUploads.current.get(item.localId);
        if (existing) return existing;
        const promise = uploadOne(item, convId).finally(() => {
          inflightUploads.current.delete(item.localId);
        });
        inflightUploads.current.set(item.localId, promise);
        return promise;
      });
    },
    [mode, uploadOne],
  );

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      const valid: PendingAttachment[] = [];
      let rejected = 0;
      let imgTotal = imageCount + existingImageCount;

      for (const f of list) {
        const isImage = IMAGE_MIMES.includes(f.type.toLowerCase()) || /\.(jpe?g|png|webp|gif)$/i.test(f.name);
        if (!isImage && !/\.(pdf|docx|txt|md|csv|json|html?|xml|xlsx?|ts|tsx|js|jsx|py|java|c|cpp|go|rs|rb|php|sql|ya?ml|css)$/i.test(f.name)) {
          rejected++;
          continue;
        }
        if (isImage) {
          imgTotal++;
          if (imgTotal > IMAGE_LIMIT_PER_CONVERSATION) {
            rejected++;
            continue;
          }
          if (f.size > MAX_IMAGE_MB * 1024 * 1024) {
            toast(`${f.name}: larger than ${MAX_IMAGE_MB}MB — skipped`, "error");
            continue;
          }
        } else if (f.size > MAX_DOC_MB * 1024 * 1024) {
          toast(`${f.name}: larger than ${MAX_DOC_MB}MB — skipped`, "error");
          continue;
        }
        valid.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: f.name,
          size: f.size,
          kind: isImage ? "image" : "document",
          status: "queued",
          progress: 0,
          file: f,
        } as PendingAttachment);
      }
      if (rejected > 0) {
        toast(
          mode === "incognito"
            ? `${rejected} file(s) skipped (unsupported type, size, or the 20-image incognito limit).`
            : `${rejected} file(s) skipped (unsupported type, size, or the 100-image conversation limit).`,
          "error",
        );
      }
      if (valid.length === 0) return;

      // previews + incognito base64
      for (const item of valid) {
        if (item.kind === "image") {
          const reader = new FileReader();
          reader.onload = () => {
            const url = String(reader.result);
            const mime = item.file?.type || "image/png";
            setAttachments((prev) =>
              prev.map((a) =>
                a.localId === item.localId ? { ...a, previewUrl: url, base64: mode === "incognito" ? url.split(",")[1] : undefined, mimeTypeForIncognito: mime } : a,
              ),
            );
          };
          reader.readAsDataURL(item.file!);
        }
      }
      setAttachments((prev) => [...prev, ...valid]);
      // Existing conversations can upload immediately; new ones wait for
      // prepareSend because the conversation id does not exist yet. Deferring
      // one tick lets the queued files enter state before upload progress
      // updates start targeting them.
      if (conversationId && mode !== "incognito") {
        setTimeout(() => queueUploads(valid, conversationId), 0);
      }
    },
    [imageCount, existingImageCount, mode, toast, conversationId, queueUploads]
  );

  // kick off uploads: immediately when in an existing conversation, otherwise on prepareSend
  const startUploads = useCallback(
    async (convId: string | null) => {
      if (mode === "incognito") {
        setAttachments((prev) => prev.map((a) => (a.status === "queued" ? { ...a, status: "done", progress: 100 } : a)));
        return [] as Array<{ localId: string; serverId: string | null }>;
      }
      const queue = attachments.filter(
        (a) => a.status === "queued" && !a.serverId && !inflightUploads.current.has(a.localId),
      );
      const CONC = 3;
      let idx = 0;
      const results: Array<{ localId: string; serverId: string | null }> = [];
      const upload = (item: PendingAttachment) => queueUploads([item], convId)[0];
      const workers = Array.from({ length: Math.min(CONC, queue.length) }, async () => {
        while (idx < queue.length) {
          const item = queue[idx++];
          results.push(await upload(item));
        }
      });
      await Promise.all(workers);
      return results;
    },
    [attachments, mode, queueUploads]
  );

  useImperativeHandle(ref, () => ({
    prepareSend: async (convId: string | null) => {
      const uploaded = await startUploads(convId);
      // Another trigger (background effect or a rapid double-click) may already
      // be uploading the same files; wait for those instead of sending without
      // them or firing duplicate requests.
      const stillInflight = [...inflightUploads.current.values()];
      if (stillInflight.length > 0) uploaded.push(...(await Promise.all(stillInflight)));
      const serverIds = new Map<string, string>();
      for (const a of attachments) {
        if (a.serverId) serverIds.set(a.localId, a.serverId);
      }
      for (const r of uploaded) {
        if (r.serverId) serverIds.set(r.localId, r.serverId);
      }
      const attachmentsMeta = [...serverIds.entries()]
        .map(([localId, serverId]) => {
          const a = attachments.find((x) => x.localId === localId);
          if (!a) return null;
          return {
            id: serverId,
            fileName: a.name,
            kind: a.kind,
            mimeType: a.file?.type || a.mimeTypeForIncognito || (a.kind === "image" ? "image/png" : "application/octet-stream"),
            size: a.size,
            status: "ready",
          };
        })
        .filter((a): a is { id: string; fileName: string; kind: "image" | "document"; mimeType: string; size: number; status: string } => Boolean(a));
      return {
        attachmentIds: [...serverIds.values()],
        attachmentsMeta,
        imagesData:
          mode === "incognito"
            ? attachments.filter((a) => a.kind === "image" && a.base64).map((a) => ({ id: a.localId, name: a.name, mimeType: a.mimeTypeForIncognito ?? "image/png", base64: a.base64! }))
            : undefined,
        failedCount: attachments.filter((a) => a.status === "error").length + uploaded.filter((r) => !r.serverId).length,
      };
    },
    clear: () => setAttachments([]),
    setContent: (text: string) => {
      setContent(text);
      requestAnimationFrame(() => {
        const ta = taRef.current;
        if (ta) {
          ta.focus({ preventScroll: true });
          ta.selectionStart = ta.selectionEnd = ta.value.length;
        }
      });
    },
    focus: () => taRef.current?.focus({ preventScroll: true }),
    getSettings: () => ({ model: displayModel, effort, webSearch, research, codeInterpreter, connectorIds: selectedConnectors }),
  }));

  function removeAttachment(localId: string) {
    setAttachments((prev) => {
      const item = prev.find((a) => a.localId === localId);
      item?.xhr?.abort();
      if (item?.serverId) {
        // Release the uploaded file immediately instead of leaking it on disk
        // and in the uploads table until a later retention job.
        fetch(`/api/uploads/${item.serverId}`, { method: "DELETE" }).catch(() => {});
      }
      return prev.filter((a) => a.localId !== localId);
    });
  }

  function retryAttachment(localId: string) {
    setAttachments((prev) => prev.map((a) => (a.localId === localId ? { ...a, status: "queued", progress: 0, error: undefined } : a)));
  }

  // ---------- drag/drop + paste ----------
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (busy) return;
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (busy) return;
    const files: File[] = [];
    for (const item of Array.from(e.clipboardData.items)) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      addFiles(files);
    }
  };

  // ---------- voice dictation ----------
  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recorder.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        vadCleanup.current?.();
        vadCleanup.current = null;
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setTranscribing(true);
        try {
          const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
          const encoded = await encodeAudioToWavBase64(blob);
          const res = await fetch("/api/voice/asr", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audioBase64: encoded.base64, mimeType: encoded.mimeType }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Transcription failed");
          const text = String(data.text ?? "").trim();
          if (text) {
            if (voiceMode && !uploading) {
              // Hands-free mode: transcribe, send, and let the answer stream in.
              onSend({
                content: text,
                attachmentIds: [],
                webSearch,
                research,
                codeInterpreter,
                connectorIds: mode === "normal" && selectedConnectors.length > 0 ? selectedConnectors : undefined,
                effort,
                model: displayModel,
              });
              setContent("");
            } else {
              setContent((c) => (c ? `${c} ${text}` : text));
            }
          } else toast("No speech detected in the recording.", "info");
        } catch (e) {
          toast(e instanceof Error ? e.message : "Transcription failed", "error");
        } finally {
          setTranscribing(false);
        }
      };
      rec.start();
      setRecording(true);

      // Voice activity detection: after speech has been heard, stop the
      // recording automatically once the user has been quiet for ~1.4s.
      if (voiceMode) {
        const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);
          const data = new Uint8Array(analyser.fftSize);
          let heardSpeech = false;
          let lastVoiceAt = 0;
          let raf = 0;
          const startedAt = Date.now();
          const tick = () => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (const v of data) {
              const x = (v - 128) / 128;
              sum += x * x;
            }
            const rms = Math.sqrt(sum / data.length);
            const now = Date.now();
            if (rms > 0.045) {
              heardSpeech = true;
              lastVoiceAt = now;
            }
            if (
              (heardSpeech && now - lastVoiceAt > 1400) ||
              now - startedAt > 30_000
            ) {
              if (rec.state === "recording") rec.stop();
              return;
            }
            raf = requestAnimationFrame(tick);
          };
          raf = requestAnimationFrame(tick);
          vadCleanup.current = () => {
            cancelAnimationFrame(raf);
            source.disconnect();
            ctx.close().catch(() => {});
          };
        }
      }
    } catch {
      toast("Microphone access was denied. Allow it in your browser to dictate.", "error");
    }
  }

  // ---------- send ----------
  async function enhancePrompt() {
    const text = content.trim();
    if (text.length < 5 || enhancing || busy) return;
    setEnhancing(true);
    try {
      const res = await fetch("/api/prompt/enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Enhance failed");
      if (data.enhanced) {
        setContent(String(data.enhanced));
        taRef.current?.focus({ preventScroll: true });
        toast("Prompt enhanced", "success");
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not enhance prompt", "error");
    } finally {
      setEnhancing(false);
    }
  }

  async function handleSend() {
    const text = content.trim();
    if (!text || busy) return;
    if (uploading) {
      toast("Hold on — an attachment is still uploading.", "info");
      return;
    }
    // The parent calls prepareSend + performs the actual send; here we just signal it.
    onSend({
      content: text,
      attachmentIds: [],
      webSearch,
      research,
      codeInterpreter,
      connectorIds: mode === "normal" && selectedConnectors.length > 0 ? selectedConnectors : undefined,
      effort,
      model: displayModel,
    });
    setContent("");
  }

  return (
    <div
      className={`relative ${dragOver ? "rounded-2xl" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      style={dragOver ? { outline: "2px dashed var(--accent)", outlineOffset: 4, borderRadius: 16 } : undefined}
    >
      <div className="composer-shell overflow-visible">
        {/* attachment strip */}
        {attachments.length > 0 && (
          <div className="flex gap-2 px-3 pt-3 overflow-x-auto max-h-40 flex-wrap">
            {attachments.map((a) => (
              <div key={a.localId} className="relative group rounded-xl border p-1.5 min-w-[104px]" style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}>
                <div className="flex items-center gap-1.5">
                  {a.kind === "image" && a.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.previewUrl} alt={a.name} className="w-9 h-9 rounded object-cover" />
                  ) : (
                    <div className="w-9 h-9 rounded flex items-center justify-center" style={{ background: "var(--surface-3)" }}>
                      <FileText size={15} style={{ color: "var(--text-3)" }} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 pr-4">
                    <div className="text-xs truncate" style={{ color: "var(--text)" }}>{a.name}</div>
                    <div className="text-[10px]" style={{ color: "var(--text-3)" }}>
                      {a.status === "uploading" && `${a.progress}%`}
                      {a.status === "queued" && "queued"}
                      {a.status === "done" && `${(a.size / 1024).toFixed(0)} KB`}
                      {a.status === "error" && "failed"}
                    </div>
                  </div>
                </div>
                {a.status === "uploading" && (
                  <div className="h-0.5 rounded mt-1" style={{ background: "var(--surface-3)" }}>
                    <div className="h-full rounded transition-all" style={{ width: `${a.progress}%`, background: "var(--accent)" }} />
                  </div>
                )}
                {a.status === "error" && (
                  <div className="text-[10px] mt-0.5" style={{ color: "var(--danger)" }} title={a.error}>
                    {a.error?.slice(0, 44)}
                    <button onClick={() => retryAttachment(a.localId)} className="inline-flex items-center ml-1 underline" style={{ color: "var(--accent)" }}>
                      <RefreshCw size={9} className="inline mr-0.5" /> retry
                    </button>
                  </div>
                )}
                <button
                  onClick={() => removeAttachment(a.localId)}
                  className="absolute top-1 right-1 p-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{ background: "var(--surface-3)" }}
                  aria-label={`Remove ${a.name}`}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
            {mode === "normal" && (
              <div className="self-center text-xs px-1 whitespace-nowrap" style={{ color: "var(--text-3)" }}>
                {imageCount + existingImageCount} / {IMAGE_LIMIT_PER_CONVERSATION} images
              </div>
            )}
            {mode === "incognito" && (
              <div className="self-center text-xs px-1 whitespace-nowrap" style={{ color: "var(--text-3)" }}>
                {imageCount} / 20 images (ephemeral)
              </div>
            )}
          </div>
        )}

        {matchingSlash.length > 0 && (
          <div
            className="mx-3 mt-2 rounded-xl border p-1 shadow-sm"
            style={{ borderColor: "var(--border)", background: "var(--surface-2)" }}
            role="listbox"
            aria-label="Slash commands"
          >
            {matchingSlash.map((item, idx) => (
              <button
                key={item.cmd}
                type="button"
                onClick={() => applySlashCommand(item)}
                className="flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors"
                style={{
                  background: idx === (slashIdx % matchingSlash.length) ? "var(--accent-soft)" : "transparent",
                  color: "var(--text)",
                }}
              >
                <span className="font-mono font-medium" style={{ color: "var(--accent)" }}>{item.cmd}</span>
                <span className="truncate ml-2" style={{ color: "var(--text-3)" }}>{item.label} — {item.hint}</span>
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={taRef}
          className="composer-textarea w-full bg-transparent outline-none resize-none px-4 sm:px-5 pt-4 pb-1.5 text-[15px] leading-relaxed placeholder:text-[var(--text-3)]"
          style={{ color: "var(--text)" }}
          rows={1}
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            setSlashIdx(0);
          }}
          onKeyDown={(e) => {
            if (matchingSlash.length > 0) {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSlashIdx((i) => (i + 1) % matchingSlash.length);
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSlashIdx((i) => (i - 1 + matchingSlash.length) % matchingSlash.length);
                return;
              }
              if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                e.preventDefault();
                applySlashCommand(matchingSlash[slashIdx % matchingSlash.length]);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          onPaste={onPaste}
          placeholder={placeholder ?? "How can I help you today? (Type / for commands)"}
          aria-label="Message composer"
        />

        {/* toolbar */}
        <div className="flex items-center gap-1.5 px-2.5 sm:px-3 pb-2.5 pt-1 flex-wrap">
          <input ref={fileInput} type="file" multiple hidden accept="image/*,.pdf,.docx,.txt,.md,.csv,.json,.html,.xml,.xlsx,.xls" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
          <input ref={imageInput} type="file" multiple hidden accept="image/*" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />

          {/* Unified Claude-style + action button */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                const next = !plusOpen;
                setPlusOpen(next);
                setPlusSubmenu("main");
                setModelOpen(false);
                if (next && mode === "normal") {
                  fetch("/api/connectors")
                    .then((r) => (r.ok ? r.json() : null))
                    .then((d) => {
                      if (d?.connectors) setConnectors((d.connectors as ActiveConnector[]).filter((c) => c.enabled));
                    })
                    .catch(() => {});
                }
              }}
              disabled={busy}
              aria-label="Add files or tools"
              title="Add files, search, research or connectors"
              className="w-8 h-8 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 hover:bg-[var(--surface-2)]"
              style={{
                color: plusOpen ? "var(--text)" : "var(--text-2)",
                background: plusOpen ? "var(--surface-2)" : undefined,
                border: "1px solid var(--border)",
              }}
            >
              <Plus size={16} />
            </button>

            {plusOpen && (
              <>
                <div className="fixed inset-0 z-40" onMouseDown={() => setPlusOpen(false)} />
                <div
                  className="absolute left-0 bottom-10 z-50 card w-64 py-1.5 shadow-lg fade-in"
                  style={{ background: "var(--surface)", borderColor: "var(--border-strong)" }}
                >
                  {plusSubmenu === "main" ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPlusOpen(false);
                          fileInput.current?.click();
                        }}
                        className="flex items-center gap-2.5 w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)] text-left"
                        style={{ color: "var(--text)" }}
                      >
                        <Paperclip size={14} style={{ color: "var(--text-2)" }} />
                        <span className="flex-1">Upload or add files</span>
                        <span className="text-[10px]" style={{ color: "var(--text-3)" }}>Images, PDF…</span>
                      </button>

                      <div className="border-t my-1" style={{ borderColor: "var(--border)" }} />

                      <button
                        type="button"
                        onClick={() => {
                          setWebSearch((v) => {
                            const next = !v;
                            if (next) setResearch(false);
                            return next;
                          });
                          setPlusOpen(false);
                        }}
                        className="flex items-center gap-2.5 w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)] text-left"
                        style={{ color: webSearch ? "var(--accent)" : "var(--text)" }}
                      >
                        <Globe size={14} />
                        <span className="flex-1">Web search</span>
                        {webSearch && <Check size={13} />}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setResearch((v) => {
                            const next = !v;
                            if (next) setWebSearch(false);
                            return next;
                          });
                          setPlusOpen(false);
                        }}
                        className="flex items-center gap-2.5 w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)] text-left"
                        style={{ color: research ? "var(--accent)" : "var(--text)" }}
                      >
                        <Telescope size={14} />
                        <span className="flex-1">Research mode</span>
                        {research && <Check size={13} />}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCodeInterpreter((v) => !v);
                          setPlusOpen(false);
                        }}
                        className="flex items-center gap-2.5 w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)] text-left"
                        style={{ color: codeInterpreter ? "var(--accent)" : "var(--text)" }}
                      >
                        <Code2 size={14} />
                        <span className="flex-1">Python interpreter</span>
                        {codeInterpreter && <Check size={13} />}
                      </button>

                      {mode === "normal" && (
                        <>
                          <div className="border-t my-1" style={{ borderColor: "var(--border)" }} />
                          <button
                            type="button"
                            onClick={() => setPlusSubmenu("connectors")}
                            className="flex items-center gap-2.5 w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)] text-left"
                            style={{ color: selectedConnectors.length > 0 ? "var(--accent)" : "var(--text)" }}
                          >
                            <Plug size={14} />
                            <span className="flex-1">Connectors</span>
                            {selectedConnectors.length > 0 && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                                {selectedConnectors.length}
                              </span>
                            )}
                            <ChevronRight size={13} style={{ color: "var(--text-3)" }} />
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between px-2.5 py-1.5 border-b" style={{ borderColor: "var(--border)" }}>
                        <button
                          type="button"
                          onClick={() => setPlusSubmenu("main")}
                          className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                          style={{ color: "var(--text-2)" }}
                        >
                          <ChevronLeft size={13} /> Back
                        </button>
                        <Link
                          href="/connectors"
                          onClick={() => setPlusOpen(false)}
                          className="text-[11px] hover:underline"
                          style={{ color: "var(--accent)" }}
                        >
                          Manage
                        </Link>
                      </div>
                      <div className="max-h-56 overflow-y-auto py-1">
                        {connectors.length === 0 ? (
                          <div className="px-3 py-2.5 text-xs" style={{ color: "var(--text-3)" }}>
                            No enabled connectors.{" "}
                            <Link href="/connectors" onClick={() => setPlusOpen(false)} className="underline" style={{ color: "var(--accent)" }}>
                              Add one
                            </Link>
                          </div>
                        ) : (
                          connectors.map((c) => {
                            const active = selectedConnectors.includes(c.id);
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() =>
                                  setSelectedConnectors((prev) =>
                                    prev.includes(c.id) ? prev.filter((id) => id !== c.id) : prev.length >= 3 ? prev : [...prev, c.id],
                                  )
                                }
                                className="flex items-center justify-between w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)] text-left"
                                style={{ color: active ? "var(--accent)" : "var(--text)" }}
                              >
                                <span className="truncate">
                                  {c.name} <span style={{ color: "var(--text-3)" }}>({c.type})</span>
                                </span>
                                {active && <Check size={13} />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Qwen-style active mode pills right beside + (click to remove) */}
          {webSearch && (
            <button
              type="button"
              onClick={() => setWebSearch(false)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
              style={{ background: "var(--accent-soft)", color: "var(--accent)", border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)" }}
              title="Click to disable web search"
            >
              <Globe size={12} /> Web search <X size={11} />
            </button>
          )}
          {research && (
            <button
              type="button"
              onClick={() => setResearch(false)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
              style={{ background: "var(--accent-soft)", color: "var(--accent)", border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)" }}
              title="Click to disable research mode"
            >
              <Telescope size={12} /> Research <X size={11} />
            </button>
          )}
          {codeInterpreter && (
            <button
              type="button"
              onClick={() => setCodeInterpreter(false)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
              style={{ background: "var(--accent-soft)", color: "var(--accent)", border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)" }}
              title="Click to disable Python interpreter"
            >
              <Code2 size={12} /> Python <X size={11} />
            </button>
          )}
          {selectedConnectors.map((cid) => {
            const c = connectors.find((x) => x.id === cid);
            if (!c) return null;
            return (
              <button
                key={cid}
                type="button"
                onClick={() => setSelectedConnectors((prev) => prev.filter((id) => id !== cid))}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85"
                style={{ background: "var(--accent-soft)", color: "var(--accent)", border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)" }}
                title={`Remove connector: ${c.name}`}
              >
                <Plug size={12} /> {c.name} <X size={11} />
              </button>
            );
          })}

          <div className="flex-1" />

          {/* Unified Claude-style Model + Effort selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setModelOpen((v) => !v);
                setEffortMenuOpen(false);
                setPlusOpen(false);
              }}
              className="composer-pill"
              aria-label="Model and effort selection"
              title={modelLocked ? "Model locked for this conversation — click to adjust reasoning effort" : "Select model and reasoning effort"}
            >
              {modelLocked && <Lock size={10} className="opacity-55 shrink-0" />}
              <span>{displayModel === AUTO_MODEL ? "Auto" : (MODELS.find((m) => m.id === displayModel)?.name ?? "Model")}</span>
              <span className="text-[11px] capitalize opacity-70">{effort}</span>
              <ChevronDown size={12} className="opacity-60" />
            </button>
            {modelOpen && (
              <Dropdown onClose={() => { setModelOpen(false); setEffortMenuOpen(false); }}>
                {modelLocked ? (
                  <>
                    <div className="px-3 py-2 border-b space-y-0.5" style={{ borderColor: "var(--border)" }}>
                      <div className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: "var(--text)" }}>
                        <Lock size={11} style={{ color: "var(--accent)" }} />
                        <span>{displayModel === AUTO_MODEL ? "Auto" : (MODELS.find((m) => m.id === displayModel)?.name ?? "Model")}</span>
                      </div>
                      <div className="text-[10px]" style={{ color: "var(--text-3)" }}>
                        Model is locked in active chats. Start a new chat to switch models.
                      </div>
                    </div>
                    <div className="px-3 pt-2 pb-1 text-[10px] font-medium uppercase tracking-wider" style={{ color: "var(--text-3)" }}>
                      Reasoning effort
                    </div>
                    {[
                      { id: "low", label: "Low", note: "Fastest responses" },
                      { id: "medium", label: "Medium", note: "Recommended" },
                      { id: "high", label: "High", note: "Extended thinking" },
                    ].map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className="flex items-center justify-between w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)]"
                        style={{ color: "var(--text)" }}
                        onClick={() => {
                          setEffort(o.id);
                          setModelOpen(false);
                        }}
                      >
                        <span>
                          <span className="font-medium">{o.label}</span>{" "}
                          <span className="text-[11px]" style={{ color: "var(--text-3)" }}>· {o.note}</span>
                        </span>
                        {effort === o.id && <Check size={13} style={{ color: "var(--accent)" }} />}
                      </button>
                    ))}
                  </>
                ) : !effortMenuOpen ? (
                  <>
                    <button
                      type="button"
                      className="flex items-center justify-between w-full text-left px-3 py-2 hover:bg-[var(--surface-2)]"
                      style={{ color: "var(--text)" }}
                      onClick={() => {
                        setModel(AUTO_MODEL);
                        setModelOpen(false);
                      }}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-xs font-medium flex items-center gap-1.5">
                          <Sparkles size={12} style={{ color: "var(--accent)" }} /> Auto
                          <span className="text-[10px]" style={{ color: "var(--accent)" }}>recommended</span>
                        </div>
                        <div className="text-[11px] truncate" style={{ color: "var(--text-3)" }}>
                          Best model chosen per turn
                        </div>
                      </div>
                      {model === AUTO_MODEL && <Check size={13} style={{ color: "var(--accent)" }} />}
                    </button>
                    <div className="border-t my-1" style={{ borderColor: "var(--border)" }} />
                    {MODELS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="flex items-center justify-between w-full text-left px-3 py-2 hover:bg-[var(--surface-2)]"
                        style={{ color: "var(--text)" }}
                        onClick={() => {
                          setModel(m.id);
                          setModelOpen(false);
                        }}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-medium flex items-center gap-1.5">
                            <span>{m.name}</span>
                            <span className="text-[10px]" style={{ color: "var(--text-3)" }}>{m.provider}</span>
                          </div>
                          <div className="text-[11px] truncate" style={{ color: "var(--text-3)" }}>{m.description}</div>
                        </div>
                        {model === m.id && <Check size={13} className="shrink-0" style={{ color: "var(--accent)" }} />}
                      </button>
                    ))}
                    <div className="border-t my-1" style={{ borderColor: "var(--border)" }} />
                    <button
                      type="button"
                      onClick={() => setEffortMenuOpen(true)}
                      className="flex items-center justify-between w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)]"
                      style={{ color: "var(--text)" }}
                    >
                      <span className="font-medium">Reasoning effort</span>
                      <span className="inline-flex items-center gap-1 capitalize" style={{ color: "var(--text-3)" }}>
                        {effort} <ChevronRight size={13} />
                      </span>
                    </button>
                  </>
                ) : (
                  <>
                    <div className="px-3 py-1.5 border-b flex items-center justify-between" style={{ borderColor: "var(--border)" }}>
                      <button
                        type="button"
                        onClick={() => setEffortMenuOpen(false)}
                        className="inline-flex items-center gap-1 text-xs font-medium"
                        style={{ color: "var(--text-2)" }}
                      >
                        <ChevronLeft size={13} /> Back to models
                      </button>
                    </div>
                    <div className="px-3 py-2 text-[11px]" style={{ color: "var(--text-3)" }}>
                      Higher effort spends more reasoning tokens for complex tasks.
                    </div>
                    {[
                      { id: "low", label: "Low", note: "Fastest responses" },
                      { id: "medium", label: "Medium", note: "Recommended" },
                      { id: "high", label: "High", note: "Extended thinking" },
                    ].map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className="flex items-center justify-between w-full px-3 py-2 text-xs hover:bg-[var(--surface-2)]"
                        style={{ color: "var(--text)" }}
                        onClick={() => {
                          setEffort(o.id);
                          setEffortMenuOpen(false);
                          setModelOpen(false);
                        }}
                      >
                        <span>
                          <span className="font-medium">{o.label}</span>{" "}
                          <span className="text-[11px]" style={{ color: "var(--text-3)" }}>· {o.note}</span>
                        </span>
                        {effort === o.id && <Check size={13} style={{ color: "var(--accent)" }} />}
                      </button>
                    ))}
                  </>
                )}
              </Dropdown>
            )}
          </div>

          {content.trim().length >= 5 && !busy && (
            <ToolButton
              label={enhancing ? "Enhancing prompt…" : "Enhance prompt with AI"}
              onClick={enhancePrompt}
              disabled={enhancing || busy}
            >
              {enhancing ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
            </ToolButton>
          )}
          <ToolButton label={recording ? "Stop recording" : "Dictate (speech to text)"} active={recording} onClick={toggleRecording} disabled={busy || transcribing}>
            {transcribing ? <Loader2 size={16} className="animate-spin" /> : <Mic size={16} />}
          </ToolButton>
          <ToolButton
            label={voiceMode ? "Voice mode: on — silence auto-sends" : "Voice mode (hands-free)"}
            active={voiceMode}
            onClick={() => setVoiceMode((v) => !v)}
          >
            <AudioLines size={16} />
          </ToolButton>

          {/* send / stop */}
          {busy ? (
            <button onClick={onStop} className="btn btn-secondary !p-2 !rounded-full" aria-label="Stop generating" title="Stop generating">
              <Square size={14} />
            </button>
          ) : (
            <button
              onClick={handleSend}
              className="w-8 h-8 rounded-full flex items-center justify-center transition-all disabled:opacity-35 disabled:cursor-not-allowed hover:brightness-110 shrink-0"
              style={{ background: "var(--accent)", color: "#fff" }}
              disabled={!content.trim() || uploading}
              aria-label="Send message"
              title="Send"
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </div>
      {/* drafted content is preserved when an attachment fails — text lives in state, failed attachments stay for retry */}
    </div>
  );
});

function ToolButton({ label, active, onClick, disabled, children }: { label: string; active?: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="p-2 rounded-lg transition-colors disabled:opacity-40"
      style={{ color: active ? "var(--accent)" : "var(--text-3)", background: active ? "var(--accent-soft)" : undefined }}
    >
      {children}
    </button>
  );
}

function Dropdown({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-40" onMouseDown={onClose} />
      <div className="absolute right-0 bottom-11 z-50 card w-72 py-1.5 shadow-md max-h-80 overflow-y-auto fade-in" style={{ background: "var(--surface)" }}>
        {children}
      </div>
    </>
  );
}

