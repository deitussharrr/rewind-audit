from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.schemas import AuditReport, AuditRequest
from backend.security import (
    SlidingWindowRateLimiter,
    configure_logging,
    request_id_ctx,
    verify_api_key,
)
from backend.verifier import ProviderError, audit, get_settings, load_fixture

logger = logging.getLogger(__name__)
_VALID_REQUEST_ID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def _client_ip(request: Request, trust_proxy_headers: bool) -> str:
    if trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for", "").strip()
        if forwarded:
            return forwarded.split(",")[0].strip() or "unknown"
    return request.client.host if request.client else "unknown"


def create_app() -> FastAPI:
    initial_settings = get_settings()
    configure_logging(initial_settings.log_format, initial_settings.log_level)

    rate_limiter = SlidingWindowRateLimiter(
        max_requests=initial_settings.rate_limit_rpm,
        window_seconds=60.0,
    )
    audit_semaphore = asyncio.Semaphore(initial_settings.max_concurrent_audits)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        active = get_settings()
        load_fixture()
        logger.info(
            "RewindAudit API started",
            extra={
                "env": active.env,
                "provider": active.provider or "none",
                "auth_enabled": active.auth_token is not None,
                "fixture_fallback_enabled": active.fixture_fallback_enabled,
                "rate_limit_rpm": active.rate_limit_rpm,
            },
        )
        yield
        logger.info("RewindAudit API stopping")

    application = FastAPI(
        title="RewindAudit API",
        description="Evidence-based specification drift audits with deterministic replay.",
        version="1.1.0",
        lifespan=lifespan,
    )
    application.state.rate_limiter = rate_limiter
    application.state.audit_semaphore = audit_semaphore

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(initial_settings.allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-API-Key", "X-Request-ID"],
        expose_headers=[
            "X-Used-Fixture",
            "X-Request-ID",
            "X-Secrets-Redacted",
            "Retry-After",
        ],
    )

    @application.middleware("http")
    async def request_context_and_security_headers(request: Request, call_next):
        incoming_id = request.headers.get("x-request-id", "").strip()
        req_id = incoming_id if _VALID_REQUEST_ID.match(incoming_id) else uuid.uuid4().hex
        token = request_id_ctx.set(req_id)
        started = time.perf_counter()

        active_settings = get_settings()
        try:
            # Early request body size guard for POST requests.
            if request.method == "POST":
                content_length = request.headers.get("content-length")
                if content_length is not None:
                    try:
                        if int(content_length) > active_settings.max_body_bytes:
                            return JSONResponse(
                                status_code=413,
                                content={
                                    "detail": "Request payload exceeds maximum allowed size",
                                    "request_id": req_id,
                                },
                                headers={"X-Request-ID": req_id},
                            )
                    except ValueError:
                        pass

            response = await call_next(request)
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            request_id_ctx.reset(token)

        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if active_settings.env == "production":
            response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        if request.url.path == "/audit":
            response.headers["Cache-Control"] = "no-store"

        logger.info(
            "HTTP request completed",
            extra={
                "request_id": req_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
                "used_fixture": response.headers.get("x-used-fixture"),
            },
        )
        return response

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server error", extra={"path": request.url.path})
        req_id = request_id_ctx.get()
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error", "request_id": req_id},
            headers={"X-Request-ID": req_id},
        )

    @application.get("/health", tags=["operations"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @application.get("/healthz", tags=["operations"])
    async def healthcheck() -> dict[str, str]:
        return {"status": "ok"}

    @application.get("/ready", tags=["operations"])
    async def readiness() -> JSONResponse:
        active_settings = get_settings()
        try:
            load_fixture()
            fixture_loaded = True
        except RuntimeError:
            fixture_loaded = False

        ready = fixture_loaded and (
            active_settings.provider is not None or active_settings.fixture_fallback_enabled
        )
        return JSONResponse(
            status_code=200 if ready else 503,
            content={
                "status": "ready" if ready else "degraded",
                "env": active_settings.env,
                "provider": active_settings.provider or "none",
                "fixture_loaded": fixture_loaded,
                "auth_enabled": active_settings.auth_token is not None,
                "fixture_fallback_enabled": active_settings.fixture_fallback_enabled,
            },
        )

    @application.post("/audit", response_model=AuditReport, tags=["audit"])
    async def create_audit(
        audit_request: AuditRequest, request: Request, response: Response
    ) -> AuditReport:
        active_settings = get_settings()

        if active_settings.auth_token is not None:
            authorized = verify_api_key(
                active_settings.auth_token.get_secret_value(),
                request.headers.get("authorization"),
                request.headers.get("x-api-key"),
            )
            if not authorized:
                raise HTTPException(status_code=401, detail="Invalid or missing API credentials")

        # Keep limiter synced with dynamic settings changes in tests/env reloads.
        limiter: SlidingWindowRateLimiter = application.state.rate_limiter
        limiter.max_requests = active_settings.rate_limit_rpm
        client_id = _client_ip(request, active_settings.trust_proxy_headers)
        allowed, retry_after = await limiter.allow(client_id)
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded; please retry shortly",
                headers={"Retry-After": str(retry_after)},
            )

        semaphore: asyncio.Semaphore = application.state.audit_semaphore
        try:
            await asyncio.wait_for(semaphore.acquire(), timeout=1.0)
        except asyncio.TimeoutError as exc:
            raise HTTPException(
                status_code=503,
                detail="Audit service is busy; please retry shortly",
                headers={"Retry-After": "2"},
            ) from exc

        try:
            result = await audit(audit_request, active_settings)
        except ProviderError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
        finally:
            semaphore.release()

        response.headers["X-Used-Fixture"] = "true" if result.used_fixture else "false"
        if result.secrets_redacted > 0:
            response.headers["X-Secrets-Redacted"] = str(result.secrets_redacted)
        return result.report

    return application


app = create_app()
