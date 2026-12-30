
"""Database services for GridX Planning & Simulation."""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from geoalchemy2 import Geography
from sqlalchemy import cast, func, select, text
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.planning import PlanningDraft
from app.models.user import User
from app.models.network import (
    Feeder,
    Pole,
    Transformer,
    Switch,
    Conductor,
    Meter,
)
from app.schemas.planning import (
    CreateDraftRequest,
    PlanningDraftResponse,
    StagedCounts,
    StagedElement,
    RejectDraftRequest,
    PromoteDraftResponse,
    FeasibilityReport,
    ViolationItem,
)
from app.services.audit import write_audit_log
from app.services.area_scope import draft_in_area, feeder_in_area
from app.services.gis_service import get_gis_layers, resolve_draft_id
from app.services.feasibility import calculate_feasibility


# ============================================================
# CONSTANTS
# ============================================================

DRAFT_CODE_PATTERN = re.compile(r"^DRF-(\d+)$")

# Rule codes are configurable, and road coverage and missing data share a code.
REVIEWABLE_SPATIAL_CHECKS = frozenset({"ROAD_CROSSING", "CONDUCTOR_CROSSING", "OUTSIDE_ROAD_MAP"})

INSERTION_ORDER = {
    "POLE": 1,
    "TRANSFORMER": 2,
    "SWITCH": 3,
    "CONDUCTOR": 4,
    "METER": 5,
}

DELETION_ORDER = [
    "meters",
    "conductors",
    "switches",
    "transformers",
    "poles",
]


# ============================================================
# EXISTING HELPER FUNCTIONS
# ============================================================

def format_draft_code(number: int) -> str:
    if not isinstance(number, int) or number <= 0:
        raise ValueError("Draft number must be a positive integer.")

    return f"DRF-{number:04d}"

def generate_next_draft_code(existing_codes: list[str]) -> str:
    highest = 0

    for code in existing_codes:
        match = DRAFT_CODE_PATTERN.match(code)

        if match:
            highest = max(highest, int(match.group(1)))

    return format_draft_code(highest + 1)


def validate_element_required_properties(
    element: StagedElement,
) -> dict[str, Any]:

    required = {
        "POLE": ["feeder_code"],
        "CONDUCTOR": [
            "start_pole_code",
            "end_pole_code",
            "voltage_level",
            "conductor_type",
        ],
        "TRANSFORMER": [
            "pole_code",
            "rated_kva",
        ],
        "SWITCH": [
            "pole_code",
            "switch_type",
        ],
        "METER": [
            "transformer_code",
            "customer_name",
            "account_no",
            "contract_demand_kva",
        ],
    }

    properties = element.properties

    for property_name in required.get(element.element_type, []):
        if property_name not in properties:
            raise ValueError(
                f"{element.element_type} requires '{property_name}'."
            )

    return properties

def order_staged_elements(
    elements: list[StagedElement],
) -> list[StagedElement]:
    return sorted(
        elements,
        key=lambda item: INSERTION_ORDER[item.element_type],
    )


# ============================================================
# DRAFT HELPERS
# ============================================================

def _resolve_draft(
    db: Session,
    draft_ref: str | UUID,
    current_user: Any,
    *,
    allow_workspace: bool = False,
    lock: bool = False,
) -> PlanningDraft:

    draft_id = resolve_draft_id(
        db,
        str(draft_ref),
        current_user,
    )

    # Refresh cached state after waiting for a competing writer to commit.
    if lock:
        draft = db.get(PlanningDraft, draft_id, with_for_update=True, populate_existing=True)
    else:
        draft = db.get(PlanningDraft, draft_id)

    if draft is None:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            "Planning draft was not found.",
        )

    if draft.client_snapshot is not None and not allow_workspace:
        raise ApiError(
            409, "INVALID_STATE_TRANSITION",
            "Canvas workspaces require explicit network elements before submission or promotion.",
        )
    return draft


def _check_draft_owner(
    draft: PlanningDraft,
    current_user: Any,
) -> None:

    if (
        str(draft.author_id) != str(current_user.id)
        and current_user.role != "SUPER_ADMIN"
    ):
        raise ApiError(
            403,
            "RBAC_PERMISSION_DENIED",
            "You are not allowed to modify this draft.",
        )


def _require_status(
    draft: PlanningDraft,
    allowed_statuses: set[str],
) -> None:

    if draft.status not in allowed_statuses:
        raise ApiError(
            409,
            "INVALID_STATE_TRANSITION",
            f"Operation is not allowed while draft status is {draft.status}.",
        )


def _generate_draft_code(db: Session) -> str:
    # Lock draft-code generation within the current transaction.
    db.execute(
        text(
            "SELECT pg_advisory_xact_lock(hashtext('planning_draft_code'))"
        )
    )

    codes = (
        db.query(PlanningDraft.draft_code)
        .all()
    )

    return generate_next_draft_code(
        [row[0] for row in codes]
    )


def _get_staged_counts(
    db: Session,
    draft_id: UUID,
) -> StagedCounts:

    query = text("""
        SELECT 'poles' AS element_type, COUNT(*) AS total
        FROM poles
        WHERE draft_id = :draft_id AND is_draft = TRUE

        UNION ALL

        SELECT 'conductors', COUNT(*)
        FROM conductors
        WHERE draft_id = :draft_id AND is_draft = TRUE

        UNION ALL

        SELECT 'transformers', COUNT(*)
        FROM transformers
        WHERE draft_id = :draft_id AND is_draft = TRUE

        UNION ALL

        SELECT 'switches', COUNT(*)
        FROM switches
        WHERE draft_id = :draft_id AND is_draft = TRUE

        UNION ALL

        SELECT 'meters', COUNT(*)
        FROM meters
        WHERE draft_id = :draft_id AND is_draft = TRUE
    """)

    rows = db.execute(
        query,
        {"draft_id": str(draft_id)},
    ).all()

    counts = {row.element_type: row.total for row in rows}

    return StagedCounts(
        poles=counts.get("poles", 0),
        conductors=counts.get("conductors", 0),
        transformers=counts.get("transformers", 0),
        switches=counts.get("switches", 0),
        meters=counts.get("meters", 0),
    )


def _get_feasibility(
    db: Session,
    draft: PlanningDraft,
    counts: StagedCounts | None = None,
) -> FeasibilityReport:

    report = calculate_feasibility(db, draft_id=draft.id)
    if draft.status == "PROMOTED_LIVE":
        return report
    if not any((counts or _get_staged_counts(db, draft.id)).model_dump().values()):
        report.violations.append(ViolationItem(
            rule_code="PLANNING-EMPTY", severity="BLOCK_ERROR",
            message="Add at least one network element before submission.",
        ))
        report.overall = "BLOCKED"
        return report

    # A missing demand assessment cannot establish that a new transformer
    # is adequately sized. Use the existing ADMD result, never the unit count.
    loads = {row.code: row for row in report.affected_transformers}
    codes = db.scalars(select(Transformer.code).where(
        Transformer.draft_id == draft.id, Transformer.is_draft.is_(True)
    ).order_by(Transformer.code))
    for code in codes:
        load = loads.get(code)
        if load is None or load.dynamic_admd_load_kva <= 0:
            report.violations.append(ViolationItem(
                rule_code="PLANNING-TX-DEMAND",
                severity="WARNING_NOTICE",
                element_type="TRANSFORMER",
                element_code=code,
                message=f"{code} has no assessed demand. Connect a customer with positive demand.",
            ))
    if report.overall == "PASS" and report.violations:
        report.overall = "WARNING"
    return report


def _draft_response(
    db: Session,
    draft: PlanningDraft,
    include_elements: bool = False,
    current_user: Any = None,
) -> PlanningDraftResponse:

    author = db.get(User, draft.author_id) if draft.author_id else None
    reviewer = db.get(User, draft.reviewed_by_id) if draft.reviewed_by_id else None

    counts = _get_staged_counts(db, draft.id)
    return PlanningDraftResponse(
        id=draft.id,
        draft_code=draft.draft_code,
        draft_name=draft.draft_name,
        description=draft.description,
        status=draft.status,
        author_id=draft.author_id,
        author=author.username if author else None,
        created_at=draft.created_at,
        updated_at=draft.updated_at,
        submitted_at=draft.submitted_at,
        reviewed_by=reviewer.username if reviewer else None,
        reviewed_at=draft.reviewed_at,
        review_notes=draft.review_notes,
        promoted_at=draft.promoted_at,
        staged_counts=counts,
        feasibility=_get_feasibility(db, draft, counts),
        elements=(
            _get_draft_geojson(db, draft.id, current_user)
            if include_elements and current_user is not None
            else None
        ),
    )


# ============================================================
# GEOMETRY HELPERS
# ============================================================

def _pole_geometry(pole_id: UUID):
    # Read the flushed PostGIS point for either a live or a staged pole.
    return select(Pole.geom).where(Pole.id == pole_id).scalar_subquery()


def _geometry_expression(geometry: Any):
    if geometry is None:
        return None

    if hasattr(geometry, "model_dump"):
        geometry = geometry.model_dump()

    return text(
        "ST_SetSRID(ST_GeomFromGeoJSON(:geometry_json), 4326)"
    ).bindparams(
        geometry_json=json.dumps(geometry)
    )


def _get_draft_geojson(
    db: Session,
    draft_id: UUID,
    current_user: Any,
) -> dict[str, Any]:
    """Return this draft's own assets using the canonical GIS GeoJSON shape."""

    visible_network = get_gis_layers(
        db,
        current_user,
        draft_id=str(draft_id),
    )
    payload = visible_network.model_dump(mode="json")
    draft_features = [
        feature
        for feature in payload.get("features", [])
        if str(feature.get("properties", {}).get("draft_id") or "") == str(draft_id)
    ]

    return {
        "type": "FeatureCollection",
        "features": draft_features,
    }


# ============================================================
# TOPOLOGY HELPERS
# ============================================================

def _find_visible_element(
    db: Session,
    model: Any,
    code: str,
    draft_id: UUID,
    current_user: Any,
):
    """Find a live or own-draft element inside the user's operational area."""
    feeder_id_column = Feeder.id if model is Feeder else model.feeder_id

    return (
        db.query(model)
        .filter(
            model.code == code,
            (
                model.is_draft.is_(False)
                | (model.draft_id == draft_id)
            ),
            feeder_in_area(current_user, feeder_id_column),
        )
        .first()
    )


def _get_pole(
    db: Session,
    code: str,
    draft_id: UUID,
    current_user: Any,
) -> Pole:

    pole = _find_visible_element(
        db,
        Pole,
        code,
        draft_id,
        current_user,
    )

    if pole is None:
        raise ApiError(
            422,
            "INVALID_TOPOLOGY",
            f"Pole '{code}' does not exist in the live network or current draft.",
        )

    return pole


def _get_feeder(
    db: Session,
    code: str,
    draft_id: UUID,
    current_user: Any,
) -> Feeder:

    feeder = _find_visible_element(
        db,
        Feeder,
        code,
        draft_id,
        current_user,
    )

    if feeder is None:
        raise ApiError(
            422,
            "INVALID_TOPOLOGY",
            f"Feeder '{code}' does not exist in the live network or current draft.",
        )

    return feeder


def _get_transformer(
    db: Session,
    code: str,
    draft_id: UUID,
    current_user: Any,
) -> Transformer:

    transformer = _find_visible_element(
        db,
        Transformer,
        code,
        draft_id,
        current_user,
    )

    if transformer is None:
        raise ApiError(
            422,
            "INVALID_TOPOLOGY",
            f"Transformer '{code}' does not exist in the live network or current draft.",
        )

    return transformer


def _check_duplicate_codes(
    db: Session,
    elements: list[StagedElement],
    exclude_draft_id=None,
) -> None:

    seen = set()

    model_map = {
        "POLE": Pole,
        "CONDUCTOR": Conductor,
        "TRANSFORMER": Transformer,
        "SWITCH": Switch,
    }

    for element in elements:
        code = element.code.strip()
        key = (element.element_type, code)

        if key in seen:
            raise ApiError(
                409,
                "ENTITY_CONFLICT",
                f"Duplicate element code '{code}' in the request.",
            )

        seen.add(key)

        if element.element_type == "METER":
            matches = (
                db.query(Meter)
                .filter(Meter.meter_no == code)
                .all()
            )
        else:
            model = model_map[element.element_type]
            matches = (
                db.query(model)
                .filter(model.code == code)
                .all()
            )

        existing = next(
            (
                item for item in matches
                if exclude_draft_id is None
                or item.draft_id != exclude_draft_id
            ),
            None,
        )

        if existing:
            raise ApiError(
                409,
                "ENTITY_CONFLICT",
                f"Element code '{code}' already exists.",
            )

    # Account numbers must also be unique.
    account_numbers = [
        element.properties.get("account_no")
        for element in elements
        if element.element_type == "METER"
    ]

    if len(account_numbers) != len(set(account_numbers)):
        raise ApiError(
            409,
            "ENTITY_CONFLICT",
            "Duplicate account number in the submitted meters.",
        )

    for account_number in account_numbers:
        matches = (
            db.query(Meter)
            .filter(Meter.account_no == account_number)
            .all()
        )

        existing = next(
            (
                item for item in matches
                if exclude_draft_id is None
                or item.draft_id != exclude_draft_id
            ),
            None,
        )

        if existing:
            raise ApiError(
                409,
                "ENTITY_CONFLICT",
                f"Account number '{account_number}' already exists.",
            )



# ============================================================
# ELEMENT INSERTION
# ============================================================

def _insert_element(
    db: Session,
    element: StagedElement,
    draft_id: UUID,
    current_user: Any,
) -> None:

    properties = element.properties
    element_type = element.element_type

    if element_type == "POLE":

        feeder = _get_feeder(
            db,
            properties["feeder_code"],
            draft_id,
            current_user,
        )

        db.add(
            Pole(
                code=element.code,
                feeder_id=feeder.id,
                pole_type=properties.get(
                    "pole_type",
                    "SPUN_CONCRETE",
                ),
                height_meters=properties.get("height_meters"),
                status=properties.get("status") or properties.get("pole_status") or "GOOD",
                geom=_geometry_expression(element.geometry),
                is_draft=True,
                draft_id=draft_id,
            )
        )

    elif element_type == "TRANSFORMER":

        pole = _get_pole(
            db,
            properties["pole_code"],
            draft_id,
            current_user,
        )

        db.add(
            Transformer(
                code=element.code,
                pole_id=pole.id,
                feeder_id=pole.feeder_id,
                rated_kva=properties["rated_kva"],
                primary_voltage_v=properties.get("primary_voltage_v"),
                secondary_voltage_v=properties.get("secondary_voltage_v"),
                geom=(
                    _geometry_expression(element.geometry)
                    if element.geometry
                    else _pole_geometry(pole.id)
                ),
                is_draft=True,
                draft_id=draft_id,
            )
        )

    elif element_type == "SWITCH":

        pole = _get_pole(
            db,
            properties["pole_code"],
            draft_id,
            current_user,
        )

        legacy_state = properties.get("switch_state") or "CLOSED"

        db.add(
            Switch(
                code=element.code,
                pole_id=pole.id,
                switch_type=properties["switch_type"],
                rated_current_amps=properties.get(
                    "rated_current_amps"
                ),
                normal_state=properties.get("normal_state") or legacy_state,
                current_state=properties.get("current_state") or legacy_state,
                geom=(
                    _geometry_expression(element.geometry)
                    if element.geometry
                    else _pole_geometry(pole.id)
                ),
                is_draft=True,
                draft_id=draft_id,
            )
        )

    elif element_type == "CONDUCTOR":

        start_pole = _get_pole(
            db,
            properties["start_pole_code"],
            draft_id,
            current_user,
        )

        end_pole = _get_pole(
            db,
            properties["end_pole_code"],
            draft_id,
            current_user,
        )

        if start_pole.id == end_pole.id:
            raise ApiError(
                422,
                "INVALID_TOPOLOGY",
                "A conductor cannot connect a pole to itself.",
            )

        geometry = (
            _geometry_expression(element.geometry)
            if element.geometry
            else func.ST_MakeLine(
                _pole_geometry(start_pole.id),
                _pole_geometry(end_pole.id),
            )
        )

        db.add(
            Conductor(
                code=element.code,
                feeder_id=start_pole.feeder_id,
                start_pole_id=start_pole.id,
                end_pole_id=end_pole.id,
                voltage_level=properties["voltage_level"],
                conductor_type=properties["conductor_type"],
                geom=geometry,
                length_meters=func.ST_Length(cast(geometry, Geography(srid=4326))),
                is_draft=True,
                draft_id=draft_id,
            )
        )

    elif element_type == "METER":

        transformer = _get_transformer(
            db,
            properties["transformer_code"],
            draft_id,
            current_user,
        )

        db.add(
            Meter(
                meter_no=element.code,
                account_no=properties["account_no"],
                transformer_id=transformer.id,
                customer_name=properties["customer_name"],
                tariff_category=properties.get(
                    "tariff_category",
                    "DOMESTIC",
                ),
                priority_level=properties.get(
                    "priority_level",
                    "STANDARD",
                ),
                contract_demand_kva=properties["contract_demand_kva"],
                is_critical=properties.get("is_critical", False),
                is_energized=properties.get("is_energized", True),
                geom=_geometry_expression(element.geometry),
                is_draft=True,
                draft_id=draft_id,
            )
        )

    db.flush()


# ============================================================
# 1. CREATE DRAFT
# ============================================================

def create_draft(
    db: Session,
    request: CreateDraftRequest,
    current_user: Any,
) -> PlanningDraftResponse:

    try:
        _check_duplicate_codes(
            db,
            request.staged_elements,
        )

        draft = PlanningDraft(
            draft_code=_generate_draft_code(db),
            draft_name=request.draft_name,
            description=request.description,
            author_id=current_user.id,
            status="STAGED_DRAFT",
        )

        db.add(draft)
        db.flush()

        for element in order_staged_elements(
            request.staged_elements
        ):
            validate_element_required_properties(element)

            _insert_element(
                db,
                element,
                draft.id,
                current_user,
            )

        db.flush()

        write_audit_log(
            db,
            user_id=current_user.id,
            action="CREATE_DRAFT",
            entity_type="PLANNING_DRAFT",
            entity_id=draft.id,
            details={"draft_code": draft.draft_code},
        )

        db.commit()
        db.refresh(draft)

        return _draft_response(db, draft)

    except Exception:
        db.rollback()
        raise


# ============================================================
# 2. GET ALL DRAFTS
# ============================================================

def review_notifications(db: Session, current_user: Any) -> list[dict]:
    """Current review tasks, without running electrical calculations on each poll."""
    admin = current_user.role == "SUPER_ADMIN"
    query = select(PlanningDraft, User.username).outerjoin(
        User, User.id == PlanningDraft.author_id
    ).where(PlanningDraft.client_snapshot.is_(None))
    if admin:
        query = query.where(PlanningDraft.status == "PENDING_APPROVAL")
    else:
        query = query.where(
            PlanningDraft.author_id == current_user.id,
            PlanningDraft.status.in_(["REJECTED", "STAGED_DRAFT", "PROMOTED_LIVE"]),
            PlanningDraft.reviewed_at.is_not(None),
        )
    result = []
    for draft, author in db.execute(query.order_by(PlanningDraft.updated_at.desc())):
        kind = "pending" if admin else (
            "approved" if draft.status == "PROMOTED_LIVE" else "returned"
        )
        result.append({
            "id": draft.id, "code": draft.draft_code, "name": draft.draft_name,
            "author": author, "kind": kind,
            "reason": draft.review_notes if kind == "returned" else None,
            "at": (draft.submitted_at if admin else draft.reviewed_at) or draft.updated_at,
        })
    return result


def get_drafts(
    db: Session,
    current_user: Any,
    status: str | None = None,
) -> list[PlanningDraftResponse]:

    query = db.query(PlanningDraft).filter(
        PlanningDraft.client_snapshot.is_(None),
        draft_in_area(current_user),
    )

    if status:
        query = query.filter(
            PlanningDraft.status == status
        )

    drafts = (
        query
        .order_by(PlanningDraft.created_at.desc())
        .all()
    )

    return [
        _draft_response(db, draft)
        for draft in drafts
    ]


# ============================================================
# 3. GET ONE DRAFT
# ============================================================

def get_draft_by_id(
    db: Session,
    draft_ref: str | UUID,
    current_user: Any,
) -> PlanningDraftResponse:

    draft = _resolve_draft(
        db,
        draft_ref,
        current_user,
    )

    return _draft_response(
        db,
        draft,
        include_elements=True,
        current_user=current_user,
    )


# ============================================================
# 4. UPDATE DRAFT
# ============================================================

def update_draft(
    db: Session,
    draft_ref: str | UUID,
    request: CreateDraftRequest,
    current_user: Any,
) -> PlanningDraftResponse:

    try:
        draft = _resolve_draft(
            db,
            draft_ref,
            current_user,
            lock=True,
        )

        _check_draft_owner(
            draft,
            current_user,
        )

        _require_status(
            draft,
            {"STAGED_DRAFT", "REJECTED"},
        )

        _check_duplicate_codes(
            db,
            request.staged_elements,
            exclude_draft_id=draft.id,

        )

        # Remove old staged elements in reverse dependency order.
        for table_name in DELETION_ORDER:
            db.execute(
                text(f"""
                    DELETE FROM {table_name}
                    WHERE draft_id = :draft_id
                    AND is_draft = TRUE
                """),
                {"draft_id": str(draft.id)},
            )

        draft.draft_name = request.draft_name
        draft.description = request.description

        if draft.status == "REJECTED" or draft.review_notes:
            draft.status = "STAGED_DRAFT"
            draft.review_notes = None
            draft.reviewed_at = None
            draft.reviewed_by_id = None

        db.flush()

        for element in order_staged_elements(
            request.staged_elements
        ):
            validate_element_required_properties(element)

            _insert_element(
                db,
                element,
                draft.id,
                current_user,
            )

        write_audit_log(
            db,
            user_id=current_user.id,
            action="UPDATE_DRAFT",
            entity_type="PLANNING_DRAFT",
            entity_id=draft.id,
            details={"draft_code": draft.draft_code},
        )

        db.commit()
        db.refresh(draft)

        return _draft_response(db, draft)

    except Exception:
        db.rollback()
        raise


# ============================================================
# 5. DELETE DRAFT
# ============================================================

def delete_draft(
    db: Session,
    draft_ref: str | UUID,
    current_user: Any,
) -> None:

    try:
        draft = _resolve_draft(
            db,
            draft_ref,
            current_user,
            lock=True,
            allow_workspace=True,
        )

        _check_draft_owner(
            draft,
            current_user,
        )

        _require_status(draft, {"STAGED_DRAFT", "REJECTED"})

        for table_name in DELETION_ORDER:
            db.execute(
                text(f"""
                    DELETE FROM {table_name}
                    WHERE draft_id = :draft_id
                    AND is_draft = TRUE
                """),
                {"draft_id": str(draft.id)},
            )

        write_audit_log(
            db,
            user_id=current_user.id,
            action="DELETE_DRAFT",
            entity_type="PLANNING_DRAFT",
            entity_id=draft.id,
            details={"draft_code": draft.draft_code},
        )

        db.delete(draft)
        db.commit()

    except Exception:
        db.rollback()
        raise


# ============================================================
# 6. SUBMIT DRAFT
# ============================================================

def _can_submit(report: FeasibilityReport) -> bool:
    """Keep field-review notices in the report the approver receives."""
    if report.overall == "PASS":
        return not report.violations
    if report.overall != "WARNING" or not report.violations:
        return False
    return all(
        item.severity == "WARNING_NOTICE"
        and (item.details or {}).get("spatial_check") in REVIEWABLE_SPATIAL_CHECKS
        for item in report.violations
    )


def submit_draft(
    db: Session,
    draft_ref: str | UUID,
    current_user: Any,
) -> PlanningDraftResponse:

    try:
        draft = _resolve_draft(
            db,
            draft_ref,
            current_user,
            lock=True,
        )

        _check_draft_owner(
            draft,
            current_user,
        )

        _require_status(
            draft,
            {"STAGED_DRAFT"},
        )

        feasibility = _get_feasibility(
            db,
            draft,
        )

        if not _can_submit(feasibility):
            raise ApiError(
                422,
                "STATUTORY_RULE_VIOLATION",
                "Resolve all blocking errors. Only warnings about road crossings, conductor "
                "crossings or spans outside the road map can be submitted for review.",
            )

        draft.review_notes = None
        draft.reviewed_by_id = None
        draft.reviewed_at = None
        draft.status = "PENDING_APPROVAL"
        draft.submitted_at = text("NOW()")

        write_audit_log(
            db,
            user_id=current_user.id,
            action="SUBMIT_DRAFT",
            entity_type="PLANNING_DRAFT",
            entity_id=draft.id,
            details={"draft_code": draft.draft_code},
        )

        db.commit()
        db.refresh(draft)

        return _draft_response(db, draft)

    except Exception:
        db.rollback()
        raise


# ============================================================
# 7. PROMOTE DRAFT
# ============================================================

def promote_draft(
    db: Session,
    draft_ref: str | UUID,
    current_user: Any,
) -> PromoteDraftResponse:

    try:
        draft = _resolve_draft(
            db,
            draft_ref,
            current_user,
            lock=True,
        )

        if current_user.role != "SUPER_ADMIN":
            raise ApiError(
                403,
                "RBAC_PERMISSION_DENIED",
                "Only a SUPER_ADMIN can promote a planning draft.",
            )

        _require_status(
            draft,
            {"PENDING_APPROVAL"},
        )

        feasibility = _get_feasibility(
            db,
            draft,
        )

        if feasibility.overall == "BLOCKED":
            raise ApiError(
                422,
                "STATUTORY_RULE_VIOLATION",
                "Draft cannot be promoted because feasibility checks are blocked.",
            )

        total_elements = 0

        for table_name in [
            "substations",
            "feeders",
            "poles",
            "transformers",
            "switches",
            "conductors",
            "meters",
        ]:
            result = db.execute(
                text(f"""
                    UPDATE {table_name}
                    SET is_draft = FALSE
                    WHERE draft_id = :draft_id
                    AND is_draft = TRUE
                """),
                {"draft_id": str(draft.id)},
            )

            total_elements += result.rowcount or 0

        draft.status = "PROMOTED_LIVE"
        draft.promoted_at = text("NOW()")
        draft.reviewed_by_id = current_user.id
        draft.reviewed_at = text("NOW()")

        write_audit_log(
            db,
            user_id=current_user.id,
            action="PROMOTE_PLAN",
            entity_type="PLANNING_DRAFT",
            entity_id=draft.id,
            details={
                "draft_code": draft.draft_code,
                "promoted_elements_count": total_elements,
                "certified_by": current_user.username,
            },
        )

        db.commit()
        db.refresh(draft)

        return PromoteDraftResponse(
            id=draft.id,
            draft_code=draft.draft_code,
            status="PROMOTED_LIVE",
            message="Planning draft successfully promoted to the live network.",
            promoted_elements_count=total_elements,
            certified_by=current_user.username,
            promoted_at=draft.promoted_at,
        )

    except Exception:
        db.rollback()
        raise


# ============================================================
# 8. REJECT DRAFT
# ============================================================

def reject_draft(
    db: Session,
    draft_ref: str | UUID,
    request: RejectDraftRequest,
    current_user: Any,
) -> PlanningDraftResponse:

    try:
        draft = _resolve_draft(
            db,
            draft_ref,
            current_user,
            lock=True,
        )

        if current_user.role != "SUPER_ADMIN":
            raise ApiError(
                403,
                "RBAC_PERMISSION_DENIED",
                "Only a SUPER_ADMIN can reject a planning draft.",
            )

        _require_status(
            draft,
            {"PENDING_APPROVAL"},
        )

        # The rejection remains in the audit log. Return the draft to its
        # author for editing and keep the reviewer feedback until revision.
        draft.status = "STAGED_DRAFT"
        draft.submitted_at = None
        draft.review_notes = request.review_notes.strip()
        draft.reviewed_by_id = current_user.id
        draft.reviewed_at = text("NOW()")

        write_audit_log(
            db,
            user_id=current_user.id,
            action="REJECT_PLAN",
            entity_type="PLANNING_DRAFT",
            entity_id=draft.id,
            details={
                "draft_code": draft.draft_code,
                "review_notes": request.review_notes,
            },
        )

        db.commit()
        db.refresh(draft)

        return _draft_response(db, draft)

    except Exception:
        db.rollback()
        raise
