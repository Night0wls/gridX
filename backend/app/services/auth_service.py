"""Business logic for GridX authentication."""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.schemas.auth import (
    AuditLogEntryResponse,
    CreateOperationalAreaRequest,
    CreateUserRequest,
    LoginRequest,
    LoginResponse,
    OperationalAreaResponse,
    Presence,
    UpdateUserRequest,
    UpdateUserRoleRequest,
    UserResponse,
)
from app.services.audit import write_audit_log


# Perform bcrypt verification even when an email is unknown.
# This reduces timing differences between login failures.
_DUMMY_PASSWORD_HASH = hash_password(
    "gridx-unused-dummy-password"
)


def login_user(
    db: Session,
    payload: LoginRequest,
    app_settings: Settings,
) -> LoginResponse:
    """Authenticate a user and issue a signed access token."""

    email = payload.email.strip().lower()

    user = db.execute(
        text(
            """
            SELECT
                id,
                username,
                email,
                hashed_password,
                CAST(role AS text) AS role,
                is_active
            FROM users
            WHERE LOWER(email) = :email
            """
        ),
        {"email": email},
    ).mappings().one_or_none()

    password_hash = (
        user["hashed_password"]
        if user is not None
        else _DUMMY_PASSWORD_HASH
    )

    password_valid = verify_password(
        payload.password,
        password_hash,
    )

    if user is None or not password_valid:
        raise ApiError(
            401,
            "AUTH_INVALID_CREDENTIALS",
            "Invalid email or password.",
        )

    if not user["is_active"]:
        raise ApiError(
            403,
            "AUTH_ACCOUNT_DISABLED",
            "This user account is disabled.",
        )

    access_token = create_access_token(
        user_id=user["id"],
        username=user["username"],
        role=user["role"],
        app_settings=app_settings,
    )

    claims = decode_access_token(
        access_token,
        app_settings=app_settings,
    )

    expires_at = datetime.fromtimestamp(
        claims["exp"],
        tz=timezone.utc,
    )

    response = LoginResponse(
        access_token=access_token,
        role=user["role"],
        username=user["username"],
        user_id=user["id"],
        expires_at=expires_at,
    )

    db.execute(
        text(
            """
            UPDATE users
            SET
                last_login = CURRENT_TIMESTAMP,
                last_seen = CURRENT_TIMESTAMP
            WHERE id = CAST(:user_id AS uuid)
            """
        ),
        {"user_id": str(user["id"])},
    )

    db.commit()

    return response


def calculate_presence(
    last_seen: datetime | None,
) -> Presence:
    """Calculate user presence from the last activity."""

    if last_seen is None:
        return "UNKNOWN"

    now = datetime.now(timezone.utc)
    elapsed = (now - last_seen).total_seconds()

    if elapsed <= 90:
        return "ONLINE"

    return "OFFLINE"


def build_user_response(
    user: CurrentUser,
) -> UserResponse:
    """Convert an authenticated user into a public profile."""

    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,
        assigned_area=user.assigned_area,
        is_active=user.is_active,
        created_at=user.created_at,
        last_login=user.last_login,
        last_seen=user.last_seen,
        presence=calculate_presence(user.last_seen),
    )


def update_heartbeat(
    db: Session,
    user: CurrentUser,
) -> None:
    """Record the authenticated user's latest activity."""

    result = db.execute(
        text(
            """
            UPDATE users
            SET last_seen = CURRENT_TIMESTAMP
            WHERE id = CAST(:user_id AS uuid)
              AND is_active = TRUE
            """
        ),
        {"user_id": str(user.id)},
    )

    if result.rowcount != 1:
        db.rollback()

        raise ApiError(
            403,
            "AUTH_ACCOUNT_DISABLED",
            "This user account is unavailable.",
        )

    db.commit()


def list_users(db: Session) -> list[UserResponse]:
    """Return all users ordered by username."""

    rows = db.execute(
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
                last_seen
            FROM users
            ORDER BY username
            """
        )
    ).mappings().all()

    return [
        build_user_response(CurrentUser(**row))
        for row in rows
    ]


def create_user(
    db: Session,
    payload: CreateUserRequest,
    actor: CurrentUser,
) -> UserResponse:
    """Create a new account and record the admin action."""

    existing = db.execute(
        text(
            """
            SELECT id
            FROM users
            WHERE username = :username
               OR LOWER(email) = :email
            LIMIT 1
            """
        ),
        {
            "username": payload.username,
            "email": payload.email,
        },
    ).first()

    if existing is not None:
        raise ApiError(
            409,
            "ENTITY_CONFLICT",
            "Username or email already exists.",
        )

    password_hash = hash_password(payload.password)

    try:
        row = db.execute(
            text(
                """
                INSERT INTO users (
                    username,
                    email,
                    hashed_password,
                    role,
                    assigned_area,
                    operational_area_id,
                    is_active
                )
                VALUES (
                    :username,
                    :email,
                    :hashed_password,
                    CAST(:role AS user_role_enum),
                    :assigned_area,
                    (
                        SELECT id FROM operational_areas
                        WHERE name = :assigned_area
                    ),
                    :is_active
                )
                RETURNING
                    id,
                    username,
                    email,
                    CAST(role AS text) AS role,
                    assigned_area,
                    is_active,
                    created_at,
                    last_login,
                    last_seen
                """
            ),
            {
                "username": payload.username,
                "email": payload.email,
                "hashed_password": password_hash,
                "role": payload.role,
                "assigned_area": payload.assigned_area,
                "is_active": payload.is_active,
            },
        ).mappings().one()

        user = CurrentUser(**row)

        response = build_user_response(user)

        write_audit_log(
            db,
            user_id=actor.id,
            action="CREATE_USER",
            entity_type="USER",
            entity_id=user.id,
            details={
                "username": user.username,
                "email": user.email,
                "role": user.role,
                "assigned_area": user.assigned_area,
                "is_active": user.is_active,
            },
        )

        db.commit()

        return response

    except IntegrityError as exc:
        db.rollback()

        if getattr(exc.orig, "pgcode", None) == "23505":
            raise ApiError(
                409,
                "ENTITY_CONFLICT",
                "Username or email already exists.",
            ) from exc

        raise

    except Exception:
        db.rollback()
        raise


def update_user_role(
    db: Session,
    user_id: str,
    payload: UpdateUserRoleRequest,
    actor: CurrentUser,
) -> UserResponse:
    """Change another user's role and record the action."""

    try:
        # Serialize role-changing transactions.
        db.execute(
            text(
                """
                SELECT pg_advisory_xact_lock(4001, 1)
                """
            )
        )

        # Recheck the administrator's permissions after
        # acquiring the transaction lock.
        administrator = db.execute(
            text(
                """
                SELECT
                    CAST(role AS text) AS role,
                    is_active
                FROM users
                WHERE id = CAST(:actor_id AS uuid)
                FOR UPDATE
                """
            ),
            {"actor_id": str(actor.id)},
        ).mappings().one_or_none()

        if administrator is None:
            raise ApiError(
                401,
                "AUTH_TOKEN_INVALID",
                "The authenticated user no longer exists.",
            )

        if not administrator["is_active"]:
            raise ApiError(
                403,
                "AUTH_ACCOUNT_DISABLED",
                "This user account is disabled.",
            )

        if administrator["role"] != "SUPER_ADMIN":
            raise ApiError(
                403,
                "RBAC_PERMISSION_DENIED",
                "You do not have permission to perform this action.",
            )

        # Accept either a UUID or a username.
        try:
            identifier = str(UUID(user_id))
        except ValueError:
            identifier = user_id

            query = text(
                """
                SELECT
                    id,
                    username,
                    CAST(role AS text) AS role,
                    is_active
                FROM users
                WHERE username = :identifier
                FOR UPDATE
                """
            )
        else:
            query = text(
                """
                SELECT
                    id,
                    username,
                    CAST(role AS text) AS role,
                    is_active
                FROM users
                WHERE id = CAST(:identifier AS uuid)
                FOR UPDATE
                """
            )

        target = db.execute(
            query,
            {"identifier": identifier},
        ).mappings().one_or_none()

        if target is None:
            raise ApiError(
                404,
                "ENTITY_NOT_FOUND",
                "User not found.",
            )

        # An administrator cannot change their own role.
        if target["id"] == actor.id:
            raise ApiError(
                409,
                "INVALID_STATE_TRANSITION",
                "You cannot change your own role.",
            )

        old_role = target["role"]
        new_role = payload.role

        # Protect the last active Super Admin.
        if (
            old_role == "SUPER_ADMIN"
            and target["is_active"]
            and new_role != "SUPER_ADMIN"
        ):
            active_admin_count = db.execute(
                text(
                    """
                    SELECT COUNT(*)
                    FROM users
                    WHERE role = 'SUPER_ADMIN'
                      AND is_active = TRUE
                    """
                )
            ).scalar_one()

            if active_admin_count <= 1:
                raise ApiError(
                    409,
                    "INVALID_STATE_TRANSITION",
                    "At least one active Super Admin must remain.",
                )

        # Update the database role.
        row = db.execute(
            text(
                """
                UPDATE users
                SET role = CAST(:role AS user_role_enum)
                WHERE id = CAST(:user_id AS uuid)
                RETURNING
                    id,
                    username,
                    email,
                    CAST(role AS text) AS role,
                    assigned_area,
                    is_active,
                    created_at,
                    last_login,
                    last_seen
                """
            ),
            {
                "role": new_role,
                "user_id": str(target["id"]),
            },
        ).mappings().one()

        user = CurrentUser(**row)
        response = build_user_response(user)

        # Record who changed the role and what changed.
        write_audit_log(
            db,
            user_id=actor.id,
            action="UPDATE_USER_ROLE",
            entity_type="USER",
            entity_id=user.id,
            details={
                "username": user.username,
                "old_role": old_role,
                "new_role": new_role,
            },
        )

        # Save the role update and audit log together.
        db.commit()

        return response

    except Exception:
        db.rollback()
        raise


def update_user_profile(
    db: Session,
    user_id: str,
    payload: UpdateUserRequest,
    actor: CurrentUser,
) -> UserResponse:
    """Update a user's assigned area, active status, or role."""
    try:
        parsed_uuid = str(UUID(user_id))
        target = db.execute(
            text(
                """
                SELECT id, username, CAST(role AS text) AS role, assigned_area, is_active
                FROM users
                WHERE id = CAST(:identifier AS uuid)
                FOR UPDATE
                """
            ),
            {"identifier": parsed_uuid},
        ).mappings().one_or_none()
    except ValueError:
        target = db.execute(
            text(
                """
                SELECT id, username, CAST(role AS text) AS role, assigned_area, is_active
                FROM users
                WHERE username = :identifier
                FOR UPDATE
                """
            ),
            {"identifier": user_id},
        ).mappings().one_or_none()

    if target is None:
        raise ApiError(404, "ENTITY_NOT_FOUND", f"User '{user_id}' was not found.")

    target_id = target["id"]
    if target_id == actor.id and payload.is_active is False:
        raise ApiError(
            409,
            "INVALID_STATE_TRANSITION",
            "You cannot deactivate your own administrator account.",
        )
    if target_id == actor.id and payload.role is not None and payload.role != target["role"]:
        raise ApiError(
            409,
            "INVALID_STATE_TRANSITION",
            "You cannot change your own role.",
        )

    new_area = (
        payload.assigned_area
        if "assigned_area" in payload.model_fields_set
        else target["assigned_area"]
    )
    new_active = (
        payload.is_active
        if payload.is_active is not None
        else target["is_active"]
    )
    new_role = payload.role if payload.role is not None else target["role"]

    try:
        row = db.execute(
            text(
                """
                UPDATE users
                SET assigned_area = :assigned_area,
                    is_active = :is_active,
                    role = CAST(:role AS user_role_enum),
                    operational_area_id = (
                        SELECT id FROM operational_areas WHERE name = :assigned_area LIMIT 1
                    )
                WHERE id = CAST(:user_id AS uuid)
                RETURNING
                    id,
                    username,
                    email,
                    CAST(role AS text) AS role,
                    assigned_area,
                    is_active,
                    created_at,
                    last_login,
                    last_seen
                """
            ),
            {
                "assigned_area": new_area,
                "is_active": new_active,
                "role": new_role,
                "user_id": str(target_id),
            },
        ).mappings().one()

        user = CurrentUser(**row)
        write_audit_log(
            db,
            user_id=actor.id,
            action="UPDATE_USER",
            entity_type="USER",
            entity_id=user.id,
            details={
                "username": user.username,
                "assigned_area": new_area,
                "is_active": new_active,
                "role": new_role,
            },
        )
        db.commit()
        return build_user_response(user)
    except Exception:
        db.rollback()
        raise


def list_operational_areas(db: Session) -> list[OperationalAreaResponse]:
    """Return all declared operational areas ordered by name."""
    rows = db.execute(
        text(
            """
            SELECT id, code, name, province, description, created_at
            FROM operational_areas
            ORDER BY name ASC
            """
        )
    ).mappings().all()
    return [OperationalAreaResponse(**row) for row in rows]


def create_operational_area(
    db: Session,
    payload: CreateOperationalAreaRequest,
    actor: CurrentUser,
) -> OperationalAreaResponse:
    """Declare a new operational area and audit-log it."""
    try:
        row = db.execute(
            text(
                """
                INSERT INTO operational_areas (code, name, province, description)
                VALUES (:code, :name, :province, :description)
                RETURNING id, code, name, province, description, created_at
                """
            ),
            {
                "code": payload.code.strip().upper(),
                "name": payload.name.strip(),
                "province": payload.province.strip(),
                "description": payload.description.strip() if payload.description else None,
            },
        ).mappings().one()

        area = OperationalAreaResponse(**row)
        write_audit_log(
            db,
            user_id=actor.id,
            action="CREATE_OPERATIONAL_AREA",
            entity_type="OPERATIONAL_AREA",
            entity_id=area.id,
            details={"code": area.code, "name": area.name, "province": area.province},
        )
        db.commit()
        return area
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "pgcode", None) == "23505":
            raise ApiError(
                409,
                "ENTITY_CONFLICT",
                "An operational area with that code or name already exists.",
            ) from exc
        raise
    except Exception:
        db.rollback()
        raise


def list_audit_logs(
    db: Session,
    *,
    limit: int = 100,
    action: str | None = None,
) -> list[AuditLogEntryResponse]:
    """Return recent immutable audit log entries with actor usernames."""
    safe_limit = max(1, min(limit, 500))
    if action:
        rows = db.execute(
            text(
                """
                SELECT
                    a.id,
                    a.user_id,
                    u.username,
                    a.action,
                    a.entity_type,
                    a.entity_id,
                    a.details,
                    a.created_at
                FROM audit_logs a
                LEFT JOIN users u ON u.id = a.user_id
                WHERE a.action = :action
                ORDER BY a.created_at DESC
                LIMIT :limit
                """
            ),
            {"action": action, "limit": safe_limit},
        ).mappings().all()
    else:
        rows = db.execute(
            text(
                """
                SELECT
                    a.id,
                    a.user_id,
                    u.username,
                    a.action,
                    a.entity_type,
                    a.entity_id,
                    a.details,
                    a.created_at
                FROM audit_logs a
                LEFT JOIN users u ON u.id = a.user_id
                ORDER BY a.created_at DESC
                LIMIT :limit
                """
            ),
            {"limit": safe_limit},
        ).mappings().all()
    return [AuditLogEntryResponse(**row) for row in rows]
