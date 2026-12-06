# Integration hand-off — Buildwise

## Current architecture
- Frontend: plain HTML/CSS/JavaScript at the workspace root; static-hosting compatible.
- API: FastAPI in `api/main.py`, deployed on Render or Vercel. Local command: `uvicorn api.main:app --reload --port 8000`.
- Frontend local server: `python -m http.server 5500`; API base URL defaults to `http://localhost:8000` in `config.js`.
- Database and identity: Supabase Auth + PostgreSQL/RLS. Apply migrations with `supabase db push`.
- AI provider: Gemini API, called only from FastAPI. `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` must stay in server environment variables.

## API routes
- `GET /api/health` — non-sensitive readiness response.
- `POST /api/assistant` — authenticated general civil-engineering Q&A.
- `POST /api/drawings/analyze` — authenticated PDF analysis; PDF must be no larger than 15 MB.
- AI routes validate Supabase bearer tokens and consume the shared daily allowance through `POST /rest/v1/rpc/consume_ai_usage`.

## Frontend features
- Calculators for rebar, concrete, brick, plaster, paint, BOQ and construction cost; BBS generation; local PDF measurement; PDF/Excel reports.
- AI assistant and AI drawing analyzer screens in `app.js`; output is rendered as text and includes an engineering disclaimer.
- Supabase JS handles sign-in and existing project/history flows. AI requests send the active Supabase access token to FastAPI.
- AI drawing analysis uploads the selected PDF to FastAPI/Gemini. The separate drawing viewer continues to process PDFs locally.
- Subscription cards show Free, Starter, Professional and Business prices, but checkout is disabled until Phase 5 updates plans and entitlements.

## Configuration and validation
- Backend settings: `.env.example` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_DAILY_FREE_LIMIT`, `FRONTEND_ORIGINS`).
- Browser settings: `config.js` (`supabaseUrl`, `supabaseAnonKey`, `apiBaseUrl`).
- Add the deployed API origin to the frontend CSP and set the exact frontend origin in `FRONTEND_ORIGINS`.
- Supabase migrations: `202612060001_initial_schema.sql` and `202612060002_ai_usage.sql`.
- Run frontend tests/build with `npm test` and `npm run build`; run backend tests with `python -m unittest discover -s tests -p "test_*.py" -v`.
- `.github/workflows/pages.yml` validates frontend and API tests before static deployment.

## Safety and rollout
- AI output and drawing extraction are unverified planning aids; a qualified engineer must verify every value. AI must not decide structural safety, design or code compliance.
- The analyzer sends PDFs to the configured backend and Gemini; clearly disclose this before upload. The local drawing viewer does not upload PDFs.
- Apply provider-side Gemini budgets as well as the shared per-user database quota.
- Razorpay is deferred to Phase 5. The frontend does not load checkout, and `create-payment-order` returns a disabled response until new tier benefits and amounts are configured.
