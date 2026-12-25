from __future__ import annotations

import asyncio
import contextvars
import hmac
import json
import logging
import re
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any

request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")

_SECRET_PATTERNS: tuple[re.Pattern[str], ...] = (
    # PEM private keys
    re.compile(
        r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
        re.DOTALL,
    ),
    # OpenAI / Anthropic / Stripe-style sk- keys
    re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b"),
    # Google / Gemini API keys
    re.compile(r"\bAIza[0-9A-Za-z_-]{30,}\b"),
    # NVIDIA NIM keys
    re.compile(r"\bnvapi-[A-Za-z0-9_-]{20,}\b"),
    # GitHub personal access tokens
    re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
    # AWS access keys
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    # Bearer tokens
    re.compile(r"(?i)\b(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}"),
)

_LOG_RECORD_RESERVED = frozenset(
    {
        "args",
        "asctime",
        "created",
        "exc_info",
        "exc_text",
        "filename",
        "funcName",
        "levelname",
        "levelno",
        "lineno",
        "module",
        "msecs",
        "message",
        "msg",
        "name",
        "pathname",
        "process",
        "processName",
        "relativeCreated",
        "stack_info",
        "taskName",
        "thread",
        "threadName",
    }
)


class JsonLogFormatter(logging.Formatter):
    """Structured JSON formatter suitable for production log aggregation."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": request_id_ctx.get(),
        }
        for key, value in record.__dict__.items():
            if key not in _LOG_RECORD_RESERVED and not key.startswith("_"):
                payload[key] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str, ensure_ascii=False)


def configure_logging(log_format: str = "json", level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    if log_format.lower() == "text":
        handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
        )
    else:
        handler.setFormatter(JsonLogFormatter())
    root.handlers = [handler]


def scrub_secrets(text: str) -> tuple[str, int]:
    """Redact common API keys, tokens, and private keys before outbound LLM calls."""
    redacted_count = 0
    result = text
    for idx, pattern in enumerate(_SECRET_PATTERNS):
        if idx == len(_SECRET_PATTERNS) - 1:
            # Preserve "Bearer " prefix.
            result, count = pattern.subn(r"\1[REDACTED]", result)
        else:
            result, count = pattern.subn("[REDACTED_SECRET]", result)
        redacted_count += count
    return result, redacted_count


def verify_api_key(expected_secret: str, authorization: str | None, api_key_header: str | None) -> bool:
    """Constant-time verification against X-API-Key or Authorization: Bearer <token>."""
    candidate: str | None = None
    if api_key_header and api_key_header.strip():
        candidate = api_key_header.strip()
    elif authorization and authorization.strip():
        parts = authorization.strip().split(None, 1)
        if len(parts) == 2 and parts[0].lower() == "bearer":
            candidate = parts[1].strip()
    if not candidate:
        return False
    return hmac.compare_digest(candidate.encode("utf-8"), expected_secret.encode("utf-8"))


class SlidingWindowRateLimiter:
    """In-memory per-key sliding-window rate limiter (per-worker)."""

    def __init__(self, max_requests: int, window_seconds: float = 60.0) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = {}
        self._lock = asyncio.Lock()

    async def allow(self, key: str) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        if self.max_requests <= 0:
            return True, 0
        now = time.monotonic()
        cutoff = now - self.window_seconds
        async with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])) + 1)
                return False, retry_after
            bucket.append(now)
            # Opportunistically prune empty buckets if map grows large.
            if len(self._hits) > 4096:
                stale = [k for k, v in self._hits.items() if not v or v[-1] <= cutoff]
                for k in stale:
                    del self._hits[k]
            return True, 0

    def reset(self) -> None:
        self._hits.clear()
