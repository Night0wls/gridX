"""Planning routes on a migrated, seeded PostGIS test database (SQLAlchemy 2)."""

import json
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.api.v1.planning import router
from app.core.config import settings
from app.core.deps import CurrentUser, get_current_user, get_db
from app.core.errors import register_error_handlers
from app.db.session import sqlalchemy_database_url
from app.schemas.planning_elements import MAX_PLANNING_KVA

ROOT = "/planning/drafts"


@pytest.fixture
def planning_api():
    if not settings.TEST_DATABASE_URL:
        pytest.skip("Set TEST_DATABASE_URL to a migrated, seeded PostGIS test database")
    url = sqlalchemy_database_url(settings.TEST_DATABASE_URL)
    if "test" not in (make_url(url).database or "").lower():
        pytest.fail("Expected a dedicated test database with 'test' in its name")
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            outer = conn.begin()
            try:
                with Session(conn, autoflush=False, join_transaction_mode="create_savepoint") as db:
                    users = {}
                    for role in ("AREA_ENGINEER", "SUPER_ADMIN"):
                        row = db.execute(text("""
                            SELECT id, username, email, role, assigned_area, is_active,
                                   created_at, last_login, last_seen,
                                   operational_area_id
                            FROM users WHERE is_active AND role = :role ORDER BY id LIMIT 1
                        """), {"role": role}).mappings().one()
                        users[role] = CurrentUser(**row)
                    feeder = db.scalar(text("SELECT code FROM feeders WHERE NOT is_draft LIMIT 1"))
                    assert feeder, "Seed a live feeder in the test database"
                    app = FastAPI()
                    register_error_handlers(app)
                    app.include_router(router)
                    app.dependency_overrides[get_db] = lambda: db
                    app.dependency_overrides[get_current_user] = lambda: users["AREA_ENGINEER"]
                    with TestClient(app) as client:
                        yield client, db, users, feeder
            finally:
                outer.rollback()
    finally:
        engine.dispose()


def payload(feeder):
    key = uuid4().hex[:8]
    a, b = "PA-" + key, "PB-" + key
    return {"draft_name": "Planning regression", "staged_elements": [
        {"element_type": "POLE", "code": a,
         "geometry": {"type": "Point", "coordinates": [79.9002, 6.7975]},
         "properties": {"feeder_code": feeder, "status": "DAMAGED"}},
        {"element_type": "POLE", "code": b,
         "geometry": {"type": "Point", "coordinates": [79.9000, 6.7975]},
         "properties": {"feeder_code": feeder}},
        {"element_type": "CONDUCTOR", "code": "C-" + key,
         "properties": {"start_pole_code": a, "end_pole_code": b,
                        "voltage_level": "11kV", "conductor_type": "COPPER"}},
        {"element_type": "CONDUCTOR", "code": "LIVE-" + key,
         "properties": {"start_pole_code": "P-103", "end_pole_code": a,
                        "voltage_level": "11kV", "conductor_type": "COPPER"}},
        {"element_type": "SWITCH", "code": "S-" + key,
         "properties": {"pole_code": a, "switch_type": "AIR_BREAK_SWITCH",
                        "normal_state": "OPEN", "current_state": "CLOSED"}},
        {"element_type": "TRANSFORMER", "code": "T-" + key,
         "properties": {"pole_code": b, "rated_kva": 100}},
    ]}


def ok(response, status=200):
    assert response.status_code == status, response.text
    return response.json()


def connect_customer(body):
    transformer = body["staged_elements"][-1]["code"]
    body["staged_elements"].append({
        "element_type": "METER", "code": "M-" + transformer,
        "geometry": {"type": "Point", "coordinates": [79.9000, 6.7976]},
        "properties": {"transformer_code": transformer, "customer_name": "Test",
                       "account_no": "A-" + transformer, "contract_demand_kva": 5},
    })


def test_connected_plan_follows_live_supply_through_multiple_spans(planning_api):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    # The downstream span occurs first in the request. Input order must not matter.
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == "PASS" and report["violations"] == []
    draft = ok(client.post(ROOT, json=body), 201)
    assert draft["feasibility"]["overall"] == "PASS"
    assert ok(client.post(f"{ROOT}/{draft['id']}/submit"))["status"] == "PENDING_APPROVAL"


def test_disconnected_branch_cannot_submit_or_promote(planning_api):
    client, db, users, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    elements = body["staged_elements"]
    elements[:] = [e for e in elements if e["properties"].get("start_pole_code") != "P-103"]
    draft = ok(client.post(ROOT, json=body), 201)
    report = draft["feasibility"]
    assert report["overall"] == "BLOCKED"
    assert {v["element_code"] for v in report["violations"]
            if v["rule_code"] == "PLANNING-DISCONNECTED" and v["severity"] == "BLOCK_ERROR"} == {
        e["code"] for e in elements if e["element_type"] == "POLE"
    }
    path = f"{ROOT}/{draft['id']}"
    refused = client.post(path + "/submit")
    assert refused.status_code == 422 and refused.json()["error_code"] == "STATUTORY_RULE_VIOLATION"

    # Drafts queued before this check was added must be checked again at approval.
    db.execute(text("UPDATE planning_drafts SET status='PENDING_APPROVAL' WHERE id=:id"),
               {"id": draft["id"]})
    db.commit()  # Release the fixture savepoint before the refused request rolls back.
    client.app.dependency_overrides[get_current_user] = lambda: users["SUPER_ADMIN"]
    refused = client.post(path + "/promote")
    assert refused.status_code == 422 and refused.json()["error_code"] == "STATUTORY_RULE_VIOLATION"
    assert ok(client.get(path))["status"] == "PENDING_APPROVAL"


@pytest.mark.parametrize("topology", ["one_stray_pole", "reversed_feed", "isolated_cycle"])
def test_every_branch_needs_a_directed_live_connection(planning_api, topology):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    elements = body["staged_elements"]
    a, b = [e["code"] for e in elements if e["element_type"] == "POLE"]
    if topology == "one_stray_pole":
        elements.append({"element_type": "POLE", "code": "STRAY",
                         "geometry": {"type": "Point", "coordinates": [79.9, 6.7977]},
                         "properties": {"feeder_code": feeder}})
        expected = {"STRAY"}
    else:
        feed = next(e["properties"] for e in elements
                    if e["properties"].get("start_pole_code") == "P-103")
        if topology == "reversed_feed":
            feed.update(start_pole_code=a, end_pole_code="P-103")
        else:
            feed.update(start_pole_code=b, end_pole_code=a)
        expected = {a, b}
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == "BLOCKED"
    assert {v["element_code"] for v in report["violations"]
            if v["rule_code"] == "PLANNING-DISCONNECTED"} == expected


def test_meter_on_live_transformer_needs_no_new_pole(planning_api):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    meter = body["staged_elements"][-1]
    meter["properties"]["transformer_code"] = "DT-0482"
    body["staged_elements"] = [meter]
    assert ok(client.post("/planning/preview", json=body))["overall"] == "PASS"


def test_planning_promotion(planning_api):
    client, db, users, feeder = planning_api
    body = payload(feeder)
    draft = ok(client.post(ROOT, json=body), 201)
    path = ROOT + "/" + draft["id"]
    assert draft["author"] == users["AREA_ENGINEER"].username
    assert "reviewed_by_id" not in draft
    for name in ("description", "submitted_at", "reviewed_by", "review_notes"):
        assert draft[name] is None
    assert draft["feasibility"]["voltage_drop_pct"] is None
    assert any(item["id"] == draft["id"] for item in ok(client.get(ROOT)))
    detail = ok(client.get(path))
    assert len(detail["elements"]["features"]) == 6
    assert db.scalar(text("""
        SELECT ST_Equals(c.geom, ST_MakeLine(a.geom, b.geom))
           AND ST_Equals(s.geom, a.geom) AND ST_Equals(t.geom, b.geom)
           AND abs(c.length_meters - ST_Length(c.geom::geography)) < 0.001
           AND c.length_meters > 0 AND a.status = 'DAMAGED'
           AND s.normal_state = 'OPEN' AND s.current_state = 'CLOSED'
        FROM conductors c JOIN poles a ON a.id=c.start_pole_id
        JOIN poles b ON b.id=c.end_pole_id JOIN switches s ON s.pole_id=a.id
        JOIN transformers t ON t.pole_id=b.id WHERE c.draft_id=:id
    """), {"id": draft["id"]})
    assert draft["feasibility"]["overall"] == "WARNING"
    assert client.post(path + "/submit").status_code == 422
    connect_customer(body)
    body["description"] = "Edited"
    assert ok(client.put(path, json=body))["description"] == "Edited"
    assert ok(client.post(path + "/submit"))["status"] == "PENDING_APPROVAL"
    assert client.post(path + "/promote").status_code == 403
    admin = users["SUPER_ADMIN"]
    client.app.dependency_overrides[get_current_user] = lambda: admin
    promoted = ok(client.post(path + "/promote"))
    assert promoted["promoted_elements_count"] == 7
    assert ok(client.get(path))["reviewed_by"] == admin.username
    assert db.scalar(text("SELECT count(*) FROM conductors WHERE draft_id=:id AND NOT is_draft"),
                     {"id": draft["id"]}) == 2
    # Reuse the newly live poles in another draft.
    other = payload(feeder)
    wire = other["staged_elements"][2]
    wire["properties"] = body["staged_elements"][2]["properties"]
    other["staged_elements"] = [wire]
    assert ok(client.post(ROOT, json=other), 201)["staged_counts"]["conductors"] == 1


def test_planning_reject_edit_delete(planning_api):
    client, db, users, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    body["staged_elements"][2]["geometry"] = {
        "type": "LineString", "coordinates": [[79.9002, 6.7975], [79.9001, 6.79755], [79.9, 6.7975]]
    }
    draft = ok(client.post(ROOT, json=body), 201)
    path = ROOT + "/" + draft["id"]
    assert db.scalar(text("SELECT ST_NPoints(geom) FROM conductors WHERE draft_id=:id"),
                     {"id": draft["id"]}) == 3
    ok(client.post(path + "/submit"))
    inbox = "/planning/notifications"
    client.app.dependency_overrides[get_current_user] = lambda: users["SUPER_ADMIN"]
    assert any(n["id"] == draft["id"] and n["kind"] == "pending" for n in ok(client.get(inbox)))
    rejected = ok(client.post(path + "/reject", json={"review_notes": "Revise route"}))
    assert rejected["status"] == "STAGED_DRAFT"
    assert rejected["review_notes"] == "Revise route" and rejected["submitted_at"] is None
    assert rejected["reviewed_by"] == users["SUPER_ADMIN"].username
    client.app.dependency_overrides[get_current_user] = lambda: users["AREA_ENGINEER"]
    assert any(n["id"] == draft["id"] and n["reason"] == "Revise route" for n in ok(client.get(inbox)))
    edited = ok(client.put(path, json=body))
    assert edited["status"] == "STAGED_DRAFT" and edited["reviewed_by"] is None
    assert client.delete(path).status_code == 204
    assert client.get(path).status_code == 404


def test_configured_span_and_voltage_warnings(planning_api):
    client, db, _, feeder = planning_api
    db.execute(text("""
        UPDATE electrical_rules SET severity='WARNING_NOTICE', is_active=true,
            threshold_value=CASE WHEN parameter_key='max_span_distance_meters' THEN 10 ELSE 0 END
        WHERE parameter_key IN ('max_span_distance_meters', 'allow_cross_voltage_step')
    """))
    body = payload(feeder)
    connect_customer(body)
    wire = body["staged_elements"][2]
    body["staged_elements"].append({
        **wire, "code": wire["code"] + "-2",
        "properties": {**wire["properties"], "voltage_level": "33kV"},
    })
    report = ok(client.post(ROOT, json=body), 201)["feasibility"]
    assert report["overall"] == "WARNING"
    assert {v["rule_code"] for v in report["violations"]} == {"R-MAX-SPAN-45M", "R-VOLT-MATCH"}


@pytest.mark.parametrize("demand,code", [(210, "TEST-HEADROOM"), (260, "RULE-5-ADMD-OVERLOAD")])
def test_transformer_violations(planning_api, demand, code):
    client, db, _, feeder = planning_api
    db.execute(text("""
        UPDATE electrical_rules SET severity='BLOCK_ERROR', rule_code='TEST-HEADROOM',
            is_active=true, threshold_value=80 WHERE parameter_key='transformer_headroom_pct'
    """))
    body = payload(feeder)
    transformer = body["staged_elements"][-1]["code"]
    body["staged_elements"].append({
        "element_type": "METER", "code": "M-" + transformer,
        "geometry": {"type": "Point", "coordinates": [79.90025, 6.8]},
        "properties": {"transformer_code": transformer, "customer_name": "Test",
                       "account_no": "A-" + transformer, "contract_demand_kva": demand},
    })
    draft = ok(client.post(ROOT, json=body), 201)
    assert any(v["rule_code"] == code and v["severity"] == "BLOCK_ERROR"
               for v in draft["feasibility"]["violations"])
    assert client.post(ROOT + "/" + draft["id"] + "/submit").status_code == 422


def test_draft_code_is_not_a_status(planning_api):
    client, _, _, _ = planning_api
    response = client.get(ROOT, params={"status": "Draft -0003"})
    assert response.status_code == 422


def katubedda_example():
    """The built-in Planning example in katubedda.ts crosses Main Street."""
    return {
        "draft_name": "Katubedda North LV Extension",
        "description": "One-pole LV ABC extension from P-105 to supply a new house.",
        "staged_elements": [
            {
                "element_type": "POLE",
                "code": "P-D01",
                "geometry": {
                    "type": "Point",
                    "coordinates": [
                        79.9012,
                        6.7983
                    ]
                },
                "properties": {
                    "feeder_code": "11kV-F04",
                    "pole_type": "SPUN_CONCRETE",
                    "height_meters": 10.0
                }
            },
            {
                "element_type": "CONDUCTOR",
                "code": "SPAN-105-D01",
                "properties": {
                    "start_pole_code": "P-105",
                    "end_pole_code": "P-D01",
                    "voltage_level": "400V_LV",
                    "conductor_type": "ABC_70MM"
                }
            },
            {
                "element_type": "METER",
                "code": "MTR-D01",
                "geometry": {
                    "type": "Point",
                    "coordinates": [
                        79.9013,
                        6.7984
                    ]
                },
                "properties": {
                    "transformer_code": "DT-0482",
                    "customer_name": "New Residence (Katubedda North)",
                    "account_no": "ACC-D001",
                    "contract_demand_kva": 5.0,
                    "tariff_category": "DOMESTIC"
                }
            }
        ]
    }


def katubedda_extension():
    """A second route on the near side of the road for tests requiring a clean PASS."""
    body = katubedda_example()
    body["staged_elements"][0]["geometry"]["coordinates"] = [79.9008, 6.7983]
    return body


def test_katubedda_example_submits_and_shows_road_warning_to_approver(planning_api):
    client, _, users, _ = planning_api
    body = katubedda_example()
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == "WARNING"
    warning, = report["violations"]
    assert warning["rule_code"] == "R-ROAD-CLEARANCE"
    assert warning["element_code"] == "SPAN-105-D01"
    assert warning["details"]["spatial_check"] == "ROAD_CROSSING"
    assert "Main Street" in warning["details"]["road_name"]
    draft = ok(client.post(ROOT, json=body), 201)
    path = f"{ROOT}/{draft['id']}"
    submitted = ok(client.post(path + "/submit"))
    assert submitted["status"] == "PENDING_APPROVAL"
    assert submitted["feasibility"] == report
    client.app.dependency_overrides[get_current_user] = lambda: users["SUPER_ADMIN"]
    assert ok(client.get(path))["feasibility"] == report
    assert ok(client.post(path + "/promote"))["status"] == "PROMOTED_LIVE"


def test_outside_road_map_warning_survives_submission(planning_api, monkeypatch):
    client, _, _, _ = planning_api
    # Keep a valid road extract, with the extension outside its bounds.
    monkeypatch.setattr("app.services.feasibility._road_index",
                        lambda _: [(79.0, 6.0, 79.1, 6.1, {})])
    draft = ok(client.post(ROOT, json=katubedda_example()), 201)
    report = draft["feasibility"]
    warning, = report["violations"]
    assert warning["details"]["spatial_check"] == "OUTSIDE_ROAD_MAP"
    assert "outside the road map" in warning["message"]
    submitted = ok(client.post(f"{ROOT}/{draft['id']}/submit"))
    assert submitted["status"] == "PENDING_APPROVAL"
    assert submitted["feasibility"] == report


def test_missing_road_data_still_prevents_submission(planning_api, monkeypatch):
    client, _, _, _ = planning_api
    monkeypatch.setattr("app.services.feasibility._road_index", lambda _: [])
    draft = ok(client.post(ROOT, json=katubedda_example()), 201)
    warning, = draft["feasibility"]["violations"]
    assert warning["details"]["spatial_check"] == "ROAD_MAP_UNAVAILABLE"
    assert "Road map unavailable" in warning["message"]
    assert client.post(f"{ROOT}/{draft['id']}/submit").status_code == 422


def test_road_notice_does_not_excuse_other_warnings(planning_api):
    client, db, _, _ = planning_api
    db.execute(text("""
        UPDATE electrical_rules SET severity='WARNING_NOTICE', threshold_value=10
        WHERE parameter_key='max_span_distance_meters'
    """))
    draft = ok(client.post(ROOT, json=katubedda_example()), 201)
    report = draft["feasibility"]
    assert report["overall"] == "WARNING"
    assert {v["rule_code"] for v in report["violations"]} == {"R-ROAD-CLEARANCE", "R-MAX-SPAN-45M"}
    path = f"{ROOT}/{draft['id']}"
    refused = client.post(path + "/submit")
    assert refused.status_code == 422 and refused.json()["error_code"] == "STATUTORY_RULE_VIOLATION"
    assert ok(client.get(path))["status"] == "STAGED_DRAFT"


@pytest.mark.parametrize("severity,expected", [("BLOCK_ERROR", 422), ("WARNING_NOTICE", 200)])
def test_configured_road_rule_keeps_its_code_and_severity(planning_api, severity, expected):
    client, db, _, _ = planning_api
    db.execute(text("""
        INSERT INTO electrical_rules (rule_code, rule_name, parameter_key, threshold_value, severity)
        VALUES ('LOCAL-ROAD', 'Check roads', 'allow_unverified_road_crossings', 0, :severity)
    """), {"severity": severity})
    draft = ok(client.post(ROOT, json=katubedda_example()), 201)
    violation, = draft["feasibility"]["violations"]
    assert (violation["rule_code"], violation["severity"]) == ("LOCAL-ROAD", severity)
    assert client.post(f"{ROOT}/{draft['id']}/submit").status_code == expected


def test_crossing_connected_spans_is_reported_once(planning_api):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    a, b = body["staged_elements"][:2]
    a["geometry"]["coordinates"] = [79.9002, 6.7977]
    b["geometry"]["coordinates"] = [79.9002, 6.7975]
    body["staged_elements"].extend([
        {"element_type": "POLE", "code": "CROSS-POLE",
         "geometry": {"type": "Point", "coordinates": [79.9004, 6.7977]},
         "properties": {"feeder_code": feeder}},
        {"element_type": "CONDUCTOR", "code": "CROSS-SPAN",
         "properties": {"start_pole_code": b["code"], "end_pole_code": "CROSS-POLE",
                        "voltage_level": "11kV", "conductor_type": "COPPER"}},
    ])
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == "WARNING"
    warning, = report["violations"]
    assert warning["rule_code"] == "R-CONDUCTOR-CROSSING"
    assert warning["details"]["spatial_check"] == "CONDUCTOR_CROSSING"
    draft = ok(client.post(ROOT, json=body), 201)
    submitted = ok(client.post(f"{ROOT}/{draft['id']}/submit"))
    assert submitted["status"] == "PENDING_APPROVAL"
    assert submitted["feasibility"] == report


def test_pole_spacing_uses_active_rule_and_checks_live_poles(planning_api):
    client, db, _, _ = planning_api
    body = katubedda_extension()
    body["staged_elements"][0]["geometry"]["coordinates"] = [79.90096, 6.7981]
    db.execute(text("""
        INSERT INTO electrical_rules (rule_code, rule_name, parameter_key, threshold_value)
        VALUES ('R-TEST-SPACING', 'Test minimum', 'min_pole_spacing_meters', 5)
    """))
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == "BLOCKED"
    violation, = report["violations"]
    assert violation["rule_code"] == "R-TEST-SPACING"
    assert violation["details"]["other_pole_code"] == "P-105"
    db.execute(text("UPDATE electrical_rules SET is_active=false WHERE rule_code='R-TEST-SPACING'"))
    assert ok(client.post("/planning/preview", json=body))["overall"] == "PASS"


@pytest.mark.parametrize("demand,expected", [
    (199.9, "PASS"), (200, "WARNING"), (250, "WARNING"), (250.1, "BLOCKED"),
])
def test_transformer_thresholds_use_unrounded_utilization(planning_api, demand, expected):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    body["staged_elements"][-1]["properties"]["contract_demand_kva"] = demand
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == expected
    if expected == "BLOCKED":
        assert report["violations"][0]["rule_code"] == "RULE-5-ADMD-OVERLOAD"


def test_unrounded_voltage_drop_and_partial_supply(planning_api):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    a, b, downstream, upstream, _, transformer, meter = body["staged_elements"]
    a["geometry"]["coordinates"] = [79.90004, 6.7975]
    b["geometry"]["coordinates"] = [79.89968, 6.7975]
    transformer["properties"].update(pole_code="P-103", rated_kva=500)
    for wire in (downstream, upstream):
        wire["properties"].update(voltage_level="400V_LV", conductor_type="ABC_50MM")
    # Both displays round to 6.0%, even though the limits fall between the two loads.
    for demand, expected in [(485.9, "PASS"), (486, "BLOCKED")]:
        meter["properties"]["contract_demand_kva"] = demand
        report = ok(client.post("/planning/preview", json=body))
        assert report["voltage_drop_pct"] == 6.0
        assert report["overall"] == expected
    # A second unsupplied LV branch must not hide the first branch's excessive drop.
    other = payload(feeder)["staged_elements"][:3]
    other[0]["geometry"]["coordinates"] = [79.9020, 6.798]
    other[1]["geometry"]["coordinates"] = [79.9022, 6.798]
    other[2]["properties"]["voltage_level"] = "400V_LV"
    body["staged_elements"].extend(other)
    report = ok(client.post("/planning/preview", json=body))
    assert report["overall"] == "BLOCKED" and report["voltage_drop_pct"] is None
    codes = {v["rule_code"]: v["element_code"] for v in report["violations"]}
    assert codes["R-MAX-VDROP-6PCT"] == downstream["code"]
    assert codes["LV_TRANSFORMER_SUPPLY"] == other[2]["code"]


def test_katubedda_span_review_and_live_gis(api_client, auth_headers):
    engineer = auth_headers("AREA_ENGINEER")
    admin = auth_headers("SUPER_ADMIN")
    root = "/api/v1" + ROOT
    body = katubedda_extension()
    draft = ok(api_client.post(root, headers=engineer, json=body), 201)
    path = root + "/" + draft["id"]
    assert draft["feasibility"]["overall"] == "PASS"
    assert draft["feasibility"]["max_span_meters"] == pytest.approx(31.3, abs=0.05)

    def visible_assets(draft_id=None):
        params = {"draft_id": draft_id} if draft_id else {}
        layers = ok(api_client.get("/api/v1/gis/layers", headers=engineer, params=params))
        return {(item["properties"]["asset_type"], item["properties"]["is_draft"])
                for item in layers["features"] if item["properties"].get("draft_id") == draft["id"]}

    types = {"POLE", "CONDUCTOR", "METER"}
    assert not visible_assets()
    assert visible_assets(draft["id"]) == {(kind, True) for kind in types}
    body["staged_elements"][0]["geometry"]["coordinates"][0] += 0.001
    report = ok(api_client.put(path, headers=engineer, json=body))["feasibility"]
    assert report["max_span_meters"] > 45 and report["overall"] == "BLOCKED"
    assert api_client.post(path + "/submit", headers=engineer).status_code == 422
    fixed = ok(api_client.put(path, headers=engineer, json=katubedda_extension()))
    assert fixed["feasibility"]["overall"] == "PASS"
    assert ok(api_client.post(path + "/submit", headers=engineer))["status"] == "PENDING_APPROVAL"
    for headers in (engineer, admin):
        refused = api_client.delete(path, headers=headers)
        assert refused.status_code == 409
        assert refused.json()["error_code"] == "INVALID_STATE_TRANSITION"
    assert ok(api_client.get(path, headers=engineer))["status"] == "PENDING_APPROVAL"
    ok(api_client.post(path + "/promote", headers=admin))
    assert visible_assets() == {(kind, False) for kind in types}
    assert api_client.delete(path, headers=admin).status_code == 409


def test_planning_access_and_draft_isolation(api_client, auth_headers):
    root = "/api/v1" + ROOT
    surveyor = auth_headers("FIELD_SURVEYOR")
    assert api_client.get(root, headers=surveyor).status_code == 403
    admin = auth_headers("SUPER_ADMIN")
    engineer = auth_headers("AREA_ENGINEER")
    body = katubedda_extension()
    first = ok(api_client.post(root, headers=admin, json=body), 201)
    path = root + "/" + first["id"]
    # The admin belongs to another area, so the draft is reported as missing.
    assert api_client.put(path, headers=engineer, json=body).status_code == 404
    assert api_client.delete(path, headers=engineer).status_code == 404
    second = payload("11kV-F04")
    other = ok(api_client.post(root, headers=engineer, json=second), 201)
    layers = ok(api_client.get("/api/v1/gis/layers", headers=engineer,
                               params={"draft_id": other["id"]}))
    draft_ids = {f["properties"]["draft_id"] for f in layers["features"]
                 if f["properties"]["is_draft"]}
    assert draft_ids == {other["id"]}


@pytest.mark.parametrize("name", ["rated_kva", "contract_demand_kva"])
@pytest.mark.parametrize("invalid", [
    -1, 0, "100", "text", True, MAX_PLANNING_KVA + 1, 1_000_000_000,
    float("nan"), float("inf"), float("-inf"),
])
def test_preview_invalid_kva(planning_api, name, invalid):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    props = next(e["properties"] for e in body["staged_elements"] if name in e["properties"])
    props[name] = invalid
    # Send raw JSON so the client does not reject non-finite numbers before FastAPI.
    response = client.post("/planning/preview", content=json.dumps(body),
                           headers={"Content-Type": "application/json"})
    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == "VALIDATION_ERROR"
    assert name in response.json()["detail"][0]["msg"]


@pytest.mark.parametrize("kind,name", [("SWITCH", "rated_current_amps"), ("POLE", "height_meters")])
@pytest.mark.parametrize("invalid", [False, "10", -1, 0])
def test_preview_invalid_optional_measurement(planning_api, kind, name, invalid):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    element = next(e for e in body["staged_elements"] if e["element_type"] == kind)
    element["properties"][name] = invalid
    response = client.post("/planning/preview", json=body)
    assert response.status_code == 422
    assert name in response.json()["detail"][0]["msg"]


@pytest.mark.parametrize("demand", [0.5, MAX_PLANNING_KVA])
def test_preview_accepts_upper_limit_and_fractional_demand(planning_api, demand):
    client, _, _, feeder = planning_api
    body = payload(feeder)
    connect_customer(body)
    for element in body["staged_elements"]:
        props = element["properties"]
        if element["element_type"] == "TRANSFORMER":
            props["rated_kva"] = MAX_PLANNING_KVA
        elif element["element_type"] == "METER":
            props["contract_demand_kva"] = demand
        elif element["element_type"] == "SWITCH":
            props["rated_current_amps"] = None
    ok(client.post("/planning/preview", json=body))
