"""PostGIS integration tests for Network Analytics & Outage Engine (Module M3)."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import create_access_token

OUTAGE_TRACE_URL = "/api/v1/analytics/outage-trace"
OVERLOAD_URL = "/api/v1/analytics/transformers/overload"

ADMIN_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
ENGINEER_ID = uuid.UUID("00000000-0000-0000-0000-000000000002")
SURVEYOR_ID = uuid.UUID("00000000-0000-0000-0000-000000000003")

ABS_03_ID = "50000000-0000-0000-0000-000000000001"
FEEDER_ID = "20000000-0000-0000-0000-000000000001"
P103_ID = "30000000-0000-0000-0000-000000000103"
P104_ID = "30000000-0000-0000-0000-000000000104"
P105_ID = "30000000-0000-0000-0000-000000000105"
DT_0482_ID = "60000000-0000-0000-0000-000000000001"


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


def test_outage_trace_seed_abs03_matches_api_spec(
    api_client: TestClient,
    db_session: Session,
):
    res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=_engineer_headers(api_client),
        json={
            "fault_origin_id": "ABS-03",
            "fault_type": "AIR_BREAK_SWITCH_OPEN",
            "draft_id": None,
            "switch_overrides": {},
        },
    )
    assert res.status_code == 200
    body = res.json()

    assert body["status"] == "ISOLATED"
    assert body["fault_origin"] == "ABS-03"
    assert body["fault_origin_kind"] == "SWITCH"
    assert body["fault_type"] == "AIR_BREAK_SWITCH_OPEN"
    assert body["fault_origin_coordinates"] == [79.9004, 6.7975]
    assert body["draft_id"] is None
    assert body["root_pole"] == "P-103"
    assert body["isolated_switches"] == ["ABS-03"]
    assert body["pruned_switches"] == []
    assert body["downstream_poles"] == ["P-103", "P-104", "P-105"]
    assert body["downstream_conductors"] == ["SPAN-103-104", "SPAN-104-105"]
    assert body["isolated_transformers"] == ["DT-0482"]
    assert body["total_affected_customers"] == 3
    assert body["critical_facilities_count"] == 1
    assert body["aggregate_contract_demand_kva"] == 55.0
    assert body["admd_interrupted_load_kva"] == 22.0
    assert body["estimated_unserved_energy_kwh_per_hour"] == 19.8

    meters = body["affected_meters"]
    assert [m["meter_no"] for m in meters] == ["MTR-901", "MTR-902", "MTR-903"]
    assert meters[1]["customer_name"] == "Katubedda Medical Clinic"
    assert meters[1]["is_critical"] is True
    assert meters[1]["priority_level"] == "HIGH_PRIORITY_HOSPITAL"

    assert body["isolation_polygon"] == [
        [79.90022, 6.79732],
        [79.90128, 6.79732],
        [79.90128, 6.79848],
        [79.90022, 6.79848],
        [79.90022, 6.79732],
    ]

    # Outage trace must remain strictly read-only.
    sw_state = db_session.execute(
        text("SELECT CAST(current_state AS text) FROM switches WHERE code = 'ABS-03'")
    ).scalar_one()
    energized_count = db_session.execute(
        text("SELECT COUNT(*) FROM meters WHERE is_energized = TRUE")
    ).scalar_one()
    assert sw_state == "CLOSED"
    assert energized_count == 3


def test_outage_trace_accepts_uuid_origin_and_transformer_and_pole_origins(
    api_client: TestClient,
):
    headers = _admin_headers(api_client)

    # Switch by UUID
    sw_res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": ABS_03_ID,
            "fault_type": "BREAKER_TRIP",
        },
    )
    assert sw_res.status_code == 200
    assert sw_res.json()["fault_origin"] == "ABS-03"
    assert sw_res.json()["fault_origin_kind"] == "SWITCH"

    # Transformer origin: no downstream conductor traversal
    tx_res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": "DT-0482",
            "fault_type": "TRANSFORMER_FAILURE",
        },
    )
    assert tx_res.status_code == 200
    tx_body = tx_res.json()
    assert tx_body["status"] == "ISOLATED"
    assert tx_body["fault_origin_kind"] == "TRANSFORMER"
    assert tx_body["root_pole"] == "P-104"
    assert tx_body["downstream_poles"] == ["P-104"]
    assert tx_body["downstream_conductors"] == []
    assert tx_body["isolated_switches"] == []
    assert tx_body["isolated_transformers"] == ["DT-0482"]
    assert tx_body["total_affected_customers"] == 3

    # Terminal pole with no transformer: NO_CUSTOMER_IMPACT
    pole_res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": "P-105",
            "fault_type": "CONDUCTOR_FAULT",
        },
    )
    assert pole_res.status_code == 200
    pole_body = pole_res.json()
    assert pole_body["status"] == "NO_CUSTOMER_IMPACT"
    assert pole_body["fault_origin_kind"] == "POLE"
    assert pole_body["downstream_poles"] == ["P-105"]
    assert pole_body["isolated_transformers"] == []
    assert pole_body["total_affected_customers"] == 0
    assert pole_body["admd_interrupted_load_kva"] == 0.0


def test_outage_trace_open_switch_pruning_and_switch_overrides(
    api_client: TestClient,
    db_session: Session,
):
    # Add an OPEN switch on P-104 so traversal from ABS-03 stops at P-104 (Rule 3).
    db_session.execute(
        text(
            """
            INSERT INTO switches (
                id, code, pole_id, switch_type, rated_current_amps,
                normal_state, current_state, geom, is_draft
            )
            VALUES (
                CAST(:id AS uuid), 'SW-P104', CAST(:pole_id AS uuid),
                'AIR_BREAK_SWITCH', 400.0, 'OPEN', 'OPEN',
                ST_SetSRID(ST_MakePoint(79.9007, 6.7978), 4326), FALSE
            )
            """
        ),
        {"id": str(uuid.uuid4()), "pole_id": P104_ID},
    )

    headers = _engineer_headers(api_client)

    pruned_res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": "ABS-03",
            "fault_type": "AIR_BREAK_SWITCH_OPEN",
        },
    )
    assert pruned_res.status_code == 200
    pruned = pruned_res.json()
    assert pruned["downstream_poles"] == ["P-103", "P-104"]
    assert pruned["downstream_conductors"] == ["SPAN-103-104"]
    assert pruned["pruned_switches"] == ["SW-P104"]
    assert pruned["isolated_switches"] == ["ABS-03"]
    # DT-0482 is mounted on P-104 (reached even though pruned), so it is still isolated.
    assert pruned["isolated_transformers"] == ["DT-0482"]

    # What-if override: force SW-P104 CLOSED -> traversal continues to P-105.
    override_res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": "ABS-03",
            "fault_type": "AIR_BREAK_SWITCH_OPEN",
            "switch_overrides": {"SW-P104": "CLOSED"},
        },
    )
    assert override_res.status_code == 200
    expanded = override_res.json()
    assert expanded["downstream_poles"] == ["P-103", "P-104", "P-105"]
    assert expanded["downstream_conductors"] == ["SPAN-103-104", "SPAN-104-105"]
    assert expanded["pruned_switches"] == []
    assert expanded["isolated_switches"] == ["ABS-03", "SW-P104"]


def test_outage_trace_cycle_guard_terminates_cleanly(
    api_client: TestClient,
    db_session: Session,
):
    # Create a topological loop P-105 -> P-103 (Rule 4 visited-array guard).
    db_session.execute(
        text(
            """
            INSERT INTO conductors (
                id, code, feeder_id, start_pole_id, end_pole_id,
                voltage_level, conductor_type, length_meters, geom, is_draft
            )
            VALUES (
                CAST(:id AS uuid), 'SPAN-105-103-LOOP', CAST(:feeder_id AS uuid),
                CAST(:start_pole_id AS uuid), CAST(:end_pole_id AS uuid),
                '11kV', 'BARE_ALL_ALUMINIUM', 50.0,
                ST_GeomFromText('LINESTRING(79.9010 6.7981, 79.9004 6.7975)', 4326),
                FALSE
            )
            """
        ),
        {
            "id": str(uuid.uuid4()),
            "feeder_id": FEEDER_ID,
            "start_pole_id": P105_ID,
            "end_pole_id": P103_ID,
        },
    )

    res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=_engineer_headers(api_client),
        json={
            "fault_origin_id": "ABS-03",
            "fault_type": "CONDUCTOR_FAULT",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["downstream_poles"] == ["P-103", "P-104", "P-105"]
    assert "SPAN-105-103-LOOP" in body["downstream_conductors"]


def test_outage_trace_rbac_and_404_errors(api_client: TestClient):
    # Unauthenticated -> 401
    unauth = api_client.post(
        OUTAGE_TRACE_URL,
        json={"fault_origin_id": "ABS-03", "fault_type": "BREAKER_TRIP"},
    )
    assert unauth.status_code == 401
    assert unauth.json()["error_code"] == "AUTH_TOKEN_MISSING"

    # FIELD_SURVEYOR -> 403
    surveyor_res = api_client.post(
        OUTAGE_TRACE_URL,
        headers=_surveyor_headers(api_client),
        json={"fault_origin_id": "ABS-03", "fault_type": "BREAKER_TRIP"},
    )
    assert surveyor_res.status_code == 403
    assert surveyor_res.json()["error_code"] == "RBAC_PERMISSION_DENIED"

    headers = _engineer_headers(api_client)

    # Unknown fault_origin_id -> 404
    bad_origin = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={"fault_origin_id": "NO-SUCH-ASSET", "fault_type": "BREAKER_TRIP"},
    )
    assert bad_origin.status_code == 404
    assert bad_origin.json()["error_code"] == "ENTITY_NOT_FOUND"

    # Unknown switch_overrides -> 404
    bad_override = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": "ABS-03",
            "fault_type": "BREAKER_TRIP",
            "switch_overrides": {"ABS-999": "OPEN"},
        },
    )
    assert bad_override.status_code == 404
    assert bad_override.json()["error_code"] == "ENTITY_NOT_FOUND"

    # Unknown draft_id -> 404
    bad_draft = api_client.post(
        OUTAGE_TRACE_URL,
        headers=headers,
        json={
            "fault_origin_id": "ABS-03",
            "fault_type": "BREAKER_TRIP",
            "draft_id": str(uuid.uuid4()),
        },
    )
    assert bad_draft.status_code == 404
    assert bad_draft.json()["error_code"] == "ENTITY_NOT_FOUND"


def test_transformer_overload_report_seed_and_filters(
    api_client: TestClient,
    db_session: Session,
):
    # All roles can read live overload report (including FIELD_SURVEYOR without draft_id).
    res = api_client.get(OVERLOAD_URL, headers=_surveyor_headers(api_client))
    assert res.status_code == 200
    body = res.json()

    assert len(body["transformers"]) == 1
    dt = body["transformers"][0]
    assert dt["id"] == DT_0482_ID
    assert dt["code"] == "DT-0482"
    assert dt["pole_code"] == "P-104"
    assert dt["feeder_code"] == "11kV-F04"
    assert dt["rated_kva"] == 160.0
    assert dt["connected_customers"] == 3
    assert dt["total_contract_kva"] == 55.0
    assert dt["dynamic_admd_load_kva"] == 22.0
    assert dt["utilization_pct"] == 13.8
    assert dt["thermal_headroom_kva"] == 138.0
    assert dt["load_status"] == "NORMAL"
    assert dt["phase_unbalance_pct"] == 3.5
    assert dt["oil_temp_celsius"] == 54.2
    assert dt["critical_loads"] == ["Katubedda Medical Clinic"]
    assert "current_load_kva" not in dt

    summary = body["summary"]
    assert summary["total_monitored"] == 1
    assert summary["normal_count"] == 1
    assert summary["high_load_count"] == 0
    assert summary["overloaded_count"] == 0
    assert summary["headroom_threshold_pct"] == 80.0
    assert summary["generated_at"]

    # load_status filter
    filtered = api_client.get(
        f"{OVERLOAD_URL}?load_status=OVERLOADED",
        headers=_engineer_headers(api_client),
    )
    assert filtered.status_code == 200
    assert filtered.json()["transformers"] == []
    assert filtered.json()["summary"]["total_monitored"] == 0

    # Draft isolation + FIELD_SURVEYOR 403 on draft_id
    draft_id = uuid.uuid4()
    db_session.execute(
        text(
            """
            INSERT INTO planning_drafts (id, draft_code, draft_name, author_id)
            SELECT CAST(:id AS uuid), 'DRF-OVR-01', 'Overload Draft', id
            FROM users WHERE email = 'engineer@gridx.ceb.lk'
            """
        ),
        {"id": str(draft_id)},
    )
    db_session.execute(
        text(
            """
            INSERT INTO meters (
                meter_no, account_no, transformer_id, customer_name,
                tariff_category, priority_level, contract_demand_kva,
                is_energized, is_critical, geom, is_draft, draft_id
            )
            VALUES (
                'MTR-DRF-999', 'ACC-DRF-999', CAST(:tx_id AS uuid),
                'Katubedda Industrial Plant', 'INDUSTRIAL', 'STANDARD',
                400.0, TRUE, FALSE,
                ST_SetSRID(ST_MakePoint(79.9012, 6.7982), 4326),
                TRUE, CAST(:draft_id AS uuid)
            )
            """
        ),
        {"tx_id": DT_0482_ID, "draft_id": str(draft_id)},
    )

    surveyor_draft = api_client.get(
        f"{OVERLOAD_URL}?draft_id={draft_id}",
        headers=_surveyor_headers(api_client),
    )
    assert surveyor_draft.status_code == 403
    assert surveyor_draft.json()["error_code"] == "RBAC_PERMISSION_DENIED"

    engineer_draft = api_client.get(
        f"{OVERLOAD_URL}?draft_id={draft_id}",
        headers=_engineer_headers(api_client),
    )
    assert engineer_draft.status_code == 200
    draft_body = engineer_draft.json()
    assert draft_body["transformers"][0]["connected_customers"] == 4
    assert draft_body["transformers"][0]["total_contract_kva"] == 455.0
    assert draft_body["transformers"][0]["dynamic_admd_load_kva"] == 182.0
    assert draft_body["transformers"][0]["utilization_pct"] == 113.8
    assert draft_body["transformers"][0]["load_status"] == "OVERLOADED"
    assert draft_body["summary"]["overloaded_count"] == 1

    # Unknown draft_id for AREA_ENGINEER -> 404
    missing_draft = api_client.get(
        f"{OVERLOAD_URL}?draft_id={uuid.uuid4()}",
        headers=_engineer_headers(api_client),
    )
    assert missing_draft.status_code == 404
    assert missing_draft.json()["error_code"] == "ENTITY_NOT_FOUND"
