"""Pydantic v2 GeoJSON response schemas for Web GIS endpoints (Module M5)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal, Optional, Union
import uuid

from pydantic import BaseModel, ConfigDict, Field, model_validator

_NULLABLE_GEOMETRY_ASSET_TYPES = frozenset({"FEEDER"})
_POINT_ASSET_TYPES = frozenset(
    {"SUBSTATION", "POLE", "SWITCH", "TRANSFORMER", "METER"}
)
_LINESTRING_ASSET_TYPES = frozenset({"FEEDER", "CONDUCTOR"})
_VALID_ASSET_TYPES = _POINT_ASSET_TYPES | _LINESTRING_ASSET_TYPES


class GeoJSONPoint(BaseModel):
    """GeoJSON Point geometry in EPSG:4326 ([longitude, latitude])."""

    model_config = ConfigDict(from_attributes=True)

    type: Literal["Point"] = "Point"
    coordinates: tuple[float, float]


class GeoJSONLineString(BaseModel):
    """GeoJSON LineString geometry in EPSG:4326 (ordered [longitude, latitude] vertices)."""

    model_config = ConfigDict(from_attributes=True)

    type: Literal["LineString"] = "LineString"
    coordinates: list[tuple[float, float]] = Field(..., min_length=2)


GeoJSONGeometry = Annotated[
    Union[GeoJSONPoint, GeoJSONLineString],
    Field(discriminator="type"),
]


class GeoJSONFeature(BaseModel):
    """GeoJSON Feature representing a single GridX network asset."""

    model_config = ConfigDict(from_attributes=True)

    type: Literal["Feature"] = "Feature"
    id: Union[uuid.UUID, str]
    geometry: Optional[GeoJSONGeometry]
    properties: dict[str, Any]

    @model_validator(mode="after")
    def validate_geometry_for_asset_type(self) -> GeoJSONFeature:
        """Validate asset_type and enforce matching/non-null geometry rules."""
        asset_type = self.properties.get("asset_type")
        if not isinstance(asset_type, str) or asset_type not in _VALID_ASSET_TYPES:
            raise ValueError(
                "properties['asset_type'] is required and must be one of "
                "('SUBSTATION', 'FEEDER', 'POLE', 'CONDUCTOR', 'SWITCH', 'TRANSFORMER', 'METER')."
            )

        if self.geometry is None:
            if asset_type not in _NULLABLE_GEOMETRY_ASSET_TYPES:
                raise ValueError(
                    "geometry may be null only for asset_type 'FEEDER'."
                )
            return self

        if asset_type in _POINT_ASSET_TYPES and self.geometry.type != "Point":
            raise ValueError(f"asset_type '{asset_type}' requires Point geometry.")
        if (
            asset_type in _LINESTRING_ASSET_TYPES
            and self.geometry.type != "LineString"
        ):
            raise ValueError(
                f"asset_type '{asset_type}' requires LineString geometry."
            )
        return self


class GISLayerMetadata(BaseModel):
    """Layer response metadata for GET /api/v1/gis/layers."""

    model_config = ConfigDict(from_attributes=True)

    feature_count: int = Field(..., ge=0)
    bbox_applied: bool = False
    voltage_filter: Optional[Literal["33kV", "11kV", "400V_LV"]] = None
    draft_id: Optional[Union[uuid.UUID, str]] = None
    generated_at: datetime


class GeoJSONFeatureCollection(BaseModel):
    """GeoJSON FeatureCollection returned by GridX spatial layer endpoints."""

    model_config = ConfigDict(from_attributes=True)

    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[GeoJSONFeature] = Field(default_factory=list)
    metadata: GISLayerMetadata


class GISAssetDetail(BaseModel):
    """Detailed information returned for a single GIS network asset."""

    model_config = ConfigDict(from_attributes=True)

    asset_id: str
    type: str
    coordinates: Optional[tuple[float, float]] = None
    properties: dict[str, Any] = Field(default_factory=dict)
    telemetry: dict[str, Any] = Field(default_factory=dict)
    specifications: dict[str, Any] = Field(default_factory=dict)
    loading: Optional[dict[str, Any]] = None
    warnings: dict[str, Any] = Field(default_factory=dict)
