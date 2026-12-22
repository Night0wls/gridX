"""Mobile Field Survey & Sync Queue endpoints: Module 2 (Gimhana; backend built by Kavindu).

Contract: API document §10: /sync/batch, /sync/conflicts, /sync/queue.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from fastapi import APIRouter

router = APIRouter(prefix="/sync", tags=["Mobile Field Survey & Sync Queue"])
