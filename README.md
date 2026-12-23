# Sumiss

Private chat triage and catch-up dashboard for exported `.txt` and `.zip` conversations.

## Quick Start

1. Install dependencies in `backend/` and `frontend/`.
2. Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env.local`.
3. Configure `DATABASE_URL` (PostgreSQL) and optionally `GEMINI_API_KEY`.
4. Run:
   ```bash
   cd backend && npx prisma db push && npm run start:dev
   cd frontend && npm run dev
   ```
5. Open `http://localhost:3000`.
