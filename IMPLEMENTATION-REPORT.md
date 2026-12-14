# CORTEX 5+ — Implementation Report

Date: 2026-12-12 · Stack: Next.js 16 + Prisma 6/SQLite + NVIDIA NIM (OpenAI-compatible)

## NVIDIA NIM migration (2026-12-12)

- Chat, vision, title generation and deep-research synthesis now run against `https://integrate.api.nvidia.com/v1`; the key stays server-side in `NVIDIA_API_KEY`. No GLM model ids or labels remain in the app or database.
- Registry contains six live-verified models: Nemotron 3.5 Super (default, vision), Nemotron 3 Ultra, Nemotron 3 Nano Omni (vision), Nemotron 3.5 Lightning, Nemotron 3.5 Bolt and Mistral Large 4.
- Browser-verified end to end: streaming with reasoning summaries, auto-title, web search with 8 cited sources (keyless DuckDuckGo fallback), deep research with 12 sources, image understanding, incognito mode, model switching and interactive artifact generation/preview.
- `npx tsc --noEmit` and `npm run build` both pass; `/api/health` reports the database and model provider as healthy.

## Acceptance criteria — verified status

| # | Journey (spec §31) | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Visitor opens landing page | PASS | `/` returns 200 with hero/features/footer; browser-verified |
| 2 | Visitor creates an account | PASS | UI + API; validation, duplicate detection (409) |
| 3 | Visitor logs in | PASS | Rate-limited, uniform errors, session cookie |
| 4 | User starts a conversation | PASS | POST /api/conversations; UI walkthrough |
| 5 | Real streamed AI response | PASS | SSE deltas from the provider; 41-test suite asserts streamed "56" for 7×8 |
| 6 | Conversation is saved | PASS | Messages persisted with model/effort/sources/attachments |
| 7 | Refresh restores conversation | PASS | GET returns full history; browser reload verified |
| 8 | Upload images incl. batch of 100 | PASS | 100-image upload loop accepted; 101st rejected 413 with exact message |
| 9 | AI analyses uploaded images | PASS | Direct path (≤12) and batched path verified: 100/100 processed in 9 batches, 0 failed, model answered "100"; vision meta persisted |
| 10 | Real web search | PASS | Live web_search results (nodejs.org etc.) |
| 11 | Working citations | PASS | Numbered inline cites + persisted source rows with real URLs; share/search verified |
| 12 | Multi-step research session | PASS | Full workflow logged: plan → searches → page reads → gap follow-ups → streamed report (2 125 delta events) |
| 13 | User creates a Project | PASS | CRUD tested |
| 14 | Uploads knowledge to project | PASS | Extraction + chunking + indexing |
| 15 | Project chats retrieve knowledge | PASS | BM25 retrieval injected; grounded answer test (learning-rate warmup answered from uploaded notes) |
| 16 | Interactive artifact generated | PASS | `<cortex-artifact>` protocol → artifact row + v1; sandboxed preview verified in browser (live neural-net template) |
| 17 | Artifact edited and saved | PASS | PATCH creates v2; versions listed; restore creates v3 |
| 18 | Artifact reopens after refresh | PASS | Dedicated `/artifacts/[id]` workspace (fixed route-param bug during verification) |
| 19 | Artifact exported | PASS | `/download` returns real file with attachment disposition |
| 20 | Browses Explore | PASS | 13 curated templates, categories, search; use-as-template copies to library |
| 21 | Incognito conversation | PASS | Streams via ephemeral route |
| 22 | Incognito leaves no history/memory | PASS | Marker-based search + history assertions pass; requires auth |
| 23 | Appearance settings | PASS | light/dark/system persisted per user; applied pre-paint; browser-verified |
| 24 | Logs out | PASS | Session destroyed; /api/auth/me returns null |
| 25 | Logs back in, data restored | PASS | Re-login + history verified in suite |

## Test results

- **API integration suite**: 41 tests — **41 pass, 0 fail** (`node --test scripts/api-tests.mjs`).
  Coverage: auth (10), chat incl. edit/regenerate/stop/persist (9), uploads incl. 12MB rejection + ownership (6), vision (1), documents (1), projects + RAG + isolation (5), artifacts lifecycle incl. share revoke (1), web search real sources (1), incognito (2), memory (1), usage (1), export (1), password reset lifecycle (1), logout (1), cascading deletes (3), health (1).
- **Browser checks**: register → workspace; send → streamed answer → auto-title; explore → template → sandboxed preview; Ctrl+K; dark mode; incognito screen — no console errors.
- **Manual deep checks**: 100-image limit (413 on 101st), batched vision 100/100, PDF secret-phrase extraction → model answer, URL-fetch SSRF guards in code, CSRF origin rejection 403, login brute-force 429 after limit.

## Fixed during verification

1. `cacheComponents` incompatibility with route segment config → disabled in `next.config.ts`.
2. `pdf-parse` v2 API + worker bundling under Turbopack → new API usage + `serverExternalPackages`.
3. TTS SDK returns a Web `Response` (not base64) → route now handles both.
4. Artifact detail page read a query param instead of the route param → rewritten.
5. Composer upload orchestration for first-message attachments (conversation id does not exist yet) → imperative `prepareSend` handle.

## Not implemented / honest gaps

- Email delivery for password resets (inline dev delivery, clearly labelled).
- Vector-semantic retrieval (BM25 lexical — provider has no embeddings endpoint).
- Server-side PDF export of artifacts (browser print path instead).
- Realtime duplex voice (turn-by-turn dictation + TTS composition).
- Plugin marketplaces / MCP / third-party connectors — explicitly out of scope per spec §2.
