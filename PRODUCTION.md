# RewindAudit Production Deployment Guide

## Architecture

- **Frontend (`frontend/`)**: Next.js 15 standalone server running as non-root `nextjs` on port `3000`. When built with `NEXT_PUBLIC_USE_API_PROXY=true`, browser requests hit same-origin `POST /api/audit`, which reads `BACKEND_API_URL` at runtime and forwards the optional server-only `AUDIT_AUTH_TOKEN` header so credentials never enter the client bundle.
- **Backend (`backend/`)**: FastAPI + Pydantic v2 running under multi-worker `uvicorn` (no `--reload`) as non-root `appuser` on port `8000`, bound to `127.0.0.1` in `docker-compose.yml` so only the frontend container or reverse proxy reaches it.

## Required Production Environment Variables

Copy `.env.example` to `.env` (never commit `.env`) and configure:

| Variable | Recommended Production Value | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` (or fallback key) | `<secret>` | Required when `AUDIT_FIXTURE_FALLBACK_ON_ERROR=false`. |
| `AUDIT_ENV` | `production` | Enables HSTS header and production metadata. |
| `AUDIT_FIXTURE_FALLBACK_ON_ERROR` | `false` | Returns explicit `429`/`502`/`503` instead of fixture data on outages or missing keys. |
| `AUDIT_AUTH_TOKEN` | `<random-32+-byte-secret>` | Required via `X-API-Key` or `Authorization: Bearer` on `POST /audit`. |
| `AUDIT_RATE_LIMIT_RPM` | `60` | Per-worker sliding-window limit per client IP. Use a reverse proxy / Redis limit for multi-node scale. |
| `AUDIT_MAX_CONCURRENT` | `10` | Per-worker concurrency semaphore (`503` when saturated). |
| `AUDIT_MAX_RETRIES` | `2` | Retries transient `429`/`5xx`/network errors with exponential backoff and `Retry-After` handling. |
| `AUDIT_SCRUB_SECRETS` | `true` | Redacts common API keys, Bearer tokens, and PEM private keys prior to outbound LLM calls. |
| `AUDIT_TRUST_PROXY_HEADERS` | `true` | Only behind a trusted reverse proxy (Caddy/nginx/ALB/Cloudflare). |
| `AUDIT_ALLOWED_ORIGINS` | `https://your-domain.example` | Restrict browser CORS origins to your production origin(s). |
| `AUDIT_LOG_FORMAT` | `json` | Structured JSON logs with `request_id`, `status_code`, `duration_ms`, and `used_fixture`. |

## Launch with Docker Compose

```bash
cp .env.example .env
# Edit .env with GEMINI_API_KEY, AUDIT_AUTH_TOKEN, and AUDIT_ALLOWED_ORIGINS
docker compose up -d --build
```

Verify probes:
- Backend liveness: `GET /health` → `200 {"status": "ok"}`
- Backend readiness: `GET /ready` → `200 {"status": "ready", ...}` (returns `503` if no provider key is set and `AUDIT_FIXTURE_FALLBACK_ON_ERROR=false`)
- Frontend liveness: `GET /api/health` → `200 {"status": "ok"}`

## Security & Operations Checklist Before Public Traffic

- Terminate **TLS (HTTPS)** at a reverse proxy or platform load balancer (Caddy, nginx, Cloudflare, Fly.io, Render, or ALB).
- Rotate `GEMINI_API_KEY` and `AUDIT_AUTH_TOKEN` on a regular schedule via your secret manager (not `.env` files on developer laptops).
- Ship container stdout/stderr JSON logs to your log aggregator and alert on elevated `502`/`503`/`429` rates or `used_fixture: true`.
- If running multiple replicas behind a load balancer, enforce **global** rate limiting at the edge/API gateway (the built-in limiter is per-worker in-memory).
- Run a live smoke test against your configured provider key after each deploy (`POST /audit` returns `X-Used-Fixture: false`).
