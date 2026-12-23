
"""Shared append-only audit logging for GridX."""

import json
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session


def write_audit_log(
    db: Session,
    *,
    user_id: UUID | None,
    action: str,
    entity_type: str,
    entity_id: UUID | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """Append an audit entry in the caller's transaction."""

    db.execute(
        text(
            """
            INSERT INTO audit_logs (
                user_id,
                action,
                entity_type,
                entity_id,
                details
            )
            VALUES (
                CAST(:user_id AS uuid),
                :action,
                :entity_type,
                CAST(:entity_id AS uuid),
                CAST(:details AS jsonb)
            )
            """
        ),
        {
            "user_id": (
                str(user_id)
                if user_id is not None
                else None
            ),
            "action": action,
            "entity_type": entity_type,
            "entity_id": (
                str(entity_id)
                if entity_id is not None
                else None
            ),
            "details": (
                json.dumps(details)
                if details is not None
                else None
            ),
        },
    )
