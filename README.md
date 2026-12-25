# RewindAudit

**Evidence before assumptions.** RewindAudit audits software implementation evidence against written product specifications — claim by claim — with verifiable quotes, suggested patch diffs, honest `ABSTAINED` states, and deterministic offline replay.

Built for **SLAY HACKS 2026**.

## Why RewindAudit?

A release can pass unit tests while quietly drifting away from what product, security, or compliance specs actually promised. Most LLM code reviewers either hallucinate a pass or bury vague feedback in a wall of prose.

RewindAudit turns specification review into a structured **Evidence Room**:

- **4 explicit verdicts**: `VERIFIED`, `DRIFTED`, `UNSUPPORTED`, and **`ABSTAINED`** (when evidence is inconclusive, the verifier refuses to guess).
- **Traceable evidence**: Every claim links a confidence score (`0..1`), an exact `evidence_quote`, and a copyable `patch_diff`.
- **Single drift score**: Roll-up `0..100` score for instant release triage.
- **Deterministic replay**: Same API contract powers both live LLM verification and checked-in offline fixture replay (`X-Used-Fixture: true|false` badge always visible).
- **Responsible AI by design**: Treats user spec/code as untrusted data (prompt-injection framing), automatically redacts high-confidence secrets before outbound LLM calls (`X-Secrets-Redacted`), validates every response strictly with Pydantic v2, and surfaces honest `ABSTAINED` verdicts.

## Architecture

```mermaid
flowchart LR
    UI["Next.js 15 Evidence Room<br/>(dark UI, #7f5af0 accents)"] -->|"POST /audit (or /api/audit proxy)"| API["FastAPI + Pydantic v2"]
    API --> SEC["Auth, Rate Limit,<br/>Body Guard & Secret Scrubber"]
    SEC --> VER["Verifier<br/>(Gemini / OpenAI-compatible / NIM)"]
    VER -->|"Missing key / 429 / error<br/>(fallback mode)"| FIX["backend/fixtures/sample_case.json<br/>X-Used-Fixture: true"]
    VER -->|"Valid AuditReport"| LIVE["Structured AuditReport<br/>X-Used-Fixture: false"]
    UI -.->|"Backend unreachable"| REPLAY["frontend/public/replay.json"]
```

## One-Command Quickstart

### Windows (PowerShell)

```powershell
.\start.ps1
```

### macOS / Linux / Git Bash

```bash
chmod +x run-all.sh
./run-all.sh
```

Both scripts copy `.env.example` → `.env` if missing, start the backend (`uvicorn` on `:8000`) and frontend (`next dev` on `:3000`), wait for `/health`, and print readiness URLs:

- **Evidence Room UI**: http://localhost:3000
- **Backend Health**: http://localhost:8000/health
- **API Docs (Swagger)**: http://localhost:8000/docs

No API key is required to run end-to-end — without `GEMINI_API_KEY` (or a fallback key), `POST /audit` deterministically returns `backend/fixtures/sample_case.json` and displays the **FIXTURE** badge.

### Live AI Mode

Add a key to `.env` (never committed):

```env
# Option A: NVIDIA NIM with Qwen4 35B (auto-configured)
NVIDIA_API_KEY=nvapi-your_key

# Option B: Google Gemini structured JSON output
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

When using `NVIDIA_API_KEY`, RewindAudit automatically targets `https://integrate.api.nvidia.com/v1/chat/completions` with `qwen/qwen4-35b-a3b` (`enable_thinking: false` for fast, clean JSON). OpenAI-compatible endpoints are also supported via `AUDIT_API_KEY`, `AUDIT_API_URL`, and `AUDIT_MODEL`.

## API Contract

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/health` (`/healthz`) | `GET` | Liveness check (`{"status": "ok"}`) |
| `/ready` | `GET` | Readiness check (settings, fixture integrity, provider state) |
| `/audit` | `POST` | Returns `AuditReport` JSON + `X-Used-Fixture`, `X-Request-ID`, and optional `X-Secrets-Redacted` headers |

```json
{
  "case_title": "Checkout v2 — release candidate audit",
  "drift_score": 42,
  "claims": [
    {
      "claim_id": "claim-001",
      "statement": "The checkout endpoint requires an authenticated user.",
      "verdict": "VERIFIED",
      "confidence": 0.98,
      "evidence_quote": "Depends on: [authorizeUser, loadCart]",
      "patch_diff": "+ router.post('/checkout', authorizeUser, loadCart, createOrder)"
    }
  ]
}
```

## Verification & Tests

```powershell
.venv\Scripts\python.exe -m pytest backend/tests/test_audit.py -v
npm --prefix frontend run lint
npx --prefix frontend tsc --noEmit
npm --prefix frontend run build
```

Current status:
- **25/25** backend tests passing (health/readiness, fixture/replay parity, Gemini structured output, OpenAI-compatible/NIM fallback, retries, strict prod mode, secret scrubbing, auth, rate limiting, `413` body guard, schema validation, CORS/headers).
- Frontend ESLint, TypeScript `tsc --noEmit`, and Next.js 15 standalone build passing cleanly.

## Production Deployment

Dockerfiles (`backend/Dockerfile`, `frontend/Dockerfile`), `docker-compose.yml`, GitHub Actions CI (`.github/workflows/ci.yml`), same-origin `/api/audit` runtime proxy, and security hardening are included. See [PRODUCTION.md](PRODUCTION.md) for the full deployment guide and environment matrix.

## Tech Stack

- **Backend**: Python 3.13, FastAPI, Pydantic v2, httpx, uvicorn, python-dotenv, pytest
- **Frontend**: Next.js 15 (App Router, standalone), React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **AI**: Google Gemini structured JSON output (`responseSchema`), OpenAI-compatible / NVIDIA NIM fallback
