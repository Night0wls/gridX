"""Reconstruct editable draft input without exposing customer fields in GIS."""

from sqlalchemy import text

from app.core.errors import ApiError
from app.services.planning_service import (
    _check_draft_owner, _get_staged_counts, _require_status, _resolve_draft,
)


# Preserve explicit routes. Rebuild straight pole-to-pole links and coincident
# devices from their anchors when the editor moves a pole.
_ELEMENTS = text("""
    SELECT 'POLE' AS element_type, p.code, ST_AsGeoJSON(p.geom, 15)::json AS geometry,
           json_build_object('feeder_code', f.code, 'status', p.status,
             'pole_type', p.pole_type, 'height_meters', p.height_meters) AS properties
    FROM poles p JOIN feeders f ON f.id = p.feeder_id
    WHERE p.is_draft AND p.draft_id = :id AND (NOT f.is_draft OR f.draft_id = :id)
    UNION ALL
    SELECT 'TRANSFORMER', t.code,
           CASE WHEN NOT ST_Equals(t.geom, p.geom) THEN ST_AsGeoJSON(t.geom, 15)::json END,
           json_build_object('pole_code', p.code, 'rated_kva', t.rated_kva,
             'primary_voltage_v', t.primary_voltage_v, 'secondary_voltage_v', t.secondary_voltage_v)
    FROM transformers t JOIN poles p ON p.id = t.pole_id
    WHERE t.is_draft AND t.draft_id = :id AND (NOT p.is_draft OR p.draft_id = :id)
    UNION ALL
    SELECT 'SWITCH', s.code,
           CASE WHEN NOT ST_Equals(s.geom, p.geom) THEN ST_AsGeoJSON(s.geom, 15)::json END,
           json_build_object('pole_code', p.code, 'switch_type', s.switch_type,
             'rated_current_amps', s.rated_current_amps, 'normal_state', s.normal_state,
             'current_state', s.current_state)
    FROM switches s JOIN poles p ON p.id = s.pole_id
    WHERE s.is_draft AND s.draft_id = :id AND (NOT p.is_draft OR p.draft_id = :id)
    UNION ALL
    SELECT 'CONDUCTOR', c.code,
           CASE WHEN NOT ST_OrderingEquals(c.geom, ST_MakeLine(a.geom, b.geom))
                THEN ST_AsGeoJSON(c.geom, 15)::json END,
           json_build_object('start_pole_code', a.code, 'end_pole_code', b.code,
             'voltage_level', c.voltage_level, 'conductor_type', c.conductor_type)
    FROM conductors c JOIN poles a ON a.id = c.start_pole_id JOIN poles b ON b.id = c.end_pole_id
    WHERE c.is_draft AND c.draft_id = :id AND (NOT a.is_draft OR a.draft_id = :id)
          AND (NOT b.is_draft OR b.draft_id = :id)
    UNION ALL
    SELECT 'METER', m.meter_no, ST_AsGeoJSON(m.geom, 15)::json,
           json_build_object('transformer_code', t.code, 'account_no', m.account_no,
             'customer_name', m.customer_name, 'contract_demand_kva', m.contract_demand_kva,
             'priority_level', m.priority_level, 'tariff_category', m.tariff_category,
             'is_critical', m.is_critical, 'is_energized', m.is_energized)
    FROM meters m JOIN transformers t ON t.id = m.transformer_id
    WHERE m.is_draft AND m.draft_id = :id AND (NOT t.is_draft OR t.draft_id = :id)
    ORDER BY 1, 2
""")


def read_edit_data(db, draft_id, current_user):
    draft = _resolve_draft(db, draft_id, current_user)
    _check_draft_owner(draft, current_user)
    _require_status(draft, {"STAGED_DRAFT", "REJECTED"})
    rows = db.execute(_ELEMENTS, {"id": draft.id}).mappings().all()
    counts = _get_staged_counts(db, draft.id)
    if len(rows) != sum(counts.model_dump().values()):
        raise ApiError(409, "INVALID_TOPOLOGY", "Some draft references are unavailable.")
    return {
        "draft_name": draft.draft_name,
        "description": draft.description,
        "staged_elements": [dict(row) for row in rows],
    }
