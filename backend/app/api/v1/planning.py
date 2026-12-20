
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator


router = APIRouter(
    prefix="/planning",
    tags=["Planning & Simulation Sandbox"]
)


class DraftElement(BaseModel):
    element_type: str  # POLE, CONDUCTOR, TRANSFORMER, METER
    code: str
    coordinates: List[float]
    properties: Optional[Dict[str, Any]] = None


class CreateDraftRequest(BaseModel):
    draft_name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = Field(default="", max_length=1000)
    author: str = "Sasmi (Area Planning Officer)"
    staged_elements: List[DraftElement] = Field(default_factory=list)


class UpdateDraftRequest(BaseModel):
    draft_name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = Field(..., max_length=1000)
    staged_elements: List[DraftElement] = Field(...)

    @field_validator("draft_name")
    @classmethod
    def validate_draft_name(cls, value: str) -> str:
        cleaned = value.strip()

        if not cleaned:
            raise ValueError("Draft name cannot be blank.")

        return cleaned

MOCK_DRAFTS = [
    {
        "id": "draft-104",
        "draft_name": "Katubedda Scheme Extension — Scheme #4",
        "description": (
            "Proposed 3-pole LV ABC extension to electrify "
            "12 new residential units at Katubedda North."
        ),
        "author": "Sasmi (Area Planning Officer)",
        "created_at": "2026-10-21T10:30:00Z",
        "status": "STAGED_DRAFT",
        "staged_counts": {
            "poles": 3,
            "conductors": 3,
            "transformers": 0,
            "switches": 0,
            "meters": 12
        },
        "feasibility": {
            "voltage_drop_pct": 3.82,
            "voltage_drop_status": "COMPLIANT",
            "transformer_headroom_remaining_kva": 48.2,
            "span_distance_check": "PASS (All spans <= 42.0m)",
            "admd_added_load_kva": 24.0
        },
        "staged_elements": []
    }
]


def get_current_timestamp():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def find_draft_by_id(draft_id: str):
    """Find a draft using its ID.

    Returns:
        The matching draft dictionary if found.
        None if the draft does not exist.
    """

    for draft in MOCK_DRAFTS:
        if draft["id"] == draft_id:
            return draft

    return None


def calculate_staged_counts(elements: List[DraftElement]):
    """
    Calculate the number of each electrical element.
    """

    return {
        "poles": sum(1 for e in elements if e.element_type == "POLE"),
        "conductors": sum(
            1 for e in elements if e.element_type == "CONDUCTOR"
        ),
        "transformers": sum(
            1 for e in elements if e.element_type == "TRANSFORMER"
        ),
        "switches": sum(
            1 for e in elements if e.element_type == "SWITCH"
        ),
        "meters": sum(1 for e in elements if e.element_type == "METER")
    }


@router.get("/drafts")
def list_drafts():

    return MOCK_DRAFTS


@router.get("/drafts/{draft_id}")
def get_draft_by_id(draft_id: str):


    draft = find_draft_by_id(draft_id)

    if draft is None:
        raise HTTPException(
            status_code=404,
            detail=f"Draft {draft_id} not found"
        )

    return draft


@router.post("/drafts")
def create_draft(payload: CreateDraftRequest):

    draft_id = f"draft-{uuid.uuid4().hex[:6]}"

    current_time = get_current_timestamp()

    new_draft = {
        "id": draft_id,
        "draft_name": payload.draft_name,
        "description": payload.description,
        "author": payload.author,
        "created_at": current_time,
        "updated_at": current_time,
        "status": "STAGED_DRAFT",

        "staged_counts": calculate_staged_counts(
            payload.staged_elements
        ),

        "staged_elements": [
            element.model_dump()
            for element in payload.staged_elements
        ],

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

@router.put("/drafts/{draft_id}")
def update_draft(
    draft_id: str,
    updated_data: UpdateDraftRequest
):

    draft = find_draft_by_id(draft_id)

    if draft is None:
        raise HTTPException(
            status_code=404,
            detail=f"Draft {draft_id} not found"
        )

    if draft["status"] != "STAGED_DRAFT":
        raise HTTPException(
            status_code=409,
            detail="Only STAGED_DRAFT records can be updated."
        )

    
    draft["draft_name"] = updated_data.draft_name

    draft["description"] = updated_data.description

    draft["staged_elements"] = [
        element.model_dump()
        for element in updated_data.staged_elements
    ]

    draft["staged_counts"] = calculate_staged_counts(
        updated_data.staged_elements
    )

    draft["updated_at"] = get_current_timestamp()

    return draft


@router.post("/drafts/{draft_id}/promote")
def promote_draft(
    draft_id: str,
    approved_by: str = "Chief Electrical Engineer"
):

    
    draft = find_draft_by_id(draft_id)

    if draft is None:
        raise HTTPException(
            status_code=404,
            detail=f"Draft {draft_id} not found"
        )

    
    if draft["status"] != "STAGED_DRAFT":
        raise HTTPException(
            status_code=409,
            detail="Only STAGED_DRAFT records can be promoted."
        )

    
    draft["status"] = "PROMOTED_LIVE"
    draft["approved_by"] = approved_by
    draft["promoted_at"] = get_current_timestamp()

    return {
        "message": (
            f"Draft {draft_id} successfully promoted "
            "to Live Production (is_draft=False)"
        ),
        "promoted_elements_count": sum(
            draft["staged_counts"].values()
        ),
        "status": "PROMOTED_LIVE",
        "certified_by": approved_by
    }
