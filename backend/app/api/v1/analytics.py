"""Network Analytics & Outage Engine endpoints: Module 3 (Kavindu).

Contract: API document §8: /analytics/outage-trace, /analytics/transformers/overload.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser, get_current_user, require_roles
from app.db.session import get_db
from app.schemas.analytics import (
    LoadStatus,
    OutageTraceRequest,
    OutageTraceResponse,
    OverloadReportResponse,
)
from app.services.outage_trace import (
    get_transformer_overload_report,
    run_outage_trace,
)

router = APIRouter(prefix="/analytics", tags=["Network Analytics & Outage Engine"])


@router.post(
    "/outage-trace",
    response_model=OutageTraceResponse,
    summary="Run downstream outage trace simulation",
)
def post_outage_trace(
    payload: OutageTraceRequest,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(
        require_roles("AREA_ENGINEER", "SUPER_ADMIN")
    ),
) -> OutageTraceResponse:
    """Simulate an outage downstream of a switch, pole, or transformer (read-only)."""
    return run_outage_trace(db, payload, current_user)


@router.get(
    "/transformers/overload",
    response_model=OverloadReportResponse,
    summary="Get dynamic ADMD transformer overload report",
)
def get_transformers_overload(
    draft_id: UUID | None = Query(default=None),
    load_status: LoadStatus | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(get_current_user),
) -> OverloadReportResponse:
    """Return dynamic ADMD 0.4 loading and telemetry for all visible transformers."""
    return get_transformer_overload_report(
        db,
        current_user,
        draft_id=draft_id,
        load_status=load_status,
    )
