# RewindAudit

RewindAudit makes product promises auditable. It puts a claim rail, code evidence, suggested patch, and an at-a-glance drift score in one evidence room. Every report has a deterministic fixture replay, so the demo works without model credentials or a running backend.

## Quickstart

```powershell
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Use **Instant Replay** to load the checked-in sample, or start the backend at `http://localhost:8000` and choose **Run live audit**. Live requests use `POST /audit`; network, HTTP, or response-parse failures fall back to `/replay.json`.

Verify the frontend:

```powershell
npm run lint
npm run build
```

## Architecture

- `app/` provides the Next.js App Router entry point, global dark styling, and page shell.
- `components/EvidenceRoom.tsx` owns the interactive claim rail, evidence/diff comparison, drift meter, live audit request, deterministic replay, patch copy, and JSON export.
- `public/replay.json` mirrors `../backend/fixtures/sample_case.json` and is served as a static offline fixture.
- `../AGENTS.md` is the shared source of truth for the API contract and stack.

The UI consumes `AuditReport` (`case_title`, `drift_score`, `claims`) and `ClaimAudit` (`claim_id`, `statement`, `verdict`, `confidence`, `evidence_quote`, `patch_diff`). The optional backend API key belongs in backend environment configuration, never in the browser.

## Devpost demo script (2–4 minutes)

1. **Set the scene (20 sec):** “A release can pass tests while the implementation quietly stops matching its spec. RewindAudit makes that gap visible, claim by claim.”
2. **Show the evidence room (35 sec):** Point out the left rail and four outcomes: verified, drifted, unsupported, and abstained. Explain that abstention is an explicit, honest state when the evidence is inconclusive.
3. **Inspect drift (45 sec):** Select the cart-total claim. Compare its spec statement with the code evidence and proposed patch. Call out the confidence and quote so reviewers can trace the verdict instead of trusting a black box.
4. **Replay the audit (25 sec):** Click **Instant Replay**. The report loads from the checked-in fixture, giving judges a reliable demo without network access or credentials.
5. **Show the handoff (35 sec):** Copy the suggested patch, then export the report as JSON. These actions turn findings into a reviewable artifact and a developer next step.
6. **Close with live mode (30 sec):** If the API is running, click **Run live audit** and show the live indicator; otherwise point out the automatic fixture fallback. “The same contract powers live verification and deterministic replay.”
