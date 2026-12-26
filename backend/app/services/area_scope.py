"""Operational-area access rules shared by the GIS, analytics, planning and sync services.

Only substations store an operational area. Every other asset belongs to the
area of the substation that supplies its feeder:

    meter -> transformer -> feeder -> substation -> operational area

Area engineers are limited to their own area. An engineer with no linked area
sees nothing, so a missing assignment can never expose another area's network.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, false, or_, select, true
from sqlalchemy.orm import Session, aliased

from app.core.deps import CurrentUser
from app.models.network import Feeder, Pole, Substation
from app.models.planning import PlanningDraft
from app.models.user import User

AREA_LIMITED_ROLES: frozenset[str] = frozenset({"AREA_ENGINEER"})

# Same rule for raw SQL that exposes spatial_conflicts as "c". It matches on
# feeder_code because pole_id is only filled in for pole conflicts.
# Bind the values returned by area_sql_params().
CONFLICT_IN_AREA_SQL: str = """
    (
        NOT CAST(:area_limited AS boolean)
        OR EXISTS (
            SELECT 1
            FROM feeders area_feeder
            JOIN substations area_substation
                ON area_substation.id = area_feeder.substation_id
            WHERE area_feeder.code = c.feeder_code
              AND area_substation.operational_area_id = CAST(:area_id AS uuid)
        )
    )
"""


def is_area_limited(current_user: CurrentUser) -> bool:
    """Return True when the user may only work inside one operational area."""
    return current_user.role in AREA_LIMITED_ROLES


def area_sql_params(current_user: CurrentUser) -> dict[str, Any]:
    """Return the bind values used by CONFLICT_IN_AREA_SQL."""
    area_id = current_user.operational_area_id
    return {
        "area_limited": is_area_limited(current_user),
        "area_id": str(area_id) if area_id is not None else None,
    }


def substation_in_area(current_user: CurrentUser) -> ColumnElement[bool]:
    """Return the filter for queries that select from Substation."""
    if not is_area_limited(current_user):
        return true()
    # Comparing with None would become "IS NULL" and match unassigned substations.
    if current_user.operational_area_id is None:
        return false()
    return Substation.operational_area_id == current_user.operational_area_id


def feeder_in_area(
    current_user: CurrentUser,
    feeder_id_column: Any,
) -> ColumnElement[bool]:
    """Return the filter for assets that reference a feeder, such as Pole.feeder_id."""
    if not is_area_limited(current_user):
        return true()
    if current_user.operational_area_id is None:
        return false()

    # Aliases keep this subquery independent of a Feeder in the outer query.
    area_feeder = aliased(Feeder)
    area_substation = aliased(Substation)
    return feeder_id_column.in_(
        select(area_feeder.id)
        .join(area_substation, area_feeder.substation_id == area_substation.id)
        .where(
            area_substation.operational_area_id == current_user.operational_area_id
        )
    )


def draft_in_area(current_user: CurrentUser) -> ColumnElement[bool]:
    """Return the filter for PlanningDraft: own drafts plus drafts by area colleagues."""
    if not is_area_limited(current_user):
        return true()

    is_own_draft = PlanningDraft.author_id == current_user.id
    if current_user.operational_area_id is None:
        return is_own_draft

    author = aliased(User)
    return or_(
        is_own_draft,
        PlanningDraft.author_id.in_(
            select(author.id).where(
                author.operational_area_id == current_user.operational_area_id
            )
        ),
    )


def is_pole_in_area(
    db: Session,
    current_user: CurrentUser,
    pole_id: UUID,
) -> bool:
    """Return True when the user may work on the given pole."""
    return (
        db.scalar(
            select(Pole.id).where(
                Pole.id == pole_id,
                feeder_in_area(current_user, Pole.feeder_id),
            )
        )
        is not None
    )
