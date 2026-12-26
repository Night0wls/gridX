
from math import isfinite
from typing import Any, Literal, Optional

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)


# ============================================================
# ELEMENT ENUM TYPES
# ============================================================

ElementType = Literal[
    "POLE",
    "CONDUCTOR",
    "TRANSFORMER",
    "SWITCH",
    "METER",
]

VoltageLevel = Literal[
    "33kV",
    "11kV",
    "400V_LV",
]


# ============================================================
# CANONICAL ENUM VALUES
# ============================================================

PROPERTY_ENUM_VALUES: dict[str, set[str]] = {
    "voltage_level": {
        "33kV",
        "11kV",
        "400V_LV",
    },
    "conductor_type": {
        "ABC_70MM",
        "ABC_50MM",
        "BARE_ALL_ALUMINIUM",
        "COPPER",
    },
    "pole_type": {
        "SPUN_CONCRETE",
        "WOODEN",
        "TUBULAR_STEEL",
        "LATTICE",
    },
    "status": {
        "GOOD",
        "DAMAGED",
        "NEEDS_REPLACEMENT",
    },
    "switch_type": {
        "AIR_BREAK_SWITCH",
        "DDLO_FUSE",
        "AUTO_RECLOSER",
        "LOAD_BREAK_SWITCH",
    },
    "normal_state": {
        "OPEN",
        "CLOSED",
    },
    "current_state": {"OPEN", "CLOSED"},
    "tariff_category": {
        "DOMESTIC",
        "COMMERCIAL",
        "INDUSTRIAL",
        "RELIGIOUS",
    },
    "priority_level": {
        "STANDARD",
        "HIGH_PRIORITY_HOSPITAL",
        "HIGH_PRIORITY_WATER_PUMP",
    },
}

# Keep validating legacy keys sent by existing planning clients.
PROPERTY_ENUM_VALUES["pole_status"] = PROPERTY_ENUM_VALUES["status"]
PROPERTY_ENUM_VALUES["switch_state"] = PROPERTY_ENUM_VALUES["normal_state"]


# ============================================================
# REQUIRED ELEMENT PROPERTIES
# ============================================================

ELEMENT_REQUIRED_PROPERTIES: dict[str, tuple[str, ...]] = {
    "POLE": (
        "feeder_code",
    ),
    "CONDUCTOR": (
        "start_pole_code",
        "end_pole_code",
        "voltage_level",
        "conductor_type",
    ),
    "TRANSFORMER": (
        "pole_code",
        "rated_kva",
    ),
    "SWITCH": (
        "pole_code",
        "switch_type",
    ),
    "METER": (
        "transformer_code",
        "customer_name",
        "account_no",
        "contract_demand_kva",
    ),
}

ELEMENT_REQUIRED_GEOMETRY_TYPE: dict[str, str] = {
    "POLE": "Point",
    "CONDUCTOR": "LineString",
    "TRANSFORMER": "Point",
    "SWITCH": "Point",
    "METER": "Point",
}

ELEMENT_GEOMETRY_REQUIRED: dict[str, bool] = {
    "POLE": True,
    "CONDUCTOR": False,
    "TRANSFORMER": False,
    "SWITCH": False,
    "METER": True,
}


# ============================================================
# GEOJSON GEOMETRY
# ============================================================

class GeoJsonGeometry(BaseModel):
    type: Literal["Point", "LineString"]
    coordinates: Any

    @model_validator(mode="after")
    def validate_coordinates(self) -> "GeoJsonGeometry":

        def validate_position(position: Any) -> None:
            if not isinstance(position, (list, tuple)) or len(position) < 2:
                raise ValueError(
                    "A coordinate position must contain longitude and latitude."
                )

            longitude, latitude = position[0], position[1]

            if (
                isinstance(longitude, bool)
                or isinstance(latitude, bool)
                or not isinstance(longitude, (int, float))
                or not isinstance(latitude, (int, float))
            ):
                raise ValueError(
                    "Coordinates must contain numeric values."
                )

            if not (-180 <= longitude <= 180):
                raise ValueError(
                    "Longitude must be between -180 and 180."
                )

            if not (-90 <= latitude <= 90):
                raise ValueError(
                    "Latitude must be between -90 and 90."
                )

        if self.type == "Point":
            validate_position(self.coordinates)

        elif self.type == "LineString":
            if not isinstance(self.coordinates, (list, tuple)):
                raise ValueError(
                    "LineString coordinates must be a list."
                )

            if len(self.coordinates) < 2:
                raise ValueError(
                    "A LineString must contain at least two positions."
                )

            for position in self.coordinates:
                validate_position(position)

        return self


# ============================================================
# STAGED ELEMENT
# ============================================================

MAX_PLANNING_KVA = 5_000
KVA_PROPERTIES = ("rated_kva", "contract_demand_kva")
OPTIONAL_MEASUREMENTS = ("height_meters", "rated_current_amps")


class StagedElement(BaseModel):
    model_config = ConfigDict(extra="forbid")

    element_type: ElementType
    code: str = Field(..., min_length=1, max_length=50)

    geometry: Optional[GeoJsonGeometry] = None

    properties: dict[str, Any] = Field(default_factory=dict)

    @field_validator("code")
    @classmethod
    def validate_code(cls, value: str) -> str:
        cleaned = value.strip()

        if not cleaned:
            raise ValueError("Element code cannot be blank.")

        return cleaned

    @field_validator("properties")
    @classmethod
    def validate_measurements(cls, properties: dict[str, Any]) -> dict[str, Any]:
        for name in (*KVA_PROPERTIES, *OPTIONAL_MEASUREMENTS):
            if name not in properties:
                continue  # The element contract checks required fields.
            value = properties[name]
            if value is None and name in OPTIONAL_MEASUREMENTS:
                continue  # The editor sends null for unset optional measurements.
            try:
                valid = type(value) in (int, float) and isfinite(value) and value > 0
            except OverflowError:
                valid = False

            limit = MAX_PLANNING_KVA if name in KVA_PROPERTIES else None
            if valid and (limit is None or value <= limit):
                continue

            message = f"{name} must be a finite number greater than zero"
            if limit is not None:
                message += f" and at most {limit} kVA"
            # The shared JSON error handler cannot serialize a raw NaN or infinity.
            raise ValidationError.from_exception_data(cls.__name__, [{
                "type": "value_error", "loc": (name,), "input": None,
                "ctx": {"error": ValueError(message)},
            }])
        return properties

    @model_validator(mode="after")
    def validate_element_contract(self) -> "StagedElement":

        max_code_length = (
            50 if self.element_type == "CONDUCTOR" else 30
        )

        if len(self.code) > max_code_length:
            raise ValueError(
                f"{self.element_type} code cannot exceed "
                f"{max_code_length} characters."
            )

        expected_geom_type = ELEMENT_REQUIRED_GEOMETRY_TYPE[
            self.element_type
        ]

        geometry_required = ELEMENT_GEOMETRY_REQUIRED[
            self.element_type
        ]

        if self.geometry is None:
            if geometry_required:
                raise ValueError(
                    f"Geometry is required for {self.element_type} "
                    f"({expected_geom_type})."
                )

        elif self.geometry.type != expected_geom_type:
            raise ValueError(
                f"Expected geometry type '{expected_geom_type}' "
                f"for {self.element_type}, "
                f"got '{self.geometry.type}'."
            )

        required_properties = ELEMENT_REQUIRED_PROPERTIES[
            self.element_type
        ]

        missing_properties = []

        for property_name in required_properties:
            value = self.properties.get(property_name)

            if value is None:
                missing_properties.append(property_name)

            elif isinstance(value, str) and not value.strip():
                missing_properties.append(property_name)

        if missing_properties:
            raise ValueError(
                f"Missing required properties for {self.element_type}: "
                f"{', '.join(missing_properties)}."
            )

        return self

    @model_validator(mode="after")
    def validate_property_enums(self) -> "StagedElement":

        for property_name, allowed_values in PROPERTY_ENUM_VALUES.items():
            value = self.properties.get(property_name)

            if value is None:
                continue

            if (
                not isinstance(value, str)
                or value not in allowed_values
            ):
                raise ValueError(
                    f"Invalid value '{value}' for '{property_name}'. "
                    f"Allowed values: "
                    f"{', '.join(sorted(allowed_values))}."
                )

        return self


# ============================================================
# CREATE DRAFT REQUEST
# ============================================================

class CreateDraftRequest(BaseModel):
    draft_name: str = Field(
        ...,
        min_length=1,
        max_length=150,
    )

    description: Optional[str] = Field(
        default=None,
        max_length=1000,
    )

    staged_elements: list[StagedElement] = Field(
        default_factory=list,
    )

    @field_validator("draft_name")
    @classmethod
    def validate_draft_name(cls, value: str) -> str:
        cleaned = value.strip()

        if not cleaned:
            raise ValueError("draft_name cannot be blank.")

        return cleaned
