"""Planning workspace payload validation."""

import pytest
from pydantic import ValidationError

from app.schemas.planning_workspace import BrowserDraftCreate, BrowserDraftUpdate


def test_workspace_normalizes_code_and_preserves_canvas():
    canvas = {"items": [{"id": "a"}, {"id": "b"}],
              "wires": [{"fromAssetId": "a", "toAssetId": "b"}]}
    draft = BrowserDraftCreate(draftCode=" test-01 ", **canvas)
    assert draft.draftCode == "TEST-01"
    assert BrowserDraftUpdate(**canvas).model_dump() == canvas


@pytest.mark.parametrize("code", ["", "A/B", "-BAD", "X" * 41])
def test_invalid_workspace_code(code):
    with pytest.raises(ValidationError):
        BrowserDraftCreate(draftCode=code, items=[], wires=[])


@pytest.mark.parametrize("key", ["author_id", "status", "staged_elements"])
def test_canvas_updates_reject_non_canvas_fields(key):
    with pytest.raises(ValidationError):
        BrowserDraftUpdate.model_validate({"items": [], "wires": [], key: "invalid"})
