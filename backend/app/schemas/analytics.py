"""Request and response schemas for Network Analytics & Outage Engine (Module M3)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

FaultType = Literal[
    "AIR_BREAK_SWITCH_OPEN",
    "BREAKER_TRIP",
    "CONDUCTOR_FAULT",
    "TRANSFORMER_FAILURE",
]
FaultOriginKind = Literal["SWITCH", "POLE", "TRANSFORMER"]
SwitchState = Literal["OPEN", "CLOSED"]
OutageStatus = Literal["ISOLATED", "NO_CUSTOMER_IMPACT"]
LoadStatus = Literal["NORMAL", "HIGH_LOAD", "OVERLOADED"]


class OutageTraceRequest(BaseModel):
    """Input payload for POST /api/v1/analytics/outage-trace (API §8.1)."""

    fault_origin_id: str = Field(
        ...,
        min_length=1,
        max_length=100,
        description="UUID or code of a switch, pole, or transformer.",
    )
    fault_type: FaultType
    draft_id: UUID | None = None
    switch_overrides: dict[str, SwitchState] = Field(default_factory=dict)

    @field_validator("fault_origin_id")
    @classmethod
    def strip_fault_origin_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("fault_origin_id must not be blank.")
        return cleaned

    @field_validator("switch_overrides")
    @classmethod
    def strip_switch_override_keys(
        cls, value: dict[str, SwitchState]
    ) -> dict[str, SwitchState]:
        cleaned: dict[str, SwitchState] = {}
        for key, state in value.items():
            trimmed = key.strip()
            if not trimmed:
                raise ValueError("switch_overrides keys must not be blank.")
            cleaned[trimmed] = state
        return cleaned


class AffectedMeterItem(BaseModel):
    """Downstream customer meter affected by an outage trace."""

    meter_no: str
    account_no: str
    customer_name: str
    priority_level: str
    is_critical: bool
    contract_demand_kva: float
    connected_transformer: str
    coordinates: list[float] | None


class OutageTraceResponse(BaseModel):
    """Response payload for POST /api/v1/analytics/outage-trace (API §8.1)."""

    status: OutageStatus
    fault_origin: str
    fault_origin_kind: FaultOriginKind
    fault_type: FaultType
    fault_origin_coordinates: list[float] | None
    draft_id: UUID | None
    root_pole: str
    isolated_switches: list[str]
    pruned_switches: list[str]
    downstream_poles: list[str]
    downstream_conductors: list[str]
    isolated_transformers: list[str]
    total_affected_customers: int
    critical_facilities_count: int
    aggregate_contract_demand_kva: float
    admd_interrupted_load_kva: float
    estimated_unserved_energy_kwh_per_hour: float
    affected_meters: list[AffectedMeterItem]
    isolation_polygon: list[list[float]]


class OverloadTransformerItem(BaseModel):
    """Dynamic ADMD loading and telemetry entry for one distribution transformer."""

    id: UUID
    code: str
    pole_code: str
    feeder_code: str
    rated_kva: float
    connected_customers: int
    total_contract_kva: float
    dynamic_admd_load_kva: float
    utilization_pct: float
    thermal_headroom_kva: float
    load_status: LoadStatus
    phase_unbalance_pct: float | None
    oil_temp_celsius: float | None
    critical_loads: list[str]


class OverloadReportSummary(BaseModel):
    """Aggregate transformer overload counters and active rule threshold."""

    total_monitored: int
    normal_count: int
    high_load_count: int
    overloaded_count: int
    headroom_threshold_pct: float | None
    generated_at: datetime


class OverloadReportResponse(BaseModel):
    """Response payload for GET /api/v1/analytics/transformers/overload (API §8.2)."""

    transformers: list[OverloadTransformerItem]
    summary: OverloadReportSummary
