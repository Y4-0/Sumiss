# Sumiss

Turn overwhelming WhatsApp group chat exports (`.txt`, `.zip`, or pasted transcripts) into prioritized alerts, deadlines, decisions, and an interactive catch-up checklist.

- **Instant local analysis (Lexical mode)** with zero API cost or quota risk
- **Optional Google Gemini AI** engine with server-side rate limits, failure quota refunds, and engine-aware summary caching
- **Private by default** — every visitor gets an isolated browser session with 24-hour auto-cleanup and one-click data deletion

---

## Features

- **1-Click Try Sample Chat** — Explore a realistic ~40+ message team export immediately without uploading personal chats
- **Smart Upload & Fallback Parsing** — Accepts WhatsApp `.txt`, `.zip` (extracts `_chat.txt` in memory), and pasted `Name: message` transcripts; caps imports at the most recent 5,000 messages
- **Trigger-Centered Previews & Priority Triage** — Compact uniform cards center directly on the word that triggered priority (`Urgent`, `CustomKeyword`, `Mention`, `Decision`, `Scheduling`, `Question`, `Task`)
- **Date Filtering & `.ics` Calendar Export** — Relative dates (`today`, `tomorrow`) are anchored to each message's sent timestamp; filter by `Today`, `Last 7d`, `Deadlines`, or a specific date picker, and download `.ics` calendar invites directly from extracted date badges
- **Interactive Checklist Summary** — Split checkbox vs preview modal (with `↑`/`↓` browsing, `c` to check off, keyword highlighting, copy/export `.md`, and a collapsed **Completed** list)
- **Fast, Accessible UX** — Resizable sidebars (desktop), tabbed **Sources / Inbox / Summary** layout (mobile/tablet), Warm Dark & Warm Light themes, interactive spotlight walkthrough, keyboard shortcuts (`?`, `/`, `j`/`k`/`↑`/`↓`, `d`, `u`, `1–7`, `t`), and a non-stackable 5-second Undo toast

## Security & Hardening

- **Session isolation:** Random `x-session-id` / `HttpOnly` cookie scopes every `Message` and `Summary` row per visitor, with hourly 24h cleanup and `DELETE /session`.
- **Upload & zip-bomb defense:** 2 MB cap, `.txt`/`.zip` extension & MIME validation, UTF-8/NUL-byte checks, `__MACOSX/` filtering, encryption rejection, and `maxOutputLength` zlib limits.
- **Rate limiting & memory caps:** Per-IP window limits and daily Gemini quotas (`GEMINI_DAILY_LIMIT`) with a 10,000-bucket hard cap and oldest-entry eviction. *(Note: in-memory limits reset on free-tier restarts; move daily quotas into a `QuotaUsage` Prisma table if traffic grows.)*
- **API & prompt hygiene:** Restricted CORS (`FRONTEND_URL`), baseline HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `x-powered-by` disabled), `x-goog-api-key` header auth, prompt-injection delimiters, and sanitized usernames/keywords.

## Environment Variables

| Variable | App | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | backend | — | PostgreSQL connection string (local or Neon) |
| `GEMINI_API_KEY` | backend | *(optional)* | Enables Gemini AI engine; Lexical mode works without it |
| `GEMINI_MODEL` | backend | `gemini-flash-lite-latest` | Gemini model alias/version |
| `GEMINI_DAILY_LIMIT` | backend | `10` | Daily Gemini request limit per IP |
| `FRONTEND_URL` | backend | `http://localhost:3000` | Comma-separated allowed CORS origins |
| `PORT` | backend | `4000` | HTTP port |
| `NEXT_PUBLIC_API_URL` | frontend | `http://localhost:4000` | Backend API base URL |

## Local Development

```bash
# 1. Install dependencies
cd backend && npm install
cd ../frontend && npm install

# 2. Configure env files
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local

# 3. Push schema & run backend
cd backend
npx prisma db push
npm run start:dev

# 4. Run frontend (separate terminal)
cd frontend
npm run dev
```

Open `http://localhost:3000` and click **Try Sample Chat**.

## Testing & CI

```bash
cd backend && npm test && npm run test:e2e && npm run build
cd frontend && npx tsc --noEmit && npm run build
```

GitHub Actions (`.github/workflows/ci.yml`) runs backend tests/builds and frontend type-checking/builds automatically on pushes and pull requests.

## Deployment (Free Preview Stack)

- **Database:** Neon PostgreSQL (`DATABASE_URL`)
- **Backend (`backend/` on Render):** Build `npm ci && npx prisma generate && npm run build`, Start `npx prisma db push && npm run start:prod`, Liveness `/health`, Readiness `/health/ready`
- **Frontend (`frontend/` on Vercel):** Root directory `frontend`, env `NEXT_PUBLIC_API_URL=<your-render-url>`
