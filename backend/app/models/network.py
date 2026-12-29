"""SQLAlchemy 2.x + GeoAlchemy2 ORM models for the GridX electrical distribution network (Module M5)."""

from __future__ import annotations

from datetime import datetime
from typing import Optional
import uuid

from geoalchemy2 import Geometry, WKBElement
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    DateTime,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ENUM, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


# ---------------------------------------------------------------------------
# Native PostgreSQL Enumerations (created by 001_initial_postgis_schema.sql)
# ---------------------------------------------------------------------------

feeder_status_enum = ENUM(
    "ENERGIZED",
    "DE_ENERGIZED",
    "FAULT_TRIPPED",
    name="feeder_status_enum",
    create_type=False,
)

pole_type_enum = ENUM(
    "SPUN_CONCRETE",
    "WOODEN",
    "TUBULAR_STEEL",
    "LATTICE",
    name="pole_type_enum",
    create_type=False,
)

pole_status_enum = ENUM(
    "GOOD",
    "DAMAGED",
    "NEEDS_REPLACEMENT",
    name="pole_status_enum",
    create_type=False,
)

transformer_status_enum = ENUM(
    "NORMAL",
    "WARNING_OVERLOAD",
    "CRITICAL_FAULT",
    name="transformer_status_enum",
    create_type=False,
)

switch_type_enum = ENUM(
    "AIR_BREAK_SWITCH",
    "DDLO_FUSE",
    "AUTO_RECLOSER",
    "LOAD_BREAK_SWITCH",
    name="switch_type_enum",
    create_type=False,
)

switch_state_enum = ENUM(
    "OPEN",
    "CLOSED",
    name="switch_state_enum",
    create_type=False,
)

voltage_level_enum = ENUM(
    "33kV",
    "11kV",
    "400V_LV",
    name="voltage_level_enum",
    create_type=False,
)

conductor_type_enum = ENUM(
    "ABC_70MM",
    "ABC_50MM",
    "BARE_ALL_ALUMINIUM",
    "COPPER",
    name="conductor_type_enum",
    create_type=False,
)

tariff_category_enum = ENUM(
    "DOMESTIC",
    "COMMERCIAL",
    "INDUSTRIAL",
    "RELIGIOUS",
    name="tariff_category_enum",
    create_type=False,
)

priority_level_enum = ENUM(
    "STANDARD",
    "HIGH_PRIORITY_HOSPITAL",
    "HIGH_PRIORITY_WATER_PUMP",
    name="priority_level_enum",
    create_type=False,
)


# ---------------------------------------------------------------------------
# Spatial Grid Topology Models (EPSG:4326)
# ---------------------------------------------------------------------------


class Substation(Base):
    """Primary grid substation (Point geometry, EPSG:4326)."""

    __tablename__ = "substations"
    __table_args__ = (
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_substations_draft_has_draft_id",
        ),
        Index("idx_substations_geom", "geom", postgresql_using="gist"),
        Index("idx_substations_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    primary_voltage_kv: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=33.0,
        server_default=text("33.0"),
    )
    secondary_voltage_kv: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=11.0,
        server_default=text("11.0"),
    )
    capacity_mva: Mapped[float] = mapped_column(Float, nullable=False)
    operational_area_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("operational_areas.id", ondelete="SET NULL"),
        nullable=True,
    )
    geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class Feeder(Base):
    """Distribution feeder originating from a substation (LineString geometry, EPSG:4326)."""

    __tablename__ = "feeders"
    __table_args__ = (
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_feeders_draft_has_draft_id",
        ),
        Index("idx_feeders_geom", "geom", postgresql_using="gist"),
        Index("idx_feeders_substation", "substation_id"),
        Index("idx_feeders_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    substation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("substations.id", ondelete="CASCADE"),
        nullable=False,
    )
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    voltage_kv: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=11.0,
        server_default=text("11.0"),
    )
    max_capacity_amps: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=400.0,
        server_default=text("400.0"),
    )
    status: Mapped[str] = mapped_column(
        feeder_status_enum,
        nullable=False,
        default="ENERGIZED",
        server_default=text("'ENERGIZED'"),
    )
    geom: Mapped[Optional[WKBElement]] = mapped_column(
        Geometry(geometry_type="LINESTRING", srid=4326, spatial_index=False),
        nullable=True,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class Pole(Base):
    """Distribution network pole vertex (Point geometry, EPSG:4326)."""

    __tablename__ = "poles"
    __table_args__ = (
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_poles_draft_has_draft_id",
        ),
        Index("idx_poles_geom", "geom", postgresql_using="gist"),
        Index("idx_poles_feeder", "feeder_id"),
        Index("idx_poles_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    feeder_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("feeders.id", ondelete="CASCADE"),
        nullable=False,
    )
    pole_type: Mapped[str] = mapped_column(
        pole_type_enum,
        nullable=False,
        default="SPUN_CONCRETE",
        server_default=text("'SPUN_CONCRETE'"),
    )
    height_meters: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=10.0,
        server_default=text("10.0"),
    )
    status: Mapped[str] = mapped_column(
        pole_status_enum,
        nullable=False,
        default="GOOD",
        server_default=text("'GOOD'"),
    )
    surveyor_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class Conductor(Base):
    """Directed conductor span from start_pole_id (source) to end_pole_id (load)."""

    __tablename__ = "conductors"
    __table_args__ = (
        CheckConstraint(
            "start_pole_id <> end_pole_id",
            name="chk_conductor_distinct_poles",
        ),
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_conductors_draft_has_draft_id",
        ),
        Index("idx_conductors_geom", "geom", postgresql_using="gist"),
        Index("idx_conductors_topology", "start_pole_id", "end_pole_id"),
        Index("idx_conductors_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    feeder_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("feeders.id", ondelete="CASCADE"),
        nullable=False,
    )
    start_pole_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("poles.id", ondelete="RESTRICT"),
        nullable=False,
    )
    end_pole_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("poles.id", ondelete="RESTRICT"),
        nullable=False,
    )
    voltage_level: Mapped[str] = mapped_column(
        voltage_level_enum,
        nullable=False,
        default="11kV",
        server_default=text("'11kV'"),
    )
    conductor_type: Mapped[str] = mapped_column(
        conductor_type_enum,
        nullable=False,
        default="ABC_70MM",
        server_default=text("'ABC_70MM'"),
    )
    length_meters: Mapped[float] = mapped_column(Float, nullable=False)
    geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="LINESTRING", srid=4326, spatial_index=False),
        nullable=False,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class Switch(Base):
    """Protective switchgear mounted on a pole (Point geometry, EPSG:4326)."""

    __tablename__ = "switches"
    __table_args__ = (
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_switches_draft_has_draft_id",
        ),
        Index("idx_switches_geom", "geom", postgresql_using="gist"),
        Index("idx_switches_pole", "pole_id"),
        Index("idx_switches_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    pole_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("poles.id", ondelete="CASCADE"),
        nullable=False,
    )
    switch_type: Mapped[str] = mapped_column(
        switch_type_enum,
        nullable=False,
        default="AIR_BREAK_SWITCH",
        server_default=text("'AIR_BREAK_SWITCH'"),
    )
    rated_current_amps: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=400.0,
        server_default=text("400.0"),
    )
    normal_state: Mapped[str] = mapped_column(
        switch_state_enum,
        nullable=False,
        default="CLOSED",
        server_default=text("'CLOSED'"),
    )
    current_state: Mapped[str] = mapped_column(
        switch_state_enum,
        nullable=False,
        default="CLOSED",
        server_default=text("'CLOSED'"),
    )
    geom: Mapped[Optional[WKBElement]] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=True,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class Transformer(Base):
    """Distribution transformer mounted on a pole; load is computed dynamically via ADMD."""

    __tablename__ = "transformers"
    __table_args__ = (
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_transformers_draft_has_draft_id",
        ),
        Index("idx_transformers_geom", "geom", postgresql_using="gist"),
        Index("idx_transformers_pole", "pole_id"),
        Index("idx_transformers_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    pole_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("poles.id", ondelete="CASCADE"),
        nullable=False,
    )
    feeder_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("feeders.id", ondelete="CASCADE"),
        nullable=False,
    )
    rated_kva: Mapped[float] = mapped_column(Float, nullable=False)
    primary_voltage_v: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=11000.0,
        server_default=text("11000.0"),
    )
    secondary_voltage_v: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=415.0,
        server_default=text("415.0"),
    )
    phase_a_amps: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
        default=0.0,
        server_default=text("0.0"),
    )
    phase_b_amps: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
        default=0.0,
        server_default=text("0.0"),
    )
    phase_c_amps: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
        default=0.0,
        server_default=text("0.0"),
    )
    oil_temp_celsius: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    power_factor: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    telemetry_updated_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    manufacturer: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    year_installed: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(
        transformer_status_enum,
        nullable=False,
        default="NORMAL",
        server_default=text("'NORMAL'"),
    )
    geom: Mapped[WKBElement] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )


class Meter(Base):
    """Customer meter connected exclusively to a distribution transformer."""

    __tablename__ = "meters"
    __table_args__ = (
        CheckConstraint(
            "NOT is_draft OR draft_id IS NOT NULL",
            name="chk_meters_draft_has_draft_id",
        ),
        Index("idx_meters_geom", "geom", postgresql_using="gist"),
        Index("idx_meters_transformer", "transformer_id"),
        Index("idx_meters_is_draft", "is_draft"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    meter_no: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    account_no: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    transformer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("transformers.id", ondelete="CASCADE"),
        nullable=False,
    )
    customer_name: Mapped[str] = mapped_column(String(100), nullable=False)
    tariff_category: Mapped[str] = mapped_column(
        tariff_category_enum,
        nullable=False,
        default="DOMESTIC",
        server_default=text("'DOMESTIC'"),
    )
    priority_level: Mapped[str] = mapped_column(
        priority_level_enum,
        nullable=False,
        default="STANDARD",
        server_default=text("'STANDARD'"),
    )
    contract_demand_kva: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=5.0,
        server_default=text("5.0"),
    )
    is_energized: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    is_critical: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    geom: Mapped[Optional[WKBElement]] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=True,
    )
    is_draft: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    draft_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("planning_drafts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.current_timestamp(),
    )
