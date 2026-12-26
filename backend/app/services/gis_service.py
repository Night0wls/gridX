
"""Web GIS spatial query and GeoJSON assembly service (Module M5).

Returns all seven GridX network asset types:
SUBSTATION, FEEDER, POLE, TRANSFORMER, CONDUCTOR, SWITCH, and METER.

Transformer loading properties are computed dynamically through the M3 ADMD
service. M5 does not calculate or store transformer loading values.
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import math
from typing import Any, Literal, Optional
import uuid

from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session, aliased

from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.models.network import (
    Conductor,
    Feeder,
    Meter,
    Pole,
    Substation,
    Switch,
    Transformer,
)
from app.models.planning import PlanningDraft
from app.schemas.gis import (
    GeoJSONFeature,
    GeoJSONFeatureCollection,
    GeoJSONLineString,
    GeoJSONPoint,
    GISLayerMetadata,
)
from app.services.admd import get_transformer_loading_map
from app.services.area_scope import (
    draft_in_area,
    feeder_in_area,
    substation_in_area,
)


VoltageFilter = Literal["33kV", "11kV", "400V_LV"]
_VALID_VOLTAGE_FILTERS = frozenset({"33kV", "11kV", "400V_LV"})


def parse_bbox(
    bbox: Optional[str],
) -> Optional[tuple[float, float, float, float]]:
    """Parse and validate an EPSG:4326 bounding box."""

    if bbox is None:
        return None

    parts = [part.strip() for part in bbox.split(",")]

    if len(parts) != 4 or any(not part for part in parts):
        raise ApiError(
            400,
            "INVALID_BBOX",
            "bbox must contain four comma-separated numbers: "
            "min_lon,min_lat,max_lon,max_lat.",
        )

    try:
        min_lon, min_lat, max_lon, max_lat = (
            float(part) for part in parts
        )
    except ValueError as exc:
        raise ApiError(
            400,
            "INVALID_BBOX",
            "bbox values must be valid finite numbers.",
        ) from exc

    coords = (min_lon, min_lat, max_lon, max_lat)

    if not all(math.isfinite(value) for value in coords):
        raise ApiError(
            400,
            "INVALID_BBOX",
            "bbox values must be finite numbers.",
        )

    if not (
        -180.0 <= min_lon <= 180.0
        and -180.0 <= max_lon <= 180.0
    ):
        raise ApiError(
            400,
            "INVALID_BBOX",
            "bbox longitudes must be between -180 and 180.",
        )

    if not (
        -90.0 <= min_lat <= 90.0
        and -90.0 <= max_lat <= 90.0
    ):
        raise ApiError(
            400,
            "INVALID_BBOX",
            "bbox latitudes must be between -90 and 90.",
        )

    if min_lon >= max_lon or min_lat >= max_lat:
        raise ApiError(
            400,
            "INVALID_BBOX",
            "bbox minimum coordinates must be strictly less than maximum coordinates.",
        )

    return coords


def resolve_draft_id(
    db: Session,
    draft_ref: Optional[str],
    current_user: CurrentUser,
) -> Optional[uuid.UUID]:
    """Authorize draft access and resolve UUID or draft_code."""

    if draft_ref is None:
        return None

    if current_user.role == "FIELD_SURVEYOR":
        raise ApiError(
            403,
            "RBAC_PERMISSION_DENIED",
            "Field surveyors do not have permission to view planning drafts.",
        )

    candidate = draft_ref.strip()

    if not candidate:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            "Planning draft was not found.",
        )

    try:
        parsed_uuid = uuid.UUID(candidate)
    except ValueError:
        parsed_uuid = None

    matches_reference = (
        PlanningDraft.id == parsed_uuid
        if parsed_uuid is not None
        else PlanningDraft.draft_code == candidate
    )
    # A draft from another area is reported as missing, not as forbidden.
    resolved = db.scalar(
        select(PlanningDraft.id).where(
            matches_reference,
            draft_in_area(current_user),
        )
    )

    if resolved is None:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            f"Planning draft '{draft_ref}' was not found.",
        )

    return resolved


def _draft_condition(
    model: Any,
    draft_id: Optional[uuid.UUID],
) -> Any:
    """Return live-only or live-plus-requested-draft condition."""

    if draft_id is None:
        return model.is_draft.is_(False)

    return or_(
        model.is_draft.is_(False),
        model.draft_id == draft_id,
    )


def _make_envelope(
    bbox_coords: Optional[tuple[float, float, float, float]],
) -> Any:
    """Build a PostGIS EPSG:4326 bounding envelope."""

    if bbox_coords is None:
        return None

    min_lon, min_lat, max_lon, max_lat = bbox_coords

    return func.ST_MakeEnvelope(
        min_lon,
        min_lat,
        max_lon,
        max_lat,
        4326,
    )


def _parse_point(
    geojson_str: Optional[str],
) -> GeoJSONPoint:
    """Parse PostGIS GeoJSON Point."""

    if not geojson_str:
        raise ValueError(
            "Expected non-null Point GeoJSON geometry."
        )

    return GeoJSONPoint.model_validate(
        json.loads(geojson_str)
    )


def _parse_linestring(
    geojson_str: Optional[str],
    *,
    allow_null: bool = False,
) -> Optional[GeoJSONLineString]:
    """Parse PostGIS GeoJSON LineString."""

    if geojson_str is None:
        if allow_null:
            return None

        raise ValueError(
            "Expected non-null LineString GeoJSON geometry."
        )

    return GeoJSONLineString.model_validate(
        json.loads(geojson_str)
    )


# ---------------------------------------------------------------------
# SUBSTATION
# ---------------------------------------------------------------------

def _fetch_substation_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
) -> list[GeoJSONFeature]:
    """Query substation Point features."""

    stmt = (
        select(
            Substation.id,
            Substation.code,
            Substation.name,
            Substation.primary_voltage_kv,
            Substation.secondary_voltage_kv,
            Substation.capacity_mva,
            Substation.is_draft,
            Substation.draft_id,
            func.ST_AsGeoJSON(Substation.geom).label("geojson"),
        )
        .where(
            _draft_condition(Substation, draft_id),
            substation_in_area(current_user),
        )
        .order_by(Substation.code)
    )

    if envelope is not None:
        stmt = stmt.where(
            Substation.geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    return [
        GeoJSONFeature(
            id=row["id"],
            geometry=_parse_point(row["geojson"]),
            properties={
                "asset_type": "SUBSTATION",
                "code": row["code"],
                "name": row["name"],
                "primary_voltage_kv": row["primary_voltage_kv"],
                "secondary_voltage_kv": row["secondary_voltage_kv"],
                "capacity_mva": row["capacity_mva"],
                "is_draft": row["is_draft"],
                "draft_id": (
                    str(row["draft_id"])
                    if row["draft_id"]
                    else None
                ),
            },
        )
        for row in rows
    ]


# ---------------------------------------------------------------------
# FEEDER
# ---------------------------------------------------------------------

def _fetch_feeder_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
) -> list[GeoJSONFeature]:
    """Query feeder LineString features."""

    stmt = (
        select(
            Feeder.id,
            Feeder.code,
            Substation.code.label("substation_code"),
            Feeder.voltage_kv,
            Feeder.max_capacity_amps,
            Feeder.status,
            Feeder.is_draft,
            Feeder.draft_id,
            func.ST_AsGeoJSON(Feeder.geom).label("geojson"),
        )
        .join(
            Substation,
            Feeder.substation_id == Substation.id,
        )
        .where(
            _draft_condition(Feeder, draft_id),
            _draft_condition(Substation, draft_id),
            substation_in_area(current_user),
        )
        .order_by(Feeder.code)
    )

    if envelope is not None:
        stmt = stmt.where(
            Feeder.geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    return [
        GeoJSONFeature(
            id=row["id"],
            geometry=_parse_linestring(
                row["geojson"],
                allow_null=True,
            ),
            properties={
                "asset_type": "FEEDER",
                "code": row["code"],
                "substation_code": row["substation_code"],
                "voltage_kv": row["voltage_kv"],
                "max_capacity_amps": row["max_capacity_amps"],
                "status": row["status"],
                "is_draft": row["is_draft"],
                "draft_id": (
                    str(row["draft_id"])
                    if row["draft_id"]
                    else None
                ),
            },
        )
        for row in rows
    ]


# ---------------------------------------------------------------------
# POLE
# ---------------------------------------------------------------------

def _fetch_pole_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
) -> list[GeoJSONFeature]:
    """Query pole Point features and mounted asset metadata."""

    stmt = (
        select(
            Pole.id,
            Pole.code,
            Feeder.code.label("feeder_code"),
            Pole.pole_type,
            Pole.height_meters,
            Pole.status,
            Pole.is_draft,
            Pole.draft_id,
            func.ST_AsGeoJSON(Pole.geom).label("geojson"),
        )
        .join(
            Feeder,
            Pole.feeder_id == Feeder.id,
        )
        .where(
            _draft_condition(Pole, draft_id),
            _draft_condition(Feeder, draft_id),
            feeder_in_area(current_user, Pole.feeder_id),
        )
        .order_by(Pole.code)
    )

    if envelope is not None:
        stmt = stmt.where(
            Pole.geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    if not rows:
        return []

    pole_ids = [row["id"] for row in rows]

    switch_rows = db.execute(
        select(
            Switch.pole_id,
            Switch.code,
        )
        .where(
            Switch.pole_id.in_(pole_ids),
            _draft_condition(Switch, draft_id),
        )
        .order_by(
            Switch.created_at,
            Switch.code,
        )
    ).all()

    switch_by_pole: dict[uuid.UUID, str] = {}

    for pole_id, switch_code in switch_rows:
        switch_by_pole.setdefault(
            pole_id,
            switch_code,
        )

    transformer_rows = db.execute(
        select(
            Transformer.pole_id,
            Transformer.code,
        )
        .where(
            Transformer.pole_id.in_(pole_ids),
            _draft_condition(Transformer, draft_id),
        )
        .order_by(
            Transformer.created_at,
            Transformer.code,
        )
    ).all()

    transformer_by_pole: dict[uuid.UUID, str] = {}

    for pole_id, transformer_code in transformer_rows:
        transformer_by_pole.setdefault(
            pole_id,
            transformer_code,
        )

    features: list[GeoJSONFeature] = []

    for row in rows:
        pole_id = row["id"]

        switch_code = switch_by_pole.get(pole_id)
        transformer_code = transformer_by_pole.get(pole_id)

        features.append(
            GeoJSONFeature(
                id=pole_id,
                geometry=_parse_point(row["geojson"]),
                properties={
                    "asset_type": "POLE",
                    "code": row["code"],
                    "feeder_code": row["feeder_code"],
                    "pole_type": row["pole_type"],
                    "height_meters": row["height_meters"],
                    "status": row["status"],
                    "has_switch": switch_code is not None,
                    "switch_code": switch_code,
                    "has_transformer": transformer_code is not None,
                    "transformer_code": transformer_code,
                    "is_draft": row["is_draft"],
                    "draft_id": (
                        str(row["draft_id"])
                        if row["draft_id"]
                        else None
                    ),
                },
            )
        )

    return features


# ---------------------------------------------------------------------
# TRANSFORMER
# ---------------------------------------------------------------------

def _fetch_transformer_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
) -> list[GeoJSONFeature]:
    """Query transformer Point features with dynamic ADMD loading."""

    stmt = (
        select(
            Transformer.id,
            Transformer.code,
            Pole.code.label("pole_code"),
            Feeder.code.label("feeder_code"),
            Transformer.rated_kva,
            Transformer.primary_voltage_v,
            Transformer.secondary_voltage_v,
            Transformer.status,
            Transformer.is_draft,
            Transformer.draft_id,
            func.ST_AsGeoJSON(Transformer.geom).label("geojson"),
        )
        .join(
            Pole,
            Transformer.pole_id == Pole.id,
        )
        .join(
            Feeder,
            Transformer.feeder_id == Feeder.id,
        )
        .where(
            _draft_condition(Transformer, draft_id),
            _draft_condition(Pole, draft_id),
            _draft_condition(Feeder, draft_id),
            feeder_in_area(current_user, Transformer.feeder_id),
        )
        .order_by(Transformer.code)
    )

    if envelope is not None:
        stmt = stmt.where(
            Transformer.geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    if not rows:
        return []

    # M3 computes loading dynamically for all relevant transformers.
    loading_map = get_transformer_loading_map(
        db,
        draft_id=draft_id,
    )

    features: list[GeoJSONFeature] = []

    for row in rows:
        properties = {
            "asset_type": "TRANSFORMER",
            "code": row["code"],
            "pole_code": row["pole_code"],
            "feeder_code": row["feeder_code"],
            "rated_kva": row["rated_kva"],
            "primary_voltage_v": row["primary_voltage_v"],
            "secondary_voltage_v": row["secondary_voltage_v"],
            "status": row["status"],
            "is_draft": row["is_draft"],
            "draft_id": (
                str(row["draft_id"])
                if row["draft_id"]
                else None
            ),
        }

        loading = loading_map.get(row["id"])

        if loading is not None:
            properties.update(
                loading.to_gis_layer_fields()
            )

        features.append(
            GeoJSONFeature(
                id=row["id"],
                geometry=_parse_point(row["geojson"]),
                properties=properties,
            )
        )

    return features


# ---------------------------------------------------------------------
# CONDUCTOR
# ---------------------------------------------------------------------

def _fetch_conductor_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
    voltage: Optional[VoltageFilter],
) -> list[GeoJSONFeature]:
    """Query conductor LineString features with voltage filtering."""

    start_pole = aliased(Pole)
    end_pole = aliased(Pole)

    stmt = (
        select(
            Conductor.id,
            Conductor.code,
            Feeder.code.label("feeder_code"),
            Conductor.start_pole_id,
            Conductor.end_pole_id,
            start_pole.code.label("start_pole_code"),
            end_pole.code.label("end_pole_code"),
            Conductor.voltage_level,
            Conductor.conductor_type,
            Conductor.length_meters,
            Conductor.is_draft,
            Conductor.draft_id,
            func.ST_AsGeoJSON(Conductor.geom).label("geojson"),
        )
        .join(
            Feeder,
            Conductor.feeder_id == Feeder.id,
        )
        .join(
            start_pole,
            Conductor.start_pole_id == start_pole.id,
        )
        .join(
            end_pole,
            Conductor.end_pole_id == end_pole.id,
        )
        .where(
            _draft_condition(Conductor, draft_id),
            _draft_condition(Feeder, draft_id),
            _draft_condition(start_pole, draft_id),
            _draft_condition(end_pole, draft_id),
            feeder_in_area(current_user, Conductor.feeder_id),
        )
        .order_by(Conductor.code)
    )

    if voltage is not None:
        stmt = stmt.where(
            Conductor.voltage_level == voltage
        )

    if envelope is not None:
        stmt = stmt.where(
            Conductor.geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    return [
        GeoJSONFeature(
            id=row["id"],
            geometry=_parse_linestring(row["geojson"]),
            properties={
                "asset_type": "CONDUCTOR",
                "code": row["code"],
                "feeder_code": row["feeder_code"],
                "start_pole_id": str(row["start_pole_id"]),
                "end_pole_id": str(row["end_pole_id"]),
                "start_pole_code": row["start_pole_code"],
                "end_pole_code": row["end_pole_code"],
                "voltage_level": row["voltage_level"],
                "conductor_type": row["conductor_type"],
                "length_meters": round(
                    float(row["length_meters"]),
                    1,
                ),
                "is_draft": row["is_draft"],
                "draft_id": (
                    str(row["draft_id"])
                    if row["draft_id"]
                    else None
                ),
            },
        )
        for row in rows
    ]


# ---------------------------------------------------------------------
# SWITCH
# ---------------------------------------------------------------------

def _fetch_switch_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
) -> list[GeoJSONFeature]:
    """Query switch Point features, falling back to pole geometry."""

    effective_geom = func.coalesce(
        Switch.geom,
        Pole.geom,
    )

    stmt = (
        select(
            Switch.id,
            Switch.code,
            Pole.code.label("pole_code"),
            Switch.switch_type,
            Switch.rated_current_amps,
            Switch.normal_state,
            Switch.current_state,
            Switch.is_draft,
            Switch.draft_id,
            func.ST_AsGeoJSON(effective_geom).label("geojson"),
        )
        .join(
            Pole,
            Switch.pole_id == Pole.id,
        )
        .where(
            _draft_condition(Switch, draft_id),
            _draft_condition(Pole, draft_id),
            feeder_in_area(current_user, Pole.feeder_id),
        )
        .order_by(Switch.code)
    )

    if envelope is not None:
        stmt = stmt.where(
            effective_geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    return [
        GeoJSONFeature(
            id=row["id"],
            geometry=_parse_point(row["geojson"]),
            properties={
                "asset_type": "SWITCH",
                "code": row["code"],
                "pole_code": row["pole_code"],
                "switch_type": row["switch_type"],
                "rated_current_amps": row["rated_current_amps"],
                "normal_state": row["normal_state"],
                "current_state": row["current_state"],
                "is_draft": row["is_draft"],
                "draft_id": (
                    str(row["draft_id"])
                    if row["draft_id"]
                    else None
                ),
            },
        )
        for row in rows
    ]


# ---------------------------------------------------------------------
# METER
# ---------------------------------------------------------------------

def _fetch_meter_features(
    db: Session,
    current_user: CurrentUser,
    draft_id: Optional[uuid.UUID],
    envelope: Any,
) -> list[GeoJSONFeature]:
    """Query meter Point features, omitting null geometry."""

    stmt = (
        select(
            Meter.id,
            Meter.meter_no,
            Meter.account_no,
            Meter.customer_name,
            Meter.transformer_id,
            Transformer.code.label("transformer_code"),
            Meter.tariff_category,
            Meter.priority_level,
            Meter.contract_demand_kva,
            Meter.is_critical,
            Meter.is_energized,
            Meter.is_draft,
            Meter.draft_id,
            func.ST_AsGeoJSON(Meter.geom).label("geojson"),
        )
        .join(
            Transformer,
            Meter.transformer_id == Transformer.id,
        )
        .where(
            _draft_condition(Meter, draft_id),
            _draft_condition(Transformer, draft_id),
            feeder_in_area(current_user, Transformer.feeder_id),
            Meter.geom.is_not(None),
        )
        .order_by(Meter.meter_no)
    )

    if envelope is not None:
        stmt = stmt.where(
            Meter.geom.op("&&")(envelope)
        )

    rows = db.execute(stmt).mappings().all()

    return [
        GeoJSONFeature(
            id=row["id"],
            geometry=_parse_point(row["geojson"]),
            properties={
                "asset_type": "METER",
                "code": row["meter_no"],
                "meter_no": row["meter_no"],
                "account_no": row["account_no"],
                "customer_name": row["customer_name"],
                "transformer_id": str(row["transformer_id"]),
                "transformer_code": row["transformer_code"],
                "tariff_category": row["tariff_category"],
                "priority_level": row["priority_level"],
                "contract_demand_kva": row["contract_demand_kva"],
                "is_critical": row["is_critical"],
                "is_energized": row["is_energized"],
                "is_draft": row["is_draft"],
                "draft_id": (
                    str(row["draft_id"])
                    if row["draft_id"]
                    else None
                ),
            },
        )
        for row in rows
    ]


# ---------------------------------------------------------------------
# MAIN GIS SERVICE
# ---------------------------------------------------------------------

def get_gis_layers(
    db: Session,
    current_user: CurrentUser,
    *,
    bbox: Optional[str] = None,
    voltage: Optional[VoltageFilter] = None,
    draft_id: Optional[str] = None,
) -> GeoJSONFeatureCollection:
    """Return all seven GIS network asset layers."""

    if (
        voltage is not None
        and voltage not in _VALID_VOLTAGE_FILTERS
    ):
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "voltage must be one of '33kV', '11kV', or '400V_LV'.",
        )

    resolved_draft_id = resolve_draft_id(
        db,
        draft_id,
        current_user,
    )

    bbox_coords = parse_bbox(bbox)
    envelope = _make_envelope(bbox_coords)

    features: list[GeoJSONFeature] = []

    features.extend(
        _fetch_substation_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
        )
    )

    features.extend(
        _fetch_feeder_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
        )
    )

    features.extend(
        _fetch_pole_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
        )
    )

    features.extend(
        _fetch_transformer_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
        )
    )

    features.extend(
        _fetch_conductor_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
            voltage,
        )
    )

    features.extend(
        _fetch_switch_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
        )
    )

    features.extend(
        _fetch_meter_features(
            db,
            current_user,
            resolved_draft_id,
            envelope,
        )
    )

    metadata = GISLayerMetadata(
        feature_count=len(features),
        bbox_applied=envelope is not None,
        voltage_filter=voltage,
        draft_id=resolved_draft_id,
        generated_at=datetime.now(timezone.utc),
    )

    return GeoJSONFeatureCollection(
        features=features,
        metadata=metadata,
    )

def get_gis_asset_detail(
    db: Session,
    current_user: CurrentUser,
    asset_id: str,
) -> dict[str, Any]:
    """Return detailed information for a network asset by UUID or code."""

    asset_models = (
        ("SUBSTATION", Substation, Substation.code),
        ("FEEDER", Feeder, Feeder.code),
        ("POLE", Pole, Pole.code),
        ("CONDUCTOR", Conductor, Conductor.code),
        ("SWITCH", Switch, Switch.code),
        ("TRANSFORMER", Transformer, Transformer.code),
        ("METER", Meter, Meter.meter_no),
    )

    # Filter that ties each asset type to the user's operational area.
    area_filters = {
        "SUBSTATION": substation_in_area(current_user),
        "FEEDER": feeder_in_area(current_user, Feeder.id),
        "POLE": feeder_in_area(current_user, Pole.feeder_id),
        "CONDUCTOR": feeder_in_area(current_user, Conductor.feeder_id),
        "SWITCH": Switch.pole_id.in_(
            select(Pole.id).where(feeder_in_area(current_user, Pole.feeder_id))
        ),
        "TRANSFORMER": feeder_in_area(current_user, Transformer.feeder_id),
        "METER": Meter.transformer_id.in_(
            select(Transformer.id).where(
                feeder_in_area(current_user, Transformer.feeder_id)
            )
        ),
    }

    parsed_uuid = None
    try:
        parsed_uuid = uuid.UUID(asset_id)
    except (ValueError, AttributeError):
        pass

    for asset_type, model, code_column in asset_models:
        conditions = [
            code_column == asset_id,
        ]

        if parsed_uuid is not None:
            conditions.append(model.id == parsed_uuid)

        asset = db.execute(
            select(model).where(
                or_(*conditions),
                area_filters[asset_type],
            )
        ).scalars().first()

        if asset is None:
            continue

        if asset.is_draft and current_user.role == "FIELD_SURVEYOR":
            raise ApiError(
                404,
                "ENTITY_NOT_FOUND",
                "The requested asset was not found.",
            )

        if asset.is_draft:
            draft_id = asset.draft_id
            if draft_id is None:
                raise ApiError(
                    404,
                    "ENTITY_NOT_FOUND",
                    "The requested asset was not found.",
                )

        geometry_result = db.execute(
            select(func.ST_AsGeoJSON(model.geom)).where(
                model.id == asset.id
            )
        ).scalar_one_or_none()

        geometry = (
            json.loads(geometry_result)
            if geometry_result
            else None
        )

        coordinates = (
            tuple(geometry["coordinates"])
            if geometry and geometry["type"] == "Point"
            else None
        )

        properties = {
            column.name: getattr(asset, column.name)
            for column in model.__table__.columns
            if column.name not in {
                "geom",
                "id",
                "is_draft",
                "draft_id",
                "operational_area_id",
            }
        }

        telemetry: dict[str, Any] = {}
        specifications: dict[str, Any] = {}
        loading = None
        warnings: dict[str, Any] = {}

        if asset_type == "TRANSFORMER":
            telemetry = {
                "phase_a_amps": asset.phase_a_amps,
                "phase_b_amps": asset.phase_b_amps,
                "phase_c_amps": asset.phase_c_amps,
                "oil_temp_celsius": asset.oil_temp_celsius,
                "power_factor": asset.power_factor,
                "last_updated": asset.telemetry_updated_at,
            }

            currents = [
                asset.phase_a_amps or 0,
                asset.phase_b_amps or 0,
                asset.phase_c_amps or 0,
            ]
            average_current = sum(currents) / 3

            unbalance_pct = (
                max(abs(value - average_current) for value in currents)
                / average_current
                * 100
                if average_current > 0
                else 0.0
            )

            telemetry["unbalance_pct"] = round(unbalance_pct, 1)

            specifications = {
                "manufacturer": asset.manufacturer,
                "year_installed": asset.year_installed,
                "rated_kva": asset.rated_kva,
                "primary_voltage_v": asset.primary_voltage_v,
                "secondary_voltage_v": asset.secondary_voltage_v,
                "status": asset.status,
            }

            loading_map = get_transformer_loading_map(db)
            transformer_loading = loading_map.get(asset.id)

            if transformer_loading:
                loading = transformer_loading.to_gis_detail_dict()

            threshold = db.execute(
                text(
                    """
                    SELECT threshold_value
                    FROM electrical_rules
                    WHERE parameter_key = :parameter_key
                      AND is_active = TRUE
                    """
                ),
                {"parameter_key": "max_phase_unbalance_pct"},
            ).scalar_one_or_none()

            warnings["max_phase_unbalance_pct"] = threshold

            if threshold is not None and unbalance_pct > threshold:
                warnings["phase_unbalance"] = (
                    "WARNING"
                )

        return {
            "asset_id": str(asset.id),
            "type": asset_type,
            "coordinates": coordinates,
            "properties": properties,
            "telemetry": telemetry,
            "specifications": specifications,
            "loading": loading,
            "warnings": warnings,
        }

    raise ApiError(
        404,
        "ENTITY_NOT_FOUND",
        f"GIS asset '{asset_id}' was not found.",
    )
