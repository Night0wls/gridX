from fastapi import APIRouter
from pydantic import BaseModel
from typing import List, Optional, Dict, Any

router = APIRouter(prefix="/analytics", tags=["Network Analytics & Outage Engine"])


class OutageTraceRequest(BaseModel):
    fault_origin_id: str = "ABS-03"  # can be switch code or pole code
    fault_type: str = "MANUAL_ISOLATION"  # MANUAL_ISOLATION, FAULT_TRIP, CONDUCTOR_SNAPPED


@router.post("/outage-trace")
def run_outage_trace(payload: OutageTraceRequest):
    # Simulates recursive SQL CTE traversal with open-switch pruning
    # Origin is ABS-03 at Pole P-103
    # Downstream poles: P-103, P-104, P-105
    # Downstream transformer: DT-0482 (on P-104)
    # Downstream customer meters: MTR-901, MTR-902, MTR-903
    affected_meters = [
        {
            "meter_no": "MTR-901",
            "account_no": "ACC-1001",
            "customer_name": "Rawatawatta Water Pumping Station",
            "priority_level": "HIGH_PRIORITY_WATER_PUMP",
            "is_critical": True,
            "contract_demand_kva": 80.0,
            "connected_transformer": "DT-0482",
            "coordinates": [79.9009, 6.7979]
        },
        {
            "meter_no": "MTR-902",
            "account_no": "ACC-1002",
            "customer_name": "Katubedda Medical Clinic",
            "priority_level": "HIGH_PRIORITY_HOSPITAL",
            "is_critical": True,
            "contract_demand_kva": 45.0,
            "connected_transformer": "DT-0482",
            "coordinates": [79.9008, 6.7976]
        },
        {
            "meter_no": "MTR-903",
            "account_no": "ACC-1003",
            "customer_name": "Perera Domestic",
            "priority_level": "STANDARD",
            "is_critical": False,
            "contract_demand_kva": 5.0,
            "connected_transformer": "DT-0482",
            "coordinates": [79.9011, 6.7983]
        }
    ]

    total_contract_kva = sum(m["contract_demand_kva"] for m in affected_meters)
    # Dynamic ADMD diversity load = sum(demand * 0.4)
    admd_load_kva = total_contract_kva * 0.4

    return {
        "status": "SUCCESS",
        "fault_origin": payload.fault_origin_id,
        "fault_type": payload.fault_type,
        "isolated_switches": ["ABS-03"],
        "downstream_poles": ["P-103", "P-104", "P-105"],
        "downstream_conductors": ["SPAN-103-104", "SPAN-104-105"],
        "isolated_transformers": ["DT-0482"],
        "total_affected_customers": len(affected_meters),
        "critical_facilities_count": 2,
        "aggregate_contract_demand_kva": total_contract_kva,
        "admd_interrupted_load_kva": round(admd_load_kva, 2),
        "estimated_unserved_energy_kwh_per_hour": round(admd_load_kva * 0.9, 1),
        "affected_meters": affected_meters,
        "isolation_polygon": [
            [79.9003, 6.7973],
            [79.9013, 6.7973],
            [79.9013, 6.7985],
            [79.9003, 6.7985],
            [79.9003, 6.7973]
        ]
    }


@router.get("/transformers/overload")
def get_transformers_overload():
    # Demonstrates Rule 5: Dynamic ADMD Loading (contract_demand * 0.4)
    return {
        "transformers": [
            {
                "code": "DT-0482",
                "pole_code": "P-104",
                "rated_kva": 160.0,
                "connected_customers": 3,
                "total_contract_kva": 130.0,
                "dynamic_admd_load_kva": 52.0,  # 130 * 0.4
                "utilization_pct": 32.5,
                "oil_temperature_celsius": 54.2,
                "status": "NORMAL",
                "thermal_headroom_kva": 108.0,
                "critical_loads": ["Rawatawatta Water Pumping", "Katubedda Medical Clinic"]
            },
            {
                "code": "DT-0119",
                "pole_code": "P-088",
                "rated_kva": 100.0,
                "connected_customers": 42,
                "total_contract_kva": 265.0,
                "dynamic_admd_load_kva": 106.0,  # 265 * 0.4 = 106 kVA > 100 kVA
                "utilization_pct": 106.0,
                "oil_temperature_celsius": 78.6,
                "status": "WARNING_OVERLOAD",
                "thermal_headroom_kva": -6.0,
                "critical_loads": []
            }
        ],
        "summary": {
            "total_monitored": 2,
            "normal_count": 1,
            "overloaded_count": 1,
            "timestamp": "2026-10-21T17:15:00Z"
        }
    }
