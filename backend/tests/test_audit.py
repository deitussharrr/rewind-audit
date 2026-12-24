from __future__ import annotations

import asyncio
import json
from collections.abc import Iterator
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest

from backend import main, verifier
from backend.schemas import AuditReport
from backend.verifier import (
    AuditResult,
    _ProviderParseError,
    _ProviderRateLimited,
)

FIXTURE_PATH = Path(__file__).parents[1] / "fixtures" / "sample_case.json"
REQUEST = {
    "case_title": "Checkout audit",
    "specification": "Checkout requires authentication.",
    "implementation": "router.post('/checkout', authorizeUser, createOrder)",
}


@pytest.fixture(autouse=True)
def clear_settings_cache(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("AUDIT_API_KEY", "")
    verifier.get_settings.cache_clear()
    yield
    verifier.get_settings.cache_clear()


async def post_json(
    path: str,
    payload: dict[str, object] | None = None,
    headers: dict[str, str] | None = None,
) -> httpx.Response:
    transport = httpx.ASGITransport(app=main.app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://testserver"
    ) as client:
        return await client.post(path, json=payload, headers=headers)


def test_missing_api_key_returns_exact_fixture_and_header() -> None:
    expected = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    response = asyncio.run(post_json("/audit", REQUEST))

    assert response.status_code == 200
    assert response.json() == expected
    assert response.headers["x-used-fixture"] == "true"


def test_audit_rejects_out_of_range_confidence() -> None:
    invalid_report = {
        "case_title": "invalid",
        "drift_score": 10,
        "claims": [
            {
                "claim_id": "c1",
                "statement": "A claim",
                "verdict": "VERIFIED",
                "confidence": 1.2,
                "evidence_quote": "evidence",
                "patch_diff": "",
            }
        ],
    }

    with pytest.raises(ValueError):
        AuditReport.model_validate(invalid_report)


@pytest.mark.parametrize("provider_error", [_ProviderRateLimited(), _ProviderParseError()])
def test_rate_limit_and_parse_error_use_fixture(
    monkeypatch: pytest.MonkeyPatch, provider_error: Exception
) -> None:
    monkeypatch.setenv("AUDIT_API_KEY", "test-token")
    verifier.get_settings.cache_clear()

    async def fail_provider(*args: object, **kwargs: object) -> AuditReport:
        raise provider_error

    monkeypatch.setattr(verifier, "_request_provider", fail_provider)
    result = asyncio.run(
        verifier.audit(
            verifier.AuditRequest.model_validate(REQUEST), verifier.get_settings()
        )
    )

    assert result.used_fixture is True
    assert result.report.model_dump(mode="json") == json.loads(
        FIXTURE_PATH.read_text(encoding="utf-8")
    )


@pytest.mark.parametrize(
    ("status_code", "content"),
    [
        (429, {"error": {"message": "rate limited"}}),
        (200, {"choices": [{"message": {"content": "not valid json"}}]}),
    ],
)
def test_real_provider_rate_limit_and_invalid_json_fall_back(
    monkeypatch: pytest.MonkeyPatch,
    status_code: int,
    content: dict[str, object],
) -> None:
    monkeypatch.setenv("AUDIT_API_KEY", "test-token")
    verifier.get_settings.cache_clear()
    transport = httpx.MockTransport(
        lambda request: httpx.Response(status_code, json=content, request=request)
    )
    original_client = httpx.AsyncClient
    monkeypatch.setattr(
        verifier.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(transport=transport, **kwargs),
    )

    result = asyncio.run(
        verifier.audit(
            verifier.AuditRequest.model_validate(REQUEST), verifier.get_settings()
        )
    )

    assert result.used_fixture is True
    assert result.report.model_dump(mode="json") == json.loads(
        FIXTURE_PATH.read_text(encoding="utf-8")
    )


def test_provider_success_parses_report(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUDIT_API_KEY", "test-token")
    verifier.get_settings.cache_clear()
    expected = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    transport = httpx.MockTransport(
        lambda request: httpx.Response(
            200,
            json={
                "choices": [
                    {"message": {"content": json.dumps(expected, ensure_ascii=False)}}
                ]
            },
            request=request,
        )
    )
    original_client = httpx.AsyncClient
    monkeypatch.setattr(
        verifier.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(transport=transport, **kwargs),
    )

    result = asyncio.run(
        verifier.audit(
            verifier.AuditRequest.model_validate(REQUEST), verifier.get_settings()
        )
    )

    assert result.used_fixture is False
    assert result.report.model_dump(mode="json") == expected


def test_live_result_sets_fixture_header_false(monkeypatch: pytest.MonkeyPatch) -> None:
    report = AuditReport.model_validate(json.loads(FIXTURE_PATH.read_text(encoding="utf-8")))
    monkeypatch.setattr(
        main,
        "audit",
        AsyncMock(return_value=AuditResult(report=report, used_fixture=False)),
    )
    response = asyncio.run(post_json("/audit", REQUEST))

    assert response.status_code == 200
    assert response.headers["x-used-fixture"] == "false"
    assert response.json() == report.model_dump(mode="json")


def test_cors_preflight_allows_frontend_origin() -> None:
    async def preflight() -> httpx.Response:
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            return await client.options(
                "/audit",
                headers={
                    "Origin": "http://localhost:3000",
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type",
                },
            )

    response = asyncio.run(preflight())

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    actual_response = asyncio.run(
        post_json("/audit", REQUEST, headers={"Origin": "http://localhost:3000"})
    )
    assert actual_response.headers["access-control-expose-headers"] == "X-Used-Fixture"
