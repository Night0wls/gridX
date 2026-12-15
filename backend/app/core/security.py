
"""Password hashing and JWT security utilities for GridX."""

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import bcrypt
import jwt
from jwt.exceptions import ExpiredSignatureError, InvalidTokenError

from app.core.config import Settings, settings
from app.core.errors import ApiError


JWT_ALGORITHM = "HS256"
BCRYPT_ROUNDS = 12
BCRYPT_MAX_PASSWORD_BYTES = 72


def hash_password(password: str) -> str:
    """Hash a password using bcrypt with cost factor 12."""

    password_bytes = password.encode("utf-8")

    if not password_bytes:
        raise ValueError("Password must not be empty.")

    if len(password_bytes) > BCRYPT_MAX_PASSWORD_BYTES:
        raise ValueError("Password must not exceed 72 UTF-8 bytes.")

    salt = bcrypt.gensalt(rounds=BCRYPT_ROUNDS)

    return bcrypt.hashpw(
        password_bytes,
        salt,
    ).decode("utf-8")


def verify_password(
    plain_password: str,
    hashed_password: str,
) -> bool:
    """Verify a password against an existing bcrypt hash."""

    try:
        password_bytes = plain_password.encode("utf-8")

        if len(password_bytes) > BCRYPT_MAX_PASSWORD_BYTES:
            return False

        return bcrypt.checkpw(
            password_bytes,
            hashed_password.encode("utf-8"),
        )

    except (ValueError, TypeError, AttributeError):
        return False


def _get_signing_key(config: Settings) -> str:
    """Return the configured JWT signing key."""

    if config.MOCK_MODE:
        raise RuntimeError(
            "Real JWT authentication is unavailable in mock mode."
        )

    config.check_ready_to_serve()

    return (config.SECRET_KEY or "").strip()


def create_access_token(
    user_id: UUID | str,
    username: str,
    role: str,
    *,
    expires_delta: timedelta | None = None,
    app_settings: Settings | None = None,
) -> str:
    """Create a signed JWT access token."""

    config = app_settings or settings
    signing_key = _get_signing_key(config)

    now = datetime.now(timezone.utc)

    if expires_delta is None:
        expires_delta = timedelta(
            minutes=config.ACCESS_TOKEN_EXPIRE_MINUTES
        )

    expires_at = now + expires_delta

    payload = {
        "sub": str(UUID(str(user_id))),
        "username": username,
        "role": role,
        "iat": now,
        "exp": expires_at,
    }

    return jwt.encode(
        payload,
        signing_key,
        algorithm=JWT_ALGORITHM,
    )


def decode_access_token(
    token: str,
    *,
    app_settings: Settings | None = None,
) -> dict[str, Any]:
    """Validate a JWT and return its claims."""

    config = app_settings or settings
    signing_key = _get_signing_key(config)

    try:
        payload = jwt.decode(
            token,
            signing_key,
            algorithms=[JWT_ALGORITHM],
            options={
                "require": [
                    "sub",
                    "username",
                    "role",
                    "iat",
                    "exp",
                ]
            },
        )

        UUID(payload["sub"])

        for claim in ("username", "role"):
            if not isinstance(payload[claim], str):
                raise ValueError("Invalid JWT claim.")

            if not payload[claim]:
                raise ValueError("Empty JWT claim.")

        for claim in ("iat", "exp"):
            if type(payload[claim]) is not int:
                raise ValueError("Invalid JWT timestamp.")

        if payload["exp"] <= payload["iat"]:
            raise ValueError("Invalid token lifetime.")

        return payload

    except ExpiredSignatureError as exc:
        raise ApiError(
            401,
            "AUTH_TOKEN_EXPIRED",
            "Access token has expired.",
        ) from exc

    except (InvalidTokenError, ValueError, TypeError) as exc:
        raise ApiError(
            401,
            "AUTH_TOKEN_INVALID",
            "Invalid access token.",
        ) from exc
