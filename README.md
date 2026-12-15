<div align="center">

<img src="./public/cortex-logo.png" alt="CORTEX 5+" width="88" height="88" />

# CORTEX 5+ — AI Workspace

**Frontier Reasoning · Live Web Search · Deep Research · Sandboxed React/HTML/Markdown Artifacts · Project RAG · Voice & Vision**

[![Next.js 16](https://img.shields.io/badge/Next.js-16.5-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma 6](https://img.shields.io/badge/Prisma-6-2D3748?style=flat-square&logo=prisma)](https://www.prisma.io/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Vercel Ready](https://img.shields.io/badge/Vercel-Production_Ready-000000?style=flat-square&logo=vercel)](https://vercel.com/)
[![Tests](https://img.shields.io/badge/API_Tests-41%2F41_Passing-2ea44f?style=flat-square)](#-verification--testing)

</div>

---

CORTEX 5+ is an end-to-end, privacy-first, full-stack AI workspace engineered with **Next.js 16**, **Prisma 6** (seamless SQLite locally + PostgreSQL in production), and **NVIDIA NIM**. Everything runs natively on real APIs — zero mock responses, strict per-user isolation, and cloud-ready storage.

---

## Key Capabilities

| Category | Features |
| :--- | :--- |
| **Frontier Models & Reasoning** | Smart Auto-Router + 5 live models (`Nemotron 3.5 Super`, `Nemotron 3 Ultra 1M`, `Nemotron 3 Nano Omni`, `Lightning`, `Mistral Large 4 1T`). Conversation-locked model switching with adjustable reasoning effort (`Low` / `Medium` / `High`), live **Thought for Xs** reasoning timer, and Claude-style execution trace steps. |
| **Claude-Grade Artifacts** | Generate interactive **HTML**, **React + Tailwind + Recharts**, **Markdown**, **SVG**, **Mermaid**, and **Code** artifacts. Features live `"Creating filename.md"` streaming progress, a **resizable split-screen slider**, version history & diffs, AI inline selection rewriting, and public share links (`/s/[token]`). |
| **Web Search & Deep Research** | Multi-engine keyless web search cascade (`Bing RSS` → `DuckDuckGo` → `Mojeek` → `Wikipedia API`, plus optional `Tavily` / `Brave` keys) with SSRF-hardened full-page reading, multi-query gap planning, and clickable `[n]` inline citations. |
| **Vision, Documents & Project RAG** | Attach up to **100 images** per conversation (auto-compressed in-browser when needed, thumbnail generation via `sharp`, 3-tier persistence across disk / Vercel Blob / PostgreSQL `StoredBlob`) plus **PDF, DOCX, XLSX, CSV, JSON, HTML & source code** extraction and BM25 Project knowledge indexing. |
| **Voice & Productivity Suite** | Native Speech-to-Text dictation via **Nemotron 3 Nano Omni**, Text-to-Speech, AI **Prompt Enhancer**, contextual follow-up chips, **Model Arena** head-to-head battles, **Custom Assistants**, **Scheduled Tasks** (local cron + Vercel `/api/cron/tasks`), and **GitHub / Webhook / MCP Connectors**. |
| **Exports & Sharing** | Server-side document exports to **PDF** (`pdfkit`), **Word (`.docx`)**, **PowerPoint (`.pptx`)**, and **Markdown**, plus revocable public read-only chat shares (`/c/[token]`) with fork/clone support. |
| **Themes & Typography** | **10 curated themes + System Auto** (`Midnight Snow`, `Obsidian OLED`, `Nord Frost`, `Emerald Pine`, `Abyssal Ocean`, `Velvet Dusk`, `Cyber Neon`, `Warm Studio`, `Warm Paper`, `Daylight`) with ambient canvas particles + independent **Interface Font** and **Response Font** controls. |
| **Security & Isolation** | `scrypt` per-user salted passwords, SHA-256 hashed `httpOnly` `SameSite=Lax` sessions, strict CSRF Origin validation, HMAC-signed file tokens, sandboxed iframe execution, rate limiting, and zero-persistence **Incognito Mode**. |

---

## Architecture Overview

```
Browser (React 19 + Tailwind v4 + KaTeX + Mermaid)
  ├── Chat & Streaming SSE ──▶ /api/conversations/[id]/messages (300s Fluid Compute + 2.5s DB checkpoints)
  ├── Artifacts Workspace  ──▶ /api/artifacts/* + Sandboxed <iframe sandbox="allow-scripts"> + PDF/DOCX/PPTX
  ├── Web Search / Research──▶ Multi-Engine Cascade + SSRF-guarded Safe Fetch + Research Planner
  ├── File Storage Adapter ──▶ Vercel Blob ──▶ PostgreSQL StoredBlob (db://) ──▶ Local Disk (.data/uploads)
  └── Data & Auth Layer    ──▶ Prisma 6 (PostgreSQL on Vercel / SQLite in Local Dev)
```

---

## Quick Start (Local Development)

```bash
# Prerequisites: Node.js >= 20, npm
git clone https://github.com/23f2003236/CortexAI.git
cd CortexAI
npm install

# Configure environment (.env.example shows all options)
cp .env.example .env

# Create SQLite database & apply migrations
npx prisma migrate dev

# Seed curated Explore templates
node scripts/seed-templates.mjs

# Run development server (http://localhost:3000)
npm run dev
```

Production server check:

```bash
npm run build && npm start
```

---

## Environment Variables

| Variable | Required | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | **Yes** | `file:../.data/cortex.db` locally; `postgresql://...` (Neon / Vercel Postgres) in production |
| `NVIDIA_API_KEY` | **Yes** (for AI) | NVIDIA NIM API key (`nvapi-…`) powering chat, vision, titles, memory & speech-to-text |
| `NVIDIA_BASE_URL` | No | Defaults to `https://integrate.api.nvidia.com/v1` |
| `CORTEX_SECRET` | Recommended in prod | Strong random secret (e.g. `openssl rand -hex 32`) for HMAC file tokens |
| `BLOB_READ_WRITE_TOKEN` | No | Optional Vercel Blob store; without it, Vercel automatically stores uploads safely inside Postgres `StoredBlob` |
| `CRON_SECRET` | Optional | Bearer secret used by Vercel Cron for `GET /api/cron/tasks` |
| `TAVILY_API_KEY` / `BRAVE_SEARCH_API_KEY` | No | Optional commercial search keys (keyless Bing RSS / DDG / Mojeek / Wikipedia work out of the box) |

---

## Deploy on Vercel (`< 2 Minutes`)

CORTEX 5+ automatically switches between **SQLite + local disk** (localhost) and **PostgreSQL + Vercel Blob / PostgreSQL `StoredBlob`** (Vercel).

1. **Import Repo:** On Vercel, click **Add New Project** → import **`23f2003236/CortexAI`** (`main`). `vercel.json` automatically uses `node scripts/vercel-build.mjs`.
2. **Add Database:** Connect **Prisma Postgres** or **Neon Serverless Postgres** in Vercel **Integrations / Storage** (auto-sets `POSTGRES_URL` / `DATABASE_URL`).
3. **Set Environment Variables:** Add `NVIDIA_API_KEY` and `CORTEX_SECRET` (plus optional `CRON_SECRET` / `BLOB_READ_WRITE_TOKEN`).
4. **Deploy & Verify:** Hit **`https://<your-app>.vercel.app/api/health`** — expect `"status": "healthy"`, `"database": { "ok": true }`, `"modelProvider": { "ok": true }`, and `"storage": { "mode": "database-blob" }` (or `"vercel-blob"`).

> **Note:** Local Python Code Interpreter (`codeInterpreter.ts`) is automatically disabled on Vercel's Node serverless runtime (no Python binary inside serverless lambdas) and enabled on Docker / local machines with Python installed.

---

## Verification & Testing

Run the full API integration test suite (requires running server + `NVIDIA_API_KEY`):

```bash
BASE=http://localhost:3000 node --test scripts/api-tests.mjs
```

- **41 / 41 Integration Tests** covering auth lifecycle, streamed chat + edit/regenerate/continue/stop, image & document uploads + strict ownership checks, vision analysis, RAG project knowledge + cross-user isolation, artifacts + share revoke + PDF/DOCX/PPTX export, web search, incognito isolation, memory, usage, cascade deletes, and `/api/health`.
- Type-checked (`npx tsc --noEmit`), linted (`npm run lint`), and production-verified (`npm run build` + `CORTEX_STORAGE_MODE=db`).
