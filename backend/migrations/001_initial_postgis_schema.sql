-- ============================================================================
-- GridX Migration 001: Initial PostgreSQL 16 + PostGIS 3.4 Physical Schema
-- Document Reference: GRIDX-DBD-001 (Version 3.0)
-- Includes the change list of the database document §8 (formerly "migration 003"),
-- folded in before any database applied this file.
-- Compatible with: Docker postgis/postgis, Supabase (PostGIS), self-hosted PG 16
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
SET search_path TO public, extensions;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- ----------------------------------------------------------------------------
-- 1. Enumerations
-- ----------------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE user_role_enum AS ENUM ('SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE feeder_status_enum AS ENUM ('ENERGIZED', 'DE_ENERGIZED', 'FAULT_TRIPPED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE pole_type_enum AS ENUM ('SPUN_CONCRETE', 'WOODEN', 'TUBULAR_STEEL', 'LATTICE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE pole_status_enum AS ENUM ('GOOD', 'DAMAGED', 'NEEDS_REPLACEMENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Equipment condition only. WARNING_OVERLOAD is legacy and must never be written:
-- loading is computed by fn_transformer_loading (Domain Rule 5).
DO $$ BEGIN
    CREATE TYPE transformer_status_enum AS ENUM ('NORMAL', 'WARNING_OVERLOAD', 'CRITICAL_FAULT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE switch_type_enum AS ENUM ('AIR_BREAK_SWITCH', 'DDLO_FUSE', 'AUTO_RECLOSER', 'LOAD_BREAK_SWITCH');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE switch_state_enum AS ENUM ('OPEN', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE voltage_level_enum AS ENUM ('33kV', '11kV', '400V_LV');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE conductor_type_enum AS ENUM ('ABC_70MM', 'ABC_50MM', 'BARE_ALL_ALUMINIUM', 'COPPER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE tariff_category_enum AS ENUM ('DOMESTIC', 'COMMERCIAL', 'INDUSTRIAL', 'RELIGIOUS');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE priority_level_enum AS ENUM ('STANDARD', 'HIGH_PRIORITY_HOSPITAL', 'HIGH_PRIORITY_WATER_PUMP');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE rule_severity_enum AS ENUM ('BLOCK_ERROR', 'WARNING_NOTICE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE draft_status_enum AS ENUM ('STAGED_DRAFT', 'PENDING_APPROVAL', 'PROMOTED_LIVE', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE conflict_status_enum AS ENUM ('PENDING_RESOLUTION', 'ACCEPTED_FIELD', 'KEPT_LEGACY');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 2. Identity & Governance Tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    role user_role_enum NOT NULL DEFAULT 'FIELD_SURVEYOR',
    assigned_area VARCHAR(100) DEFAULT 'Moratuwa / Katubedda',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login TIMESTAMP WITH TIME ZONE,   -- set on successful login
    last_seen TIMESTAMP WITH TIME ZONE     -- set by login and /auth/heartbeat; drives presence
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

CREATE TABLE IF NOT EXISTS planning_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    draft_code VARCHAR(40) UNIQUE NOT NULL,
    draft_name VARCHAR(150) NOT NULL,
    description TEXT,
    author_id UUID REFERENCES users(id) ON DELETE SET NULL,
    status draft_status_enum NOT NULL DEFAULT 'STAGED_DRAFT',
    reviewed_by_id UUID REFERENCES users(id) ON DELETE SET NULL,   -- set on promote and reject
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    submitted_at TIMESTAMP WITH TIME ZONE,
    reviewed_at TIMESTAMP WITH TIME ZONE,
    review_notes TEXT,                                             -- rejection reason / approval note
    promoted_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_planning_drafts_status ON planning_drafts (status);

-- ----------------------------------------------------------------------------
-- 3. Spatial Grid Topology Tables (EPSG:4326 + GiST Indexes)
--    Domain Rule 6: every spatial table has is_draft + draft_id, and a draft row
--    must always name its draft (chk_<table>_draft_has_draft_id).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS substations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    primary_voltage_kv FLOAT NOT NULL DEFAULT 33.0,
    secondary_voltage_kv FLOAT NOT NULL DEFAULT 11.0,
    capacity_mva FLOAT NOT NULL,
    geom GEOMETRY(Point, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_substations_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_substations_geom ON substations USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_substations_is_draft ON substations (is_draft);

CREATE TABLE IF NOT EXISTS feeders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    substation_id UUID NOT NULL REFERENCES substations(id) ON DELETE CASCADE,
    code VARCHAR(30) UNIQUE NOT NULL,
    voltage_kv FLOAT NOT NULL DEFAULT 11.0,
    max_capacity_amps FLOAT NOT NULL DEFAULT 400.0,
    status feeder_status_enum NOT NULL DEFAULT 'ENERGIZED',
    geom GEOMETRY(LineString, 4326),
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_feeders_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_feeders_geom ON feeders USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_feeders_substation ON feeders (substation_id);
CREATE INDEX IF NOT EXISTS idx_feeders_is_draft ON feeders (is_draft);

CREATE TABLE IF NOT EXISTS poles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) UNIQUE NOT NULL,
    feeder_id UUID NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    pole_type pole_type_enum NOT NULL DEFAULT 'SPUN_CONCRETE',
    height_meters FLOAT NOT NULL DEFAULT 10.0,
    status pole_status_enum NOT NULL DEFAULT 'GOOD',
    surveyor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    geom GEOMETRY(Point, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_poles_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_poles_geom ON poles USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_poles_feeder ON poles (feeder_id);
CREATE INDEX IF NOT EXISTS idx_poles_is_draft ON poles (is_draft);

-- Domain Rule 1: Strict start_pole_id (source side) and end_pole_id (load side) endpoints.
-- length_meters is always ST_Length(geom::geography), computed by the server.
CREATE TABLE IF NOT EXISTS conductors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) UNIQUE NOT NULL,
    feeder_id UUID NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    start_pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE RESTRICT,
    end_pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE RESTRICT,
    voltage_level voltage_level_enum NOT NULL DEFAULT '11kV',
    conductor_type conductor_type_enum NOT NULL DEFAULT 'ABC_70MM',
    length_meters FLOAT NOT NULL,
    geom GEOMETRY(LineString, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_conductor_distinct_poles CHECK (start_pole_id <> end_pole_id),
    CONSTRAINT chk_conductors_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_conductors_geom ON conductors USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_conductors_topology ON conductors (start_pole_id, end_pole_id);
CREATE INDEX IF NOT EXISTS idx_conductors_is_draft ON conductors (is_draft);

-- Domain Rule 3: Protective switchgear with current_state ('OPEN' stops traversal past its pole)
CREATE TABLE IF NOT EXISTS switches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) UNIQUE NOT NULL,
    pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE CASCADE,
    switch_type switch_type_enum NOT NULL DEFAULT 'AIR_BREAK_SWITCH',
    rated_current_amps FLOAT NOT NULL DEFAULT 400.0,
    normal_state switch_state_enum NOT NULL DEFAULT 'CLOSED',
    current_state switch_state_enum NOT NULL DEFAULT 'CLOSED',
    geom GEOMETRY(Point, 4326),
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_switches_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_switches_geom ON switches USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_switches_pole ON switches (pole_id);
CREATE INDEX IF NOT EXISTS idx_switches_is_draft ON switches (is_draft);

-- Domain Rule 5: Distribution transformers compute load dynamically via ADMD (no stored load column)
CREATE TABLE IF NOT EXISTS transformers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) UNIQUE NOT NULL,
    pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE CASCADE,
    feeder_id UUID NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    rated_kva FLOAT NOT NULL,
    primary_voltage_v FLOAT NOT NULL DEFAULT 11000.0,
    secondary_voltage_v FLOAT NOT NULL DEFAULT 415.0,
    phase_a_amps FLOAT DEFAULT 0.0,
    phase_b_amps FLOAT DEFAULT 0.0,
    phase_c_amps FLOAT DEFAULT 0.0,
    oil_temp_celsius FLOAT,
    power_factor FLOAT,
    telemetry_updated_at TIMESTAMP WITH TIME ZONE,   -- when the telemetry fields were last set
    manufacturer VARCHAR(100),
    year_installed INTEGER,
    status transformer_status_enum NOT NULL DEFAULT 'NORMAL',
    geom GEOMETRY(Point, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_transformers_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_transformers_geom ON transformers USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_transformers_pole ON transformers (pole_id);
CREATE INDEX IF NOT EXISTS idx_transformers_is_draft ON transformers (is_draft);

-- Domain Rule 2: Customer meters link ONLY to transformers via transformer_id
CREATE TABLE IF NOT EXISTS meters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meter_no VARCHAR(30) UNIQUE NOT NULL,
    account_no VARCHAR(30) UNIQUE NOT NULL,
    transformer_id UUID NOT NULL REFERENCES transformers(id) ON DELETE CASCADE,
    customer_name VARCHAR(100) NOT NULL,
    tariff_category tariff_category_enum NOT NULL DEFAULT 'DOMESTIC',
    priority_level priority_level_enum NOT NULL DEFAULT 'STANDARD',
    contract_demand_kva FLOAT NOT NULL DEFAULT 5.0,
    is_energized BOOLEAN NOT NULL DEFAULT TRUE,
    is_critical BOOLEAN NOT NULL DEFAULT FALSE,
    geom GEOMETRY(Point, 4326),
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    draft_id UUID REFERENCES planning_drafts(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_meters_draft_has_draft_id CHECK (NOT is_draft OR draft_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_meters_geom ON meters USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_meters_transformer ON meters (transformer_id);
CREATE INDEX IF NOT EXISTS idx_meters_is_draft ON meters (is_draft);

-- ----------------------------------------------------------------------------
-- 4. Electrical Rules, Mobile Sync, Spatial Conflicts & Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS electrical_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_code VARCHAR(30) UNIQUE NOT NULL,
    rule_name VARCHAR(100) NOT NULL,
    description TEXT,
    parameter_key VARCHAR(50) UNIQUE NOT NULL,
    threshold_value FLOAT NOT NULL,
    unit VARCHAR(30) NOT NULL DEFAULT '',
    severity rule_severity_enum NOT NULL DEFAULT 'BLOCK_ERROR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rules_parameter_key ON electrical_rules (parameter_key);

-- One row per POST /sync/batch; the source for GET /sync/queue
CREATE TABLE IF NOT EXISTS sync_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    surveyor_id UUID NOT NULL REFERENCES users(id),
    device_id VARCHAR(60) NOT NULL,
    battery_pct INTEGER,
    gnss_fix VARCHAR(30),
    gnss_accuracy_meters FLOAT,
    queued_records INTEGER,
    app_version VARCHAR(20),
    client_timestamp TIMESTAMP WITH TIME ZONE,
    record_count INTEGER NOT NULL DEFAULT 0,
    created_count INTEGER NOT NULL DEFAULT 0,
    updated_count INTEGER NOT NULL DEFAULT 0,
    conflict_count INTEGER NOT NULL DEFAULT 0,
    rejected_count INTEGER NOT NULL DEFAULT 0,
    received_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_sync_batches_battery_pct CHECK (battery_pct IS NULL OR battery_pct BETWEEN 0 AND 100)
);
CREATE INDEX IF NOT EXISTS idx_sync_batches_surveyor_received ON sync_batches (surveyor_id, received_at DESC);

-- One row per uploaded record; client_id makes re-uploads idempotent
CREATE TABLE IF NOT EXISTS survey_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id UUID NOT NULL REFERENCES sync_batches(id) ON DELETE CASCADE,
    client_id UUID UNIQUE NOT NULL,
    surveyor_id UUID NOT NULL REFERENCES users(id),
    asset_type VARCHAR(20) NOT NULL,
    asset_code VARCHAR(40) NOT NULL,
    field_geom GEOMETRY(Point, 4326) NOT NULL,
    accuracy_meters FLOAT,
    captured_at TIMESTAMP WITH TIME ZONE NOT NULL,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    photo_exif_verified BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    result VARCHAR(20) NOT NULL,
    asset_id UUID,                                    -- created / updated / conflicting asset
    message TEXT,                                     -- rejection or conflict message
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_survey_submissions_asset_type CHECK (asset_type IN ('POLE', 'TRANSFORMER', 'METER')),
    CONSTRAINT chk_survey_submissions_result
        CHECK (result IN ('ACCEPTED_CREATED', 'ACCEPTED_UPDATED', 'CONFLICT', 'REJECTED'))
);
CREATE INDEX IF NOT EXISTS idx_survey_submissions_geom ON survey_submissions USING GIST (field_geom);
CREATE INDEX IF NOT EXISTS idx_survey_submissions_surveyor_created ON survey_submissions (surveyor_id, created_at);

CREATE TABLE IF NOT EXISTS spatial_conflicts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conflict_code VARCHAR(40) UNIQUE NOT NULL,
    asset_type VARCHAR(40) NOT NULL,
    asset_id UUID,                                    -- id of the asset in its own table
    asset_code VARCHAR(40) NOT NULL,
    feeder_code VARCHAR(40),
    pole_id UUID REFERENCES poles(id) ON DELETE SET NULL,   -- set for pole conflicts (compatibility)
    surveyor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    submission_id UUID REFERENCES survey_submissions(id) ON DELETE SET NULL,
    legacy_geom GEOMETRY(Point, 4326) NOT NULL,
    field_geom GEOMETRY(Point, 4326) NOT NULL,
    -- Always ST_Distance(legacy_geom::geography, field_geom::geography); never typed in by hand
    discrepancy_meters FLOAT NOT NULL,
    accuracy_meters FLOAT DEFAULT 0.5,
    photo_url TEXT,
    photo_exif_verified BOOLEAN NOT NULL DEFAULT TRUE,
    conflict_reason TEXT NOT NULL DEFAULT 'Spatial distance offset exceeds 3.0m tolerance threshold',
    status conflict_status_enum NOT NULL DEFAULT 'PENDING_RESOLUTION',
    resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT chk_spatial_conflicts_asset_type CHECK (asset_type IN ('POLE', 'TRANSFORMER', 'METER'))
);
CREATE INDEX IF NOT EXISTS idx_spatial_conflicts_status ON spatial_conflicts (status);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID,
    details JSONB,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs (created_at DESC);

-- audit_logs is append-only: the application only inserts. Users are deactivated
-- (is_active = FALSE), never deleted, so the user_id SET NULL action never has to fire.
CREATE OR REPLACE FUNCTION fn_audit_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: % is not allowed', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_audit_logs_append_only();

-- ----------------------------------------------------------------------------
-- 5. Domain Rules 5 & 6: Dynamic CEB ADMD (0.4) Transformer Loading
--    Draft-aware (live + one draft). load_status is derived by the service from
--    the transformer_headroom_pct rule, so no thresholds are hardcoded here.
--    Rounding to 1 decimal happens in the API layer.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_transformer_loading(p_draft_id UUID DEFAULT NULL)
RETURNS TABLE (
    transformer_id UUID,
    transformer_code VARCHAR,
    pole_code VARCHAR,
    feeder_code VARCHAR,
    rated_kva FLOAT,
    is_draft BOOLEAN,
    connected_customer_count BIGINT,
    aggregate_contract_demand_kva FLOAT,
    dynamic_admd_load_kva FLOAT,
    utilization_pct FLOAT,
    thermal_headroom_kva FLOAT,
    critical_loads TEXT[]
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        t.id,
        t.code,
        p.code,
        f.code,
        t.rated_kva,
        t.is_draft,
        COUNT(m.id),
        COALESCE(SUM(m.contract_demand_kva), 0)::FLOAT,
        (COALESCE(SUM(m.contract_demand_kva), 0) * 0.4)::FLOAT,
        CASE WHEN t.rated_kva > 0
             THEN (COALESCE(SUM(m.contract_demand_kva), 0) * 0.4 / t.rated_kva * 100)::FLOAT
        END,
        (t.rated_kva - COALESCE(SUM(m.contract_demand_kva), 0) * 0.4)::FLOAT,
        COALESCE(
            ARRAY_AGG(m.customer_name::TEXT ORDER BY m.customer_name) FILTER (WHERE m.is_critical),
            ARRAY[]::TEXT[]
        )
    FROM transformers t
    JOIN poles p   ON p.id = t.pole_id
    JOIN feeders f ON f.id = t.feeder_id
    LEFT JOIN meters m
           ON m.transformer_id = t.id
          AND (m.is_draft = FALSE OR m.draft_id = p_draft_id)     -- Rule 6
    WHERE t.is_draft = FALSE OR t.draft_id = p_draft_id            -- Rule 6
    GROUP BY t.id, t.code, p.code, f.code, t.rated_kva, t.is_draft;
$$;

-- Live-network convenience view
CREATE OR REPLACE VIEW v_transformer_admd_loading AS
SELECT * FROM fn_transformer_loading(NULL::UUID);

-- ----------------------------------------------------------------------------
-- 6. Domain Rules 1, 3, 4 & 6: Downstream Outage Recursive CTE Trace
--    A pole carrying an effectively OPEN switch is reached (is_pruned = TRUE) but
--    not expanded. The root pole is never pruned. p_draft_id NULL = live only.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_trace_downstream(
    p_root_pole_id UUID,
    p_draft_id     UUID   DEFAULT NULL,   -- NULL = live network only
    p_force_open   UUID[] DEFAULT '{}',   -- switch ids treated as OPEN (what-if)
    p_force_closed UUID[] DEFAULT '{}'    -- switch ids treated as CLOSED (what-if)
)
RETURNS TABLE (pole_id UUID, pole_code VARCHAR, depth INT, is_pruned BOOLEAN)
LANGUAGE sql
STABLE
AS $$
    WITH RECURSIVE
    net_poles AS (                                   -- Rule 6: live + this draft
        SELECT id, code FROM poles
        WHERE is_draft = FALSE OR draft_id = p_draft_id
    ),
    net_conductors AS (
        SELECT start_pole_id, end_pole_id FROM conductors
        WHERE is_draft = FALSE OR draft_id = p_draft_id
    ),
    open_switch_poles AS (                           -- Rule 3: effective switch state
        SELECT DISTINCT sw.pole_id
        FROM switches sw
        WHERE (sw.is_draft = FALSE OR sw.draft_id = p_draft_id)
          AND CASE
                WHEN sw.id = ANY(p_force_open)   THEN TRUE
                WHEN sw.id = ANY(p_force_closed) THEN FALSE
                ELSE sw.current_state = 'OPEN'
              END
    ),
    trace AS (
        -- Anchor: the root pole is never pruned
        SELECT p.id AS pole_id,
               p.code AS pole_code,
               0 AS depth,
               ARRAY[p.id] AS visited,
               FALSE AS is_pruned
        FROM net_poles p
        WHERE p.id = p_root_pole_id

        UNION ALL

        -- Recursive member: follow conductors start -> end (Rule 1)
        SELECT c.end_pole_id,
               p.code,
               t.depth + 1,
               t.visited || c.end_pole_id,
               EXISTS (SELECT 1 FROM open_switch_poles o WHERE o.pole_id = c.end_pole_id)
        FROM trace t
        JOIN net_conductors c ON c.start_pole_id = t.pole_id
        JOIN net_poles p      ON p.id = c.end_pole_id
        WHERE NOT t.is_pruned                         -- Rule 3: reached, but not expanded
          AND NOT (c.end_pole_id = ANY(t.visited))    -- Rule 4: cycle guard
    )
    SELECT t.pole_id, t.pole_code, MIN(t.depth) AS depth, BOOL_OR(t.is_pruned) AS is_pruned
    FROM trace t
    GROUP BY t.pole_id, t.pole_code
    ORDER BY depth, t.pole_code;
$$;
