"""Web GIS & Spatial Engine endpoints: Module 5 (Wathsalya).

Contract: API document §7: /gis/layers, /gis/assets/{asset_id}.
Keep this router thin: validate, authorize, and call a service in app/services/.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser, get_current_user
from app.db.session import get_db
from app.schemas.gis import GeoJSONFeatureCollection
from app.services.gis_service import get_gis_layers

router = APIRouter(prefix="/gis", tags=["Web GIS & Spatial Engine"])


@router.get("/layers", response_model=GeoJSONFeatureCollection)
def read_gis_layers(
    bbox: str | None = None,
    voltage: str | None = None,
    draft_id: str | None = None,
    db: Session = Depends(get_db),
    current_user: CurrentUser = Depends(get_current_user),
) -> GeoJSONFeatureCollection:
    """Return spatial network layers as a GeoJSON FeatureCollection."""
    return get_gis_layers(
        db,
        current_user,
        bbox=bbox,
        voltage=voltage,
        draft_id=draft_id,
    )
