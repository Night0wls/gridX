"""MOCK_MODE switch and startup checks. No database needed."""

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

VALID_KEY = "k" * 48


def _route_paths(app) -> set[str]:
    return set(app.openapi()["paths"])


def test_mock_mode_mounts_fixtures():
    app = create_app(Settings(MOCK_MODE=True, SECRET_KEY=None))
    paths = _route_paths(app)
    assert "/api/v1/gis/layers" in paths
    assert "/api/v1/analytics/outage-trace" in paths
    assert "/api/v1/status" in paths


def test_database_mode_does_not_mount_fixtures():
    app = create_app(Settings(MOCK_MODE=False, SECRET_KEY=VALID_KEY))
    paths = _route_paths(app)
    assert "/api/v1/status" in paths
    assert "/health" in paths
    # The mock fixture endpoints must never answer in database mode.
    # The real GIS, Sync and Electrical Rules endpoints belong to the database API router.
    assert "/api/v1/gis/layers" in paths
    assert "/api/v1/spatial/layers" not in paths
    assert "/api/v1/sync/queue" in paths
    assert TestClient(app).get("/api/v1/sync/queue").status_code == 401
    assert "/api/v1/rules" in paths
    assert TestClient(app).get("/api/v1/rules").status_code == 401


@pytest.mark.parametrize("key", [None, "", "   ", "replace-with-a-generated-secret", "too-short"])
def test_database_mode_requires_a_real_secret_key(key):
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        create_app(Settings(MOCK_MODE=False, SECRET_KEY=key))


def test_mock_mode_needs_no_secret_key():
    create_app(Settings(MOCK_MODE=True, SECRET_KEY=None))


def test_cors_defaults_to_local_frontend_with_credentials():
    client = TestClient(create_app(Settings(MOCK_MODE=True)))
    res = client.options(
        "/api/v1/status",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
    )
    assert res.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert res.headers["access-control-allow-credentials"] == "true"

    res = client.options(
        "/api/v1/status",
        headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert "access-control-allow-origin" not in res.headers


def test_wildcard_cors_never_allows_credentials():
    client = TestClient(create_app(Settings(MOCK_MODE=True, BACKEND_CORS_ORIGINS=["*"])))
    res = client.get("/api/v1/status", headers={"Origin": "http://anywhere.example"})
    assert res.headers["access-control-allow-origin"] == "*"
    assert "access-control-allow-credentials" not in res.headers
