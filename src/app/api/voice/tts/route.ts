import { spawn } from 'node:child_process';
import { requireUser, sameOrigin } from '@/lib/auth';
import { rateLimit } from '@/lib/ratelimit';

/** Synthesize speech WAV locally on Windows using System.Speech via stdin (zero shell interpolation). */
function synthesizeWindowsWav(text: string): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const psScript = [
      'Add-Type -AssemblyName System.Speech',
      '$inputText = [Console]::In.ReadToEnd()',
      '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$ms = New-Object System.IO.MemoryStream',
      '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 22050, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)',
      '$synth.SetOutputToAudioStream($ms, $fmt)',
      '$synth.Speak($inputText)',
      '$pcm = $ms.ToArray()',
      '$synth.Dispose()',
      '[Console]::Out.Write([Convert]::ToBase64String($pcm))',
    ].join('; ');

    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Speech synthesis timed out'));
    }, 15_000);

    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        return reject(new Error(Buffer.concat(err).toString('utf8').slice(0, 200) || `TTS exited ${code}`));
      }
      const b64 = Buffer.concat(out).toString('utf8').trim();
      if (!b64) return reject(new Error('Empty speech audio'));
      const pcm = Buffer.from(b64, 'base64');
      const hdr = Buffer.alloc(44);
      hdr.write('RIFF', 0);
      hdr.writeUInt32LE(36 + pcm.length, 4);
      hdr.write('WAVEfmt ', 8);
      hdr.writeUInt32LE(16, 16);
      hdr.writeUInt16LE(1, 20);
      hdr.writeUInt16LE(1, 22);
      hdr.writeUInt32LE(22050, 24);
      hdr.writeUInt32LE(44100, 28);
      hdr.writeUInt16LE(2, 32);
      hdr.writeUInt16LE(16, 34);
      hdr.write('data', 36);
      hdr.writeUInt32LE(pcm.length, 40);
      resolve(Buffer.concat([hdr, pcm]));
    });

    child.stdin.end(text, 'utf8');
  });
}

/** Text-to-speech endpoint (optional external endpoint, native Windows SAPI WAV, or graceful browser fallback). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: 'Cross-origin request rejected' }, { status: 403 });
  const guard = await requireUser(req);
  if ('response' in guard) return guard.response;

  const rl = rateLimit(`tts:${guard.user.id}`, 30, 60 * 1000);
  if (!rl.ok) return Response.json({ error: 'Rate limit: too many speech requests per minute.' }, { status: 429 });

  let body: { text?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid body' }, { status: 400 });
  }
  const text = (body.text ?? '').slice(0, 4000).trim();
  if (!text) return Response.json({ error: 'Text is required' }, { status: 400 });

  const customTtsUrl = process.env.CORTEX_TTS_URL?.trim();
  if (customTtsUrl) {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (process.env.CORTEX_TTS_KEY?.trim()) {
        headers.Authorization = `Bearer ${process.env.CORTEX_TTS_KEY.trim()}`;
      }
      const res = await fetch(customTtsUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ input: text, model: process.env.CORTEX_TTS_MODEL || 'tts-1', voice: 'alloy', response_format: 'wav' }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > 0) {
          return new Response(new Uint8Array(bytes), {
            headers: { 'Content-Type': res.headers.get('content-type') || 'audio/wav', 'Cache-Control': 'no-store' },
          });
        }
      }
    } catch {
      // fall through to local/browser speech
    }
  }

  if (process.platform === 'win32') {
    try {
      const wav = await synthesizeWindowsWav(text);
      return new Response(new Uint8Array(wav), {
        headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return Response.json({ error: `Speech synthesis failed: ${msg.slice(0, 180)}` }, { status: 502 });
    }
  }

  return Response.json({ fallback: 'browser' }, { status: 501 });
}
