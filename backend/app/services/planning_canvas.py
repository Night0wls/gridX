"""Sandbox-only calculations and scoped removal of individual staged assets."""

from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError

from app.core.errors import ApiError
from app.models.planning import PlanningDraft
from app.services import planning_service as planning
from app.services.audit import write_audit_log


def preview(db, user, payload):
    """Run the existing feasibility engine without committing a draft or audit row."""
    savepoint = db.begin_nested()
    try:
        planning._check_duplicate_codes(db, payload.staged_elements)
        draft = PlanningDraft(
            draft_code="CHECK-" + uuid4().hex,
            draft_name=payload.draft_name,
            author_id=user.id,
            status="STAGED_DRAFT",
        )
        db.add(draft)
        db.flush()
        for element in planning.order_staged_elements(payload.staged_elements):
            planning.validate_element_required_properties(element)
            planning._insert_element(db, element, draft.id, user)
        return planning._get_feasibility(db, draft)
    except IntegrityError as exc:
        raise ApiError(422, "INVALID_TOPOLOGY", "Check asset codes, ratings and connections.") from exc
    finally:
        savepoint.rollback()


def remove_staged(db, user, draft_id: UUID, kind: str, element_id: UUID, expected_wires):
    """Delete one approved selection, checking its dependencies under a row lock."""
    try:
        draft = db.scalar(select(PlanningDraft).where(
            PlanningDraft.id == draft_id).with_for_update())
        if draft is None or draft.client_snapshot is not None:
            raise ApiError(404, "ENTITY_NOT_FOUND", "Network draft not found.")
        planning._check_draft_owner(draft, user)
        planning._require_status(draft, {"STAGED_DRAFT", "REJECTED"})
        model = {
            "POLE": planning.Pole, "TRANSFORMER": planning.Transformer,
            "SWITCH": planning.Switch, "METER": planning.Meter,
            "CONDUCTOR": planning.Conductor,
        }[kind]
        asset = db.scalar(select(model).where(
            model.draft_id == draft_id, model.is_draft.is_(True),
            model.id == element_id).with_for_update())
        if asset is None:
            raise ApiError(404, "ENTITY_NOT_FOUND", "Selected draft element not found.")

        wires = []
        if kind == "POLE":
            for child in (planning.Switch, planning.Transformer):
                if db.scalar(select(child.id).where(child.pole_id == element_id).limit(1)):
                    raise ApiError(409, "INVALID_TOPOLOGY", "Move or remove attached equipment first.")
            line = planning.Conductor
            wires = list(db.scalars(select(line).where(
                line.draft_id == draft_id, line.is_draft.is_(True),
                or_(line.start_pole_id == element_id, line.end_pole_id == element_id)
            ).with_for_update()))
        if kind == "TRANSFORMER" and db.scalar(select(planning.Meter.id).where(
                planning.Meter.transformer_id == element_id).limit(1)):
            raise ApiError(409, "INVALID_TOPOLOGY", "Move or remove connected meters first.")
        if {w.id for w in wires} != set(expected_wires):
            raise ApiError(409, "ENTITY_CONFLICT", "Connections changed. Refresh and confirm again.")
        for wire in wires:
            db.delete(wire)
        db.flush()
        db.delete(asset)
        db.flush()
        if draft.status == "REJECTED" or draft.review_notes:
            draft.status = "STAGED_DRAFT"
            draft.review_notes = draft.reviewed_at = draft.reviewed_by_id = None
        from sqlalchemy import func
        draft.updated_at = func.now()
        write_audit_log(
            db, user_id=user.id, action="UPDATE_DRAFT", entity_type="PLANNING_DRAFT",
            entity_id=draft.id, details={"draft_code": draft.draft_code,
                "removed_type": kind, "removed_id": str(element_id),
                "connected_wires": [str(x) for x in expected_wires]},
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ApiError(409, "INVALID_TOPOLOGY", "This element is still referenced.") from exc
    except Exception:
        db.rollback()
        raise
