"""Unit and PostGIS integration tests for the dynamic ADMD loading service."""

from __future__ import annotations

import uuid

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.admd import (
    _round1,
    classify_load_status,
    get_headroom_threshold_pct,
    get_transformer_loading_by_id,
    get_transformer_loading_map,
    get_transformer_loadings,
)

DT_0482_ID = uuid.UUID("60000000-0000-0000-0000-000000000001")


def test_round1_half_up():
    assert _round1(13.75) == 13.8
    assert _round1(22.0) == 22.0
    assert _round1(138.0) == 138.0


def test_classify_load_status_boundaries():
    assert classify_load_status(79.9, 80.0) == "NORMAL"
    assert classify_load_status(80.0, 80.0) == "HIGH_LOAD"
    assert classify_load_status(100.0, 80.0) == "HIGH_LOAD"
    assert classify_load_status(100.1, 80.0) == "OVERLOADED"

    # When transformer_headroom_pct is disabled, HIGH_LOAD is never returned,
    # while > 100 % remains OVERLOADED per Domain Rule 5.
    assert classify_load_status(85.0, None) == "NORMAL"
    assert classify_load_status(100.0, None) == "NORMAL"
    assert classify_load_status(100.1, None) == "OVERLOADED"


def test_seed_dt_0482_loading(db_session: Session):
    loadings = get_transformer_loadings(db_session)
    assert len(loadings) == 1

    dt = loadings[0]
    assert dt.transformer_id == DT_0482_ID
    assert dt.code == "DT-0482"
    assert dt.pole_code == "P-104"
    assert dt.feeder_code == "11kV-F04"
    assert dt.rated_kva == 160.0
    assert dt.is_draft is False
    assert dt.connected_customers == 3
    assert dt.total_contract_kva == 55.0
    assert dt.dynamic_admd_load_kva == 22.0
    assert dt.utilization_pct == 13.8
    assert dt.thermal_headroom_kva == 138.0
    assert dt.load_status == "NORMAL"
    assert dt.critical_loads == ["Katubedda Medical Clinic"]

    assert dt.to_gis_layer_fields() == {
        "connected_customers": 3,
        "dynamic_admd_load_kva": 22.0,
        "utilization_pct": 13.8,
        "load_status": "NORMAL",
    }
    assert dt.to_gis_detail_dict() == {
        "connected_customers": 3,
        "total_contract_kva": 55.0,
        "dynamic_admd_load_kva": 22.0,
        "utilization_pct": 13.8,
        "thermal_headroom_kva": 138.0,
        "load_status": "NORMAL",
        "critical_loads": ["Katubedda Medical Clinic"],
    }


def test_draft_isolation_rule_6(db_session: Session):
    draft_a = uuid.uuid4()
    other_draft = uuid.uuid4()

    db_session.execute(
        text(
            """
            INSERT INTO planning_drafts (id, draft_code, draft_name)
            VALUES (CAST(:id AS uuid), :code, :name)
            """
        ),
        {
            "id": str(draft_a),
            "code": "DRF-TEST-01",
            "name": "ADMD Draft Isolation Test",
        },
    )
    db_session.execute(
        text(
            """
            INSERT INTO meters (
                meter_no,
                account_no,
                transformer_id,
                customer_name,
                contract_demand_kva,
                is_draft,
                draft_id
            )
            VALUES (
                'MTR-DRF-01',
                'ACC-DRF-01',
                CAST(:tx_id AS uuid),
                'Draft Residence',
                5.0,
                TRUE,
                CAST(:draft_id AS uuid)
            )
            """
        ),
        {"tx_id": str(DT_0482_ID), "draft_id": str(draft_a)},
    )
    db_session.commit()

    # Live query ignores draft meters.
    live_dt = get_transformer_loading_by_id(db_session, DT_0482_ID)
    assert live_dt is not None
    assert live_dt.connected_customers == 3
    assert live_dt.dynamic_admd_load_kva == 22.0
    assert live_dt.utilization_pct == 13.8

    # Query for draft_a includes live + draft_a meters.
    draft_dt = get_transformer_loading_by_id(db_session, DT_0482_ID, draft_id=draft_a)
    assert draft_dt is not None
    assert draft_dt.connected_customers == 4
    assert draft_dt.dynamic_admd_load_kva == 24.0
    assert draft_dt.utilization_pct == 15.0
    assert draft_dt.thermal_headroom_kva == 136.0

    # Query for an unrelated draft ignores draft_a's meter.
    unrelated_dt = get_transformer_loading_by_id(
        db_session,
        DT_0482_ID,
        draft_id=other_draft,
    )
    assert unrelated_dt is not None
    assert unrelated_dt.connected_customers == 3
    assert unrelated_dt.dynamic_admd_load_kva == 22.0


def test_dynamic_headroom_threshold_rule(db_session: Session):
    assert get_headroom_threshold_pct(db_session) == 80.0

    db_session.execute(
        text(
            """
            UPDATE electrical_rules
            SET threshold_value = 10.0
            WHERE parameter_key = 'transformer_headroom_pct'
            """
        )
    )
    db_session.commit()

    high_load_dt = get_transformer_loading_by_id(db_session, DT_0482_ID)
    assert high_load_dt is not None
    assert high_load_dt.utilization_pct == 13.8
    assert high_load_dt.load_status == "HIGH_LOAD"

    db_session.execute(
        text(
            """
            UPDATE electrical_rules
            SET is_active = FALSE
            WHERE parameter_key = 'transformer_headroom_pct'
            """
        )
    )
    db_session.commit()

    assert get_headroom_threshold_pct(db_session) is None
    inactive_rule_dt = get_transformer_loading_by_id(db_session, DT_0482_ID)
    assert inactive_rule_dt is not None
    assert inactive_rule_dt.load_status == "NORMAL"


def test_overload_above_100_pct_ignores_disabled_headroom_rule(db_session: Session):
    db_session.execute(
        text(
            """
            UPDATE electrical_rules
            SET is_active = FALSE
            WHERE parameter_key = 'transformer_headroom_pct'
            """
        )
    )
    db_session.execute(
        text(
            """
            INSERT INTO meters (
                meter_no,
                account_no,
                transformer_id,
                customer_name,
                contract_demand_kva,
                is_draft
            )
            VALUES (
                'MTR-OVR-01',
                'ACC-OVR-01',
                CAST(:tx_id AS uuid),
                'Industrial Plant',
                400.0,
                FALSE
            )
            """
        ),
        {"tx_id": str(DT_0482_ID)},
    )
    db_session.commit()

    overloaded_dt = get_transformer_loading_by_id(db_session, DT_0482_ID)
    assert overloaded_dt is not None
    assert overloaded_dt.connected_customers == 4
    assert overloaded_dt.total_contract_kva == 455.0
    assert overloaded_dt.dynamic_admd_load_kva == 182.0
    assert overloaded_dt.utilization_pct == 113.8
    assert overloaded_dt.thermal_headroom_kva == -22.0
    assert overloaded_dt.load_status == "OVERLOADED"


def test_lookup_helpers_and_rollback_isolation(db_session: Session):
    # Verify previous tests' committed mutations were rolled back by db_session.
    assert get_headroom_threshold_pct(db_session) == 80.0

    loading_map = get_transformer_loading_map(db_session)
    assert DT_0482_ID in loading_map
    assert loading_map[DT_0482_ID].connected_customers == 3
    assert loading_map[DT_0482_ID].dynamic_admd_load_kva == 22.0
    assert loading_map[DT_0482_ID].load_status == "NORMAL"

    assert get_transformer_loading_by_id(db_session, uuid.uuid4()) is None
