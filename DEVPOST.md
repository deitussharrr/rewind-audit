# SLAY HACKS 2026 — Devpost Submission Copy

Copy and paste the sections below directly into your Devpost submission form.

---

## 1. Project Name and Overview

**Project Name:** RewindAudit

**Tagline:** Evidence before assumptions — replayable AI audits that catch spec drift before code ships.

**Elevator Pitch / Overview:**
RewindAudit is an AI-powered specification-drift auditor presented as an interactive dark-mode **Evidence Room**. Instead of outputting vague prose reviews or hallucinating "looks good to me," it evaluates each written product claim against implementation evidence and emits one of four strictly validated verdicts — `VERIFIED`, `DRIFTED`, `UNSUPPORTED`, or **`ABSTAINED`** — backed by a confidence score, an exact evidence quote, a copyable patch diff, and a deterministic offline replay mode.

---

## 2. Problem and Solution

**The Problem:**
Modern teams move fast with AI-assisted coding and frequent PRs. Code can compile, pass CI, and still quietly drift away from what the product, security, or compliance spec promised (e.g., calculating cart totals from stale prices, dropping retries, or losing guest contact persistence). Standard LLM code-review tools compound the problem: they hide reasoning in unstructured text, confidently guess when evidence is missing, and rarely tell reviewers whether the output is live or cached.

**Who It's For:**
Software engineers, tech leads, code reviewers, security auditors, and student/hackathon teams shipping rapidly from written specs or PR descriptions.

**The Solution:**
RewindAudit turns spec verification into a structured, reviewable artifact:
1. **Claim-by-claim verdict rail** (`VERIFIED`, `DRIFTED`, `UNSUPPORTED`, `ABSTAINED`) so reviewers immediately see what holds up, what drifted, what lacks evidence, and where the AI refused to guess.
2. **Evidence & Abstention panel** pairing the spec statement, syntax-colored `patch_diff`, exact `evidence_quote`, and confidence score (`0..1`).
3. **Drift telemetry & handoff** with a `0..100` drift score, verdict breakdown, one-click **Copy Patch**, and **Export JSON**.
4. **Honest provenance** via the live **`LIVE` / `FIXTURE`** badge driven directly by the backend `X-Used-Fixture` response header.

---

## 3. AI Implementation & Responsible AI

- **Primary Model (Structured JSON Output):** Google **Gemini** (`gemini-2.5-flash` via REST `generateContent` with `responseMimeType: "application/json"` and an explicit OpenAPI-subset `responseSchema`), authenticated through the `x-goog-api-key` header (never leaked into query URLs).
- **Multi-Provider Fallback:** OpenAI-compatible and **NVIDIA NIM** endpoints (`AUDIT_API_KEY`, `NVIDIA_API_KEY`, or `OPENAI_API_KEY`) sharing the exact same schema and prompt contract.
- **Strict Output Validation:** Every provider response is parsed and validated against Pydantic v2 models (`ClaimAudit`, `AuditReport`) with strict bounds (`confidence` in `0..1`, `drift_score` in `0..100`, boolean rejection, `extra="forbid"`).
- **Responsible AI Guardrails:**
  - **Explicit Abstention:** The verifier is instructed to output `ABSTAINED` when evidence is insufficient rather than fabricating proof.
  - **Prompt-Injection Framing:** User-supplied specification and implementation text is delimited and explicitly framed as untrusted data.
  - **Automatic Secret Scrubbing:** High-confidence secret patterns (`sk-`, `AIza`, `nvapi-`, `ghp_`, `github_pat_`, AWS keys, Bearer tokens, PEM private keys) are redacted prior to outbound LLM calls, and the redaction count is surfaced transparently via `X-Secrets-Redacted` and in the UI.
  - **Transparent Replay Fallback:** On missing API key, HTTP 429, network error, or malformed output (in demo/fallback mode), the backend deterministically returns `backend/fixtures/sample_case.json` and marks `X-Used-Fixture: true`. In strict production mode (`AUDIT_FIXTURE_FALLBACK_ON_ERROR=false`), outages surface explicit `429`/`502`/`503` errors instead of masking failures.
- **Production-Grade Engineering:** Retries with exponential backoff and `Retry-After` handling, optional constant-time API key auth (`AUDIT_AUTH_TOKEN`), per-IP sliding-window rate limiting, concurrency semaphore, `413` body-size guard, structured JSON logs with `X-Request-ID`, security headers (HSTS in prod, `no-store` on `/audit`), same-origin Next.js `/api/audit` runtime proxy, multi-stage non-root Dockerfiles, `docker-compose.yml`, GitHub Actions CI, and **25/25 passing backend tests**.

---

## 4. Working Demo & Setup Instructions

- **GitHub Repository:** `https://github.com/deitussharrr/rewind-audit`
- **One-Command Local Run (Windows):** `.\start.ps1`
- **One-Command Local Run (macOS / Linux / Git Bash):** `./run-all.sh`
- **Docker Compose (Production Mode):** `docker compose up -d --build` (see `PRODUCTION.md`)
- **Offline / Zero-Key Evaluation:** Reviewers do **not** need an API key to test the complete workflow. Starting the app without `GEMINI_API_KEY` runs end-to-end against the deterministic Checkout v2 fixture (`X-Used-Fixture: true`). Adding `GEMINI_API_KEY` switches immediately to live Gemini structured audits (`X-Used-Fixture: false`).

---

## 5. Screenshots Checklist (capture at 1440×900 dark mode)

1. **Evidence Room — Drifted Claim (`claim-002`):** Shows the claim rail, `DRIFTED` badge, syntax-colored price vs. `snapshotPrice` diff, evidence quote, confidence (`94%`), and drift score (`42/100`).
2. **Abstained Claim (`claim-004`):** Highlights Responsible AI — `ABSTAINED` verdict with "Reason for abstention" and `31% confidence`.
3. **Audit Input Drawer Expanded:** Shows editable specification and implementation textareas ready for `Run Audit`.
4. **Telemetry & Provenance Badge:** Clearly visible `LIVE AUDIT` / `FIXTURE REPLAY` badge, verdict counts, **Copy Patch**, and **Export JSON** buttons.
5. **Passing Verification Terminal (optional bonus):** Shows `25 passed` pytest output + clean build.

---

## 6. Source Code & Stack

- **Repository:** `https://github.com/deitussharrr/rewind-audit`
- **Stack:** FastAPI, Pydantic v2, httpx, uvicorn, pytest · Next.js 15 (App Router, standalone), React 19, TypeScript, Tailwind CSS v4, Lucide Icons · Gemini structured JSON / OpenAI-compatible / NVIDIA NIM · Docker + GitHub Actions CI.

---

## 7. Demo Video Script (2 min 45 sec)

- **0:00–0:20 | Hook & Problem:** "Code can pass every unit test and still silently drift away from what the spec promised. Standard AI reviewers dump prose and guess when evidence is missing. RewindAudit makes every claim traceable."
- **0:20–0:55 | Evidence Room Walkthrough:** Launch http://localhost:3000. Point out the 4 verdicts (`VERIFIED`, `DRIFTED`, `UNSUPPORTED`, `ABSTAINED`), drift score (`42/100`), and click **`claim-002` (DRIFTED)** — read the exact code quote and red/green patch diff (`item.price` → `item.snapshotPrice`).
- **0:55–1:20 | Responsible AI — Abstention:** Click **`claim-004` (ABSTAINED)**. Explain why abstaining at `31% confidence` beats hallucinating a pass when contact persistence lives in an external identity provider.
- **1:20–1:50 | Audit Input & Run Audit:** Open **Audit input**, click **Run Audit**, and point to the `LIVE` / `FIXTURE` provenance badge driven by `X-Used-Fixture`. Mention automatic secret scrubbing (paste/mention a fake `sk-...` key getting redacted before leaving the server).
- **1:50–2:15 | Developer Handoff:** Click **Copy Patch** and **Export JSON**, showing how findings turn directly into PR review actions and structured artifacts.
- **2:15–2:45 | Engineering & Close:** Briefly flash `pytest` (`25 passed`), `backend/verifier.py` (Gemini `responseSchema` + retries + strict prod toggle), and `docker-compose.yml`. Close with: "RewindAudit: evidence before assumptions. Live when connected, deterministic when offline."
