# CORTEX 5+ — AI Workspace

An industry-grade, full-stack AI workspace: real streaming chat, genuine web search with citations, deep research, projects with knowledge retrieval (RAG), a complete artifacts engine, 100-image conversations with real vision analysis, incognito mode, memory, voice dictation and speech — all with persistent accounts and per-user data isolation.

---

## 1. Technology stack and rationale

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | **Next.js 16 (App Router, TypeScript)** | One unified codebase for UI + backend route handlers; SSR for the landing/auth pages; native streaming Responses for SSE; single port 3000 |
| Database | **SQLite via Prisma 6 (migrations)** | Relational integrity, FK cascades, real migration files, zero external services — a swap to Postgres is a one-line datasource change |
| Auth | **Custom sessions (scrypt + httpOnly cookies)** | Passwords hashed with per-user salted scrypt; opaque 48-byte session tokens stored SHA-256-hashed; SameSite=Lax + Origin checks for CSRF; brute-force rate limiting |
| AI provider | **NVIDIA NIM (OpenAI-compatible)** | Live-verified streaming chat + vision on Nemotron 3.5 Super, Nemotron 3 Ultra, Nano Omni, Lightning, Bolt and Mistral Large 4; keys stay server-side; only working models are listed in the UI |
| Retrieval | **BM25 (local, in-app)** | The provider set exposes no embeddings endpoint; BM25 is a dependable, fully local retrieval implementation with per-project scoping by construction |
| File storage | **Disk-backed adapter (`storage.ts`)** | Object-storage-style layout, binaries never in DB rows; swap the module for S3/GCS without touching the rest of the app |
| Documents | **pdf-parse (v2), mammoth, xlsx** | Real text extraction for PDF/DOCX/XLSX/TXT/MD/CSV/JSON/HTML/code |
| UI | **Tailwind CSS v4, lucide-react** | Midnight Snowfall obsidian default + Warm Dark, Light & System themes; Claude/Qwen composer UX |
| Rendering | **react-markdown + GFM, rehype-highlight, KaTeX, mermaid** | Tables, code copy buttons, math, live diagrams |
| Exports | **pdfkit, docx, pptxgenjs** | Real server-side PDF, Word (`.docx`), PowerPoint (`.pptx`), and Markdown exports |
| Tests | **node:test integration suite + Playwright-class browser checks** | 41 API integration tests covering every major flow |

## 2. Quick start

```bash
# prerequisites: Node.js >= 20, npm
npm install

# environment (see .env.example) — none of the vars are required for local dev
cp .env.example .env

# database: create + apply migrations
npx prisma migrate dev

# seed the Explore gallery with curated templates
node scripts/seed-templates.mjs

# run
npm run dev          # http://localhost:3000

# tests (server must be running)
BASE=http://localhost:3000 node --test scripts/api-tests.mjs
```

Production build: `npm run build && npm start`.

### Restoring the demo database (optional)

The `demo-db/` folder ships a snapshot of the development database used during the build session, including the demo account **demo-chef@test.dev / cooking123demo** with sample conversations, projects and artifacts. To use it:

```bash
mkdir -p .data && cp demo-db/custom.db .data/cortex.db
# .env: DATABASE_URL="file:../.data/cortex.db"
npx prisma generate && npm run dev
```

Skip this and just run `npx prisma migrate dev` instead if you prefer an empty database (then register your own account).

## 3. Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes (in `.env`) | `file:../.data/cortex.db` — SQLite location relative to `prisma/` |
| `CORTEX_SECRET` | recommended in prod | HMAC key for signed private-file tokens; falls back to a documented dev default |
| `CORTEX_STORAGE_DIR` | no | Override the upload storage root (default `.data/uploads`) |
| `CORTEX_DB_LOG` | no | `1` enables Prisma warn/error logging |
| `NVIDIA_API_KEY` | yes for chat | NVIDIA NIM API key (`nvapi-…`) used for every chat, vision and title request |
| `NVIDIA_BASE_URL` | no | Defaults to `https://integrate.api.nvidia.com/v1` |

The AI chat, vision, and voice transcription provider authenticates with `NVIDIA_API_KEY`; the key is read only on the server and never shipped to the browser. Web search and page reading use a keyless direct-fetch pipeline (`duckduckgo` HTML + SSRF-guarded page fetcher). If NVIDIA rejects credentials, CORTEX surfaces a clear configuration error instead of faking responses.

## 4. Feature map (all real, no mocks)

- **Landing page** — interactive workspace tabs, 12-feature grid, verified model roster, security card, and FAQ accordion (`/`).
- **Auth** — register (validation, duplicate detection), login (uniform errors, per-IP + per-account rate limits, safe `?next=` redirects), logout, forgot/reset password, change password, profile, custom instructions, full JSON data export, account deletion.
- **Chat & Claude/Qwen Composer** — SSE streaming, Auto smart model router + 6 verified models, unified `+` menu + dismissible active mode chips (`Web search`, `Research`, `Python`, `Connectors`), unified Model & Reasoning Effort selector, `/` slash commands, stop/regenerate/edit/branch/version-switch, thinking summaries, auto-titles.
- **Model Arena (`/arena`)** — side-by-side dual-model streaming comparison on one prompt.
- **Python Code Interpreter** — executes isolated Python 3 (`numpy`, `pandas`, `matplotlib`) under `sys.addaudithook` sandboxing with chart artifact outputs.
- **Scheduled Tasks (`/tasks`)** — recurring `once | daily | weekly` autonomous prompts executed by the server scheduler (`instrumentation.ts`), persisted as new conversations.
- **External Connectors (`/connectors`)** — GitHub repos, JSON-RPC HTTP MCP servers (`tools/list` + `tools/call`), and webhooks with SSRF protection and server-only bearer tokens.
- **Public Conversation & Artifact Sharing** — unlisted read-only `/c/<token>` chat sharing with "Continue in CORTEX" clone flow, plus sandboxed `/s/<token>` artifact sharing.
- **Document & Presentation Export** — real server-side **PDF**, **Word (`.docx`)**, **PowerPoint (`.pptx`)**, and **Markdown** exports for conversations and artifacts.
- **Voice** — browser 16 kHz PCM WAV capture transcribed natively by NVIDIA Nemotron 3 Nano Omni (`/api/voice/asr`) + speech synthesis (`/api/voice/tts`).
- **Files** — drag/drop/paste/multi-select uploads with per-file XHR progress, retry, remove; **up to 100 images per conversation** (server-enforced, 413 beyond the cap); thumbnails via sharp; PDF/DOCX/XLSX/CSV/JSON/MD/code extraction; private serving with owner-session or HMAC-token access.
- **Vision** — ≤ 12 images: single streaming multimodal call. > 12 images: controlled batching (12/batch) into structured summaries, combined into a manifest that the final reasoning step references; per-batch failures are retried and reported (`processed X of Y`), never silently skipped.
- **Web search** — query planning → live `web_search` → `page_reader` fetch of top pages → grounded answer with numbered inline citations + source cards; sources persisted per message; toggling search off never fakes a search.
- **URL fetch** — URLs in a message are fetched and used as context; SSRF guards block non-http(s), credentials-in-URL, localhost/private/metadata ranges.
- **Deep research** — plan (sub-queries) → search each → read pages → gap analysis → follow-up searches → streamed structured report (executive summary, methodology, findings, analysis, limitations, sources); live step progress; cancellable with honest partial results.
- **Projects** — CRUD, icon, description, custom instructions applied to every project chat, knowledge files (extract → chunk → index), BM25 retrieval injected into project chats with `[K1]` source references, per-project chat history, retrieval preview tool, isolation tests.
- **Artifacts** — created from chat via a structured protocol or manually; sandboxed iframe preview (`allow-scripts`, no same-origin), code editor, version history with restore, download (real file per type), share links (hashed tokens, revocable, public `/s/<token>` page), fullscreen; html / react (CDN React in the sandbox) / markdown / svg / code / mermaid.
- **Explore** — 13 curated, genuinely functional seeded templates across 7 categories; "use as template" copies into the user's library; search + category filters.
- **Incognito** — `/incognito`: nothing touches the DB or disk; history lives only in the tab; requires an account; caps (40 messages, 20 images, 8 MB each); retention policy and provider-privacy wording surfaced in the UI.
- **Memory** — optional, user-controlled CRUD, applied only to normal chats, never in incognito; per-user custom instructions separate.
- **Voice** — dictation (MediaRecorder → ASR → composer), TTS for spoken responses (`/api/voice/tts` returns real WAV bytes).
- **Search** — Ctrl/Cmd+K palette + full-page search across conversations, messages, projects, artifacts (server-side filtered, ownership-scoped).
- **Settings** — appearance (light/dark/system, persisted per user + device), usage stats from real data (chats, messages, tokens by model where the provider reports them, storage bytes), privacy controls.

## 5. Architecture

```
src/
  app/
    page.tsx                     landing (redirects authed users)
    login|register|forgot-password|reset-password/
    (app)/                       authed shell (sidebar + palette)
      chat/page.tsx              new-chat surface
      chat/[id]/page.tsx         conversation surface
      incognito/page.tsx         ephemeral chat
      search|projects|artifacts|explore|settings/
    s/[token]/page.tsx           public share view (sandboxed iframe)
    api/
      auth/…                     register, login, logout, me, profile,
                                 change-password, forgot/reset, account, export
      conversations/…            list/create/detail/patch/delete/bulk,
                                 messages (POST = streaming chat)
      messages/[id]              feedback, edit
      uploads/…                  multipart upload, delete
      files/[id]                 private file/thumb serving (session or HMAC)
      projects/…                 CRUD, knowledge files, retrieval preview
      artifacts/…                CRUD, versions, restore, download, share
      explore/…                  templates, use-as-template
      memory/…                   CRUD + clear
      search                     universal search
      settings/usage             real usage stats
      voice/asr|tts              speech endpoints
      incognito/chat             ephemeral streaming chat
      health                     DB + provider status
  lib/
    db, auth, ratelimit, storage, sse
    providers/registry           tested-model registry (no fictional models)
    providers/nvidia             streaming/vision/utility adapters + retries
    providers/search             web_search, page_reader, SSRF guard, image search
    providers/extract            pdf/docx/xlsx/text extraction
    chatEngine                   shared pipeline (context assembly → events)
    research                     iterative research orchestration
    rag                          chunking + BM25
    vision                       image batching strategy
    artifacts                    artifact protocol + persistence
    titles, health, utils
scripts/
  seed-templates.mjs             Explore gallery seed
  api-tests.mjs                  41-test integration suite
prisma/
  schema.prisma                  17 models, FKs, cascades, indexes
  migrations/…                   SQL migrations
```

Data model: `User, Session, PasswordResetToken, Conversation, ConversationMessage, MessageRevision, Attachment, WebSearchQuery, WebSearchSource, ResearchSession, Project, ProjectFile, ProjectChunk, Artifact, ArtifactVersion, ShareToken, Memory, UsageRecord, Feedback` — foreign keys with explicit cascade/set-null behaviour, timestamps and query indexes throughout.

## 6. Security

- Passwords: scrypt (N=16384) with per-user random salt, timing-safe comparison.
- Sessions: 48-byte opaque tokens, SHA-256 stored, httpOnly cookie, 30-day expiry, invalidation on password change/reset/deletion.
- CSRF: SameSite=Lax cookies plus Origin/Host verification on every mutating route.
- XSS: React escaping; artifacts execute in a sandboxed iframe (`allow-scripts`, no same-origin) — they cannot reach cookies, localStorage or APIs of the app; markdown rendering sanitises links (`rel="noopener noreferrer"`, https-only targets open in new tabs).
- SQL injection: Prisma parameterised queries exclusively.
- Authorization: every query is scoped by the server-side session user; ownership is re-validated per request (tests assert cross-user 403/404).
- Uploads: type + size validation, disk paths sanitised, private serving (owner session or short-lived HMAC token), `X-Content-Type-Options: nosniff`.
- Rate limiting: per-IP + per-account sliding windows on auth, uploads, chat, incognito, voice.
- SSRF: scheme/host allow-listing before any user-supplied URL is fetched.
- Secrets: never sent to the client; provider credentials live in the server-side SDK config.

## 7. Tests

```bash
# start the dev server, then:
BASE=http://localhost:3000 node --test scripts/api-tests.mjs
```

41 integration tests: auth lifecycle (10), chat incl. edit/regenerate/stop/persistence (9), uploads incl. limits and rejections (6), vision (1), documents through the model (1), projects incl. RAG grounding and isolation (5), artifacts full lifecycle incl. share revoke (1), web search grounding with real sources (1), incognito isolation (2), memory (1), usage (1), export (1), password reset (1), logout (1), cascade deletes (3), health (1).

**Result: 41 / 41 passing** (see Implementation report for details).

Browser-level checks (Playwright-class via agent-browser): registration → workspace landing, message send → streamed answer → auto-title → sidebar update, explore → use template → artifact workspace with live sandboxed preview, Ctrl+K palette, dark mode, incognito screen. No client console errors.

## 8. Known limitations

1. **Email delivery** is not configured in this environment. Password-reset links are returned inline by the API and surfaced on the page with a clear "developer delivery" notice; wire a mail provider in `api/auth/forgot-password` for production.
2. **Retrieval is BM25 (lexical)**, not vector-semantic: strong for keyword/factual lookups, weaker on paraphrase-only queries. The provider set exposes no embeddings endpoint; swap `lib/rag.ts` for a vector store when one is configured.
3. **Rate limits and the provider 429s** are real: the SDK's shared capacity occasionally rate-limits bursts. The provider layer retries with backoff (4 attempts) and surfaces honest errors; heavy parallel workloads may still see 429 messages.
4. **Memory-store rate limiter** is per-process; use Redis for horizontal scaling.
5. **React artifacts** execute via CDN React/Babel inside the sandboxed frame; the very first preview needs network access to the CDN.
6. **Voice mode** — speech-to-text dictation runs natively through NVIDIA Nemotron 3 Nano Omni (`16 kHz WAV`); TTS uses local synthesis or Web Speech API turn-by-turn.
7. **Project knowledge images** are not supported (text extraction applies).

## 9. Deployment (Vercel & Self-Hosted)

CORTEX 5+ automatically adapts between **SQLite + local disk** (development) and **PostgreSQL + Vercel Blob / PostgreSQL StoredBlob** (Vercel / production).

### Vercel Deployment

1. **Create a PostgreSQL database** (Neon via Vercel Marketplace or Vercel Postgres) and copy its connection string (`postgresql://...`).
2. **Import the GitHub repo** in Vercel and set these **Environment Variables**:
   - `DATABASE_URL` — your Postgres connection string (`postgresql://...?sslmode=require`)
   - `NVIDIA_API_KEY` — your `nvapi-...` key
   - `NVIDIA_BASE_URL` — `https://integrate.api.nvidia.com/v1` (optional default)
   - `CORTEX_SECRET` — a strong random 64-char hex string (`openssl rand -hex 32`)
   - `BLOB_READ_WRITE_TOKEN` — *(optional)* attach a Vercel Blob store; if omitted, uploads & thumbnails automatically persist inside PostgreSQL (`StoredBlob` table) so files never fail with `EROFS` or disappear across lambdas.
   - `CRON_SECRET` — *(optional)* secret for `/api/cron/tasks` scheduled automation runs.
3. **Deploy**: `vercel.json` runs `node scripts/vercel-build.mjs`, which automatically switches Prisma to PostgreSQL, pushes the schema (`prisma db push`), seeds explore templates, and builds Next.js.
4. **Notes**:
   - Scheduled Tasks run via `GET /api/cron/tasks` (configured daily at `08:00 UTC` in `vercel.json` for Vercel Hobby compatibility) and opportunistically when visiting `/tasks`.
   - Vercel Serverless enforces a 4.5 MB request payload ceiling per upload request when `BLOB_READ_WRITE_TOKEN` is not using direct client uploads; individual images/documents under 4 MB work directly.
   - Local Python `codeInterpreter` is disabled on serverless Vercel (no Python runtime); set `CORTEX_CODE_INTERPRETER=1` only on Docker/VPS hosts with Python installed.

### Self-Hosted / Docker

- Build: `npm run build`, run: `npm start` (`PORT` env respected by Next).
- Health probe: `GET /api/health`.
