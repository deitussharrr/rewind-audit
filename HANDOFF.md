# Claude Code Backend Handoff

## Frontend files

Created the following frontend files:

- `frontend/package.json`
- `frontend/tsconfig.json`
- `frontend/next.config.ts`
- `frontend/postcss.config.mjs`
- `frontend/eslint.config.mjs`
- `frontend/app/layout.tsx`
- `frontend/app/page.tsx`
- `frontend/app/globals.css`
- `frontend/components/EvidenceRoom.tsx`
- `frontend/public/replay.json`
- `frontend/README.md`

The fixture source is `backend/fixtures/sample_case.json`; the public replay JSON mirrors it exactly. Shared stack and contract instructions are in root `AGENTS.md`.

## Required backend contract

Implement `backend/schemas.py` with Pydantic v2 models matching root `AGENTS.md`: `ClaimAudit` has `claim_id: str`, `statement: str`, `verdict` restricted to `VERIFIED | DRIFTED | UNSUPPORTED | ABSTAINED`, `confidence` constrained to `[0, 1]`, `evidence_quote: str`, and `patch_diff: str`. `AuditReport` has `case_title: str`, `drift_score` constrained to `[0, 100]`, and `claims: list[ClaimAudit]`.

Implement `backend/main.py` with `POST /audit` returning a validated `AuditReport`. Configure CORS to allow `http://localhost:3000`. Include `X-Used-Fixture: true` when the deterministic fixture was used and `false` for a live result. On missing API key, provider HTTP 429, or response parse errors, load `backend/fixtures/sample_case.json` and return that exact report. Keep the fixture path stable relative to the backend module; do not hardcode secrets. The frontend POSTs JSON to `http://localhost:8000/audit` and falls back to `/replay.json` when the live request fails or its response is invalid.

`backend/verifier.py` should perform the verification used by the endpoint and return data matching `AuditReport`. The endpoint must retain deterministic fixture behavior if no provider key is configured.

## Verification commands

From `rewind-audit/`, run:

```powershell
pytest backend/tests/test_audit.py
uvicorn backend.main:app --reload --port 8000
```

Then open `http://localhost:3000` and verify the **Run live audit** request, replay fallback, and `X-Used-Fixture` response header.
