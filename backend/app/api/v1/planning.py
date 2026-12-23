
"""Planning & Simulation Sandbox API endpoints."""

from uuid import UUID
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.deps import get_db, require_roles, CurrentUser

from app.schemas.planning import (
    CreateDraftRequest,
    PlanningDraftResponse,
    RejectDraftRequest,
    PromoteDraftResponse,
)

from app.services import planning_service


router = APIRouter(
    prefix="/planning",
    tags=["Planning & Simulation Sandbox"],
)


# ============================================================
# 1. GET ALL PLANNING DRAFTS
# ============================================================

@router.get(
    "/drafts",
    response_model=list[PlanningDraftResponse],
    response_model_exclude_none=True,
)
def list_drafts(
    draft_status: Optional[str] = Query(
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
    response_model=PlanningDraftResponse,
    response_model_exclude_none=True,
)
def get_draft(
    draft_id: str,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Retrieve one draft, including its GeoJSON elements."""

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
    response_model=PlanningDraftResponse,
    response_model_exclude_none=True,
    status_code=status.HTTP_201_CREATED,
)
def create_draft(
    payload: CreateDraftRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Create a new planning draft and save its staged elements."""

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
    response_model=PlanningDraftResponse,
    response_model_exclude_none=True,
)
def update_draft(
    draft_id: str,
    payload: CreateDraftRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
):
    """Update an existing staged or rejected draft."""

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
    response_model_exclude_none=True,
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
    response_model_exclude_none=True,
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
