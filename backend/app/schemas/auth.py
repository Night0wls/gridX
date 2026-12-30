
"""Request and response schemas for GridX authentication."""
import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

UserRole = Literal[
    "SUPER_ADMIN",
    "AREA_ENGINEER",
    "FIELD_SURVEYOR",
]


class LoginRequest(BaseModel):
    """Credentials submitted by the user."""

    email: str
    password: str


class LoginResponse(BaseModel):
    """Successful authentication response."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    role: UserRole
    username: str
    user_id: UUID
    expires_at: datetime


Presence = Literal["ONLINE", "OFFLINE", "UNKNOWN"]


class UserResponse(BaseModel):
    """Public user profile without sensitive credentials."""

    id: UUID
    username: str
    email: str
    role: UserRole
    assigned_area: str | None
    is_active: bool
    created_at: datetime
    last_login: datetime | None
    last_seen: datetime | None
    presence: Presence


class CreateUserRequest(BaseModel):
    """Request body for administrative user creation."""

    username: str = Field(
        min_length=3,
        max_length=50,
        pattern=r"^[a-z0-9_]+$",
    )

    email: str = Field(max_length=100)

    password: str = Field(min_length=8)

    role: UserRole

    assigned_area: str | None = Field(
        default=None,
        max_length=100,
    )

    is_active: bool = True

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value):
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        if not re.fullmatch(
            r"[^@\s]+@[^@\s]+\.[^@\s]+",
            value,
        ):
            raise ValueError("Invalid email address.")

        return value

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError(
                "Password must not exceed 72 UTF-8 bytes."
            )

        if value.isspace():
            raise ValueError(
                "Password must contain at least one non-whitespace character."
            )

        return value


class UpdateUserRoleRequest(BaseModel):
    """Request body for changing a user's role."""

    role: UserRole


class UpdateUserRequest(BaseModel):
    """Request body for updating a user's assigned area, active status, or role."""

    assigned_area: str | None = Field(default=None, max_length=100)
    is_active: bool | None = None
    role: UserRole | None = None


class OperationalAreaResponse(BaseModel):
    """Declared utility operational area managed by Area Engineers."""

    id: UUID
    code: str
    name: str
    province: str
    description: str | None
    created_at: datetime


class CreateOperationalAreaRequest(BaseModel):
    """Request body for declaring a new operational area."""

    code: str = Field(
        min_length=3,
        max_length=30,
        pattern=r"^[A-Z0-9-]+$",
    )
    # Same limit as users.assigned_area, which stores this name.
    name: str = Field(min_length=3, max_length=100)
    province: str = Field(
        default="Western Province South II",
        min_length=2,
        max_length=100,
    )
    description: str | None = Field(default=None, max_length=500)


class AuditLogEntryResponse(BaseModel):
    """Single immutable audit log entry for administrative review."""

    id: UUID
    user_id: UUID | None
    username: str | None
    action: str
    entity_type: str | None
    entity_id: UUID | None
    details: dict | None
    created_at: datetime
