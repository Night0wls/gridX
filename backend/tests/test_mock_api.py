from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

# These tests cover the in-memory fixtures, so they always run in mock mode.
client = TestClient(create_app(Settings(MOCK_MODE=True)))


def test_health_and_status():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"

    res = client.get("/api/v1/status")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "operational"
    assert body["mode"] == "MOCK"
    assert body["database"]["status"] == "DISABLED"
    assert len(body["modules"]) == 5


def test_hasindu_auth_and_rules():
    # Login test
    login_res = client.post("/api/v1/auth/login", json={
        "email": "admin@gridx.ceb.lk",
        "password": "password123"
    })
    assert login_res.status_code == 200
    assert login_res.json()["role"] == "SUPER_ADMIN"
    assert "access_token" in login_res.json()

    # Rules list test
    rules_res = client.get("/api/v1/rules")
    assert rules_res.status_code == 200
    rules = rules_res.json()
    assert len(rules) >= 4
    assert any(r["rule_code"] == "R-MAX-SPAN-45M" for r in rules)

    # Rule update test
    put_res = client.put("/api/v1/rules/r-001", json={"threshold_value": 42.0})
    assert put_res.status_code == 200
    assert put_res.json()["threshold_value"] == 42.0


def test_wathsalya_gis_layers_and_assets():
    # Spatial layers test
    res = client.get("/api/v1/gis/layers")
    assert res.status_code == 200
    data = res.json()
    assert data["type"] == "FeatureCollection"
    assert len(data["features"]) >= 10

    # Check for GSS-KATUBEDDA and DT-0482
    sub = next((f for f in data["features"] if f["properties"].get("code") == "GSS-KATUBEDDA"), None)
    assert sub is not None

    # Asset telemetry inspection test
    asset_res = client.get("/api/v1/gis/assets/DT-0482")
    assert asset_res.status_code == 200
    asset_data = asset_res.json()
    assert asset_data["properties"]["code"] == "DT-0482"
    assert "telemetry" in asset_data
    assert asset_data["telemetry"]["oil_temp_celsius"] == 54.2


def test_kavindu_outage_and_loading():
    # Outage trace test
    trace_res = client.post("/api/v1/analytics/outage-trace", json={
        "fault_origin_id": "ABS-03",
        "fault_type": "MANUAL_ISOLATION"
    })
    assert trace_res.status_code == 200
    trace_data = trace_res.json()
    assert trace_data["status"] == "SUCCESS"
    assert trace_data["total_affected_customers"] >= 3
    assert any(m["meter_no"] == "MTR-901" for m in trace_data["affected_meters"])
    assert trace_data["admd_interrupted_load_kva"] > 0

    # Transformer dynamic ADMD overload check
    tx_res = client.get("/api/v1/analytics/transformers/overload")
    assert tx_res.status_code == 200
    tx_data = tx_res.json()
    assert len(tx_data["transformers"]) >= 2
    # Verify DT-0119 is flagged overloaded
    overloaded = next((t for t in tx_data["transformers"] if t["code"] == "DT-0119"), None)
    assert overloaded is not None
    assert overloaded["status"] == "WARNING_OVERLOAD"


def test_sasmi_planning_sandbox():
    # Draft list
    drafts_res = client.get("/api/v1/planning/drafts")
    assert drafts_res.status_code == 200
    assert len(drafts_res.json()) >= 1

    # Create draft
    create_res = client.post("/api/v1/planning/drafts", json={
        "draft_name": "Test Staging Scheme",
        "staged_elements": [
            {"element_type": "POLE", "code": "P-DRAFT-01", "coordinates": [79.9015, 6.7985]}
        ]
    })
    assert create_res.status_code == 200
    assert create_res.json()["status"] == "STAGED_DRAFT"
    draft_id = create_res.json()["id"]

    # Promote draft
    promote_res = client.post(f"/api/v1/planning/drafts/{draft_id}/promote?approved_by=Chief Engineer")
    assert promote_res.status_code == 200
    assert promote_res.json()["status"] == "PROMOTED_LIVE"


def test_gimhana_sync_and_conflicts():
    # Batch sync test
    batch_res = client.post("/api/v1/sync/batch", json={
        "surveyor_id": "u0000000-0000-0000-0000-000000000003",
        "records": [
            {
                "client_id": "mob-rec-1",
                "asset_type": "POLE",
                "code": "P-102",
                "latitude": 6.79724,
                "longitude": 79.90014,
                "accuracy_meters": 0.45
            }
        ]
    })
    assert batch_res.status_code == 200
    assert batch_res.json()["status"] == "COMPLETED"

    # Conflicts test
    conflicts_res = client.get("/api/v1/sync/conflicts")
    assert conflicts_res.status_code == 200
    assert conflicts_res.json()["total_conflicts"] >= 1

    # Queue test
    queue_res = client.get("/api/v1/sync/queue")
    assert queue_res.status_code == 200
    assert queue_res.json()["sync_health"] == "OPTIMAL"
