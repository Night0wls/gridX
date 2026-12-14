"""Network Analytics & Outage Engine endpoints: Module 3 (Kavindu).

Contract: API document §8: /analytics/outage-trace, /analytics/transformers/overload.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from fastapi import APIRouter

router = APIRouter(prefix="/analytics", tags=["Network Analytics & Outage Engine"])
