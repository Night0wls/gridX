
import pytest
from pydantic import ValidationError

from app.schemas.planning import StagedElement
from app.services.planning_service import (
    format_draft_code,
    generate_next_draft_code,
    validate_element_required_properties,
    order_staged_elements,
)


def test_format_draft_code():
    assert format_draft_code(1) == "DRF-0001"
    assert format_draft_code(25) == "DRF-0025"


def test_format_draft_code_invalid_number():
    with pytest.raises(ValueError):
        format_draft_code(0)


def test_generate_next_draft_code():
    existing_codes = [
        "DRF-0001",
        "DRF-0002",
        "DRF-0005",
    ]

    assert generate_next_draft_code(existing_codes) == "DRF-0006"


def test_generate_next_draft_code_empty():
    assert generate_next_draft_code([]) == "DRF-0001"


def test_valid_pole():
    pole = StagedElement(
        element_type="POLE",
        code="P001",
        geometry={
            "type": "Point",
            "coordinates": [79.86, 6.90],
        },
        properties={
            "feeder_code": "F001",
        },
    )

    assert pole.code == "P001"
    assert pole.element_type == "POLE"


def test_invalid_pole_missing_feeder_code():
    with pytest.raises(ValidationError):
        StagedElement(
            element_type="POLE",
            code="P001",
            geometry={
                "type": "Point",
                "coordinates": [79.86, 6.90],
            },
            properties={},
        )


def test_validate_element_required_properties():
    pole = StagedElement(
        element_type="POLE",
        code="P001",
        geometry={
            "type": "Point",
            "coordinates": [79.86, 6.90],
        },
        properties={
            "feeder_code": "F001",
        },
    )

    result = validate_element_required_properties(pole)

    assert result["feeder_code"] == "F001"


def test_order_staged_elements():
    geometry = {
        "type": "Point",
        "coordinates": [79.86, 6.90],
    }

    elements = [
        StagedElement(
            element_type="METER",
            code="M1",
            geometry=geometry,
            properties={
                "transformer_code": "T1",
                "customer_name": "John",
                "account_no": "A001",
                "contract_demand_kva": 5,
            },
        ),
        StagedElement(
            element_type="POLE",
            code="P1",
            geometry=geometry,
            properties={"feeder_code": "F1"},
        ),
        StagedElement(
            element_type="CONDUCTOR",
            code="C1",
            properties={
                "start_pole_code": "P1",
                "end_pole_code": "P2",
                "voltage_level": "11kV",
                "conductor_type": "ABC_70MM",
            },
        ),
        StagedElement(
            element_type="TRANSFORMER",
            code="T1",
            properties={
                "pole_code": "P1",
                "rated_kva": 100,
            },
        ),
        StagedElement(
            element_type="SWITCH",
            code="S1",
            properties={
                "pole_code": "P1",
                "switch_type": "AIR_BREAK_SWITCH",
            },
        ),
    ]

    ordered = order_staged_elements(elements)

    assert [element.element_type for element in ordered] == [
        "POLE",
        "TRANSFORMER",
        "SWITCH",
        "CONDUCTOR",
        "METER",
    ]
