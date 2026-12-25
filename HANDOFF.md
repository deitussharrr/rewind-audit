# Claude Code Backend Handoff

## Frontend files

Created the following frontend files:

- `frontend/package.json`
- `frontend/package-lock.json`
- `frontend/tsconfig.json`
- `frontend/next.config.ts`
- `frontend/postcss.config.mjs`
- `frontend/eslint.config.mjs`
- `frontend/next-env.d.ts`
- `frontend/app/layout.tsx`
- `frontend/app/page.tsx`
- `frontend/app/globals.css`
- `frontend/components/EvidenceRoom.tsx`
- `frontend/public/replay.json`
- `frontend/README.md`

The fixture source is `backend/fixtures/sample_case.json`; the public replay JSON mirrors it exactly. Shared stack and contract instructions are in root `AGENTS.md`.

## Backend implementation

The backend contract is implemented in `backend/schemas.py` with Pydantic v2 validation, `backend/verifier.py` for OpenAI-compatible provider calls and deterministic fixture fallback, and `backend/main.py` for the FastAPI routes. `POST /audit` validates an `AuditRequest`, returns `AuditReport`, sets `X-Used-Fixture`, and permits `http://localhost:3000` via CORS by default.

Without `AUDIT_API_KEY`, on upstream HTTP 429, or on malformed provider output, the API loads `backend/fixtures/sample_case.json`. Network and other upstream provider errors return a sanitized 502 response. The frontend sends specification and implementation text in its request body and falls back to `/replay.json` for request or response errors.

## Verification commands

From `rewind-audit/`, run:

```powershell
python -m pip install -r backend\requirements-dev.txt
pytest backend/tests/test_audit.py
uvicorn backend.main:app --reload --port 8000
```

Then open `http://localhost:3000` and verify the **Run live audit** request, replay fallback, and `X-Used-Fixture` response header.

## UI Polish Pass

The Evidence Room now uses a restrained engineering-tool layout with a compact utility bar, selectable replay/live cases, readable claim cards, syntax-colored patch diffs, evidence and abstention callouts, and telemetry that reflects `X-Used-Fixture`. The `/audit` request and response contract and `/replay.json` fixture mirror remain unchanged.
