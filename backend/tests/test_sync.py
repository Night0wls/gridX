"""PostGIS integration tests for Field Survey & Mobile Sync (Module M2)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import create_access_token

SYNC_BATCH_URL = "/api/v1/sync/batch"
SYNC_CONFLICTS_URL = "/api/v1/sync/conflicts"
SYNC_QUEUE_URL = "/api/v1/sync/queue"

ADMIN_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
ENGINEER_ID = uuid.UUID("00000000-0000-0000-0000-000000000002")
SURVEYOR_ID = uuid.UUID("00000000-0000-0000-0000-000000000003")


def _auth_headers(
    client: TestClient,
    *,
    user_id: uuid.UUID,
    username: str,
    role: str,
) -> dict[str, str]:
    app_settings: Settings = client.app.state.settings
    token = create_access_token(
        user_id=user_id,
        username=username,
        role=role,
        app_settings=app_settings,
    )
    return {"Authorization": f"Bearer {token}"}


def _admin_headers(client: TestClient) -> dict[str, str]:
    return _auth_headers(
        client,
        user_id=ADMIN_ID,
        username="hasindu_admin",
        role="SUPER_ADMIN",
    )


def _engineer_headers(client: TestClient) -> dict[str, str]:
    return _auth_headers(
        client,
        user_id=ENGINEER_ID,
        username="kavindu_engineer",
        role="AREA_ENGINEER",
    )


def _surveyor_headers(client: TestClient) -> dict[str, str]:
    return _auth_headers(
        client,
        user_id=SURVEYOR_ID,
        username="gimhana_surveyor",
        role="FIELD_SURVEYOR",
    )


def _device_payload(device_id: str = "TRIMBLE-RTK-09") -> dict:
    return {
        "device_id": device_id,
        "battery_pct": 84,
        "gnss_fix": "RTK_FIXED",
        "gnss_accuracy_meters": 0.04,
        "queued_records": 0,
        "app_version": "0.1.0",
    }


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def test_sync_batch_creates_updates_conflicts_and_audits(
    api_client: TestClient,
    db_session: Session,
):
    c_pole = str(uuid.uuid4())
    c_tx = str(uuid.uuid4())
    c_meter = str(uuid.uuid4())
    c_update = str(uuid.uuid4())
    c_conflict = str(uuid.uuid4())

    payload = {
        "device": _device_payload(),
        "client_timestamp": _now_iso(),
        "records": [
            # Create POLE
            {
                "client_id": c_pole,
                "asset_type": "POLE",
                "code": "P-200",
                "longitude": 79.9015,
                "latitude": 6.7985,
                "accuracy_meters": 0.5,
                "captured_at": _now_iso(),
                "properties": {
                    "feeder_code": "11kV-F04",
                    "pole_type": "SPUN_CONCRETE",
                    "height_meters": 10.5,
                },
                "photo_exif_verified": True,
            },
            # Create TRANSFORMER mounted on newly created live pole P-200
            {
                "client_id": c_tx,
                "asset_type": "TRANSFORMER",
                "code": "DT-2000",
                "longitude": 79.9015,
                "latitude": 6.7985,
                "accuracy_meters": 0.4,
                "captured_at": _now_iso(),
                "properties": {
                    "pole_code": "P-200",
                    "rated_kva": 100.0,
                },
                "photo_exif_verified": True,
            },
            # Create METER linked to DT-2000
            {
                "client_id": c_meter,
                "asset_type": "METER",
                "code": "MTR-2001",
                "longitude": 79.9016,
                "latitude": 6.7986,
                "accuracy_meters": 0.6,
                "captured_at": _now_iso(),
                "properties": {
                    "transformer_code": "DT-2000",
                    "account_no": "ACC-2001",
                    "customer_name": "Test Sync Customer",
                    "contract_demand_kva": 7.5,
                    "tariff_category": "DOMESTIC",
                },
            },
            # Update P-101 within 3.0 m tolerance (tiny offset ~1.1 m)
            {
                "client_id": c_update,
                "asset_type": "POLE",
                "code": "P-101",
                "longitude": 79.89981,
                "latitude": 6.7970,
                "accuracy_meters": 0.3,
                "captured_at": _now_iso(),
                "properties": {"height_meters": 11.0},
            },
            # Conflict on P-102 (> 3.0 m offset ~6.2 m)
            {
                "client_id": c_conflict,
                "asset_type": "POLE",
                "code": "P-102",
                "longitude": 79.90014,
                "latitude": 6.79724,
                "accuracy_meters": 0.45,
                "captured_at": _now_iso(),
                "properties": {"height_meters": 12.0},
                "photo_exif_verified": True,
                "notes": "Base plate photographed.",
            },
        ],
    }

    res = api_client.post(
        SYNC_BATCH_URL,
        headers=_surveyor_headers(api_client),
        json=payload,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "COMPLETED"
    assert body["processed_records"] == 5
    assert body["created"] == 3
    assert body["updated"] == 1
    assert body["conflicts_detected"] == 1
    assert body["rejected"] == 0

    by_id = {r["client_id"]: r for r in body["results"]}
    assert by_id[c_pole]["result"] == "ACCEPTED_CREATED"
    assert by_id[c_tx]["result"] == "ACCEPTED_CREATED"
    assert by_id[c_meter]["result"] == "ACCEPTED_CREATED"
    assert by_id[c_update]["result"] == "ACCEPTED_UPDATED"
    assert by_id[c_conflict]["result"] == "CONFLICT"
    assert by_id[c_conflict]["conflict_id"] is not None

    # Verify conflict code is sequential after seeded CONF-001 -> CONF-002
    conflict_code = db_session.execute(
        text("SELECT conflict_code FROM spatial_conflicts WHERE id = CAST(:id AS uuid)"),
        {"id": by_id[c_conflict]["conflict_id"]},
    ).scalar_one()
    assert conflict_code == "CONF-002"

    # Verify P-101 height updated and P-101 start point of SPAN-101-102 moved with it
    p101_height = db_session.execute(
        text("SELECT height_meters FROM poles WHERE code = 'P-101'")
    ).scalar_one()
    span_start_lon = db_session.execute(
        text("SELECT ST_X(ST_StartPoint(geom)) FROM conductors WHERE code = 'SPAN-101-102'")
    ).scalar_one()
    assert p101_height == 11.0
    assert abs(span_start_lon - 79.89981) < 1e-6

    # Verify audit log row written
    audit_count = db_session.execute(
        text(
            """
            SELECT COUNT(*) FROM audit_logs
            WHERE action = 'SYNC_BATCH'
              AND entity_type = 'SYNC_BATCH'
              AND entity_id = CAST(:batch_id AS uuid)
            """
        ),
        {"batch_id": body["batch_id"]},
    ).scalar_one()
    assert audit_count == 1


def test_sync_batch_idempotent_on_duplicate_client_id(
    api_client: TestClient,
    db_session: Session,
):
    client_id = str(uuid.uuid4())
    payload = {
        "device": _device_payload(),
        "records": [
            {
                "client_id": client_id,
                "asset_type": "POLE",
                "code": "P-300",
                "longitude": 79.9020,
                "latitude": 6.7990,
                "captured_at": _now_iso(),
                "properties": {"feeder_code": "11kV-F04"},
            }
        ],
    }
    headers = _surveyor_headers(api_client)
    first = api_client.post(SYNC_BATCH_URL, headers=headers, json=payload)
    second = api_client.post(SYNC_BATCH_URL, headers=headers, json=payload)

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["results"][0]["asset_id"] == second.json()["results"][0]["asset_id"]
    assert second.json()["created"] == 1
    assert second.json()["processed_records"] == 1

    count = db_session.execute(
        text("SELECT COUNT(*) FROM poles WHERE code = 'P-300'")
    ).scalar_one()
    assert count == 1


def test_sync_batch_savepoint_isolates_invalid_records(
    api_client: TestClient,
    db_session: Session,
):
    bad_enum_id = str(uuid.uuid4())
    missing_prop_id = str(uuid.uuid4())
    warning_overload_id = str(uuid.uuid4())
    good_id = str(uuid.uuid4())

    payload = {
        "device": _device_payload(),
        "records": [
            # Invalid: missing feeder_code
            {
                "client_id": missing_prop_id,
                "asset_type": "POLE",
                "code": "P-BAD1",
                "longitude": 79.9021,
                "latitude": 6.7991,
                "captured_at": _now_iso(),
                "properties": {},
            },
            # Invalid: bad pole_type enum
            {
                "client_id": bad_enum_id,
                "asset_type": "POLE",
                "code": "P-BAD2",
                "longitude": 79.9022,
                "latitude": 6.7992,
                "captured_at": _now_iso(),
                "properties": {"feeder_code": "11kV-F04", "pole_type": "PLASTIC"},
            },
            # Invalid: WARNING_OVERLOAD forbidden by Domain Rule 5
            {
                "client_id": warning_overload_id,
                "asset_type": "TRANSFORMER",
                "code": "DT-0482",
                "longitude": 79.9007,
                "latitude": 6.7978,
                "captured_at": _now_iso(),
                "properties": {"status": "WARNING_OVERLOAD"},
            },
            # Valid pole should still succeed
            {
                "client_id": good_id,
                "asset_type": "POLE",
                "code": "P-GOOD1",
                "longitude": 79.9023,
                "latitude": 6.7993,
                "captured_at": _now_iso(),
                "properties": {"feeder_code": "11kV-F04"},
            },
        ],
    }

    res = api_client.post(
        SYNC_BATCH_URL,
        headers=_surveyor_headers(api_client),
        json=payload,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "PARTIAL"
    assert body["created"] == 1
    assert body["rejected"] == 3

    by_id = {r["client_id"]: r for r in body["results"]}
    assert by_id[missing_prop_id]["result"] == "REJECTED"
    assert by_id[bad_enum_id]["result"] == "REJECTED"
    assert by_id[warning_overload_id]["result"] == "REJECTED"
    assert by_id[good_id]["result"] == "ACCEPTED_CREATED"

    exists_good = db_session.execute(
        text("SELECT COUNT(*) FROM poles WHERE code = 'P-GOOD1'")
    ).scalar_one()
    assert exists_good == 1


def test_sync_batch_applies_directly_when_tolerance_rule_inactive(
    api_client: TestClient,
    db_session: Session,
):
    db_session.execute(
        text(
            """
            UPDATE electrical_rules
            SET is_active = FALSE
            WHERE parameter_key = 'spatial_conflict_tolerance_meters'
            """
        )
    )

    res = api_client.post(
        SYNC_BATCH_URL,
        headers=_surveyor_headers(api_client),
        json={
            "device": _device_payload(),
            "records": [
                {
                    "client_id": str(uuid.uuid4()),
                    "asset_type": "POLE",
                    "code": "P-102",
                    "longitude": 79.9005,
                    "latitude": 6.7976,
                    "captured_at": _now_iso(),
                    "properties": {},
                }
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["updated"] == 1
    assert body["conflicts_detected"] == 0


def test_sync_batch_rejects_over_500_records(api_client: TestClient):
    now = _now_iso()
    records = [
        {
            "client_id": str(uuid.uuid4()),
            "asset_type": "POLE",
            "code": f"P-{i}",
            "longitude": 79.90,
            "latitude": 6.79,
            "captured_at": now,
            "properties": {"feeder_code": "11kV-F04"},
        }
        for i in range(501)
    ]
    res = api_client.post(
        SYNC_BATCH_URL,
        headers=_surveyor_headers(api_client),
        json={"device": _device_payload(), "records": records},
    )
    assert res.status_code == 422
    assert res.json()["error_code"] == "VALIDATION_ERROR"


def test_list_conflicts_includes_seed_with_null_submission_fields(
    api_client: TestClient,
):
    res = api_client.get(
        SYNC_CONFLICTS_URL,
        headers=_engineer_headers(api_client),
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_conflicts"] >= 1
    conf = next(c for c in body["conflicts"] if c["conflict_code"] == "CONF-001")
    assert conf["asset_code"] == "P-102"
    assert conf["status"] == "PENDING_RESOLUTION"
    assert conf["legacy_gis"]["recorded_height_m"] == 10.0
    assert conf["field_submission"]["device"] is None
    assert conf["field_submission"]["timestamp"] is None
    assert conf["field_submission"]["notes"] is None
    assert conf["field_submission"]["measured_height_m"] is None


def test_resolve_conflict_accepted_field_cascades_pole_dependents(
    api_client: TestClient,
    db_session: Session,
):
    # First create a conflict on P-104 (which hosts DT-0482 and touches SPAN-103-104 & SPAN-104-105)
    new_lon, new_lat = 79.90076, 6.79786
    batch_res = api_client.post(
        SYNC_BATCH_URL,
        headers=_surveyor_headers(api_client),
        json={
            "device": _device_payload(),
            "records": [
                {
                    "client_id": str(uuid.uuid4()),
                    "asset_type": "POLE",
                    "code": "P-104",
                    "longitude": new_lon,
                    "latitude": new_lat,
                    "captured_at": _now_iso(),
                    "properties": {"height_meters": 12.0},
                    "notes": "Confirmed RTK fix.",
                }
            ],
        },
    )
    assert batch_res.status_code == 200
    conflict_id = batch_res.json()["results"][0]["conflict_id"]
    assert conflict_id is not None

    resolve_res = api_client.post(
        f"{SYNC_CONFLICTS_URL}/{conflict_id}/resolve",
        headers=_engineer_headers(api_client),
        json={
            "resolution": "ACCEPTED_FIELD",
            "notes": "RTK fix verified against field photo.",
        },
    )
    assert resolve_res.status_code == 200
    resolved = resolve_res.json()
    assert resolved["status"] == "ACCEPTED_FIELD"
    assert resolved["resolved_by"] == "kavindu_engineer"
    assert resolved["resolution_notes"] == "RTK fix verified against field photo."

    # Verify pole moved + height applied
    pole = db_session.execute(
        text(
            "SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat, height_meters "
            "FROM poles WHERE code = 'P-104'"
        )
    ).mappings().one()
    assert abs(pole["lon"] - new_lon) < 1e-6
    assert abs(pole["lat"] - new_lat) < 1e-6
    assert pole["height_meters"] == 12.0

    # Verify mounted transformer DT-0482 moved with P-104
    tx = db_session.execute(
        text("SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat FROM transformers WHERE code = 'DT-0482'")
    ).mappings().one()
    assert abs(tx["lon"] - new_lon) < 1e-6
    assert abs(tx["lat"] - new_lat) < 1e-6

    # Verify touching conductors updated endpoints and recomputed length_meters
    for code, point_expr in [
        ("SPAN-103-104", "ST_EndPoint(geom)"),
        ("SPAN-104-105", "ST_StartPoint(geom)"),
    ]:
        row = db_session.execute(
            text(
                f"""
                SELECT
                    ST_X({point_expr}) AS lon,
                    ST_Y({point_expr}) AS lat,
                    length_meters,
                    ST_Length(geom::geography) AS expected_length
                FROM conductors
                WHERE code = :code
                """
            ),
            {"code": code},
        ).mappings().one()
        assert abs(row["lon"] - new_lon) < 1e-6
        assert abs(row["lat"] - new_lat) < 1e-6
        assert abs(row["length_meters"] - row["expected_length"]) < 1e-4

    # Double resolution returns 409 INVALID_STATE_TRANSITION
    dup = api_client.post(
        f"{SYNC_CONFLICTS_URL}/{conflict_id}/resolve",
        headers=_engineer_headers(api_client),
        json={"resolution": "KEPT_LEGACY"},
    )
    assert dup.status_code == 409
    assert dup.json()["error_code"] == "INVALID_STATE_TRANSITION"

    # Audit log row exists
    audit_count = db_session.execute(
        text(
            """
            SELECT COUNT(*) FROM audit_logs
            WHERE action = 'RESOLVE_CONFLICT'
              AND entity_type = 'SPATIAL_CONFLICT'
              AND entity_id = CAST(:id AS uuid)
            """
        ),
        {"id": conflict_id},
    ).scalar_one()
    assert audit_count == 1


def test_resolve_seed_conflict_kept_legacy_and_404(
    api_client: TestClient,
    db_session: Session,
):
    before = db_session.execute(
        text("SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat FROM poles WHERE code = 'P-102'")
    ).mappings().one()

    res = api_client.post(
        f"{SYNC_CONFLICTS_URL}/CONF-001/resolve",
        headers=_admin_headers(api_client),
        json={"resolution": "KEPT_LEGACY", "notes": "Legacy survey confirmed."},
    )
    assert res.status_code == 200
    assert res.json()["status"] == "KEPT_LEGACY"
    assert res.json()["resolved_by"] == "hasindu_admin"

    after = db_session.execute(
        text("SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat FROM poles WHERE code = 'P-102'")
    ).mappings().one()
    assert after["lon"] == before["lon"]
    assert after["lat"] == before["lat"]

    missing = api_client.post(
        f"{SYNC_CONFLICTS_URL}/CONF-999/resolve",
        headers=_admin_headers(api_client),
        json={"resolution": "KEPT_LEGACY"},
    )
    assert missing.status_code == 404
    assert missing.json()["error_code"] == "ENTITY_NOT_FOUND"


def test_sync_queue_scoping_and_health(
    api_client: TestClient,
    db_session: Session,
):
    # Surveyor syncs 1 record today
    api_client.post(
        SYNC_BATCH_URL,
        headers=_surveyor_headers(api_client),
        json={
            "device": _device_payload("TRIMBLE-RTK-09"),
            "records": [
                {
                    "client_id": str(uuid.uuid4()),
                    "asset_type": "POLE",
                    "code": "P-Q01",
                    "longitude": 79.9030,
                    "latitude": 6.7995,
                    "captured_at": _now_iso(),
                    "properties": {"feeder_code": "11kV-F04"},
                }
            ],
        },
    )
    # Admin also syncs an older batch (> 24h ago)
    stale_time = datetime.now(timezone.utc) - timedelta(hours=30)
    db_session.execute(
        text(
            """
            INSERT INTO sync_batches (surveyor_id, device_id, record_count, received_at)
            VALUES (CAST(:uid AS uuid), 'ADMIN-TABLET-01', 0, :received_at)
            """
        ),
        {"uid": str(ADMIN_ID), "received_at": stale_time},
    )

    # FIELD_SURVEYOR sees only their own row
    s_res = api_client.get(SYNC_QUEUE_URL, headers=_surveyor_headers(api_client))
    assert s_res.status_code == 200
    s_body = s_res.json()
    assert len(s_body["surveyors"]) == 1
    assert s_body["surveyors"][0]["surveyor_name"] == "gimhana_surveyor"
    assert s_body["surveyors"][0]["synced_today"] == 1
    assert s_body["pending_conflicts"] >= 1
    assert s_body["sync_health"] == "ATTENTION"

    # AREA_ENGINEER sees both synced users
    e_res = api_client.get(SYNC_QUEUE_URL, headers=_engineer_headers(api_client))
    assert e_res.status_code == 200
    e_body = e_res.json()
    assert len(e_body["surveyors"]) == 2

    # Resolve seeded conflict and remove stale batch -> OPTIMAL for surveyor view
    db_session.execute(
        text("UPDATE spatial_conflicts SET status = 'KEPT_LEGACY'")
    )
    opt_res = api_client.get(SYNC_QUEUE_URL, headers=_surveyor_headers(api_client))
    assert opt_res.status_code == 200
    assert opt_res.json()["pending_conflicts"] == 0
    assert opt_res.json()["sync_health"] == "OPTIMAL"

    # Admin view still sees the 30h-old batch -> ATTENTION
    eng_stale = api_client.get(SYNC_QUEUE_URL, headers=_engineer_headers(api_client))
    assert eng_stale.json()["sync_health"] == "ATTENTION"


def test_sync_rbac_permissions(api_client: TestClient):
    # AREA_ENGINEER cannot POST /sync/batch
    batch_res = api_client.post(
        SYNC_BATCH_URL,
        headers=_engineer_headers(api_client),
        json={"device": _device_payload(), "records": []},
    )
    assert batch_res.status_code == 403
    assert batch_res.json()["error_code"] == "RBAC_PERMISSION_DENIED"

    # FIELD_SURVEYOR cannot list or resolve conflicts
    list_res = api_client.get(
        SYNC_CONFLICTS_URL,
        headers=_surveyor_headers(api_client),
    )
    assert list_res.status_code == 403
    assert list_res.json()["error_code"] == "RBAC_PERMISSION_DENIED"

    resolve_res = api_client.post(
        f"{SYNC_CONFLICTS_URL}/CONF-001/resolve",
        headers=_surveyor_headers(api_client),
        json={"resolution": "KEPT_LEGACY"},
    )
    assert resolve_res.status_code == 403
    assert resolve_res.json()["error_code"] == "RBAC_PERMISSION_DENIED"
