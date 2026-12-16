import { prisma } from './db';
import type { Prisma } from '@prisma/client';

/**
 * Project knowledge retrieval.
 *
 * The configured provider set does not expose an embeddings endpoint, so
 * CORTEX uses BM25 lexical ranking — a dependable, fully local retrieval
 * implementation (as allowed by the spec): documents are chunked, tokenized
 * and ranked by term frequency / inverse document frequency. Every retrieval
 * is scoped to a single project owned by the requesting user, so there is no
 * cross-user or cross-project leakage by construction.
 */

export interface RetrievedChunk {
  fileId: string;
  fileName: string;
  idx: number;
  text: string;
  score: number;
}

const CHUNK_SIZE = 1200; // characters
const CHUNK_OVERLAP = 150;

export function chunkText(text: string): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + CHUNK_SIZE, clean.length);
    if (end < clean.length) {
      // prefer breaking at paragraph/sentence boundary
      const window = clean.slice(start, end);
      const lastBreak = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('. '));
      if (lastBreak > CHUNK_SIZE * 0.5) end = start + lastBreak + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = end - CHUNK_OVERLAP;
    if (start < 0) start = 0;
  }
  return chunks.filter((c) => c.length > 0);
}

function tokenize(text: string): string[] {
  // Unicode-aware: Devanagari, accented European letters, Cyrillic, Arabic,
  // etc. all tokenize as words instead of being dropped. CJK/Kana/Hangul are
  // split into individual characters, which is the standard fallback when no
  // language-specific word segmenter is available.
  const raw = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  const cjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
  const tokens: string[] = [];
  for (const token of raw) {
    if (cjk.test(token)) {
      const parts = token.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]|[a-z0-9_]+/gi) ?? [];
      for (const part of parts) if (part.length <= 40) tokens.push(part);
    } else if (token.length <= 40) {
      tokens.push(token);
    }
  }
  return tokens;
}

interface CorpusChunk {
  id: string;
  fileId: string;
  idx: number;
  text: string;
  file: { fileName: string };
}

interface Corpus {
  at: number;
  count: number;
  chunks: CorpusChunk[];
  tokenized: string[][];
  vectors: Float32Array[];
  df: Map<string, number>;
  avgLen: number;
}

const VECTOR_DIM = 512;

function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Local embedding fallback: feature-hashed word tokens plus character
 * trigrams. It captures morphology and multilingual script similarity without
 * an external embeddings service (the configured NVIDIA account no longer
 * serves its embedding endpoint). Vectors are L2-normalised for cosine.
 */
function embedTokens(tokens: string[]): Float32Array {
  const vector = new Float32Array(VECTOR_DIM);
  const add = (feature: string, weight: number) => {
    const h = hashToken(feature);
    vector[h % VECTOR_DIM] += (h & 1) === 0 ? weight : -weight;
  };
  for (const token of tokens) {
    add(`w:${token}`, 1);
    const padded = `<${token}>`;
    for (let i = 0; i < padded.length - 2; i++) add(`c:${padded.slice(i, i + 3)}`, 0.35);
  }
  let norm = 0;
  for (const v of vector) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

// Re-tokenizing every project on every message is wasteful on large
// knowledge bases. Cache the corpus for a short window; the chunk count acts
// as a cheap invalidation signal when files are added or removed.
const corpusCache = new Map<string, Corpus>();
const CORPUS_TTL_MS = 60_000;

async function loadCorpus(projectId: string, userId: string): Promise<Corpus | null> {
  const where: Prisma.ProjectChunkWhereInput = { projectId, file: { status: 'ready', project: { userId } } };
  const count = await prisma.projectChunk.count({ where });
  if (count === 0) return null;
  const cached = corpusCache.get(projectId);
  if (cached && cached.count === count && Date.now() - cached.at < CORPUS_TTL_MS) return cached;

  const chunks = await prisma.projectChunk.findMany({
    where,
    select: { id: true, fileId: true, idx: true, text: true, file: { select: { fileName: true } } },
  });
  const tokenized = chunks.map((c) => tokenize(c.text));
  const vectors = tokenized.map((tokens) => embedTokens(tokens));
  const df = new Map<string, number>();
  let totalTokens = 0;
  for (const tokens of tokenized) {
    totalTokens += tokens.length;
    for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const corpus: Corpus = {
    at: Date.now(),
    count: chunks.length,
    chunks,
    tokenized,
    vectors,
    df,
    avgLen: chunks.length > 0 ? totalTokens / chunks.length : 0,
  };
  corpusCache.set(projectId, corpus);
  if (corpusCache.size > 20) {
    const oldest = [...corpusCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) corpusCache.delete(oldest[0]);
  }
  return corpus;
}

export async function retrieveFromProject(
  projectId: string,
  userId: string,
  query: string,
  topK = 8,
): Promise<RetrievedChunk[]> {
  const project = await prisma.project.findFirst({ where: { id: projectId, userId } });
  if (!project) throw new Error('Project not found');

  const corpus = await loadCorpus(projectId, userId);
  if (!corpus) return [];
  const { chunks, tokenized, vectors, df, avgLen } = corpus;

  const queryTokens = Array.from(new Set(tokenize(query)));
  if (queryTokens.length === 0) return [];
  const queryVector = embedTokens(queryTokens);

  const k1 = 1.5;
  const b = 0.75;
  const N = chunks.length;

  const candidates = chunks.map((chunk, i) => {
    const tf = new Map<string, number>();
    for (const t of tokenized[i]) tf.set(t, (tf.get(t) ?? 0) + 1);
    const len = tokenized[i].length;
    let bm25 = 0;
    for (const qt of queryTokens) {
      const f = tf.get(qt) ?? 0;
      if (f === 0) continue;
      const n = df.get(qt) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const norm = (f * (k1 + 1)) / (f + k1 * (1 - b + b * (len / (avgLen || 1))));
      bm25 += idf * norm;
    }
    const semantic = Math.max(0, cosine(queryVector, vectors[i]));
    return { chunk, bm25, semantic };
  });

  // Reciprocal Rank Fusion keeps lexical exact matches and vector similarity
  // complementary instead of letting one score dominate.
  const byBm25 = [...candidates].sort((a, b2) => b2.bm25 - a.bm25);
  const byVector = [...candidates].sort((a, b2) => b2.semantic - a.semantic);
  const rrf = new Map<string, number>();
  byBm25.forEach((c, rank) => {
    if (c.bm25 > 0) rrf.set(c.chunk.id, (rrf.get(c.chunk.id) ?? 0) + 1 / (60 + rank));
  });
  byVector.forEach((c, rank) => {
    if (c.semantic > 0.08) rrf.set(c.chunk.id, (rrf.get(c.chunk.id) ?? 0) + 1 / (60 + rank));
  });

  return candidates
    .filter((c) => rrf.has(c.chunk.id))
    .sort((a, b2) => (rrf.get(b2.chunk.id) ?? 0) - (rrf.get(a.chunk.id) ?? 0))
    .slice(0, topK)
    .map((c) => ({
      fileId: c.chunk.fileId,
      fileName: c.chunk.file.fileName,
      idx: c.chunk.idx,
      text: c.chunk.text,
      score: Math.round((rrf.get(c.chunk.id) ?? 0) * 10_000) / 10_000,
    }));
}

export function buildKnowledgeContext(retrieved: RetrievedChunk[]): string {
  if (retrieved.length === 0) return '';
  return retrieved
    .map((r, i) => `[K${i + 1}] (file: ${r.fileName}, chunk ${r.idx + 1})\n${r.text}`)
    .join('\n\n---\n\n');
}

/**
 * Retrieve shared context across sibling conversations and artifacts inside
 * the same Project (strictly scoped to `userId` and `projectId`) so new chats
 * inside a project stay interconnected like Claude Projects.
 */
export async function retrieveProjectWorkspaceDigest(
  projectId: string,
  currentConversationId: string,
  userId: string,
  query: string,
): Promise<string | null> {
  const [siblings, projectArtifacts] = await Promise.all([
    prisma.conversation.findMany({
      where: {
        projectId,
        userId,
        archived: false,
        id: { not: currentConversationId },
      },
      orderBy: { updatedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        title: true,
        summary: true,
        updatedAt: true,
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 4,
          select: { role: true, content: true },
        },
      },
    }),
    prisma.artifact.findMany({
      where: { projectId, userId, isTemplate: false },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: {
        id: true,
        title: true,
        type: true,
        currentVersion: true,
        versions: { orderBy: { version: 'desc' }, take: 1, select: { content: true } },
      },
    }),
  ]);

  const queryTokens = new Set(tokenize(query));
  const nonEmptySiblings = siblings.filter((c) => c.summary || c.messages.some((m) => m.content.trim().length > 0));
  if (nonEmptySiblings.length === 0 && projectArtifacts.length === 0) return null;

  const scoreText = (txt: string, recencyRank: number): number => {
    const base = Math.max(0, 1 - recencyRank * 0.1);
    if (queryTokens.size === 0) return base;
    let overlap = 0;
    for (const tok of new Set(tokenize(txt))) {
      if (queryTokens.has(tok)) overlap += 1;
    }
    return base + overlap * 0.45;
  };

  const rankedChats = nonEmptySiblings
    .map((c, idx) => {
      const turns = [...c.messages].reverse();
      const digest = c.summary
        ? c.summary.slice(0, 750)
        : turns
            .map((m) => `${m.role === 'user' ? 'User' : 'CORTEX'}: ${m.content.replace(/<cortex[-_]artifact[\s\S]*?<\/cortex[-_]artifact>/gi, '[artifact]').replace(/\s+/g, ' ').slice(0, 320)}`)
            .join(' | ');
      return {
        title: c.title,
        updated: c.updatedAt.toISOString().slice(0, 10),
        digest,
        score: scoreText(`${c.title} ${digest}`, idx),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  const parts: string[] = [];
  if (rankedChats.length > 0) {
    parts.push(
      '### Sibling conversations in this project\n' +
        rankedChats.map((c) => `- **${c.title}** (${c.updated}): ${c.digest}`).join('\n'),
    );
  }

  if (projectArtifacts.length > 0) {
    parts.push(
      '### Deliverables / artifacts in this project\n' +
        projectArtifacts
          .slice(0, 6)
          .map((a) => {
            const excerpt = (a.versions[0]?.content ?? '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 220);
            return `- **${a.title}** (${a.type}, v${a.currentVersion})${excerpt ? `: ${excerpt}` : ''}`;
          })
          .join('\n'),
    );
  }

  const combined = parts.join('\n\n');
  return combined.length > 6000 ? `${combined.slice(0, 5990)}…` : combined;
}
