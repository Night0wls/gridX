"""Mobile Field Survey & Sync Queue endpoints: Module 2 (Gimhana).

Contract: API document §10: /sync/batch, /sync/conflicts, /sync/queue.
"""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser, get_current_user, require_roles
from app.db.session import get_db
from app.schemas.sync import (
    BatchSyncRequest,
    BatchSyncResponse,
    ConflictResolutionRequest,
    SpatialConflictOut,
    SurveyorQueueItemOut,
)
from app.services import sync_service

router = APIRouter(prefix="/sync", tags=["Mobile Field Survey & Sync Queue"])


@router.post("/batch", response_model=BatchSyncResponse)
def submit_batch_sync(
    payload: BatchSyncRequest,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("FIELD_SURVEYOR", "SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> BatchSyncResponse:
    return sync_service.process_batch_sync(db, payload, current_user)


@router.get("/conflicts", response_model=list[SpatialConflictOut])
def get_conflicts(
    _: Annotated[
        CurrentUser,
        Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> list[SpatialConflictOut]:
    return sync_service.list_conflicts(db)


@router.put("/conflicts/{conflict_id}", response_model=SpatialConflictOut)
@router.post("/conflicts/{conflict_id}/resolve", response_model=SpatialConflictOut)
def resolve_conflict(
    conflict_id: str,
    payload: ConflictResolutionRequest,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> SpatialConflictOut:
    return sync_service.resolve_conflict(db, conflict_id, payload, current_user)


@router.get("/queue", response_model=list[SurveyorQueueItemOut])
def get_survey_queue(
    _: Annotated[CurrentUser, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[SurveyorQueueItemOut]:
    return sync_service.get_queue_status(db)