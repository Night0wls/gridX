from fastapi import APIRouter, Query, HTTPException
from typing import Optional, Dict, Any, List

router = APIRouter(tags=["Web GIS & Spatial Engine"])

# GeoJSON FeatureCollection for Katubedda Distribution Grid
KATUBEDDA_GRID_GEOJSON = {
    "type": "FeatureCollection",
    "features": [
        # Substation
        {
            "type": "Feature",
            "id": "sub-01",
            "geometry": {
                "type": "Point",
                "coordinates": [79.8997, 6.7969]
            },
            "properties": {
                "asset_type": "SUBSTATION",
                "code": "GSS-KATUBEDDA",
                "name": "Katubedda Grid Substation",
                "voltage_level": "33kV / 11kV",
                "capacity_mva": 63.0,
                "status": "ENERGIZED",
                "is_draft": False
            }
        },
        # Poles
        {
            "type": "Feature",
            "id": "pole-101",
            "geometry": {"type": "Point", "coordinates": [79.8998, 6.7970]},
            "properties": {
                "asset_type": "POLE",
                "code": "P-101",
                "pole_type": "SPUN_CONCRETE",
                "height_m": 11.0,
                "feeder_code": "11kV-F04",
                "status": "GOOD",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "pole-102",
            "geometry": {"type": "Point", "coordinates": [79.9001, 6.7972]},
            "properties": {
                "asset_type": "POLE",
                "code": "P-102",
                "pole_type": "SPUN_CONCRETE",
                "height_m": 10.0,
                "feeder_code": "11kV-F04",
                "status": "GOOD",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "pole-103",
            "geometry": {"type": "Point", "coordinates": [79.9004, 6.7975]},
            "properties": {
                "asset_type": "POLE",
                "code": "P-103",
                "pole_type": "SPUN_CONCRETE",
                "height_m": 10.0,
                "feeder_code": "11kV-F04",
                "status": "GOOD",
                "has_switch": True,
                "switch_code": "ABS-03",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "pole-104",
            "geometry": {"type": "Point", "coordinates": [79.9007, 6.7978]},
            "properties": {
                "asset_type": "POLE",
                "code": "P-104",
                "pole_type": "SPUN_CONCRETE",
                "height_m": 10.0,
                "feeder_code": "11kV-F04",
                "status": "GOOD",
                "has_transformer": True,
                "transformer_code": "DT-0482",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "pole-105",
            "geometry": {"type": "Point", "coordinates": [79.9010, 6.7981]},
            "properties": {
                "asset_type": "POLE",
                "code": "P-105",
                "pole_type": "SPUN_CONCRETE",
                "height_m": 10.0,
                "feeder_code": "11kV-F04",
                "status": "GOOD",
                "is_draft": False
            }
        },
        # Switch on Pole P-103
        {
            "type": "Feature",
            "id": "sw-01",
            "geometry": {"type": "Point", "coordinates": [79.9004, 6.7975]},
            "properties": {
                "asset_type": "SWITCH",
                "code": "ABS-03",
                "switch_type": "AIR_BREAK_SWITCH",
                "rated_current_amps": 400.0,
                "normal_state": "CLOSED",
                "current_state": "CLOSED",
                "pole_code": "P-103",
                "is_draft": False
            }
        },
        # Conductor Segments
        {
            "type": "Feature",
            "id": "cond-01",
            "geometry": {
                "type": "LineString",
                "coordinates": [[79.8998, 6.7970], [79.9001, 6.7972]]
            },
            "properties": {
                "asset_type": "CONDUCTOR",
                "code": "SPAN-101-102",
                "voltage_level": "11kV",
                "conductor_type": "ABC_70MM",
                "length_meters": 38.5,
                "feeder_code": "11kV-F04",
                "start_pole": "P-101",
                "end_pole": "P-102",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "cond-02",
            "geometry": {
                "type": "LineString",
                "coordinates": [[79.9001, 6.7972], [79.9004, 6.7975]]
            },
            "properties": {
                "asset_type": "CONDUCTOR",
                "code": "SPAN-102-103",
                "voltage_level": "11kV",
                "conductor_type": "ABC_70MM",
                "length_meters": 41.2,
                "feeder_code": "11kV-F04",
                "start_pole": "P-102",
                "end_pole": "P-103",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "cond-03",
            "geometry": {
                "type": "LineString",
                "coordinates": [[79.9004, 6.7975], [79.9007, 6.7978]]
            },
            "properties": {
                "asset_type": "CONDUCTOR",
                "code": "SPAN-103-104",
                "voltage_level": "11kV",
                "conductor_type": "ABC_70MM",
                "length_meters": 39.0,
                "feeder_code": "11kV-F04",
                "start_pole": "P-103",
                "end_pole": "P-104",
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "cond-04",
            "geometry": {
                "type": "LineString",
                "coordinates": [[79.9007, 6.7978], [79.9010, 6.7981]]
            },
            "properties": {
                "asset_type": "CONDUCTOR",
                "code": "SPAN-104-105",
                "voltage_level": "11kV",
                "conductor_type": "ABC_70MM",
                "length_meters": 40.1,
                "feeder_code": "11kV-F04",
                "start_pole": "P-104",
                "end_pole": "P-105",
                "is_draft": False
            }
        },
        # Transformer DT-0482
        {
            "type": "Feature",
            "id": "tx-01",
            "geometry": {"type": "Point", "coordinates": [79.9007, 6.7978]},
            "properties": {
                "asset_type": "TRANSFORMER",
                "code": "DT-0482",
                "rated_kva": 160.0,
                "current_load_kva": 52.0,
                "loading_pct": 32.5,
                "oil_temp_celsius": 54.2,
                "pole_code": "P-104",
                "primary_voltage": "11000V",
                "secondary_voltage": "415V",
                "status": "NORMAL",
                "is_draft": False
            }
        },
        # Customer Meters
        {
            "type": "Feature",
            "id": "mtr-01",
            "geometry": {"type": "Point", "coordinates": [79.9009, 6.7979]},
            "properties": {
                "asset_type": "METER",
                "meter_no": "MTR-901",
                "account_no": "ACC-1001",
                "customer_name": "Rawatawatta Water Pumping",
                "tariff_category": "INDUSTRIAL",
                "priority_level": "HIGH_PRIORITY_WATER_PUMP",
                "contract_demand_kva": 80.0,
                "is_critical": True,
                "transformer_code": "DT-0482",
                "is_energized": True,
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "mtr-02",
            "geometry": {"type": "Point", "coordinates": [79.9008, 6.7976]},
            "properties": {
                "asset_type": "METER",
                "meter_no": "MTR-902",
                "account_no": "ACC-1002",
                "customer_name": "Katubedda Medical Clinic",
                "tariff_category": "COMMERCIAL",
                "priority_level": "HIGH_PRIORITY_HOSPITAL",
                "contract_demand_kva": 45.0,
                "is_critical": True,
                "transformer_code": "DT-0482",
                "is_energized": True,
                "is_draft": False
            }
        },
        {
            "type": "Feature",
            "id": "mtr-03",
            "geometry": {"type": "Point", "coordinates": [79.9011, 6.7983]},
            "properties": {
                "asset_type": "METER",
                "meter_no": "MTR-903",
                "account_no": "ACC-1003",
                "customer_name": "Perera Domestic",
                "tariff_category": "DOMESTIC",
                "priority_level": "STANDARD",
                "contract_demand_kva": 5.0,
                "is_critical": False,
                "transformer_code": "DT-0482",
                "is_energized": True,
                "is_draft": False
            }
        }
    ]
}


@router.get("/gis/layers")
@router.get("/spatial/layers")
def get_spatial_layers(
    bbox: Optional[str] = Query(None, description="minX,minY,maxX,maxY bounding box"),
    voltage: Optional[str] = Query(None, description="Filter by voltage (33kV, 11kV, 400V)"),
    include_draft: bool = Query(False, description="Include staging draft elements")
):
    features = KATUBEDDA_GRID_GEOJSON["features"]
    if not include_draft:
        features = [f for f in features if not f["properties"].get("is_draft", False)]
    
    return {
        "type": "FeatureCollection",
        "features": features,
        "metadata": {
            "substation": "GSS-KATUBEDDA",
            "feeder": "11kV-F04",
            "total_assets": len(features),
            "bbox_filter_applied": bbox is not None
        }
    }


@router.get("/gis/assets/{asset_id}")
def get_asset_detail(asset_id: str):
    for f in KATUBEDDA_GRID_GEOJSON["features"]:
        if f["id"] == asset_id or f["properties"].get("code") == asset_id or f["properties"].get("meter_no") == asset_id:
            return {
                "asset_id": f["id"],
                "type": f["properties"].get("asset_type"),
                "coordinates": f["geometry"]["coordinates"],
                "properties": f["properties"],
                "telemetry": {
                    "phase_a_amps": 68.4,
                    "phase_b_amps": 71.2,
                    "phase_c_amps": 66.8,
                    "unbalance_pct": 3.4,
                    "oil_temp_celsius": 54.2,
                    "power_factor": 0.94,
                    "last_updated": "2026-10-21T17:15:00Z"
                },
                "specifications": {
                    "manufacturer": "Lanka Transformers Limited (LTL)",
                    "year_installed": 2021,
                    "standard": "BS 78-1 / CEB Standard",
                    "inspection_status": "CERTIFIED_GOOD"
                }
            }
    raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")
