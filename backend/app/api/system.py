"""System endpoints shared by both modes: GET /api/v1/status (API document §4.2)."""

from fastapi import APIRouter, Request
from sqlalchemy import text

router = APIRouter(tags=["System"])

MODULES = [
    "Module 1: Planning Sandbox -> /planning/drafts",
    "Module 2: Field Survey & Offline Sync -> /sync/batch, /sync/conflicts, /sync/queue",
    "Module 3: Analytics & Outage Traversal -> /analytics/outage-trace, /analytics/transformers/overload",
    "Module 4: Auth & Electrical Rule Engine -> /auth, /rules",
    "Module 5: Web GIS & Spatial Engine -> /gis/layers, /gis/assets/{asset_id}",
]


def _check_database() -> dict:
    # Imported here so mock mode never creates a database engine.
    from app.db.session import engine

    try:
        with engine.connect() as conn:
            pg_version = conn.execute(text("SHOW server_version")).scalar()
            postgis_version = conn.execute(text("SELECT postgis_lib_version()")).scalar()
    except Exception as exc:  # unreachable database, bad credentials, PostGIS missing
        return {"status": "UNAVAILABLE", "message": f"Database check failed: {type(exc).__name__}"}
    pg_version = str(pg_version).split(" ")[0]
    return {"status": "CONNECTED", "message": f"PostgreSQL {pg_version}, PostGIS {postgis_version}"}


@router.get("/status")
def get_api_status(request: Request):
    settings = request.app.state.settings
    if settings.MOCK_MODE:
        mode = "MOCK"
        database = {"status": "DISABLED", "message": "MOCK_MODE=true: serving in-memory fixtures."}
        status = "operational"
    else:
        mode = "DATABASE"
        database = _check_database()
        status = "operational" if database["status"] == "CONNECTED" else "degraded"
    return {
        "status": status,
        "mode": mode,
        "version": settings.VERSION,
        "database": database,
        "modules": MODULES,
    }
