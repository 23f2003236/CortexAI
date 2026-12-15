import { sseStream } from '@/lib/sse';
import { runEngine } from '@/lib/chatEngine';
import { sameOrigin, getSessionUser } from '@/lib/auth';
import { rateLimit, clientIp } from '@/lib/ratelimit';
import { looksLikeMemoryRequest } from '@/lib/memory';

export const maxDuration = 300;

/**
 * Incognito chat: fully ephemeral.
 *
 * Retention policy (surfaced in the UI): nothing in this route is written to
 * the database or to disk. Message history for the active session lives only
 * in the browser tab's memory; uploads are sent as transient base64 payloads
 * held in RAM for the duration of the request and never persisted. Provider
 * processing of request data is governed by the configured provider's privacy
 * policy and API terms — CORTEX makes no claim about upstream retention.
 *
 * Caps keep requests bounded: 40 history messages, 20 images, 8MB per image,
 * 60k characters per message.
 */

interface IncognitoImage {
  id: string;
  name: string;
  mimeType: string;
  base64: string;
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  // Incognito requires a valid account (it is ephemeral, not anonymous access)
  const user = await getSessionUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });

  const rl = rateLimit(`incognito:${clientIp(req)}`, 15, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Rate limit: too many incognito messages. Please wait a moment.' }, { status: 429 });

  let body: {
    content?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    images?: IncognitoImage[];
    webSearch?: boolean;
    research?: boolean;
    codeInterpreter?: boolean;
    effort?: string | null;
    model?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }

  const content = (body.content ?? '').slice(0, 60_000);
  if (!content.trim()) return Response.json({ error: 'Message is empty' }, { status: 400 });

  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-40)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content.slice(0, 30_000) }));

  const rawImages = Array.isArray(body.images) ? body.images.slice(0, 20) : [];
  const images: Array<{ id: string; name: string; mimeType: string; base64: string }> = [];
  let totalImageBytes = 0;
  for (const img of rawImages) {
    if (!img || typeof img.base64 !== 'string' || typeof img.mimeType !== 'string') continue;
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(img.mimeType.toLowerCase())) continue;
    const size = Math.floor((img.base64.length * 3) / 4);
    if (size > 8 * 1024 * 1024) continue;
    totalImageBytes += size;
    if (totalImageBytes > 80 * 1024 * 1024) break;
    images.push({ id: String(img.id ?? '').slice(0, 40) || `img${images.length}`, name: String(img.name ?? 'image').slice(0, 120), mimeType: img.mimeType, base64: img.base64 });
  }

  return sseStream(async (send, signal) => {
    try {
      send({ type: 'start', ephemeral: true });
      const engineResult = await runEngine(
        {
          userContent: content,
          history,
          imageAttachments: images.map((i) => ({ id: i.id, fileName: i.name, mimeType: i.mimeType, storagePath: '', inlineBase64: i.base64 })),
          docAttachments: [],
          webSearch: Boolean(body.webSearch),
          research: Boolean(body.research),
          codeInterpreter: Boolean(body.codeInterpreter),
          effort: body.effort ?? null,
          model: body.model ?? null,
          systemParts: [
            ...(user.customInstructions ? [{ label: 'User custom instructions', text: user.customInstructions }] : []),
            ...(looksLikeMemoryRequest(content)
              ? [{
                  label: 'Incognito memory',
                  text: 'This is an incognito session. Nothing is saved to long-term memory, history or disk. If the user asks you to remember something, you may use it only for this session, but clearly say it will not be saved after the session ends. Never promise that it will be remembered in future conversations.',
                }]
              : []),
          ],
          knowledgeContext: null,
          signal,
        },
        (e) => send(e as unknown as Record<string, unknown>),
      );
      send({
        type: 'done',
        ephemeral: true,
        stopped: engineResult.stopped,
        truncated: engineResult.truncated,
        finishReason: engineResult.finishReason ?? null,
        model: engineResult.model,
        vision: engineResult.vision,
        codeRun: engineResult.codeRun,
      });
    } catch (e) {
      send({ type: 'error', message: e instanceof Error ? e.message : 'Incognito chat failed' });
      send({ type: 'done', failed: true });
    }
  }, req.signal);
}
