-- ============================================================================
-- GridX Migration 002: Initial Seed Data (Users, Statutory Rules, Katubedda Grid)
-- Idempotent (ON CONFLICT DO NOTHING) — Safe to run multiple times
-- Reference dataset for every example in the docs (agent.md §9.5).
-- Includes the seed fixes of agent.md §13.2 / database document §9.2.
-- ============================================================================

SET search_path TO public, extensions;

-- ----------------------------------------------------------------------------
-- 1. Seed RBAC Users (Default dev password: 'password123', Bcrypt cost 12)
--    IMPORTANT: Rotate passwords immediately on any public/production server!
-- ----------------------------------------------------------------------------
INSERT INTO users (id, username, email, hashed_password, role, assigned_area, is_active)
VALUES
    (
        '00000000-0000-0000-0000-000000000001',
        'hasindu_admin',
        'admin@gridx.ceb.lk',
        crypt('password123', gen_salt('bf', 12)),
        'SUPER_ADMIN',
        'Western Province South II (Headquarters)',
        TRUE
    ),
    (
        '00000000-0000-0000-0000-000000000002',
        'kavindu_engineer',
        'engineer@gridx.ceb.lk',
        crypt('password123', gen_salt('bf', 12)),
        'AREA_ENGINEER',
        'Moratuwa / Katubedda Area',
        TRUE
    ),
    (
        '00000000-0000-0000-0000-000000000003',
        'gimhana_surveyor',
        'surveyor@gridx.ceb.lk',
        crypt('password123', gen_salt('bf', 12)),
        'FIELD_SURVEYOR',
        'Katubedda Feeder 11kV-F04',
        TRUE
    )
ON CONFLICT (email) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Seed Statutory Electrical Governance Rules
-- ----------------------------------------------------------------------------
INSERT INTO electrical_rules (
    rule_code, rule_name, description, parameter_key, threshold_value, unit, severity, is_active, created_by
)
VALUES
    (
        'R-MAX-SPAN-45M',
        'Maximum Conductor Span Length',
        'Rejects conductor spans exceeding statutory tensile load limits between low-voltage / 11kV spun concrete poles.',
        'max_span_distance_meters',
        45.0,
        'meters',
        'BLOCK_ERROR',
        TRUE,
        '00000000-0000-0000-0000-000000000001'
    ),
    (
        'R-MAX-VDROP-6PCT',
        'Statutory LV Voltage Drop Limit',
        'Blocks draft network extensions whose estimated low-voltage feeder drop exceeds 6.0%.',
        'max_voltage_drop_pct',
        6.0,
        '%',
        'BLOCK_ERROR',
        TRUE,
        '00000000-0000-0000-0000-000000000001'
    ),
    (
        'R-VOLT-MATCH',
        'Voltage Step Matching Enforcement',
        'Prohibits illegal cross-voltage connections (e.g., 33kV directly to 400V) without a transformer intermediary.',
        'allow_cross_voltage_step',
        0.0,
        'boolean_flag',
        'BLOCK_ERROR',
        TRUE,
        '00000000-0000-0000-0000-000000000001'
    ),
    (
        'R-TRANS-HEADROOM-80',
        'Transformer Thermal Headroom Ceiling',
        'Flags warning notice when dynamic ADMD 0.4 aggregated loading exceeds 80% of rated nameplate kVA.',
        'transformer_headroom_pct',
        80.0,
        '%',
        'WARNING_NOTICE',
        TRUE,
        '00000000-0000-0000-0000-000000000001'
    ),
    (
        'R-PHASE-UNBALANCE-15',
        'Three-Phase Current Unbalance Limit',
        'Alerts operations engineers when phase current unbalance percentage between Phase A, B, and C exceeds standard threshold.',
        'max_phase_unbalance_pct',
        15.0,
        '%',
        'WARNING_NOTICE',
        TRUE,
        '00000000-0000-0000-0000-000000000001'
    ),
    (
        'R-SYNC-OFFSET-3M',
        'Field Survey Spatial Proximity Tolerance',
        'Flags field survey uploads whose geodesic distance from legacy GIS coordinates exceeds 3.0 meters.',
        'spatial_conflict_tolerance_meters',
        3.0,
        'meters',
        'WARNING_NOTICE',
        TRUE,
        '00000000-0000-0000-0000-000000000001'
    )
ON CONFLICT (rule_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Seed Katubedda Distribution Grid Baseline Topology (EPSG:4326)
-- ----------------------------------------------------------------------------
INSERT INTO substations (id, code, name, primary_voltage_kv, secondary_voltage_kv, capacity_mva, geom, is_draft)
VALUES (
    '10000000-0000-0000-0000-000000000001',
    'GSS-KATUBEDDA',
    'Katubedda Grid Substation',
    33.0,
    11.0,
    63.0,
    ST_SetSRID(ST_MakePoint(79.8997, 6.7969), 4326),
    FALSE
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO feeders (id, substation_id, code, voltage_kv, max_capacity_amps, status, geom, is_draft)
VALUES (
    '20000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '11kV-F04',
    11.0,
    400.0,
    'ENERGIZED',
    ST_GeomFromText('LINESTRING(79.8997 6.7969, 79.8998 6.7970, 79.9001 6.7972, 79.9004 6.7975, 79.9007 6.7978, 79.9010 6.7981)', 4326),
    FALSE
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO poles (id, code, feeder_id, pole_type, height_meters, status, surveyor_id, geom, is_draft)
VALUES
    ('30000000-0000-0000-0000-000000000101', 'P-101', '20000000-0000-0000-0000-000000000001', 'SPUN_CONCRETE', 11.0, 'GOOD', '00000000-0000-0000-0000-000000000003', ST_SetSRID(ST_MakePoint(79.8998, 6.7970), 4326), FALSE),
    ('30000000-0000-0000-0000-000000000102', 'P-102', '20000000-0000-0000-0000-000000000001', 'SPUN_CONCRETE', 10.0, 'GOOD', '00000000-0000-0000-0000-000000000003', ST_SetSRID(ST_MakePoint(79.9001, 6.7972), 4326), FALSE),
    ('30000000-0000-0000-0000-000000000103', 'P-103', '20000000-0000-0000-0000-000000000001', 'SPUN_CONCRETE', 10.0, 'GOOD', '00000000-0000-0000-0000-000000000003', ST_SetSRID(ST_MakePoint(79.9004, 6.7975), 4326), FALSE),
    ('30000000-0000-0000-0000-000000000104', 'P-104', '20000000-0000-0000-0000-000000000001', 'SPUN_CONCRETE', 10.0, 'GOOD', '00000000-0000-0000-0000-000000000003', ST_SetSRID(ST_MakePoint(79.9007, 6.7978), 4326), FALSE),
    ('30000000-0000-0000-0000-000000000105', 'P-105', '20000000-0000-0000-0000-000000000001', 'SPUN_CONCRETE', 10.0, 'GOOD', '00000000-0000-0000-0000-000000000003', ST_SetSRID(ST_MakePoint(79.9010, 6.7981), 4326), FALSE)
ON CONFLICT (code) DO NOTHING;

-- length_meters is computed from geometry (ST_Length on geography), never typed in.
INSERT INTO conductors (id, code, feeder_id, start_pole_id, end_pole_id, voltage_level, conductor_type, length_meters, geom, is_draft)
SELECT v.id::UUID, v.code, v.feeder_id::UUID, v.start_pole_id::UUID, v.end_pole_id::UUID,
       v.voltage_level::voltage_level_enum, v.conductor_type::conductor_type_enum,
       ST_Length(g.geom::geography), g.geom, FALSE
FROM (
    VALUES
        ('40000000-0000-0000-0000-000000000001', 'SPAN-101-102', '20000000-0000-0000-0000-000000000001',
         '30000000-0000-0000-0000-000000000101', '30000000-0000-0000-0000-000000000102',
         '11kV', 'BARE_ALL_ALUMINIUM', 'LINESTRING(79.8998 6.7970, 79.9001 6.7972)'),
        ('40000000-0000-0000-0000-000000000002', 'SPAN-102-103', '20000000-0000-0000-0000-000000000001',
         '30000000-0000-0000-0000-000000000102', '30000000-0000-0000-0000-000000000103',
         '11kV', 'BARE_ALL_ALUMINIUM', 'LINESTRING(79.9001 6.7972, 79.9004 6.7975)'),
        ('40000000-0000-0000-0000-000000000003', 'SPAN-103-104', '20000000-0000-0000-0000-000000000001',
         '30000000-0000-0000-0000-000000000103', '30000000-0000-0000-0000-000000000104',
         '11kV', 'BARE_ALL_ALUMINIUM', 'LINESTRING(79.9004 6.7975, 79.9007 6.7978)'),
        ('40000000-0000-0000-0000-000000000004', 'SPAN-104-105', '20000000-0000-0000-0000-000000000001',
         '30000000-0000-0000-0000-000000000104', '30000000-0000-0000-0000-000000000105',
         '400V_LV', 'ABC_70MM', 'LINESTRING(79.9007 6.7978, 79.9010 6.7981)')
) AS v (id, code, feeder_id, start_pole_id, end_pole_id, voltage_level, conductor_type, wkt)
CROSS JOIN LATERAL (SELECT ST_GeomFromText(v.wkt, 4326) AS geom) AS g
ON CONFLICT (code) DO NOTHING;

INSERT INTO switches (id, code, pole_id, switch_type, rated_current_amps, normal_state, current_state, geom, is_draft)
VALUES (
    '50000000-0000-0000-0000-000000000001',
    'ABS-03',
    '30000000-0000-0000-0000-000000000103',
    'AIR_BREAK_SWITCH',
    400.0,
    'CLOSED',
    'CLOSED',
    ST_SetSRID(ST_MakePoint(79.9004, 6.7975), 4326),
    FALSE
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO transformers (
    id, code, pole_id, feeder_id, rated_kva, primary_voltage_v, secondary_voltage_v,
    phase_a_amps, phase_b_amps, phase_c_amps, oil_temp_celsius, power_factor, telemetry_updated_at,
    manufacturer, year_installed, status, geom, is_draft
)
VALUES (
    '60000000-0000-0000-0000-000000000001',
    'DT-0482',
    '30000000-0000-0000-0000-000000000104',
    '20000000-0000-0000-0000-000000000001',
    160.0,
    11000.0,
    415.0,
    68.4,
    71.2,
    66.8,
    54.2,
    0.94,
    CURRENT_TIMESTAMP,
    'Lanka Transformers Limited (LTL)',
    2021,
    'NORMAL',
    ST_SetSRID(ST_MakePoint(79.9007, 6.7978), 4326),
    FALSE
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO meters (
    id, meter_no, account_no, transformer_id, customer_name, tariff_category,
    priority_level, contract_demand_kva, is_energized, is_critical, geom, is_draft
)
VALUES
    (
        '70000000-0000-0000-0000-000000000001',
        'MTR-901',
        'ACC-1001',
        '60000000-0000-0000-0000-000000000001',
        'Silva Residence',
        'DOMESTIC',
        'STANDARD',
        5.0,
        TRUE,
        FALSE,
        ST_SetSRID(ST_MakePoint(79.9006, 6.7979), 4326),
        FALSE
    ),
    (
        '70000000-0000-0000-0000-000000000002',
        'MTR-902',
        'ACC-1002',
        '60000000-0000-0000-0000-000000000001',
        'Katubedda Medical Clinic',
        'COMMERCIAL',
        'HIGH_PRIORITY_HOSPITAL',
        45.0,
        TRUE,
        TRUE,
        ST_SetSRID(ST_MakePoint(79.9008, 6.7976), 4326),
        FALSE
    ),
    (
        '70000000-0000-0000-0000-000000000003',
        'MTR-903',
        'ACC-1003',
        '60000000-0000-0000-0000-000000000001',
        'Perera Domestic',
        'DOMESTIC',
        'STANDARD',
        5.0,
        TRUE,
        FALSE,
        ST_SetSRID(ST_MakePoint(79.9011, 6.7983), 4326),
        FALSE
    )
ON CONFLICT (meter_no) DO NOTHING;

-- discrepancy_meters is the geodesic distance between the two points, never typed in.
INSERT INTO spatial_conflicts (
    conflict_code, asset_type, asset_id, asset_code, feeder_code, pole_id, surveyor_id,
    legacy_geom, field_geom, discrepancy_meters, accuracy_meters, photo_exif_verified, status
)
SELECT
    'CONF-001',
    'POLE',
    '30000000-0000-0000-0000-000000000102',
    'P-102',
    '11kV-F04',
    '30000000-0000-0000-0000-000000000102',
    '00000000-0000-0000-0000-000000000003',
    pts.legacy_geom,
    pts.field_geom,
    ST_Distance(pts.legacy_geom::geography, pts.field_geom::geography),
    0.45,
    TRUE,
    'PENDING_RESOLUTION'
FROM (
    SELECT ST_SetSRID(ST_MakePoint(79.90010, 6.79720), 4326) AS legacy_geom,
           ST_SetSRID(ST_MakePoint(79.90014, 6.79724), 4326) AS field_geom
) AS pts
ON CONFLICT (conflict_code) DO NOTHING;
