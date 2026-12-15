
"""Centralized API errors and exception handlers for GridX."""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


logger = logging.getLogger(__name__)


class ApiError(Exception):
    """Standard GridX application error."""

    def __init__(
        self,
        status: int,
        error_code: str,
        detail: str,
        violations: list[dict[str, Any]] | None = None,
    ):
        super().__init__(detail)

        self.status = status
        self.error_code = error_code
        self.detail = detail
        self.violations = violations


async def api_error_handler(
    request: Request,
    exc: ApiError,
) -> JSONResponse:
    """Handle explicitly raised GridX application errors."""

    content = {
        "detail": exc.detail,
        "error_code": exc.error_code,
    }

    if exc.violations is not None:
        content["violations"] = exc.violations

    return JSONResponse(
        status_code=exc.status,
        content=jsonable_encoder(content),
    )



async def validation_error_handler(
    request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    """Convert validation errors without exposing credentials."""

    errors = []

    auth_request = "/auth/" in request.url.path

    for error in exc.errors():
        safe_error = dict(error)

        if auth_request:
            # Never expose submitted credentials.
            safe_error.pop("input", None)
            safe_error.pop("ctx", None)

            if "body" in safe_error.get("loc", ()):
                safe_error["msg"] = "Invalid request value."

        errors.append(safe_error)

    return JSONResponse(
        status_code=422,
        content={
            "detail": jsonable_encoder(errors),
            "error_code": "VALIDATION_ERROR",
        },
    )



async def http_error_handler(
    request: Request,
    exc: StarletteHTTPException,
) -> JSONResponse:
    """Standardize framework-generated HTTP errors."""

    error_codes = {
        404: "ENTITY_NOT_FOUND",
        409: "ENTITY_CONFLICT",
        422: "VALIDATION_ERROR",
        500: "INTERNAL_ENGINE_ERROR",
    }

    error_code = error_codes.get(
        exc.status_code,
        f"HTTP_{exc.status_code}",
    )

    detail = exc.detail

    if exc.status_code >= 500:
        detail = "An unexpected internal error occurred."

    return JSONResponse(
        status_code=exc.status_code,
        content={
            "detail": jsonable_encoder(detail),
            "error_code": error_code,
        },
        headers=exc.headers,
    )


async def internal_error_handler(
    request: Request,
    exc: Exception,
) -> JSONResponse:
    """Log unexpected exceptions without exposing internal details."""

    logger.error(
        "Unhandled exception: %s %s",
        request.method,
        request.url.path,
        exc_info=(type(exc), exc, exc.__traceback__),
    )

    return JSONResponse(
        status_code=500,
        content={
            "detail": "An unexpected internal error occurred.",
            "error_code": "INTERNAL_ENGINE_ERROR",
        },
    )


def register_error_handlers(app: FastAPI) -> None:
    """Register all GridX exception handlers."""

    app.add_exception_handler(
        ApiError,
        api_error_handler,
    )

    app.add_exception_handler(
        RequestValidationError,
        validation_error_handler,
    )

    app.add_exception_handler(
        StarletteHTTPException,
        http_error_handler,
    )

    app.add_exception_handler(
        Exception,
        internal_error_handler,
    )

