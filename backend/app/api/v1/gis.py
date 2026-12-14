"""Web GIS & Spatial Engine endpoints: Module 5 (Wathsalya).

Contract: API document §7: /gis/layers, /gis/assets/{asset_id}.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from fastapi import APIRouter

router = APIRouter(prefix="/gis", tags=["Web GIS & Spatial Engine"])
