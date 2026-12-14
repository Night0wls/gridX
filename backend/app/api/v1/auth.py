"""Authentication & RBAC endpoints: Module 4 (Hasindu).

Contract: API document §5: /auth/login, /auth/me, /auth/heartbeat, /auth/users.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from fastapi import APIRouter

router = APIRouter(prefix="/auth", tags=["Authentication & RBAC"])
