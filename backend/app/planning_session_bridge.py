"""Short-lived browser session bridge for the existing same-origin frontend.

The normal bearer-token dependency still validates every protected request.
The cookie is refreshed only by a successful bearer-authenticated heartbeat.
"""

import ipaddress
import json
import time
from urllib.parse import urlsplit

import jwt

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.errors import ApiError
from app.core.security import JWT_ALGORITHM, decode_access_token

COOKIE_NAME = "gridx_browser_session"
COOKIE_SECONDS = 90
SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def _loopback(host: str | None) -> bool:
    if host == "localhost":
        return True
    try:
        return bool(host and ipaddress.ip_address(host).is_loopback)
    except ValueError:
        return False


def _trusted_origin(request: Request) -> str | None:
    origin = request.headers.get("origin")
    if not origin:
        return None
    try:
        parsed = urlsplit(origin)
        if (parsed.scheme not in {"http", "https"} or not parsed.hostname
                or parsed.username or parsed.password or parsed.path
                or parsed.query or parsed.fragment):
            return None
        # Do not send session cookies over non-loopback plaintext HTTP.
        if parsed.scheme == "http" and not _loopback(parsed.hostname):
            return None
        own_origin = f"{request.url.scheme}://{request.url.netloc}"
        allowed = set(request.app.state.settings.BACKEND_CORS_ORIGINS)
        allowed.add(own_origin)
        # The supplied Vite proxy runs on port 3000 and rewrites Host.
        if _loopback(request.url.hostname) and _loopback(parsed.hostname):
            allowed.update({
                "http://localhost:3000", "http://127.0.0.1:3000",
                "http://[::1]:3000",
            })
        return origin if origin in allowed else None
    except ValueError:
        return None


class BrowserSessionBridge(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        prefix = request.app.state.settings.API_V1_STR
        if not request.url.path.startswith(prefix + "/"):
            return await call_next(request)

        login_path = prefix + "/auth/login"
        heartbeat_path = prefix + "/auth/heartbeat"
        is_login = request.url.path == login_path and request.method == "POST"
        is_heartbeat = request.url.path == heartbeat_path and request.method == "POST"
        authorization = request.headers.get("authorization")
        cookie = request.cookies.get(COOKIE_NAME)

        # An explicit Authorization header always takes precedence.
        if cookie and not authorization and not is_login:
            origin = _trusted_origin(request)
            if ((request.method not in SAFE_METHODS and not origin)
                    or (request.headers.get("origin") and not origin)):
                return JSONResponse(
                    {"detail": "Untrusted request origin.", "error_code": "CSRF_ORIGIN_DENIED"},
                    status_code=403,
                )
            headers = list(request.scope["headers"])
            headers.append((b"authorization", ("Bearer " + cookie).encode("latin-1")))
            request.scope["headers"] = headers
            request.state.planning_browser_session = True

        response = await call_next(request)
        origin = _trusted_origin(request)
        token = None
        if is_login and response.status_code == 200 and origin:
            # Only the successful login endpoint can provide this token.
            body = b"".join([chunk async for chunk in response.body_iterator])
            original_headers = response.raw_headers
            response = Response(content=body, status_code=response.status_code)
            response.raw_headers = original_headers
            try:
                token = json.loads(body).get("access_token")
            except (ValueError, AttributeError):
                token = None
        elif is_heartbeat and response.status_code == 204 and authorization and origin:
            scheme, _, candidate = authorization.partition(" ")
            if scheme.lower() == "bearer":
                token = candidate

        if token and origin:
            try:
                settings = request.app.state.settings
                claims = decode_access_token(token, app_settings=settings)
                # A bridge token must never renew itself through heartbeat.
                if claims.get("gridx_browser_bridge"):
                    return response
                now = int(time.time())
                if claims["exp"] <= now:
                    return response
                short_token = jwt.encode(
                    {**claims, "iat": now, "exp": min(claims["exp"], now + COOKIE_SECONDS),
                     "gridx_browser_bridge": True},
                    (settings.SECRET_KEY or "").strip(),
                    algorithm=JWT_ALGORITHM,
                )
                response.set_cookie(
                    COOKIE_NAME, short_token, max_age=COOKIE_SECONDS,
                    httponly=True, secure=urlsplit(origin).scheme == "https",
                    samesite="strict", path=prefix,
                )
                response.headers["Cache-Control"] = "no-store"
            except (ApiError, ValueError, RuntimeError):
                # Invalid tokens cannot create a browser session.
                pass
        return response
