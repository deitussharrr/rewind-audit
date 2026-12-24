# RewindAudit Shared Contract

## Stack

- Backend: FastAPI + Pydantic v2 in `backend/`.
- Frontend: Next.js App Router + TypeScript + Tailwind dark mode in `frontend/`.
- Use npm for frontend package management.
- Use `#7f5af0` as the frontend accent color.

## API contract

`ClaimAudit` contains:

- `claim_id`: string
- `statement`: string
- `verdict`: `"VERIFIED" | "DRIFTED" | "UNSUPPORTED" | "ABSTAINED"`
- `confidence`: number from `0` to `1`, inclusive
- `evidence_quote`: string
- `patch_diff`: string

`AuditReport` contains:

- `case_title`: string
- `drift_score`: number from `0` to `100`, inclusive
- `claims`: an array of `ClaimAudit`

## Implementation rules

- Never hardcode secrets. Keep configuration out of source control and provide a `.env.example`.
- On a missing API key, HTTP 429, or parse error, deterministically return `backend/fixtures/sample_case.json`.
- Keep API responses and replay data aligned with the contracts above.
