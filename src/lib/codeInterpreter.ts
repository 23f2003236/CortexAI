import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile, readdir, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * Local Python data-analysis runner used by the code-interpreter tool.
 *
 * Security model: the model's code runs in a throw-away directory, with a
 * minimal environment, a hard wall-clock limit and no access to application
 * secrets. This is a single-user local deployment; production installations
 * can disable the tool entirely with CORTEX_CODE_INTERPRETER=0. For hostile
 * multi-tenant environments, run this worker inside a container/VM instead.
 */

export interface CodeDataFile {
  name: string;
  content: string;
}

export interface CodeRunResult {
  ok: boolean;
  code: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  files: string[];
  error?: string;
  /** Files created by the script (small previews). */
  artifacts?: Array<{ name: string; text?: string; dataUrl?: string }>;
}

export function codeInterpreterEnabled(): boolean {
  if (process.env.CORTEX_CODE_INTERPRETER === '0') return false;
  if (process.env.CORTEX_CODE_INTERPRETER === '1') return true;
  return process.env.NODE_ENV !== 'production';
}

function pythonCommand(): string {
  return process.env.CORTEX_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

/** Write extracted attachment text to real files the model can read with pandas. */
export async function materialiseDataFiles(dir: string, files: CodeDataFile[]): Promise<string[]> {
  const names: string[] = [];
  for (const [i, file] of files.entries()) {
    const safe = path.basename(file.name).replace(/[^\w.\- ]+/g, '_').slice(0, 80) || `data_${i + 1}.txt`;
    const target = path.join(dir, safe.includes('.') ? safe : `${safe}.txt`);
    await writeFile(target, file.content, 'utf8');
    names.push(path.basename(target));
  }
  return names;
}

export async function runPython(
  code: string,
  dataFiles: CodeDataFile[] = [],
  opts: { timeoutMs?: number } = {},
): Promise<CodeRunResult> {
  const started = Date.now();
  const cleanCode = code.slice(0, 24_000);
  if (!codeInterpreterEnabled()) {
    return {
      ok: false,
      code: cleanCode,
      stdout: '',
      stderr: '',
      durationMs: 0,
      files: [],
      error: 'Code interpreter is disabled on this server. Set CORTEX_CODE_INTERPRETER=1 to enable it.',
    };
  }

  const base = process.env.CORTEX_CODE_DIR || path.join(process.cwd(), '.data', 'code-runs');
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(path.join(base, 'run-'));
  const timeoutMs = Math.min(Math.max(opts.timeoutMs ?? 15_000, 1_000), 30_000);

  try {
    const dataNames = await materialiseDataFiles(dir, dataFiles);
    const scriptPath = path.join(dir, 'analysis.py');
    const prelude = `# CORTEX local sandbox prelude
import os, sys, json, math, statistics, re
try:
    import pandas as pd
    import numpy as np
except Exception:
    pd = None
    np = None
try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
except Exception:
    plt = None
DATA_FILES = ${JSON.stringify(dataNames)}
cwd = os.getcwd()
_sandbox_root = os.path.normcase(os.path.realpath(cwd))
def _in_sandbox(target):
    try:
        resolved = os.path.normcase(os.path.realpath(os.fspath(target)))
        return resolved == _sandbox_root or resolved.startswith(_sandbox_root + os.sep)
    except Exception:
        return False
def _cortex_audit(event, args):
    if event in ("subprocess.Popen", "os.system", "os.exec", "os.spawn", "os.posix_spawn", "webbrowser.open"):
        raise PermissionError(f"Blocked by sandbox: {event}")
    if event in ("socket.connect", "socket.bind"):
        raise PermissionError("Network access is disabled in the code sandbox")
    if event == "open" and len(args) >= 2:
        path_arg, mode = args[0], str(args[1] or "r")
        if any(m in mode for m in ("w", "a", "x", "+")) and isinstance(path_arg, (str, bytes, os.PathLike)):
            if not _in_sandbox(path_arg):
                raise PermissionError("Writes outside the sandbox directory are disabled")
    if event in ("os.remove", "os.unlink", "os.rmdir", "os.rename", "shutil.rmtree") and len(args) >= 1:
        for p in args[:2]:
            if isinstance(p, (str, bytes, os.PathLike)) and not _in_sandbox(p):
                raise PermissionError("File modifications outside the sandbox directory are disabled")
sys.addaudithook(_cortex_audit)
print("CORTEX_SANDBOX_READY", json.dumps(DATA_FILES))
`;
    await writeFile(scriptPath, `${prelude}\n${cleanCode}\n`, 'utf8');

    const env = {
      NODE_ENV: process.env.NODE_ENV ?? 'production',
      PATH: process.env.PATH,
      Path: process.env.Path,
      SYSTEMROOT: process.env.SYSTEMROOT,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      TEMP: dir,
      TMP: dir,
      HOME: dir,
      USERPROFILE: dir,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      MPLBACKEND: 'Agg',
    };

    const outcome = await new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(/*turbopackIgnore: true*/ pythonCommand(), ['-E', '-B', scriptPath], {
          cwd: dir,
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (e) {
        resolve({ code: null, stdout: '', stderr: e instanceof Error ? e.message : 'Could not start Python', timedOut: false });
        return;
      }
      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (result: { code: number | null; stdout: string; stderr: string; timedOut: boolean }) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      child.stdout?.on('data', (chunk) => {
        if (stdout.length < 240_000) stdout += String(chunk);
      });
      child.stderr?.on('data', (chunk) => {
        if (stderr.length < 80_000) stderr += String(chunk);
      });
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        finish({ code: null, stdout, stderr, timedOut: true });
      }, timeoutMs);
      child.on('error', (err) => {
        clearTimeout(timer);
        finish({ code: null, stdout, stderr: `${stderr}${err.message}`, timedOut: false });
      });
      child.on('close', (exitCode) => {
        clearTimeout(timer);
        finish({ code: exitCode, stdout, stderr, timedOut: false });
      });
    });

    const files = (await readdir(dir)).filter((f) => f !== 'analysis.py' && !f.startsWith('run-'));
    const generated: Array<{ name: string; text?: string; dataUrl?: string }> = [];
    for (const f of files) {
      if (dataNames.includes(f)) continue;
      const lower = f.toLowerCase();
      if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) {
        const buf = await readFile(path.join(dir, f)).catch(() => null);
        if (buf && buf.length <= 1_500_000) {
          const mime = lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
          generated.push({ name: f, dataUrl: `data:${mime};base64,${buf.toString('base64')}` });
        } else generated.push({ name: f });
      } else if (['.txt', '.csv', '.json', '.svg', '.md', '.html'].some((ext) => lower.endsWith(ext))) {
        const text = await readFile(path.join(dir, f), 'utf8').catch(() => '');
        generated.push({ name: f, text: text.slice(0, 20_000) });
      } else {
        generated.push({ name: f });
      }
    }

    let stdout = outcome.stdout.trim();
    if (stdout.startsWith('CORTEX_SANDBOX_READY')) {
      stdout = stdout.split('\n').slice(1).join('\n').trim();
    }
    const ok = outcome.code === 0 && !outcome.timedOut;
    return {
      ok,
      code: cleanCode,
      stdout,
      stderr: outcome.timedOut ? `Execution timed out after ${timeoutMs / 1000}s.` : outcome.stderr.trim(),
      durationMs: Date.now() - started,
      files: generated.map((g) => g.name),
      error: ok ? undefined : outcome.timedOut ? 'Execution timed out.' : 'Python exited with an error.',
      ...(generated.some((g) => g.text || g.dataUrl) ? { artifacts: generated.filter((g) => g.text || g.dataUrl) } : {}),
    } as CodeRunResult;
  } catch (e) {
    return {
      ok: false,
      code: cleanCode,
      stdout: '',
      stderr: '',
      durationMs: Date.now() - started,
      files: [],
      error: e instanceof Error ? e.message : 'The code interpreter failed to start.',
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Convert extracted spreadsheet/CSV text into files pandas can read directly. */
export function dataFilesFromDocs(docs: Array<{ fileName: string; textContent: string | null }>): CodeDataFile[] {
  const out: CodeDataFile[] = [];
  for (const doc of docs) {
    if (!doc.textContent?.trim()) continue;
    const content = doc.textContent.slice(0, 180_000);
    const ext = doc.fileName.toLowerCase().split('.').pop() ?? '';
    const base = doc.fileName.replace(/\.[^.]+$/, '').replace(/[^\w.\- ]+/g, '_').slice(0, 60) || 'data';
    if (['xlsx', 'xls', 'xlsm'].includes(ext)) {
      // extract.ts serialises every worksheet as "# Sheet: <name>" followed by
      // CSV. Split it back into one real CSV per sheet for pandas.
      const sections = content.split(/^# Sheet: (.+)$/m);
      let found = false;
      for (let i = 1; i < sections.length; i += 2) {
        const sheet = (sections[i] ?? 'sheet').replace(/[^\w.\- ]+/g, '_').slice(0, 40);
        const csv = (sections[i + 1] ?? '').trim();
        if (!csv) continue;
        out.push({ name: `${base}-${sheet}.csv`, content: csv });
        found = true;
      }
      if (!found) out.push({ name: `${base}.csv`, content });
    } else if (ext === 'json') {
      out.push({ name: `${base}.json`, content });
    } else if (ext === 'csv') {
      out.push({ name: `${base}.csv`, content });
    } else {
      out.push({ name: `${base}.txt`, content });
    }
    if (out.length >= 6) break;
  }
  return out.slice(0, 6);
}
