/**
 * SSE helpers for Next.js route handlers.
 * Events: { type: string; ... } encoded as `data: {json}\n\n` frames.
 */

export interface SSEWriter {
  send: (event: Record<string, unknown>) => void;
  close: () => void;
  closed: boolean;
}

export function sseStream(
  handler: (write: SSEWriter['send'], signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
  heartbeatMs = 4000,
): Response {
  const encoder = new TextEncoder();
  let closed = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // Flush an immediate comment frame so CDN/edge proxies commit to unbuffered SSE right away.
      try {
        controller.enqueue(encoder.encode(`: connected\n\n`));
      } catch {
        closed = true;
      }
      const send: SSEWriter['send'] = (event) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };
      heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            closed = true;
          }
        }
      }, heartbeatMs);

      const cleanup = () => {
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      signal.addEventListener('abort', cleanup, { once: true });

      try {
        await handler(send, signal);
      } catch (e) {
        if (!closed && !signal.aborted) {
          send({ type: 'error', message: e instanceof Error ? e.message : 'Stream failed' });
        }
      } finally {
        cleanup();
      }
    },
    cancel() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
