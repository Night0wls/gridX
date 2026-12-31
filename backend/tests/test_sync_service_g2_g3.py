"""Focused unit tests for Task Card G2 (Sri Lanka bounds) and G3 (retry rejected)."""

from __future__ import annotations

from contextlib import nullcontext
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from app.schemas.sync import SurveyRecordInput
from app.services import sync_service
from app.services.sync_service import (
    _RecordRejectedError,
    _find_existing_submission,
    _process_single_record,
    _validate_sri_lanka_location,
)


class _FakeResult:
    def __init__(self, row=None):
        self._row = row

    def mappings(self):
        return self

    def one_or_none(self):
        return self._row


class _FakeSession:
    """Minimal Session double capturing SQL and returning scripted results."""

    def __init__(self, query_row=None):
        self.query_row = query_row
        self.executed_sql: list[str] = []

    def begin_nested(self):
        return nullcontext()

    def execute(self, statement, params=None):
        self.executed_sql.append(str(statement))
        return _FakeResult(self.query_row)


def _sample_record(*, lat: float = 6.79724, lon: float = 79.90014) -> SurveyRecordInput:
    return SurveyRecordInput(
        client_id=uuid4(),
        asset_type="POLE",
        code="P-950",
        latitude=lat,
        longitude=lon,
        accuracy_meters=0.8,
        captured_at=datetime.now(timezone.utc),
        properties={"feeder_code": "11kV-F04", "status": "GOOD"},
        photo_exif_verified=True,
        notes="Test pole",
    )


def test_validate_sri_lanka_location_accepts_katubedda():
    _validate_sri_lanka_location(6.79724, 79.90014)


@pytest.mark.parametrize(
    ("lat", "lon"),
    [
        (51.5074, -0.1278),   # London
        (5.89, 80.5),         # South of Sri Lanka
        (9.91, 80.5),         # North of Sri Lanka
        (7.5, 79.49),         # West of Sri Lanka
        (7.5, 81.91),         # East of Sri Lanka
    ],
)
def test_validate_sri_lanka_location_rejects_outside_bounds(lat: float, lon: float):
    with pytest.raises(_RecordRejectedError, match="outside Sri Lanka"):
        _validate_sri_lanka_location(lat, lon)


def test_process_single_record_rejects_point_outside_sri_lanka(monkeypatch):
    inserted: list[tuple[str, str | None]] = []

    monkeypatch.setattr(sync_service, "_find_existing_submission", lambda db, cid: None)
    monkeypatch.setattr(
        sync_service,
        "_insert_submission",
        lambda db, **kwargs: (inserted.append((kwargs["result"], kwargs["message"])), uuid4())[1],
    )
    monkeypatch.setattr(
        sync_service,
        "_find_live_asset",
        lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError("should not query live asset")),
    )

    result = _process_single_record(
        _FakeSession(),
        batch_id=uuid4(),
        record=_sample_record(lat=0.0, lon=0.0),
        surveyor_id=uuid4(),
        tolerance_meters=3.0,
    )

    assert result.result == "REJECTED"
    assert "outside Sri Lanka" in (result.message or "")
    assert inserted[0][0] == "REJECTED"


def test_find_existing_submission_ignores_rejected_rows():
    db = _FakeSession(query_row=None)
    result = _find_existing_submission(db, uuid4())

    assert result is None
    assert "result <> 'REJECTED'" in db.executed_sql[0]


def test_process_single_record_accepts_corrected_after_rejected(monkeypatch):
    created_id = uuid4()
    db = _FakeSession(query_row=None)

    monkeypatch.setattr(sync_service, "_find_live_asset", lambda *args, **kwargs: None)
    monkeypatch.setattr(sync_service, "_create_live_asset", lambda *args, **kwargs: created_id)
    monkeypatch.setattr(sync_service, "_insert_submission", lambda *args, **kwargs: uuid4())

    result = _process_single_record(
        db,
        batch_id=uuid4(),
        record=_sample_record(),
        surveyor_id=uuid4(),
        tolerance_meters=3.0,
    )

    assert result.result == "ACCEPTED_CREATED"
    assert result.asset_id == created_id


def test_process_single_record_does_not_duplicate_accepted_submission(monkeypatch):
    record = _sample_record()
    existing_asset_id = uuid4()
    db = _FakeSession(
        query_row={
            "client_id": record.client_id,
            "result": "ACCEPTED_CREATED",
            "asset_id": existing_asset_id,
            "asset_code": record.code,
            "message": None,
            "conflict_id": None,
        }
    )

    monkeypatch.setattr(
        sync_service,
        "_create_live_asset",
        lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError("must not create twice")),
    )

    result = _process_single_record(
        db,
        batch_id=uuid4(),
        record=record,
        surveyor_id=uuid4(),
        tolerance_meters=3.0,
    )

    assert result.result == "ACCEPTED_CREATED"
    assert result.asset_id == existing_asset_id