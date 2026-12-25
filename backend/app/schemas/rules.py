"""Request and response schemas for the Electrical Rule Engine."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
)


RuleSeverity = Literal["BLOCK_ERROR", "WARNING_NOTICE"]


class ElectricalRuleResponse(BaseModel):
    """Public representation of an electrical rule."""

    id: UUID
    rule_code: str
    rule_name: str
    description: str
    parameter_key: str
    threshold_value: float
    unit: str
    severity: RuleSeverity
    is_active: bool
    updated_at: datetime


class ElectricalRuleCreate(BaseModel):
    """Validated request for creating an electrical rule."""

    model_config = ConfigDict(extra="forbid")

    rule_code: str = Field(
        min_length=3,
        max_length=30,
        pattern=r"^R-[A-Z0-9-]+$",
    )
    rule_name: str = Field(min_length=1, max_length=100)
    description: str = ""
    parameter_key: str = Field(min_length=1, max_length=50)
    threshold_value: float = Field(ge=0, allow_inf_nan=False)
    unit: str = Field(default="", max_length=30)
    severity: RuleSeverity = "BLOCK_ERROR"
    is_active: bool = True


class ElectricalRuleUpdate(BaseModel):
    """Partial update containing only mutable rule fields."""

    model_config = ConfigDict(extra="forbid")

    threshold_value: float | None = Field(
        default=None,
        ge=0,
        allow_inf_nan=False,
    )
    severity: RuleSeverity | None = None
    is_active: bool | None = None
    rule_name: str | None = Field(
        default=None,
        min_length=1,
        max_length=100,
    )
    description: str | None = None

    @model_validator(mode="after")
    def reject_explicit_nulls(self):
        """Omitted fields are allowed, but explicit nulls are not."""

        for field_name in self.model_fields_set:
            if getattr(self, field_name) is None:
                raise ValueError(
                    f"{field_name} cannot be null"
                )

        return self
