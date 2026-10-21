from fastapi import APIRouter
from app.api.v1.auth import router as auth_router
from app.api.v1.rules import router as rules_router
from app.api.v1.gis import router as gis_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.planning import router as planning_router
from app.api.v1.sync import router as sync_router

api_router = APIRouter()

# Mount all 5 team member mock API routers:
api_router.include_router(auth_router)         # Hasindu (Module 4)
api_router.include_router(rules_router)        # Hasindu (Module 4)
api_router.include_router(gis_router)          # Wathsalya (Module 5)
api_router.include_router(analytics_router)    # Kavindu (Module 3)
api_router.include_router(planning_router)     # Sasmi (Module 1)
api_router.include_router(sync_router)         # Gimhana (Module 2)


@api_router.get("/status")
def get_api_status():
    return {
        "status": "operational",
        "mode": "Frontend Development Mock Engine (Zero DB Required)",
        "sprint": "Sprint 4: High-Fidelity Frontend Cockpit Implementation",
        "modules": [
            "Module 1: Planning Sandbox (Sasmi) -> /planning/drafts",
            "Module 2: Field Survey & Offline Sync (Gimhana) -> /sync/batch, /sync/conflicts",
            "Module 3: Analytics & Outage Traversal (Kavindu) -> /analytics/outage-trace, /analytics/transformers/overload",
            "Module 4: Auth & Electrical Rule Engine (Hasindu) -> /auth/login, /rules",
            "Module 5: Web GIS & Spatial Engine (Wathsalya) -> /gis/layers, /gis/assets/{id}"
        ]
    }
