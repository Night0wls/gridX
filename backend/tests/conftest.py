"""Shared pytest fixtures for GridX backend database integration tests."""

from __future__ import annotations

import secrets
from collections.abc import Callable
from typing import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.db.migrate import run_migrations
from app.db.session import get_db, sqlalchemy_database_url
from app.main import create_app


_ROLE_EMAILS = {
    "SUPER_ADMIN": "admin@gridx.ceb.lk",
    "AREA_ENGINEER": "engineer@gridx.ceb.lk",
    "FIELD_SURVEYOR": "surveyor@gridx.ceb.lk",
}


def _get_safe_test_database_url() -> str:
    """Resolve and validate TEST_DATABASE_URL so tests never touch dev or production DBs."""
    app_settings = Settings()
    if not app_settings.TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL is not configured; skipping database tests.")

    test_url = make_url(sqlalchemy_database_url(app_settings.TEST_DATABASE_URL))
    dev_url = make_url(sqlalchemy_database_url(app_settings.DATABASE_URL))

    assert test_url.host in {"localhost", "127.0.0.1", "db"}, (
        f"Refusing to run tests against non-local host: {test_url.host!r}"
    )
    assert test_url.database and test_url.database.endswith("_test"), (
        f"Test database name must end with '_test', got: {test_url.database!r}"
    )
    assert test_url.database != dev_url.database, (
        "TEST_DATABASE_URL must point to a different database than DATABASE_URL."
    )

    return app_settings.TEST_DATABASE_URL


@pytest.fixture(scope="session")
def db_engine() -> Generator[Engine, None, None]:
    """Apply migrations once to the *_test database and yield a SQLAlchemy Engine."""
    test_db_url = _get_safe_test_database_url()

    exit_code = run_migrations(schema_only=False, database_url=test_db_url)
    if exit_code != 0:
        raise RuntimeError("Failed to apply migrations to test database.")

    engine = create_engine(
        sqlalchemy_database_url(test_db_url),
        pool_pre_ping=True,
        connect_args={"connect_timeout": 5},
    )

    try:
        with engine.connect() as conn:
            current_db = conn.execute(text("SELECT current_database()")).scalar_one()
            assert current_db and current_db.endswith("_test"), (
                f"Connected database {current_db!r} does not end with '_test'."
            )
        yield engine
    finally:
        engine.dispose()


@pytest.fixture(scope="function")
def db_session(db_engine: Engine) -> Generator[Session, None, None]:
    """Provide an isolated SQLAlchemy Session rolled back after each test."""
    connection = db_engine.connect()
    outer_tx = connection.begin()
    test_session_local = sessionmaker(
        bind=connection,
        autoflush=False,
        autocommit=False,
        join_transaction_mode="create_savepoint",
    )
    session = test_session_local()

    try:
        yield session
    finally:
        session.close()
        if outer_tx.is_active:
            outer_tx.rollback()
        connection.close()


@pytest.fixture(scope="function")
def api_client(db_session: Session) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient in database mode wired to the rolled-back db_session."""
    test_db_url = _get_safe_test_database_url()
    app = create_app(
        Settings(
            MOCK_MODE=False,
            SECRET_KEY=secrets.token_urlsafe(48),
            DATABASE_URL=test_db_url,
        )
    )

    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()


@pytest.fixture(scope="function")
def auth_headers(api_client: TestClient) -> Callable[[str], dict[str, str]]:
    """Return a login helper using the current test's isolated API client."""

    def headers(role: str = "SUPER_ADMIN") -> dict[str, str]:
        """Log in a seeded account and return fresh Bearer headers."""
        if role not in _ROLE_EMAILS:
            raise ValueError("Unsupported test role")

        response = api_client.post(
            "/api/v1/auth/login",
            json={
                "email": _ROLE_EMAILS[role],
                "password": "password123",
            },
        )

        assert response.status_code == 200, "Seeded test login failed"
        data = response.json()
        if data.get("role") != role:
            pytest.fail("Unexpected test login role")
        token_type = data.get("token_type")
        if not isinstance(token_type, str) or token_type.lower() != "bearer":
            pytest.fail("Expected Bearer token type")
        token = data.get("access_token")
        if not isinstance(token, str) or not token.strip():
            pytest.fail("Missing or invalid test access token")

        return {"Authorization": f"Bearer {token}"}

    return headers
