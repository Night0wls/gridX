"""PostGIS integration tests for operational areas, user updates and audit logs."""

from __future__ import annotations

from collections.abc import Callable
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

AuthHeaders = Callable[[str], dict[str, str]]


def _create_area(client: TestClient, headers: dict[str, str]) -> dict:
    suffix = uuid4().hex[:8].upper()
    response = client.post(
        "/api/v1/auth/areas",
        headers=headers,
        json={"code": f"AREA-{suffix}", "name": f"Test Area {suffix}"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_engineer(
    client: TestClient, headers: dict[str, str], area: str | None
) -> dict:
    suffix = uuid4().hex[:8]
    response = client.post(
        "/api/v1/auth/users",
        headers=headers,
        json={
            "username": f"eng_{suffix}",
            "email": f"eng_{suffix}@gridx.ceb.lk",
            "password": "Test-password-123",
            "role": "AREA_ENGINEER",
            "assigned_area": area,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _linked_area_id(db: Session, user_id: str) -> str | None:
    value = db.execute(
        text(
            "SELECT operational_area_id FROM users "
            "WHERE id = CAST(:user_id AS uuid)"
        ),
        {"user_id": user_id},
    ).scalar_one()
    return str(value) if value is not None else None


def test_migration_seeds_areas(
    api_client: TestClient, auth_headers: AuthHeaders
) -> None:
    response = api_client.get(
        "/api/v1/auth/areas", headers=auth_headers("FIELD_SURVEYOR")
    )
    assert response.status_code == 200
    assert "AREA-MORATUWA" in {area["code"] for area in response.json()}


def test_new_engineer_is_linked_to_declared_area(
    api_client: TestClient, db_session: Session, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("SUPER_ADMIN")
    area = _create_area(api_client, headers)
    user = _create_engineer(api_client, headers, area["name"])
    assert user["assigned_area"] == area["name"]
    assert _linked_area_id(db_session, user["id"]) == area["id"]


def test_new_user_without_area_is_unlinked(
    api_client: TestClient, db_session: Session, auth_headers: AuthHeaders
) -> None:
    user = _create_engineer(api_client, auth_headers("SUPER_ADMIN"), None)
    assert user["assigned_area"] is None
    assert _linked_area_id(db_session, user["id"]) is None


def test_update_user_reassigns_area_and_deactivates(
    api_client: TestClient, db_session: Session, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("SUPER_ADMIN")
    area = _create_area(api_client, headers)
    user = _create_engineer(api_client, headers, None)
    response = api_client.put(
        f"/api/v1/auth/users/{user['id']}",
        headers=headers,
        json={"assigned_area": area["name"], "is_active": False},
    )
    assert response.status_code == 200, response.text
    assert response.json()["assigned_area"] == area["name"]
    assert response.json()["is_active"] is False
    assert _linked_area_id(db_session, user["id"]) == area["id"]


def test_update_user_clears_area_only_when_null_is_sent(
    api_client: TestClient, db_session: Session, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("SUPER_ADMIN")
    area = _create_area(api_client, headers)
    user = _create_engineer(api_client, headers, area["name"])
    url = f"/api/v1/auth/users/{user['id']}"

    kept = api_client.put(url, headers=headers, json={"is_active": True})
    assert kept.status_code == 200, kept.text
    assert kept.json()["assigned_area"] == area["name"]

    cleared = api_client.put(url, headers=headers, json={"assigned_area": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["assigned_area"] is None
    assert _linked_area_id(db_session, user["id"]) is None


def test_area_name_is_limited_to_what_a_user_can_be_assigned(
    api_client: TestClient, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("SUPER_ADMIN")
    suffix = uuid4().hex[:8].upper()
    too_long = api_client.post(
        "/api/v1/auth/areas",
        headers=headers,
        json={"code": f"AREA-{suffix}", "name": "A" * 101},
    )
    assert too_long.status_code == 422

    longest = suffix + "A" * 92
    created = api_client.post(
        "/api/v1/auth/areas",
        headers=headers,
        json={"code": f"AREA-{suffix}", "name": longest},
    )
    assert created.status_code == 201, created.text
    assert _create_engineer(api_client, headers, longest)["assigned_area"] == longest


def test_duplicate_area_is_rejected(
    api_client: TestClient, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("SUPER_ADMIN")
    area = _create_area(api_client, headers)
    response = api_client.post(
        "/api/v1/auth/areas",
        headers=headers,
        json={"code": area["code"], "name": area["name"]},
    )
    assert response.status_code == 409


def test_audit_log_records_user_creation(
    api_client: TestClient, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("SUPER_ADMIN")
    user = _create_engineer(api_client, headers, None)
    response = api_client.get("/api/v1/auth/audit-logs", headers=headers)
    assert response.status_code == 200, response.text
    assert user["id"] in {entry["entity_id"] for entry in response.json()}


def test_area_engineer_cannot_use_admin_endpoints(
    api_client: TestClient, auth_headers: AuthHeaders
) -> None:
    headers = auth_headers("AREA_ENGINEER")
    create = api_client.post(
        "/api/v1/auth/areas",
        headers=headers,
        json={"code": "AREA-DENIED", "name": "Denied Area"},
    )
    audit = api_client.get("/api/v1/auth/audit-logs", headers=headers)
    assert create.status_code == 403
    assert audit.status_code == 403
