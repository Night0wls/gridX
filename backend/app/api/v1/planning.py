
"""Planning & Simulation Sandbox API endpoints."""

from typing import Optional
from uuid import UUID

from app.schemas.planning import FeasibilityReport, ElementType
from app.services import planning_canvas

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.core.deps import get_db, require_roles, CurrentUser

from app.schemas.planning import (
    CreateDraftRequest,
    DraftStatus,
    PlanningDraftResponse,
    RejectDraftRequest,
    PromoteDraftResponse,
)

from app.services import planning_service, planning_workspace
from app.services.planning_workspace import BrowserDraftCreate, BrowserDraftUpdate, BrowserDraftRecord


router = APIRouter(
    prefix="/planning",
    tags=["Planning & Simulation Sandbox"],
)


# ============================================================
# 1. GET ALL PLANNING DRAFTS
# ============================================================

@router.get("/notifications")
def review_notifications(
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN")),
):
    """Admin review queue or the signed-in engineer's review results."""
    return planning_service.review_notifications(db, current_user)


@router.get(
    "/drafts",
    response_model=list[PlanningDraftResponse | BrowserDraftRecord],
    response_model_exclude={"__all__": {"elements"}},
)
def list_drafts(
    http_request: Request,
    workspace: bool = False,
    draft_status: Optional[DraftStatus] = Query(
        default=None,
        alias="status",
        description="Filter drafts by status.",
    ),
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Retrieve planning drafts, optionally filtered by status."""

    if workspace or getattr(http_request.state, "planning_browser_session", False):
        return planning_workspace.list_workspaces(db, current_user, draft_status)
    return planning_service.get_drafts(
        db=db,
        current_user=current_user,
        status=draft_status,
    )


# ============================================================
# 2. GET ONE PLANNING DRAFT
# ============================================================

@router.get(
    "/drafts/{draft_id}",
    response_model=PlanningDraftResponse | BrowserDraftRecord,
)
def get_draft(
    draft_id: str,
    http_request: Request,
    workspace: bool = False,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Retrieve one draft, including its GeoJSON elements."""

    if workspace or getattr(http_request.state, "planning_browser_session", False):
        return planning_workspace.get_workspace(db, current_user, draft_id)
    return planning_service.get_draft_by_id(
        db=db,
        draft_ref=draft_id,
        current_user=current_user,
    )


# ============================================================
# 3. CREATE PLANNING DRAFT
# ============================================================

@router.post(
    "/drafts",
    response_model=PlanningDraftResponse | BrowserDraftRecord,
    response_model_exclude={"elements"},
    status_code=status.HTTP_201_CREATED,
)
def create_draft(
    payload: CreateDraftRequest | BrowserDraftCreate,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Create a new planning draft and save its staged elements."""

    if isinstance(payload, BrowserDraftCreate):
        return planning_workspace.save_workspace(
            db, current_user, payload, payload.draftCode, create_only=True
        )
    return planning_service.create_draft(
        db=db,
        request=payload,
        current_user=current_user,
    )


# ============================================================
# 4. UPDATE PLANNING DRAFT
# ============================================================

@router.put(
    "/drafts/{draft_id}",
    response_model=PlanningDraftResponse | BrowserDraftRecord,
    response_model_exclude={"elements"},
)
def update_draft(
    draft_id: str,
    payload: CreateDraftRequest | BrowserDraftUpdate,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Update an existing staged or rejected draft."""

    if isinstance(payload, BrowserDraftUpdate):
        return planning_workspace.save_workspace(
            db, current_user, payload, draft_id, create_only=False
        )
    return planning_service.update_draft(
        db=db,
        draft_ref=draft_id,
        request=payload,
        current_user=current_user,
    )


# ============================================================
# 5. DELETE PLANNING DRAFT
# ============================================================

@router.delete(
    "/drafts/{draft_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_draft(
    draft_id: str,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Delete a draft and its staged network elements."""

    planning_service.delete_draft(
        db=db,
        draft_ref=draft_id,
        current_user=current_user,
    )


# ============================================================
# 6. SUBMIT PLANNING DRAFT FOR APPROVAL
# ============================================================

@router.post(
    "/drafts/{draft_id}/submit",
    response_model=PlanningDraftResponse,
    response_model_exclude={"elements"},
)
def submit_draft(
    draft_id: str,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Submit a feasible draft for approval."""

    return planning_service.submit_draft(
        db=db,
        draft_ref=draft_id,
        current_user=current_user,
    )


# ============================================================
# 7. PROMOTE APPROVED DRAFT TO LIVE NETWORK
# ============================================================

@router.post(
    "/drafts/{draft_id}/promote",
    response_model=PromoteDraftResponse,
)
def promote_draft(
    draft_id: str,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("SUPER_ADMIN")
    ),
):
    """Promote an approved planning draft to the live network."""

    return planning_service.promote_draft(
        db=db,
        draft_ref=draft_id,
        current_user=current_user,
    )


# ============================================================
# 8. REJECT PLANNING DRAFT
# ============================================================

@router.post(
    "/drafts/{draft_id}/reject",
    response_model=PlanningDraftResponse,
    response_model_exclude={"elements"},
)
def reject_draft(
    draft_id: str,
    payload: RejectDraftRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("SUPER_ADMIN")
    ),
):
    """Reject a submitted planning draft with review notes."""

    return planning_service.reject_draft(
        db=db,
        draft_ref=draft_id,
        request=payload,
        current_user=current_user,
    )

@router.get("/drafts/{draft_id}/edit-data", response_model=CreateDraftRequest)
def get_edit_data(
    draft_id: str,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN")),
):
    """Return complete replacement data only to an authorized editor."""
    from app.services.planning_editor import read_edit_data

    return read_edit_data(db, draft_id, current_user)

@router.post("/preview", response_model=FeasibilityReport)
def preview_drawing(
    payload: CreateDraftRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN")),
):
    """Compute a temporary feasibility report. No draft is saved here."""
    return planning_canvas.preview(db, current_user, payload)


@router.delete("/drafts/{draft_id}/elements/{kind}/{element_id}", status_code=204)
def delete_staged_element(
    draft_id: UUID,
    kind: ElementType,
    element_id: UUID,
    wire_id: list[UUID] = Query(default=[]),
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN")),
):
    """Remove a staged element with exactly the confirmed set of wires."""
    planning_canvas.remove_staged(db, current_user, draft_id, kind, element_id, wire_id)
