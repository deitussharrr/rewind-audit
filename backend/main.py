from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware

from backend.schemas import AuditReport, AuditRequest
from backend.verifier import ProviderError, audit, get_settings

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    get_settings()
    yield


app = FastAPI(
    title="RewindAudit API",
    description="Evidence-based specification drift audits with deterministic replay.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(get_settings().allowed_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    expose_headers=["X-Used-Fixture"],
)


@app.get("/health", tags=["operations"])
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/healthz", tags=["operations"])
async def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/audit", response_model=AuditReport, tags=["audit"])
async def create_audit(
    request: AuditRequest, response: Response
) -> AuditReport:
    try:
        result = await audit(request)
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    response.headers["X-Used-Fixture"] = "true" if result.used_fixture else "false"
    return result.report
