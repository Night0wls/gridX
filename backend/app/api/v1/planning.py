"""Planning & Simulation Sandbox endpoints: Module 1 (Sasmi).

Contract: API document §9: /planning/drafts and its actions.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from fastapi import APIRouter

router = APIRouter(prefix="/planning", tags=["Planning & Simulation Sandbox"])
