"""Pydantic schemas for Module 2: Field Survey & Offline Sync."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class SurveyRecordIn(BaseModel):
    client_id: str = Field(..., min_length=1, max_length=64)
    asset_type: str = Field(..., min_length=1, max_length=40)
    code: str = Field(..., min_length=1, max_length=40)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    accuracy_meters: float | None = Field(default=None, ge=0.0)
    captured_at: datetime | None = None
    feeder_code: str | None = None
    notes: str = ""
    photo_exif_verified: bool = False
    photo_url: str | None = None
    properties: dict[str, Any] = Field(default_factory=dict)


class BatchSyncRequest(BaseModel):
    records: list[SurveyRecordIn] = Field(default_factory=list)
    device_id: str = Field(default="unknown-device", max_length=60)
    battery_pct: int | None = Field(default=None, ge=0, le=100)
    gnss_fix: str | None = Field(default=None, max_length=30)
    gnss_accuracy_meters: float | None = Field(default=None, ge=0.0)
    queued_records: int | None = Field(default=None, ge=0)
    app_version: str | None = Field(default=None, max_length=20)
    client_timestamp: datetime | None = None


class SpatialConflictOut(BaseModel):
    conflict_id: str
    conflict_code: str
    asset_type: str
    asset_id: str | None = None
    asset_code: str
    feeder_code: str | None = None
    legacy_latitude: float
    legacy_longitude: float
    field_latitude: float
    field_longitude: float
    discrepancy_meters: float
    accuracy_meters: float | None = None
    photo_url: str | None = None
    status: Literal["PENDING_RESOLUTION", "ACCEPTED_FIELD", "KEPT_LEGACY"]


class SyncRecordResult(BaseModel):
    client_id: str
    asset_code: str
    result: Literal["ACCEPTED_CREATED", "ACCEPTED_UPDATED", "CONFLICT", "DUPLICATE", "REJECTED"]
    asset_id: str | None = None
    message: str | None = None


class BatchSyncResponse(BaseModel):
    status: str = "COMPLETED"
    batch_id: str
    processed_records: int
    successful_inserts: int
    created_count: int
    updated_count: int
    conflicts_detected: int
    rejected_count: int
    results: list[SyncRecordResult]
    conflicts: list[SpatialConflictOut] = Field(default_factory=list)


class ConflictResolutionRequest(BaseModel):
    decision: Literal["ACCEPTED_FIELD", "KEPT_LEGACY"]
    notes: str | None = None


class SurveyorQueueItemOut(BaseModel):
    surveyor_id: str
    username: str
    device_id: str
    battery_pct: int | None = None
    gnss_fix: str | None = None
    gnss_accuracy_meters: float | None = None
    queued_records: int | None = None
    last_sync_at: datetime | None = None
    synced_records_total: int = 0