from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Optional

router = APIRouter(prefix="/rules", tags=["Electrical Rule Engine"])


class ElectricalRule(BaseModel):
    id: str
    rule_code: str
    rule_name: str
    description: str
    parameter_key: str
    threshold_value: float
    unit: str
    severity: str  # BLOCK_ERROR | WARNING_NOTICE
    is_active: bool


class RuleUpdateRequest(BaseModel):
    threshold_value: Optional[float] = None
    severity: Optional[str] = None
    is_active: Optional[bool] = None


MOCK_RULES = [
    {
        "id": "r-001",
        "rule_code": "R-MAX-SPAN-45M",
        "rule_name": "Maximum Conductor Span Length",
        "description": "Rejects conductor spans exceeding statutory tensile load limits between low-voltage / 11kV spun concrete poles.",
        "parameter_key": "max_span_distance_meters",
        "threshold_value": 45.0,
        "unit": "meters",
        "severity": "BLOCK_ERROR",
        "is_active": True
    },
    {
        "id": "r-002",
        "rule_code": "R-VOLT-MATCH",
        "rule_name": "Voltage Step Matching Enforcement",
        "description": "Prohibits illegal cross-voltage connections (e.g., 33kV directly to 400V) without a transformer intermediary.",
        "parameter_key": "allow_cross_voltage_step",
        "threshold_value": 0.0,
        "unit": "boolean_flag",
        "severity": "BLOCK_ERROR",
        "is_active": True
    },
    {
        "id": "r-003",
        "rule_code": "R-TRANS-HEADROOM-80",
        "rule_name": "Transformer Thermal Headroom Ceiling",
        "description": "Flags warning notice when dynamic ADMD 0.4 aggregated loading exceeds 80% of rated nameplate kVA.",
        "parameter_key": "transformer_headroom_pct",
        "threshold_value": 80.0,
        "unit": "%",
        "severity": "WARNING_NOTICE",
        "is_active": True
    },
    {
        "id": "r-004",
        "rule_code": "R-PHASE-UNBALANCE-15",
        "rule_name": "Three-Phase Current Unbalance Limit",
        "description": "Alerts operations engineers when phase current unbalance percentage between Phase A, B, and C exceeds standard threshold.",
        "parameter_key": "max_phase_unbalance_pct",
        "threshold_value": 15.0,
        "unit": "%",
        "severity": "WARNING_NOTICE",
        "is_active": True
    }
]


@router.get("", response_model=List[ElectricalRule])
def list_rules():
    return MOCK_RULES


@router.get("/{rule_id}", response_model=ElectricalRule)
def get_rule(rule_id: str):
    for r in MOCK_RULES:
        if r["id"] == rule_id or r["rule_code"] == rule_id:
            return r
    raise HTTPException(status_code=404, detail=f"Rule {rule_id} not found")


@router.put("/{rule_id}", response_model=ElectricalRule)
def update_rule(rule_id: str, payload: RuleUpdateRequest):
    for r in MOCK_RULES:
        if r["id"] == rule_id or r["rule_code"] == rule_id:
            if payload.threshold_value is not None:
                r["threshold_value"] = payload.threshold_value
            if payload.severity is not None:
                r["severity"] = payload.severity
            if payload.is_active is not None:
                r["is_active"] = payload.is_active
            return r
    raise HTTPException(status_code=404, detail=f"Rule {rule_id} not found")
