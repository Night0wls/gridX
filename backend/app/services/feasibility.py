
"""Electrical feasibility validation service for GridX planning drafts.

Responsibilities:
1. Validate maximum conductor span distance.
2. Validate cross-voltage connections.
3. Validate transformer loading using the ADMD service.
4. Calculate 400V LV voltage drop.
5. Generate a complete FeasibilityReport.

Only live network elements and elements belonging to the requested
draft are considered (Domain Rule 6).
"""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.schemas.planning import (
    AffectedTransformerSummary,
    FeasibilityReport,
    ViolationItem,
)

from app.services.admd import (
    ADMD_DIVERSITY_FACTOR,
    HEADROOM_RULE_KEY,
    get_transformer_loading_map,
)


# ============================================================
# ELECTRICAL RULE CONFIGURATION
# ============================================================

SPAN_RULE_KEY = "max_span_distance_meters"
CROSS_VOLTAGE_RULE_KEY = "allow_cross_voltage_step"
VOLTAGE_DROP_RULE_KEY = "max_voltage_drop_pct"

DEFAULT_MAX_SPAN_METERS = 45.0
DEFAULT_MAX_VOLTAGE_DROP_PCT = 6.0
DEFAULT_HEADROOM_THRESHOLD_PCT = 80.0

LV_VOLTAGE_LEVEL = "400V_LV"
LV_NOMINAL_VOLTAGE = 400.0

POWER_FACTOR = 0.9
SIN_PHI = 0.436

# Resistance and reactance in ohms per kilometre.
CONDUCTOR_IMPEDANCE: dict[str, tuple[float, float]] = {
    "ABC_70MM": (0.443, 0.10),
    "ABC_50MM": (0.641, 0.10),
    "BARE_ALL_ALUMINIUM": (0.550, 0.30),
    "COPPER": (0.270, 0.30),
}


# ============================================================
# COMMON HELPER FUNCTIONS
# ============================================================

def _round1(value: float) -> float:
    """Round an engineering value to one decimal place."""
    return float(
        Decimal(str(value)).quantize(
            Decimal("0.1"),
            rounding=ROUND_HALF_UP,
        )
    )


def _get_rule(
    db: Session,
    parameter_key: str,
) -> dict[str, Any] | None:
    """Retrieve an electrical rule from the database."""

    row = (
        db.execute(
            text(
                """
                SELECT
                    rule_code,
                    parameter_key,
                    threshold_value,
                    severity,
                    is_active
                FROM electrical_rules
                WHERE parameter_key = :parameter_key
                LIMIT 1
                """
            ),
            {"parameter_key": parameter_key},
        )
        .mappings()
        .one_or_none()
    )

    return dict(row) if row else None


def _get_rule_code(
    rule: dict[str, Any] | None,
    fallback: str,
) -> str:
    """Return the configured rule code."""

    if rule:
        return str(rule["rule_code"])

    return fallback


def _make_violation(
    rule_code: str,
    severity: str,
    message: str,
    element_code: str | None = None,
    element_type: str | None = None,
    details: dict[str, Any] | None = None,
) -> ViolationItem:
    """Create a standard feasibility violation."""

    return ViolationItem(
        rule_code=rule_code,
        severity=severity,
        message=message,
        element_code=element_code,
        element_type=element_type,
        details=details,
    )


# ============================================================
# 1. MAXIMUM SPAN DISTANCE VALIDATION
# ============================================================

def check_span_distance(
    db: Session,
    draft_id: UUID,
) -> tuple[float | None, list[ViolationItem]]:
    """Validate draft conductor spans against the active electrical rule.

    Only conductors belonging to the requested draft are checked.
    Lengths are read from the server-computed length_meters column.
    """

    rule = _get_rule(db, SPAN_RULE_KEY)

    threshold = DEFAULT_MAX_SPAN_METERS

    if rule is not None:

        if not rule["is_active"]:
            return None, []

        threshold = float(rule["threshold_value"])

    rows = (
        db.execute(
            text(
                """
                SELECT
                    code,
                    length_meters
                FROM conductors
                WHERE is_draft = TRUE
                  AND draft_id = :draft_id
                ORDER BY code
                """
            ),
            {"draft_id": str(draft_id)},
        )
        .mappings()
        .all()
    )

    if not rows:
        return None, []

    maximum_span = max(
        float(row["length_meters"])
        for row in rows
    )

    violations: list[ViolationItem] = []

    for row in rows:

        length = float(row["length_meters"])

        if length > threshold:

            violations.append(
                _make_violation(
                    rule_code=_get_rule_code(
                        rule,
                        SPAN_RULE_KEY,
                    ),
                    severity=rule["severity"] if rule else "BLOCK_ERROR",
                    element_code=row["code"],
                    element_type="CONDUCTOR",
                    message=(
                        f"Conductor {row['code']} has a span of "
                        f"{length:.1f}m, exceeding the maximum "
                        f"permitted distance of {threshold:.1f}m."
                    ),
                    details={
                        "length_meters": _round1(length),
                        "maximum_allowed_meters": threshold,
                    },
                )
            )

    return _round1(maximum_span), violations


# ============================================================
# 2. CROSS-VOLTAGE CONNECTION VALIDATION
# ============================================================

def check_cross_voltage_connections(
    db: Session,
    draft_id: UUID,
) -> list[ViolationItem]:
    """Detect different voltage levels meeting at a pole without a transformer.

    The rule is enabled when allow_cross_voltage_step is active
    and its threshold value is zero.
    """

    rule = _get_rule(
        db,
        CROSS_VOLTAGE_RULE_KEY,
    )

    if rule is None or not rule["is_active"]:
        return []

    if float(rule["threshold_value"]) != 0:
        return []

    rows = (
        db.execute(
            text(
                """
                WITH visible_conductors AS (
                    SELECT
                        id,
                        code,
                        voltage_level,
                        start_pole_id,
                        end_pole_id
                    FROM conductors
                    WHERE is_draft = FALSE
                       OR draft_id = :draft_id
                ),

                draft_endpoints AS (

                    SELECT
                        id,
                        code,
                        voltage_level,
                        start_pole_id AS pole_id
                    FROM visible_conductors
                    WHERE id IN (
                        SELECT id
                        FROM conductors
                        WHERE is_draft = TRUE
                          AND draft_id = :draft_id
                    )

                    UNION

                    SELECT
                        id,
                        code,
                        voltage_level,
                        end_pole_id AS pole_id
                    FROM visible_conductors
                    WHERE id IN (
                        SELECT id
                        FROM conductors
                        WHERE is_draft = TRUE
                          AND draft_id = :draft_id
                    )
                )

                SELECT DISTINCT
                    draft.code AS draft_code,
                    draft.voltage_level AS draft_voltage,
                    other.code AS other_code,
                    other.voltage_level AS other_voltage,
                    pole.code AS pole_code

                FROM draft_endpoints draft

                JOIN poles pole
                  ON pole.id = draft.pole_id

                JOIN visible_conductors other
                  ON other.id <> draft.id
                 AND (
                     other.start_pole_id = draft.pole_id
                     OR other.end_pole_id = draft.pole_id
                 )

                WHERE other.voltage_level <> draft.voltage_level

                  AND NOT EXISTS (
                      SELECT 1
                      FROM transformers transformer
                      WHERE transformer.pole_id = draft.pole_id
                        AND (
                            transformer.is_draft = FALSE
                            OR transformer.draft_id = :draft_id
                        )
                  )

                ORDER BY draft.code, pole.code
                """
            ),
            {"draft_id": str(draft_id)},
        )
        .mappings()
        .all()
    )

    violations: list[ViolationItem] = []

    for row in rows:

        violations.append(
            _make_violation(
                rule_code=_get_rule_code(
                    rule,
                    CROSS_VOLTAGE_RULE_KEY,
                ),
                severity=rule["severity"],
                element_code=row["draft_code"],
                element_type="CONDUCTOR",
                message=(
                    f"Cross-voltage connection detected at pole "
                    f"{row['pole_code']}: {row['draft_voltage']} "
                    f"meets {row['other_voltage']} without a transformer."
                ),
                details={
                    "pole_code": row["pole_code"],
                    "draft_conductor": row["draft_code"],
                    "other_conductor": row["other_code"],
                    "draft_voltage": row["draft_voltage"],
                    "other_voltage": row["other_voltage"],
                },
            )
        )

    return violations


# ============================================================
# 3. TRANSFORMER ADMD LOADING VALIDATION
# ============================================================

def check_transformer_loading(
    db: Session,
    draft_id: UUID,
) -> tuple[
    list[AffectedTransformerSummary],
    float | None,
    float,
    list[ViolationItem],
]:
    """Validate transformer loading using the existing ADMD service.

    Affected transformers:
    - Transformers created by this draft.
    - Live transformers receiving meters from this draft.

    ADMD calculations are NOT duplicated here.
    """

    loading_map = get_transformer_loading_map(
        db,
        draft_id=draft_id,
    )

    # Transformers introduced by this draft.
    draft_transformer_ids = set(
        db.execute(
            text(
                """
                SELECT id
                FROM transformers
                WHERE is_draft = TRUE
                  AND draft_id = :draft_id
                """
            ),
            {"draft_id": str(draft_id)},
        ).scalars().all()
    )

    # Meters introduced by this draft.
    draft_meter_rows = (
        db.execute(
            text(
                """
                SELECT
                    transformer_id,
                    contract_demand_kva
                FROM meters
                WHERE is_draft = TRUE
                  AND draft_id = :draft_id
                """
            ),
            {"draft_id": str(draft_id)},
        )
        .mappings()
        .all()
    )

    affected_transformer_ids = set(draft_transformer_ids)

    affected_transformer_ids.update(
        row["transformer_id"]
        for row in draft_meter_rows
    )

    # Added ADMD demand from draft meters.
    added_contract_kva = sum(
        float(row["contract_demand_kva"])
        for row in draft_meter_rows
    )

    added_admd_kva = _round1(
        added_contract_kva * ADMD_DIVERSITY_FACTOR
    )

    # Reuse the same threshold source as admd.py.
    headroom_rule = _get_rule(db, HEADROOM_RULE_KEY)
    headroom_threshold = DEFAULT_HEADROOM_THRESHOLD_PCT
    if headroom_rule is not None:
        headroom_threshold = (
            float(headroom_rule["threshold_value"]) if headroom_rule["is_active"] else None
        )

    violations: list[ViolationItem] = []

    summaries: list[AffectedTransformerSummary] = []

    for transformer_id in affected_transformer_ids:

        loading = loading_map.get(transformer_id)

        if loading is None:
            continue

        summaries.append(
            AffectedTransformerSummary(
                code=loading.code,
                rated_kva=loading.rated_kva,
                dynamic_admd_load_kva=loading.dynamic_admd_load_kva,
                utilization_pct=loading.utilization_pct,
                thermal_headroom_kva=loading.thermal_headroom_kva,
                load_status=loading.load_status,
            )
        )

        if loading.utilization_pct > 100.0:

            violations.append(
                _make_violation(
                    rule_code="RULE-5-ADMD-OVERLOAD",
                    severity="BLOCK_ERROR",
                    element_code=loading.code,
                    element_type="TRANSFORMER",
                    message=(
                        f"Transformer {loading.code} is overloaded. "
                        f"Utilization is {loading.utilization_pct:.1f}%."
                    ),
                    details={
                        "utilization_pct": loading.utilization_pct,
                        "rated_kva": loading.rated_kva,
                        "dynamic_admd_load_kva": (
                            loading.dynamic_admd_load_kva
                        ),
                        "thermal_headroom_kva": (
                            loading.thermal_headroom_kva
                        ),
                    },
                )
            )

        elif (
            headroom_threshold is not None
            and loading.utilization_pct >= headroom_threshold
        ):

            violations.append(
                _make_violation(
                    rule_code=_get_rule_code(headroom_rule, "R-TRANS-HEADROOM-80"),
                    severity=headroom_rule["severity"] if headroom_rule else "WARNING_NOTICE",
                    element_code=loading.code,
                    element_type="TRANSFORMER",
                    message=(
                        f"Transformer {loading.code} has high loading. "
                        f"Utilization is {loading.utilization_pct:.1f}%, "
                        f"which meets or exceeds the "
                        f"{headroom_threshold:.1f}% warning threshold."
                    ),
                    details={
                        "utilization_pct": loading.utilization_pct,
                        "headroom_threshold_pct": headroom_threshold,
                        "thermal_headroom_kva": (
                            loading.thermal_headroom_kva
                        ),
                    },
                )
            )

    # Sort by the lowest thermal headroom.
    summaries.sort(
        key=lambda item: item.thermal_headroom_kva
    )

    if summaries:

        most_constrained = summaries[0]

        supplying_transformer_code = most_constrained.code

        remaining_headroom = (
            most_constrained.thermal_headroom_kva
        )

    else:

        supplying_transformer_code = None

        remaining_headroom = None

    return (
        summaries,
        remaining_headroom,
        added_admd_kva,
        violations,
    )


# ============================================================
# 4. LOW-VOLTAGE NETWORK LOADING
# ============================================================

def _get_lv_network(
    db: Session,
    draft_id: UUID,
) -> tuple[
    list[dict[str, Any]],
    dict[UUID, UUID],
]:
    """Load visible 400V LV conductors and transformers."""

    conductor_rows = (
        db.execute(
            text(
                """
                SELECT
                    id,
                    code,
                    start_pole_id,
                    end_pole_id,
                    conductor_type,
                    length_meters,
                    is_draft
                FROM conductors
                WHERE voltage_level = '400V_LV'
                  AND (
                      is_draft = FALSE
                      OR draft_id = :draft_id
                  )
                """
            ),
            {"draft_id": str(draft_id)},
        )
        .mappings()
        .all()
    )

    transformer_rows = (
        db.execute(
            text(
                """
                SELECT
                    id,
                    pole_id
                FROM transformers
                WHERE is_draft = FALSE
                   OR draft_id = :draft_id
                """
            ),
            {"draft_id": str(draft_id)},
        )
        .mappings()
        .all()
    )

    transformer_by_pole = {
        row["pole_id"]: row["id"]
        for row in transformer_rows
    }

    return (
        [dict(row) for row in conductor_rows],
        transformer_by_pole,
    )


# ============================================================
# 5. UPSTREAM TRANSFORMER TRACING
# ============================================================

def _find_upstream_paths(
    start_pole_id: UUID,
    initial_conductor: dict[str, Any],
    edges_by_end: dict[UUID, list[dict[str, Any]]],
    transformer_by_pole: dict[UUID, UUID],
) -> list[tuple[UUID, list[dict[str, Any]]]]:
    """Trace upstream from a conductor to its supplying transformer.

    Domain Rule 1 defines conductor direction:

        start_pole_id -> end_pole_id

    Therefore upstream traversal follows:

        end_pole_id -> start_pole_id

    A visited set prevents infinite loops.
    """

    results: list[
        tuple[UUID, list[dict[str, Any]]]
    ] = []

    def walk(
        current_pole: UUID,
        path: list[dict[str, Any]],
        visited: set[UUID],
    ) -> None:

        if current_pole in visited:
            return

        # Stop when the supplying transformer is found.
        if current_pole in transformer_by_pole:

            results.append(
                (
                    transformer_by_pole[current_pole],
                    path,
                )
            )

            return

        next_visited = visited | {current_pole}

        for edge in edges_by_end.get(current_pole, []):

            walk(
                edge["start_pole_id"],
                path + [edge],
                next_visited,
            )

    walk(
        start_pole_id,
        [initial_conductor],
        set(),
    )

    return results


# ============================================================
# 6. VOLTAGE DROP CALCULATION
# ============================================================

def calculate_voltage_drop(
    path: list[dict[str, Any]],
    supplying_admd_kva: float,
) -> float:
    """Calculate 400V LV voltage drop percentage.

    Formula:

        VD% = [
            SVA * SUM(Lkm * (R * PF + X * sin_phi)) * 100
        ] / 400^2

    SVA is the supplying transformer's ADMD load in VA.
    """

    impedance_sum = 0.0

    for conductor in path:

        conductor_type = conductor["conductor_type"]

        if conductor_type not in CONDUCTOR_IMPEDANCE:
            continue

        resistance, reactance = (
            CONDUCTOR_IMPEDANCE[conductor_type]
        )

        length_km = (
            float(conductor["length_meters"]) / 1000.0
        )

        impedance_sum += length_km * (
            resistance * POWER_FACTOR
            + reactance * SIN_PHI
        )

    supplying_sva = supplying_admd_kva * 1000.0

    voltage_drop_pct = (
        supplying_sva
        * impedance_sum
        * 100.0
    ) / (LV_NOMINAL_VOLTAGE ** 2)

    return _round1(voltage_drop_pct)


def check_voltage_drop(
    db: Session,
    draft_id: UUID,
) -> tuple[float | None, list[ViolationItem]]:
    """Calculate voltage drop for draft 400V LV conductors.

    If no draft 400V LV conductors exist, voltage_drop_pct is None.

    If an upstream transformer cannot be found, the result is None
    and a WARNING_NOTICE violation is returned.
    """

    draft_conductors = (
        db.execute(
            text(
                """
                SELECT
                    id,
                    code,
                    start_pole_id,
                    end_pole_id,
                    conductor_type,
                    length_meters,
                    is_draft
                FROM conductors
                WHERE is_draft = TRUE
                  AND draft_id = :draft_id
                  AND voltage_level = '400V_LV'
                ORDER BY code
                """
            ),
            {"draft_id": str(draft_id)},
        )
        .mappings()
        .all()
    )

    if not draft_conductors:
        return None, []

    all_edges, transformer_by_pole = _get_lv_network(
        db,
        draft_id,
    )

    edges_by_end: dict[
        UUID,
        list[dict[str, Any]],
    ] = defaultdict(list)

    for edge in all_edges:

        edges_by_end[
            edge["end_pole_id"]
        ].append(edge)

    loading_map = get_transformer_loading_map(
        db,
        draft_id=draft_id,
    )

    violations: list[ViolationItem] = []

    calculated_drops: list[float] = []

    missing_supply = False

    checked_paths: set[tuple[str, ...]] = set()

    for row in draft_conductors:

        conductor = dict(row)

        paths = _find_upstream_paths(
            conductor["start_pole_id"],
            conductor,
            edges_by_end,
            transformer_by_pole,
        )

        if not paths:

            missing_supply = True

            violations.append(
                _make_violation(
                    rule_code="LV_TRANSFORMER_SUPPLY",
                    severity="WARNING_NOTICE",
                    element_code=conductor["code"],
                    element_type="CONDUCTOR",
                    message=(
                        f"No supplying transformer could be found "
                        f"upstream of conductor {conductor['code']}."
                    ),
                )
            )

            continue

        for transformer_id, path in paths:

            path_key = tuple(
                sorted(
                    edge["code"]
                    for edge in path
                )
            )

            if path_key in checked_paths:
                continue

            checked_paths.add(path_key)

            loading = loading_map.get(transformer_id)

            if loading is None:
                continue

            drop = calculate_voltage_drop(
                path,
                loading.dynamic_admd_load_kva,
            )

            calculated_drops.append(drop)

    # If any draft LV conductor has no supplying transformer,
    # the overall voltage drop cannot be confirmed.
    if missing_supply:
        return None, violations

    if not calculated_drops:
        return None, violations

    # Report the highest calculated voltage drop and enforce the statutory
    # 400V LV limit. Previously the service calculated this value but never
    # compared it with the configured 6% rule, so an excessive drop could
    # incorrectly leave the draft as PASS.
    maximum_drop = max(calculated_drops)

    voltage_drop_rule = _get_rule(
        db,
        VOLTAGE_DROP_RULE_KEY,
    )

    threshold = DEFAULT_MAX_VOLTAGE_DROP_PCT
    severity = "BLOCK_ERROR"
    rule_code = "R-MAX-VDROP-6PCT"

    if voltage_drop_rule is not None:
        if not voltage_drop_rule["is_active"]:
            return maximum_drop, violations

        threshold = float(voltage_drop_rule["threshold_value"])
        severity = str(voltage_drop_rule["severity"] or "BLOCK_ERROR")
        rule_code = _get_rule_code(
            voltage_drop_rule,
            "R-MAX-VDROP-6PCT",
        )

    if maximum_drop > threshold:
        violations.append(
            _make_violation(
                rule_code=rule_code,
                severity=severity,
                message=(
                    f"Calculated 400V LV voltage drop is "
                    f"{maximum_drop:.1f}%, exceeding the maximum "
                    f"permitted {threshold:.1f}%."
                ),
                element_type="CONDUCTOR",
                details={
                    "voltage_drop_pct": maximum_drop,
                    "maximum_allowed_pct": threshold,
                },
            )
        )

    return maximum_drop, violations


# ============================================================
# 7. MAIN FEASIBILITY REPORT
# ============================================================

def calculate_feasibility(
    db: Session,
    draft_id: UUID,
) -> FeasibilityReport:
    """Calculate the complete feasibility report for one draft.

    Call this function whenever a draft is:
    - Created.
    - Retrieved.
    - Updated.
    - Submitted.
    - Promoted.
    """

    violations: list[ViolationItem] = []

    # --------------------------------------------------------
    # Check 1: Maximum span distance.
    # --------------------------------------------------------

    max_span, span_violations = check_span_distance(
        db,
        draft_id,
    )

    violations.extend(span_violations)

    # --------------------------------------------------------
    # Check 2: Cross-voltage connections.
    # --------------------------------------------------------

    cross_voltage_violations = (
        check_cross_voltage_connections(
            db,
            draft_id,
        )
    )

    violations.extend(cross_voltage_violations)

    # --------------------------------------------------------
    # Check 3: Transformer ADMD loading.
    # --------------------------------------------------------

    (
        affected_transformers,
        transformer_headroom,
        added_admd_kva,
        transformer_violations,
    ) = check_transformer_loading(
        db,
        draft_id,
    )

    violations.extend(transformer_violations)

    # --------------------------------------------------------
    # Check 4: LV voltage drop.
    # --------------------------------------------------------

    voltage_drop, voltage_drop_violations = (
        check_voltage_drop(
            db,
            draft_id,
        )
    )

    violations.extend(voltage_drop_violations)

    # --------------------------------------------------------
    # Check 5: Determine overall feasibility.
    # --------------------------------------------------------

    has_blocking_error = any(
        item.severity == "BLOCK_ERROR"
        for item in violations
    )

    if has_blocking_error:

        overall = "BLOCKED"

    elif violations:

        overall = "WARNING"

    else:

        overall = "PASS"

    # --------------------------------------------------------
    # Select transformer with lowest thermal headroom.
    # --------------------------------------------------------

    if affected_transformers:

        most_constrained = min(
            affected_transformers,
            key=lambda item: item.thermal_headroom_kva,
        )

        supplying_transformer_code = (
            most_constrained.code
        )

    else:

        supplying_transformer_code = None

    # --------------------------------------------------------
    # Construct final response schema.
    # --------------------------------------------------------

    return FeasibilityReport(
        overall=overall,
        max_span_meters=max_span,
        voltage_drop_pct=voltage_drop,
        supplying_transformer_code=(
            supplying_transformer_code
        ),
        transformer_headroom_remaining_kva=(
            transformer_headroom
        ),
        admd_added_load_kva=added_admd_kva,
        affected_transformers=affected_transformers,
        violations=violations,
    )


# ============================================================
# SERVICE ALIAS
# ============================================================

get_feasibility_report = calculate_feasibility
