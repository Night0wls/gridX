"""Mobile Field Survey & Sync Queue endpoints: Module 2 (Gimhana; backend built by Kavindu).

Contract: API document §10: /sync/batch, /sync/conflicts, /sync/conflicts/{id}/resolve, /sync/queue.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser, get_current_user, require_roles
from app.db.session import get_db
from app.schemas.sync import (
    BatchSyncRequest,
    BatchSyncResponse,
    ConflictFilter,
    ConflictResolutionRequest,
    SpatialConflictItem,
    SpatialConflictListResponse,
    SyncQueueResponse,
)
from app.services.sync_service import (
    get_sync_queue,
    list_spatial_conflicts,
    process_sync_batch,
    resolve_spatial_conflict,
)

router = APIRouter(prefix="/sync", tags=["Mobile Field Survey & Sync Queue"])


@router.post(
    "/batch",
    response_model=BatchSyncResponse,
    summary="Upload offline field survey records",
)
def post_sync_batch(
    payload: BatchSyncRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("FIELD_SURVEYOR", "SUPER_ADMIN")
    ),
) -> BatchSyncResponse:
    """Process an offline survey batch with per-record savepoints and idempotency."""
    return process_sync_batch(db, payload, current_user)


@router.get(
    "/conflicts",
    response_model=SpatialConflictListResponse,
    summary="List spatial survey conflicts",
)
def get_sync_conflicts(
    status: ConflictFilter = Query(default="PENDING_RESOLUTION"),
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
) -> SpatialConflictListResponse:
    """Return spatial conflicts filtered by resolution status."""
    return list_spatial_conflicts(db, current_user, status_filter=status)


@router.post(
    "/conflicts/{conflict_id}/resolve",
    response_model=SpatialConflictItem,
    summary="Resolve a pending spatial conflict",
)
def post_resolve_conflict(
    conflict_id: str,
    payload: ConflictResolutionRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
) -> SpatialConflictItem:
    """Accept field coordinates (with pole cascade) or keep the legacy GIS position."""
    return resolve_spatial_conflict(db, conflict_id, payload, current_user)


@router.get(
    "/queue",
    response_model=SyncQueueResponse,
    summary="Get latest field surveyor sync queue status",
)
def get_sync_queue_status(
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(get_current_user),
) -> SyncQueueResponse:
    """Return latest device status per surveyor (FIELD_SURVEYOR sees only self)."""
    return get_sync_queue(db, current_user)
