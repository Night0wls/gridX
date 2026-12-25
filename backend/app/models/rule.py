"""SQLAlchemy ORM model for GridX electrical rules."""

from datetime import datetime
from uuid import UUID as PythonUUID

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


rule_severity_enum = ENUM(
    "BLOCK_ERROR",
    "WARNING_NOTICE",
    name="rule_severity_enum",
    create_type=False,
)


class ElectricalRule(Base):
    """Configurable electrical engineering rule."""

    __tablename__ = "electrical_rules"
    __table_args__ = (
        Index("idx_rules_parameter_key", "parameter_key"),
    )

    id: Mapped[PythonUUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    rule_code: Mapped[str] = mapped_column(
        String(30), unique=True, nullable=False
    )
    rule_name: Mapped[str] = mapped_column(
        String(100), nullable=False
    )
    description: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    parameter_key: Mapped[str] = mapped_column(
        String(50), unique=True, nullable=False
    )
    threshold_value: Mapped[float] = mapped_column(
        Float, nullable=False
    )
    unit: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        server_default=text("''"),
    )
    severity: Mapped[str] = mapped_column(
        rule_severity_enum,
        nullable=False,
        server_default=text("'BLOCK_ERROR'"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        server_default=text("TRUE"),
    )
    created_by: Mapped[PythonUUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )
