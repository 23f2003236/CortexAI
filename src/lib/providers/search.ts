import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export class ProviderError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function normalizeErrorFallback(e: unknown, context: string): ProviderError {
  const msg = e instanceof Error ? e.message : String(e);
  if (/429|rate.?limit|too many/i.test(msg)) return new ProviderError('rate_limited', 'The search service is rate limiting requests. Please retry shortly.');
  if (/invalid url|private or blocked|credentials/i.test(msg)) return new ProviderError('invalid_url', msg);
  return new ProviderError('search_error', `${context}: ${msg.slice(0, 300)}`);
}

export interface WebSearchResult {
  url: string;
  title: string;
  snippet: string;
  hostName: string;
  date: string;
  rank: number;
}

export interface PageContent {
  url: string;
  title: string;
  text: string;
  publishedTime?: string;
  truncated: boolean;
}

const MAX_PAGE_CHARS = 14_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withRetry<T>(fn: () => Promise<T>, context: string, attempts = 3): Promise<T> {
  let lastErr: unknown = null;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      const retryable = /429|rate.?limit|too many|status 5\d\d|timeout|network/i.test(msg);
      if (!retryable || i === attempts) break;
      await sleep(2000 * i);
    }
  }
  throw normalizeErrorFallback(lastErr, context);
}

// ---------- SSRF protection for user-supplied URLs ----------

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /^localhost\.$/i,
  /\.internal$/i,
  /\.local$/i,
  /\.localhost$/i,
  /^metadata\./i,
  /^instance-data$/i,
];

function ipv4ToBytes(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4) return null;
  if (!parts.every((p) => /^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  // Support shorthand forms (127.1, 10.0.1 …) used to evade naive filters.
  while (nums.length < 4) {
    const last = nums.pop() as number;
    const width = 4 - nums.length;
    const max = 256 ** width;
    if (last >= max) return null;
    for (let i = width - 1; i >= 0; i--) nums.push(Math.floor(last / 256 ** i) % 256);
  }
  return nums;
}

function privateIPv4(bytes: number[]): boolean {
  const [a, b, c] = bytes;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

function privateIPv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase().split('%')[0];
  if (h === '::' || h === '::1') return true;
  // IPv4-mapped / -compatible addresses (::ffff:127.0.0.1, ::127.0.0.1)
  const mapped = /(?:^|:)((?:\d{1,3}\.){3}\d{1,3})$/.exec(h);
  if (mapped) {
    const bytes = ipv4ToBytes(mapped[1]);
    if (bytes && privateIPv4(bytes)) return true;
  }
  const first = parseInt(h.split(':')[0] || '0', 16);
  if (!Number.isFinite(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (h.startsWith('2001:db8')) return true; // documentation
  if (h.startsWith('64:ff9b')) return true; // NAT64
  return false;
}

function hostIsPrivate(host: string): boolean {
  const clean = host.toLowerCase().replace(/\.$/, '');
  if (clean.startsWith('[') || clean.includes(':')) return privateIPv6(clean);
  const v4 = ipv4ToBytes(clean);
  if (v4) return privateIPv4(v4);
  return BLOCKED_HOST_PATTERNS.some((p) => p.test(clean));
}

export function validatePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http(s) URLs are allowed');
  }
  if (url.username || url.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }
  if (!url.hostname) throw new Error('Invalid URL');
  // URL parsing normalises decimal/hex/octal IPv4 and IPv4-mapped IPv6, so the
  // hostname check below sees the real destination.
  if (hostIsPrivate(url.hostname)) {
    throw new Error('This URL points to a private or blocked address');
  }
  return url;
}

/** Resolve the hostname and reject if ANY returned address is private. This
 *  closes DNS names that point at loopback/metadata endpoints. */
async function assertPublicHost(url: URL): Promise<void> {
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return;
  let addresses: Array<{ address: string }>;
  try {
    addresses = await Promise.race([
      lookup(url.hostname, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS lookup timed out')), 5000)),
    ]);
  } catch {
    throw new Error('Could not resolve this URL');
  }
  if (!addresses.length) throw new Error('Could not resolve this URL');
  for (const { address } of addresses) {
    if (isIP(address) && hostIsPrivate(address)) {
      throw new Error('This URL points to a private or blocked address');
    }
  }
}

/** Fetch a user-supplied URL with manual redirect handling: every hop is
 *  re-validated (protocol, credentials, IP ranges) before it is followed. */
export async function safeFetch(rawUrl: string, init: RequestInit): Promise<{ res: Response; url: string }> {
  let current = validatePublicUrl(rawUrl);
  for (let hop = 0; hop <= 4; hop++) {
    await assertPublicHost(current);
    const res = await fetch(current.toString(), { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { res, url: current.toString() };
      res.body?.cancel().catch(() => {});
      if (hop === 4) throw new Error('Too many redirects');
      current = validatePublicUrl(new URL(location, current).toString());
      continue;
    }
    return { res, url: current.toString() };
  }
  throw new Error('Too many redirects');
}

// ---------- real web search ----------

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function timeoutSignal(ms: number): AbortSignal {
  const factory = (AbortSignal as unknown as { timeout?: (n: number) => AbortSignal }).timeout;
  if (factory) return factory.call(AbortSignal, ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function unwrapDdgUrl(href: string): string | null {
  let h = decodeEntities(href).trim();
  if (h.startsWith('//')) h = `https:${h}`;
  else if (h.startsWith('/')) h = `https://duckduckgo.com${h}`;
  try {
    const url = new URL(h);
    if (/(^|\.)duckduckgo\.com$/i.test(url.hostname) && url.pathname.startsWith('/l/')) {
      const target = url.searchParams.get('uddg');
      if (target) return decodeURIComponent(target);
    }
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
  } catch {
    // ignore malformed result links
  }
  return null;
}

/** Keyless web search using DuckDuckGo HTML endpoints. */
async function duckDuckGoSearch(query: string, num: number, recencyDays?: number): Promise<WebSearchResult[]> {
  const df =
    recencyDays && recencyDays <= 1
      ? '&df=d'
      : recencyDays && recencyDays <= 7
        ? '&df=w'
        : recencyDays && recencyDays <= 31
          ? '&df=m'
          : '';
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}${df}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
    signal: timeoutSignal(20_000),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`Web search failed (${res.status})`);
  const html = await res.text();

  const anchors = html.match(/<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*>[\s\S]*?<\/a>/gi) ?? [];
  const snippetMatches = html.matchAll(/<(a|div)\b[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/\1>/gi);
  const snippets = Array.from(snippetMatches, (m) => stripTags(m[2]));

  const out: WebSearchResult[] = [];
  const seen = new Set<string>();
  for (const [i, anchor] of anchors.entries()) {
    const href = /href="([^"]+)"/i.exec(anchor)?.[1];
    if (!href) continue;
    const target = unwrapDdgUrl(href);
    if (!target || seen.has(target)) continue;
    let hostName = '';
    try {
      hostName = new URL(target).hostname.replace(/^www\./, '');
    } catch {
      // ignore
    }
    if (!hostName || /duckduckgo\.com$/i.test(hostName)) continue;
    seen.add(target);
    out.push({
      url: target,
      title: stripTags(anchor.replace(/^<a\b[^>]*>/i, '').replace(/<\/a>$/i, '')) || hostName,
      snippet: snippets[i] ?? '',
      hostName,
      date: '',
      rank: out.length,
    });
    if (out.length >= num) break;
  }
  if (out.length === 0) throw new Error('Web search returned no results');
  return out;
}

export async function webSearch(query: string, num = 6, recencyDays?: number): Promise<WebSearchResult[]> {
  const capped = Math.min(Math.max(num, 1), 20);
  return withRetry(() => duckDuckGoSearch(query, capped, recencyDays), 'Web search failed');
}

// ---------- real page reading ----------

function htmlToText(html: string): string {
  // strip script/style blocks, tags, decode a handful of entities
  let t = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, '\n');
  t = t.replace(/<[^>]+>/g, ' ');
  t = t
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
  t = t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n');
  return t.trim();
}

async function readPageDirect(rawUrl: string): Promise<PageContent> {
  const { res, url } = await safeFetch(rawUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: timeoutSignal(25_000),
  });
  if (!res.ok) throw new Error(`Page fetch failed (${res.status})`);
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (contentType && !/text\/html|application\/xhtml\+xml|text\/plain/.test(contentType)) {
    throw new Error(`Unsupported page type: ${contentType.split(';')[0]}`);
  }
  const buf = await res.arrayBuffer();
  // Cap decoding work for very large pages.
  const html = new TextDecoder('utf-8').decode(buf.slice(0, 1_500_000));
  const title =
    stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '') ||
    stripTags(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ?? '') ||
    url;
  const text = htmlToText(html);
  const truncated = text.length > MAX_PAGE_CHARS;
  return {
    url,
    title,
    text: text.slice(0, MAX_PAGE_CHARS),
    truncated,
  };
}

export async function readPage(rawUrl: string): Promise<PageContent> {
  const url = validatePublicUrl(rawUrl).toString();
  return withRetry(() => readPageDirect(url), 'Page fetch failed');
}
