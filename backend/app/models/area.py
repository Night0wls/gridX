"""SQLAlchemy ORM model for declared operational areas (migration 003)."""

from datetime import datetime
from typing import Optional
from uuid import UUID as PythonUUID

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import DateTime, String, Text, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class OperationalArea(Base):
    """Utility territory that owns substations and the engineers who run them."""

    __tablename__ = "operational_areas"

    id: Mapped[PythonUUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    province: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        server_default=text("'Western Province South II'"),
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    boundary_geom: Mapped[Optional[WKBElement]] = mapped_column(
        Geometry(geometry_type="POLYGON", srid=4326, spatial_index=False),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )
