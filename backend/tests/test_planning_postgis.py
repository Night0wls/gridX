"""Planning routes on a migrated, seeded PostGIS test database (SQLAlchemy 2)."""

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
         "geometry": {"type": "Point", "coordinates": [79.90, 6.80]},
         "properties": {"feeder_code": feeder, "status": "DAMAGED"}},
        {"element_type": "POLE", "code": b,
         "geometry": {"type": "Point", "coordinates": [79.9002, 6.80]},
         "properties": {"feeder_code": feeder}},
        {"element_type": "CONDUCTOR", "code": "C-" + key,
         "properties": {"start_pole_code": a, "end_pole_code": b,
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
        "geometry": {"type": "Point", "coordinates": [79.90025, 6.8]},
        "properties": {"transformer_code": transformer, "customer_name": "Test",
                       "account_no": "A-" + transformer, "contract_demand_kva": 5},
    })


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
    assert len(detail["elements"]["features"]) == 5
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
    assert promoted["promoted_elements_count"] == 6
    assert ok(client.get(path))["reviewed_by"] == admin.username
    assert db.scalar(text("SELECT count(*) FROM conductors WHERE draft_id=:id AND NOT is_draft"),
                     {"id": draft["id"]}) == 1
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
        "type": "LineString", "coordinates": [[79.9, 6.8], [79.9001, 6.80005], [79.9002, 6.8]]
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
