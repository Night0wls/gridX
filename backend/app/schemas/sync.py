"""Request and response schemas for Field Survey & Mobile Sync (Module M2)."""

from __future__ import annotations

from datetime import datetime
import math
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


SurveyAssetType = Literal["POLE", "TRANSFORMER", "METER"]
SurveyRecordResult = Literal[
    "ACCEPTED_CREATED",
    "ACCEPTED_UPDATED",
    "CONFLICT",
    "REJECTED",
]
ConflictStatus = Literal["PENDING_RESOLUTION", "ACCEPTED_FIELD", "KEPT_LEGACY"]
ConflictFilter = Literal[
    "PENDING_RESOLUTION",
    "ACCEPTED_FIELD",
    "KEPT_LEGACY",
    "ALL",
]
ConflictResolution = Literal["ACCEPTED_FIELD", "KEPT_LEGACY"]
BatchStatus = Literal["COMPLETED", "PARTIAL"]
SyncHealth = Literal["OPTIMAL", "ATTENTION"]

MAX_SYNC_BATCH_RECORDS = 500


class SyncDeviceInfo(BaseModel):
    """Device telemetry attached to POST /api/v1/sync/batch (API §10.1)."""

    device_id: str = Field(..., min_length=1, max_length=60)
    battery_pct: int | None = Field(default=None, ge=0, le=100)
    gnss_fix: str | None = Field(default=None, max_length=30)
    gnss_accuracy_meters: float | None = Field(default=None, ge=0.0)
    queued_records: int | None = Field(default=None, ge=0)
    app_version: str | None = Field(default=None, max_length=20)

    @field_validator("device_id")
    @classmethod
    def strip_device_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("device_id must not be blank.")
        return cleaned

    @field_validator("gnss_accuracy_meters")
    @classmethod
    def validate_gnss_accuracy(cls, value: float | None) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("gnss_accuracy_meters must be finite.")
        return value


class SurveyRecordInput(BaseModel):
    """One offline-captured survey record inside a sync batch (API §10.1)."""

    client_id: UUID
    asset_type: SurveyAssetType
    code: str = Field(..., min_length=1, max_length=40)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    accuracy_meters: float | None = Field(default=None, ge=0.0)
    captured_at: datetime
    properties: dict[str, Any] = Field(default_factory=dict)
    photo_exif_verified: bool = False
    notes: str | None = None

    @field_validator("code")
    @classmethod
    def strip_code(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("code must not be blank.")
        return cleaned

    @field_validator("longitude", "latitude", "accuracy_meters")
    @classmethod
    def validate_finite_number(cls, value: float | None) -> float | None:
        if value is not None and not math.isfinite(value):
            raise ValueError("Numeric coordinate/accuracy fields must be finite.")
        return value


class BatchSyncRequest(BaseModel):
    """Input payload for POST /api/v1/sync/batch (API §10.1)."""

    device: SyncDeviceInfo
    client_timestamp: datetime | None = None
    records: list[SurveyRecordInput] = Field(
        default_factory=list,
        max_length=MAX_SYNC_BATCH_RECORDS,
    )


class SurveyRecordResultItem(BaseModel):
    """Per-record outcome returned by POST /api/v1/sync/batch."""

    client_id: UUID
    result: SurveyRecordResult
    asset_id: UUID | None = None
    asset_code: str
    conflict_id: UUID | None = None
    message: str | None = None


class BatchSyncResponse(BaseModel):
    """Response payload for POST /api/v1/sync/batch (API §10.1)."""

    batch_id: UUID
    status: BatchStatus
    surveyor_id: UUID
    device_id: str
    processed_records: int
    created: int
    updated: int
    conflicts_detected: int
    rejected: int
    results: list[SurveyRecordResultItem]
    server_timestamp: datetime


class LegacyGisInfo(BaseModel):
    """Existing live GIS state for a spatial conflict item (API §10.2)."""

    source: str
    coordinates: list[float]
    recorded_height_m: float | None = None


class FieldSubmissionInfo(BaseModel):
    """Field survey state for a spatial conflict item (API §10.2)."""

    surveyor: str | None = None
    device: str | None = None
    coordinates: list[float]
    accuracy_m: float | None = None
    measured_height_m: float | None = None
    timestamp: datetime | None = None
    photo_verified: bool
    notes: str | None = None


class SpatialConflictItem(BaseModel):
    """Conflict detail matching frontend SpatialConflict DTO (API §10.2)."""

    conflict_id: UUID
    conflict_code: str
    asset_type: SurveyAssetType
    asset_id: UUID | None = None
    asset_code: str
    feeder_code: str | None = None
    legacy_gis: LegacyGisInfo
    field_submission: FieldSubmissionInfo
    discrepancy_meters: float
    tolerance_meters: float
    conflict_reason: str
    status: ConflictStatus
    created_at: datetime
    resolved_by: str | None = None
    resolved_at: datetime | None = None
    resolution_notes: str | None = None


class SpatialConflictListResponse(BaseModel):
    """Response payload for GET /api/v1/sync/conflicts (API §10.2)."""

    total_conflicts: int
    conflicts: list[SpatialConflictItem]


class ConflictResolutionRequest(BaseModel):
    """Input payload for POST /api/v1/sync/conflicts/{conflict_id}/resolve (API §10.3)."""

    resolution: ConflictResolution
    notes: str | None = Field(default=None, max_length=1000)


class SurveyorQueueItem(BaseModel):
    """Latest sync status for one field surveyor (API §10.4)."""

    surveyor_id: UUID
    surveyor_name: str
    assigned_area: str | None = None
    device_id: str
    battery_pct: int | None = None
    gnss_fix: str | None = None
    gnss_accuracy_meters: float | None = None
    queued_records: int | None = None
    synced_today: int
    last_sync_at: datetime


class SyncQueueResponse(BaseModel):
    """Response payload for GET /api/v1/sync/queue (API §10.4)."""

    surveyors: list[SurveyorQueueItem]
    pending_conflicts: int
    sync_health: SyncHealth
    generated_at: datetime
