"""Electrical Rule Engine endpoints: Module 4 (Hasindu).

Contract: API document §6: /rules, /rules/{rule_id}.
Keep this router thin: validate, authorize with require_roles(...), call a service in app/services/.
"""

from fastapi import APIRouter

router = APIRouter(prefix="/rules", tags=["Electrical Rule Engine"])
