from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_serializer

Verdict = Literal["VERIFIED", "DRIFTED", "UNSUPPORTED", "ABSTAINED"]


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
    drift_score: float = Field(ge=0, le=100, allow_inf_nan=False)
    claims: list[ClaimAudit] = Field(max_length=100)

    @field_serializer("drift_score")
    def _serialize_drift_score(self, value: float) -> int | float:
        return int(value) if value.is_integer() else value


class AuditRequest(ContractModel):
    case_title: str = Field(min_length=1, max_length=160)
    specification: str = Field(min_length=1, max_length=50000)
    implementation: str = Field(min_length=1, max_length=200000)
