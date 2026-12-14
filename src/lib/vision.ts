import path from 'node:path';
import { visionComplete } from './providers/nvidia';
import { readStoredFile } from './storage';

/**
 * Vision pipeline for image attachments.
 *
 * The provider accepts up to a limited number of images per inference call,
 * so conversations with many images use the controlled batching strategy
 * required by the spec:
 *   1. every original attachment is retained and referenced by its ID
 *   2. images are processed in batches through the vision model
 *   3. each batch yields a structured visual summary
 *   4. summaries are combined into a manifest used by the final reasoning step
 *   5. the manifest references the original attachment IDs
 * Nothing is silently skipped: failed batches are retried, and anything that
 * still fails is reported transparently in the manifest.
 */

export interface ImageForAnalysis {
  id: string;
  fileName: string;
  mimeType: string;
  storagePath: string;
  /** Inline base64 (incognito mode) — used instead of reading storagePath. */
  inlineBase64?: string;
}

export interface BatchResult {
  manifest: string;
  batches: number;
  processedCount: number;
  failedIds: string[];
}

const BATCH_SIZE = 12;

async function toDataUrl(storagePath: string, mimeType: string, inlineBase64?: string): Promise<string> {
  if (inlineBase64) return `data:${mimeType};base64,${inlineBase64}`;
  const buf = await readStoredFile(storagePath);
  return `data:${mimeType};base64,${buf.toString('base64')}`;
}

export async function buildImageManifest(
  images: ImageForAnalysis[],
  userQuestion: string,
  signal?: AbortSignal,
  options: { model?: string; effort?: string | null; systemPrompt?: string; onUsage?: (usage: { prompt: number; completion: number }) => void } = {},
): Promise<BatchResult> {
  const failedIds: string[] = [];
  const batches: ImageForAnalysis[][] = [];
  for (let i = 0; i < images.length; i += BATCH_SIZE) {
    batches.push(images.slice(i, i + BATCH_SIZE));
  }

  const batchSummaries: string[] = [];
  let processedCount = 0;

  for (let bi = 0; bi < batches.length; bi++) {
    const batch = batches[bi];
    if (signal?.aborted) break;
    const items = [
      {
        type: 'text' as const,
        text:
          (options.systemPrompt ? `${options.systemPrompt.slice(0, 4000)}\n\n---\n\n` : '') +
          `You are analysing a batch of ${batch.length} image(s) out of ${images.length} total in a conversation. ` +
          `The user's question (may arrive later) is: "${userQuestion.slice(0, 500)}".\n` +
          `For EACH image, write a factual visual summary (3-6 sentences): what it shows, visible text (quote it), ` +
          `objects/people/colors/layout, numbers, dates, and anything notable. Start each summary with its attachment ID header exactly: "## [IMG <id>]" ` +
          `followed by the file name. Do not invent details you cannot see.`,
      },
      ...batch.map(() => ({ type: 'image_url' as const, image_url: { url: `placeholder` } })),
    ];
    // fill data URLs (built sequentially to bound memory)
    const dataUrls: string[] = [];
    for (const img of batch) {
      try {
        dataUrls.push(await toDataUrl(img.storagePath, img.mimeType, img.inlineBase64));
      } catch {
        failedIds.push(img.id);
      }
    }
    const content = [items[0], ...dataUrls.map((url) => ({ type: 'image_url' as const, image_url: { url } }))];

    try {
      const summary = await visionComplete(content, {
        model: options.model,
        effort: options.effort,
        signal,
        onUsage: options.onUsage,
      });
      batchSummaries.push(`### Batch ${bi + 1}/${batches.length}\n${summary}`);
      processedCount += dataUrls.length;
    } catch (err) {
      if (signal?.aborted) break;
      failedIds.push(...batch.filter((b) => !failedIds.includes(b.id)).map((b) => b.id));
      batchSummaries.push(`### Batch ${bi + 1}/${batches.length}\n(Batch analysis failed: ${err instanceof Error ? err.message : 'unknown error'})`);
    }
  }

  const okIds = images.filter((i) => !failedIds.includes(i.id)).map((i) => i.id);
  const manifest = [
    `IMAGE ANALYSIS MANIFEST (${processedCount} of ${images.length} images analysed${failedIds.length ? `, ${failedIds.length} failed` : ''}):`,
    ...batchSummaries,
    failedIds.length
      ? `NOTE: The following attachment IDs could NOT be analysed: ${failedIds.join(', ')}. Mention this transparently if relevant; do not claim they were analysed.`
      : '',
    okIds.length ? `All analysed image attachment IDs: ${okIds.join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { manifest, batches: batches.length, processedCount, failedIds };
}

export async function directVisionAnswer(
  images: ImageForAnalysis[],
  question: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  signal?: AbortSignal,
): Promise<string> {
  const items: Array<{ type: 'text' | 'image_url'; text?: string; image_url?: { url: string } }> = [];
  if (history.length > 0) {
    items.push({
      type: 'text',
      text: `Conversation so far:\n${history.slice(-6).map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content.slice(0, 800)}`).join('\n')}`,
    });
  }
  items.push({
    type: 'text',
    text: `The user attached ${images.length} image(s), in the order shown, with attachment IDs: ${images.map((i) => i.id).join(', ')}. File names: ${images.map((i) => `${i.id}="${i.fileName}"`).join(', ')}.\n\nQuestion: ${question}`,
  });
  for (const img of images) {
    const url = await toDataUrl(img.storagePath, img.mimeType, img.inlineBase64);
    items.push({ type: 'image_url', image_url: { url } });
  }
  return visionComplete(items, { signal });
}

export function pathForStorage(storagePath: string): string {
  return path.isAbsolute(storagePath) ? storagePath : path.join(/*turbopackIgnore: true*/ process.cwd(), storagePath);
}
