# GRIDX ELECTRICAL DISTRIBUTION NETWORK MANAGEMENT SYSTEM
# COMPREHENSIVE DATABASE DESIGN DOCUMENT

> **Document ID:** `GRIDX-DBD-001`  
> **Version:** `2.0 — Comprehensive Database Design`  
> **Date:** November 2026  
> **Organization:** GridX Engineering Team (Nightowls — Group 36)  
> **Academic Context:** IN2901 Software Development Project — Level 2, Faculty of Information Technology, University of Moratuwa  
> **Primary Database:** PostgreSQL 16.2 with PostGIS 3.4 Geospatial Extension  
> **Spatial Projection:** WGS84 Geographic Coordinate System (`EPSG:4326` / `SRID 4326`)  
> **Object-Relational Mapping:** SQLAlchemy 2.0 (Backend) / SQLite `sqflite` (Mobile Field Client)  
> **Database Architecture:** Spatial-Relational Distributed Model with Dual-Plane Draft Quarantining  
> **Document Status:** Authoritative Database Specification Baseline — Approved for Sprint Execution  

---

## 1. INTRODUCTION & OBJECTIVES

### 1.1 Purpose
This Comprehensive Database Design Document defines the physical schema, entity dictionaries, spatial reference systems, relational constraints, indexing strategies, recursive graph traversal queries, dynamic load aggregation models, and offline replication protocols for the **GridX Smart Electrical Distribution Network Mapping & Spatial Engine**.

The database functions as the foundational Single Source of Truth (SSOT) for all spatial assets, electrical connectivity topologies, and operational telemetry across Ceylon Electricity Board (CEB) and Lanka Electricity Company (LECO) distribution grids.

### 1.2 Database Design Objectives
The GridX database architecture is engineered to fulfill ten primary design objectives:
1. **Mathematical Spatial Precision:** Store all geographical coordinates with sub-meter accuracy using standardized PostGIS geometric types projected on the WGS84 ellipsoid (`EPSG:4326`).
2. **Topological Graph Integrity:** Model electrical network connectivity via explicit foreign key relationships on structural support nodes (`start_pole_id`, `end_pole_id`), ensuring deterministic graph directionality.
3. **Database-Kernel Graph Traversal:** Execute downstream outage de-energization traces entirely inside the database engine via recursive Common Table Expressions (CTEs), eliminating high-latency data transfers over the network.
4. **Physical Switchgear Pruning:** Enforce electrical circuit isolation by immediately halting recursive graph recursion at open protective switchgear (`current_state = 'OPEN'`).
5. **Visited-Array Cycle Guard:** Prevent runaway infinite query recursion in looped feeders or meshed ring-bus distribution topologies via array membership validation.
6. **Regulatory ADMD Load Formulation:** Compute distribution transformer apparent power loading dynamically at query time using the statutory **CEB After Diversity Maximum Demand (ADMD = 0.4)** factor, explicitly prohibiting obsolete static load columns.
7. **Dual-Plane Data Isolation:** Partition live operational network data from planning simulations using an indexed non-destructive flag (`is_draft: boolean`), preventing unapproved designs from rendering on operational consoles.
8. **Offline Mobile Synchronization:** Support disconnected rural survey operations using an aligned SQLite relational schema capable of atomic batch merges and spatial conflict arbitration.
9. **Spatial Indexing Performance:** Deliver sub-10 millisecond bounding-box query response times across hundreds of thousands of network assets using PostGIS Generalized Search Tree (GiST) R-Tree indexes.
10. **Immutable Governance Audit:** Maintain an unalterable append-only audit ledger recording every administrative action, plan promotion, and conflict resolution.

### 1.3 Selected Database Technology
* **PostgreSQL 16.2:** Enterprise-grade open-source object-relational database providing robust ACID transaction guarantees, parallel query execution, and high-performance JSONB indexing.
* **PostGIS 3.4 Spatial Extension:** Global industry gold standard for geospatial data persistence, offering native 2D/3D geometric types, R-tree spatial indexing (`GiST`), geodesic calculations via `geography` casting, and native GPU tile serialization via `ST_AsMVT()`.

---

## 2. CORE CONVENTIONS & DOMAIN RULES

### 2.1 The 6 Non-Negotiable Domain Rules (SSOT)
In accordance with `agent.md`, the database schema strictly enforces the following six non-negotiable domain rules:

```
+----------------------------------------------------------------------------------------------------+
|                                 THE 6 NON-NEGOTIABLE DOMAIN RULES                                  |
+---+----------------------------------+-------------------------------------------------------------+
| 1 | Conductor Foreign Keys           | Conductor endpoints MUST be named start_pole_id and         |
|   |                                  | end_pole_id. (Never from_pole_id or to_pole_id).            |
|   |                                  | Check constraint: (start_pole_id <> end_pole_id).           |
+---+----------------------------------+-------------------------------------------------------------+
| 2 | Customer Meter Connectivity      | Customer meters link ONLY to distribution transformers via  |
|   |                                  | transformer_id. (Meters NEVER have a direct pole FK).       |
+---+----------------------------------+-------------------------------------------------------------+
| 3 | Database-Side Switch Pruning     | Open air-break switches (current_state = 'OPEN') must be    |
|   |                                  | pruned during recursive CTE traversal. Traversal halts.     |
+---+----------------------------------+-------------------------------------------------------------+
| 4 | Visited-Array Cycle Guard        | Recursive member queries must assert:                       |
|   |                                  | NOT (c.end_pole_id = ANY(trace.visited)).                   |
+---+----------------------------------+-------------------------------------------------------------+
| 5 | Dynamic ADMD Transformer Loading | NO static column current_load_kva on transformers!          |
|   |                                  | Aggregate Load (kVA) = SUM(contract_demand_kva * 0.4).      |
|   |                                  | Overload Status = Aggregate Load > rated_kva.               |
+---+----------------------------------+-------------------------------------------------------------+
| 6 | Planning Sandbox Isolation       | All spatial assets must support is_draft: boolean. Live     |
|   |                                  | queries enforce is_draft = false; planning uses true.       |
+---+----------------------------------+-------------------------------------------------------------+
```

### 2.2 Table & Column Naming Conventions
* **Table Names:** Plural snake_case (e.g., `substations`, `feeders`, `poles`, `conductors`, `switches`, `transformers`, `meters`, `electrical_rules`, `audit_logs`, `users`).
* **Primary Keys:** UUID v4 column named `id`.
* **Foreign Keys:** Singular table name followed by `_id` (e.g., `feeder_id`, `substation_id`, `transformer_id`).
* **Geometric Columns:** Named `geom` with explicit SRID parameterization (`GEOMETRY(Point, 4326)` or `GEOMETRY(LineString, 4326)`).
* **Timestamps:** Standardized as `TIMESTAMP WITH TIME ZONE` defaulting to `CURRENT_TIMESTAMP`.

---

## 3. SPATIAL REFERENCE SYSTEM & POSTGIS STANDARDS

### 3.1 EPSG:4326 (WGS84) Geodetic Datum
All spatial coordinates are stored in **WGS84 (`EPSG:4326`)** latitude and longitude decimal degrees:
* Longitude bounds for Sri Lanka: $\approx 79.5^\circ\text{ E}$ to $82.0^\circ\text{ E}$.
* Latitude bounds for Sri Lanka: $\approx 5.8^\circ\text{ N}$ to $9.9^\circ\text{ N}$.
* Internal Coordinate Order: Standard GIS syntax `Point(longitude latitude)` (e.g., `POINT(79.8997 6.7969)` for Katubedda Substation).

### 3.2 PostGIS Geometry Types
* `GEOMETRY(Point, 4326)`: Applied to discrete assets: `substations`, `poles`, `switches`, `transformers`, and `meters`.
* `GEOMETRY(LineString, 4326)`: Applied to linear conductors: `feeders` and `conductors`.

### 3.3 GiST Spatial Indexing Strategy
Without spatial indexing, bounding box viewport lookups require $O(N)$ full table sequential scans. GridX deploys **Generalized Search Tree (GiST)** R-Tree spatial indexing across every table containing geometry columns:
```sql
CREATE INDEX idx_substations_geom   ON substations   USING GIST (geom);
CREATE INDEX idx_feeders_geom       ON feeders       USING GIST (geom);
CREATE INDEX idx_poles_geom         ON poles         USING GIST (geom);
CREATE INDEX idx_conductors_geom    ON conductors    USING GIST (geom);
CREATE INDEX idx_switches_geom      ON switches      USING GIST (geom);
CREATE INDEX idx_transformers_geom  ON transformers  USING GIST (geom);
CREATE INDEX idx_meters_geom        ON meters        USING GIST (geom);
```

### 3.4 Bounding Box Intersections & ST_MakeEnvelope
When client mapping consoles pan or zoom, the backend uses the high-performance PostGIS bounding box overlap operator (`&&`):
```sql
SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(ST_AsGeoJSON(t.*)::json), '[]'::json)
)
FROM (
    SELECT id, code, geom, is_draft
    FROM poles
    WHERE is_draft = FALSE
      AND geom && ST_MakeEnvelope(:min_lon, :min_lat, :max_lon, :max_lat, 4326)
) t;
```

---

## 4. COMPLETE ENTITY DICTIONARIES & DATA MODELS

### 4.1 Enumerations
All enumerations are created as native PostgreSQL enum types:

```sql
CREATE TYPE user_role_enum AS ENUM ('SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR');
CREATE TYPE feeder_status_enum AS ENUM ('ENERGIZED', 'DE_ENERGIZED', 'FAULT_TRIPPED');
CREATE TYPE pole_type_enum AS ENUM ('SPUN_CONCRETE', 'WOODEN', 'TUBULAR_STEEL', 'LATTICE');
CREATE TYPE pole_status_enum AS ENUM ('GOOD', 'DAMAGED', 'NEEDS_REPLACEMENT');
CREATE TYPE transformer_status_enum AS ENUM ('NORMAL', 'WARNING_OVERLOAD', 'CRITICAL_FAULT');
CREATE TYPE switch_type_enum AS ENUM ('AIR_BREAK_SWITCH', 'DDLO_FUSE', 'AUTO_RECLOSER', 'LOAD_BREAK_SWITCH');
CREATE TYPE switch_state_enum AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE voltage_level_enum AS ENUM ('33kV', '11kV', '400V_LV');
CREATE TYPE conductor_type_enum AS ENUM ('ABC_70MM', 'ABC_50MM', 'BARE_ALL_ALUMINIUM', 'COPPER');
CREATE TYPE tariff_category_enum AS ENUM ('DOMESTIC', 'COMMERCIAL', 'INDUSTRIAL', 'RELIGIOUS');
CREATE TYPE priority_level_enum AS ENUM ('STANDARD', 'HIGH_PRIORITY_HOSPITAL', 'HIGH_PRIORITY_WATER_PUMP');
CREATE TYPE rule_severity_enum AS ENUM ('BLOCK_ERROR', 'WARNING_NOTICE');
```

---

### 4.2 Entity: `substations`
Represents primary grid injection substations transforming 33 kV sub-transmission down to 11 kV primary distribution.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `code` | `VARCHAR(30)` | No | — | Unique utility code (e.g., `GSS-KATUBEDDA`). |
| `name` | `VARCHAR(100)` | No | — | Descriptive substation name. |
| `primary_voltage_kv` | `FLOAT` | No | `33.0` | High-side nominal voltage (kV). |
| `secondary_voltage_kv` | `FLOAT` | No | `11.0` | Low-side nominal voltage (kV). |
| `capacity_mva` | `FLOAT` | No | — | Total transformer bank rating in MVA. |
| `geom` | `GEOMETRY(Point, 4326)` | No | — | Spatial coordinate in WGS84. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag (`FALSE` for live). |
| `created_at` | `TIMESTAMP WITH TZ` | No | `CURRENT_TIMESTAMP` | Record creation timestamp. |

---

### 4.3 Entity: `feeders`
Represents an 11 kV distribution feeder circuit originating from a substation circuit breaker.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `substation_id` | `UUID` | No | — | Foreign Key $\to$ `substations(id)` ON DELETE CASCADE. |
| `code` | `VARCHAR(30)` | No | — | Unique feeder identifier (e.g., `11kV-F04`). |
| `voltage_kv` | `FLOAT` | No | `11.0` | Nominal operating voltage (kV). |
| `max_capacity_amps` | `FLOAT` | No | `400.0` | Thermal current carrying capacity (Amperes). |
| `status` | `feeder_status_enum` | No | `'ENERGIZED'` | Operational status. |
| `geom` | `GEOMETRY(LineString, 4326)` | Yes | — | Centerline geometry of main feeder trunk. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag. |

---

### 4.4 Entity: `poles`
Structural support nodes carrying conductors, switchgear, and pole-mounted distribution transformers.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `code` | `VARCHAR(30)` | No | — | Unique pole code (e.g., `P-101`). |
| `feeder_id` | `UUID` | No | — | Foreign Key $\to$ `feeders(id)` ON DELETE CASCADE. |
| `pole_type` | `pole_type_enum` | No | `'SPUN_CONCRETE'` | Physical material specification. |
| `height_meters` | `FLOAT` | No | `10.0` | Height above ground level in meters. |
| `status` | `pole_status_enum` | No | `'GOOD'` | Maintenance condition. |
| `surveyor_id` | `UUID` | Yes | — | Foreign Key $\to$ `users(id)` ON DELETE SET NULL. |
| `geom` | `GEOMETRY(Point, 4326)` | No | — | Spatial coordinate in WGS84. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag. |
| `created_at` | `TIMESTAMP WITH TZ` | No | `CURRENT_TIMESTAMP` | Record creation timestamp. |

---

### 4.5 Entity: `conductors`
Physical power line spans connecting consecutive poles. Enforces **Rule 1 SSOT**.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `code` | `VARCHAR(50)` | No | — | Span identifier (e.g., `SPAN-101-102`). |
| `feeder_id` | `UUID` | No | — | Foreign Key $\to$ `feeders(id)` ON DELETE CASCADE. |
| `start_pole_id` | `UUID` | No | — | **Rule 1:** Foreign Key $\to$ `poles(id)` ON DELETE RESTRICT. |
| `end_pole_id` | `UUID` | No | — | **Rule 1:** Foreign Key $\to$ `poles(id)` ON DELETE RESTRICT. |
| `voltage_level` | `voltage_level_enum` | No | `'11kV'` | Voltage classification (`33kV`, `11kV`, `400V_LV`). |
| `conductor_type` | `conductor_type_enum` | No | `'ABC_70MM'` | Cable construction specification. |
| `length_meters` | `FLOAT` | No | — | Span length in meters (Statutory: $\le 45.0\text{ m}$). |
| `geom` | `GEOMETRY(LineString, 4326)` | No | — | Spatial span geometry. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag. |

* **Check Constraint:** `CONSTRAINT chk_conductor_distinct_poles CHECK (start_pole_id <> end_pole_id)`

---

### 4.6 Entity: `switches`
Protective switchgear mounted on poles. Enforces **Rule 3 SSOT**.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `code` | `VARCHAR(30)` | No | — | Unique switchgear code (e.g., `ABS-03`). |
| `pole_id` | `UUID` | No | — | Foreign Key $\to$ `poles(id)` ON DELETE CASCADE. |
| `switch_type` | `switch_type_enum` | No | `'AIR_BREAK_SWITCH'` | Protective device classification. |
| `rated_current_amps` | `FLOAT` | No | `400.0` | Nominal continuous rated current (Amperes). |
| `normal_state` | `switch_state_enum` | No | `'CLOSED'` | Normal operating state (`OPEN` or `CLOSED`). |
| `current_state` | `switch_state_enum` | No | `'CLOSED'` | **Rule 3:** Current contact state. `OPEN` stops graph traversal. |
| `geom` | `GEOMETRY(Point, 4326)` | Yes | — | Spatial point location. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag. |

---

### 4.7 Entity: `transformers`
Step-down distribution transformers stepping 11 kV down to 400 V / 230 V. Enforces **Rule 5 SSOT** (NO static `current_load_kva` column!).

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `code` | `VARCHAR(30)` | No | — | Unique transformer code (e.g., `DT-0482`). |
| `pole_id` | `UUID` | No | — | Foreign Key $\to$ `poles(id)` ON DELETE CASCADE. |
| `feeder_id` | `UUID` | No | — | Foreign Key $\to$ `feeders(id)` ON DELETE CASCADE. |
| `rated_kva` | `FLOAT` | No | — | Nominal nameplate rating in kVA (e.g., `160.0`). |
| `primary_voltage_v` | `FLOAT` | No | `11000.0` | Primary voltage rating in Volts. |
| `secondary_voltage_v` | `FLOAT` | No | `415.0` | Secondary voltage rating in Volts. |
| `phase_a_amps` | `FLOAT` | Yes | `0.0` | Live sensor telemetry: Phase A current (A). |
| `phase_b_amps` | `FLOAT` | Yes | `0.0` | Live sensor telemetry: Phase B current (A). |
| `phase_c_amps` | `FLOAT` | Yes | `0.0` | Live sensor telemetry: Phase C current (A). |
| `status` | `transformer_status_enum` | No | `'NORMAL'` | Operating status. |
| `geom` | `GEOMETRY(Point, 4326)` | No | — | Spatial coordinate in WGS84. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag. |

---

### 4.8 Entity: `meters`
Customer billing meters. Enforces **Rule 2 SSOT** (Links ONLY to distribution transformers via `transformer_id`).

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `meter_no` | `VARCHAR(30)` | No | — | Unique physical meter serial number (e.g., `MTR-901`). |
| `account_no` | `VARCHAR(30)` | No | — | Unique utility consumer billing account number. |
| `transformer_id` | `UUID` | No | — | **Rule 2:** Foreign Key $\to$ `transformers(id)` ON DELETE CASCADE. |
| `customer_name` | `VARCHAR(100)` | No | — | Registered consumer account name. |
| `tariff_category` | `tariff_category_enum` | No | `'DOMESTIC'` | Tariff tariff category (`DOMESTIC`, `COMMERCIAL`, etc.). |
| `priority_level` | `priority_level_enum` | No | `'STANDARD'` | Critical facility tagging (`HOSPITAL`, `WATER_PUMP`). |
| `contract_demand_kva` | `FLOAT` | No | `5.0` | **Rule 5:** Contract demand used for dynamic ADMD aggregation. |
| `is_energized` | `BOOLEAN` | No | `TRUE` | Real-time energized state. |
| `is_critical` | `BOOLEAN` | No | `FALSE` | Alarm trigger flag for vital civil infrastructure. |
| `geom` | `GEOMETRY(Point, 4326)` | Yes | — | Spatial coordinate in WGS84. **GiST indexed.** |
| `is_draft` | `BOOLEAN` | No | `FALSE` | **Rule 6:** Staging flag. |

---

### 4.9 Entity: `electrical_rules`
Stores dynamic statutory engineering rules and parameters governing network design and safety.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `rule_code` | `VARCHAR(30)` | No | — | Unique rule code (e.g., `R-MAX-SPAN-45M`). |
| `rule_name` | `VARCHAR(100)` | No | — | Human-readable title of rule. |
| `description` | `TEXT` | Yes | — | Statutory regulatory background. |
| `parameter_key` | `VARCHAR(50)` | No | — | System parameter key evaluated in code. |
| `threshold_value` | `FLOAT` | No | — | Numerical limit threshold. |
| `unit` | `VARCHAR(30)` | No | `''` | Engineering measurement unit (e.g., `meters`, `%`). |
| `severity` | `rule_severity_enum` | No | `'BLOCK_ERROR'` | Violation consequence (`BLOCK_ERROR` or `WARNING_NOTICE`). |
| `is_active` | `BOOLEAN` | No | `TRUE` | Active rule enforcement switch. |
| `created_by` | `UUID` | Yes | — | Foreign Key $\to$ `users(id)`. |

---

### 4.10 Entity: `audit_logs`
Immutable, append-only security and operational audit trail.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `user_id` | `UUID` | Yes | — | Foreign Key $\to$ `users(id)` ON DELETE SET NULL. |
| `action` | `VARCHAR(50)` | No | — | Operation code (e.g., `PROMOTE_PLAN`, `RESOLVE_CONFLICT`). |
| `entity_type` | `VARCHAR(50)` | No | — | Modified domain model name. |
| `entity_id` | `UUID` | Yes | — | Primary key of modified entity. |
| `details` | `JSONB` | Yes | — | JSON snapshot of changes and context. |
| `created_at` | `TIMESTAMP WITH TZ` | No | `CURRENT_TIMESTAMP` | Action execution timestamp. |

---

### 4.11 Entity: `users`
Authenticated personnel accounts, role designations, and security credentials.

| Column | Data Type | Nullable | Default | Description |
| :--- | :--- | :---: | :---: | :--- |
| `id` | `UUID` | No | `uuid_generate_v4()` | Primary Key. |
| `username` | `VARCHAR(50)` | No | — | Unique system username. |
| `email` | `VARCHAR(100)` | No | — | Unique validated utility email address. |
| `hashed_password` | `VARCHAR(255)` | No | — | Bcrypt password hash ($2b$12). |
| `role` | `user_role_enum` | No | `'FIELD_SURVEYOR'` | Role designation. |
| `is_active` | `BOOLEAN` | No | `TRUE` | Account active flag. |
| `created_at` | `TIMESTAMP WITH TZ` | No | `CURRENT_TIMESTAMP` | Account creation timestamp. |

---

## 5. POSTGRESQL DDL SCHEMA WITH GIST INDEXING

```sql
-- ============================================================================
-- GridX PostGIS 3.4 Relational Physical Schema DDL
-- Authoritative Single Source of Truth (SSOT) adhering to the 6 Golden Domain Rules
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- 1. Identity & RBAC Enums
DO $$ BEGIN
    CREATE TYPE user_role_enum AS ENUM ('SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR');
    CREATE TYPE feeder_status_enum AS ENUM ('ENERGIZED', 'DE_ENERGIZED', 'FAULT_TRIPPED');
    CREATE TYPE pole_type_enum AS ENUM ('SPUN_CONCRETE', 'WOODEN', 'TUBULAR_STEEL', 'LATTICE');
    CREATE TYPE pole_status_enum AS ENUM ('GOOD', 'DAMAGED', 'NEEDS_REPLACEMENT');
    CREATE TYPE transformer_status_enum AS ENUM ('NORMAL', 'WARNING_OVERLOAD', 'CRITICAL_FAULT');
    CREATE TYPE switch_type_enum AS ENUM ('AIR_BREAK_SWITCH', 'DDLO_FUSE', 'AUTO_RECLOSER', 'LOAD_BREAK_SWITCH');
    CREATE TYPE switch_state_enum AS ENUM ('OPEN', 'CLOSED');
    CREATE TYPE voltage_level_enum AS ENUM ('33kV', '11kV', '400V_LV');
    CREATE TYPE conductor_type_enum AS ENUM ('ABC_70MM', 'ABC_50MM', 'BARE_ALL_ALUMINIUM', 'COPPER');
    CREATE TYPE tariff_category_enum AS ENUM ('DOMESTIC', 'COMMERCIAL', 'INDUSTRIAL', 'RELIGIOUS');
    CREATE TYPE priority_level_enum AS ENUM ('STANDARD', 'HIGH_PRIORITY_HOSPITAL', 'HIGH_PRIORITY_WATER_PUMP');
    CREATE TYPE rule_severity_enum AS ENUM ('BLOCK_ERROR', 'WARNING_NOTICE');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 2. Users Table
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    role user_role_enum NOT NULL DEFAULT 'FIELD_SURVEYOR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

-- 3. Substations Table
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
CREATE INDEX IF NOT EXISTS idx_substations_is_draft ON substations (is_draft);

-- 4. Feeders Table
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
CREATE INDEX IF NOT EXISTS idx_feeders_substation ON feeders (substation_id);

-- 5. Poles Table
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
CREATE INDEX IF NOT EXISTS idx_poles_feeder ON poles (feeder_id);
CREATE INDEX IF NOT EXISTS idx_poles_is_draft ON poles (is_draft);

-- 6. Conductors Table (Rule 1 SSOT: start_pole_id and end_pole_id)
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
CREATE INDEX IF NOT EXISTS idx_conductors_is_draft ON conductors (is_draft);

-- 7. Switches Table (Rule 3 SSOT: current_state)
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
CREATE INDEX IF NOT EXISTS idx_switches_pole ON switches (pole_id);

-- 8. Transformers Table (Rule 5 SSOT: NO static current_load_kva column!)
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
CREATE INDEX IF NOT EXISTS idx_transformers_pole ON transformers (pole_id);
CREATE INDEX IF NOT EXISTS idx_transformers_is_draft ON transformers (is_draft);

-- 9. Customer Meters Table (Rule 2 SSOT: Links ONLY to transformers via transformer_id)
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
CREATE INDEX IF NOT EXISTS idx_meters_is_draft ON meters (is_draft);

-- 10. Electrical Rules Table
CREATE TABLE IF NOT EXISTS electrical_rules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    rule_code VARCHAR(30) UNIQUE NOT NULL,
    rule_name VARCHAR(100) NOT NULL,
    description TEXT,
    parameter_key VARCHAR(50) NOT NULL,
    threshold_value FLOAT NOT NULL,
    unit VARCHAR(30) NOT NULL DEFAULT '',
    severity rule_severity_enum NOT NULL DEFAULT 'BLOCK_ERROR',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_rules_parameter_key ON electrical_rules (parameter_key);

-- 11. Immutable Audit Log Table
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id UUID,
    details JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs (created_at DESC);
```

---

## 6. ENTITY RELATIONSHIP DIAGRAMS (MERMAID)

```mermaid
erDiagram
    substations ||--o{ feeders : "originates (1:N)"
    feeders ||--o{ poles : "supports (1:N)"
    feeders ||--o{ conductors : "segments (1:N)"
    feeders ||--o{ transformers : "supplies (1:N)"
    
    poles ||--o{ conductors : "start_pole (1:N)"
    poles ||--o{ conductors : "end_pole (1:N)"
    poles ||--o{ switches : "mounts (1:N)"
    poles ||--o| transformers : "mounts (1:1)"
    
    transformers ||--o{ meters : "energizes (1:N)"
    
    users ||--o{ poles : "surveys (1:N)"
    users ||--o{ electrical_rules : "configures (1:N)"
    users ||--o{ audit_logs : "triggers (1:N)"

    substations {
        uuid id PK
        varchar code UK
        varchar name
        float primary_voltage_kv
        float secondary_voltage_kv
        float capacity_mva
        geometry geom "Point, 4326"
        boolean is_draft
        timestamp created_at
    }

    feeders {
        uuid id PK
        uuid substation_id FK
        varchar code UK
        float voltage_kv
        float max_capacity_amps
        feeder_status_enum status
        geometry geom "LineString, 4326"
        boolean is_draft
    }

    poles {
        uuid id PK
        varchar code UK
        uuid feeder_id FK
        pole_type_enum pole_type
        float height_meters
        pole_status_enum status
        uuid surveyor_id FK
        geometry geom "Point, 4326"
        boolean is_draft
        timestamp created_at
    }

    conductors {
        uuid id PK
        varchar code
        uuid feeder_id FK
        uuid start_pole_id FK "Rule 1 SSOT"
        uuid end_pole_id FK "Rule 1 SSOT"
        voltage_level_enum voltage_level
        conductor_type_enum conductor_type
        float length_meters
        geometry geom "LineString, 4326"
        boolean is_draft
    }

    switches {
        uuid id PK
        varchar code UK
        uuid pole_id FK
        switch_type_enum switch_type
        float rated_current_amps
        switch_state_enum normal_state
        switch_state_enum current_state "Rule 3 SSOT"
        geometry geom "Point, 4326"
        boolean is_draft
    }

    transformers {
        uuid id PK
        varchar code UK
        uuid pole_id FK
        uuid feeder_id FK
        float rated_kva
        float primary_voltage_v
        float secondary_voltage_v
        float phase_a_amps
        float phase_b_amps
        float phase_c_amps
        transformer_status_enum status
        geometry geom "Point, 4326"
        boolean is_draft
    }

    meters {
        uuid id PK
        varchar meter_no UK
        varchar account_no UK
        uuid transformer_id FK "Rule 2 SSOT"
        varchar customer_name
        tariff_category_enum tariff_category
        priority_level_enum priority_level
        float contract_demand_kva "Rule 5 ADMD"
        boolean is_energized
        boolean is_critical
        geometry geom "Point, 4326"
        boolean is_draft
    }

    users {
        uuid id PK
        varchar username UK
        varchar email UK
        varchar hashed_password
        user_role_enum role
        boolean is_active
        timestamp created_at
    }

    electrical_rules {
        uuid id PK
        varchar rule_code UK
        varchar rule_name
        text description
        varchar parameter_key
        float threshold_value
        varchar unit
        rule_severity_enum severity
        boolean is_active
        uuid created_by FK
    }

    audit_logs {
        uuid id PK
        uuid user_id FK
        varchar action
        varchar entity_type
        uuid entity_id
        jsonb details
        timestamp created_at
    }
```

---

## 7. ELECTRICAL NETWORK GRAPH TRAVERSAL & RECURSIVE CTE

### 7.1 Graph Topology Design
GridX treats the electrical distribution network as a directed graph where:
* **Vertices ($V$):** `poles` table.
* **Edges ($E$):** `conductors` table directed from `start_pole_id` to `end_pole_id`.
* **Flow Inhibitors:** `switches` table. When `switches.current_state = 'OPEN'`, the edge terminating at or originating from that pole is disconnected from electrical continuity.

### 7.2 Downstream Recursive Outage Traversal SQL Query
This query executes downstream de-energization tracing in the database kernel, honoring **Rules 1, 2, 3, 4, 5, and 6**:

```sql
-- Downstream Recursive Outage Trace Query
-- Parameters:
--   :root_pole_id (UUID)  - Origin pole downstream of breaker/switch trip
--   :is_draft     (BOOLEAN) - FALSE for operational live grid

WITH RECURSIVE downstream_trace AS (
    -- Anchor Member: Seed at root pole
    SELECT 
        p.id AS pole_id,
        p.code AS pole_code,
        p.feeder_id,
        0 AS depth,
        ARRAY[p.id] AS visited
    FROM poles p
    WHERE p.id = :root_pole_id
      AND p.is_draft = :is_draft

    UNION ALL

    -- Recursive Member: Follow conductors downstream
    SELECT 
        c.end_pole_id AS pole_id,
        p.code AS pole_code,
        p.feeder_id,
        t.depth + 1 AS depth,
        t.visited || c.end_pole_id AS visited
    FROM downstream_trace t
    -- Rule 1: Strict start_pole_id and end_pole_id
    JOIN conductors c ON c.start_pole_id = t.pole_id
    JOIN poles p ON p.id = c.end_pole_id
    WHERE c.is_draft = :is_draft
      AND p.is_draft = :is_draft
      -- Rule 4: Cycle Guard against infinite loops in ring configurations
      AND NOT (c.end_pole_id = ANY(t.visited))
      -- Rule 3: Database-Side Switch Pruning (Stop traversal past OPEN switchgear)
      AND NOT EXISTS (
          SELECT 1 
          FROM switches sw 
          WHERE sw.pole_id = c.end_pole_id 
            AND sw.current_state = 'OPEN' 
            AND sw.is_draft = :is_draft
      )
),
affected_transformers AS (
    SELECT 
        tr.id AS transformer_id,
        tr.code AS transformer_code,
        tr.pole_id,
        tr.rated_kva,
        dt.depth
    FROM downstream_trace dt
    JOIN transformers tr ON tr.pole_id = dt.pole_id
    WHERE tr.is_draft = :is_draft
),
transformer_loading AS (
    -- Rule 2: Meters connected ONLY via transformers
    -- Rule 5: Dynamic ADMD calculation: sum(contract_demand_kva * 0.4)
    SELECT 
        at.transformer_id,
        at.transformer_code,
        at.rated_kva,
        COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) AS calculated_admd_kva,
        COUNT(m.id) AS total_customer_meters,
        COUNT(CASE WHEN m.is_critical THEN 1 END) AS critical_customers_count,
        CASE 
            WHEN COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) > at.rated_kva THEN 'OVERLOADED'
            ELSE 'NORMAL'
        END AS load_status
    FROM affected_transformers at
    LEFT JOIN meters m ON m.transformer_id = at.transformer_id AND m.is_draft = :is_draft
    GROUP BY at.transformer_id, at.transformer_code, at.rated_kva
)
SELECT 
    (SELECT COUNT(DISTINCT pole_id) FROM downstream_trace) AS de_energized_poles_count,
    (SELECT COUNT(*) FROM affected_transformers) AS de_energized_transformers_count,
    (SELECT COALESCE(SUM(total_customer_meters), 0) FROM transformer_loading) AS de_energized_meters_count,
    (SELECT COALESCE(SUM(critical_customers_count), 0) FROM transformer_loading) AS critical_facilities_affected,
    (SELECT json_agg(transformer_loading.*) FROM transformer_loading) AS transformer_load_breakdown;
```

---

## 8. DYNAMIC ADMD AGGREGATION

### 8.1 CEB After Diversity Maximum Demand (ADMD) Formulation
Under Ceylon Electricity Board (CEB) Distribution Planning Code standards, individual customer maximum demands do not occur coincidentally. 
* Diversity factor for low-voltage residential/commercial networks: **$0.4$ ($40\%$)**.
* Transformer apparent loading formulation:
  $$\text{Aggregate ADMD Load (kVA)} = \sum_{m \in \text{Meters}(\text{Tx})} \left( \text{contract\_demand\_kva}_m \times 0.4 \right)$$
* Thermal utilization percentage:
  $$\text{Utilization (\%)} = \left( \frac{\text{Aggregate ADMD Load (kVA)}}{\text{rated\_kva}} \right) \times 100$$

### 8.2 Fleet Overload Evaluation SQL Query
```sql
SELECT 
    t.id AS transformer_id,
    t.code AS transformer_code,
    p.code AS pole_code,
    t.rated_kva,
    COUNT(m.id) AS connected_customer_count,
    COALESCE(SUM(m.contract_demand_kva), 0.0) AS aggregate_contract_demand_kva,
    ROUND((COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0))::numeric, 2) AS dynamic_admd_load_kva,
    ROUND(((COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) / t.rated_kva) * 100)::numeric, 1) AS utilization_pct,
    ROUND((t.rated_kva - COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0))::numeric, 2) AS thermal_headroom_kva,
    CASE 
        WHEN COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) > t.rated_kva THEN 'CRITICAL_OVERLOAD'
        WHEN COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) > (t.rated_kva * 0.8) THEN 'WARNING_HEADROOM'
        ELSE 'NORMAL'
    END AS operational_status
FROM transformers t
JOIN poles p ON p.id = t.pole_id
LEFT JOIN meters m ON m.transformer_id = t.id AND m.is_draft = FALSE
WHERE t.is_draft = FALSE
GROUP BY t.id, t.code, p.code, t.rated_kva
ORDER BY utilization_pct DESC;
```

---

## 9. OFFLINE SQLITE SCHEMA & CONFLICT RESOLUTION

### 9.1 Mobile Field Survey SQLite Schema (`sqflite`)
```sql
CREATE TABLE IF NOT EXISTS staged_survey_poles (
    client_uuid TEXT PRIMARY KEY,
    pole_code TEXT NOT NULL,
    feeder_code TEXT NOT NULL,
    pole_type TEXT NOT NULL DEFAULT 'SPUN_CONCRETE',
    height_meters REAL NOT NULL DEFAULT 10.0,
    status TEXT NOT NULL DEFAULT 'GOOD',
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    altitude REAL,
    gps_accuracy_meters REAL,
    surveyor_id TEXT NOT NULL,
    photo_file_path TEXT,
    surveyed_at TEXT NOT NULL,
    sync_status TEXT NOT NULL DEFAULT 'STAGED_OFFLINE'
);

CREATE TABLE IF NOT EXISTS spatial_conflicts (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    asset_type TEXT NOT NULL,
    legacy_latitude REAL NOT NULL,
    legacy_longitude REAL NOT NULL,
    field_latitude REAL NOT NULL,
    field_longitude REAL NOT NULL,
    offset_distance_meters REAL NOT NULL,
    photo_url TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING_RESOLUTION',
    created_at TEXT NOT NULL
);
```

### 9.2 Geodesic Proximity Conflict Resolution Workflow
```
[Mobile Survey Upload] 
         │
         ▼
[Compute Geodesic Offset] ───> ST_Distance(legacy_geom::geography, field_geom::geography)
         │
         ├── Offset <= 3.0m ───> [Automatic Precision Update in PostGIS]
         │
         └── Offset > 3.0m ────> [Register SPATIAL_CONFLICT in PENDING_RESOLUTION]
                                      │
                                      ▼
                                 [Area Engineer Web Review Modal]
                                      ├── Accept Field Coordinates (RTK GNSS)
                                      └── Retain Legacy Coordinate
```

---

## 10. MIGRATION & BACKUP STRATEGY

### 10.1 Schema Migration Management (Alembic)
* Schema evolutions are tracked as linear, forward-compatible revision scripts in `backend/alembic/versions/`.
* Every migration script must define both `upgrade()` and `downgrade()` functions.
* Zero-downtime deployment guidelines: Add columns as nullable or with defaults before applying `NOT NULL` constraints.

### 10.2 Automated Backup Schedules (`pg_dump`)
* **Daily Full Dump:** Automated compressed custom archive dump executed at 02:00 AM local time:
  ```bash
  pg_dump -Fc -U gridx_user -d gridx -f /backups/gridx_$(date +%Y%m%d_%H%M%S).dump
  ```
* **Hourly Continuous Archiving (WAL):** Write-Ahead Logging (WAL) files shipped continuously to secure MinIO offsite object storage.

### 10.3 Recovery Objectives
* **Recovery Point Objective (RPO):** $< 15\text{ minutes}$ via continuous WAL streaming.
* **Recovery Time Objective (RTO):** $< 30\text{ minutes}$ for complete database restoration.

---

> **End of Document: GRIDX-DBD-001 (Version 2.0)**  
> *Authoritative database specification baseline certified for IN2901 Level 2 Sprint 2 development.*
