from types import SimpleNamespace
from uuid import uuid4

from app.services import feasibility


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def all(self):
        return self.rows


class FakeDB:
    def execute(self, *args, **kwargs):
        return FakeResult([
            {
                "id": uuid4(),
                "code": "DRAFT-C1",
                "start_pole_id": uuid4(),
                "end_pole_id": uuid4(),
                "conductor_type": "ABC_70MM",
                "length_meters": 100.0,
                "is_draft": True,
            }
        ])


def run_voltage_drop_check(monkeypatch, load_kva, rule):
    draft_id = uuid4()
    transformer_id = uuid4()
    start_pole_id = uuid4()

    db = FakeDB()

    # Make the draft conductor connect directly to a transformer.
    original_execute = db.execute

    def execute_with_known_pole(*args, **kwargs):
        result = original_execute(*args, **kwargs)
        result.rows[0]["start_pole_id"] = start_pole_id
        return result

    db.execute = execute_with_known_pole

    monkeypatch.setattr(
        feasibility,
        "_get_lv_network",
        lambda db, draft_id: (
            [],
            {start_pole_id: transformer_id},
        ),
    )

    monkeypatch.setattr(
        feasibility,
        "get_transformer_loading_map",
        lambda db, draft_id: {
            transformer_id: SimpleNamespace(
                dynamic_admd_load_kva=load_kva
            )
        },
    )

    monkeypatch.setattr(
        feasibility,
        "_get_rule",
        lambda db, key: rule,
    )

    return feasibility.check_voltage_drop(db, draft_id)


def test_voltage_drop_below_six_percent(monkeypatch):
    rule = {
        "rule_code": "R-MAX-VDROP-6PCT",
        "threshold_value": 6.0,
        "severity": "BLOCK_ERROR",
        "is_active": True,
    }

    voltage_drop, violations = run_voltage_drop_check(
        monkeypatch,
        load_kva=100.0,
        rule=rule,
    )

    assert voltage_drop is not None
    assert voltage_drop < 6.0
    assert not violations


def test_voltage_drop_above_six_percent(monkeypatch):
    rule = {
        "rule_code": "R-MAX-VDROP-6PCT",
        "threshold_value": 6.0,
        "severity": "BLOCK_ERROR",
        "is_active": True,
    }

    voltage_drop, violations = run_voltage_drop_check(
        monkeypatch,
        load_kva=3000.0,
        rule=rule,
    )

    assert voltage_drop > 6.0
    assert len(violations) == 1
    assert violations[0].rule_code == "R-MAX-VDROP-6PCT"
    assert violations[0].severity == "BLOCK_ERROR"


def test_inactive_voltage_drop_rule(monkeypatch):
    rule = {
        "rule_code": "R-MAX-VDROP-6PCT",
        "threshold_value": 6.0,
        "severity": "BLOCK_ERROR",
        "is_active": False,
    }

    voltage_drop, violations = run_voltage_drop_check(
        monkeypatch,
        load_kva=3000.0,
        rule=rule,
    )

    assert voltage_drop > 6.0
    assert not violations