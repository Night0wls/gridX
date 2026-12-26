"""Persistence for the existing browser planning canvas.

A canvas snapshot has no complete electrical topology. It remains a workspace
and cannot be submitted or promoted as a validated network draft.
"""

import re
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.models.planning import PlanningDraft
from app.services.area_scope import draft_in_area
from app.services.audit import write_audit_log
from app.services.planning_service import _check_draft_owner

CODE_PATTERN = re.compile(r"^[A-Z0-9][A-Z0-9_-]{0,39}$")


class BrowserDraftUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[dict[str, Any]] = Field(max_length=2000)
    wires: list[dict[str, Any]] = Field(max_length=4000)


class BrowserDraftCreate(BrowserDraftUpdate):
    draftCode: str
    title: str | None = Field(default=None, max_length=150)

    @field_validator("draftCode")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        code = value.strip().upper()
        if not CODE_PATTERN.fullmatch(code):
            raise ValueError("Use 1–40 letters, digits, underscores or hyphens.")
        return code


class BrowserDraftRecord(BaseModel):
    id: str | None = None
    author_id: str | None = None
    draftCode: str
    title: str
    updatedAt: datetime
    items: list[dict[str, Any]]
    wires: list[dict[str, Any]]


def _code(value: str) -> str:
    code = value.strip().upper()
    if not CODE_PATTERN.fullmatch(code):
        raise ApiError(422, "VALIDATION_ERROR", "Invalid workspace code.")
    return code


def _find(db: Session, code: str, *, lock: bool = False) -> PlanningDraft | None:
    query = select(PlanningDraft).where(PlanningDraft.draft_code == _code(code))
    if lock:
        query = query.with_for_update()
    return db.scalar(query)


def _record(draft: PlanningDraft) -> BrowserDraftRecord:
    if draft.client_snapshot is None:
        raise ApiError(409, "ENTITY_CONFLICT", "This code belongs to a network draft.")
    return BrowserDraftRecord(
        id=str(draft.id),
        author_id=str(draft.author_id),
        draftCode=draft.draft_code,
        title=draft.draft_name,
        updatedAt=draft.updated_at,
        items=draft.client_snapshot["items"],
        wires=draft.client_snapshot["wires"],
    )


def list_workspaces(
    db: Session, user, status: str | None = None
) -> list[BrowserDraftRecord]:
    """List canvas workspaces the user may see."""
    query = select(PlanningDraft).where(
        PlanningDraft.client_snapshot.is_not(None),
        draft_in_area(user),
    )
    if status:
        query = query.where(PlanningDraft.status == status)
    return [_record(d) for d in db.scalars(query.order_by(PlanningDraft.updated_at.desc()))]


def get_workspace(db: Session, user, code: str) -> BrowserDraftRecord:
    """Return one canvas workspace, or 404 when it belongs to another area."""
    draft = db.scalar(
        select(PlanningDraft).where(
            PlanningDraft.draft_code == _code(code),
            draft_in_area(user),
        )
    )
    if draft is None:
        raise ApiError(404, "ENTITY_NOT_FOUND", "Planning workspace was not found.")
    return _record(draft)


def save_workspace(
    db: Session, user, payload: BrowserDraftUpdate, code: str, *, create_only: bool
) -> BrowserDraftRecord:
    code = _code(code)
    try:
        draft = _find(db, code, lock=True)
        if draft is not None:
            if create_only or draft.client_snapshot is None:
                raise ApiError(409, "ENTITY_CONFLICT", "Draft code already exists.")
            _check_draft_owner(draft, user)
            if draft.status not in {"STAGED_DRAFT", "REJECTED"}:
                raise ApiError(409, "INVALID_STATE_TRANSITION", "Workspace cannot be edited.")
            draft.status = "STAGED_DRAFT"
            draft.updated_at = func.now()
            action = "UPDATE_DRAFT"
        else:
            # PUT also initializes the default canvas when it is first saved.
            draft = PlanningDraft(
                draft_code=code,
                draft_name=(getattr(payload, "title", None) or code),
                author_id=user.id,
                status="STAGED_DRAFT",
            )
            db.add(draft)
            action = "CREATE_DRAFT"
        draft.client_snapshot = {"items": payload.items, "wires": payload.wires}
        db.flush()
        write_audit_log(
            db, user_id=user.id, action=action, entity_type="PLANNING_DRAFT",
            entity_id=draft.id, details={"draft_code": code, "workspace": True},
        )
        db.commit()
        db.refresh(draft)
        return _record(draft)
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "pgcode", None) == "23505":
            raise ApiError(409, "ENTITY_CONFLICT", "Draft code already exists.") from exc
        raise
    except Exception:
        db.rollback()
        raise
