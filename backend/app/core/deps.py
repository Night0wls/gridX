
"""Shared authentication and authorization dependencies for GridX."""

from dataclasses import dataclass
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.core.security import decode_access_token
from app.db.session import get_db


# Keep Swagger bearer-token authorization available.
bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    """Authenticated user loaded from the database."""

    id: UUID
    username: str
    email: str
    role: str
    assigned_area: str | None
    is_active: bool
    created_at: datetime
    last_login: datetime | None
    last_seen: datetime | None
    # None means no declared area is linked; area-limited roles then see nothing.
    operational_area_id: UUID | None = None


def get_current_user(
    request: Request,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> CurrentUser:
    """Validate the access token and load the current database user."""

    authorization = request.headers.get("Authorization")

    if not authorization:
        raise ApiError(
            401,
            "AUTH_TOKEN_MISSING",
            "Authentication token is required.",
        )

    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not credentials.credentials
    ):
        raise ApiError(
            401,
            "AUTH_TOKEN_INVALID",
            "Invalid authorization header.",
        )

    payload = decode_access_token(
        credentials.credentials,
        app_settings=request.app.state.settings,
    )

    # Always load the user from the database.
    # Never authorize using the token's role claim.
    user = db.execute(
        text(
            """
            SELECT
                id,
                username,
                email,
                CAST(role AS text) AS role,
                assigned_area,
                is_active,
                created_at,
                last_login,
                last_seen,
                operational_area_id
            FROM users
            WHERE id = CAST(:user_id AS uuid)
            """
        ),
        {"user_id": payload["sub"]},
    ).mappings().one_or_none()

    if user is None:
        raise ApiError(
            401,
            "AUTH_TOKEN_INVALID",
            "The authenticated user no longer exists.",
        )

    if not user["is_active"]:
        raise ApiError(
            403,
            "AUTH_ACCOUNT_DISABLED",
            "This user account is disabled.",
        )

    return CurrentUser(**user)


def require_roles(*roles: str):
    """Allow access only to users with an approved database role."""

    allowed_roles = frozenset(roles)

    if not allowed_roles:
        raise ValueError(
            "At least one allowed role must be specified."
        )

    def role_checker(
        current_user: Annotated[
            CurrentUser,
            Depends(get_current_user),
        ],
    ) -> CurrentUser:

        if current_user.role not in allowed_roles:
            raise ApiError(
                403,
                "RBAC_PERMISSION_DENIED",
                "You do not have permission to perform this action.",
            )

        return current_user

    return role_checker
