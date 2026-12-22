"""SQLAlchemy 2.x + GeoAlchemy2 ORM models for Field Survey & Mobile Sync (Module M2)."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional
import uuid

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


conflict_status_enum = ENUM(
    "PENDING_RESOLUTION",
    "ACCEPTED_FIELD",
    "KEPT_LEGACY",
    name="conflict_status_enum",
    create_type=False,
)


class SyncBatch(Base):
    """One uploaded mobile sync batch; source table for GET /sync/queue."""

    __tablename__ = "sync_batches"
    __table_args__ = (
        CheckConstraint(
            "battery_pct IS NULL OR battery_pct BETWEEN 0 AND 100",
            name="chk_sync_batches_battery_pct",
        ),
        Index(
            "idx_sync_batches_surveyor_received",
            "surveyor_id",
            text("received_at DESC"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    surveyor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id"),
        nullable=False,
    )
    device_id: Mapped[str] = mapped_column(String(60), nullable=False)
    battery_pct: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    gnss_fix: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    gnss_accuracy_meters: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    queued_records: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    app_version: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    client_timestamp: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    record_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    created_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    updated_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    conflict_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    rejected_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class SurveySubmission(Base):
    """One submitted field survey record; unique client_id ensures idempotency."""

    __tablename__ = "survey_submissions"
    __table_args__ = (
        CheckConstraint(
            "asset_type IN ('POLE', 'TRANSFORMER', 'METER')",
            name="chk_survey_submissions_asset_type",
        ),
        CheckConstraint(
            "result IN ('ACCEPTED_CREATED', 'ACCEPTED_UPDATED', 'CONFLICT', 'REJECTED')",
            name="chk_survey_submissions_result",
        ),
        Index("idx_survey_submissions_geom", "field_geom", postgresql_using="gist"),
        Index("idx_survey_submissions_surveyor_created", "surveyor_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    batch_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sync_batches.id", ondelete="CASCADE"),
        nullable=False,
    )
    client_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        unique=True,
        nullable=False,
    )
    surveyor_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id"),
        nullable=False,
    )
    asset_type: Mapped[str] = mapped_column(String(20), nullable=False)
    asset_code: Mapped[str] = mapped_column(String(40), nullable=False)
    field_geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    accuracy_meters: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    captured_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    properties: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    photo_exif_verified: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    result: Mapped[str] = mapped_column(String(20), nullable=False)
    asset_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class SpatialConflict(Base):
    """Positional discrepancy between a live GIS record and a field submission."""

    __tablename__ = "spatial_conflicts"
    __table_args__ = (
        CheckConstraint(
            "asset_type IN ('POLE', 'TRANSFORMER', 'METER')",
            name="chk_spatial_conflicts_asset_type",
        ),
        Index("idx_spatial_conflicts_status", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    conflict_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    asset_type: Mapped[str] = mapped_column(String(40), nullable=False)
    asset_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    asset_code: Mapped[str] = mapped_column(String(40), nullable=False)
    feeder_code: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    pole_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("poles.id", ondelete="SET NULL"),
        nullable=True,
    )
    surveyor_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    submission_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("survey_submissions.id", ondelete="SET NULL"),
        nullable=True,
    )
    legacy_geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    field_geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    discrepancy_meters: Mapped[float] = mapped_column(Float, nullable=False)
    accuracy_meters: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
        default=0.5,
        server_default=text("0.5"),
    )
    photo_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    photo_exif_verified: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    conflict_reason: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="Spatial distance offset exceeds 3.0m tolerance threshold",
        server_default=text(
            "'Spatial distance offset exceeds 3.0m tolerance threshold'"
        ),
    )
    status: Mapped[str] = mapped_column(
        conflict_status_enum,
        nullable=False,
        default="PENDING_RESOLUTION",
        server_default=text("'PENDING_RESOLUTION'"),
    )
    resolved_by: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    resolution_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
