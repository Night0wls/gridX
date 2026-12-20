import json
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field


router = APIRouter(
    prefix="/sync",
    tags=["Mobile Field Survey & Sync Queue"]
)

DB = Path.home() / "gridx_survey_uploads.sqlite3"


# ============================
# REQUEST MODELS
# ============================

class SurveyRecord(BaseModel, str_strip_whitespace=True):
    client_id: str = Field(min_length=1)
    asset_type: str = Field(min_length=1)
    code: str | None = None

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)

    accuracy_meters: float | None = Field(
        None,
        ge=0,
        allow_inf_nan=False
    )

    notes: str | None = None
    photo_exif_verified: bool | None = None


class BatchSyncRequest(BaseModel, str_strip_whitespace=True):
    surveyor_id: str = Field(
        default="local",
        min_length=1
    )

    client_timestamp: str | None = None

    records: list[SurveyRecord] = Field(
        min_length=1
    )


# ============================
# DATABASE CONNECTION
# ============================

@contextmanager
def database(request: Request):
    origin = request.headers.get("origin")

    if origin and origin != str(request.base_url).rstrip("/"):
        raise HTTPException(
            403,
            "Use Swagger on this server or the phone app."
        )

    with closing(sqlite3.connect(DB, timeout=10)) as db, db:

        db.execute("""
            CREATE TABLE IF NOT EXISTS surveys (
                surveyor_id TEXT NOT NULL,
                client_id TEXT NOT NULL,
                data TEXT NOT NULL,
                saved_at TEXT NOT NULL,
                PRIMARY KEY (surveyor_id, client_id)
            )
        """)

        yield db


# ============================
# UPLOAD SURVEYS
# ============================

@router.post("/batch")
def process_batch_sync(
    payload: BatchSyncRequest,
    request: Request
):
    ids = [
        record.client_id
        for record in payload.records
    ]

    if len(ids) != len(set(ids)):
        raise HTTPException(
            422,
            "Repeated client_id in one batch."
        )

    now = datetime.now(timezone.utc).isoformat()

    inserted = 0
    updated = 0

    with database(request) as db:

        for record in payload.records:

            key = (
                payload.surveyor_id,
                record.client_id
            )

            data = record.model_dump_json()

            result = db.execute("""
                INSERT INTO surveys
                VALUES (?, ?, ?, ?)
                ON CONFLICT(surveyor_id, client_id)
                DO NOTHING
            """, (*key, data, now))

            if result.rowcount:
                inserted += 1

            else:
                updated += db.execute("""
                    UPDATE surveys
                    SET data = ?, saved_at = ?
                    WHERE surveyor_id = ?
                    AND client_id = ?
                    AND data <> ?
                """, (
                    data,
                    now,
                    *key,
                    data
                )).rowcount

    return {
        "status": "COMPLETED",
        "surveyor_id": payload.surveyor_id,
        "processed_records": len(ids),
        "successful_inserts": inserted,
        "updated_records": updated,
        "unchanged_records": len(ids) - inserted - updated,
        "saved_client_ids": ids,
        "conflicts_detected": 0,
        "conflicts": [],
        "server_timestamp": now
    }


# ============================
# VIEW SAVED SURVEYS
# ============================

@router.get("/surveys")
def list_surveys(
    request: Request,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0)
):
    with database(request) as db:

        rows = db.execute("""
            SELECT surveyor_id, data, saved_at
            FROM surveys
            ORDER BY saved_at DESC,
                     client_id,
                     surveyor_id
            LIMIT ? OFFSET ?
        """, (limit, offset)).fetchall()

    return {
        "count": len(rows),
        "surveys": [
            {
                **json.loads(data),
                "surveyor_id": owner,
                "saved_at": saved
            }
            for owner, data, saved in rows
        ]
    }


# ============================
# EXISTING MOCK CONFLICT DATA
# ============================

MOCK_CONFLICTS = [
    {
        "conflict_id": "conf-01",
        "asset_code": "P-102",
        "asset_type": "SPUN_CONCRETE_POLE",
        "feeder_code": "11kV-F04",
        "legacy_gis": {
            "source": "Legacy 2018 Paper Digitization",
            "coordinates": [79.90010, 6.79720],
            "recorded_height_m": 10.0
        },
        "field_submission": {
            "surveyor": "Gimhana (Field Surveyor)",
            "device": "Trimble RTK GNSS Receiver",
            "coordinates": [79.90014, 6.79724],
            "accuracy_m": 0.45,
            "measured_height_m": 10.0,
            "timestamp": "2026-10-21T15:32:10Z",
            "photo_verified": True
        },
        "discrepancy_meters": 4.82,
        "conflict_reason": "Spatial distance offset exceeds 3.0m tolerance threshold",
        "status": "PENDING_RESOLUTION"
    }
]


@router.get("/conflicts")
def get_pending_conflicts():
    return {
        "total_conflicts": len(MOCK_CONFLICTS),
        "conflicts": MOCK_CONFLICTS
    }


# ============================
# EXISTING MOCK QUEUE
# ============================

@router.get("/queue")
def get_survey_queue_status():
    return {
        "active_surveyors": [
            {
                "surveyor_name": "Gimhana (Lineman / Surveyor)",
                "assigned_feeder": "11kV-F04 Katubedda",
                "battery_pct": 84,
                "gnss_lock": "RTK_FIXED (±0.04m)",
                "queued_records": 12,
                "synced_today": 48,
                "last_sync_time": "12 mins ago"
            }
        ],
        "sync_health": "OPTIMAL",
        "sqlite_local_db_status": "INTEGRITY_VERIFIED"
    }