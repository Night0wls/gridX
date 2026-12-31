"""Field survey batch sync, spatial conflict resolution, and queue service (Module M2)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import math
import re
from typing import Any, Mapping
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.schemas.sync import (
    BatchSyncRequest,
    BatchSyncResponse,
    ConflictFilter,
    ConflictResolutionRequest,
    FieldSubmissionInfo,
    LegacyGisInfo,
    SpatialConflictItem,
    SpatialConflictListResponse,
    SurveyorQueueItem,
    SurveyRecordInput,
    SurveyRecordResultItem,
    SyncQueueResponse,
)
from app.services.area_scope import CONFLICT_IN_AREA_SQL, area_sql_params
from app.services.audit import write_audit_log


SYNC_TOLERANCE_RULE_KEY = "spatial_conflict_tolerance_meters"
DEFAULT_SYNC_TOLERANCE_METERS = 3.0
STALE_SYNC_HOURS = 24
MAX_CODE_LENGTH = 30
MAX_CUSTOMER_NAME_LENGTH = 100

# Geographic bounding box for Sri Lanka (small coastal margin included).
SRI_LANKA_MIN_LAT = 5.9
SRI_LANKA_MAX_LAT = 9.9
SRI_LANKA_MIN_LON = 79.5
SRI_LANKA_MAX_LON = 81.9

_CONFLICT_CODE_PATTERN = re.compile(r"^CONF-(\d+)$")

_VALID_POLE_TYPES = frozenset({"SPUN_CONCRETE", "WOODEN", "TUBULAR_STEEL", "LATTICE"})
_VALID_POLE_STATUSES = frozenset({"GOOD", "DAMAGED", "NEEDS_REPLACEMENT"})
# Rule 5: WARNING_OVERLOAD is legacy and must never be written.
_VALID_TRANSFORMER_STATUSES = frozenset({"NORMAL", "CRITICAL_FAULT"})
_VALID_TARIFF_CATEGORIES = frozenset(
    {"DOMESTIC", "COMMERCIAL", "INDUSTRIAL", "RELIGIOUS"}
)


class _RecordRejectedError(Exception):
    """Internal signal to roll back a single record's savepoint and mark it REJECTED."""


def _validate_sri_lanka_location(latitude: float, longitude: float) -> None:
    """Reject survey coordinates outside Sri Lanka's bounding box."""
    if not (
        SRI_LANKA_MIN_LAT <= latitude <= SRI_LANKA_MAX_LAT
        and SRI_LANKA_MIN_LON <= longitude <= SRI_LANKA_MAX_LON
    ):
        raise _RecordRejectedError(
            f"Location ({latitude:.5f}, {longitude:.5f}) is outside Sri Lanka "
            f"(expected latitude {SRI_LANKA_MIN_LAT} to {SRI_LANKA_MAX_LAT}, "
            f"longitude {SRI_LANKA_MIN_LON} to {SRI_LANKA_MAX_LON})."
        )


def _round1(value: float) -> float:
    return round(float(value), 1)


def _round2(value: float) -> float:
    return round(float(value), 2)


def _parse_optional_float(
    props: Mapping[str, Any],
    key: str,
    *,
    positive_only: bool = False,
    non_negative: bool = False,
) -> float | None:
    if key not in props or props[key] is None:
        return None
    raw = props[key]
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise _RecordRejectedError(f"Property '{key}' must be a number.")
    value = float(raw)
    if not math.isfinite(value):
        raise _RecordRejectedError(f"Property '{key}' must be a finite number.")
    if positive_only and value <= 0:
        raise _RecordRejectedError(f"Property '{key}' must be greater than 0.")
    if non_negative and value < 0:
        raise _RecordRejectedError(f"Property '{key}' must be 0 or greater.")
    return value


def _parse_required_str(
    props: Mapping[str, Any],
    key: str,
    *,
    max_length: int | None = None,
) -> str:
    raw = props.get(key)
    if not isinstance(raw, str) or not raw.strip():
        raise _RecordRejectedError(f"Missing required property '{key}'.")
    cleaned = raw.strip()
    if max_length is not None and len(cleaned) > max_length:
        raise _RecordRejectedError(
            f"Property '{key}' exceeds maximum length of {max_length} characters."
        )
    return cleaned


def _parse_optional_enum(
    props: Mapping[str, Any],
    key: str,
    allowed: frozenset[str],
) -> str | None:
    if key not in props or props[key] is None:
        return None
    raw = props[key]
    if not isinstance(raw, str) or raw.strip() not in allowed:
        options = ", ".join(sorted(allowed))
        raise _RecordRejectedError(
            f"Invalid value for '{key}'. Expected one of: {options}."
        )
    return raw.strip()


def _extract_measured_height(props: Mapping[str, Any] | None) -> float | None:
    if not props:
        return None
    raw = props.get("height_meters")
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        return None
    value = float(raw)
    return _round1(value) if math.isfinite(value) else None


def get_sync_tolerance_meters(db: Session) -> float | None:
    """Return active spatial_conflict_tolerance_meters threshold, or None when disabled."""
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
            {"parameter_key": SYNC_TOLERANCE_RULE_KEY},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return DEFAULT_SYNC_TOLERANCE_METERS
    if not row["is_active"]:
        return None
    return float(row["threshold_value"])


def _get_display_tolerance_meters(db: Session) -> float:
    """Return numeric tolerance threshold for API display (even when rule is disabled)."""
    row = db.execute(
        text(
            """
            SELECT threshold_value
            FROM electrical_rules
            WHERE parameter_key = :parameter_key
            LIMIT 1
            """
        ),
        {"parameter_key": SYNC_TOLERANCE_RULE_KEY},
    ).scalar_one_or_none()
    return _round1(float(row)) if row is not None else DEFAULT_SYNC_TOLERANCE_METERS


def _next_conflict_code(db: Session) -> str:
    """Generate the next sequential CONF-NNN conflict code."""
    existing_codes = db.execute(
        text("SELECT conflict_code FROM spatial_conflicts")
    ).scalars()
    max_num = 0
    for code in existing_codes:
        if not code:
            continue
        match = _CONFLICT_CODE_PATTERN.match(str(code).strip().upper())
        if match:
            max_num = max(max_num, int(match.group(1)))
    return f"CONF-{max_num + 1:03d}"


def _move_pole_and_dependents(
    db: Session,
    *,
    pole_id: UUID,
    longitude: float,
    latitude: float,
) -> None:
    """Move a pole, its mounted switches/transformers, and update touching conductors."""
    params = {
        "pole_id": str(pole_id),
        "lon": longitude,
        "lat": latitude,
    }
    db.execute(
        text(
            """
            UPDATE poles
            SET geom = ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
            WHERE id = CAST(:pole_id AS uuid)
            """
        ),
        params,
    )
    db.execute(
        text(
            """
            UPDATE switches
            SET geom = ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
            WHERE pole_id = CAST(:pole_id AS uuid)
            """
        ),
        params,
    )
    db.execute(
        text(
            """
            UPDATE transformers
            SET geom = ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
            WHERE pole_id = CAST(:pole_id AS uuid)
            """
        ),
        params,
    )
    db.execute(
        text(
            """
            UPDATE conductors
            SET
                geom = ST_SetPoint(
                    geom,
                    0,
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
                ),
                length_meters = ST_Length(
                    ST_SetPoint(
                        geom,
                        0,
                        ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
                    )::geography
                )
            WHERE start_pole_id = CAST(:pole_id AS uuid)
            """
        ),
        params,
    )
    db.execute(
        text(
            """
            UPDATE conductors
            SET
                geom = ST_SetPoint(
                    geom,
                    ST_NPoints(geom) - 1,
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
                ),
                length_meters = ST_Length(
                    ST_SetPoint(
                        geom,
                        ST_NPoints(geom) - 1,
                        ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
                    )::geography
                )
            WHERE end_pole_id = CAST(:pole_id AS uuid)
            """
        ),
        params,
    )


def _insert_submission(
    db: Session,
    *,
    batch_id: UUID,
    record: SurveyRecordInput,
    surveyor_id: UUID,
    result: str,
    asset_id: UUID | None = None,
    message: str | None = None,
) -> UUID:
    db.execute(
        text(
            """
            DELETE FROM survey_submissions
            WHERE client_id = CAST(:client_id AS uuid)
              AND result = 'REJECTED'
            """
        ),
        {"client_id": str(record.client_id)},
    )
    submission_id = db.execute(
        text(
            """
            INSERT INTO survey_submissions (
                batch_id,
                client_id,
                surveyor_id,
                asset_type,
                asset_code,
                field_geom,
                accuracy_meters,
                captured_at,
                properties,
                photo_exif_verified,
                notes,
                result,
                asset_id,
                message
            )
            VALUES (
                CAST(:batch_id AS uuid),
                CAST(:client_id AS uuid),
                CAST(:surveyor_id AS uuid),
                :asset_type,
                :asset_code,
                ST_SetSRID(ST_MakePoint(:lon, :lat), 4326),
                :accuracy_meters,
                :captured_at,
                CAST(:properties AS jsonb),
                :photo_exif_verified,
                :notes,
                :result,
                CAST(:asset_id AS uuid),
                :message
            )
            RETURNING id
            """
        ),
        {
            "batch_id": str(batch_id),
            "client_id": str(record.client_id),
            "surveyor_id": str(surveyor_id),
            "asset_type": record.asset_type,
            "asset_code": record.code,
            "lon": record.longitude,
            "lat": record.latitude,
            "accuracy_meters": record.accuracy_meters,
            "captured_at": record.captured_at,
            "properties": json.dumps(record.properties or {}),
            "photo_exif_verified": record.photo_exif_verified,
            "notes": record.notes,
            "result": result,
            "asset_id": str(asset_id) if asset_id is not None else None,
            "message": message,
        },
    ).scalar_one()
    return submission_id if isinstance(submission_id, UUID) else UUID(str(submission_id))


def _find_existing_submission(
    db: Session,
    client_id: UUID,
) -> SurveyRecordResultItem | None:
    row = (
        db.execute(
            text(
                """
                SELECT
                    s.client_id,
                    s.result,
                    s.asset_id,
                    s.asset_code,
                    s.message,
                    c.id AS conflict_id
                FROM survey_submissions s
                LEFT JOIN spatial_conflicts c ON c.submission_id = s.id
                WHERE s.client_id = CAST(:client_id AS uuid)
                  AND s.result <> 'REJECTED'
                ORDER BY s.created_at DESC
                LIMIT 1
                """
            ),
            {"client_id": str(client_id)},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    return SurveyRecordResultItem(
        client_id=row["client_id"],
        result=row["result"],
        asset_id=row["asset_id"],
        asset_code=row["asset_code"],
        conflict_id=row["conflict_id"],
        message=row["message"],
    )


def _find_live_asset(
    db: Session,
    *,
    asset_type: str,
    code: str,
    longitude: float,
    latitude: float,
) -> Mapping[str, Any] | None:
    params = {"code": code, "lon": longitude, "lat": latitude}
    if asset_type == "POLE":
        sql = """
            SELECT
                p.id,
                p.code AS asset_code,
                f.code AS feeder_code,
                p.id AS pole_id,
                p.geom,
                ST_Distance(
                    p.geom::geography,
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
                ) AS distance_meters
            FROM poles p
            JOIN feeders f ON f.id = p.feeder_id
            WHERE p.code = :code AND p.is_draft = FALSE
            LIMIT 1
        """
    elif asset_type == "TRANSFORMER":
        sql = """
            SELECT
                t.id,
                t.code AS asset_code,
                f.code AS feeder_code,
                t.pole_id AS pole_id,
                t.geom,
                ST_Distance(
                    t.geom::geography,
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
                ) AS distance_meters
            FROM transformers t
            JOIN feeders f ON f.id = t.feeder_id
            WHERE t.code = :code AND t.is_draft = FALSE
            LIMIT 1
        """
    else:
        sql = """
            SELECT
                m.id,
                m.meter_no AS asset_code,
                f.code AS feeder_code,
                NULL::uuid AS pole_id,
                m.geom,
                CASE
                    WHEN m.geom IS NULL THEN 0.0
                    ELSE ST_Distance(
                        m.geom::geography,
                        ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
                    )
                END AS distance_meters
            FROM meters m
            JOIN transformers t ON t.id = m.transformer_id
            JOIN feeders f ON f.id = t.feeder_id
            WHERE m.meter_no = :code AND m.is_draft = FALSE
            LIMIT 1
        """
    return db.execute(text(sql), params).mappings().one_or_none()


def _draft_code_exists(db: Session, *, asset_type: str, code: str) -> bool:
    if asset_type == "POLE":
        sql = "SELECT 1 FROM poles WHERE code = :code AND is_draft = TRUE LIMIT 1"
    elif asset_type == "TRANSFORMER":
        sql = "SELECT 1 FROM transformers WHERE code = :code AND is_draft = TRUE LIMIT 1"
    else:
        sql = "SELECT 1 FROM meters WHERE meter_no = :code AND is_draft = TRUE LIMIT 1"
    return db.execute(text(sql), {"code": code}).scalar_one_or_none() is not None


def _apply_asset_update(
    db: Session,
    *,
    asset_type: str,
    asset_id: UUID,
    longitude: float,
    latitude: float,
    properties: Mapping[str, Any],
) -> None:
    if asset_type == "POLE":
        pole_type = _parse_optional_enum(properties, "pole_type", _VALID_POLE_TYPES)
        status = _parse_optional_enum(properties, "status", _VALID_POLE_STATUSES)
        height_meters = _parse_optional_float(
            properties,
            "height_meters",
            positive_only=True,
        )
        _move_pole_and_dependents(
            db,
            pole_id=asset_id,
            longitude=longitude,
            latitude=latitude,
        )
        set_clauses: list[str] = []
        params: dict[str, Any] = {"asset_id": str(asset_id)}
        if pole_type is not None:
            set_clauses.append("pole_type = CAST(:pole_type AS pole_type_enum)")
            params["pole_type"] = pole_type
        if status is not None:
            set_clauses.append("status = CAST(:status AS pole_status_enum)")
            params["status"] = status
        if height_meters is not None:
            set_clauses.append("height_meters = :height_meters")
            params["height_meters"] = height_meters
        if set_clauses:
            db.execute(
                text(
                    f"UPDATE poles SET {', '.join(set_clauses)} "
                    "WHERE id = CAST(:asset_id AS uuid)"
                ),
                params,
            )
        return

    if asset_type == "TRANSFORMER":
        rated_kva = _parse_optional_float(properties, "rated_kva", positive_only=True)
        status = _parse_optional_enum(
            properties,
            "status",
            _VALID_TRANSFORMER_STATUSES,
        )
        set_clauses = [
            "geom = ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)",
        ]
        params = {
            "asset_id": str(asset_id),
            "lon": longitude,
            "lat": latitude,
        }
        if rated_kva is not None:
            set_clauses.append("rated_kva = :rated_kva")
            params["rated_kva"] = rated_kva
        if status is not None:
            set_clauses.append("status = CAST(:status AS transformer_status_enum)")
            params["status"] = status
        db.execute(
            text(
                f"UPDATE transformers SET {', '.join(set_clauses)} "
                "WHERE id = CAST(:asset_id AS uuid)"
            ),
            params,
        )
        return

    contract_demand_kva = _parse_optional_float(
        properties,
        "contract_demand_kva",
        non_negative=True,
    )
    tariff_category = _parse_optional_enum(
        properties,
        "tariff_category",
        _VALID_TARIFF_CATEGORIES,
    )
    set_clauses = [
        "geom = ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)",
    ]
    params = {
        "asset_id": str(asset_id),
        "lon": longitude,
        "lat": latitude,
    }
    if contract_demand_kva is not None:
        set_clauses.append("contract_demand_kva = :contract_demand_kva")
        params["contract_demand_kva"] = contract_demand_kva
    if tariff_category is not None:
        set_clauses.append(
            "tariff_category = CAST(:tariff_category AS tariff_category_enum)"
        )
        params["tariff_category"] = tariff_category
    db.execute(
        text(
            f"UPDATE meters SET {', '.join(set_clauses)} "
            "WHERE id = CAST(:asset_id AS uuid)"
        ),
        params,
    )


def _create_live_asset(
    db: Session,
    *,
    record: SurveyRecordInput,
    surveyor_id: UUID,
) -> UUID:
    if len(record.code) > MAX_CODE_LENGTH:
        raise _RecordRejectedError(
            f"Asset code '{record.code}' exceeds maximum length of {MAX_CODE_LENGTH} characters."
        )
    if _draft_code_exists(db, asset_type=record.asset_type, code=record.code):
        raise _RecordRejectedError(
            f"Code '{record.code}' is already reserved by a planning draft."
        )

    props = record.properties or {}

    if record.asset_type == "POLE":
        feeder_code = _parse_required_str(props, "feeder_code")
        feeder_id = db.execute(
            text(
                "SELECT id FROM feeders "
                "WHERE code = :code AND is_draft = FALSE LIMIT 1"
            ),
            {"code": feeder_code},
        ).scalar_one_or_none()
        if feeder_id is None:
            raise _RecordRejectedError(f"Live feeder '{feeder_code}' was not found.")

        pole_type = (
            _parse_optional_enum(props, "pole_type", _VALID_POLE_TYPES)
            or "SPUN_CONCRETE"
        )
        status = (
            _parse_optional_enum(props, "status", _VALID_POLE_STATUSES) or "GOOD"
        )
        height_meters = (
            _parse_optional_float(props, "height_meters", positive_only=True) or 10.0
        )
        created_id = db.execute(
            text(
                """
                INSERT INTO poles (
                    code,
                    feeder_id,
                    pole_type,
                    height_meters,
                    status,
                    surveyor_id,
                    geom,
                    is_draft,
                    draft_id
                )
                VALUES (
                    :code,
                    CAST(:feeder_id AS uuid),
                    CAST(:pole_type AS pole_type_enum),
                    :height_meters,
                    CAST(:status AS pole_status_enum),
                    CAST(:surveyor_id AS uuid),
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326),
                    FALSE,
                    NULL
                )
                RETURNING id
                """
            ),
            {
                "code": record.code,
                "feeder_id": str(feeder_id),
                "pole_type": pole_type,
                "height_meters": height_meters,
                "status": status,
                "surveyor_id": str(surveyor_id),
                "lon": record.longitude,
                "lat": record.latitude,
            },
        ).scalar_one()
        return created_id if isinstance(created_id, UUID) else UUID(str(created_id))

    if record.asset_type == "TRANSFORMER":
        pole_code = _parse_required_str(props, "pole_code")
        rated_kva = _parse_optional_float(props, "rated_kva", positive_only=True)
        if rated_kva is None:
            raise _RecordRejectedError("Missing required property 'rated_kva'.")

        pole_row = (
            db.execute(
                text(
                    "SELECT id, feeder_id FROM poles "
                    "WHERE code = :code AND is_draft = FALSE LIMIT 1"
                ),
                {"code": pole_code},
            )
            .mappings()
            .one_or_none()
        )
        if pole_row is None:
            raise _RecordRejectedError(f"Live pole '{pole_code}' was not found.")

        status = (
            _parse_optional_enum(props, "status", _VALID_TRANSFORMER_STATUSES)
            or "NORMAL"
        )
        created_id = db.execute(
            text(
                """
                INSERT INTO transformers (
                    code,
                    pole_id,
                    feeder_id,
                    rated_kva,
                    status,
                    geom,
                    is_draft,
                    draft_id
                )
                VALUES (
                    :code,
                    CAST(:pole_id AS uuid),
                    CAST(:feeder_id AS uuid),
                    :rated_kva,
                    CAST(:status AS transformer_status_enum),
                    ST_SetSRID(ST_MakePoint(:lon, :lat), 4326),
                    FALSE,
                    NULL
                )
                RETURNING id
                """
            ),
            {
                "code": record.code,
                "pole_id": str(pole_row["id"]),
                "feeder_id": str(pole_row["feeder_id"]),
                "rated_kva": rated_kva,
                "status": status,
                "lon": record.longitude,
                "lat": record.latitude,
            },
        ).scalar_one()
        return created_id if isinstance(created_id, UUID) else UUID(str(created_id))

    transformer_code = _parse_required_str(props, "transformer_code")
    account_no = _parse_required_str(props, "account_no", max_length=MAX_CODE_LENGTH)
    customer_name = _parse_required_str(
        props,
        "customer_name",
        max_length=MAX_CUSTOMER_NAME_LENGTH,
    )

    transformer_id = db.execute(
        text(
            "SELECT id FROM transformers "
            "WHERE code = :code AND is_draft = FALSE LIMIT 1"
        ),
        {"code": transformer_code},
    ).scalar_one_or_none()
    if transformer_id is None:
        raise _RecordRejectedError(
            f"Live transformer '{transformer_code}' was not found."
        )

    existing_account = db.execute(
        text("SELECT 1 FROM meters WHERE account_no = :account_no LIMIT 1"),
        {"account_no": account_no},
    ).scalar_one_or_none()
    if existing_account is not None:
        raise _RecordRejectedError(
            f"Account number '{account_no}' already exists."
        )

    contract_demand_kva = _parse_optional_float(
        props,
        "contract_demand_kva",
        non_negative=True,
    )
    if contract_demand_kva is None:
        contract_demand_kva = 5.0
    tariff_category = (
        _parse_optional_enum(props, "tariff_category", _VALID_TARIFF_CATEGORIES)
        or "DOMESTIC"
    )
    created_id = db.execute(
        text(
            """
            INSERT INTO meters (
                meter_no,
                account_no,
                transformer_id,
                customer_name,
                tariff_category,
                contract_demand_kva,
                geom,
                is_draft,
                draft_id
            )
            VALUES (
                :meter_no,
                :account_no,
                CAST(:transformer_id AS uuid),
                :customer_name,
                CAST(:tariff_category AS tariff_category_enum),
                :contract_demand_kva,
                ST_SetSRID(ST_MakePoint(:lon, :lat), 4326),
                FALSE,
                NULL
            )
            RETURNING id
            """
        ),
        {
            "meter_no": record.code,
            "account_no": account_no,
            "transformer_id": str(transformer_id),
            "customer_name": customer_name,
            "tariff_category": tariff_category,
            "contract_demand_kva": contract_demand_kva,
            "lon": record.longitude,
            "lat": record.latitude,
        },
    ).scalar_one()
    return created_id if isinstance(created_id, UUID) else UUID(str(created_id))


def _process_single_record(
    db: Session,
    *,
    batch_id: UUID,
    record: SurveyRecordInput,
    surveyor_id: UUID,
    tolerance_meters: float | None,
) -> SurveyRecordResultItem:
    existing = _find_existing_submission(db, record.client_id)
    if existing is not None:
        return existing

    try:
        with db.begin_nested():
            _validate_sri_lanka_location(record.latitude, record.longitude)
            live_asset = _find_live_asset(
                db,
                asset_type=record.asset_type,
                code=record.code,
                longitude=record.longitude,
                latitude=record.latitude,
            )

            if live_asset is not None:
                asset_id = (
                    live_asset["id"]
                    if isinstance(live_asset["id"], UUID)
                    else UUID(str(live_asset["id"]))
                )
                distance = float(live_asset["distance_meters"] or 0.0)

                if tolerance_meters is None or distance <= tolerance_meters:
                    _apply_asset_update(
                        db,
                        asset_type=record.asset_type,
                        asset_id=asset_id,
                        longitude=record.longitude,
                        latitude=record.latitude,
                        properties=record.properties or {},
                    )
                    _insert_submission(
                        db,
                        batch_id=batch_id,
                        record=record,
                        surveyor_id=surveyor_id,
                        result="ACCEPTED_UPDATED",
                        asset_id=asset_id,
                        message=None,
                    )
                    return SurveyRecordResultItem(
                        client_id=record.client_id,
                        result="ACCEPTED_UPDATED",
                        asset_id=asset_id,
                        asset_code=record.code,
                        conflict_id=None,
                        message=None,
                    )

                discrepancy = _round2(distance)
                reason = (
                    f"Field position is {discrepancy:.2f} m from the GIS record "
                    f"(tolerance {_round1(tolerance_meters)} m)."
                )
                submission_id = _insert_submission(
                    db,
                    batch_id=batch_id,
                    record=record,
                    surveyor_id=surveyor_id,
                    result="CONFLICT",
                    asset_id=asset_id,
                    message=reason,
                )
                conflict_code = _next_conflict_code(db)
                pole_ref = (
                    asset_id
                    if record.asset_type == "POLE"
                    else None
                )
                conflict_id = db.execute(
                    text(
                        """
                        INSERT INTO spatial_conflicts (
                            conflict_code,
                            asset_type,
                            asset_id,
                            asset_code,
                            feeder_code,
                            pole_id,
                            surveyor_id,
                            submission_id,
                            legacy_geom,
                            field_geom,
                            discrepancy_meters,
                            accuracy_meters,
                            photo_exif_verified,
                            conflict_reason,
                            status
                        )
                        VALUES (
                            :conflict_code,
                            :asset_type,
                            CAST(:asset_id AS uuid),
                            :asset_code,
                            :feeder_code,
                            CAST(:pole_id AS uuid),
                            CAST(:surveyor_id AS uuid),
                            CAST(:submission_id AS uuid),
                            :legacy_geom,
                            ST_SetSRID(ST_MakePoint(:lon, :lat), 4326),
                            :discrepancy_meters,
                            :accuracy_meters,
                            :photo_exif_verified,
                            :conflict_reason,
                            'PENDING_RESOLUTION'
                        )
                        RETURNING id
                        """
                    ),
                    {
                        "conflict_code": conflict_code,
                        "asset_type": record.asset_type,
                        "asset_id": str(asset_id),
                        "asset_code": record.code,
                        "feeder_code": live_asset["feeder_code"],
                        "pole_id": str(pole_ref) if pole_ref is not None else None,
                        "surveyor_id": str(surveyor_id),
                        "submission_id": str(submission_id),
                        "legacy_geom": live_asset["geom"],
                        "lon": record.longitude,
                        "lat": record.latitude,
                        "discrepancy_meters": discrepancy,
                        "accuracy_meters": (
                            record.accuracy_meters
                            if record.accuracy_meters is not None
                            else 0.5
                        ),
                        "photo_exif_verified": record.photo_exif_verified,
                        "conflict_reason": reason,
                    },
                ).scalar_one()
                resolved_conflict_id = (
                    conflict_id
                    if isinstance(conflict_id, UUID)
                    else UUID(str(conflict_id))
                )
                return SurveyRecordResultItem(
                    client_id=record.client_id,
                    result="CONFLICT",
                    asset_id=asset_id,
                    asset_code=record.code,
                    conflict_id=resolved_conflict_id,
                    message=reason,
                )

            created_id = _create_live_asset(
                db,
                record=record,
                surveyor_id=surveyor_id,
            )
            _insert_submission(
                db,
                batch_id=batch_id,
                record=record,
                surveyor_id=surveyor_id,
                result="ACCEPTED_CREATED",
                asset_id=created_id,
                message=None,
            )
            return SurveyRecordResultItem(
                client_id=record.client_id,
                result="ACCEPTED_CREATED",
                asset_id=created_id,
                asset_code=record.code,
                conflict_id=None,
                message=None,
            )
    except _RecordRejectedError as exc:
        rejection_message = str(exc)
    except IntegrityError:
        rejection_message = (
            f"Record for '{record.code}' violated a database uniqueness or topology constraint."
        )
    except SQLAlchemyError:
        rejection_message = (
            f"Record for '{record.code}' could not be saved due to a database error."
        )

    with db.begin_nested():
        _insert_submission(
            db,
            batch_id=batch_id,
            record=record,
            surveyor_id=surveyor_id,
            result="REJECTED",
            asset_id=None,
            message=rejection_message,
        )
    return SurveyRecordResultItem(
        client_id=record.client_id,
        result="REJECTED",
        asset_id=None,
        asset_code=record.code,
        conflict_id=None,
        message=rejection_message,
    )


def process_sync_batch(
    db: Session,
    payload: BatchSyncRequest,
    current_user: CurrentUser,
) -> BatchSyncResponse:
    """Process an offline field-survey batch with per-record savepoints (API §10.1)."""
    tolerance_meters = get_sync_tolerance_meters(db)
    device = payload.device

    batch_id_raw = db.execute(
        text(
            """
            INSERT INTO sync_batches (
                surveyor_id,
                device_id,
                battery_pct,
                gnss_fix,
                gnss_accuracy_meters,
                queued_records,
                app_version,
                client_timestamp,
                record_count
            )
            VALUES (
                CAST(:surveyor_id AS uuid),
                :device_id,
                :battery_pct,
                :gnss_fix,
                :gnss_accuracy_meters,
                :queued_records,
                :app_version,
                :client_timestamp,
                :record_count
            )
            RETURNING id
            """
        ),
        {
            "surveyor_id": str(current_user.id),
            "device_id": device.device_id,
            "battery_pct": device.battery_pct,
            "gnss_fix": device.gnss_fix,
            "gnss_accuracy_meters": device.gnss_accuracy_meters,
            "queued_records": device.queued_records,
            "app_version": device.app_version,
            "client_timestamp": payload.client_timestamp,
            "record_count": len(payload.records),
        },
    ).scalar_one()
    batch_id = (
        batch_id_raw if isinstance(batch_id_raw, UUID) else UUID(str(batch_id_raw))
    )

    results: list[SurveyRecordResultItem] = []
    created = 0
    updated = 0
    conflicts_detected = 0
    rejected = 0

    for record in payload.records:
        outcome = _process_single_record(
            db,
            batch_id=batch_id,
            record=record,
            surveyor_id=current_user.id,
            tolerance_meters=tolerance_meters,
        )
        results.append(outcome)
        if outcome.result == "ACCEPTED_CREATED":
            created += 1
        elif outcome.result == "ACCEPTED_UPDATED":
            updated += 1
        elif outcome.result == "CONFLICT":
            conflicts_detected += 1
        elif outcome.result == "REJECTED":
            rejected += 1

    db.execute(
        text(
            """
            UPDATE sync_batches
            SET
                created_count = :created,
                updated_count = :updated,
                conflict_count = :conflicts_detected,
                rejected_count = :rejected
            WHERE id = CAST(:batch_id AS uuid)
            """
        ),
        {
            "batch_id": str(batch_id),
            "created": created,
            "updated": updated,
            "conflicts_detected": conflicts_detected,
            "rejected": rejected,
        },
    )

    write_audit_log(
        db,
        user_id=current_user.id,
        action="SYNC_BATCH",
        entity_type="SYNC_BATCH",
        entity_id=batch_id,
        details={
            "device_id": device.device_id,
            "processed_records": len(results),
            "created": created,
            "updated": updated,
            "conflicts_detected": conflicts_detected,
            "rejected": rejected,
        },
    )
    db.commit()

    return BatchSyncResponse(
        batch_id=batch_id,
        status="COMPLETED" if rejected == 0 else "PARTIAL",
        surveyor_id=current_user.id,
        device_id=device.device_id,
        processed_records=len(results),
        created=created,
        updated=updated,
        conflicts_detected=conflicts_detected,
        rejected=rejected,
        results=results,
        server_timestamp=datetime.now(timezone.utc),
    )


def _conflict_select_sql(where_clause: str) -> str:
    return f"""
        SELECT
            c.id AS conflict_id,
            c.conflict_code,
            c.asset_type,
            c.asset_id,
            c.asset_code,
            c.feeder_code,
            c.pole_id,
            ST_X(c.legacy_geom) AS legacy_lon,
            ST_Y(c.legacy_geom) AS legacy_lat,
            ST_X(c.field_geom) AS field_lon,
            ST_Y(c.field_geom) AS field_lat,
            c.discrepancy_meters,
            c.accuracy_meters,
            c.photo_exif_verified,
            c.conflict_reason,
            CAST(c.status AS text) AS status,
            c.created_at,
            c.resolved_at,
            c.resolution_notes,
            su.username AS surveyor_username,
            ru.username AS resolved_by_username,
            sb.device_id,
            ss.captured_at AS submission_timestamp,
            ss.properties AS submission_properties,
            ss.notes AS submission_notes,
            CASE
                WHEN c.asset_type = 'POLE' THEN p.height_meters
                ELSE NULL
            END AS recorded_height_m
        FROM spatial_conflicts c
        LEFT JOIN users su ON su.id = c.surveyor_id
        LEFT JOIN users ru ON ru.id = c.resolved_by
        LEFT JOIN survey_submissions ss ON ss.id = c.submission_id
        LEFT JOIN sync_batches sb ON sb.id = ss.batch_id
        LEFT JOIN poles p ON p.id = COALESCE(
            c.pole_id,
            CASE WHEN c.asset_type = 'POLE' THEN c.asset_id ELSE NULL END
        )
        {where_clause}
    """


def _row_to_conflict_item(
    row: Mapping[str, Any],
    tolerance_meters: float,
) -> SpatialConflictItem:
    sub_props = row["submission_properties"]
    if isinstance(sub_props, str):
        sub_props = json.loads(sub_props)
    recorded_height = (
        _round1(float(row["recorded_height_m"]))
        if row["recorded_height_m"] is not None
        else None
    )
    accuracy_m = (
        _round2(float(row["accuracy_meters"]))
        if row["accuracy_meters"] is not None
        else None
    )
    return SpatialConflictItem(
        conflict_id=row["conflict_id"],
        conflict_code=row["conflict_code"],
        asset_type=row["asset_type"],
        asset_id=row["asset_id"],
        asset_code=row["asset_code"],
        feeder_code=row["feeder_code"],
        legacy_gis=LegacyGisInfo(
            source="GridX live GIS",
            coordinates=[float(row["legacy_lon"]), float(row["legacy_lat"])],
            recorded_height_m=recorded_height,
        ),
        field_submission=FieldSubmissionInfo(
            surveyor=row["surveyor_username"],
            device=row["device_id"],
            coordinates=[float(row["field_lon"]), float(row["field_lat"])],
            accuracy_m=accuracy_m,
            measured_height_m=_extract_measured_height(sub_props),
            timestamp=row["submission_timestamp"],
            photo_verified=bool(row["photo_exif_verified"]),
            notes=row["submission_notes"],
        ),
        discrepancy_meters=_round2(float(row["discrepancy_meters"])),
        tolerance_meters=tolerance_meters,
        conflict_reason=row["conflict_reason"],
        status=row["status"],
        created_at=row["created_at"],
        resolved_by=row["resolved_by_username"],
        resolved_at=row["resolved_at"],
        resolution_notes=row["resolution_notes"],
    )


def list_spatial_conflicts(
    db: Session,
    current_user: CurrentUser,
    status_filter: ConflictFilter = "PENDING_RESOLUTION",
) -> SpatialConflictListResponse:
    """List the conflicts in the user's area, filtered by status (API §10.2)."""
    tolerance_meters = _get_display_tolerance_meters(db)
    params = area_sql_params(current_user)
    where_clause = f"WHERE {CONFLICT_IN_AREA_SQL}"
    if status_filter != "ALL":
        where_clause += " AND c.status = CAST(:status AS conflict_status_enum)"
        params["status"] = status_filter
    where_clause += " ORDER BY c.created_at DESC, c.conflict_code ASC"

    rows = db.execute(text(_conflict_select_sql(where_clause)), params).mappings().all()
    items = [_row_to_conflict_item(row, tolerance_meters) for row in rows]
    return SpatialConflictListResponse(
        total_conflicts=len(items),
        conflicts=items,
    )


def resolve_spatial_conflict(
    db: Session,
    conflict_ref: str,
    payload: ConflictResolutionRequest,
    current_user: CurrentUser,
) -> SpatialConflictItem:
    """Resolve a pending spatial conflict atomically (API §10.3)."""
    candidate = conflict_ref.strip()
    if not candidate:
        raise ApiError(404, "ENTITY_NOT_FOUND", "Spatial conflict was not found.")

    try:
        parsed_uuid = UUID(candidate)
    except ValueError:
        parsed_uuid = None

    if parsed_uuid is not None:
        lock_sql = f"""
            SELECT
                c.id,
                c.conflict_code,
                c.asset_type,
                c.asset_id,
                c.asset_code,
                c.pole_id,
                c.submission_id,
                ST_X(c.field_geom) AS field_lon,
                ST_Y(c.field_geom) AS field_lat,
                CAST(c.status AS text) AS status
            FROM spatial_conflicts c
            WHERE c.id = CAST(:conflict_id AS uuid)
              AND {CONFLICT_IN_AREA_SQL}
            FOR UPDATE OF c
        """
        lock_params = {"conflict_id": str(parsed_uuid)}
    else:
        lock_sql = f"""
            SELECT
                c.id,
                c.conflict_code,
                c.asset_type,
                c.asset_id,
                c.asset_code,
                c.pole_id,
                c.submission_id,
                ST_X(c.field_geom) AS field_lon,
                ST_Y(c.field_geom) AS field_lat,
                CAST(c.status AS text) AS status
            FROM spatial_conflicts c
            WHERE c.conflict_code = :conflict_code
              AND {CONFLICT_IN_AREA_SQL}
            FOR UPDATE OF c
        """
        lock_params = {"conflict_code": candidate}

    # A conflict from another area is reported as missing, not as forbidden.
    lock_params.update(area_sql_params(current_user))
    conflict = db.execute(text(lock_sql), lock_params).mappings().one_or_none()
    if conflict is None:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            f"Spatial conflict '{conflict_ref}' was not found.",
        )

    if conflict["status"] != "PENDING_RESOLUTION":
        raise ApiError(
            409,
            "INVALID_STATE_TRANSITION",
            f"Conflict '{conflict['conflict_code']}' is already resolved ({conflict['status']}).",
        )

    conflict_id = (
        conflict["id"] if isinstance(conflict["id"], UUID) else UUID(str(conflict["id"]))
    )

    if payload.resolution == "ACCEPTED_FIELD":
        target_asset_id = conflict["asset_id"]
        if target_asset_id is None and conflict["asset_type"] == "POLE":
            target_asset_id = conflict["pole_id"]

        if target_asset_id is None:
            raise ApiError(
                404,
                "ENTITY_NOT_FOUND",
                f"Target asset for conflict '{conflict['conflict_code']}' was not found.",
            )

        resolved_asset_id = (
            target_asset_id
            if isinstance(target_asset_id, UUID)
            else UUID(str(target_asset_id))
        )

        # Ensure the live target asset still exists before applying field geometry.
        asset_type = conflict["asset_type"]
        if asset_type == "POLE":
            exists = db.execute(
                text("SELECT 1 FROM poles WHERE id = CAST(:id AS uuid) AND is_draft = FALSE"),
                {"id": str(resolved_asset_id)},
            ).scalar_one_or_none()
        elif asset_type == "TRANSFORMER":
            exists = db.execute(
                text(
                    "SELECT 1 FROM transformers "
                    "WHERE id = CAST(:id AS uuid) AND is_draft = FALSE"
                ),
                {"id": str(resolved_asset_id)},
            ).scalar_one_or_none()
        else:
            exists = db.execute(
                text("SELECT 1 FROM meters WHERE id = CAST(:id AS uuid) AND is_draft = FALSE"),
                {"id": str(resolved_asset_id)},
            ).scalar_one_or_none()

        if exists is None:
            raise ApiError(
                404,
                "ENTITY_NOT_FOUND",
                f"Live {asset_type} '{conflict['asset_code']}' no longer exists.",
            )

        sub_props: dict[str, Any] = {}
        if conflict["submission_id"] is not None:
            raw_props = db.execute(
                text(
                    "SELECT properties FROM survey_submissions "
                    "WHERE id = CAST(:sub_id AS uuid)"
                ),
                {"sub_id": str(conflict["submission_id"])},
            ).scalar_one_or_none()
            if isinstance(raw_props, str):
                sub_props = json.loads(raw_props)
            elif isinstance(raw_props, dict):
                sub_props = raw_props

        try:
            _apply_asset_update(
                db,
                asset_type=asset_type,
                asset_id=resolved_asset_id,
                longitude=float(conflict["field_lon"]),
                latitude=float(conflict["field_lat"]),
                properties=sub_props,
            )
        except _RecordRejectedError as exc:
            raise ApiError(422, "VALIDATION_ERROR", str(exc)) from exc

    db.execute(
        text(
            """
            UPDATE spatial_conflicts
            SET
                status = CAST(:resolution AS conflict_status_enum),
                resolved_by = CAST(:resolved_by AS uuid),
                resolved_at = CURRENT_TIMESTAMP,
                resolution_notes = :notes
            WHERE id = CAST(:conflict_id AS uuid)
            """
        ),
        {
            "conflict_id": str(conflict_id),
            "resolution": payload.resolution,
            "resolved_by": str(current_user.id),
            "notes": payload.notes,
        },
    )

    write_audit_log(
        db,
        user_id=current_user.id,
        action="RESOLVE_CONFLICT",
        entity_type="SPATIAL_CONFLICT",
        entity_id=conflict_id,
        details={
            "conflict_code": conflict["conflict_code"],
            "asset_type": conflict["asset_type"],
            "asset_code": conflict["asset_code"],
            "resolution": payload.resolution,
            "notes": payload.notes,
        },
    )
    db.commit()

    tolerance_meters = _get_display_tolerance_meters(db)
    updated_row = (
        db.execute(
            text(_conflict_select_sql("WHERE c.id = CAST(:conflict_id AS uuid)")),
            {"conflict_id": str(conflict_id)},
        )
        .mappings()
        .one()
    )
    return _row_to_conflict_item(updated_row, tolerance_meters)


def get_sync_queue(
    db: Session,
    current_user: CurrentUser,
) -> SyncQueueResponse:
    """Return latest device sync status per surveyor and overall sync health (API §10.4)."""
    params: dict[str, Any] = {}
    role_filter = ""
    if current_user.role == "FIELD_SURVEYOR":
        role_filter = "WHERE sb.surveyor_id = CAST(:surveyor_id AS uuid)"
        params["surveyor_id"] = str(current_user.id)

    rows = (
        db.execute(
            text(
                f"""
                WITH latest_batches AS (
                    SELECT DISTINCT ON (sb.surveyor_id)
                        sb.surveyor_id,
                        sb.device_id,
                        sb.battery_pct,
                        sb.gnss_fix,
                        sb.gnss_accuracy_meters,
                        sb.queued_records,
                        sb.received_at AS last_sync_at
                    FROM sync_batches sb
                    {role_filter}
                    ORDER BY sb.surveyor_id, sb.received_at DESC, sb.id DESC
                ),
                today_counts AS (
                    SELECT
                        ss.surveyor_id,
                        COUNT(*)::int AS synced_today
                    FROM survey_submissions ss
                    WHERE (ss.created_at AT TIME ZONE 'Asia/Colombo')::date
                        = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Colombo')::date
                    GROUP BY ss.surveyor_id
                )
                SELECT
                    lb.surveyor_id,
                    u.username AS surveyor_name,
                    u.assigned_area,
                    lb.device_id,
                    lb.battery_pct,
                    lb.gnss_fix,
                    lb.gnss_accuracy_meters,
                    lb.queued_records,
                    COALESCE(tc.synced_today, 0) AS synced_today,
                    lb.last_sync_at
                FROM latest_batches lb
                JOIN users u ON u.id = lb.surveyor_id
                LEFT JOIN today_counts tc ON tc.surveyor_id = lb.surveyor_id
                ORDER BY lb.last_sync_at DESC, u.username ASC
                """
            ),
            params,
        )
        .mappings()
        .all()
    )

    pending_conflicts = int(
        db.execute(
            text(
                "SELECT COUNT(*) FROM spatial_conflicts c "
                "WHERE c.status = 'PENDING_RESOLUTION' "
                f"AND {CONFLICT_IN_AREA_SQL}"
            ),
            area_sql_params(current_user),
        ).scalar_one()
    )

    now = datetime.now(timezone.utc)
    stale_cutoff = now - timedelta(hours=STALE_SYNC_HOURS)
    has_stale_surveyor = any(row["last_sync_at"] < stale_cutoff for row in rows)
    sync_health = (
        "ATTENTION" if (pending_conflicts > 0 or has_stale_surveyor) else "OPTIMAL"
    )

    surveyors = [
        SurveyorQueueItem(
            surveyor_id=row["surveyor_id"],
            surveyor_name=row["surveyor_name"],
            assigned_area=row["assigned_area"],
            device_id=row["device_id"],
            battery_pct=row["battery_pct"],
            gnss_fix=row["gnss_fix"],
            gnss_accuracy_meters=row["gnss_accuracy_meters"],
            queued_records=row["queued_records"],
            synced_today=int(row["synced_today"]),
            last_sync_at=row["last_sync_at"],
        )
        for row in rows
    ]

    return SyncQueueResponse(
        surveyors=surveyors,
        pending_conflicts=pending_conflicts,
        sync_health=sync_health,
        generated_at=now,
    )