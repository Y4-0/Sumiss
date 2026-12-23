<div align="center">

# ✨ Sumiss

**AI-powered WhatsApp chat catch-up dashboard — turn noisy group exports into prioritized alerts, deadlines, decisions, and an interactive checklist.**

### 🚀 [Open Live Preview →](https://zb8vv2f3kihyd80brn8wnvdw.sin.prisma.build/)

`Next.js 16` · `React 19` · `NestJS 12` · `Prisma ORM 8` · `PostgreSQL` · `Google Gemini`

</div>

> **Try it in 5 seconds:** Open the [Live Preview](https://zb8vv2f3kihyd80brn8wnvdw.sin.prisma.build/) and click **Try Sample Chat** — no account, no personal data upload, and no API key required.

---

## ✨ What It Does

Sumiss ingests exported WhatsApp group chats (`.txt`, `.zip`, or pasted transcripts), filters out noise and invite-link spam, scores every message for urgency and personal relevance, extracts dates relative to when each message was actually sent, and compiles a checkable executive summary.

| Capability | Highlights |
| --- | --- |
| **Dual Analysis Engines** | **Lexical (Local)** runs instantly with zero API cost; optional **Google Gemini** engine adds deep contextual triage with per-IP daily quotas, automatic failure refunds, and engine-aware summary caching. |
| **Flexible Ingestion** | Drag-and-drop WhatsApp `.txt` or native `.zip` exports (auto-extracts `_chat.txt` in memory), paste `Name: message` transcripts, or load the built-in 1-click sample chat (capped at the latest 5,000 messages). |
| **Smart Priority Triage** | Scores and color-codes `Urgent`, `CustomKeyword`, `Mention`, `Decision`, `Scheduling`, `Question`, and `Task` cards with trigger-centered snippets. |
| **Timestamp-Anchored Dates & `.ics`** | Resolves relative dates (*"tomorrow"*, *"Friday"*) against each message's own `sentAt` timestamp, supports `Today` / `Last 7d` / `Deadlines` / calendar filters, and exports `.ics` calendar invites directly from date badges. |
| **Interactive Catch-Up Checklist** | Split check-off button vs. scrollable preview modal (`↑`/`↓` navigation, `C` to complete), keyword highlighting, collapsed **Completed** drawer, and 1-click `.md` copy/export. |
| **Responsive Workspace** | Resizable 3-pane desktop layout, tabbed **Sources / Inbox / Summary** mobile view, Warm Dark & Warm Light themes, spotlight onboarding tour, and 5-second Undo toasts. |

---

## ⌨️ Keyboard Shortcuts

| Key | Action |
| --- | --- |
| <kbd>?</kbd> | Toggle shortcuts cheatsheet |
| <kbd>/</kbd> | Focus search bar |
| <kbd>J</kbd> / <kbd>K</kbd> or <kbd>↓</kbd> / <kbd>↑</kbd> | Navigate messages (or summary preview items) |
| <kbd>D</kbd> / <kbd>U</kbd> | Dismiss focused message / Undo last action |
| <kbd>1</kbd> – <kbd>7</kbd> | Switch smart filters (`Inbox` through `Questions`) |
| <kbd>T</kbd> | Toggle Warm Dark / Warm Light theme |

---

## 🛡️ Security & Hardening

- **Per-Visitor Session Isolation:** Every browser gets a random `x-session-id` / `HttpOnly` cookie scoping all `Message` and `Summary` rows in PostgreSQL, with hourly 24-hour auto-cleanup and one-click `DELETE /session`.
- **Upload & Zip-Bomb Defense:** 2 MB cap on both compressed and extracted text (`maxOutputLength` zlib limit), entry-count cap (200), `.txt`/`.zip` extension & MIME validation, UTF-8/NUL-byte checks, `__MACOSX/` filtering, and encrypted-archive rejection.
- **Rate Limiting & Memory Caps:** Per-IP sliding limits and configurable daily Gemini quotas (`GEMINI_DAILY_LIMIT`) with a 10,000-bucket ceiling and oldest-entry eviction.
- **API & Prompt Hygiene:** Strict CORS (`FRONTEND_URL`), baseline HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `x-powered-by` disabled), `x-goog-api-key` header auth, untrusted-input XML delimiters, and sanitized usernames/keywords.

---

## 🏗️ Architecture

```text
Sumiss/
├── frontend/          # Next.js 16 + React 19 UI (App Router, Tailwind CSS, /api rewrite proxy)
├── backend/           # NestJS 12 API + Prisma ORM 8 + chrono-node + Gemini & Lexical analyzers
├── scripts/           # Unified build & production supervisor scripts
├── prisma.config.ts   # Prisma ORM 8 & Prisma Cloud deployment configuration
└── .github/workflows/ # CI (tests, type-check, build) & automated Prisma Cloud deploys
```

---

## ⚙️ Environment Variables

| Variable | Scope | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Backend | — | PostgreSQL connection string (local or Prisma Postgres) |
| `GEMINI_API_KEY` | Backend | *(optional)* | Enables Gemini AI engine; Lexical mode works without it |
| `GEMINI_MODEL` | Backend | `gemini-flash-lite-latest` | Gemini model alias or version |
| `GEMINI_DAILY_LIMIT` | Backend | `10` | Daily Gemini request quota per IP |
| `FRONTEND_URL` | Backend | `http://localhost:3000` | Comma-separated allowed CORS origins |
| `PORT` | Backend / Web | `4000` / `3000` | HTTP server port |
| `NEXT_PUBLIC_API_URL` | Frontend | `/api` | Backend API base URL (defaults to same-origin proxy) |

---

## 💻 Local Development

```bash
# 1. Install dependencies
cd backend && npm install
cd ../frontend && npm install

# 2. Configure environment files
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local

# 3. Emit Prisma 8 contract & start backend
cd backend
npm run contract:emit
npm run start:dev

# 4. Start frontend (in a separate terminal)
cd frontend
npm run dev
```

Or launch both services together from the repo root with `./start.sh`, then open `http://localhost:3000` and click **Try Sample Chat**.

### Tests & Verification

```bash
cd backend && npm test && npm run test:e2e && npm run build
cd frontend && npx tsc --noEmit && npm run build
```

---

## ☁️ Deployment

Sumiss is configured for **Prisma Cloud** (`prisma.config.ts`, `module.mjs`, `service.mjs`, and `.github/workflows/prisma-deploy.yml`) with automatic deploys on every push to `main`.

- **Live Preview:** [zb8vv2f3kihyd80brn8wnvdw.sin.prisma.build](https://zb8vv2f3kihyd80brn8wnvdw.sin.prisma.build/)
