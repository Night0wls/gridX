-- GridX PostGIS 3.4 Relational Schema
-- Authoritative Single Source of Truth (SSOT) adhering to the 6 Golden Domain Rules

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- ============================================================================
-- 1. Identity & RBAC (Hasindu - Module 4)
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE user_role_enum AS ENUM ('SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    role user_role_enum NOT NULL DEFAULT 'FIELD_SURVEYOR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- 2. Substations (Primary Grid Injection: 33kV -> 11kV)
-- ============================================================================
CREATE TABLE IF NOT EXISTS substations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    primary_voltage_kv FLOAT NOT NULL DEFAULT 33.0,
    secondary_voltage_kv FLOAT NOT NULL DEFAULT 11.0,
    capacity_mva FLOAT NOT NULL,
    geom GEOMETRY(Point, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_substations_geom ON substations USING GIST (geom);

-- ============================================================================
-- 3. Feeders (11kV Medium-Voltage Feeders)
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE feeder_status_enum AS ENUM ('ENERGIZED', 'DE_ENERGIZED', 'FAULT_TRIPPED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS feeders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    substation_id UUID NOT NULL REFERENCES substations(id) ON DELETE CASCADE,
    code VARCHAR(30) UNIQUE NOT NULL,
    voltage_kv FLOAT NOT NULL DEFAULT 11.0,
    max_capacity_amps FLOAT NOT NULL DEFAULT 400.0,
    status feeder_status_enum NOT NULL DEFAULT 'ENERGIZED',
    geom GEOMETRY(LineString, 4326),
    is_draft BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_feeders_geom ON feeders USING GIST (geom);

-- ============================================================================
-- 4. Poles (Vertical Mounting Support Hubs)
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE pole_type_enum AS ENUM ('SPUN_CONCRETE', 'WOODEN', 'TUBULAR_STEEL', 'LATTICE');
    CREATE TYPE pole_status_enum AS ENUM ('GOOD', 'DAMAGED', 'NEEDS_REPLACEMENT');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS poles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(30) UNIQUE NOT NULL,
    feeder_id UUID NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    pole_type pole_type_enum NOT NULL DEFAULT 'SPUN_CONCRETE',
    height_meters FLOAT NOT NULL DEFAULT 10.0,
    status pole_status_enum NOT NULL DEFAULT 'GOOD',
    surveyor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    geom GEOMETRY(Point, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_poles_geom ON poles USING GIST (geom);

-- ============================================================================
-- 5. Transformers (11kV to 400V/230V Step-Down Units)
-- Rule 5: NO static current_load_kva. Dynamic ADMD load calculated via meters.
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE transformer_status_enum AS ENUM ('NORMAL', 'WARNING_OVERLOAD', 'CRITICAL_FAULT');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS transformers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(30) UNIQUE NOT NULL,
    pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE CASCADE,
    feeder_id UUID NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    rated_kva FLOAT NOT NULL,
    primary_voltage_v FLOAT NOT NULL DEFAULT 11000.0,
    secondary_voltage_v FLOAT NOT NULL DEFAULT 415.0,
    phase_a_amps FLOAT DEFAULT 0.0,
    phase_b_amps FLOAT DEFAULT 0.0,
    phase_c_amps FLOAT DEFAULT 0.0,
    status transformer_status_enum NOT NULL DEFAULT 'NORMAL',
    geom GEOMETRY(Point, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_transformers_geom ON transformers USING GIST (geom);

-- ============================================================================
-- 6. Switches (Air-Break Switches, Reclosers, DDLO Fuses)
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE switch_type_enum AS ENUM ('AIR_BREAK_SWITCH', 'DDLO_FUSE', 'AUTO_RECLOSER', 'LOAD_BREAK_SWITCH');
    CREATE TYPE switch_state_enum AS ENUM ('OPEN', 'CLOSED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS switches (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(30) UNIQUE NOT NULL,
    pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE CASCADE,
    switch_type switch_type_enum NOT NULL DEFAULT 'AIR_BREAK_SWITCH',
    rated_current_amps FLOAT NOT NULL DEFAULT 400.0,
    normal_state switch_state_enum NOT NULL DEFAULT 'CLOSED',
    current_state switch_state_enum NOT NULL DEFAULT 'CLOSED',
    geom GEOMETRY(Point, 4326),
    is_draft BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_switches_geom ON switches USING GIST (geom);

-- ============================================================================
-- 7. Conductors (Cables Connecting Poles)
-- Rule 1: STRICT start_pole_id & end_pole_id foreign keys (never from/to).
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE voltage_level_enum AS ENUM ('33kV', '11kV', '400V_LV');
    CREATE TYPE conductor_type_enum AS ENUM ('ABC_70MM', 'ABC_50MM', 'BARE_ALL_ALUMINIUM', 'COPPER');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS conductors (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    code VARCHAR(50) NOT NULL,
    feeder_id UUID NOT NULL REFERENCES feeders(id) ON DELETE CASCADE,
    start_pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE RESTRICT,
    end_pole_id UUID NOT NULL REFERENCES poles(id) ON DELETE RESTRICT,
    voltage_level voltage_level_enum NOT NULL DEFAULT '11kV',
    conductor_type conductor_type_enum NOT NULL DEFAULT 'ABC_70MM',
    length_meters FLOAT NOT NULL,
    geom GEOMETRY(LineString, 4326) NOT NULL,
    is_draft BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT chk_conductor_distinct_poles CHECK (start_pole_id <> end_pole_id)
);
CREATE INDEX IF NOT EXISTS idx_conductors_geom ON conductors USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_conductors_topology ON conductors (start_pole_id, end_pole_id);

-- ============================================================================
-- 8. Customer Meters (Strict Rule 2: Connected ONLY to Transformers)
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE tariff_category_enum AS ENUM ('DOMESTIC', 'COMMERCIAL', 'INDUSTRIAL', 'RELIGIOUS');
    CREATE TYPE priority_level_enum AS ENUM ('STANDARD', 'HIGH_PRIORITY_HOSPITAL', 'HIGH_PRIORITY_WATER_PUMP');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS meters (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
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
    is_draft BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_meters_geom ON meters USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_meters_transformer ON meters (transformer_id);

-- ============================================================================
-- 9. Electrical Governance Rules & Audit Logs
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE rule_severity_enum AS ENUM ('BLOCK_ERROR', 'WARNING_NOTICE');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS electrical_rules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    rule_code VARCHAR(30) UNIQUE NOT NULL,
    rule_name VARCHAR(100) NOT NULL,
    description TEXT,
    parameter_key VARCHAR(50) NOT NULL,
    threshold_value FLOAT NOT NULL,
    severity rule_severity_enum NOT NULL DEFAULT 'BLOCK_ERROR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id),
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID,
    details JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
