"""Database integration tests for the Electrical Rule Engine."""

from datetime import datetime
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.services import rules_service


BASE = "/api/v1/rules"

ROLE_EMAILS = {
    "SUPER_ADMIN": "admin@gridx.ceb.lk",
    "AREA_ENGINEER": "engineer@gridx.ceb.lk",
    "FIELD_SURVEYOR": "surveyor@gridx.ceb.lk",
}

SEEDED_RULES = {
    "R-MAX-SPAN-45M": 45.0,
    "R-MAX-VDROP-6PCT": 6.0,
    "R-VOLT-MATCH": 0.0,
    "R-TRANS-HEADROOM-80": 80.0,
    "R-PHASE-UNBALANCE-15": 15.0,
    "R-SYNC-OFFSET-3M": 3.0,
}


@pytest.fixture
def auth_headers(api_client):
    """Temporary local fixture until shared fixture approval."""

    def headers(role="SUPER_ADMIN"):
        response = api_client.post(
            "/api/v1/auth/login",
            json={
                "email": ROLE_EMAILS[role],
                "password": "password123",
            },
        )

        assert response.status_code == 200, response.text

        return {
            "Authorization": (
                f"Bearer {response.json()['access_token']}"
            )
        }

    return headers


@pytest.fixture
def rule_payload():
    suffix = uuid4().hex[:8]

    return {
        "rule_code": f"R-TEST-{suffix.upper()}",
        "rule_name": "Integration Test Rule",
        "description": "Temporary integration test rule.",
        "parameter_key": f"test_parameter_{suffix}",
        "threshold_value": 100.0,
        "unit": "%",
        "severity": "BLOCK_ERROR",
        "is_active": True,
    }


def assert_error(response, status, code):
    assert response.status_code == status, response.text
    assert response.json()["error_code"] == code


def get_audit(db_session, action, entity_id):
    return db_session.execute(
        text("""
            SELECT user_id, action, entity_type,
                   entity_id, details
            FROM audit_logs
            WHERE action = :action
              AND entity_id = CAST(:entity_id AS uuid)
            ORDER BY created_at DESC
        """),
        {
            "action": action,
            "entity_id": entity_id,
        },
    ).mappings().all()


# -------------------------------------------------
# Authentication and RBAC
# -------------------------------------------------


@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", BASE),
        ("GET", f"{BASE}/R-MAX-SPAN-45M"),
        ("POST", BASE),
        ("PUT", f"{BASE}/R-MAX-SPAN-45M"),
    ],
)
def test_authentication_required(
    api_client, method, path, rule_payload
):
    kwargs = {}

    if method == "POST":
        kwargs["json"] = rule_payload
    elif method == "PUT":
        kwargs["json"] = {"threshold_value": 42}

    response = api_client.request(
        method, path, **kwargs
    )

    assert_error(
        response, 401, "AUTH_TOKEN_MISSING"
    )


@pytest.mark.parametrize("role", ROLE_EMAILS)
def test_all_roles_can_list_rules(
    api_client, auth_headers, role
):
    response = api_client.get(
        BASE, headers=auth_headers(role)
    )

    assert response.status_code == 200

    rules = response.json()

    assert len(rules) == 6

    codes = [rule["rule_code"] for rule in rules]

    assert codes == sorted(codes)

    assert {
        rule["rule_code"]: rule["threshold_value"]
        for rule in rules
    } == SEEDED_RULES

    for rule in rules:
        assert isinstance(rule["description"], str)


@pytest.mark.parametrize("role", ROLE_EMAILS)
def test_all_roles_can_read_rule(
    api_client, auth_headers, role
):
    response = api_client.get(
        f"{BASE}/R-MAX-SPAN-45M",
        headers=auth_headers(role),
    )

    assert response.status_code == 200
    assert response.json()["threshold_value"] == 45.0


@pytest.mark.parametrize(
    "role", ["AREA_ENGINEER", "FIELD_SURVEYOR"]
)
def test_non_admin_cannot_create_rule(
    api_client, auth_headers, rule_payload, role
):
    response = api_client.post(
        BASE,
        headers=auth_headers(role),
        json=rule_payload,
    )

    assert_error(
        response, 403, "RBAC_PERMISSION_DENIED"
    )


@pytest.mark.parametrize(
    "role", ["AREA_ENGINEER", "FIELD_SURVEYOR"]
)
def test_non_admin_cannot_update_rule(
    api_client, auth_headers, role
):
    response = api_client.put(
        f"{BASE}/R-MAX-SPAN-45M",
        headers=auth_headers(role),
        json={"threshold_value": 42},
    )

    assert_error(
        response, 403, "RBAC_PERMISSION_DENIED"
    )


# -------------------------------------------------
# Read operations
# -------------------------------------------------


def test_get_rule_by_uuid(api_client, auth_headers):
    headers = auth_headers()

    first = api_client.get(
        f"{BASE}/R-MAX-SPAN-45M",
        headers=headers,
    )

    assert first.status_code == 200

    rule = first.json()

    second = api_client.get(
        f"{BASE}/{rule['id']}",
        headers=headers,
    )

    assert second.status_code == 200
    assert second.json() == rule


@pytest.mark.parametrize(
    "identifier",
    ["R-NONEXISTENT", str(uuid4())],
)
def test_unknown_rule(
    api_client, auth_headers, identifier
):
    response = api_client.get(
        f"{BASE}/{identifier}",
        headers=auth_headers(),
    )

    assert_error(
        response, 404, "ENTITY_NOT_FOUND"
    )


def test_null_description_returns_empty_string(
    api_client, auth_headers, db_session
):
    db_session.execute(
        text("""
            UPDATE electrical_rules
            SET description = NULL
            WHERE rule_code = 'R-MAX-SPAN-45M'
        """)
    )

    db_session.commit()

    response = api_client.get(
        f"{BASE}/R-MAX-SPAN-45M",
        headers=auth_headers(),
    )

    assert response.status_code == 200
    assert response.json()["description"] == ""


# -------------------------------------------------
# Rule creation
# -------------------------------------------------


def test_admin_creates_rule(
    api_client, auth_headers,
    rule_payload, db_session
):
    headers = auth_headers()

    response = api_client.post(
        BASE,
        headers=headers,
        json=rule_payload,
    )

    assert response.status_code == 201, response.text

    rule = response.json()

    for key, value in rule_payload.items():
        assert rule[key] == value

    assert rule["id"]
    assert rule["updated_at"]

    row = db_session.execute(
        text("""
            SELECT rule_code, threshold_value,
                   created_by
            FROM electrical_rules
            WHERE id = CAST(:id AS uuid)
        """),
        {"id": rule["id"]},
    ).mappings().one()

    assert row["rule_code"] == rule_payload["rule_code"]
    assert row["threshold_value"] == 100.0

    profile = api_client.get(
        "/api/v1/auth/me", headers=headers
    ).json()

    assert str(row["created_by"]) == profile["id"]

    audit = get_audit(
        db_session, "CREATE_RULE", rule["id"]
    )

    assert len(audit) == 1
    assert audit[0]["entity_type"] == "ELECTRICAL_RULE"
    assert str(audit[0]["user_id"]) == profile["id"]
    assert audit[0]["details"] == rule_payload

    fetched = api_client.get(
        f"{BASE}/{rule['id']}",
        headers=headers,
    )

    assert fetched.status_code == 200
    assert fetched.json() == rule


@pytest.mark.parametrize(
    "field,value",
    [
        ("rule_code", "R-MAX-SPAN-45M"),
        ("parameter_key", "max_span_distance_meters"),
    ],
)
def test_duplicate_rule_rejected(
    api_client, auth_headers,
    rule_payload, field, value
):
    rule_payload[field] = value

    response = api_client.post(
        BASE,
        headers=auth_headers(),
        json=rule_payload,
    )

    assert_error(
        response, 409, "ENTITY_CONFLICT"
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("rule_code", "invalid-code"),
        ("rule_code", "R-" + "A" * 31),
        ("rule_name", ""),
        ("rule_name", "A" * 101),
        ("parameter_key", ""),
        ("parameter_key", "A" * 51),
        ("threshold_value", -1),
        ("threshold_value", "NaN"),
        ("threshold_value", "Infinity"),
        ("threshold_value", None),
        ("severity", "INVALID"),
        ("unit", "A" * 31),
        ("unexpected_field", "invalid"),
    ],
)
def test_create_validation(
    api_client, auth_headers,
    rule_payload, field, value
):
    rule_payload[field] = value

    response = api_client.post(
        BASE,
        headers=auth_headers(),
        json=rule_payload,
    )

    assert_error(
        response, 422, "VALIDATION_ERROR"
    )


# -------------------------------------------------
# Rule updates
# -------------------------------------------------


def test_admin_updates_rule_and_audit(
    api_client, auth_headers, db_session
):
    headers = auth_headers()
    path = f"{BASE}/R-MAX-SPAN-45M"

    before_response = api_client.get(
        path, headers=headers
    )

    assert before_response.status_code == 200

    before = before_response.json()

    changes = {
        "threshold_value": 42.0,
        "severity": "WARNING_NOTICE",
        "is_active": False,
    }

    response = api_client.put(
        path,
        headers=headers,
        json=changes,
    )

    assert response.status_code == 200, response.text

    after = response.json()

    for field, value in changes.items():
        assert after[field] == value

    for field in (
        "id", "rule_code", "parameter_key",
        "unit", "rule_name", "description",
    ):
        assert after[field] == before[field]

    assert datetime.fromisoformat(
        after["updated_at"]
    ) > datetime.fromisoformat(
        before["updated_at"]
    )

    audit = get_audit(
        db_session, "UPDATE_RULE", after["id"]
    )

    assert len(audit) == 1

    details = audit[0]["details"]

    assert details["rule_code"] == before["rule_code"]

    assert details["old_values"] == {
        field: before[field] for field in changes
    }

    assert details["new_values"] == changes

    profile = api_client.get(
        "/api/v1/auth/me", headers=headers
    ).json()

    assert str(audit[0]["user_id"]) == profile["id"]

    row = db_session.execute(
        text("""
            SELECT threshold_value, is_active
            FROM electrical_rules
            WHERE id = CAST(:id AS uuid)
        """),
        {"id": after["id"]},
    ).mappings().one()

    assert row["threshold_value"] == 42.0
    assert row["is_active"] is False


def test_update_rule_by_uuid(
    api_client, auth_headers
):
    headers = auth_headers()

    response = api_client.get(
        f"{BASE}/R-MAX-SPAN-45M",
        headers=headers,
    )

    assert response.status_code == 200

    rule = response.json()

    response = api_client.put(
        f"{BASE}/{rule['id']}",
        headers=headers,
        json={
            "rule_name": "Updated Test Name",
            "description": "Updated description",
        },
    )

    assert response.status_code == 200

    updated = response.json()

    assert updated["rule_name"] == "Updated Test Name"
    assert updated["description"] == "Updated description"
    assert updated["threshold_value"] == 45.0


def test_update_unknown_rule(
    api_client, auth_headers
):
    response = api_client.put(
        f"{BASE}/{uuid4()}",
        headers=auth_headers(),
        json={"threshold_value": 42},
    )

    assert_error(
        response, 404, "ENTITY_NOT_FOUND"
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("rule_code", "R-CHANGED"),
        ("parameter_key", "changed_parameter"),
        ("unit", "km"),
        ("threshold_value", -1),
        ("threshold_value", None),
        ("threshold_value", "NaN"),
        ("severity", "INVALID"),
        ("severity", None),
        ("is_active", None),
        ("rule_name", ""),
        ("description", None),
    ],
)
def test_invalid_update_rejected(
    api_client, auth_headers,
    db_session, field, value
):
    headers = auth_headers()
    path = f"{BASE}/R-MAX-SPAN-45M"

    before = api_client.get(
        path, headers=headers
    ).json()

    response = api_client.put(
        path,
        headers=headers,
        json={field: value},
    )

    assert_error(
        response, 422, "VALIDATION_ERROR"
    )

    after = api_client.get(
        path, headers=headers
    ).json()

    assert after == before

    assert get_audit(
        db_session, "UPDATE_RULE", before["id"]
    ) == []


# -------------------------------------------------
# Transactional audit protection
# -------------------------------------------------


def fail_audit(*args, **kwargs):
    raise RuntimeError("Simulated audit failure")


def test_create_rolls_back_if_audit_fails(
    api_client, auth_headers, rule_payload,
    db_session, monkeypatch
):
    headers = auth_headers()

    monkeypatch.setattr(
        rules_service, "write_audit_log", fail_audit
    )

    with pytest.raises(
        RuntimeError, match="Simulated audit failure"
    ):
        api_client.post(
            BASE,
            headers=headers,
            json=rule_payload,
        )

    count = db_session.execute(
        text("""
            SELECT COUNT(*)
            FROM electrical_rules
            WHERE rule_code = :code
        """),
        {"code": rule_payload["rule_code"]},
    ).scalar_one()

    assert count == 0


def test_update_rolls_back_if_audit_fails(
    api_client, auth_headers,
    db_session, monkeypatch
):
    headers = auth_headers()
    path = f"{BASE}/R-MAX-SPAN-45M"

    before = api_client.get(
        path, headers=headers
    ).json()

    monkeypatch.setattr(
        rules_service, "write_audit_log", fail_audit
    )

    with pytest.raises(
        RuntimeError, match="Simulated audit failure"
    ):
        api_client.put(
            path,
            headers=headers,
            json={"threshold_value": 42},
        )

    after = api_client.get(
        path, headers=headers
    ).json()

    assert after == before

    assert get_audit(
        db_session, "UPDATE_RULE", before["id"]
    ) == []
