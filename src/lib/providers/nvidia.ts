import {
  DEFAULT_MODEL,
  SAFE_OUTPUT_TOKENS,
  UTILITY_MODEL,
  VISION_MODEL,
  getModel,
  maxTokensFor,
  thinkingFor,
} from './registry';

/**
 * NVIDIA NIM provider adapter (OpenAI-compatible chat completions).
 *
 * - streaming chat with reasoning deltas, abort and retry/backoff
 * - non-streaming completions for utility work (titles, planning, JSON)
 * - multimodal completions for image analysis
 * The API key stays server-side in NVIDIA_API_KEY; nothing is exposed to the
 * browser. Every model id used here comes from the verified registry.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export const OMNI_AUDIO_MODEL = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';

export interface VisionContentItem {
  type: 'text' | 'image_url' | 'file_url' | 'input_audio';
  text?: string;
  image_url?: { url: string };
  file_url?: { url: string };
  input_audio?: { data: string; format: string };
}

export class ProviderError extends Error {
  code: string;
  retryable: boolean;
  status?: number;
  constructor(code: string, message: string, retryable = false, status?: number) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';

function baseUrl(): string {
  const raw = process.env.NVIDIA_BASE_URL || process.env.NVIDIA_API_URL || DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, '');
}

function apiKey(): string {
  const key = process.env.NVIDIA_API_KEY?.trim();
  if (!key) {
    throw new ProviderError(
      'provider_config',
      'The NVIDIA API key is not configured on this server. Add NVIDIA_API_KEY to .env and restart.',
    );
  }
  return key;
}

function resolveModel(id?: string | null): string {
  return getModel(id).id;
}

function resolveVisionModel(id?: string | null): string {
  const info = getModel(id);
  return info.vision ? info.id : VISION_MODEL;
}

export interface StreamResult {
  content: string;
  thinking: string;
  model: string;
  /** True when generation ended early (manual abort or output limit). */
  stopped: boolean;
  /** True only when the provider stopped because `max_tokens` was reached. */
  truncated: boolean;
  finishReason?: string | null;
  tokensIn?: number;
  tokensOut?: number;
}

export interface StreamOptions {
  messages: Array<ChatMessage | { role: 'user'; content: VisionContentItem[] }>;
  model?: string;
  effort?: string | null;
  signal?: AbortSignal;
  /** Override the default reasoning toggle (utility tasks disable it). */
  thinking?: boolean;
  maxTokens?: number;
  temperature?: number;
  onDelta?: (text: string) => void;
  onThinking?: (text: string) => void;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

function normalizeError(e: unknown, context: string): ProviderError {
  if (e instanceof ProviderError) return e;
  if (e instanceof DOMException && e.name === 'AbortError') {
    return new ProviderError('aborted', 'Request aborted', false);
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/fetch failed|network|ECONN|ENOTFOUND|ETIMEDOUT|timeout/i.test(msg)) {
    return new ProviderError('provider_unavailable', 'Could not reach the NVIDIA API. Check the server network connection.', true);
  }
  return new ProviderError('provider_error', `${context}: ${msg.slice(0, 300)}`);
}

function httpError(status: number, text: string): ProviderError {
  let message = text.trim().slice(0, 500);
  try {
    const parsed = JSON.parse(text) as {
      error?: { message?: string };
      message?: string;
      detail?: string | Array<{ msg?: string }>;
    };
    message =
      parsed.error?.message ??
      parsed.message ??
      (typeof parsed.detail === 'string' ? parsed.detail : undefined) ??
      (Array.isArray(parsed.detail) ? parsed.detail.map((d) => d.msg).filter(Boolean).join('; ') : undefined) ??
      message;
  } catch {
    // keep the raw body
  }
  if (status === 401 || status === 403) {
    return new ProviderError('provider_auth', `NVIDIA rejected the API key (${status}). ${message}`, false, status);
  }
  if (status === 404) {
    return new ProviderError('model_not_found', `This model is not available on the NVIDIA account: ${message}`, false, status);
  }
  if (status === 429) {
    return new ProviderError('rate_limited', 'NVIDIA is rate limiting requests. Please retry in a moment.', true, status);
  }
  if (status >= 500) {
    return new ProviderError('provider_unavailable', `NVIDIA is temporarily unavailable (${status}). Please retry.`, true, status);
  }
  return new ProviderError('provider_error', `NVIDIA request failed (${status}): ${message}`, false, status);
}

interface RequestOptions {
  model: string;
  messages: Array<{ role: string; content: string | VisionContentItem[] }>;
  stream: boolean;
  effort?: string | null;
  thinking?: boolean;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

async function postChat(opts: RequestOptions): Promise<Response> {
  const info = getModel(opts.model);
  const requested = Math.min(opts.maxTokens ?? maxTokensFor(opts.effort, info.id), info.maxOutput);
  // Some deployments reject an output budget larger than their context.
  // Retry once or twice with smaller caps before surfacing the error.
  const caps = [requested, SAFE_OUTPUT_TOKENS, 16_384].filter(
    (cap, i, all) => cap > 0 && cap <= requested && all.indexOf(cap) === i,
  );
  let lastError: ProviderError | null = null;

  for (const cap of caps) {
    const body: Record<string, unknown> = {
      model: info.id,
      messages: opts.messages,
      stream: opts.stream,
      max_tokens: cap,
      temperature: opts.temperature ?? 0.6,
      top_p: 0.95,
    };
    if (info.thinkingToggle) {
      body.chat_template_kwargs = { thinking: opts.thinking ?? thinkingFor(opts.effort) };
    }
    if (opts.stream) {
      // Ask the provider to emit a final usage-only chunk so token counts are
      // recorded for streamed answers too.
      body.stream_options = { include_usage: true };
    }

    const res = await fetch(`${baseUrl()}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        'Content-Type': 'application/json',
        Accept: opts.stream ? 'text/event-stream' : 'application/json',
      },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
    if (res.ok) return res;

    const text = await res.text().catch(() => '');
    const err = httpError(res.status, text);
    lastError = err;
    const retryableCap =
      res.status === 400 && /max[_\s-]?tokens|maximum.{0,20}tokens|too many tokens|context length/i.test(text);
    if (!retryableCap || cap === caps[caps.length - 1]) throw err;
  }

  throw lastError ?? new ProviderError('provider_error', 'NVIDIA request failed', true);
}

interface StreamState {
  content: string;
  thinkingText: string;
  stopped: boolean;
  truncated: boolean;
  aborted: boolean;
  finishReason: string | null;
  tokensIn?: number;
  tokensOut?: number;
}

/** SSE parsing for OpenAI-compatible chunks, including reasoning deltas. */
async function consumeSSE(
  raw: ReadableStream<Uint8Array>,
  opts: { onDelta?: (t: string) => void; onThinking?: (t: string) => void; signal?: AbortSignal },
): Promise<StreamState & { done: boolean }> {
  const reader = raw.getReader();
  const decoder = new TextDecoder();
  const state: StreamState & { done: boolean } = {
    content: '',
    thinkingText: '',
    stopped: false,
    truncated: false,
    aborted: false,
    finishReason: null,
    done: false,
  };
  let buffer = '';

  const handlePayload = (payload: string) => {
    if (payload === '[DONE]') {
      state.done = true;
      return;
    }
    let obj: {
      choices?: Array<{
        delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null };
        message?: { content?: string | null; reasoning_content?: string | null };
        finish_reason?: string | null;
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string } | string;
    };
    try {
      obj = JSON.parse(payload);
    } catch {
      return;
    }
    if (obj.error) {
      const msg = typeof obj.error === 'string' ? obj.error : obj.error.message;
      throw new ProviderError('provider_error', `NVIDIA stream error: ${msg ?? 'unknown error'}`);
    }
    const choice = obj.choices?.[0];
    const delta = choice?.delta;
    const reasoning = delta?.reasoning_content ?? delta?.reasoning;
    if (typeof reasoning === 'string' && reasoning.length > 0) {
      state.thinkingText += reasoning;
      opts.onThinking?.(reasoning);
    }
    if (typeof delta?.content === 'string' && delta.content.length > 0) {
      state.content += delta.content;
      opts.onDelta?.(delta.content);
    }
    if (choice?.message?.reasoning_content && !delta?.reasoning_content) {
      state.thinkingText += choice.message.reasoning_content;
      opts.onThinking?.(choice.message.reasoning_content);
    }
    if (choice?.message?.content && !delta?.content) {
      state.content += choice.message.content;
      opts.onDelta?.(choice.message.content);
    }
    if (obj.usage) {
      if (typeof obj.usage.prompt_tokens === 'number') state.tokensIn = obj.usage.prompt_tokens;
      if (typeof obj.usage.completion_tokens === 'number') state.tokensOut = obj.usage.completion_tokens;
    }
    if (typeof choice?.finish_reason === 'string') {
      state.finishReason = choice.finish_reason;
      if (choice.finish_reason === 'length') {
        state.truncated = true;
        state.stopped = true;
      }
    }
  };

  const abortHandler = () => {
    state.aborted = true;
    state.stopped = true;
    state.done = true;
    reader.cancel().catch(() => {});
  };
  opts.signal?.addEventListener('abort', abortHandler, { once: true });

  try {
    while (!state.done) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of frame.split('\n')) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data:')) handlePayload(trimmed.slice(5).trim());
        }
      }
      if (opts.signal?.aborted) break;
    }
    // Some servers close without a trailing blank line.
    for (const line of buffer.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data:')) handlePayload(trimmed.slice(5).trim());
    }
  } catch (readErr) {
    if (!opts.signal?.aborted) throw readErr;
    state.aborted = true;
    state.stopped = true;
  } finally {
    opts.signal?.removeEventListener('abort', abortHandler);
    try {
      await reader.cancel();
    } catch {
      // stream already closed
    }
  }
  return state;
}

export async function chatStream(opts: StreamOptions): Promise<StreamResult> {
  const model = resolveModel(opts.model);
  let emitted = false;
  let lastErr: ProviderError | null = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await postChat({
        model,
        messages: opts.messages,
        stream: true,
        effort: opts.effort,
        thinking: opts.thinking,
        maxTokens: opts.maxTokens,
        temperature: opts.temperature,
        signal: opts.signal,
      });
      if (!res.body) throw new ProviderError('provider_error', 'NVIDIA returned an empty response stream.', true);
      const state = await consumeSSE(res.body, {
        signal: opts.signal,
        onDelta: (t) => {
          emitted = true;
          opts.onDelta?.(t);
        },
        onThinking: (t) => {
          emitted = true;
          opts.onThinking?.(t);
        },
      });
      return {
        content: state.content,
        thinking: state.thinkingText,
        model,
        stopped: state.aborted || state.truncated,
        truncated: state.truncated,
        finishReason: state.finishReason,
        tokensIn: state.tokensIn,
        tokensOut: state.tokensOut,
      };
    } catch (e) {
      if (opts.signal?.aborted) {
        return { content: '', thinking: '', model, stopped: true, truncated: false, finishReason: null };
      }
      const perr = normalizeError(e, 'NVIDIA request failed');
      lastErr = perr;
      // Never retry after tokens were shown: that would duplicate output.
      if (emitted || !perr.retryable || attempt === 3) throw perr;
      await sleep(1200 * attempt, opts.signal);
    }
  }
  throw lastErr ?? new ProviderError('provider_error', 'NVIDIA request failed', true);
}

export interface VisionStreamOptions {
  items: VisionContentItem[];
  model?: string;
  effort?: string | null;
  signal?: AbortSignal;
  /** Persona/system instructions; passed as a real system message. */
  system?: string;
  onDelta?: (text: string) => void;
  onThinking?: (text: string) => void;
}

export async function visionStream(opts: VisionStreamOptions): Promise<StreamResult> {
  const model = resolveVisionModel(opts.model);
  return chatStream({
    messages: [
      ...(opts.system ? [{ role: 'system' as const, content: opts.system }] : []),
      { role: 'user', content: opts.items },
    ],
    model,
    effort: opts.effort,
    signal: opts.signal,
    maxTokens: maxTokensFor(opts.effort, model),
    temperature: 0.45,
    onDelta: opts.onDelta,
    onThinking: opts.onThinking,
  });
}

export interface CompleteOptions {
  messages: ChatMessage[];
  model?: string;
  effort?: string | null;
  signal?: AbortSignal;
  json?: boolean;
  maxTokens?: number;
  /** Receives provider-reported token counts when the response includes them. */
  onUsage?: (usage: TokenUsage) => void;
}

export interface TokenUsage {
  prompt: number;
  completion: number;
}

/** Non-streaming completion for utility work (titles, planning, extraction). */
export async function chatComplete(opts: CompleteOptions): Promise<string> {
  const model = resolveModel(opts.model ?? UTILITY_MODEL);
  const messages = opts.json
    ? [
        ...opts.messages.slice(0, -1),
        {
          ...opts.messages[opts.messages.length - 1],
          content: `${opts.messages[opts.messages.length - 1].content}\n\nRespond with valid JSON only. No markdown fences, no commentary.`,
        },
      ]
    : opts.messages;

  let lastErr: ProviderError | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await postChat({
        model,
        messages,
        stream: false,
        effort: opts.effort,
        // Utility work should stay fast and deterministic.
        thinking: false,
        maxTokens: opts.maxTokens ?? 1024,
        temperature: 0.2,
        signal: opts.signal,
      });
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      if (data.usage) {
        opts.onUsage?.({
          prompt: data.usage.prompt_tokens ?? 0,
          completion: data.usage.completion_tokens ?? 0,
        });
      }
      return data.choices?.[0]?.message?.content ?? '';
    } catch (e) {
      if (opts.signal?.aborted) throw new ProviderError('aborted', 'Request aborted', false);
      const perr = normalizeError(e, 'NVIDIA completion failed');
      lastErr = perr;
      if (!perr.retryable || attempt === 3) {
        if (model !== DEFAULT_MODEL) {
          return chatComplete({ ...opts, model: DEFAULT_MODEL });
        }
        throw perr;
      }
      await sleep(1000 * attempt, opts.signal);
    }
  }
  throw lastErr ?? new ProviderError('provider_error', 'NVIDIA completion failed', true);
}

export async function visionComplete(
  items: VisionContentItem[],
  opts: { model?: string; effort?: string | null; signal?: AbortSignal; maxTokens?: number; onUsage?: (usage: TokenUsage) => void } = {},
): Promise<string> {
  const model = resolveVisionModel(opts.model);
  let lastErr: ProviderError | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await postChat({
        model,
        messages: [{ role: 'user', content: items }],
        stream: false,
        effort: opts.effort,
        thinking: false,
        maxTokens: opts.maxTokens ?? 2048,
        temperature: 0.3,
        signal: opts.signal,
      });
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      if (data.usage) {
        opts.onUsage?.({
          prompt: data.usage.prompt_tokens ?? 0,
          completion: data.usage.completion_tokens ?? 0,
        });
      }
      return data.choices?.[0]?.message?.content ?? '';
    } catch (e) {
      if (opts.signal?.aborted) throw new ProviderError('aborted', 'Request aborted', false);
      const perr = normalizeError(e, 'NVIDIA vision request failed');
      lastErr = perr;
      if (!perr.retryable || attempt === 3) throw perr;
      await sleep(1500 * attempt, opts.signal);
    }
  }
  throw lastErr ?? new ProviderError('provider_error', 'NVIDIA vision request failed', true);
}

export async function transcribeAudio(opts: {
  audioBase64: string;
  format: 'wav' | 'mp3' | 'webm' | 'ogg' | 'm4a';
  signal?: AbortSignal;
  onUsage?: (usage: TokenUsage) => void;
}): Promise<{ text: string; model: string }> {
  let lastErr: ProviderError | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${baseUrl()}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey()}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model: OMNI_AUDIO_MODEL,
          messages: [
            {
              role: 'system',
              content:
                'You are a precise speech-to-text transcriber. Output ONLY the exact spoken transcript cleanly with punctuation. If the audio is silent or contains no intelligible speech, output an empty string.',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Transcribe this audio verbatim.' },
                { type: 'input_audio', input_audio: { data: opts.audioBase64, format: opts.format } },
              ],
            },
          ],
          chat_template_kwargs: { thinking: false },
          temperature: 0,
          max_tokens: 1024,
        }),
        signal: opts.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw httpError(res.status, text);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      if (data.usage) {
        opts.onUsage?.({
          prompt: data.usage.prompt_tokens ?? 0,
          completion: data.usage.completion_tokens ?? 0,
        });
      }
      const raw = (data.choices?.[0]?.message?.content ?? '').trim();
      const cleaned = /^(\(?(silence|no speech|empty|inaudible|none)\)?\.?|"")$/i.test(raw) ? '' : raw;
      return { text: cleaned, model: OMNI_AUDIO_MODEL };
    } catch (e) {
      if (opts.signal?.aborted) throw new ProviderError('aborted', 'Request aborted', false);
      const perr = normalizeError(e, 'Audio transcription failed');
      lastErr = perr;
      if (!perr.retryable || attempt === 3) throw perr;
      await sleep(1000 * attempt, opts.signal);
    }
  }
  throw lastErr ?? new ProviderError('provider_error', 'Audio transcription failed', true);
}

export function extractJson<T>(text: string): T | null {
  if (!text) return null;
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.search(/[[{]/);
  if (start === -1) return null;
  const openChar = cleaned[start];
  const closeChar = openChar === '[' ? ']' : '}';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === openChar) depth++;
    else if (c === closeChar) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1)) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export { DEFAULT_MODEL };
