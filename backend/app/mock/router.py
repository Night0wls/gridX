"""Mock API router: in-memory fixtures served when MOCK_MODE=true (no database needed).

These are the original frontend-development fixtures. They are frozen: new work goes
into the real routers in app/api/v1/, which are mounted when MOCK_MODE=false.
"""

from fastapi import APIRouter

from app.mock.analytics import router as analytics_router
from app.mock.auth import router as auth_router
from app.mock.gis import router as gis_router
from app.mock.planning import router as planning_router
from app.mock.rules import router as rules_router
from app.mock.sync import router as sync_router

mock_router = APIRouter()

mock_router.include_router(auth_router)         # Hasindu (Module 4)
mock_router.include_router(rules_router)        # Hasindu (Module 4)
mock_router.include_router(gis_router)          # Wathsalya (Module 5)
mock_router.include_router(analytics_router)    # Kavindu (Module 3)
mock_router.include_router(planning_router)     # Sasmi (Module 1)
mock_router.include_router(sync_router)         # Gimhana (Module 2)
