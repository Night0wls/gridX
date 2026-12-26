"""PostGIS integration tests for operational-area access rules."""

from __future__ import annotations

from collections.abc import Callable
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

AuthHeaders = Callable[[str], dict[str, str]]

API = "/api/v1"
PASSWORD = "Test-password-123"
HOME_AREA = "Moratuwa / Katubedda Area"
OTHER_AREA = "Panadura Area"

# Seeded Katubedda assets.
HOME_FEEDER = "11kV-F04"
HOME_POLE = "P-102"
HOME_CONFLICT = "CONF-001"

# A minimal second network supplied by a substation in OTHER_AREA.
OTHER_NETWORK_SQL = """
WITH new_substation AS (
    INSERT INTO substations (code, name, capacity_mva, geom, operational_area_id)
    SELECT 'GSS-TEST', 'Test Substation', 20.0,
           ST_SetSRID(ST_MakePoint(79.9070, 6.7130), 4326), id
    FROM operational_areas WHERE name = :area
    RETURNING id
), new_feeder AS (
    INSERT INTO feeders (substation_id, code, voltage_kv)
    SELECT id, 'FDR-TEST', 11.0 FROM new_substation
    RETURNING id
), new_pole AS (
    INSERT INTO poles (code, feeder_id, geom)
    SELECT 'P-TEST', id, ST_SetSRID(ST_MakePoint(79.9071, 6.7131), 4326)
    FROM new_feeder
    RETURNING id, feeder_id, geom
), new_transformer AS (
    INSERT INTO transformers (code, pole_id, feeder_id, rated_kva, geom)
    SELECT 'TX-TEST', id, feeder_id, 100.0, geom FROM new_pole
    RETURNING id, geom
)
INSERT INTO meters (meter_no, account_no, transformer_id, customer_name, geom)
SELECT 'MTR-TEST', 'ACC-TEST', id, 'Test Customer', geom FROM new_transformer
"""

# pole_id stays NULL, as it does for every transformer or meter conflict.
OTHER_CONFLICT_SQL = """
INSERT INTO spatial_conflicts (
    conflict_code, asset_type, asset_id, asset_code, feeder_code,
    legacy_geom, field_geom, discrepancy_meters
)
SELECT 'CONF-TEST', 'TRANSFORMER', id, code, 'FDR-TEST', geom,
       ST_SetSRID(ST_MakePoint(79.9072, 6.7132), 4326), 15.0
FROM transformers WHERE code = 'TX-TEST'
"""


@pytest.fixture
def other_network(db_session: Session) -> None:
    """Add a second network and one survey conflict in OTHER_AREA."""
    db_session.execute(text(OTHER_NETWORK_SQL), {"area": OTHER_AREA})
    db_session.execute(text(OTHER_CONFLICT_SQL))


@pytest.fixture
def engineer(
    api_client: TestClient, auth_headers: AuthHeaders
) -> Callable[[str | None], dict[str, str]]:
    """Return a helper that creates an engineer in an area and logs them in."""

    def create(area: str | None) -> dict[str, str]:
        email = f"eng_{uuid4().hex[:8]}@gridx.ceb.lk"
        created = api_client.post(
            f"{API}/auth/users",
            headers=auth_headers("SUPER_ADMIN"),
            json={
                "username": email.split("@")[0],
                "email": email,
                "password": PASSWORD,
                "role": "AREA_ENGINEER",
                "assigned_area": area,
            },
        )
        assert created.status_code == 201, created.text
        login = api_client.post(
            f"{API}/auth/login", json={"email": email, "password": PASSWORD}
        )
        assert login.status_code == 200, login.text
        return {"Authorization": f"Bearer {login.json()['access_token']}"}

    return create


def _layer_codes(client: TestClient, headers: dict[str, str]) -> set[str]:
    response = client.get(f"{API}/gis/layers", headers=headers)
    assert response.status_code == 200, response.text
    return {item["properties"]["code"] for item in response.json()["features"]}


def _conflict_codes(client: TestClient, headers: dict[str, str]) -> set[str]:
    response = client.get(
        f"{API}/sync/conflicts", headers=headers, params={"status": "ALL"}
    )
    assert response.status_code == 200, response.text
    return {item["conflict_code"] for item in response.json()["conflicts"]}


def _overload_codes(client: TestClient, headers: dict[str, str]) -> set[str]:
    response = client.get(f"{API}/analytics/transformers/overload", headers=headers)
    assert response.status_code == 200, response.text
    return {item["code"] for item in response.json()["transformers"]}


def _draft_body(feeder_code: str) -> dict:
    return {
        "draft_name": "Area scope test",
        "staged_elements": [
            {
                "element_type": "POLE",
                "code": f"PS-{uuid4().hex[:8]}",
                "geometry": {"type": "Point", "coordinates": [79.9002, 6.7975]},
                "properties": {"feeder_code": feeder_code},
            }
        ],
    }


OTHER_CODES = {"GSS-TEST", "FDR-TEST", "P-TEST", "TX-TEST", "MTR-TEST"}


def test_map_shows_only_the_engineers_area(
    api_client: TestClient, auth_headers: AuthHeaders, engineer, other_network
) -> None:
    home = _layer_codes(api_client, engineer(HOME_AREA))
    other = _layer_codes(api_client, engineer(OTHER_AREA))
    admin = _layer_codes(api_client, auth_headers("SUPER_ADMIN"))

    assert HOME_POLE in home
    assert not home & OTHER_CODES
    assert other == OTHER_CODES
    assert admin == home | other


def test_engineer_without_an_area_sees_nothing(
    api_client: TestClient, db_session: Session, engineer, other_network
) -> None:
    # An unassigned substation must not match an unassigned engineer.
    db_session.execute(
        text("UPDATE substations SET operational_area_id = NULL WHERE code = 'GSS-TEST'")
    )
    headers = engineer(None)

    assert _layer_codes(api_client, headers) == set()
    assert _overload_codes(api_client, headers) == set()
    assert _conflict_codes(api_client, headers) == set()


@pytest.mark.parametrize("code", sorted(OTHER_CODES))
def test_asset_detail_is_hidden_outside_the_area(
    api_client: TestClient, engineer, other_network, code: str
) -> None:
    url = f"{API}/gis/assets/{code}"
    assert api_client.get(url, headers=engineer(OTHER_AREA)).status_code == 200
    assert api_client.get(url, headers=engineer(HOME_AREA)).status_code == 404


def test_analytics_are_limited_to_the_area(
    api_client: TestClient, engineer, other_network
) -> None:
    home, other = engineer(HOME_AREA), engineer(OTHER_AREA)

    assert _overload_codes(api_client, other) == {"TX-TEST"}
    assert "TX-TEST" not in _overload_codes(api_client, home)

    trace = {"fault_origin_id": "P-TEST", "fault_type": "BREAKER_TRIP"}
    url = f"{API}/analytics/outage-trace"
    assert api_client.post(url, headers=other, json=trace).status_code == 200
    assert api_client.post(url, headers=home, json=trace).status_code == 404


def test_drafts_are_shared_only_inside_the_area(
    api_client: TestClient, auth_headers: AuthHeaders, engineer
) -> None:
    author, colleague = engineer(HOME_AREA), engineer(HOME_AREA)
    outsider = engineer(OTHER_AREA)
    url = f"{API}/planning/drafts"
    created = api_client.post(url, headers=author, json=_draft_body(HOME_FEEDER))
    assert created.status_code == 201, created.text
    draft_id = created.json()["id"]

    def visible(headers: dict[str, str]) -> bool:
        listed = draft_id in {
            item["id"] for item in api_client.get(url, headers=headers).json()
        }
        opened = api_client.get(f"{url}/{draft_id}", headers=headers).status_code == 200
        on_map = (
            api_client.get(
                f"{API}/gis/layers", headers=headers, params={"draft_id": draft_id}
            ).status_code
            == 200
        )
        assert listed == opened == on_map
        return listed

    assert visible(author)
    assert visible(colleague)
    assert visible(auth_headers("SUPER_ADMIN"))
    assert not visible(outsider)

    # Seeing a colleague's draft does not allow changing it.
    path = f"{url}/{draft_id}"
    body = _draft_body(HOME_FEEDER)
    for headers, expected in ((colleague, 403), (outsider, 404)):
        assert api_client.put(path, headers=headers, json=body).status_code == expected
        assert api_client.delete(path, headers=headers).status_code == expected


def test_canvas_workspaces_are_shared_only_inside_the_area(
    api_client: TestClient, engineer
) -> None:
    author, outsider = engineer(HOME_AREA), engineer(OTHER_AREA)
    code = f"WS-{uuid4().hex[:8].upper()}"
    url = f"{API}/planning/drafts"
    created = api_client.post(
        url, headers=author, json={"draftCode": code, "items": [], "wires": []}
    )
    assert created.status_code == 201, created.text

    for headers, expected in ((author, True), (outsider, False)):
        listed = api_client.get(url, headers=headers, params={"workspace": True})
        assert (code in {item["draftCode"] for item in listed.json()}) is expected
        opened = api_client.get(
            f"{url}/{code}", headers=headers, params={"workspace": True}
        )
        assert opened.status_code == (200 if expected else 404)


def test_engineer_cannot_plan_on_another_areas_feeder(
    api_client: TestClient, engineer, other_network
) -> None:
    home = engineer(HOME_AREA)
    for path in ("drafts", "preview"):
        response = api_client.post(
            f"{API}/planning/{path}", headers=home, json=_draft_body("FDR-TEST")
        )
        assert response.status_code == 422, response.text
        assert response.json()["error_code"] == "INVALID_TOPOLOGY"


def test_conflicts_are_limited_to_the_area(
    api_client: TestClient, engineer, other_network
) -> None:
    home, other = engineer(HOME_AREA), engineer(OTHER_AREA)

    assert HOME_CONFLICT in _conflict_codes(api_client, home)
    assert "CONF-TEST" not in _conflict_codes(api_client, home)
    assert _conflict_codes(api_client, other) == {"CONF-TEST"}

    queue = api_client.get(f"{API}/sync/queue", headers=other)
    assert queue.json()["pending_conflicts"] == 1

    url = f"{API}/sync/conflicts/CONF-TEST/resolve"
    decision = {"resolution": "KEPT_LEGACY", "notes": "Area scope test"}
    assert api_client.post(url, headers=home, json=decision).status_code == 404
    assert api_client.post(url, headers=other, json=decision).status_code == 200


def test_moving_an_engineer_changes_what_they_see(
    api_client: TestClient, auth_headers: AuthHeaders, engineer, other_network
) -> None:
    headers = engineer(HOME_AREA)
    assert HOME_POLE in _layer_codes(api_client, headers)

    user_id = api_client.get(f"{API}/auth/me", headers=headers).json()["id"]
    moved = api_client.put(
        f"{API}/auth/users/{user_id}",
        headers=auth_headers("SUPER_ADMIN"),
        json={"assigned_area": OTHER_AREA},
    )
    assert moved.status_code == 200, moved.text
    assert _layer_codes(api_client, headers) == OTHER_CODES
