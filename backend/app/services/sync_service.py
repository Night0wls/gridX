"""Service layer for offline survey batch sync and spatial conflict resolution."""

from datetime import datetime, timezone
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.deps import CurrentUser
from app.core.errors import ApiError
from app.schemas.sync import (
    BatchSyncRequest,
    BatchSyncResponse,
    ConflictResolutionRequest,
    SpatialConflictOut,
    SurveyorQueueItemOut,
    SyncRecordResult,
)

CONFLICT_TOLERANCE_METERS = 3.0


def _to_client_uuid(raw_id: str) -> UUID:
    """Keep real UUIDs as-is; deterministically map legacy IDs like 'sq-101'."""
    try:
        return UUID(raw_id)
    except ValueError:
        return uuid5(NAMESPACE_URL, f"gridx-survey:{raw_id}")


def process_batch_sync(
    db: Session,
    payload: BatchSyncRequest,
    current_user: CurrentUser,
) -> BatchSyncResponse:
    batch_row = db.execute(
        text(
            """
            INSERT INTO sync_batches (
                surveyor_id, device_id, battery_pct, gnss_fix,
                gnss_accuracy_meters, queued_records, app_version,
                client_timestamp, record_count
            )
            VALUES (
                :surveyor_id, :device_id, :battery_pct, :gnss_fix,
                :gnss_accuracy_meters, :queued_records, :app_version,
                :client_timestamp, :record_count
            )
            RETURNING id
            """
        ),
        {
            "surveyor_id": str(current_user.id),
            "device_id": payload.device_id,
            "battery_pct": payload.battery_pct,
            "gnss_fix": payload.gnss_fix,
            "gnss_accuracy_meters": payload.gnss_accuracy_meters,
            "queued_records": payload.queued_records,
            "app_version": payload.app_version,
            "client_timestamp": payload.client_timestamp,
            "record_count": len(payload.records),
        },
    ).mappings().one()
    batch_id = batch_row["id"]

    created_count = 0
    updated_count = 0
    conflict_count = 0
    rejected_count = 0
    results: list[SyncRecordResult] = []
    conflicts_out: list[SpatialConflictOut] = []

    for rec in payload.records:
        client_uuid = _to_client_uuid(rec.client_id)
        asset_type = rec.asset_type.upper()
        captured_at = rec.captured_at or datetime.now(timezone.utc)

        # Idempotency check on survey_submissions.client_id
        existing_sub = db.execute(
            text("SELECT id, result, asset_id FROM survey_submissions WHERE client_id = :cid"),
            {"cid": str(client_uuid)},
        ).mappings().one_or_none()
        if existing_sub is not None:
            results.append(
                SyncRecordResult(
                    client_id=rec.client_id,
                    asset_code=rec.code,
                    result="DUPLICATE",
                    asset_id=str(existing_sub["asset_id"]) if existing_sub["asset_id"] else None,
                    message="Already ingested previously.",
                )
            )
            continue

        existing_asset = None
        if asset_type == "POLE":
            existing_asset = db.execute(
                text(
                    """
                    SELECT
                        p.id,
                        p.code,
                        f.code AS feeder_code,
                        ST_Y(p.geom) AS legacy_lat,
                        ST_X(p.geom) AS legacy_lng,
                        ST_Distance(
                            p.geom::geography,
                            ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                        ) AS distance_m
                    FROM poles p
                    LEFT JOIN feeders f ON f.id = p.feeder_id
                    WHERE p.code = :code AND p.is_draft = FALSE
                    LIMIT 1
                    """
                ),
                {"code": rec.code, "lat": rec.latitude, "lng": rec.longitude},
            ).mappings().one_or_none()
        elif asset_type == "METER":
            existing_asset = db.execute(
                text(
                    """
                    SELECT
                        m.id,
                        m.meter_no AS code,
                        NULL::text AS feeder_code,
                        ST_Y(m.geom) AS legacy_lat,
                        ST_X(m.geom) AS legacy_lng,
                        CASE WHEN m.geom IS NULL THEN 0.0 ELSE ST_Distance(
                            m.geom::geography,
                            ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                        ) END AS distance_m
                    FROM meters m
                    WHERE m.meter_no = :code AND m.is_draft = FALSE
                    LIMIT 1
                    """
                ),
                {"code": rec.code, "lat": rec.latitude, "lng": rec.longitude},
            ).mappings().one_or_none()

        # Unknown asset with no FK parent -> record as accepted staging submission or reject
        if existing_asset is None:
            sub_result = "ACCEPTED_CREATED"
            message = f"{asset_type} {rec.code} staged (no matching legacy asset found)."
            created_count += 1
            asset_id_val = None
        elif (existing_asset["distance_m"] or 0.0) <= CONFLICT_TOLERANCE_METERS:
            table_name = "poles" if asset_type == "POLE" else "meters"
            db.execute(
                text(
                    f"""
                    UPDATE {table_name}
                    SET geom = ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
                    WHERE id = :asset_id
                    """
                ),
                {
                    "lng": rec.longitude,
                    "lat": rec.latitude,
                    "asset_id": str(existing_asset["id"]),
                },
            )
            sub_result = "ACCEPTED_UPDATED"
            message = f"Updated within {CONFLICT_TOLERANCE_METERS:.1f}m tolerance ({existing_asset['distance_m']:.2f}m)."
            updated_count += 1
            asset_id_val = existing_asset["id"]
        else:
            sub_result = "CONFLICT"
            distance_m = round(float(existing_asset["distance_m"]), 2)
            message = f"Offset {distance_m}m exceeds {CONFLICT_TOLERANCE_METERS:.1f}m tolerance."
            conflict_count += 1
            asset_id_val = existing_asset["id"]

        sub_row = db.execute(
            text(
                """
                INSERT INTO survey_submissions (
                    batch_id, client_id, surveyor_id, asset_type, asset_code,
                    field_geom, accuracy_meters, captured_at, properties,
                    photo_exif_verified, notes, result, asset_id, message
                )
                VALUES (
                    :batch_id, :client_id, :surveyor_id, :asset_type, :asset_code,
                    ST_SetSRID(ST_MakePoint(:lng, :lat), 4326), :accuracy_meters,
                    :captured_at, CAST(:properties AS jsonb), :photo_exif_verified,
                    :notes, :result, :asset_id, :message
                )
                RETURNING id
                """
            ),
            {
                "batch_id": str(batch_id),
                "client_id": str(client_uuid),
                "surveyor_id": str(current_user.id),
                "asset_type": asset_type,
                "asset_code": rec.code,
                "lng": rec.longitude,
                "lat": rec.latitude,
                "accuracy_meters": rec.accuracy_meters,
                "captured_at": captured_at,
                "properties": "{}",
                "photo_exif_verified": rec.photo_exif_verified,
                "notes": rec.notes,
                "result": sub_result,
                "asset_id": str(asset_id_val) if asset_id_val else None,
                "message": message,
            },
        ).mappings().one()

        if sub_result == "CONFLICT" and existing_asset is not None:
            conflict_code = f"CONF-{uuid4().hex[:8].upper()}"
            c_row = db.execute(
                text(
                    """
                    INSERT INTO spatial_conflicts (
                        conflict_code, asset_type, asset_id, asset_code, feeder_code,
                        pole_id, surveyor_id, submission_id, legacy_geom, field_geom,
                        discrepancy_meters, accuracy_meters, photo_url, status
                    )
                    VALUES (
                        :conflict_code, :asset_type, :asset_id, :asset_code, :feeder_code,
                        :pole_id, :surveyor_id, :submission_id,
                        ST_SetSRID(ST_MakePoint(:legacy_lng, :legacy_lat), 4326),
                        ST_SetSRID(ST_MakePoint(:field_lng, :field_lat), 4326),
                        :discrepancy_meters, :accuracy_meters, :photo_url, 'PENDING_RESOLUTION'
                    )
                    RETURNING id
                    """
                ),
                {
                    "conflict_code": conflict_code,
                    "asset_type": asset_type,
                    "asset_id": str(existing_asset["id"]),
                    "asset_code": rec.code,
                    "feeder_code": existing_asset["feeder_code"] or rec.feeder_code,
                    "pole_id": str(existing_asset["id"]) if asset_type == "POLE" else None,
                    "surveyor_id": str(current_user.id),
                    "submission_id": str(sub_row["id"]),
                    "legacy_lng": existing_asset["legacy_lng"],
                    "legacy_lat": existing_asset["legacy_lat"],
                    "field_lng": rec.longitude,
                    "field_lat": rec.latitude,
                    "discrepancy_meters": round(float(existing_asset["distance_m"]), 2),
                    "accuracy_meters": rec.accuracy_meters or 0.5,
                    "photo_url": rec.photo_url,
                },
            ).mappings().one()

            conflicts_out.append(
                SpatialConflictOut(
                    conflict_id=str(c_row["id"]),
                    conflict_code=conflict_code,
                    asset_type=asset_type,
                    asset_id=str(existing_asset["id"]),
                    asset_code=rec.code,
                    feeder_code=existing_asset["feeder_code"] or rec.feeder_code,
                    legacy_latitude=float(existing_asset["legacy_lat"]),
                    legacy_longitude=float(existing_asset["legacy_lng"]),
                    field_latitude=rec.latitude,
                    field_longitude=rec.longitude,
                    discrepancy_meters=round(float(existing_asset["distance_m"]), 2),
                    accuracy_meters=rec.accuracy_meters or 0.5,
                    photo_url=rec.photo_url,
                    status="PENDING_RESOLUTION",
                )
            )

        results.append(
            SyncRecordResult(
                client_id=rec.client_id,
                asset_code=rec.code,
                result=sub_result,  # type: ignore[arg-type]
                asset_id=str(asset_id_val) if asset_id_val else None,
                message=message,
            )
        )

    db.execute(
        text(
            """
            UPDATE sync_batches
            SET created_count = :created,
                updated_count = :updated,
                conflict_count = :conflicts,
                rejected_count = :rejected
            WHERE id = :batch_id
            """
        ),
        {
            "created": created_count,
            "updated": updated_count,
            "conflicts": conflict_count,
            "rejected": rejected_count,
            "batch_id": str(batch_id),
        },
    )
    db.commit()

    return BatchSyncResponse(
        status="COMPLETED",
        batch_id=str(batch_id),
        processed_records=len(payload.records),
        successful_inserts=created_count + updated_count + conflict_count,
        created_count=created_count,
        updated_count=updated_count,
        conflicts_detected=conflict_count,
        rejected_count=rejected_count,
        results=results,
        conflicts=conflicts_out,
    )


def list_conflicts(db: Session) -> list[SpatialConflictOut]:
    rows = db.execute(
        text(
            """
            SELECT
                id,
                conflict_code,
                asset_type,
                asset_id,
                asset_code,
                feeder_code,
                ST_Y(legacy_geom) AS legacy_latitude,
                ST_X(legacy_geom) AS legacy_longitude,
                ST_Y(field_geom) AS field_latitude,
                ST_X(field_geom) AS field_longitude,
                discrepancy_meters,
                accuracy_meters,
                photo_url,
                CAST(status AS text) AS status
            FROM spatial_conflicts
            ORDER BY
                CASE WHEN status = 'PENDING_RESOLUTION' THEN 0 ELSE 1 END,
                discrepancy_meters DESC
            """
        )
    ).mappings().all()

    return [
        SpatialConflictOut(
            conflict_id=str(r["id"]),
            conflict_code=r["conflict_code"],
            asset_type=r["asset_type"],
            asset_id=str(r["asset_id"]) if r["asset_id"] else None,
            asset_code=r["asset_code"],
            feeder_code=r["feeder_code"],
            legacy_latitude=float(r["legacy_latitude"]),
            legacy_longitude=float(r["legacy_longitude"]),
            field_latitude=float(r["field_latitude"]),
            field_longitude=float(r["field_longitude"]),
            discrepancy_meters=float(r["discrepancy_meters"]),
            accuracy_meters=float(r["accuracy_meters"]) if r["accuracy_meters"] is not None else None,
            photo_url=r["photo_url"],
            status=r["status"],
        )
        for r in rows
    ]


def resolve_conflict(
    db: Session,
    conflict_id: str,
    payload: ConflictResolutionRequest,
    current_user: CurrentUser,
) -> SpatialConflictOut:
    conflict = db.execute(
        text(
            """
            SELECT
                id, conflict_code, asset_type, asset_id, asset_code, feeder_code,
                ST_Y(legacy_geom) AS legacy_latitude,
                ST_X(legacy_geom) AS legacy_longitude,
                ST_Y(field_geom) AS field_latitude,
                ST_X(field_geom) AS field_longitude,
                discrepancy_meters, accuracy_meters, photo_url,
                CAST(status AS text) AS status
            FROM spatial_conflicts
            WHERE id = CAST(:cid AS uuid)
            """
        ),
        {"cid": conflict_id},
    ).mappings().one_or_none()

    if conflict is None:
        raise ApiError(404, "CONFLICT_NOT_FOUND", "Spatial conflict not found.")

    if payload.decision == "ACCEPTED_FIELD" and conflict["asset_id"] is not None:
        table_name = "poles" if conflict["asset_type"].upper() == "POLE" else "meters"
        if conflict["asset_type"].upper() in ("POLE", "METER"):
            db.execute(
                text(
                    f"""
                    UPDATE {table_name}
                    SET geom = (SELECT field_geom FROM spatial_conflicts WHERE id = CAST(:cid AS uuid))
                    WHERE id = :asset_id
                    """
                ),
                {"cid": conflict_id, "asset_id": str(conflict["asset_id"])},
            )

    db.execute(
        text(
            """
            UPDATE spatial_conflicts
            SET status = CAST(:status AS conflict_status_enum)
            WHERE id = CAST(:cid AS uuid)
            """
        ),
        {"status": payload.decision, "cid": conflict_id},
    )
    db.commit()

    return SpatialConflictOut(
        conflict_id=str(conflict["id"]),
        conflict_code=conflict["conflict_code"],
        asset_type=conflict["asset_type"],
        asset_id=str(conflict["asset_id"]) if conflict["asset_id"] else None,
        asset_code=conflict["asset_code"],
        feeder_code=conflict["feeder_code"],
        legacy_latitude=float(conflict["legacy_latitude"]),
        legacy_longitude=float(conflict["legacy_longitude"]),
        field_latitude=float(conflict["field_latitude"]),
        field_longitude=float(conflict["field_longitude"]),
        discrepancy_meters=float(conflict["discrepancy_meters"]),
        accuracy_meters=float(conflict["accuracy_meters"]) if conflict["accuracy_meters"] is not None else None,
        photo_url=conflict["photo_url"],
        status=payload.decision,
    )


def get_queue_status(db: Session) -> list[SurveyorQueueItemOut]:
    rows = db.execute(
        text(
            """
            SELECT DISTINCT ON (b.surveyor_id)
                b.surveyor_id,
                u.username,
                b.device_id,
                b.battery_pct,
                b.gnss_fix,
                b.gnss_accuracy_meters,
                b.queued_records,
                b.received_at AS last_sync_at,
                (
                    SELECT COALESCE(SUM(record_count), 0)
                    FROM sync_batches sb
                    WHERE sb.surveyor_id = b.surveyor_id
                ) AS synced_records_total
            FROM sync_batches b
            JOIN users u ON u.id = b.surveyor_id
            ORDER BY b.surveyor_id, b.received_at DESC
            """
        )
    ).mappings().all()

    return [
        SurveyorQueueItemOut(
            surveyor_id=str(r["surveyor_id"]),
            username=r["username"],
            device_id=r["device_id"],
            battery_pct=r["battery_pct"],
            gnss_fix=r["gnss_fix"],
            gnss_accuracy_meters=r["gnss_accuracy_meters"],
            queued_records=r["queued_records"],
            last_sync_at=r["last_sync_at"],
            synced_records_total=int(r["synced_records_total"] or 0),
        )
        for r in rows
    ]