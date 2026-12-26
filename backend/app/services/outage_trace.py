"""Network Analytics & Outage Traversal service (Module M3, API §8.1–8.2)."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.models.network import Transformer
from app.models.planning import PlanningDraft
from app.schemas.analytics import (
    AffectedMeterItem,
    FaultOriginKind,
    LoadStatus,
    OutageTraceRequest,
    OutageTraceResponse,
    OverloadReportResponse,
    OverloadReportSummary,
    OverloadTransformerItem,
)
from app.services.admd import (
    ADMD_DIVERSITY_FACTOR,
    _round1,
    get_headroom_threshold_pct,
    get_transformer_loadings,
)
from app.services.area_scope import (
    draft_in_area,
    feeder_in_area,
    is_pole_in_area,
)

UNSERVED_ENERGY_POWER_FACTOR: float = 0.9
ISOLATION_PADDING_METERS: float = 20.0
METERS_PER_DEGREE_LAT: float = 111_320.0


@dataclass(frozen=True)
class _ResolvedOrigin:
    """Normalized switch, pole, or transformer fault origin."""

    kind: FaultOriginKind
    entity_id: UUID
    code: str
    pole_id: UUID
    pole_code: str
    coordinates: list[float] | None


def _try_parse_uuid(value: str) -> UUID | None:
    """Return a UUID when value is valid UUID syntax, otherwise None."""
    try:
        return UUID(value)
    except (ValueError, AttributeError):
        return None


def _point_or_none(lon: float | None, lat: float | None) -> list[float] | None:
    """Convert nullable PostGIS X/Y coordinates into [lon, lat]."""
    if lon is None or lat is None:
        return None
    return [float(lon), float(lat)]


def _ensure_draft_visible(
    db: Session,
    draft_id: UUID,
    current_user: CurrentUser,
) -> None:
    """Raise 404 ENTITY_NOT_FOUND when the user cannot see this draft."""
    exists = db.scalar(
        select(PlanningDraft.id).where(
            PlanningDraft.id == draft_id,
            draft_in_area(current_user),
        )
    )
    if exists is None:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            f"Planning draft '{draft_id}' was not found.",
        )


def _resolve_fault_origin(
    db: Session,
    origin_identifier: str,
    draft_id: UUID | None,
) -> _ResolvedOrigin:
    """Resolve a switch, pole, or transformer by UUID or code within Rule 6 scope."""
    parsed_uuid = _try_parse_uuid(origin_identifier)
    params = {
        "origin_uuid": str(parsed_uuid) if parsed_uuid is not None else None,
        "origin_code": origin_identifier,
        "draft_id": str(draft_id) if draft_id is not None else None,
    }

    switch_row = (
        db.execute(
            text(
                """
                SELECT
                    sw.id AS entity_id,
                    sw.code AS code,
                    p.id AS pole_id,
                    p.code AS pole_code,
                    ST_X(COALESCE(sw.geom, p.geom)) AS lon,
                    ST_Y(COALESCE(sw.geom, p.geom)) AS lat
                FROM switches sw
                JOIN poles p ON p.id = sw.pole_id
                WHERE (sw.is_draft = FALSE OR sw.draft_id = CAST(:draft_id AS uuid))
                  AND (p.is_draft = FALSE OR p.draft_id = CAST(:draft_id AS uuid))
                  AND (
                        (CAST(:origin_uuid AS uuid) IS NOT NULL AND sw.id = CAST(:origin_uuid AS uuid))
                        OR sw.code = :origin_code
                  )
                LIMIT 1
                """
            ),
            params,
        )
        .mappings()
        .one_or_none()
    )
    if switch_row is not None:
        return _ResolvedOrigin(
            kind="SWITCH",
            entity_id=switch_row["entity_id"],
            code=switch_row["code"],
            pole_id=switch_row["pole_id"],
            pole_code=switch_row["pole_code"],
            coordinates=_point_or_none(switch_row["lon"], switch_row["lat"]),
        )

    pole_row = (
        db.execute(
            text(
                """
                SELECT
                    p.id AS entity_id,
                    p.code AS code,
                    p.id AS pole_id,
                    p.code AS pole_code,
                    ST_X(p.geom) AS lon,
                    ST_Y(p.geom) AS lat
                FROM poles p
                WHERE (p.is_draft = FALSE OR p.draft_id = CAST(:draft_id AS uuid))
                  AND (
                        (CAST(:origin_uuid AS uuid) IS NOT NULL AND p.id = CAST(:origin_uuid AS uuid))
                        OR p.code = :origin_code
                  )
                LIMIT 1
                """
            ),
            params,
        )
        .mappings()
        .one_or_none()
    )
    if pole_row is not None:
        return _ResolvedOrigin(
            kind="POLE",
            entity_id=pole_row["entity_id"],
            code=pole_row["code"],
            pole_id=pole_row["pole_id"],
            pole_code=pole_row["pole_code"],
            coordinates=_point_or_none(pole_row["lon"], pole_row["lat"]),
        )

    tx_row = (
        db.execute(
            text(
                """
                SELECT
                    t.id AS entity_id,
                    t.code AS code,
                    p.id AS pole_id,
                    p.code AS pole_code,
                    ST_X(COALESCE(t.geom, p.geom)) AS lon,
                    ST_Y(COALESCE(t.geom, p.geom)) AS lat
                FROM transformers t
                JOIN poles p ON p.id = t.pole_id
                WHERE (t.is_draft = FALSE OR t.draft_id = CAST(:draft_id AS uuid))
                  AND (p.is_draft = FALSE OR p.draft_id = CAST(:draft_id AS uuid))
                  AND (
                        (CAST(:origin_uuid AS uuid) IS NOT NULL AND t.id = CAST(:origin_uuid AS uuid))
                        OR t.code = :origin_code
                  )
                LIMIT 1
                """
            ),
            params,
        )
        .mappings()
        .one_or_none()
    )
    if tx_row is not None:
        return _ResolvedOrigin(
            kind="TRANSFORMER",
            entity_id=tx_row["entity_id"],
            code=tx_row["code"],
            pole_id=tx_row["pole_id"],
            pole_code=tx_row["pole_code"],
            coordinates=_point_or_none(tx_row["lon"], tx_row["lat"]),
        )

    raise ApiError(
        404,
        "ENTITY_NOT_FOUND",
        f"Fault origin '{origin_identifier}' was not found.",
    )


def _resolve_switch_overrides(
    db: Session,
    switch_overrides: dict[str, str],
    draft_id: UUID | None,
) -> tuple[list[UUID], list[UUID], dict[UUID, str]]:
    """Resolve switch_overrides keys (UUID or code) into forced open/closed UUID lists."""
    effective_overrides: dict[UUID, str] = {}
    draft_str = str(draft_id) if draft_id is not None else None

    for key, desired_state in switch_overrides.items():
        parsed_uuid = _try_parse_uuid(key)
        row = (
            db.execute(
                text(
                    """
                    SELECT id
                    FROM switches
                    WHERE (is_draft = FALSE OR draft_id = CAST(:draft_id AS uuid))
                      AND (
                            (CAST(:sw_uuid AS uuid) IS NOT NULL AND id = CAST(:sw_uuid AS uuid))
                            OR code = :sw_code
                      )
                    LIMIT 1
                    """
                ),
                {
                    "draft_id": draft_str,
                    "sw_uuid": str(parsed_uuid) if parsed_uuid is not None else None,
                    "sw_code": key,
                },
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            raise ApiError(
                404,
                "ENTITY_NOT_FOUND",
                f"Switch override '{key}' was not found.",
            )
        effective_overrides[row["id"]] = desired_state

    forced_open = [
        sw_id for sw_id, state in effective_overrides.items() if state == "OPEN"
    ]
    forced_closed = [
        sw_id for sw_id, state in effective_overrides.items() if state == "CLOSED"
    ]
    return forced_open, forced_closed, effective_overrides


def build_isolation_polygon(points: list[list[float]]) -> list[list[float]]:
    """Return a 20 m padded bounding box as a 5-point closed [lon, lat] ring."""
    if not points:
        return []

    lons = [pt[0] for pt in points]
    lats = [pt[1] for pt in points]
    min_lon, max_lon = min(lons), max(lons)
    min_lat, max_lat = min(lats), max(lats)

    mid_lat = (min_lat + max_lat) / 2.0
    lat_pad = ISOLATION_PADDING_METERS / METERS_PER_DEGREE_LAT
    cos_lat = max(math.cos(math.radians(mid_lat)), 1e-6)
    lon_pad = ISOLATION_PADDING_METERS / (METERS_PER_DEGREE_LAT * cos_lat)

    west = round(min_lon - lon_pad, 5)
    east = round(max_lon + lon_pad, 5)
    south = round(min_lat - lat_pad, 5)
    north = round(max_lat + lat_pad, 5)

    return [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
    ]


def compute_phase_unbalance_pct(
    phase_a: float | None,
    phase_b: float | None,
    phase_c: float | None,
) -> float | None:
    """Compute max(|I_x - I_avg|) / I_avg * 100 over phases A, B, C (agent.md §3.3)."""
    if phase_a is None and phase_b is None and phase_c is None:
        return None
    values = (
        float(phase_a or 0.0),
        float(phase_b or 0.0),
        float(phase_c or 0.0),
    )
    avg = sum(values) / 3.0
    if avg <= 0.0:
        return None
    max_dev = max(abs(v - avg) for v in values)
    return _round1((max_dev / avg) * 100.0)


def run_outage_trace(
    db: Session,
    request: OutageTraceRequest,
    current_user: CurrentUser,
) -> OutageTraceResponse:
    """Execute a read-only downstream outage trace using PostGIS fn_trace_downstream.

    Area engineers may only start a trace inside their own area. The result can
    still cross into a neighbouring area when a closed tie switch connects them,
    because those customers would really lose supply.
    """
    if request.draft_id is not None:
        _ensure_draft_visible(db, request.draft_id, current_user)

    origin = _resolve_fault_origin(db, request.fault_origin_id, request.draft_id)
    if not is_pole_in_area(db, current_user, origin.pole_id):
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            f"Fault origin '{request.fault_origin_id}' was not found.",
        )
    forced_open, forced_closed, effective_overrides = _resolve_switch_overrides(
        db,
        request.switch_overrides,
        request.draft_id,
    )

    draft_str = str(request.draft_id) if request.draft_id is not None else None
    polygon_points: list[list[float]] = []
    if origin.coordinates is not None:
        polygon_points.append(origin.coordinates)

    if origin.kind == "TRANSFORMER":
        # API §8.1 step 1: Transformer origin performs no graph traversal.
        downstream_poles = [origin.pole_code]
        downstream_conductors: list[str] = []
        isolated_switches: list[str] = []
        pruned_switches: list[str] = []
        isolated_transformers = [origin.code]
        isolated_transformer_ids = [origin.entity_id]

        pole_pt = (
            db.execute(
                text(
                    "SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat "
                    "FROM poles WHERE id = CAST(:pole_id AS uuid)"
                ),
                {"pole_id": str(origin.pole_id)},
            )
            .mappings()
            .one_or_none()
        )
        if pole_pt is not None:
            pt = _point_or_none(pole_pt["lon"], pole_pt["lat"])
            if pt is not None:
                polygon_points.append(pt)
    else:
        trace_rows = (
            db.execute(
                text(
                    """
                    SELECT pole_id, pole_code, depth, is_pruned
                    FROM fn_trace_downstream(
                        CAST(:root_pole_id AS uuid),
                        CAST(:draft_id AS uuid),
                        CAST(:force_open AS uuid[]),
                        CAST(:force_closed AS uuid[])
                    )
                    """
                ),
                {
                    "root_pole_id": str(origin.pole_id),
                    "draft_id": draft_str,
                    "force_open": [str(u) for u in forced_open],
                    "force_closed": [str(u) for u in forced_closed],
                },
            )
            .mappings()
            .all()
        )

        downstream_poles = [row["pole_code"] for row in trace_rows]
        reached_pole_ids = [row["pole_id"] for row in trace_rows]
        non_pruned_pole_ids = [
            row["pole_id"] for row in trace_rows if not row["is_pruned"]
        ]
        non_root_reached_ids = {
            row["pole_id"] for row in trace_rows if row["pole_id"] != origin.pole_id
        }

        if reached_pole_ids:
            pole_coords = (
                db.execute(
                    text(
                        """
                        SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat
                        FROM poles
                        WHERE id = ANY(CAST(:pole_ids AS uuid[]))
                        """
                    ),
                    {"pole_ids": [str(u) for u in reached_pole_ids]},
                )
                .mappings()
                .all()
            )
            for row in pole_coords:
                pt = _point_or_none(row["lon"], row["lat"])
                if pt is not None:
                    polygon_points.append(pt)

        if non_pruned_pole_ids:
            conductor_rows = (
                db.execute(
                    text(
                        """
                        SELECT code
                        FROM conductors
                        WHERE (is_draft = FALSE OR draft_id = CAST(:draft_id AS uuid))
                          AND start_pole_id = ANY(CAST(:pole_ids AS uuid[]))
                        ORDER BY code ASC
                        """
                    ),
                    {
                        "draft_id": draft_str,
                        "pole_ids": [str(u) for u in non_pruned_pole_ids],
                    },
                )
                .mappings()
                .all()
            )
            downstream_conductors = [row["code"] for row in conductor_rows]
        else:
            downstream_conductors = []

        isolated_switches = []
        pruned_switches = []
        if origin.kind == "SWITCH":
            isolated_switches.append(origin.code)

        if reached_pole_ids:
            switch_rows = (
                db.execute(
                    text(
                        """
                        SELECT id, code, pole_id, CAST(current_state AS text) AS current_state
                        FROM switches
                        WHERE (is_draft = FALSE OR draft_id = CAST(:draft_id AS uuid))
                          AND pole_id = ANY(CAST(:pole_ids AS uuid[]))
                        ORDER BY code ASC
                        """
                    ),
                    {
                        "draft_id": draft_str,
                        "pole_ids": [str(u) for u in reached_pole_ids],
                    },
                )
                .mappings()
                .all()
            )
            for sw in switch_rows:
                sw_id: UUID = sw["id"]
                sw_code: str = sw["code"]
                effective_state = effective_overrides.get(sw_id, sw["current_state"])

                if effective_state == "OPEN" and sw["pole_id"] in non_root_reached_ids:
                    if sw_code not in pruned_switches:
                        pruned_switches.append(sw_code)
                elif effective_state == "CLOSED":
                    if sw_code not in isolated_switches:
                        isolated_switches.append(sw_code)

            tx_rows = (
                db.execute(
                    text(
                        """
                        SELECT id, code, ST_X(geom) AS lon, ST_Y(geom) AS lat
                        FROM transformers
                        WHERE (is_draft = FALSE OR draft_id = CAST(:draft_id AS uuid))
                          AND pole_id = ANY(CAST(:pole_ids AS uuid[]))
                        ORDER BY code ASC
                        """
                    ),
                    {
                        "draft_id": draft_str,
                        "pole_ids": [str(u) for u in reached_pole_ids],
                    },
                )
                .mappings()
                .all()
            )
            isolated_transformer_ids = [row["id"] for row in tx_rows]
            isolated_transformers = [row["code"] for row in tx_rows]
            for row in tx_rows:
                pt = _point_or_none(row["lon"], row["lat"])
                if pt is not None:
                    polygon_points.append(pt)
        else:
            isolated_transformer_ids = []
            isolated_transformers = []

    affected_meters: list[AffectedMeterItem] = []
    if isolated_transformer_ids:
        meter_rows = (
            db.execute(
                text(
                    """
                    SELECT
                        m.meter_no,
                        m.account_no,
                        m.customer_name,
                        CAST(m.priority_level AS text) AS priority_level,
                        m.is_critical,
                        m.contract_demand_kva,
                        t.code AS connected_transformer,
                        ST_X(m.geom) AS lon,
                        ST_Y(m.geom) AS lat
                    FROM meters m
                    JOIN transformers t ON t.id = m.transformer_id
                    WHERE (m.is_draft = FALSE OR m.draft_id = CAST(:draft_id AS uuid))
                      AND m.transformer_id = ANY(CAST(:tx_ids AS uuid[]))
                    ORDER BY m.meter_no ASC
                    """
                ),
                {
                    "draft_id": draft_str,
                    "tx_ids": [str(u) for u in isolated_transformer_ids],
                },
            )
            .mappings()
            .all()
        )
        for row in meter_rows:
            coords = _point_or_none(row["lon"], row["lat"])
            if coords is not None:
                polygon_points.append(coords)
            affected_meters.append(
                AffectedMeterItem(
                    meter_no=row["meter_no"],
                    account_no=row["account_no"],
                    customer_name=row["customer_name"],
                    priority_level=row["priority_level"],
                    is_critical=bool(row["is_critical"]),
                    contract_demand_kva=_round1(float(row["contract_demand_kva"])),
                    connected_transformer=row["connected_transformer"],
                    coordinates=coords,
                )
            )

    raw_contract = sum(m.contract_demand_kva for m in affected_meters)
    raw_admd = raw_contract * ADMD_DIVERSITY_FACTOR
    raw_unserved = raw_admd * UNSERVED_ENERGY_POWER_FACTOR

    return OutageTraceResponse(
        status="ISOLATED" if isolated_transformers else "NO_CUSTOMER_IMPACT",
        fault_origin=origin.code,
        fault_origin_kind=origin.kind,
        fault_type=request.fault_type,
        fault_origin_coordinates=origin.coordinates,
        draft_id=request.draft_id,
        root_pole=origin.pole_code,
        isolated_switches=isolated_switches,
        pruned_switches=pruned_switches,
        downstream_poles=downstream_poles,
        downstream_conductors=downstream_conductors,
        isolated_transformers=isolated_transformers,
        total_affected_customers=len(affected_meters),
        critical_facilities_count=sum(1 for m in affected_meters if m.is_critical),
        aggregate_contract_demand_kva=_round1(raw_contract),
        admd_interrupted_load_kva=_round1(raw_admd),
        estimated_unserved_energy_kwh_per_hour=_round1(raw_unserved),
        affected_meters=affected_meters,
        isolation_polygon=build_isolation_polygon(polygon_points),
    )


def get_transformer_overload_report(
    db: Session,
    current_user: CurrentUser,
    *,
    draft_id: UUID | None = None,
    load_status: LoadStatus | None = None,
) -> OverloadReportResponse:
    """Build the dynamic ADMD transformer overload report (API §8.2, Rules 5 & 6)."""
    if draft_id is not None:
        if current_user.role == "FIELD_SURVEYOR":
            raise ApiError(
                403,
                "RBAC_PERMISSION_DENIED",
                "Field surveyors cannot inspect planning drafts.",
            )
        _ensure_draft_visible(db, draft_id, current_user)

    headroom_threshold_pct = get_headroom_threshold_pct(db)
    visible_transformer_ids = set(
        db.scalars(
            select(Transformer.id).where(
                feeder_in_area(current_user, Transformer.feeder_id)
            )
        )
    )
    loadings = [
        loading
        for loading in get_transformer_loadings(db, draft_id=draft_id)
        if loading.transformer_id in visible_transformer_ids
    ]

    telemetry_by_id: dict[UUID, dict[str, float | None]] = {}
    if loadings:
        rows = (
            db.execute(
                text(
                    """
                    SELECT
                        id,
                        phase_a_amps,
                        phase_b_amps,
                        phase_c_amps,
                        oil_temp_celsius
                    FROM transformers
                    WHERE id = ANY(CAST(:tx_ids AS uuid[]))
                    """
                ),
                {"tx_ids": [str(item.transformer_id) for item in loadings]},
            )
            .mappings()
            .all()
        )
        for row in rows:
            telemetry_by_id[row["id"]] = {
                "phase_unbalance_pct": compute_phase_unbalance_pct(
                    row["phase_a_amps"],
                    row["phase_b_amps"],
                    row["phase_c_amps"],
                ),
                "oil_temp_celsius": (
                    _round1(float(row["oil_temp_celsius"]))
                    if row["oil_temp_celsius"] is not None
                    else None
                ),
            }

    items: list[OverloadTransformerItem] = []
    for loading in loadings:
        if load_status is not None and loading.load_status != load_status:
            continue
        tel = telemetry_by_id.get(loading.transformer_id, {})
        items.append(
            OverloadTransformerItem(
                id=loading.transformer_id,
                code=loading.code,
                pole_code=loading.pole_code,
                feeder_code=loading.feeder_code,
                rated_kva=loading.rated_kva,
                connected_customers=loading.connected_customers,
                total_contract_kva=loading.total_contract_kva,
                dynamic_admd_load_kva=loading.dynamic_admd_load_kva,
                utilization_pct=loading.utilization_pct,
                thermal_headroom_kva=loading.thermal_headroom_kva,
                load_status=loading.load_status,
                phase_unbalance_pct=tel.get("phase_unbalance_pct"),
                oil_temp_celsius=tel.get("oil_temp_celsius"),
                critical_loads=list(loading.critical_loads),
            )
        )

    summary = OverloadReportSummary(
        total_monitored=len(items),
        normal_count=sum(1 for item in items if item.load_status == "NORMAL"),
        high_load_count=sum(1 for item in items if item.load_status == "HIGH_LOAD"),
        overloaded_count=sum(1 for item in items if item.load_status == "OVERLOADED"),
        headroom_threshold_pct=headroom_threshold_pct,
        generated_at=datetime.now(timezone.utc),
    )

    return OverloadReportResponse(
        transformers=items,
        summary=summary,
    )
