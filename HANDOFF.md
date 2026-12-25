# RewindAudit Handoff

Branch: `feat/rewind-audit-handoff`

## Stack & Contract

- **Backend**: FastAPI + Pydantic v2 in `backend/`.
  - `backend/schemas.py`: `Verdict = Literal["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"]`, `ClaimAudit` (`claim_id`, `statement`, `verdict`, `confidence` 0..1, `evidence_quote`, `patch_diff`), `AuditReport` (`case_title`, `drift_score` 0..100, `claims`), and `AuditRequest`.
  - `backend/fixtures/sample_case.json`: 4 non-empty claims (`claim-001`..`claim-004`), one per verdict, each with a real `evidence_quote` and `patch_diff`. Mirrored byte-for-byte to `frontend/public/replay.json`.
  - `backend/verifier.py`: Primary **Gemini** structured JSON output (`GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`) with `x-goog-api-key` header and `responseSchema`, plus **OpenAI-compatible / NVIDIA NIM** fallback (`AUDIT_API_KEY`, `NVIDIA_API_KEY`, or `OPENAI_API_KEY`). Enforces strict timeout (`AUDIT_TIMEOUT_SECONDS`) and Pydantic v2 schema validation. On missing API key, HTTP 429, network error/timeout, or parse/validation failure, deterministically returns `backend/fixtures/sample_case.json` with `used_fixture=True`.
  - `backend/main.py`: `CORSMiddleware` allowing `http://localhost:3000` (configurable via `AUDIT_ALLOWED_ORIGINS`) and exposing `X-Used-Fixture`. Serves `GET /health` (and `/healthz` alias) and `POST /audit` returning `AuditReport` plus `X-Used-Fixture: true|false`.
  - `backend/tests/test_audit.py`: 15 tests covering `/health`, fixture integrity & replay mirror, missing-key fallback, Gemini structured output & network error fallback, OpenAI-compatible 429/parse-error/success paths, schema validation, `X-Used-Fixture` header toggling, and CORS preflight/expose headers.
- **Frontend**: Next.js App Router + TypeScript + Tailwind dark mode (`#7f5af0` accents) in `frontend/`.
  - `frontend/components/EvidenceRoom.tsx`: Evidence Room UI wired to `POST ${NEXT_PUBLIC_API_URL}/audit` (defaults to `http://localhost:8000`). Reads `X-Used-Fixture` (case-insensitive) to toggle the `LIVE` / `FIXTURE` badge accurately. Falls back to `/replay.json` only when the backend is unreachable (network error); HTTP/validation errors surface inline. Selecting any claim (`claim-001`..`claim-004`) always renders non-empty `evidence_quote`, `confidence`, and `patch_diff`.
- **Environment**: `.env.example` defines `GEMINI_API_KEY=`, `GEMINI_MODEL=gemini-2.5-flash`, `NEXT_PUBLIC_API_URL=http://localhost:8000`, and optional OpenAI-compatible/NVIDIA NIM & runtime settings.

## One-Command Startup

- **Windows (PowerShell)**:
  ```powershell
  .\start.ps1
  ```
- **macOS / Linux / Git Bash**:
  ```bash
  ./run-all.sh
  ```

Both scripts copy `.env.example` to `.env` if missing, start `uvicorn backend.main:app --reload --port 8000` and `npm --prefix frontend run dev`, wait for `http://localhost:8000/health`, print readiness URLs (`http://localhost:3000`, `http://localhost:8000/health`, `http://localhost:8000/docs`), and cleanly stop child processes on exit.

## Verification Commands

From `rewind-audit/`:

```powershell
.venv\Scripts\python.exe -m pytest backend/tests/test_audit.py -v
npm --prefix frontend run lint
npm --prefix frontend run build
```

Without `GEMINI_API_KEY` (or fallback provider key), `POST /audit` deterministically returns `backend/fixtures/sample_case.json` with `X-Used-Fixture: true`. With a valid API key, live responses return `X-Used-Fixture: false`.
