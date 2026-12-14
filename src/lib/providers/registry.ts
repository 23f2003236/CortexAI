/**
 * CORTEX model registry.
 *
 * Every entry below has been integration-tested with a live request against
 * the NVIDIA NIM API (OpenAI-compatible chat completions). The UI only lists
 * models from this registry — no fictional or unavailable models.
 *
 * `thinking` marks models that emit reasoning content; `thinkingToggle` marks
 * models that accept `chat_template_kwargs.thinking` to turn reasoning on/off.
 * Vision routing: conversations that include image attachments are served by
 * a vision-capable model automatically.
 */

export type Effort = 'low' | 'medium' | 'high' | 'extended';

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
  vision: boolean;
  thinking: boolean;
  /** Provider accepts chat_template_kwargs.thinking to disable reasoning. */
  thinkingToggle?: boolean;
  contextNote: string;
  /** Approximate context window in tokens (used by the context meter). */
  contextWindow: number;
  speed: 'fast' | 'balanced' | 'thorough';
  /** Largest output budget the provider accepts for this model. */
  maxOutput: number;
}

/**
 * Chat responses get a very large output ceiling so normal answers are not cut
 * off. The provider request is clamped to each model's `maxOutput` and retried
 * with a smaller budget if the endpoint rejects the requested `max_tokens`.
 * `CORTEX_MAX_OUTPUT_TOKENS` can lower the ceiling for local testing.
 */
export const MAX_OUTPUT_TOKENS = 65_536;
export const SAFE_OUTPUT_TOKENS = 32_768;

function configuredOutputCap(): number | null {
  const raw = Number(process.env.CORTEX_MAX_OUTPUT_TOKENS);
  if (!Number.isFinite(raw) || raw < 256) return null;
  return Math.floor(raw);
}

export const MODELS: ModelInfo[] = [
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    name: 'Nemotron 3.5 Super',
    provider: 'NVIDIA',
    description: 'Early-access flagship for agentic reasoning, coding and multimodal work.',
    vision: true,
    thinking: true,
    thinkingToggle: true,
    contextNote: '262K context · text, image, video',
    contextWindow: 262_144,
    speed: 'thorough',
    maxOutput: MAX_OUTPUT_TOKENS,
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    name: 'Nemotron 3 Ultra',
    provider: 'NVIDIA',
    description: '550B hybrid Mamba-Transformer MoE with a 1M-token context window.',
    vision: false,
    thinking: true,
    thinkingToggle: true,
    contextNote: '1M context',
    contextWindow: 1_000_000,
    speed: 'thorough',
    maxOutput: MAX_OUTPUT_TOKENS,
  },
  {
    id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    name: 'Nemotron 3 Nano Omni',
    provider: 'NVIDIA',
    description: 'Omni-modal reasoning model that understands images, video, speech and text.',
    vision: true,
    thinking: true,
    thinkingToggle: true,
    contextNote: 'Omni-modal',
    contextWindow: 131_072,
    speed: 'fast',
    maxOutput: MAX_OUTPUT_TOKENS,
  },
  {
    id: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    name: 'Nemotron 3.5 Lightning',
    provider: 'NVIDIA',
    description: '30B MoE tuned for fast reasoning, tool calling and everyday agentic chat.',
    vision: false,
    thinking: true,
    thinkingToggle: true,
    contextNote: '30B MoE · fast',
    contextWindow: 131_072,
    speed: 'fast',
    maxOutput: MAX_OUTPUT_TOKENS,
  },
  {
    id: 'nvidia/nemotron-3.5-bolt-e4b',
    name: 'Nemotron 3.5 Bolt',
    provider: 'NVIDIA',
    description: 'Compact 4B model for snappy reasoning, tool calls and utility tasks.',
    vision: false,
    thinking: true,
    thinkingToggle: true,
    contextNote: 'Compact 4B',
    contextWindow: 65_536,
    speed: 'fast',
    maxOutput: SAFE_OUTPUT_TOKENS,
  },
  {
    id: 'mistralai/mistral-large-4-1t-a52b',
    name: 'Mistral Large 4',
    provider: 'Mistral AI',
    description: '1T-parameter flagship for deep reasoning, writing and analysis.',
    vision: false,
    thinking: true,
    contextNote: '1T MoE',
    contextWindow: 131_072,
    speed: 'thorough',
    maxOutput: SAFE_OUTPUT_TOKENS,
  },
];

export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const VISION_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const UTILITY_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b'; // titles, query planning, JSON tasks
/** Sentinel model id: the server picks the best model for each turn. */
export const AUTO_MODEL = 'auto';

/**
 * Rules-based auto router. It intentionally favours predictable quality:
 * vision work goes to the multimodal flagship, research/long context to the
 * 1M-token Ultra, code/analysis to Super, and short/everyday turns to the
 * fast Lightning model.
 */
export function routeModel(input: {
  content: string;
  hasImages?: boolean;
  research?: boolean;
  webSearch?: boolean;
  codeInterpreter?: boolean;
  historyChars?: number;
}): string {
  if (input.hasImages) return VISION_MODEL;
  if (input.research || input.content.length + (input.historyChars ?? 0) > 160_000) {
    return 'nvidia/nemotron-3-ultra-550b-a55b';
  }
  const text = input.content.toLowerCase();
  if (input.codeInterpreter || /\b(code|coding|debug|typescript|javascript|python|react|sql|algorithm|regex|api|database)\b/.test(text)) {
    return DEFAULT_MODEL;
  }
  if (input.content.length < 240 && /^(hi|hello|hey|thanks|thank you|good (morning|afternoon|evening|night)|bye|ok|okay|cool)\b/.test(text.trim())) {
    return 'nvidia/nemotron-3.5-lightning-30b-a3b';
  }
  if (input.webSearch || input.content.length > 3000) return DEFAULT_MODEL;
  return 'nvidia/nemotron-3.5-lightning-30b-a3b';
}

export function getModel(id?: string | null): ModelInfo {
  // Unknown / retired ids fall back to the default model so a stored
  // conversation can never send an invalid model id.
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}

/** Human-readable label for stored message metadata. */
export function modelLabel(id?: string | null): string {
  if (!id) return '';
  return getModel(id).name;
}

/** Whether this effort level should enable provider reasoning. */
export function thinkingFor(effort?: string | null): boolean {
  return effort !== 'low';
}

/**
 * Output token budget for a chat turn.
 *
 * Effort changes how much reasoning a model spends, not how much text the user
 * is allowed to receive. Every chat model therefore gets its largest supported
 * output budget. The provider adapter clamps this to the model's `maxOutput`
 * and falls back to a smaller budget if the endpoint rejects the request.
 */
export function maxTokensFor(effort?: string | null, model?: string | null): number {
  const configured = configuredOutputCap();
  const modelCap = getModel(model).maxOutput;
  const budget = Math.min(configured ?? MAX_OUTPUT_TOKENS, modelCap);
  return effort === 'low' ? Math.min(budget, SAFE_OUTPUT_TOKENS) : budget;
}
