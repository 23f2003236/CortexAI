import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';
import { OMNI_AUDIO_MODEL, ProviderError, transcribeAudio } from '@/lib/providers/nvidia';
import { recordUsage } from '@/lib/titles';

export const maxDuration = 60;

type AudioFormat = 'wav' | 'mp3' | 'webm' | 'ogg' | 'm4a';

function detectAudioFormat(base64: string, mimeType?: string): AudioFormat {
  const mime = (mimeType ?? '').toLowerCase();
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mp3') || mime.includes('mpeg')) return 'mp3';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'm4a';
  if (mime.includes('webm')) return 'webm';

  const head = Buffer.from(base64.slice(0, 24), 'base64');
  if (head.subarray(0, 4).toString('ascii') === 'RIFF') return 'wav';
  if (head.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg';
  if (head.subarray(0, 3).toString('ascii') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return 'mp3';
  if (head.subarray(4, 8).toString('ascii') === 'ftyp') return 'm4a';
  return 'wav';
}

/** Speech-to-text (voice dictation) powered natively by NVIDIA Nemotron 3 Nano Omni. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const rl = rateLimit(`asr:${guard.user.id}`, 30, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Rate limit: too many transcriptions per minute.' }, { status: 429 });

  let body: { audioBase64?: string; mimeType?: string; format?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }

  const audioBase64 = (body.audioBase64 ?? '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!audioBase64 || audioBase64.length > 20 * 1024 * 1024) {
    return Response.json({ error: 'Audio payload missing or too large (20MB limit).' }, { status: 400 });
  }

  const explicit = body.format?.toLowerCase();
  const format: AudioFormat =
    explicit === 'wav' || explicit === 'mp3' || explicit === 'webm' || explicit === 'ogg' || explicit === 'm4a'
      ? explicit
      : detectAudioFormat(audioBase64, body.mimeType);

  try {
    const { text, model } = await transcribeAudio({
      audioBase64,
      format,
      onUsage: (usage) => void recordUsage(guard.user.id, 'asr', OMNI_AUDIO_MODEL, usage.prompt, usage.completion),
    });
    return Response.json({ text, model });
  } catch (e) {
    const status = e instanceof ProviderError && e.status ? e.status : 502;
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Transcription failed: ${msg.slice(0, 220)}` }, { status });
  }
}
