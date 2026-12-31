"""Authentication integration tests using isolated PostgreSQL."""

import secrets

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.db.session import get_db, sqlalchemy_database_url
from app.main import create_app


BASE = "/api/v1/auth"


@pytest.fixture(scope="module")
def test_engine():
    settings = Settings()

    if not settings.TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL is not configured")

    test_url = make_url(
        sqlalchemy_database_url(settings.TEST_DATABASE_URL)
    )
    dev_url = make_url(
        sqlalchemy_database_url(settings.DATABASE_URL)
    )

    # Never allow integration tests against development data.
    assert test_url.database == "gridx_test"
    assert test_url.database != dev_url.database
    assert test_url.host in {"localhost", "127.0.0.1", "db"}

    engine = create_engine(
        test_url,
        pool_pre_ping=True,
        connect_args={"connect_timeout": 5},
    )

    try:
        with engine.connect() as connection:
            actual_database = connection.execute(
                text("SELECT current_database()")
            ).scalar_one()

            assert actual_database == "gridx_test"

        yield engine

    finally:
        engine.dispose()


@pytest.fixture
def db_connection(test_engine):
    connection = test_engine.connect()
    transaction = connection.begin()

    try:
        yield connection

    finally:
        if transaction.is_active:
            transaction.rollback()

        connection.close()


@pytest.fixture
def client(db_connection):
    test_settings = Settings(
        MOCK_MODE=False,
        SECRET_KEY=secrets.token_urlsafe(48),
        DATABASE_URL=Settings().TEST_DATABASE_URL,
    )

    app = create_app(test_settings)

    TestSession = sessionmaker(
        bind=db_connection,
        autoflush=False,
        join_transaction_mode="create_savepoint",
    )

    def override_get_db():
        with TestSession() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db

    try:
        with TestClient(app) as test_client:
            yield test_client

    finally:
        app.dependency_overrides.clear()


def login(client, email, password="password123"):
    return client.post(
        f"{BASE}/login",
        json={
            "email": email,
            "password": password,
        },
    )


def auth_headers(client, email="admin@gridx.ceb.lk"):
    response = login(client, email)

    assert response.status_code == 200

    return {
        "Authorization":
            f"Bearer {response.json()['access_token']}"
    }


def test_database_isolation(db_connection):
    database = db_connection.execute(
        text("SELECT current_database()")
    ).scalar_one()

    assert database == "gridx_test"


@pytest.mark.parametrize(
    "email,expected_role",
    [
        ("admin@gridx.ceb.lk", "SUPER_ADMIN"),
        ("engineer@gridx.ceb.lk", "AREA_ENGINEER"),
        ("surveyor@gridx.ceb.lk", "FIELD_SURVEYOR"),
    ],
)
def test_valid_login(client, email, expected_role):
    response = login(client, email)

    assert response.status_code == 200

    body = response.json()

    assert body["role"] == expected_role
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["user_id"]
    assert body["expires_at"]
    assert "hashed_password" not in body
    assert "password" not in body


def test_wrong_password(client):
    response = login(
        client,
        "admin@gridx.ceb.lk",
        "incorrect-password",
    )

    assert response.status_code == 401
    assert response.json()["error_code"] == (
        "AUTH_INVALID_CREDENTIALS"
    )


def test_unknown_email(client):
    response = login(
        client,
        "nonexistent@gridx.ceb.lk",
    )

    assert response.status_code == 401
    assert response.json()["error_code"] == (
        "AUTH_INVALID_CREDENTIALS"
    )


def test_me_requires_authentication(client):
    response = client.get(f"{BASE}/me")

    assert response.status_code == 401


def test_invalid_token(client):
    response = client.get(
        f"{BASE}/me",
        headers={
            "Authorization": "Bearer invalid-token"
        },
    )

    assert response.status_code == 401


def test_authenticated_user_profile(client):
    headers = auth_headers(client)

    response = client.get(
        f"{BASE}/me",
        headers=headers,
    )

    assert response.status_code == 200

    body = response.json()

    assert body["email"] == "admin@gridx.ceb.lk"
    assert body["role"] == "SUPER_ADMIN"
    assert body["is_active"] is True
    assert body["presence"] == "ONLINE"
    assert "hashed_password" not in body
    assert "password" not in body


def test_heartbeat_requires_authentication(client):
    response = client.post(f"{BASE}/heartbeat")

    assert response.status_code == 401


def test_heartbeat_updates_last_seen(
    client, db_connection
):
    headers = auth_headers(client)

    # Simulate activity from five minutes ago.
    db_connection.execute(
        text("""
            UPDATE users
            SET last_seen =
                CURRENT_TIMESTAMP - INTERVAL '5 minutes'
            WHERE email = :email
        """),
        {"email": "admin@gridx.ceb.lk"},
    )

    before = db_connection.execute(
        text("""
            SELECT last_seen
            FROM users
            WHERE email = :email
        """),
        {"email": "admin@gridx.ceb.lk"},
    ).scalar_one()

    response = client.post(
        f"{BASE}/heartbeat",
        headers=headers,
    )

    assert response.status_code == 204
    assert response.content == b""

    after = db_connection.execute(
        text("""
            SELECT last_seen
            FROM users
            WHERE email = :email
        """),
        {"email": "admin@gridx.ceb.lk"},
    ).scalar_one()

    assert after > before


@pytest.mark.parametrize(
    "last_seen_sql,expected_presence",
    [
        (
            "CURRENT_TIMESTAMP - INTERVAL '30 seconds'",
            "ONLINE",
        ),
        (
            "CURRENT_TIMESTAMP - INTERVAL '120 seconds'",
            "OFFLINE",
        ),
        (
            "NULL",
            "UNKNOWN",
        ),
    ],
)
def test_user_presence(
    client,
    db_connection,
    last_seen_sql,
    expected_presence,
):
    headers = auth_headers(client)

    # These SQL expressions are fixed test constants.
    db_connection.execute(
        text(f"""
            UPDATE users
            SET last_seen = {last_seen_sql}
            WHERE email = :email
        """),
        {"email": "admin@gridx.ceb.lk"},
    )

    response = client.get(
        f"{BASE}/me",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["presence"] == expected_presence


def test_heartbeat_restores_online_presence(
    client, db_connection
):
    headers = auth_headers(client)

    db_connection.execute(
        text("""
            UPDATE users
            SET last_seen =
                CURRENT_TIMESTAMP - INTERVAL '5 minutes'
            WHERE email = :email
        """),
        {"email": "admin@gridx.ceb.lk"},
    )

    response = client.get(
        f"{BASE}/me",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["presence"] == "OFFLINE"

    response = client.post(
        f"{BASE}/heartbeat",
        headers=headers,
    )

    assert response.status_code == 204

    response = client.get(
        f"{BASE}/me",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["presence"] == "ONLINE"


@pytest.fixture
def new_user_payload():
    suffix = secrets.token_hex(4)

    return {
        "username": f"test_user_{suffix}",
        "email": f"test_{suffix}@gridx.ceb.lk",
        "password": "TestPassword123!",
        "role": "AREA_ENGINEER",
        "assigned_area": "Test Area",
        "is_active": True,
    }


def test_list_users_requires_authentication(client):
    response = client.get(f"{BASE}/users")

    assert response.status_code == 401


def test_admin_can_list_users(client):
    headers = auth_headers(client)

    response = client.get(
        f"{BASE}/users",
        headers=headers,
    )

    assert response.status_code == 200

    users = response.json()

    assert len(users) >= 3

    roles = {user["role"] for user in users}

    assert {
        "SUPER_ADMIN",
        "AREA_ENGINEER",
        "FIELD_SURVEYOR",
    }.issubset(roles)

    usernames = [user["username"] for user in users]

    assert usernames == sorted(usernames)

    for user in users:
        assert "hashed_password" not in user
        assert "password" not in user


@pytest.mark.parametrize(
    "email",
    [
        "engineer@gridx.ceb.lk",
        "surveyor@gridx.ceb.lk",
    ],
)
def test_non_admin_cannot_list_users(client, email):
    headers = auth_headers(client, email)

    response = client.get(
        f"{BASE}/users",
        headers=headers,
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == (
        "RBAC_PERMISSION_DENIED"
    )


def test_create_user_requires_authentication(
    client, new_user_payload
):
    response = client.post(
        f"{BASE}/users",
        json=new_user_payload,
    )

    assert response.status_code == 401


@pytest.mark.parametrize(
    "email",
    [
        "engineer@gridx.ceb.lk",
        "surveyor@gridx.ceb.lk",
    ],
)
def test_non_admin_cannot_create_user(
    client, email, new_user_payload
):
    headers = auth_headers(client, email)

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=new_user_payload,
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == (
        "RBAC_PERMISSION_DENIED"
    )


def test_admin_can_create_user(
    client, new_user_payload, db_connection
):
    from app.core.security import verify_password

    headers = auth_headers(client)

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=new_user_payload,
    )

    assert response.status_code == 201

    body = response.json()

    assert body["id"]
    assert body["username"] == new_user_payload["username"]
    assert body["email"] == new_user_payload["email"]
    assert body["role"] == "AREA_ENGINEER"
    assert body["assigned_area"] == "Test Area"
    assert body["is_active"] is True
    assert body["last_login"] is None
    assert body["last_seen"] is None
    assert body["presence"] == "UNKNOWN"

    assert "password" not in body
    assert "hashed_password" not in body

    stored_hash = db_connection.execute(
        text("""
            SELECT hashed_password
            FROM users
            WHERE email = :email
        """),
        {"email": new_user_payload["email"]},
    ).scalar_one()

    assert stored_hash != new_user_payload["password"]

    assert verify_password(
        new_user_payload["password"],
        stored_hash,
    )


@pytest.mark.parametrize(
    "duplicate_field",
    ["username", "email"],
)
def test_duplicate_user_rejected(
    client, new_user_payload, duplicate_field
):
    headers = auth_headers(client)

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=new_user_payload,
    )

    assert response.status_code == 201

    duplicate = new_user_payload.copy()

    suffix = secrets.token_hex(4)

    if duplicate_field == "username":
        duplicate["email"] = f"other_{suffix}@gridx.ceb.lk"
    else:
        duplicate["username"] = f"other_{suffix}"

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=duplicate,
    )

    assert response.status_code == 409
    assert response.json()["error_code"] == (
        "ENTITY_CONFLICT"
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("password", "short"),
        ("password", " " * 8),
        ("password", " \t\n " * 2),
        ("password", "a" * 73),
        ("password", "é" * 37),
        ("email", "invalid-email"),
        ("username", "invalid username"),
        ("role", "INVALID_ROLE"),
    ],
)
def test_create_user_validation(
    client, new_user_payload, field, value
):
    headers = auth_headers(client)

    payload = new_user_payload.copy()
    payload[field] = value

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=payload,
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == (
        "VALIDATION_ERROR"
    )


@pytest.mark.parametrize(
    "password",
    ["TestPassword123!", "  password  ", "password"],
)
def test_created_user_can_login(
    client, new_user_payload, password
):
    headers = auth_headers(client)
    new_user_payload["password"] = password

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=new_user_payload,
    )

    assert response.status_code == 201

    created_user = response.json()

    if password != password.strip():
        trimmed_login = login(
            client, new_user_payload["email"], password.strip()
        )
        assert trimmed_login.status_code == 401

    response = login(
        client,
        new_user_payload["email"],
        new_user_payload["password"],
    )

    assert response.status_code == 200

    body = response.json()

    assert body["user_id"] == created_user["id"]
    assert body["role"] == "AREA_ENGINEER"

    new_headers = {
        "Authorization":
            f"Bearer {body['access_token']}"
    }

    response = client.get(
        f"{BASE}/me",
        headers=new_headers,
    )

    assert response.status_code == 200
    assert response.json()["id"] == created_user["id"]


def test_disabled_user_cannot_login(
    client, new_user_payload
):
    headers = auth_headers(client)

    payload = new_user_payload.copy()
    payload["is_active"] = False

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=payload,
    )

    assert response.status_code == 201
    assert response.json()["is_active"] is False

    response = login(
        client,
        payload["email"],
        payload["password"],
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == (
        "AUTH_ACCOUNT_DISABLED"
    )


def get_user_id(db_connection, email):
    return str(
        db_connection.execute(
            text("""
                SELECT id
                FROM users
                WHERE email = :email
            """),
            {"email": email},
        ).scalar_one()
    )


def test_role_change_requires_authentication(
    client, db_connection
):
    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    response = client.put(
        f"{BASE}/users/{target_id}/role",
        json={"role": "SUPER_ADMIN"},
    )

    assert response.status_code == 401


@pytest.mark.parametrize(
    "email",
    [
        "engineer@gridx.ceb.lk",
        "surveyor@gridx.ceb.lk",
    ],
)
def test_role_change_rejects_non_admin(
    client, db_connection, email
):
    headers = auth_headers(client, email)

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    response = client.put(
        f"{BASE}/users/{target_id}/role",
        headers=headers,
        json={"role": "SUPER_ADMIN"},
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == (
        "RBAC_PERMISSION_DENIED"
    )


def test_role_change_rejects_self_update(
    client, db_connection
):
    headers = auth_headers(client)

    admin_id = get_user_id(
        db_connection,
        "admin@gridx.ceb.lk",
    )

    response = client.put(
        f"{BASE}/users/{admin_id}/role",
        headers=headers,
        json={"role": "AREA_ENGINEER"},
    )

    assert response.status_code == 409
    assert response.json()["error_code"] == (
        "INVALID_STATE_TRANSITION"
    )


def test_role_change_unknown_user(client):
    from uuid import uuid4

    headers = auth_headers(client)

    response = client.put(
        f"{BASE}/users/{uuid4()}/role",
        headers=headers,
        json={"role": "FIELD_SURVEYOR"},
    )

    assert response.status_code == 404
    assert response.json()["error_code"] == (
        "ENTITY_NOT_FOUND"
    )


def test_role_change_invalid_role(
    client, db_connection
):
    headers = auth_headers(client)

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    response = client.put(
        f"{BASE}/users/{target_id}/role",
        headers=headers,
        json={"role": "INVALID_ROLE"},
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == (
        "VALIDATION_ERROR"
    )


def test_role_change_success(
    client, db_connection
):
    headers = auth_headers(client)

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    response = client.put(
        f"{BASE}/users/{target_id}/role",
        headers=headers,
        json={"role": "FIELD_SURVEYOR"},
    )

    assert response.status_code == 200

    body = response.json()

    assert body["id"] == target_id
    assert body["role"] == "FIELD_SURVEYOR"
    assert "password" not in body
    assert "hashed_password" not in body

    stored_role = db_connection.execute(
        text("""
            SELECT CAST(role AS text)
            FROM users
            WHERE id = CAST(:id AS uuid)
        """),
        {"id": target_id},
    ).scalar_one()

    assert stored_role == "FIELD_SURVEYOR"


def test_role_change_existing_jwt_permissions(
    client, db_connection
):
    admin_headers = auth_headers(client)

    engineer_headers = auth_headers(
        client,
        "engineer@gridx.ceb.lk",
    )

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    # Engineer initially has no admin permissions.
    response = client.get(
        f"{BASE}/users",
        headers=engineer_headers,
    )

    assert response.status_code == 403

    # Promote engineer to SUPER_ADMIN.
    response = client.put(
        f"{BASE}/users/{target_id}/role",
        headers=admin_headers,
        json={"role": "SUPER_ADMIN"},
    )

    assert response.status_code == 200

    # Existing JWT must reflect the current role.
    response = client.get(
        f"{BASE}/me",
        headers=engineer_headers,
    )

    assert response.status_code == 200
    assert response.json()["role"] == "SUPER_ADMIN"

    response = client.get(
        f"{BASE}/users",
        headers=engineer_headers,
    )

    assert response.status_code == 200

    # Restore the original role using the username.
    response = client.put(
        f"{BASE}/users/kavindu_engineer/role",
        headers=admin_headers,
        json={"role": "AREA_ENGINEER"},
    )

    assert response.status_code == 200
    assert response.json()["role"] == "AREA_ENGINEER"

    # Old JWT must no longer grant admin permissions.
    response = client.get(
        f"{BASE}/users",
        headers=engineer_headers,
    )

    assert response.status_code == 403

    response = client.get(
        f"{BASE}/me",
        headers=engineer_headers,
    )

    assert response.status_code == 200
    assert response.json()["role"] == "AREA_ENGINEER"


def test_role_change_preserves_active_admin(
    client, db_connection
):
    headers = auth_headers(client)

    admin_id = get_user_id(
        db_connection,
        "admin@gridx.ceb.lk",
    )

    before = db_connection.execute(
        text("""
            SELECT COUNT(*)
            FROM users
            WHERE role = 'SUPER_ADMIN'
            AND is_active = TRUE
        """)
    ).scalar_one()

    assert before == 1

    response = client.put(
        f"{BASE}/users/{admin_id}/role",
        headers=headers,
        json={"role": "FIELD_SURVEYOR"},
    )

    assert response.status_code == 409

    after = db_connection.execute(
        text("""
            SELECT COUNT(*)
            FROM users
            WHERE role = 'SUPER_ADMIN'
            AND is_active = TRUE
        """)
    ).scalar_one()

    assert after == 1


def test_create_user_audit_record(
    client, db_connection, new_user_payload
):
    headers = auth_headers(client)

    admin_id = get_user_id(
        db_connection,
        "admin@gridx.ceb.lk",
    )

    response = client.post(
        f"{BASE}/users",
        headers=headers,
        json=new_user_payload,
    )

    assert response.status_code == 201

    target_id = response.json()["id"]

    audit = db_connection.execute(
        text("""
            SELECT
                user_id,
                action,
                entity_type,
                entity_id,
                details
            FROM audit_logs
            WHERE action = 'CREATE_USER'
            AND entity_id = CAST(:id AS uuid)
        """),
        {"id": target_id},
    ).mappings().one()

    assert str(audit["user_id"]) == admin_id
    assert str(audit["entity_id"]) == target_id
    assert audit["entity_type"] == "USER"
    assert audit["action"] == "CREATE_USER"

    details = audit["details"]

    assert details["username"] == new_user_payload["username"]
    assert details["email"] == new_user_payload["email"]
    assert details["role"] == "AREA_ENGINEER"

    assert "password" not in details
    assert "hashed_password" not in details
    assert new_user_payload["password"] not in str(details)


def test_role_change_audit_record(
    client, db_connection
):
    headers = auth_headers(client)

    admin_id = get_user_id(
        db_connection,
        "admin@gridx.ceb.lk",
    )

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    response = client.put(
        f"{BASE}/users/{target_id}/role",
        headers=headers,
        json={"role": "FIELD_SURVEYOR"},
    )

    assert response.status_code == 200

    audit = db_connection.execute(
        text("""
            SELECT
                user_id,
                action,
                entity_type,
                entity_id,
                details
            FROM audit_logs
            WHERE action = 'UPDATE_USER_ROLE'
            AND entity_id = CAST(:id AS uuid)
        """),
        {"id": target_id},
    ).mappings().one()

    assert str(audit["user_id"]) == admin_id
    assert str(audit["entity_id"]) == target_id
    assert audit["entity_type"] == "USER"
    assert audit["action"] == "UPDATE_USER_ROLE"

    details = audit["details"]

    assert details["username"] == "kavindu_engineer"
    assert details["old_role"] == "AREA_ENGINEER"
    assert details["new_role"] == "FIELD_SURVEYOR"


def test_role_change_rejected_request_no_audit(
    client, db_connection
):
    headers = auth_headers(
        client,
        "engineer@gridx.ceb.lk",
    )

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    before = db_connection.execute(
        text("""
            SELECT COUNT(*)
            FROM audit_logs
            WHERE action = 'UPDATE_USER_ROLE'
        """)
    ).scalar_one()

    response = client.put(
        f"{BASE}/users/{target_id}/role",
        headers=headers,
        json={"role": "SUPER_ADMIN"},
    )

    assert response.status_code == 403

    after = db_connection.execute(
        text("""
            SELECT COUNT(*)
            FROM audit_logs
            WHERE action = 'UPDATE_USER_ROLE'
        """)
    ).scalar_one()

    assert after == before

    role = db_connection.execute(
        text("""
            SELECT CAST(role AS text)
            FROM users
            WHERE id = CAST(:id AS uuid)
        """),
        {"id": target_id},
    ).scalar_one()

    assert role == "AREA_ENGINEER"


@pytest.mark.parametrize(
    "endpoint,method",
    [
        ("/me", "GET"),
        ("/heartbeat", "POST"),
    ],
)
def test_disabled_user_existing_token(
    client, db_connection, endpoint, method
):
    headers = auth_headers(
        client,
        "engineer@gridx.ceb.lk",
    )

    # Disable the account after issuing its JWT.
    db_connection.execute(
        text("""
            UPDATE users
            SET is_active = FALSE
            WHERE email = :email
        """),
        {"email": "engineer@gridx.ceb.lk"},
    )

    response = client.request(
        method,
        f"{BASE}{endpoint}",
        headers=headers,
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == (
        "AUTH_ACCOUNT_DISABLED"
    )


def test_create_user_audit_failure_rollback(
    client,
    db_connection,
    new_user_payload,
    monkeypatch,
):
    from app.services import auth_service

    headers = auth_headers(client)

    def fail_audit(*args, **kwargs):
        raise RuntimeError("Simulated audit failure")

    monkeypatch.setattr(
        auth_service,
        "write_audit_log",
        fail_audit,
    )

    # TestClient normally re-raises unexpected server
    # exceptions instead of returning an HTTP response.
    with pytest.raises(
        RuntimeError,
        match="Simulated audit failure",
    ):
        client.post(
            f"{BASE}/users",
            headers=headers,
            json=new_user_payload,
        )

    remaining_users = db_connection.execute(
        text("""
            SELECT COUNT(*)
            FROM users
            WHERE email = :email
        """),
        {"email": new_user_payload["email"]},
    ).scalar_one()

    assert remaining_users == 0


def test_role_change_audit_failure_rollback(
    client,
    db_connection,
    monkeypatch,
):
    from app.services import auth_service

    headers = auth_headers(client)

    target_id = get_user_id(
        db_connection,
        "engineer@gridx.ceb.lk",
    )

    def fail_audit(*args, **kwargs):
        raise RuntimeError("Simulated audit failure")

    monkeypatch.setattr(
        auth_service,
        "write_audit_log",
        fail_audit,
    )

    with pytest.raises(
        RuntimeError,
        match="Simulated audit failure",
    ):
        client.put(
            f"{BASE}/users/{target_id}/role",
            headers=headers,
            json={"role": "SUPER_ADMIN"},
        )

    stored_role = db_connection.execute(
        text("""
            SELECT CAST(role AS text)
            FROM users
            WHERE id = CAST(:id AS uuid)
        """),
        {"id": target_id},
    ).scalar_one()

    assert stored_role == "AREA_ENGINEER"


def test_expired_jwt(client, db_connection):
    from datetime import timedelta
    from app.core.security import create_access_token

    user_id = get_user_id(
        db_connection,
        "admin@gridx.ceb.lk",
    )

    token = create_access_token(
        user_id=user_id,
        username="hasindu_admin",
        role="SUPER_ADMIN",
        expires_delta=timedelta(seconds=-60),
        app_settings=client.app.state.settings,
    )

    response = client.get(
        f"{BASE}/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["error_code"] == (
        "AUTH_TOKEN_EXPIRED"
    )


def test_tampered_jwt(client):
    headers = auth_headers(client)

    token = headers["Authorization"].split(" ", 1)[1]

    header, payload, signature = token.split(".")

    replacement = "A" if signature[0] != "A" else "B"

    tampered_signature = replacement + signature[1:]

    tampered_token = (
        f"{header}.{payload}.{tampered_signature}"
    )

    response = client.get(
        f"{BASE}/me",
        headers={
            "Authorization": f"Bearer {tampered_token}"
        },
    )

    assert response.status_code == 401
    assert response.json()["error_code"] == (
        "AUTH_TOKEN_INVALID"
    )


def test_jwt_for_nonexistent_user(client):
    from uuid import uuid4
    from app.core.security import create_access_token

    token = create_access_token(
        user_id=uuid4(),
        username="nonexistent_user",
        role="SUPER_ADMIN",
        app_settings=client.app.state.settings,
    )

    response = client.get(
        f"{BASE}/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 401
    assert response.json()["error_code"] == (
        "AUTH_TOKEN_INVALID"
    )


@pytest.mark.parametrize(
    "seconds,expected_presence",
    [
        (89, "ONLINE"),
        (90, "ONLINE"),
        (91, "OFFLINE"),
    ],
)
def test_exact_presence_boundary(
    monkeypatch, seconds, expected_presence
):
    from datetime import datetime, timedelta, timezone
    from app.services import auth_service

    fixed_now = datetime(
        2026, 12, 17, 12, 0, 0,
        tzinfo=timezone.utc,
    )

    class FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            if tz is None:
                return fixed_now.replace(tzinfo=None)

            return fixed_now.astimezone(tz)

    monkeypatch.setattr(
        auth_service,
        "datetime",
        FrozenDateTime,
    )

    last_seen = fixed_now - timedelta(seconds=seconds)

    assert auth_service.calculate_presence(
        last_seen
    ) == expected_presence
