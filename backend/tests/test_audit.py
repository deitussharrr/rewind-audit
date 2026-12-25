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
from backend.security import scrub_secrets
from backend.verifier import (
    AuditResult,
    _ProviderNetworkError,
    _ProviderParseError,
    _ProviderRateLimited,
)

FIXTURE_PATH = Path(__file__).parents[1] / "fixtures" / "sample_case.json"
REPLAY_PATH = Path(__file__).parents[2] / "frontend" / "public" / "replay.json"
REQUEST = {
    "case_title": "Checkout audit",
    "specification": "Checkout requires authentication.",
    "implementation": "router.post('/checkout', authorizeUser, createOrder)",
}


@pytest.fixture(autouse=True)
def clear_settings_cache(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for var in (
        "AUDIT_ENV",
        "GEMINI_API_KEY",
        "GEMINI_MODEL",
        "GEMINI_API_URL",
        "AUDIT_API_KEY",
        "AUDIT_API_URL",
        "AUDIT_MODEL",
        "NVIDIA_API_KEY",
        "OPENAI_API_KEY",
        "AUDIT_AUTH_TOKEN",
        "AUDIT_RATE_LIMIT_RPM",
        "AUDIT_MAX_RETRIES",
        "AUDIT_MAX_BODY_BYTES",
        "AUDIT_FIXTURE_FALLBACK_ON_ERROR",
        "AUDIT_SCRUB_SECRETS",
    ):
        monkeypatch.setenv(var, "")
    monkeypatch.setenv("AUDIT_MAX_RETRIES", "0")
    monkeypatch.setenv("AUDIT_RATE_LIMIT_RPM", "60")
    verifier.get_settings.cache_clear()
    main.app.state.rate_limiter.reset()
    yield
    verifier.get_settings.cache_clear()
    main.app.state.rate_limiter.reset()


async def get_path(path: str, headers: dict[str, str] | None = None) -> httpx.Response:
    transport = httpx.ASGITransport(app=main.app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://testserver"
    ) as client:
        return await client.get(path, headers=headers)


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


def test_health_and_readiness_endpoints() -> None:
    health = asyncio.run(get_path("/health"))
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}

    ready = asyncio.run(get_path("/ready"))
    assert ready.status_code == 200
    body = ready.json()
    assert body["status"] == "ready"
    assert body["fixture_loaded"] is True


def test_fixture_has_all_four_verdicts_and_mirrors_frontend_replay() -> None:
    fixture_raw = FIXTURE_PATH.read_text(encoding="utf-8")
    replay_raw = REPLAY_PATH.read_text(encoding="utf-8")
    assert fixture_raw == replay_raw

    report = AuditReport.model_validate_json(fixture_raw)
    assert len(report.claims) == 4
    assert {claim.verdict for claim in report.claims} == {
        "VERIFIED",
        "DRIFTED",
        "UNSUPPORTED",
        "ABSTAINED",
    }
    for claim in report.claims:
        assert claim.evidence_quote.strip()
        assert claim.patch_diff.strip()


def test_missing_api_key_returns_exact_fixture_and_header() -> None:
    expected = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    response = asyncio.run(post_json("/audit", REQUEST))

    assert response.status_code == 200
    assert response.json() == expected
    assert response.headers["x-used-fixture"] == "true"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers.get("x-request-id")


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


def test_audit_rejects_booleans_for_numeric_fields() -> None:
    bool_score = {"case_title": "invalid", "drift_score": True, "claims": []}
    bool_conf = {
        "case_title": "invalid",
        "drift_score": 10,
        "claims": [
            {
                "claim_id": "c1",
                "statement": "A claim",
                "verdict": "VERIFIED",
                "confidence": False,
                "evidence_quote": "evidence",
                "patch_diff": "+ ok",
            }
        ],
    }
    for payload in (bool_score, bool_conf):
        with pytest.raises(ValueError):
            AuditReport.model_validate(payload)


def test_audit_rejects_invalid_verdict_and_drift_score() -> None:
    bad_verdict = {
        "case_title": "invalid",
        "drift_score": 10,
        "claims": [
            {
                "claim_id": "c1",
                "statement": "A claim",
                "verdict": "MAYBE",
                "confidence": 0.5,
                "evidence_quote": "evidence",
                "patch_diff": "+ fix",
            }
        ],
    }
    bad_score = {
        "case_title": "invalid",
        "drift_score": 101,
        "claims": [],
    }
    extra_field = {
        "case_title": "invalid",
        "drift_score": 10,
        "claims": [],
        "unexpected": True,
    }

    for payload in (bad_verdict, bad_score, extra_field):
        with pytest.raises(ValueError):
            AuditReport.model_validate(payload)


@pytest.mark.parametrize(
    "provider_error",
    [_ProviderRateLimited(), _ProviderNetworkError(), _ProviderParseError()],
)
def test_provider_errors_use_fixture(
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
    ("provider_error", "expected_status"),
    [
        (_ProviderRateLimited(), 429),
        (_ProviderNetworkError(), 503),
        (_ProviderParseError(), 502),
    ],
)
def test_strict_prod_mode_surfaces_provider_errors(
    monkeypatch: pytest.MonkeyPatch,
    provider_error: Exception,
    expected_status: int,
) -> None:
    monkeypatch.setenv("AUDIT_API_KEY", "test-token")
    monkeypatch.setenv("AUDIT_FIXTURE_FALLBACK_ON_ERROR", "false")
    verifier.get_settings.cache_clear()

    async def fail_provider(*args: object, **kwargs: object) -> AuditReport:
        raise provider_error

    monkeypatch.setattr(verifier, "_request_provider", fail_provider)
    response = asyncio.run(post_json("/audit", REQUEST))
    assert response.status_code == expected_status


def test_strict_prod_mode_missing_key_returns_503(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AUDIT_FIXTURE_FALLBACK_ON_ERROR", "false")
    verifier.get_settings.cache_clear()

    ready = asyncio.run(get_path("/ready"))
    assert ready.status_code == 503

    response = asyncio.run(post_json("/audit", REQUEST))
    assert response.status_code == 503


@pytest.mark.parametrize(
    ("status_code", "content"),
    [
        (429, {"error": {"message": "rate limited"}}),
        (200, {"choices": [{"message": {"content": "not valid json"}}]}),
    ],
)
def test_openai_compatible_rate_limit_and_invalid_json_fall_back(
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


def test_retry_succeeds_after_transient_429(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.setenv("AUDIT_MAX_RETRIES", "2")
    verifier.get_settings.cache_clear()
    monkeypatch.setattr(verifier.asyncio, "sleep", AsyncMock())

    expected = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            return httpx.Response(429, json={"error": "rate limited"}, request=request)
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [{"text": json.dumps(expected, ensure_ascii=False)}]
                        }
                    }
                ]
            },
            request=request,
        )

    transport = httpx.MockTransport(handler)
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
    assert attempts == 2
    assert result.used_fixture is False


def test_gemini_network_error_falls_back_to_fixture(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    verifier.get_settings.cache_clear()

    def raise_connect_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    transport = httpx.MockTransport(raise_connect_error)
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


def test_gemini_success_uses_structured_output_and_scrubs_secrets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    verifier.get_settings.cache_clear()
    expected = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["api_key_header"] = request.headers.get("x-goog-api-key")
        captured["raw_body"] = request.content.decode("utf-8")
        captured["body"] = json.loads(captured["raw_body"])
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": json.dumps(expected, ensure_ascii=False)}
                            ]
                        }
                    }
                ]
            },
            request=request,
        )

    transport = httpx.MockTransport(handler)
    original_client = httpx.AsyncClient
    monkeypatch.setattr(
        verifier.httpx,
        "AsyncClient",
        lambda **kwargs: original_client(transport=transport, **kwargs),
    )

    secret_token = "sk-proj1234567890abcdefghijklmnop"
    req_with_secret = {
        "case_title": "Secret redaction test",
        "specification": "Never leak credentials.",
        "implementation": f"const KEY = '{secret_token}'",
    }

    result = asyncio.run(
        verifier.audit(
            verifier.AuditRequest.model_validate(req_with_secret),
            verifier.get_settings(),
        )
    )

    assert result.used_fixture is False
    assert result.secrets_redacted == 1
    assert secret_token not in str(captured["raw_body"])
    assert "[REDACTED_SECRET]" in str(captured["raw_body"])
    assert result.report.model_dump(mode="json") == expected
    assert "generativelanguage.googleapis.com" in str(captured["url"])
    assert captured["api_key_header"] == "test-gemini-key"
    body = captured["body"]
    assert isinstance(body, dict)
    gen_config = body["generationConfig"]
    assert isinstance(gen_config, dict)
    assert gen_config["responseMimeType"] == "application/json"
    assert "responseSchema" in gen_config


def test_secret_scrubber_redacts_common_patterns() -> None:
    sample = "\n".join(
        [
            "OPENAI=sk-abcdefghijklmnopqrstuvwxyz1234",
            "GOOGLE=AIzaSyD-1234567890abcdefghijklmnopqrstuv",
            "NVIDIA=nvapi-1234567890abcdefghijklmnopqrstuv",
            "GH=ghp_1234567890abcdefghijklmnopqrstuv",
            "AWS=AKIA1234567890ABCDEF",
            "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def",
        ]
    )
    cleaned, count = scrub_secrets(sample)
    assert count == 6
    assert "sk-abcdef" not in cleaned
    assert "AIzaSyD-" not in cleaned
    assert "nvapi-" not in cleaned
    assert "ghp_" not in cleaned
    assert "AKIA1234" not in cleaned
    assert "eyJhbGci" not in cleaned


def test_auth_token_enforced_when_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AUDIT_AUTH_TOKEN", "super-secret-prod-token")
    verifier.get_settings.cache_clear()

    missing = asyncio.run(post_json("/audit", REQUEST))
    assert missing.status_code == 401

    wrong = asyncio.run(
        post_json("/audit", REQUEST, headers={"X-API-Key": "wrong-token"})
    )
    assert wrong.status_code == 401

    via_api_key = asyncio.run(
        post_json("/audit", REQUEST, headers={"X-API-Key": "super-secret-prod-token"})
    )
    assert via_api_key.status_code == 200

    via_bearer = asyncio.run(
        post_json(
            "/audit",
            REQUEST,
            headers={"Authorization": "Bearer super-secret-prod-token"},
        )
    )
    assert via_bearer.status_code == 200


def test_rate_limit_returns_429_with_retry_after(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AUDIT_RATE_LIMIT_RPM", "2")
    verifier.get_settings.cache_clear()

    assert asyncio.run(post_json("/audit", REQUEST)).status_code == 200
    assert asyncio.run(post_json("/audit", REQUEST)).status_code == 200
    limited = asyncio.run(post_json("/audit", REQUEST))
    assert limited.status_code == 429
    assert int(limited.headers["retry-after"]) >= 1


def test_oversized_payload_rejected_with_413(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("AUDIT_MAX_BODY_BYTES", "1024")
    verifier.get_settings.cache_clear()

    big_request = {
        "case_title": "Huge payload",
        "specification": "x" * 2048,
        "implementation": "y" * 2048,
    }
    response = asyncio.run(post_json("/audit", big_request))
    assert response.status_code == 413


def test_nvidia_qwen4_defaults_and_strips_think_and_fences(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test-key")
    verifier.get_settings.cache_clear()
    expected = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["auth"] = request.headers.get("authorization")
        captured["body"] = json.loads(request.content.decode("utf-8"))
        wrapped = (
            "<think>Evaluating claims carefully.</think>\n"
            f"```json\n{json.dumps(expected, ensure_ascii=False)}\n```"
        )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": wrapped}}]},
            request=request,
        )

    transport = httpx.MockTransport(handler)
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
    assert captured["url"] == "https://integrate.api.nvidia.com/v1/chat/completions"
    assert captured["auth"] == "Bearer nvapi-test-key"
    body = captured["body"]
    assert isinstance(body, dict)
    assert body["model"] == "qwen/qwen4-35b-a3b"
    assert body["chat_template_kwargs"] == {"enable_thinking": False}


def test_openai_compatible_success_parses_report(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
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


def test_live_result_sets_fixture_header_false(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    report = AuditReport.model_validate(
        json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    )
    monkeypatch.setattr(
        main,
        "audit",
        AsyncMock(return_value=AuditResult(report=report, used_fixture=False, secrets_redacted=2)),
    )
    response = asyncio.run(post_json("/audit", REQUEST))

    assert response.status_code == 200
    assert response.headers["x-used-fixture"] == "false"
    assert response.headers["x-secrets-redacted"] == "2"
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
    expose = {h.strip() for h in actual_response.headers["access-control-expose-headers"].split(",")}
    assert "X-Used-Fixture" in expose
    assert "X-Request-ID" in expose
    assert "X-Secrets-Redacted" in expose
