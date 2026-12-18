"""Dynamic ADMD (0.4) transformer loading service (Module M3, Domain Rules 5 & 6)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

ADMD_DIVERSITY_FACTOR: float = 0.4
HEADROOM_RULE_KEY: str = "transformer_headroom_pct"
DEFAULT_HEADROOM_THRESHOLD_PCT: float = 80.0

LoadStatus = Literal["NORMAL", "HIGH_LOAD", "OVERLOADED"]


def _round1(value: float) -> float:
    """Round an engineering quantity to 1 decimal place using half-up rounding."""
    return float(Decimal(str(value)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


@dataclass(frozen=True)
class TransformerLoading:
    """Computed ADMD loading summary for a single distribution transformer."""

    transformer_id: UUID
    code: str
    pole_code: str
    feeder_code: str
    rated_kva: float
    is_draft: bool
    connected_customers: int
    total_contract_kva: float
    dynamic_admd_load_kva: float
    utilization_pct: float
    thermal_headroom_kva: float
    load_status: LoadStatus
    critical_loads: list[str]

    def to_gis_layer_fields(self) -> dict[str, Any]:
        """Return transformer loading fields expected by GET /api/v1/gis/layers."""
        return {
            "connected_customers": self.connected_customers,
            "dynamic_admd_load_kva": self.dynamic_admd_load_kva,
            "utilization_pct": self.utilization_pct,
            "load_status": self.load_status,
        }

    def to_gis_detail_dict(self) -> dict[str, Any]:
        """Return the loading object expected by GET /api/v1/gis/assets/{asset_id}."""
        return {
            "connected_customers": self.connected_customers,
            "total_contract_kva": self.total_contract_kva,
            "dynamic_admd_load_kva": self.dynamic_admd_load_kva,
            "utilization_pct": self.utilization_pct,
            "thermal_headroom_kva": self.thermal_headroom_kva,
            "load_status": self.load_status,
            "critical_loads": list(self.critical_loads),
        }


def get_headroom_threshold_pct(db: Session) -> float | None:
    """Read the transformer_headroom_pct rule threshold, or None when disabled."""
    row = (
        db.execute(
            text(
                """
                SELECT threshold_value, is_active
                FROM electrical_rules
                WHERE parameter_key = :parameter_key
                LIMIT 1
                """
            ),
            {"parameter_key": HEADROOM_RULE_KEY},
        )
        .mappings()
        .one_or_none()
    )

    if row is None:
        return DEFAULT_HEADROOM_THRESHOLD_PCT
    if not row["is_active"]:
        return None
    return float(row["threshold_value"])


def classify_load_status(
    utilization_pct: float,
    headroom_threshold_pct: float | None,
) -> LoadStatus:
    """Classify transformer load status from raw utilization % and headroom rule."""
    if utilization_pct > 100.0:
        return "OVERLOADED"
    if headroom_threshold_pct is not None and utilization_pct >= headroom_threshold_pct:
        return "HIGH_LOAD"
    return "NORMAL"


def _row_to_loading(
    row: Mapping[str, Any],
    headroom_threshold_pct: float | None,
) -> TransformerLoading:
    """Map one fn_transformer_loading SQL row into a rounded TransformerLoading."""
    raw_util = (
        float(row["utilization_pct"])
        if row["utilization_pct"] is not None
        else 0.0
    )
    status = classify_load_status(raw_util, headroom_threshold_pct)

    return TransformerLoading(
        transformer_id=row["transformer_id"],
        code=row["transformer_code"],
        pole_code=row["pole_code"],
        feeder_code=row["feeder_code"],
        rated_kva=_round1(float(row["rated_kva"])),
        is_draft=bool(row["is_draft"]),
        connected_customers=int(row["connected_customer_count"]),
        total_contract_kva=_round1(float(row["aggregate_contract_demand_kva"])),
        dynamic_admd_load_kva=_round1(float(row["dynamic_admd_load_kva"])),
        utilization_pct=_round1(raw_util),
        thermal_headroom_kva=_round1(float(row["thermal_headroom_kva"])),
        load_status=status,
        critical_loads=list(row["critical_loads"] or []),
    )


def get_transformer_loadings(
    db: Session,
    draft_id: UUID | None = None,
) -> list[TransformerLoading]:
    """Compute ADMD loading for all live transformers (plus draft_id when given)."""
    headroom_threshold_pct = get_headroom_threshold_pct(db)
    rows = (
        db.execute(
            text(
                """
                SELECT
                    transformer_id,
                    transformer_code,
                    pole_code,
                    feeder_code,
                    rated_kva,
                    is_draft,
                    connected_customer_count,
                    aggregate_contract_demand_kva,
                    dynamic_admd_load_kva,
                    utilization_pct,
                    thermal_headroom_kva,
                    critical_loads
                FROM fn_transformer_loading(CAST(:draft_id AS uuid))
                ORDER BY utilization_pct DESC NULLS LAST, transformer_code ASC
                """
            ),
            {"draft_id": str(draft_id) if draft_id is not None else None},
        )
        .mappings()
        .all()
    )
    return [_row_to_loading(row, headroom_threshold_pct) for row in rows]


def get_transformer_loading_map(
    db: Session,
    draft_id: UUID | None = None,
) -> dict[UUID, TransformerLoading]:
    """Return computed ADMD loadings keyed by transformer UUID."""
    return {
        item.transformer_id: item
        for item in get_transformer_loadings(db, draft_id=draft_id)
    }


def get_transformer_loading_by_id(
    db: Session,
    transformer_id: UUID,
    draft_id: UUID | None = None,
) -> TransformerLoading | None:
    """Compute ADMD loading for a single transformer, or None if not visible/found."""
    headroom_threshold_pct = get_headroom_threshold_pct(db)
    row = (
        db.execute(
            text(
                """
                SELECT
                    transformer_id,
                    transformer_code,
                    pole_code,
                    feeder_code,
                    rated_kva,
                    is_draft,
                    connected_customer_count,
                    aggregate_contract_demand_kva,
                    dynamic_admd_load_kva,
                    utilization_pct,
                    thermal_headroom_kva,
                    critical_loads
                FROM fn_transformer_loading(CAST(:draft_id AS uuid))
                WHERE transformer_id = CAST(:transformer_id AS uuid)
                """
            ),
            {
                "draft_id": str(draft_id) if draft_id is not None else None,
                "transformer_id": str(transformer_id),
            },
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    return _row_to_loading(row, headroom_threshold_pct)
