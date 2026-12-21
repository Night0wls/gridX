
"""Database integration tests for the Web GIS API (Module M5)."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.security import create_access_token
from app.models.network import Transformer


GIS_LAYERS_URL = "/api/v1/gis/layers"

ADMIN_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
SURVEYOR_ID = uuid.UUID("00000000-0000-0000-0000-000000000003")

EXPECTED_ASSET_TYPES = {
    "SUBSTATION",
    "FEEDER",
    "POLE",
    "TRANSFORMER",
    "CONDUCTOR",
    "SWITCH",
    "METER",
}


def _auth_headers(
    client: TestClient,
    *,
    user_id: uuid.UUID,
    username: str,
    role: str,
) -> dict[str, str]:
    """Create a valid JWT for a seeded database user."""

    app_settings: Settings = client.app.state.settings

    token = create_access_token(
        user_id=user_id,
        username=username,
        role=role,
        app_settings=app_settings,
    )

    return {"Authorization": f"Bearer {token}"}


def _admin_headers(client: TestClient) -> dict[str, str]:
    """Return authentication headers for the seeded SUPER_ADMIN."""

    return _auth_headers(
        client,
        user_id=ADMIN_ID,
        username="hasindu_admin",
        role="SUPER_ADMIN",
    )


def test_gis_layers_returns_all_16_seeded_features(
    api_client: TestClient,
):
    """The seeded Katubedda network should return all 16 GIS features."""

    response = api_client.get(
        GIS_LAYERS_URL,
        headers=_admin_headers(api_client),
    )

    assert response.status_code == 200

    body = response.json()
    features = body["features"]
    metadata = body["metadata"]

    assert len(features) == 16
    assert metadata["feature_count"] == 16

    actual_asset_types = {
        feature["properties"]["asset_type"]
        for feature in features
    }

    assert actual_asset_types == EXPECTED_ASSET_TYPES


def test_gis_voltage_filter_returns_15_features(
    api_client: TestClient,
):
    """The 11kV filter should exclude the single 400V_LV conductor."""

    response = api_client.get(
        GIS_LAYERS_URL,
        params={"voltage": "11kV"},
        headers=_admin_headers(api_client),
    )

    assert response.status_code == 200

    body = response.json()

    assert len(body["features"]) == 15
    assert body["metadata"]["feature_count"] == 15
    assert body["metadata"]["voltage_filter"] == "11kV"

    conductor_features = [
        feature
        for feature in body["features"]
        if feature["properties"]["asset_type"] == "CONDUCTOR"
    ]

    assert len(conductor_features) == 3
    assert all(
        feature["properties"]["voltage_level"] == "11kV"
        for feature in conductor_features
    )


def test_gis_invalid_bbox_returns_400(
    api_client: TestClient,
):
    """An invalid bounding box should return the standard API error."""

    response = api_client.get(
        GIS_LAYERS_URL,
        params={"bbox": "invalid-bbox"},
        headers=_admin_headers(api_client),
    )

    assert response.status_code == 400
    assert response.json()["error_code"] == "INVALID_BBOX"


def test_field_surveyor_cannot_request_draft_layers(
    api_client: TestClient,
):
    """FIELD_SURVEYOR must not be allowed to request planning drafts."""

    surveyor_headers = _auth_headers(
        api_client,
        user_id=SURVEYOR_ID,
        username="gimhana_surveyor",
        role="FIELD_SURVEYOR",
    )

    response = api_client.get(
        GIS_LAYERS_URL,
        params={"draft_id": "any-draft"},
        headers=surveyor_headers,
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == "RBAC_PERMISSION_DENIED"


def test_transformer_loading_is_dynamic_and_not_stored(
    api_client: TestClient,
):
    """GIS should expose ADMD loading fields without storing them on Transformer."""

    response = api_client.get(
        GIS_LAYERS_URL,
        headers=_admin_headers(api_client),
    )

    assert response.status_code == 200

    features = response.json()["features"]

    transformer_feature = next(
        feature
        for feature in features
        if (
            feature["properties"]["asset_type"] == "TRANSFORMER"
            and feature["properties"]["code"] == "DT-0482"
        )
    )

    properties = transformer_feature["properties"]

    assert properties["connected_customers"] == 3
    assert properties["dynamic_admd_load_kva"] == 22.0
    assert properties["utilization_pct"] == 13.8
    assert properties["load_status"] == "NORMAL"

    stored_column_names = {
        column.name
        for column in Transformer.__table__.columns
    }

    dynamic_loading_fields = {
        "connected_customers",
        "dynamic_admd_load_kva",
        "utilization_pct",
        "load_status",
    }

    assert stored_column_names.isdisjoint(dynamic_loading_fields)

def test_gis_asset_detail_returns_transformer_details(api_client):
    response = api_client.get(
        "/api/v1/gis/assets/DT-0482",
        headers=_admin_headers(api_client),
    )

    assert response.status_code == 200

    data = response.json()

    assert data["type"] == "TRANSFORMER"
    assert data["telemetry"]["unbalance_pct"] == 3.5
    assert data["loading"]["dynamic_admd_load_kva"] == 22.0
    assert data["warnings"]["max_phase_unbalance_pct"] == 15.0
