# RewindAudit Handoff

Branch: `feat/rewind-audit-handoff`

## Stack & Contract

- **Backend**: FastAPI + Pydantic v2 in `backend/`.
  - `backend/schemas.py`: `Verdict = Literal["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"]`, `ClaimAudit` (`claim_id`, `statement`, `verdict`, `confidence` 0..1, `evidence_quote`, `patch_diff`), `AuditReport` (`case_title`, `drift_score` 0..100, `claims`), and `AuditRequest`. Rejects booleans for numeric fields and serializes whole `drift_score` values as ints.
  - `backend/fixtures/sample_case.json`: 4 non-empty claims (`claim-001`..`claim-004`), one per verdict, each with a real `evidence_quote` and `patch_diff`. Mirrored byte-for-byte to `frontend/public/replay.json`.
  - `backend/security.py`: Structured JSON log formatter, `request_id` context var, high-confidence secret scrubber, constant-time API key verifier (`hmac.compare_digest`), and sliding-window rate limiter.
  - `backend/verifier.py`: Primary **Gemini** structured JSON output (`GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`) with `x-goog-api-key` header and `responseSchema`, plus **OpenAI-compatible / NVIDIA NIM** fallback (`AUDIT_API_KEY`, `NVIDIA_API_KEY`, or `OPENAI_API_KEY`). Adds retries with backoff (`AUDIT_MAX_RETRIES`), secret scrubbing (`AUDIT_SCRUB_SECRETS`), strict timeout (`AUDIT_TIMEOUT_SECONDS`), and Pydantic v2 validation. Defaults to `AUDIT_FIXTURE_FALLBACK_ON_ERROR=true` (deterministic fixture fallback per `AGENTS.md`); setting `false` in production surfaces explicit `429`/`502`/`503` errors.
  - `backend/main.py`: `create_app()` factory with `CORSMiddleware`, `X-Request-ID`, security headers (HSTS in production, `Cache-Control: no-store` on `/audit`), `413` body size guard, optional `AUDIT_AUTH_TOKEN` auth, rate limiting, concurrency semaphore, sanitized global 500 handler, `GET /health` (`/healthz`), `GET /ready`, and `POST /audit` returning `AuditReport` plus `X-Used-Fixture`, `X-Request-ID`, and optional `X-Secrets-Redacted` headers.
  - `backend/tests/test_audit.py`: Comprehensive unit & API tests covering health/readiness, fixture/replay parity, fallback modes, strict prod error mapping, retries, secret scrubbing, auth, rate limiting, payload limits, security headers, schema validation, and CORS.
- **Frontend**: Next.js App Router + TypeScript + Tailwind dark mode (`#7f5af0` accents) in `frontend/`.
  - `frontend/next.config.ts`: `output: "standalone"`, `poweredByHeader: false`, and HTTP security headers.
  - `frontend/app/api/audit/route.ts`: Runtime same-origin proxy (enabled via `NEXT_PUBLIC_USE_API_PROXY=true`) reading `BACKEND_API_URL` and server-only `AUDIT_AUTH_TOKEN`.
  - `frontend/app/api/health/route.ts`: Frontend container liveness endpoint.
  - `frontend/app/error.tsx` & `frontend/app/not-found.tsx`: Styled error boundary and 404 page.
  - `frontend/components/EvidenceRoom.tsx`: Evidence Room UI supporting direct `NEXT_PUBLIC_API_URL` or proxy `/api/audit` mode, `X-Used-Fixture` badge toggling, unreachable-backend replay fallback, secret-redaction notices, and request-ID display on errors.
- **Production Deployment**: `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, and `PRODUCTION.md`.

## One-Command Local Startup

- **Windows (PowerShell)**: `.\start.ps1`
- **macOS / Linux / Git Bash**: `./run-all.sh`

## Production Deployment

See [PRODUCTION.md](PRODUCTION.md) for the full env matrix, Docker Compose launch, health/readiness probes, and pre-traffic security checklist.

## Verification Commands

From `rewind-audit/`:

```powershell
.venv\Scripts\python.exe -m pytest backend/tests/test_audit.py -v
npm --prefix frontend run lint
npx --prefix frontend tsc --noEmit
npm --prefix frontend run build
```
