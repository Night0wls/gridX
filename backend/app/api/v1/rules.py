"""Electrical Rule Engine endpoints for Module 4."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.deps import (
    CurrentUser,
    get_current_user,
    require_roles,
)
from app.db.session import get_db
from app.schemas.rules import (
    ElectricalRuleCreate,
    ElectricalRuleResponse,
    ElectricalRuleUpdate,
)
from app.services.rules_service import (
    create_rule,
    get_rule,
    list_rules,
    update_rule,
)


router = APIRouter(
    prefix="/rules",
    tags=["Electrical Rule Engine"],
)


@router.get(
    "",
    response_model=list[ElectricalRuleResponse],
)
def read_rules(
    current_user: Annotated[
        CurrentUser, Depends(get_current_user)
    ],
    db: Annotated[Session, Depends(get_db)],
) -> list[ElectricalRuleResponse]:
    """List electrical rules for authenticated users."""

    return list_rules(db)


@router.get(
    "/{rule_id}",
    response_model=ElectricalRuleResponse,
)
def read_rule(
    rule_id: str,
    current_user: Annotated[
        CurrentUser, Depends(get_current_user)
    ],
    db: Annotated[Session, Depends(get_db)],
) -> ElectricalRuleResponse:
    """Retrieve a rule by UUID or rule code."""

    return get_rule(db, rule_id)


@router.post(
    "",
    response_model=ElectricalRuleResponse,
    status_code=201,
)
def add_rule(
    payload: ElectricalRuleCreate,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> ElectricalRuleResponse:
    """Create an electrical rule as a Super Admin."""

    return create_rule(db, payload, current_user)


@router.put(
    "/{rule_id}",
    response_model=ElectricalRuleResponse,
)
def edit_rule(
    rule_id: str,
    payload: ElectricalRuleUpdate,
    current_user: Annotated[
        CurrentUser,
        Depends(require_roles("SUPER_ADMIN")),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> ElectricalRuleResponse:
    """Partially update an electrical rule as a Super Admin."""

    return update_rule(
        db,
        rule_id,
        payload,
        current_user,
    )
