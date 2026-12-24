from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field


class Verdict(StrEnum):
    VERIFIED = "VERIFIED"
    DRIFTED = "DRIFTED"
    UNSUPPORTED = "UNSUPPORTED"
    ABSTAINED = "ABSTAINED"


class ContractModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClaimAudit(ContractModel):
    claim_id: str = Field(min_length=1, max_length=128)
    statement: str = Field(min_length=1, max_length=4000)
    verdict: Verdict
    confidence: float = Field(ge=0, le=1, allow_inf_nan=False)
    evidence_quote: str = Field(max_length=8000)
    patch_diff: str = Field(max_length=20000)


class AuditReport(ContractModel):
    case_title: str = Field(min_length=1, max_length=160)
    drift_score: int = Field(ge=0, le=100, strict=True)
    claims: list[ClaimAudit] = Field(max_length=100)


class AuditRequest(ContractModel):
    case_title: str = Field(min_length=1, max_length=160)
    specification: str = Field(min_length=1, max_length=50000)
    implementation: str = Field(min_length=1, max_length=200000)
