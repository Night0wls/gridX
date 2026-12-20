
from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID
from pydantic import (BaseModel,ConfigDict,Field,field_validator,model_validator,)


ElementType = Literal["POLE", "CONDUCTOR", "TRANSFORMER", "SWITCH", "METER"]
DraftStatus = Literal["STAGED_DRAFT","PENDING_APPROVAL","PROMOTED_LIVE","REJECTED",]
RuleSeverity = Literal["BLOCK_ERROR", "WARNING_NOTICE"]
FeasibilityOverall = Literal["PASS", "WARNING", "BLOCKED"]
LoadStatus = Literal["NORMAL", "HIGH_LOAD", "OVERLOADED"]
VoltageLevel = Literal["33kV", "11kV", "400V_LV"]

#Requirements properties for each elements
ELEMENT_REQUIRED_PROPERTIES: dict[str, tuple[str, ...]] = {
    "POLE": ("feeder_code",),
    "CONDUCTOR": (
        "start_pole_code",
        "end_pole_code",
        "voltage_level",
        "conductor_type",
    ),
    "TRANSFORMER": ("pole_code", "rated_kva"),
    "SWITCH": ("pole_code", "switch_type"),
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
                raise ValueError("Coordinates must contain numeric values.")

            if not (-180 <= longitude <= 180):
                raise ValueError("Longitude must be between -180 and 180.")

            if not (-90 <= latitude <= 90):
                raise ValueError("Latitude must be between -90 and 90.")

        if self.type == "Point":
            validate_position(self.coordinates)

        elif self.type == "LineString":
            if not isinstance(self.coordinates, (list, tuple)):
                raise ValueError("LineString coordinates must be a list.")

            if len(self.coordinates) < 2:
                raise ValueError(
                    "A LineString must contain at least two positions."
                )

            for position in self.coordinates:
                validate_position(position)

        return self


class StagedElement(BaseModel):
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

    @model_validator(mode="after")
    def validate_element_contract(self) -> "StagedElement":

        # Enforce the database code length.
        max_code_length = (
            50 if self.element_type == "CONDUCTOR" else 30
        )

        if len(self.code) > max_code_length:
            raise ValueError(
                f"{self.element_type} code cannot exceed "
                f"{max_code_length} characters."
            )

        # Validate geometry requirements.
        expected_geom_type = ELEMENT_REQUIRED_GEOMETRY_TYPE[
            self.element_type
        ]

        geom_required = ELEMENT_GEOMETRY_REQUIRED[
            self.element_type
        ]

        if self.geometry is None:
            if geom_required:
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

        # Validate required properties.
        required_properties = ELEMENT_REQUIRED_PROPERTIES[
            self.element_type
        ]

        missing_props = []

        for prop in required_properties:
            value = self.properties.get(prop)

            if value is None:
                missing_props.append(prop)

            elif isinstance(value, str) and not value.strip():
                missing_props.append(prop)

        if missing_props:
            raise ValueError(
                f"Missing required properties for {self.element_type}: "
                f"{', '.join(missing_props)}."
            )

        return self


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


class StagedCounts(BaseModel):
    poles: int = Field(default=0, ge=0)
    conductors: int = Field(default=0, ge=0)
    transformers: int = Field(default=0, ge=0)
    switches: int = Field(default=0, ge=0)
    meters: int = Field(default=0, ge=0)


class ViolationItem(BaseModel):
    rule_code: str = Field(..., min_length=1)
    severity: RuleSeverity
    element_code: Optional[str] = None
    message: str = Field(..., min_length=1)


class AffectedTransformerSummary(BaseModel):
    code: str
    rated_kva: float = Field(..., ge=0)
    dynamic_admd_load_kva: float = Field(..., ge=0)
    utilization_pct: float = Field(..., ge=0)
    thermal_headroom_kva: float
    load_status: LoadStatus


class FeasibilityReport(BaseModel):
    overall: FeasibilityOverall
    max_span_meters: Optional[float] = Field(default=None, ge=0)
    voltage_drop_pct: Optional[float] = Field(default=None, ge=0)
    supplying_transformer_code: Optional[str] = None
    transformer_headroom_remaining_kva: Optional[float] = None
    admd_added_load_kva: float = Field(default=0.0, ge=0)
    affected_transformers: list[AffectedTransformerSummary] = Field(
        default_factory=list
    )
    violations: list[ViolationItem] = Field(default_factory=list)


class PlanningDraftResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    draft_code: str
    draft_name: str
    description: Optional[str] = None
    status: DraftStatus = "STAGED_DRAFT"
    author_id: UUID
    author: str
    created_at: datetime
    updated_at: datetime
    submitted_at: Optional[datetime] = None
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_notes: Optional[str] = None
    promoted_at: Optional[datetime] = None
    staged_counts: StagedCounts = Field(default_factory=StagedCounts)
    feasibility: Optional[FeasibilityReport] = None
    elements: Optional[dict[str, Any]] = None


class PromoteDraftResponse(BaseModel):
    id: UUID
    draft_code: str
    status: Literal["PROMOTED_LIVE"] = "PROMOTED_LIVE"
    message: str
    promoted_elements_count: int = Field(..., ge=0)
    certified_by: str
    promoted_at: datetime
