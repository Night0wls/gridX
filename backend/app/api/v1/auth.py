"""Authentication & RBAC endpoints: Module 4 (Hasindu).

Contract: API document §5.
Keep this router thin: validate, authorize,
and delegate business logic to services.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.core.deps import (
    CurrentUser,
    get_current_user,
    require_roles,
)
from app.db.session import get_db
from app.schemas.auth import (
    AuditLogEntryResponse,
    CreateOperationalAreaRequest,
    CreateUserRequest,
    LoginRequest,
    LoginResponse,
    OperationalAreaResponse,
    UpdateUserRequest,
    UpdateUserRoleRequest,
    UserResponse,
)
from app.services.auth_service import (
    build_user_response,
    create_operational_area,
    create_user,
    list_audit_logs,
    list_operational_areas,
    list_users,
    login_user,
    update_heartbeat,
    update_user_profile,
    update_user_role,
)


router = APIRouter(
    prefix="/auth",
    tags=["Authentication & RBAC"],
)


@router.post("/login", response_model=LoginResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Annotated[Session, Depends(get_db)],
) -> LoginResponse:
    """Authenticate a user with email and password."""

    return login_user(
        db=db,
        payload=payload,
        app_settings=request.app.state.settings,
    )


@router.get("/me", response_model=UserResponse)
def me(
    current_user: Annotated[
        CurrentUser,
        Depends(get_current_user),
    ],
) -> UserResponse:
    """Return the authenticated user's profile."""

    return build_user_response(current_user)


@router.post("/heartbeat", status_code=204)
def heartbeat(
    current_user: Annotated[
        CurrentUser,
        Depends(get_current_user),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    """Update the authenticated user's last activity."""

    update_heartbeat(
        db=db,
        user=current_user,
    )

    return Response(status_code=204)


@router.get("/users", response_model=list[UserResponse])
def get_users(
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> list[UserResponse]:
    """List registered users. Super Admin only."""

    return list_users(db)


@router.post(
    "/users",
    response_model=UserResponse,
    status_code=201,
)
def register_user(
    payload: CreateUserRequest,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> UserResponse:
    """Create a user account. Super Admin only."""

    return create_user(
        db=db,
        payload=payload,
        actor=current_user,
    )


@router.put(
    "/users/{user_id}/role",
    response_model=UserResponse,
)
def change_user_role(
    user_id: str,
    payload: UpdateUserRoleRequest,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> UserResponse:
    """Change another user's role. Super Admin only."""

    return update_user_role(
        db=db,
        user_id=user_id,
        payload=payload,
        actor=current_user,
    )


@router.put(
    "/users/{user_id}",
    response_model=UserResponse,
)
def edit_user_profile(
    user_id: str,
    payload: UpdateUserRequest,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> UserResponse:
    """Update a user's assigned operational area, active status, or role."""
    return update_user_profile(
        db=db,
        user_id=user_id,
        payload=payload,
        actor=current_user,
    )


@router.get(
    "/areas",
    response_model=list[OperationalAreaResponse],
)
def get_operational_areas(
    _: Annotated[CurrentUser, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> list[OperationalAreaResponse]:
    """List declared operational areas."""
    return list_operational_areas(db)


@router.post(
    "/areas",
    response_model=OperationalAreaResponse,
    status_code=201,
)
def add_operational_area(
    payload: CreateOperationalAreaRequest,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> OperationalAreaResponse:
    """Declare a new operational area. Super Admin only."""
    return create_operational_area(
        db=db,
        payload=payload,
        actor=current_user,
    )


@router.get(
    "/audit-logs",
    response_model=list[AuditLogEntryResponse],
)
def get_audit_logs(
    _: Annotated[CurrentUser, Depends(require_roles("SUPER_ADMIN"))],
    db: Annotated[Session, Depends(get_db)],
    limit: int = Query(default=100, ge=1, le=500),
    action: str | None = Query(default=None),
) -> list[AuditLogEntryResponse]:
    """List recent immutable audit logs. Super Admin only."""
    return list_audit_logs(db, limit=limit, action=action)
