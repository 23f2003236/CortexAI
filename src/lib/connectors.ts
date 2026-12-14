import { prisma } from './db';
import { safeFetch, validatePublicUrl } from './providers/search';
import { chatComplete, extractJson, type TokenUsage } from './providers/nvidia';

export interface SafeConnectorDto {
  id: string;
  name: string;
  type: 'github' | 'webhook' | 'mcp';
  url: string;
  hasToken: boolean;
  config: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export function serializeConnector(c: {
  id: string;
  name: string;
  type: string;
  url: string;
  token: string | null;
  config: string | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}): SafeConnectorDto {
  let config: Record<string, unknown> = {};
  if (c.config) {
    try {
      const parsed = JSON.parse(c.config);
      if (parsed && typeof parsed === 'object') config = parsed as Record<string, unknown>;
    } catch {
      config = {};
    }
  }
  return {
    id: c.id,
    name: c.name,
    type: (c.type === 'github' || c.type === 'webhook' || c.type === 'mcp' ? c.type : 'webhook'),
    url: c.url,
    hasToken: Boolean(c.token),
    config,
    enabled: c.enabled,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function parseGitHubRepo(input: string): { owner: string; repo: string } | null {
  const cleaned = input.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const validPart = (s: string) => s !== '.' && s !== '..' && !s.includes('..');
  const short = /^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/.exec(cleaned);
  if (short && validPart(short[1]) && validPart(short[2])) return { owner: short[1], repo: short[2] };
  try {
    const u = validatePublicUrl(cleaned);
    if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
    const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length >= 2 && parts[0] && parts[1] && validPart(parts[0]) && validPart(parts[1])) {
      return { owner: parts[0], repo: parts[1] };
    }
  } catch {
    return null;
  }
  return null;
}

export function normalizeConnectorUrl(type: 'github' | 'webhook' | 'mcp', rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (type === 'github') {
    const repo = parseGitHubRepo(trimmed);
    if (!repo) throw new Error('Enter a GitHub repository as owner/repo or https://github.com/owner/repo');
    return `https://github.com/${repo.owner}/${repo.repo}`;
  }
  return validatePublicUrl(trimmed).toString();
}

function timeoutSignal(ms = 15_000, parent?: AbortSignal): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Connector request timed out')), ms);
  parent?.addEventListener('abort', () => controller.abort(parent.reason), { once: true });
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  return controller.signal;
}

async function githubFetch(apiPath: string, token: string | null, parent?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CORTEX-5-Connector',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const { res } = await safeFetch(`https://api.github.com${apiPath}`, {
    headers,
    signal: timeoutSignal(15_000, parent),
  });
  return res;
}

interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

async function callMcpRpc(
  url: string,
  method: string,
  params: Record<string, unknown>,
  token: string | null,
  parent?: AbortSignal,
): Promise<unknown> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const { res } = await safeFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
    signal: timeoutSignal(15_000, parent),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`MCP server responded ${res.status}: ${text.slice(0, 240)}`);
  let parsed: { result?: unknown; error?: { message?: string } };
  try {
    parsed = JSON.parse(text) as { result?: unknown; error?: { message?: string } };
  } catch {
    throw new Error(`MCP server returned non-JSON response: ${text.slice(0, 160)}`);
  }
  if (parsed.error) throw new Error(parsed.error.message ?? 'MCP JSON-RPC error');
  return parsed.result;
}

/** Verify a connector's live connectivity & return metadata / discovered tools. */
export async function testConnector(connector: {
  type: string;
  url: string;
  token: string | null;
  config: string | null;
}): Promise<{ ok: boolean; summary: string; tools?: McpTool[] }> {
  if (connector.type === 'github') {
    const repo = parseGitHubRepo(connector.url);
    if (!repo) return { ok: false, summary: 'Invalid GitHub repository target' };
    const res = await githubFetch(`/repos/${repo.owner}/${repo.repo}`, connector.token);
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      return { ok: false, summary: `GitHub API returned ${res.status}: ${msg.slice(0, 160)}` };
    }
    const data = (await res.json()) as {
      full_name?: string;
      description?: string;
      stargazers_count?: number;
      default_branch?: string;
      private?: boolean;
    };
    return {
      ok: true,
      summary: `Connected to ${data.full_name ?? `${repo.owner}/${repo.repo}`} (${data.default_branch ?? 'main'}, ★ ${data.stargazers_count ?? 0}${data.private ? ', private' : ''}).`,
    };
  }

  if (connector.type === 'mcp') {
    const res = (await callMcpRpc(connector.url, 'tools/list', {}, connector.token)) as { tools?: McpTool[] } | null;
    const tools = Array.isArray(res?.tools) ? res!.tools : [];
    return {
      ok: true,
      summary: tools.length > 0 ? `MCP endpoint reachable (${tools.length} tool(s): ${tools.map((t) => t.name).slice(0, 6).join(', ')}).` : 'MCP endpoint reachable (0 tools advertised).',
      tools,
    };
  }

  // Webhook check
  let cfg: { method?: string } = {};
  if (connector.config) {
    try {
      cfg = JSON.parse(connector.config) as { method?: string };
    } catch {
      cfg = {};
    }
  }
  const method = cfg.method === 'GET' ? 'GET' : 'POST';
  const headers: Record<string, string> = { Accept: 'application/json, text/plain' };
  if (connector.token) headers.Authorization = `Bearer ${connector.token}`;
  if (method === 'POST') headers['Content-Type'] = 'application/json';
  const { res } = await safeFetch(connector.url, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify({ event: 'ping', source: 'cortex5' }) : undefined,
    signal: timeoutSignal(12_000),
  });
  return {
    ok: res.ok,
    summary: res.ok ? `Webhook responded HTTP ${res.status}.` : `Webhook responded HTTP ${res.status}.`,
  };
}

/** Run selected active connectors for a single chat turn and return context markdown. */
export async function runConnectorsForTurn(opts: {
  userId: string;
  connectorIds: string[];
  query: string;
  signal: AbortSignal;
  onStatus?: (label: string, detail?: string) => void;
  onUsage?: (usage: TokenUsage) => void;
}): Promise<{ context: string; used: Array<{ id: string; name: string; type: string; ok: boolean }> }> {
  const uniqueIds = Array.from(new Set(opts.connectorIds)).slice(0, 3);
  if (uniqueIds.length === 0) return { context: '', used: [] };

  const connectors = await prisma.connector.findMany({
    where: { id: { in: uniqueIds }, userId: opts.userId, enabled: true },
  });
  if (connectors.length === 0) return { context: '', used: [] };

  const blocks: string[] = [];
  const used: Array<{ id: string; name: string; type: string; ok: boolean }> = [];

  for (const c of connectors) {
    if (opts.signal.aborted) break;
    opts.onStatus?.(`Running connector: ${c.name}`, c.type.toUpperCase());

    try {
      if (c.type === 'github') {
        const repo = parseGitHubRepo(c.url);
        if (!repo) throw new Error('Invalid repository URL');
        const [metaRes, readmeRes, issuesRes] = await Promise.all([
          githubFetch(`/repos/${repo.owner}/${repo.repo}`, c.token, opts.signal),
          githubFetch(`/repos/${repo.owner}/${repo.repo}/readme`, c.token, opts.signal),
          githubFetch(`/repos/${repo.owner}/${repo.repo}/issues?state=open&per_page=8`, c.token, opts.signal),
        ]);
        if (!metaRes.ok) throw new Error(`GitHub returned ${metaRes.status}`);
        const meta = (await metaRes.json()) as {
          full_name: string;
          description?: string;
          language?: string;
          stargazers_count?: number;
          default_branch?: string;
        };
        let readmeText = '';
        if (readmeRes.ok) {
          const rj = (await readmeRes.json()) as { content?: string; encoding?: string };
          if (rj.content && rj.encoding === 'base64') {
            readmeText = Buffer.from(rj.content.replace(/\n/g, ''), 'base64').toString('utf8').slice(0, 4500);
          }
        }
        let issueLines = '';
        if (issuesRes.ok) {
          const issues = (await issuesRes.json()) as Array<{ number: number; title: string; state: string; html_url: string }>;
          if (Array.isArray(issues) && issues.length > 0) {
            issueLines = issues.map((it) => `- #${it.number} [${it.state}] ${it.title} (${it.html_url})`).join('\n');
          }
        }
        blocks.push(
          `### Connector: ${c.name} (GitHub · ${meta.full_name})\n` +
            `Language: ${meta.language ?? 'unknown'} · Branch: ${meta.default_branch ?? 'main'} · Stars: ${meta.stargazers_count ?? 0}\n` +
            (meta.description ? `Description: ${meta.description}\n` : '') +
            (issueLines ? `\nOpen issues/PRs:\n${issueLines}\n` : '') +
            (readmeText ? `\nREADME excerpt:\n${readmeText}\n` : ''),
        );
        used.push({ id: c.id, name: c.name, type: c.type, ok: true });
      } else if (c.type === 'mcp') {
        const list = (await callMcpRpc(c.url, 'tools/list', {}, c.token, opts.signal)) as { tools?: McpTool[] } | null;
        const tools = Array.isArray(list?.tools) ? list!.tools : [];
        if (tools.length === 0) {
          blocks.push(`### Connector: ${c.name} (MCP)\nConnected, but the server exposed 0 tools.`);
          used.push({ id: c.id, name: c.name, type: c.type, ok: true });
          continue;
        }
        let chosenName = tools[0].name;
        let chosenArgs: Record<string, unknown> = { query: opts.query };
        try {
          const planRaw = await chatComplete({
            messages: [
              {
                role: 'system',
                content:
                  'Choose the best MCP tool and arguments for the user request. Return strict JSON: {"tool": "<name>", "arguments": { ... }}.',
              },
              {
                role: 'user',
                content: `Available tools:\n${JSON.stringify(tools.slice(0, 20), null, 2)}\n\nUser request: ${opts.query.slice(0, 1000)}`,
              },
            ],
            json: true,
            signal: opts.signal,
            onUsage: opts.onUsage,
          });
          const plan = extractJson<{ tool?: string; arguments?: Record<string, unknown> }>(planRaw);
          if (plan?.tool && tools.some((t) => t.name === plan.tool)) {
            chosenName = plan.tool;
            if (plan.arguments && typeof plan.arguments === 'object') chosenArgs = plan.arguments;
          }
        } catch {
          // fall back to first tool with { query }
        }
        const callResult = await callMcpRpc(c.url, 'tools/call', { name: chosenName, arguments: chosenArgs }, c.token, opts.signal);
        blocks.push(
          `### Connector: ${c.name} (MCP tool \`${chosenName}\`)\n` +
            `${typeof callResult === 'string' ? callResult : JSON.stringify(callResult, null, 2)}`.slice(0, 7000),
        );
        used.push({ id: c.id, name: c.name, type: c.type, ok: true });
      } else {
        // Webhook
        let cfg: { method?: string } = {};
        if (c.config) {
          try {
            cfg = JSON.parse(c.config) as { method?: string };
          } catch {
            cfg = {};
          }
        }
        const method = cfg.method === 'GET' ? 'GET' : 'POST';
        const headers: Record<string, string> = { Accept: 'application/json, text/plain' };
        if (c.token) headers.Authorization = `Bearer ${c.token}`;
        if (method === 'POST') headers['Content-Type'] = 'application/json';
        const { res } = await safeFetch(c.url, {
          method,
          headers,
          body: method === 'POST' ? JSON.stringify({ query: opts.query, source: 'cortex5' }) : undefined,
          signal: timeoutSignal(15_000, opts.signal),
        });
        const bodyText = (await res.text()).slice(0, 7000);
        blocks.push(`### Connector: ${c.name} (Webhook HTTP ${res.status})\n${bodyText || '(Empty response)'}`);
        used.push({ id: c.id, name: c.name, type: c.type, ok: res.ok });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connector failed';
      blocks.push(`### Connector: ${c.name} (Error)\n${msg}`);
      used.push({ id: c.id, name: c.name, type: c.type, ok: false });
    }
  }

  return {
    context: blocks.length > 0 ? `## Connected tool results\n${blocks.join('\n\n')}` : '',
    used,
  };
}
