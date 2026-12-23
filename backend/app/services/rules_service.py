"""Database-backed business logic for electrical rule management."""

from uuid import UUID

from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.models.user import User
from app.models.rule import ElectricalRule
from app.schemas.rules import (
    ElectricalRuleCreate,
    ElectricalRuleResponse,
    ElectricalRuleUpdate,
)
from app.services.audit import write_audit_log


def _build_response(
    rule: ElectricalRule,
) -> ElectricalRuleResponse:
    """Convert a database rule into its public API representation."""

    return ElectricalRuleResponse(
        id=rule.id,
        rule_code=rule.rule_code,
        rule_name=rule.rule_name,
        description=rule.description or "",
        parameter_key=rule.parameter_key,
        threshold_value=rule.threshold_value,
        unit=rule.unit,
        severity=rule.severity,
        is_active=rule.is_active,
        updated_at=rule.updated_at,
    )


def _require_active_admin(
    db: Session,
    actor: CurrentUser,
) -> None:
    """Recheck administrative permissions inside the write transaction."""

    user = db.scalars(
        select(User)
        .where(User.id == actor.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one_or_none()

    if user is None:
        raise ApiError(
            401,
            "AUTH_TOKEN_INVALID",
            "Authenticated user no longer exists.",
        )

    if not user.is_active:
        raise ApiError(
            403,
            "AUTH_ACCOUNT_DISABLED",
            "User account is disabled.",
        )

    if user.role != "SUPER_ADMIN":
        raise ApiError(
            403,
            "RBAC_PERMISSION_DENIED",
            "Super Admin permission is required.",
        )


def _find_rule(
    db: Session,
    rule_id: str,
    *,
    lock: bool = False,
) -> ElectricalRule:
    """Resolve a rule by UUID or rule code."""

    try:
        identifier = UUID(rule_id)
    except ValueError:
        query = select(ElectricalRule).where(
            ElectricalRule.rule_code == rule_id
        )
    else:
        query = select(ElectricalRule).where(
            ElectricalRule.id == identifier
        )

    if lock:
        query = query.with_for_update()

    rule = db.scalars(
        query.execution_options(populate_existing=True)
    ).one_or_none()

    if rule is None:
        raise ApiError(
            404,
            "ENTITY_NOT_FOUND",
            "Electrical rule was not found.",
        )

    return rule


def list_rules(
    db: Session,
) -> list[ElectricalRuleResponse]:
    """Return all electrical rules ordered by rule code."""

    rules = db.scalars(
        select(ElectricalRule).order_by(
            ElectricalRule.rule_code
        )
    ).all()

    return [_build_response(rule) for rule in rules]


def get_rule(
    db: Session,
    rule_id: str,
) -> ElectricalRuleResponse:
    """Return one electrical rule."""

    return _build_response(_find_rule(db, rule_id))


def create_rule(
    db: Session,
    payload: ElectricalRuleCreate,
    actor: CurrentUser,
) -> ElectricalRuleResponse:
    """Create a rule and its audit record atomically."""

    try:
        _require_active_admin(db, actor)

        rule = ElectricalRule(
            **payload.model_dump(),
            created_by=actor.id,
        )

        db.add(rule)
        db.flush()
        db.refresh(rule)

        response = _build_response(rule)

        write_audit_log(
            db,
            user_id=actor.id,
            action="CREATE_RULE",
            entity_type="ELECTRICAL_RULE",
            entity_id=rule.id,
            details=payload.model_dump(mode="json"),
        )

        db.commit()
        return response

    except IntegrityError as exc:
        db.rollback()

        if getattr(exc.orig, "pgcode", None) == "23505":
            raise ApiError(
                409,
                "ENTITY_CONFLICT",
                "Rule code or parameter key already exists.",
            ) from exc

        raise

    except Exception:
        db.rollback()
        raise


def update_rule(
    db: Session,
    rule_id: str,
    payload: ElectricalRuleUpdate,
    actor: CurrentUser,
) -> ElectricalRuleResponse:
    """Update mutable rule fields and record old and new values."""

    try:
        _require_active_admin(db, actor)

        rule = _find_rule(db, rule_id, lock=True)

        changes = payload.model_dump(exclude_unset=True)

        old_values = {
            field: getattr(rule, field)
            for field in changes
        }

        for field, value in changes.items():
            setattr(rule, field, value)

        rule.updated_at = func.clock_timestamp()

        db.flush()
        db.refresh(rule)

        response = _build_response(rule)

        new_values = {
            field: getattr(rule, field)
            for field in changes
        }

        write_audit_log(
            db,
            user_id=actor.id,
            action="UPDATE_RULE",
            entity_type="ELECTRICAL_RULE",
            entity_id=rule.id,
            details={
                "rule_code": rule.rule_code,
                "old_values": old_values,
                "new_values": new_values,
            },
        )

        db.commit()
        return response

    except Exception:
        db.rollback()
        raise
