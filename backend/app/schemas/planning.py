
from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.planning_elements import (
    CreateDraftRequest,
    ELEMENT_REQUIRED_PROPERTIES,
    ElementType,
    GeoJsonGeometry,
    StagedElement,
    VoltageLevel,
)


# ============================================================
# DRAFT ENUM TYPES
# ============================================================

DraftStatus = Literal[
    "STAGED_DRAFT",
    "PENDING_APPROVAL",
    "PROMOTED_LIVE",
    "REJECTED",
]

RuleSeverity = Literal[
    "BLOCK_ERROR",
    "WARNING_NOTICE",
]

FeasibilityOverall = Literal[
    "PASS",
    "WARNING",
    "BLOCKED",
]

LoadStatus = Literal[
    "NORMAL",
    "HIGH_LOAD",
    "OVERLOADED",
]


# ============================================================
# STAGED COUNTS
# ============================================================

class StagedCounts(BaseModel):
    poles: int = Field(default=0, ge=0)
    conductors: int = Field(default=0, ge=0)
    transformers: int = Field(default=0, ge=0)
    switches: int = Field(default=0, ge=0)
    meters: int = Field(default=0, ge=0)


# ============================================================
# FEASIBILITY VIOLATIONS
# ============================================================

class ViolationItem(BaseModel):
    rule_code: str = Field(..., min_length=1)

    severity: RuleSeverity

    element_code: Optional[str] = None

    message: str = Field(..., min_length=1)

    element_type: Optional[str] = None
    details: Optional[dict[str, Any]] = None


# ============================================================
# AFFECTED TRANSFORMER SUMMARY
# ============================================================

class AffectedTransformerSummary(BaseModel):
    code: str

    rated_kva: float = Field(..., ge=0)

    dynamic_admd_load_kva: float = Field(..., ge=0)

    utilization_pct: float = Field(..., ge=0)

    thermal_headroom_kva: float

    load_status: LoadStatus


# ============================================================
# FEASIBILITY REPORT
# ============================================================

class FeasibilityReport(BaseModel):
    overall: FeasibilityOverall

    max_span_meters: Optional[float] = Field(
        default=None,
        ge=0,
    )

    voltage_drop_pct: Optional[float] = Field(
        default=None,
        ge=0,
    )

    supplying_transformer_code: Optional[str] = None

    transformer_headroom_remaining_kva: Optional[float] = None

    admd_added_load_kva: float = Field(
        default=0.0,
        ge=0,
    )

    affected_transformers: list[AffectedTransformerSummary] = Field(
        default_factory=list,
    )

    violations: list[ViolationItem] = Field(
        default_factory=list,
    )


# ============================================================
# PLANNING DRAFT RESPONSE
# ============================================================

class PlanningDraftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID

    draft_code: str
    draft_name: str

    description: Optional[str] = None

    status: DraftStatus = "STAGED_DRAFT"

    author_id: Optional[UUID] = None
    author: Optional[str] = None

    created_at: datetime
    updated_at: datetime

    submitted_at: Optional[datetime] = None

    reviewed_by: Optional[str] = None

    reviewed_at: Optional[datetime] = None

    review_notes: Optional[str] = None

    promoted_at: Optional[datetime] = None

    staged_counts: StagedCounts = Field(
        default_factory=StagedCounts,
    )

    feasibility: Optional[FeasibilityReport] = None

    # Only populate on GET /planning/drafts/{draft_id}.
    elements: Optional[dict[str, Any]] = None


# ============================================================
# PROMOTE DRAFT RESPONSE
# ============================================================

class PromoteDraftResponse(BaseModel):
    id: UUID

    draft_code: str

    status: Literal["PROMOTED_LIVE"] = "PROMOTED_LIVE"

    message: str

    promoted_elements_count: int = Field(..., ge=0)

    certified_by: str

    promoted_at: datetime


# ============================================================
# REJECT DRAFT REQUEST
# ============================================================

class RejectDraftRequest(BaseModel):
    review_notes: str = Field(
        ...,
        min_length=1,
        max_length=1000,
    )

    @field_validator("review_notes")
    @classmethod
    def validate_review_notes(cls, value: str) -> str:
        cleaned = value.strip()

        if not cleaned:
            raise ValueError(
                "review_notes cannot be blank."
            )

        return cleaned
