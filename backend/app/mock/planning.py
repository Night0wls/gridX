from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Optional, Dict, Any
import uuid

router = APIRouter(prefix="/planning", tags=["Planning & Simulation Sandbox"])


class DraftElement(BaseModel):
    element_type: str  # POLE, CONDUCTOR, TRANSFORMER, METER
    code: str
    coordinates: List[float]
    properties: Optional[Dict[str, Any]] = None


class CreateDraftRequest(BaseModel):
    draft_name: str
    description: Optional[str] = ""
    author: str = "Sasmi (Area Planning Officer)"
    staged_elements: List[DraftElement] = []


MOCK_DRAFTS = [
    {
        "id": "draft-104",
        "draft_name": "Katubedda Scheme Extension — Scheme #4",
        "description": "Proposed 3-pole LV ABC extension to electrify 12 new residential units at Katubedda North.",
        "author": "Sasmi (Area Planning Officer)",
        "created_at": "2026-10-21T10:30:00Z",
        "status": "STAGED_DRAFT",
        "staged_counts": {
            "poles": 3,
            "conductors": 3,
            "transformers": 0,
            "meters": 12
        },
        "feasibility": {
            "voltage_drop_pct": 3.82,  # Statutory standard < 6.0%
            "voltage_drop_status": "COMPLIANT",
            "transformer_headroom_remaining_kva": 48.2,
            "span_distance_check": "PASS (All spans <= 42.0m)",
            "admd_added_load_kva": 24.0
        }
    }
]


@router.get("/drafts")
def list_drafts():
    return MOCK_DRAFTS


@router.post("/drafts")
def create_draft(payload: CreateDraftRequest):
    draft_id = f"draft-{uuid.uuid4().hex[:6]}"
    new_draft = {
        "id": draft_id,
        "draft_name": payload.draft_name,
        "description": payload.description,
        "author": payload.author,
        "created_at": "2026-10-21T17:20:00Z",
        "status": "STAGED_DRAFT",
        "staged_counts": {
            "poles": sum(1 for e in payload.staged_elements if e.element_type == "POLE"),
            "conductors": sum(1 for e in payload.staged_elements if e.element_type == "CONDUCTOR"),
            "transformers": sum(1 for e in payload.staged_elements if e.element_type == "TRANSFORMER"),
            "meters": sum(1 for e in payload.staged_elements if e.element_type == "METER"),
        },
        "feasibility": {
            "voltage_drop_pct": 4.15,
            "voltage_drop_status": "COMPLIANT",
            "transformer_headroom_remaining_kva": 42.5,
            "span_distance_check": "PASS (Span 38.5m <= 45.0m)",
            "admd_added_load_kva": 18.0
        }
    }
    MOCK_DRAFTS.append(new_draft)
    return new_draft


@router.post("/drafts/{draft_id}/promote")
def promote_draft(draft_id: str, approved_by: str = "Chief Electrical Engineer"):
    for d in MOCK_DRAFTS:
        if d["id"] == draft_id:
            d["status"] = "PROMOTED_LIVE"
            d["approved_by"] = approved_by
            d["promoted_at"] = "2026-10-21T17:25:00Z"
            return {
                "message": f"Draft {draft_id} successfully promoted to Live Production (is_draft=False)",
                "promoted_elements_count": sum(d["staged_counts"].values()),
                "status": "PROMOTED_LIVE",
                "certified_by": approved_by
            }
    raise HTTPException(status_code=404, detail=f"Draft {draft_id} not found")
