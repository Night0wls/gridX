
"""Database services for GridX Planning & Simulation."""

from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.planning import PlanningDraft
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
)
from app.services.audit import write_audit_log
from app.services.gis_service import get_gis_layers, resolve_draft_id
from app.services.feasibility import calculate_feasibility


# ============================================================
# CONSTANTS
# ============================================================

DRAFT_CODE_PATTERN = re.compile(r"^DRF-(\d+)$")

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
) -> PlanningDraft:

    draft_id = resolve_draft_id(
        db,
        str(draft_ref),
        current_user,
    )

    draft = db.get(PlanningDraft, draft_id)

    if draft is None:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            "Planning draft was not found.",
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
) -> FeasibilityReport:

    return calculate_feasibility(
        db,
        draft_id=draft.id,
    )


def _draft_response(
    db: Session,
    draft: PlanningDraft,
    include_elements: bool = False,
    current_user: Any = None,
) -> PlanningDraftResponse:

    return PlanningDraftResponse(
        id=draft.id,
        draft_code=draft.draft_code,
        draft_name=draft.draft_name,
        description=draft.description,
        status=draft.status,
        author_id=draft.author_id,
        created_at=draft.created_at,
        updated_at=draft.updated_at,
        submitted_at=draft.submitted_at,
        reviewed_by_id=draft.reviewed_by_id,
        reviewed_at=draft.reviewed_at,
        review_notes=draft.review_notes,
        promoted_at=draft.promoted_at,
        staged_counts=_get_staged_counts(db, draft.id),
        feasibility=_get_feasibility(db, draft),
        elements=(
            _get_draft_geojson(db, draft.id, current_user)
            if include_elements and current_user is not None
            else None
        ),
    )


# ============================================================
# GEOMETRY HELPERS
# ============================================================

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
):
    return (
        db.query(model)
        .filter(
            model.code == code,
            (
                model.is_draft.is_(False)
                | (model.draft_id == draft_id)
            ),
        )
        .first()
    )


def _get_pole(
    db: Session,
    code: str,
    draft_id: UUID,
) -> Pole:

    pole = _find_visible_element(
        db,
        Pole,
        code,
        draft_id,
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
) -> Feeder:

    feeder = _find_visible_element(
        db,
        Feeder,
        code,
        draft_id,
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
) -> Transformer:

    transformer = _find_visible_element(
        db,
        Transformer,
        code,
        draft_id,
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
) -> None:

    properties = element.properties
    element_type = element.element_type

    if element_type == "POLE":

        feeder = _get_feeder(
            db,
            properties["feeder_code"],
            draft_id,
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
                status=properties.get("pole_status", "GOOD"),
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
                    else pole.geom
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
        )

        state = properties.get("switch_state", "CLOSED")

        db.add(
            Switch(
                code=element.code,
                pole_id=pole.id,
                switch_type=properties["switch_type"],
                rated_current_amps=properties.get(
                    "rated_current_amps"
                ),
                normal_state=state,
                current_state=state,
                geom=(
                    _geometry_expression(element.geometry)
                    if element.geometry
                    else pole.geom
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
        )

        end_pole = _get_pole(
            db,
            properties["end_pole_code"],
            draft_id,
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
            else text(
                "ST_MakeLine(:start_geom, :end_geom)"
            ).bindparams(
                start_geom=start_pole.geom,
                end_geom=end_pole.geom,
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
                length_meters=text(
                    "ST_Length("
                    "ST_SetSRID("
                    "ST_GeomFromGeoJSON(:line_json), 4326"
                    ")::geography)"
                ).bindparams(
                    line_json=json.dumps(
                        element.geometry.model_dump()
                        if element.geometry
                        else {
                            "type": "LineString",
                            "coordinates": db.execute(
                                text("""
                                    SELECT jsonb_build_array(
                                        jsonb_build_array(
                                            ST_X(geom),
                                            ST_Y(geom)
                                        )
                                    )
                                    FROM poles WHERE id = :pole_id
                                """),
                                {"pole_id": str(start_pole.id)},
                            ).scalar_one(),
                        },
                    )
                ) if element.geometry else 0.0,
                is_draft=True,
                draft_id=draft_id,
            )
        )

        db.flush()

        # Calculate the actual length from the saved PostGIS geometry.
        db.execute(
            text("""
                UPDATE conductors
                SET length_meters = ST_Length(geom::geography)
                WHERE code = :code
            """),
            {"code": element.code},
        )

    elif element_type == "METER":

        transformer = _get_transformer(
            db,
            properties["transformer_code"],
            draft_id,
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

def get_drafts(
    db: Session,
    current_user: Any,
    status: str | None = None,
) -> list[PlanningDraftResponse]:

    query = db.query(PlanningDraft)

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

        if draft.status == "REJECTED":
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
        )

        _check_draft_owner(
            draft,
            current_user,
        )

        if draft.status == "PROMOTED_LIVE":
            raise ApiError(
                409,
                "INVALID_STATE_TRANSITION",
                "A promoted draft cannot be deleted.",
            )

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

        if feasibility.overall == "BLOCKED":
            raise ApiError(
                422,
                "STATUTORY_RULE_VIOLATION",
                "Draft cannot be submitted because feasibility checks are blocked.",
            )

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
                    SET is_draft = FALSE,
                        draft_id = NULL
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

        draft.status = "REJECTED"
        draft.review_notes = request.review_notes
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
