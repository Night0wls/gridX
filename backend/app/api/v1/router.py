"""Real (database-backed) API router, mounted when MOCK_MODE=false."""

from fastapi import APIRouter

from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.gis import router as gis_router
from app.api.v1.planning import router as planning_router
from app.api.v1.rules import router as rules_router
from app.api.v1.sync import router as sync_router

api_router = APIRouter()

api_router.include_router(auth_router)         # Module 4: Hasindu
api_router.include_router(rules_router)        # Module 4: Hasindu
api_router.include_router(gis_router)          # Module 5: Wathsalya
api_router.include_router(analytics_router)    # Module 3: Kavindu
api_router.include_router(planning_router)     # Module 1: Sasmi
api_router.include_router(sync_router)         # Module 2: Gimhana (backend built by Kavindu)
