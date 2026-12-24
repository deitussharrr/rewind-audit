# RewindAudit

RewindAudit makes product promises auditable. It puts a claim rail, code evidence, suggested patch, and an at-a-glance drift score in one evidence room. Every report has a deterministic fixture replay, so the demo works without model credentials or a running backend.

## Quickstart

In one terminal, from `rewind-audit/`:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements-dev.txt
Copy-Item .env.example .env
uvicorn backend.main:app --reload --port 8000
```

In another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use **Instant Replay** to load the checked-in sample. Expand **Audit input** to edit the specification and implementation, then choose **Run live audit**. Live requests use `POST /audit`; missing provider credentials trigger the deterministic backend fixture, and network or invalid API responses fall back to `/replay.json`.

To run a real model-backed audit, set `AUDIT_API_KEY` in `.env` and configure `AUDIT_API_URL` / `AUDIT_MODEL` if using a different OpenAI-compatible provider. Submitted spec and source text is sent to that configured provider; never paste credentials or code you are not authorized to share. Without a provider key, the app still runs end-to-end using the deterministic fixture.

Verify the frontend:

```powershell
pytest backend\tests\test_audit.py
npm --prefix frontend run lint
npm --prefix frontend run build
```

## Architecture

- `app/` provides the Next.js App Router entry point, global dark styling, and page shell.
- `components/EvidenceRoom.tsx` owns the interactive claim rail, evidence/diff comparison, drift meter, live audit request, deterministic replay, patch copy, and JSON export.
- `public/replay.json` mirrors `../backend/fixtures/sample_case.json` and is served as a static offline fixture.
- `../AGENTS.md` is the shared source of truth for the API contract and stack.

The UI consumes `AuditReport` (`case_title`, `drift_score`, `claims`) and `ClaimAudit` (`claim_id`, `statement`, `verdict`, `confidence`, `evidence_quote`, `patch_diff`). The FastAPI backend validates provider output, restricts browser CORS, emits `X-Used-Fixture`, and provides `/healthz`; the API key remains server-side. Deployments exposed beyond local development should add authentication and rate limiting at the edge.

## Devpost demo script (2–4 minutes)

1. **Set the scene (20 sec):** “A release can pass tests while the implementation quietly stops matching its spec. RewindAudit makes that gap visible, claim by claim.”
2. **Show the evidence room (35 sec):** Point out the left rail and four outcomes: verified, drifted, unsupported, and abstained. Explain that abstention is an explicit, honest state when the evidence is inconclusive.
3. **Inspect drift (45 sec):** Select the cart-total claim. Compare its spec statement with the code evidence and proposed patch. Call out the confidence and quote so reviewers can trace the verdict instead of trusting a black box.
4. **Replay the audit (25 sec):** Click **Instant Replay**. The report loads from the checked-in fixture, giving judges a reliable demo without network access or credentials.
5. **Show the handoff (35 sec):** Copy the suggested patch, then export the report as JSON. These actions turn findings into a reviewable artifact and a developer next step.
6. **Close with live mode (30 sec):** If the API is running, click **Run live audit** and show the live indicator; otherwise point out the automatic fixture fallback. “The same contract powers live verification and deterministic replay.”
