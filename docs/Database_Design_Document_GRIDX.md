# GRIDX ELECTRICAL DISTRIBUTION NETWORK MANAGEMENT SYSTEM
# DATABASE DESIGN DOCUMENT

> **Document ID:** `GRIDX-DBD-001`
> **Version:** `3.0 — Settled Design (2026-12-14)`
> **Organization:** GridX Engineering Team (Nightowls — Group 36)
> **Academic Context:** IN2901 Software Development Project — Level 2, Faculty of Information Technology, University of Moratuwa
> **Primary Database:** PostgreSQL 16 with PostGIS 3.4 or newer
> **Spatial Reference:** WGS84 (`EPSG:4326` / SRID 4326)
> **Access Layer:** SQLAlchemy 2.0 (sync, psycopg2) + GeoAlchemy2 on the backend; SQLite (`sqflite`) on the mobile client
> **Executable Schema:** `backend/migrations/*.sql`, applied by `python -m app.db.migrate`

**How to read this document.** The SQL files in `backend/migrations/` are the executable schema. This document explains them and is kept in step with them; it does not copy the full DDL, because copies drift. Columns and objects marked **(003)** are required by the settled API contract but not yet in a migration — they are listed in §8. The `database/` folder at the repository root is **deprecated** and must not be used.

---

## 1. INTRODUCTION & OBJECTIVES

### 1.1 Purpose
This document defines the physical schema, entity dictionaries, spatial standards, constraints, indexing, recursive graph traversal, dynamic load aggregation, the reference seed dataset and the offline replication model for GridX.

### 1.2 Design objectives
1. **Spatial precision:** store coordinates in PostGIS geometry columns on `EPSG:4326`; compute distances geodesically.
2. **Topological integrity:** model connectivity with explicit conductor foreign keys (`start_pole_id`, `end_pole_id`) pointing away from the source.
3. **Traversal in the database:** run outage traces as recursive CTEs inside PostgreSQL.
4. **Switch pruning:** stop recursion past poles with open switches (Rule 3).
5. **Cycle guard:** prevent infinite recursion in meshed or ring feeders (Rule 4).
6. **Dynamic ADMD loading:** compute transformer loading at query time (Rule 5); no stored load column.
7. **Draft isolation:** separate live and planning data with `is_draft` + `draft_id` (Rule 6).
8. **Offline sync:** record every field submission and isolate positional disagreements as conflicts.
9. **Index performance:** GiST indexes on every geometry column.
10. **Audit:** append-only log of every state-changing action.

---

## 2. CORE CONVENTIONS & DOMAIN RULES

### 2.1 The 6 domain rules (as enforced in the database)
| # | Rule | Database enforcement |
| :---: | :--- | :--- |
| 1 | Conductor foreign keys | `conductors.start_pole_id` / `end_pole_id` → `poles(id)` `ON DELETE RESTRICT`; `CHECK (start_pole_id <> end_pole_id)`. `start_pole_id` is the source-side pole; traversal walks start → end only. |
| 2 | Meter connectivity | `meters.transformer_id` → `transformers(id)`; meters have no pole column. |
| 3 | Switch pruning | `fn_trace_downstream` (§6): a pole with an effectively `OPEN` switch is returned but not expanded. |
| 4 | Cycle guard | `NOT (c.end_pole_id = ANY(t.visited))` in the recursive member. |
| 5 | Dynamic ADMD loading | No load column on `transformers`. `fn_transformer_loading` (§7) computes `SUM(contract_demand_kva * 0.4)`. |
| 6 | Draft isolation | `is_draft` + `draft_id` on all seven spatial tables. Live: `is_draft = FALSE`. Planning for draft D: `is_draft = FALSE OR draft_id = D`. |

### 2.2 Naming conventions
* Tables: plural `snake_case` (`poles`, `electrical_rules`, `survey_submissions`).
* Primary keys: UUID column `id`, default `gen_random_uuid()` (pgcrypto).
* Foreign keys: singular table name + `_id` (`feeder_id`, `transformer_id`).
* Human codes: `code` (unique), or `meter_no`, `rule_code`, `draft_code`, `conflict_code`.
* Geometry columns: `geom` with explicit type and SRID; `legacy_geom` / `field_geom` on conflicts.
* Timestamps: `TIMESTAMP WITH TIME ZONE`, default `CURRENT_TIMESTAMP`, stored in UTC.

---

## 3. SPATIAL REFERENCE SYSTEM & POSTGIS STANDARDS

### 3.1 EPSG:4326 (WGS84)
* Sri Lanka spans roughly longitude 79.5° E – 82.0° E and latitude 5.8° N – 9.9° N.
* Coordinate order is always longitude, latitude: `ST_SetSRID(ST_MakePoint(79.8997, 6.7969), 4326)` for Katubedda Grid Substation.

### 3.2 Geometry types
* `GEOMETRY(Point, 4326)`: `substations`, `poles`, `switches`, `transformers`, `meters`, `survey_submissions.field_geom`, conflict geometries.
* `GEOMETRY(LineString, 4326)`: `feeders`, `conductors`.

### 3.3 Distances and lengths
Planar degree distances are wrong for engineering limits. Always cast to `geography`:
```sql
-- Survey offset in metres (conflict detection)
SELECT ST_Distance(p.geom::geography, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography)
FROM poles p WHERE p.code = :code;

-- Conductor length in metres (computed by the server, never client-supplied)
UPDATE conductors SET length_meters = ST_Length(geom::geography) WHERE id = :id;
```

### 3.4 GiST indexes and bounding-box queries
Every geometry column has a GiST index (`idx_<table>_geom`). Viewport queries use the index-backed overlap operator:
```sql
SELECT id, code, ST_AsGeoJSON(geom)::json AS geometry
FROM poles
WHERE is_draft = FALSE
  AND geom && ST_MakeEnvelope(:min_lon, :min_lat, :max_lon, :max_lat, 4326);
```
`bbox` values are validated (four finite numbers, longitude −180..180, latitude −90..90, min < max) and always passed as bound parameters.

---

## 4. ENTITY DICTIONARIES

### 4.1 Enumerations (native PostgreSQL enums)
| Enum | Values |
| :--- | :--- |
| `user_role_enum` | `SUPER_ADMIN`, `AREA_ENGINEER`, `FIELD_SURVEYOR` |
| `feeder_status_enum` | `ENERGIZED`, `DE_ENERGIZED`, `FAULT_TRIPPED` |
| `pole_type_enum` | `SPUN_CONCRETE`, `WOODEN`, `TUBULAR_STEEL`, `LATTICE` |
| `pole_status_enum` | `GOOD`, `DAMAGED`, `NEEDS_REPLACEMENT` |
| `transformer_status_enum` | `NORMAL`, `WARNING_OVERLOAD`, `CRITICAL_FAULT` — equipment condition only; `WARNING_OVERLOAD` is legacy and must never be written (Rule 5) |
| `switch_type_enum` | `AIR_BREAK_SWITCH`, `DDLO_FUSE`, `AUTO_RECLOSER`, `LOAD_BREAK_SWITCH` |
| `switch_state_enum` | `OPEN`, `CLOSED` |
| `voltage_level_enum` | `33kV`, `11kV`, `400V_LV` |
| `conductor_type_enum` | `ABC_70MM`, `ABC_50MM`, `BARE_ALL_ALUMINIUM`, `COPPER` |
| `tariff_category_enum` | `DOMESTIC`, `COMMERCIAL`, `INDUSTRIAL`, `RELIGIOUS` |
| `priority_level_enum` | `STANDARD`, `HIGH_PRIORITY_HOSPITAL`, `HIGH_PRIORITY_WATER_PUMP` |
| `rule_severity_enum` | `BLOCK_ERROR`, `WARNING_NOTICE` |
| `draft_status_enum` | `STAGED_DRAFT`, `PENDING_APPROVAL`, `PROMOTED_LIVE`, `REJECTED` |
| `conflict_status_enum` | `PENDING_RESOLUTION`, `ACCEPTED_FIELD` **(003 rename)**, `KEPT_LEGACY` **(003 rename)** |

### 4.2 `users`
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `username` | VARCHAR(50) | No | — | Unique, `^[a-z0-9_]+$` |
| `email` | VARCHAR(100) | No | — | Unique, stored lowercase |
| `hashed_password` | VARCHAR(255) | No | — | bcrypt (`$2a$`/`$2b$`, cost 12) |
| `role` | `user_role_enum` | No | `FIELD_SURVEYOR` | |
| `assigned_area` | VARCHAR(100) | Yes | `'Moratuwa / Katubedda'` | Area name shown in the UI. Must match `operational_areas.name` to set `operational_area_id` |
| `operational_area_id` | UUID | Yes | — | **(003)** FK `operational_areas(id)` `ON DELETE SET NULL`; limits what an `AREA_ENGINEER` can access |
| `is_active` | BOOLEAN | No | `TRUE` | Disabled users cannot log in or use tokens |
| `created_at` | TIMESTAMPTZ | No | now | |
| `last_login` | TIMESTAMPTZ | Yes | — | **(003)** set on successful login |
| `last_seen` | TIMESTAMPTZ | Yes | — | **(003)** set by login and `/auth/heartbeat`; drives presence |

### 4.3 `planning_drafts`
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `draft_code` | VARCHAR(40) | No | — | Unique, generated `DRF-0001`… |
| `draft_name` | VARCHAR(150) | No | — | |
| `description` | TEXT | Yes | — | |
| `author_id` | UUID | Yes | — | FK `users(id)` `ON DELETE SET NULL` |
| `status` | `draft_status_enum` | No | `STAGED_DRAFT` | Workflow in the API document §9.1 |
| `reviewed_by_id` | UUID | Yes | — | FK `users(id)`; **(003)** renamed from `approved_by_id`; set on promote and reject |
| `created_at` | TIMESTAMPTZ | No | now | |
| `updated_at` | TIMESTAMPTZ | No | now | **(003)** |
| `submitted_at` | TIMESTAMPTZ | Yes | — | **(003)** |
| `reviewed_at` | TIMESTAMPTZ | Yes | — | **(003)** |
| `review_notes` | TEXT | Yes | — | **(003)** rejection reason / approval note |
| `promoted_at` | TIMESTAMPTZ | Yes | — | |

### 4.4 Spatial tables — common columns
All seven spatial tables (`substations`, `feeders`, `poles`, `conductors`, `switches`, `transformers`, `meters`) have:

| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `is_draft` | BOOLEAN | No | `FALSE` | Rule 6; B-tree indexed |
| `draft_id` | UUID | Yes | — | FK `planning_drafts(id)` `ON DELETE SET NULL`; set for draft rows and kept after promotion as lineage |
| `created_at` | TIMESTAMPTZ | No | now | |

**(003)** adds `CHECK (NOT is_draft OR draft_id IS NOT NULL)` to each, so a draft row can never be orphaned. Because the foreign key is `ON DELETE SET NULL`, the backend deletes a draft's elements before the draft row (API document §9.7).

### 4.5 `substations`
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `code` | VARCHAR(30) | No | — | Unique, e.g. `GSS-KATUBEDDA` |
| `name` | VARCHAR(100) | No | — | |
| `primary_voltage_kv` | FLOAT | No | `33.0` | |
| `secondary_voltage_kv` | FLOAT | No | `11.0` | |
| `capacity_mva` | FLOAT | No | — | |
| `operational_area_id` | UUID | Yes | — | **(003)** FK `operational_areas(id)` `ON DELETE SET NULL`; the area that owns this substation and everything it feeds |
| `geom` | GEOMETRY(Point, 4326) | No | — | GiST |

### 4.6 `feeders`
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `substation_id` | UUID | No | — | FK `substations(id)` `ON DELETE CASCADE` |
| `code` | VARCHAR(30) | No | — | Unique, e.g. `11kV-F04` |
| `voltage_kv` | FLOAT | No | `11.0` | |
| `max_capacity_amps` | FLOAT | No | `400.0` | |
| `status` | `feeder_status_enum` | No | `ENERGIZED` | |
| `geom` | GEOMETRY(LineString, 4326) | Yes | — | Trunk centreline; GiST |

### 4.7 `poles` (graph vertices)
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `code` | VARCHAR(30) | No | — | Unique, e.g. `P-101` |
| `feeder_id` | UUID | No | — | FK `feeders(id)` `ON DELETE CASCADE` |
| `pole_type` | `pole_type_enum` | No | `SPUN_CONCRETE` | |
| `height_meters` | FLOAT | No | `10.0` | |
| `status` | `pole_status_enum` | No | `GOOD` | |
| `surveyor_id` | UUID | Yes | — | FK `users(id)` `ON DELETE SET NULL`; last surveyor |
| `geom` | GEOMETRY(Point, 4326) | No | — | GiST |

### 4.8 `conductors` (graph edges, Rule 1)
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `code` | VARCHAR(50) | No | — | Unique, e.g. `SPAN-101-102` |
| `feeder_id` | UUID | No | — | FK `feeders(id)` `ON DELETE CASCADE` |
| `start_pole_id` | UUID | No | — | FK `poles(id)` `ON DELETE RESTRICT`; source side |
| `end_pole_id` | UUID | No | — | FK `poles(id)` `ON DELETE RESTRICT`; load side |
| `voltage_level` | `voltage_level_enum` | No | `11kV` | |
| `conductor_type` | `conductor_type_enum` | No | `ABC_70MM` | |
| `length_meters` | FLOAT | No | — | Always `ST_Length(geom::geography)`, computed by the server |
| `geom` | GEOMETRY(LineString, 4326) | No | — | First point at the start pole, last at the end pole; GiST |

Constraint `chk_conductor_distinct_poles CHECK (start_pole_id <> end_pole_id)`. Index `idx_conductors_topology (start_pole_id, end_pole_id)` serves the traversal join.

### 4.9 `switches` (Rule 3)
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `code` | VARCHAR(30) | No | — | Unique, e.g. `ABS-03` |
| `pole_id` | UUID | No | — | FK `poles(id)` `ON DELETE CASCADE` |
| `switch_type` | `switch_type_enum` | No | `AIR_BREAK_SWITCH` | |
| `rated_current_amps` | FLOAT | No | `400.0` | |
| `normal_state` | `switch_state_enum` | No | `CLOSED` | Designed state (`OPEN` = normally-open tie point) |
| `current_state` | `switch_state_enum` | No | `CLOSED` | Actual state; `OPEN` stops traversal |
| `geom` | GEOMETRY(Point, 4326) | Yes | — | Defaults to the pole point when null; GiST |

### 4.10 `transformers` (Rule 5: no load column)
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `code` | VARCHAR(30) | No | — | Unique, e.g. `DT-0482` |
| `pole_id` | UUID | No | — | FK `poles(id)` `ON DELETE CASCADE` |
| `feeder_id` | UUID | No | — | FK `feeders(id)` `ON DELETE CASCADE` |
| `rated_kva` | FLOAT | No | — | Nameplate rating |
| `primary_voltage_v` | FLOAT | No | `11000.0` | |
| `secondary_voltage_v` | FLOAT | No | `415.0` | |
| `phase_a_amps`, `phase_b_amps`, `phase_c_amps` | FLOAT | Yes | `0.0` | Manually entered telemetry |
| `oil_temp_celsius` | FLOAT | Yes | — | **(003)** |
| `power_factor` | FLOAT | Yes | — | **(003)** |
| `telemetry_updated_at` | TIMESTAMPTZ | Yes | — | **(003)** when the telemetry fields were last set |
| `manufacturer` | VARCHAR(100) | Yes | — | **(003)** |
| `year_installed` | INTEGER | Yes | — | **(003)** |
| `status` | `transformer_status_enum` | No | `NORMAL` | Equipment condition only |
| `geom` | GEOMETRY(Point, 4326) | No | — | GiST |

There is intentionally **no** `current_load_kva` column. Loading comes from `fn_transformer_loading` (§7).

### 4.11 `meters` (Rule 2)
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `meter_no` | VARCHAR(30) | No | — | Unique, e.g. `MTR-901` (the meter's "code") |
| `account_no` | VARCHAR(30) | No | — | Unique billing account |
| `transformer_id` | UUID | No | — | FK `transformers(id)` `ON DELETE CASCADE` — the only network link |
| `customer_name` | VARCHAR(100) | No | — | |
| `tariff_category` | `tariff_category_enum` | No | `DOMESTIC` | |
| `priority_level` | `priority_level_enum` | No | `STANDARD` | |
| `contract_demand_kva` | FLOAT | No | `5.0` | Input to ADMD |
| `is_energized` | BOOLEAN | No | `TRUE` | Not changed by outage simulations |
| `is_critical` | BOOLEAN | No | `FALSE` | Hospitals, water pumps, etc. |
| `geom` | GEOMETRY(Point, 4326) | Yes | — | GiST |

### 4.12 `electrical_rules`
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `rule_code` | VARCHAR(30) | No | — | Unique |
| `rule_name` | VARCHAR(100) | No | — | |
| `description` | TEXT | Yes | — | API returns `""` when null |
| `parameter_key` | VARCHAR(50) | No | — | Unique; the key services read |
| `threshold_value` | FLOAT | No | — | ≥ 0 (validated by the API) |
| `unit` | VARCHAR(30) | No | `''` | |
| `severity` | `rule_severity_enum` | No | `BLOCK_ERROR` | |
| `is_active` | BOOLEAN | No | `TRUE` | Inactive rules are not enforced |
| `created_by` | UUID | Yes | — | FK `users(id)` `ON DELETE SET NULL` |
| `updated_at` | TIMESTAMPTZ | No | now | |

The six seeded rules and their consumers are listed in `agent.md` §3.5.

### 4.13 `spatial_conflicts`
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK (API field `conflict_id`) |
| `conflict_code` | VARCHAR(40) | No | — | Unique, `CONF-001`… |
| `asset_type` | VARCHAR(40) | No | — | `POLE`, `TRANSFORMER` or `METER` |
| `asset_id` | UUID | Yes | — | **(003)** id of the asset in its own table |
| `asset_code` | VARCHAR(40) | No | — | |
| `feeder_code` | VARCHAR(40) | Yes | — | |
| `pole_id` | UUID | Yes | — | FK `poles(id)`; set for pole conflicts (kept for compatibility) |
| `surveyor_id` | UUID | Yes | — | FK `users(id)` |
| `submission_id` | UUID | Yes | — | **(003)** FK `survey_submissions(id)` `ON DELETE SET NULL` |
| `legacy_geom` | GEOMETRY(Point, 4326) | No | — | Asset position when the conflict was raised |
| `field_geom` | GEOMETRY(Point, 4326) | No | — | Surveyed position |
| `discrepancy_meters` | FLOAT | No | — | `ST_Distance(legacy_geom::geography, field_geom::geography)` — never typed in by hand |
| `accuracy_meters` | FLOAT | Yes | `0.5` | Reported GNSS accuracy |
| `photo_url` | TEXT | Yes | — | Unused until photo upload exists |
| `photo_exif_verified` | BOOLEAN | No | `TRUE` | As reported by the device |
| `conflict_reason` | TEXT | No | (tolerance text) | |
| `status` | `conflict_status_enum` | No | `PENDING_RESOLUTION` | |
| `resolved_by` | UUID | Yes | — | FK `users(id)` |
| `resolution_notes` | TEXT | Yes | — | **(003)** |
| `created_at` | TIMESTAMPTZ | No | now | |
| `resolved_at` | TIMESTAMPTZ | Yes | — | |

### 4.14 `sync_batches` **(003)**
One row per `POST /sync/batch`; the source for `/sync/queue`.

| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `surveyor_id` | UUID | No | — | FK `users(id)` |
| `device_id` | VARCHAR(60) | No | — | |
| `battery_pct` | INTEGER | Yes | — | 0–100 |
| `gnss_fix` | VARCHAR(30) | Yes | — | e.g. `RTK_FIXED` |
| `gnss_accuracy_meters` | FLOAT | Yes | — | |
| `queued_records` | INTEGER | Yes | — | Records still waiting on the device |
| `app_version` | VARCHAR(20) | Yes | — | |
| `client_timestamp` | TIMESTAMPTZ | Yes | — | |
| `record_count`, `created_count`, `updated_count`, `conflict_count`, `rejected_count` | INTEGER | No | `0` | |
| `received_at` | TIMESTAMPTZ | No | now | Index `(surveyor_id, received_at DESC)` |

### 4.15 `survey_submissions` **(003)**
One row per uploaded record; makes re-uploads idempotent through `client_id`.

| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `batch_id` | UUID | No | — | FK `sync_batches(id)` `ON DELETE CASCADE` |
| `client_id` | UUID | No | — | **Unique**; generated on the device |
| `surveyor_id` | UUID | No | — | FK `users(id)` |
| `asset_type` | VARCHAR(20) | No | — | `CHECK IN ('POLE','TRANSFORMER','METER')` |
| `asset_code` | VARCHAR(40) | No | — | |
| `field_geom` | GEOMETRY(Point, 4326) | No | — | GiST |
| `accuracy_meters` | FLOAT | Yes | — | |
| `captured_at` | TIMESTAMPTZ | No | — | |
| `properties` | JSONB | No | `'{}'` | As submitted |
| `photo_exif_verified` | BOOLEAN | No | `FALSE` | |
| `notes` | TEXT | Yes | — | |
| `result` | VARCHAR(20) | No | — | `CHECK IN ('ACCEPTED_CREATED','ACCEPTED_UPDATED','CONFLICT','REJECTED')` |
| `asset_id` | UUID | Yes | — | Created/updated/conflicting asset |
| `message` | TEXT | Yes | — | Rejection or conflict message |
| `created_at` | TIMESTAMPTZ | No | now | Index `(surveyor_id, created_at)` |

### 4.16 `audit_logs` (append-only)
| Column | Type | Null | Default | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `id` | UUID | No | `gen_random_uuid()` | PK |
| `user_id` | UUID | Yes | — | FK `users(id)` `ON DELETE SET NULL` |
| `action` | VARCHAR(50) | No | — | Code from the table below |
| `entity_type` | VARCHAR(50) | No | — | `USER`, `ELECTRICAL_RULE`, `PLANNING_DRAFT`, `SYNC_BATCH`, `SPATIAL_CONFLICT` |
| `entity_id` | UUID | Yes | — | |
| `details` | JSONB | Yes | — | Before/after values and context |
| `created_at` | TIMESTAMPTZ | No | now | Index `created_at DESC` |

| `action` | Written by |
| :--- | :--- |
| `CREATE_USER`, `UPDATE_USER_ROLE` | `POST /auth/users`, `PUT /auth/users/{id}/role` |
| `CREATE_RULE`, `UPDATE_RULE` | `POST /rules`, `PUT /rules/{id}` |
| `CREATE_DRAFT`, `UPDATE_DRAFT`, `DELETE_DRAFT`, `SUBMIT_DRAFT` | Planning draft endpoints |
| `PROMOTE_PLAN`, `REJECT_PLAN` | Promote / reject |
| `SYNC_BATCH` | `POST /sync/batch` |
| `RESOLVE_CONFLICT` | `POST /sync/conflicts/{id}/resolve` |

The application only inserts into `audit_logs`; it never updates or deletes rows. Migration 003 may add a trigger that raises an error on `UPDATE`/`DELETE`.

---

## 5. ENTITY RELATIONSHIP DIAGRAM

```mermaid
erDiagram
    substations ||--o{ feeders : "originates"
    feeders ||--o{ poles : "supports"
    feeders ||--o{ conductors : "segments"
    feeders ||--o{ transformers : "supplies"
    poles ||--o{ conductors : "start_pole_id (Rule 1)"
    poles ||--o{ conductors : "end_pole_id (Rule 1)"
    poles ||--o{ switches : "mounts"
    poles ||--o{ transformers : "mounts"
    transformers ||--o{ meters : "transformer_id (Rule 2)"

    planning_drafts ||--o{ poles : "draft_id (Rule 6)"
    planning_drafts ||--o{ conductors : "draft_id"
    planning_drafts ||--o{ transformers : "draft_id"
    planning_drafts ||--o{ meters : "draft_id"
    users ||--o{ planning_drafts : "author_id / reviewed_by_id"

    users ||--o{ sync_batches : "surveyor_id"
    sync_batches ||--o{ survey_submissions : "batch_id"
    survey_submissions ||--o| spatial_conflicts : "submission_id"
    poles ||--o{ spatial_conflicts : "pole_id"

    users ||--o{ electrical_rules : "created_by"
    users ||--o{ audit_logs : "user_id"

    poles {
        uuid id PK
        varchar code UK
        uuid feeder_id FK
        geometry geom "Point 4326"
        boolean is_draft
        uuid draft_id FK
    }
    conductors {
        uuid id PK
        varchar code UK
        uuid start_pole_id FK "source side"
        uuid end_pole_id FK "load side"
        voltage_level_enum voltage_level
        float length_meters "computed"
        geometry geom "LineString 4326"
        boolean is_draft
        uuid draft_id FK
    }
    switches {
        uuid id PK
        varchar code UK
        uuid pole_id FK
        switch_state_enum current_state "Rule 3"
    }
    transformers {
        uuid id PK
        varchar code UK
        uuid pole_id FK
        float rated_kva
        transformer_status_enum status "condition only"
    }
    meters {
        uuid id PK
        varchar meter_no UK
        uuid transformer_id FK "Rule 2"
        float contract_demand_kva "Rule 5 input"
        boolean is_critical
    }
    planning_drafts {
        uuid id PK
        varchar draft_code UK
        draft_status_enum status
    }
    spatial_conflicts {
        uuid id PK
        varchar conflict_code UK
        float discrepancy_meters
        conflict_status_enum status
    }
```
(Substations, feeders and switches also carry `draft_id`; those links are omitted from the diagram for readability.)

---

## 6. DOWNSTREAM GRAPH TRAVERSAL

### 6.1 Graph model
* **Vertices:** `poles`. **Edges:** `conductors`, directed `start_pole_id → end_pole_id` (source → load).
* **Flow inhibitors:** `switches` whose effective state is `OPEN`. The pole carrying such a switch is de-energised by an upstream fault, but nothing beyond it is fed through it.
* **Network scope:** live rows, plus one draft's rows when a `draft_id` is given (Rule 6).

### 6.2 `fn_trace_downstream` (003 — replaces `fn_trace_downstream_poles`)
The existing `fn_trace_downstream_poles` from 001 excludes poles with open switches entirely and only sees one plane (`is_draft = p_is_draft`). Migration 003 replaces it with:

```sql
DROP FUNCTION IF EXISTS fn_trace_downstream_poles(UUID, BOOLEAN);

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
```
Note: `draft_id = NULL` evaluates to NULL (false), so a NULL `p_draft_id` gives the live network only.

### 6.3 Building the outage result
The analytics service (`services/outage_trace.py`) calls the function once and derives the rest with set-based SQL over the returned poles (API document §8.1):
```sql
-- Isolated transformers (mounted on any reached pole, pruned or not)
SELECT tr.id, tr.code
FROM fn_trace_downstream(:root, :draft_id, :force_open, :force_closed) d
JOIN transformers tr ON tr.pole_id = d.pole_id
WHERE tr.is_draft = FALSE OR tr.draft_id = :draft_id;

-- Affected meters (Rule 2: only via transformer_id)
SELECT m.*
FROM meters m
WHERE m.transformer_id = ANY(:isolated_transformer_ids)
  AND (m.is_draft = FALSE OR m.draft_id = :draft_id);

-- De-energised conductors: every span leaving a reached, non-pruned pole
SELECT c.code
FROM conductors c
JOIN fn_trace_downstream(:root, :draft_id, :force_open, :force_closed) d
  ON d.pole_id = c.start_pole_id AND NOT d.is_pruned
WHERE c.is_draft = FALSE OR c.draft_id = :draft_id;
```

---

## 7. DYNAMIC ADMD AGGREGATION (Rule 5)

### 7.1 Formulation
Individual customers' maximum demands do not coincide. GridX uses the CEB After Diversity Maximum Demand factor 0.4:
$$\text{ADMD Load (kVA)} = \sum_{m \in \text{Meters(Tx)}} \text{contract\_demand\_kva}_m \times 0.4$$
$$\text{Utilization (\%)} = \frac{\text{ADMD Load}}{\text{rated\_kva}} \times 100 \qquad \text{Headroom (kVA)} = \text{rated\_kva} - \text{ADMD Load}$$
`load_status` (`NORMAL` / `HIGH_LOAD` / `OVERLOADED`) is derived by the service using the `transformer_headroom_pct` rule (`agent.md` §2 Rule 5). It is not stored and not hardcoded in SQL.

### 7.2 `fn_transformer_loading` and the view (003 — replaces the 001 view)
```sql
DROP VIEW IF EXISTS v_transformer_admd_loading;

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
CREATE VIEW v_transformer_admd_loading AS
SELECT * FROM fn_transformer_loading(NULL);
```
Rounding to one decimal place happens in the API layer.

---

## 8. PENDING MIGRATION 003 — CHANGE LIST

**Done on 14 Dec 2026:** every change below was folded into `001` (and the seed fixes of §9.2 into `002`) before anyone applied them, so there is no `003` file for this list. The **(003)** markers in this document only show which columns and objects came from it. Any new schema change goes in `003_*.sql` or later (never edit an applied migration).

| # | Change | Reason |
| :---: | :--- | :--- |
| 1 | `users`: add `last_login`, `last_seen` (TIMESTAMPTZ NULL) | Admin presence and directory (API §5) |
| 2 | `transformers`: add `oil_temp_celsius`, `power_factor`, `telemetry_updated_at`, `manufacturer`, `year_installed` | Asset detail and overload report (API §7.2, §8.2) |
| 3 | `ALTER TYPE conflict_status_enum RENAME VALUE 'RESOLVED_ACCEPT_FIELD' TO 'ACCEPTED_FIELD'` and `'RESOLVED_KEEP_LEGACY' TO 'KEPT_LEGACY'` | One status vocabulary |
| 4 | `planning_drafts`: rename `approved_by_id` → `reviewed_by_id`; add `updated_at`, `submitted_at`, `reviewed_at`, `review_notes` | Draft workflow (API §9) |
| 5 | Create `sync_batches` and `survey_submissions` (§4.14, §4.15) | Idempotent sync and `/sync/queue` |
| 6 | `spatial_conflicts`: add `asset_id`, `submission_id`, `resolution_notes` | Conflicts for all asset types, resolution notes |
| 7 | Add `CHECK (NOT is_draft OR draft_id IS NOT NULL)` to the seven spatial tables | No orphaned draft rows |
| 8 | Replace `fn_trace_downstream_poles` with `fn_trace_downstream` (§6.2) | Rule 3 and Rule 6 semantics, what-if overrides |
| 9 | Replace the `v_transformer_admd_loading` view with `fn_transformer_loading` + view (§7.2) | Draft-aware loading, no hardcoded thresholds |
| 10 | Optional: trigger blocking `UPDATE`/`DELETE` on `audit_logs` | Enforce append-only |

---

## 9. REFERENCE DATASET (SEED)

### 9.1 Contents of `002_seed_katubedda_grid.sql`
The seed is the reference dataset: every example in the docs is computed from it.

| Kind | Rows |
| :--- | :--- |
| Users | `hasindu_admin` (SUPER_ADMIN, id `…0001`), `kavindu_engineer` (AREA_ENGINEER, `…0002`), `gimhana_surveyor` (FIELD_SURVEYOR, `…0003`); password `password123` (development only) |
| Rules | `R-MAX-SPAN-45M`, `R-MAX-VDROP-6PCT`, `R-VOLT-MATCH`, `R-TRANS-HEADROOM-80`, `R-PHASE-UNBALANCE-15`, `R-SYNC-OFFSET-3M` |
| Substation | `GSS-KATUBEDDA` (63 MVA) at `[79.8997, 6.7969]` |
| Feeder | `11kV-F04` |
| Poles | `P-101` `[79.8998, 6.7970]`, `P-102` `[79.9001, 6.7972]`, `P-103` `[79.9004, 6.7975]`, `P-104` `[79.9007, 6.7978]`, `P-105` `[79.9010, 6.7981]` |
| Conductors | `SPAN-101-102`, `SPAN-102-103`, `SPAN-103-104` (11kV, bare aluminium); `SPAN-104-105` (400V_LV, ABC 70 mm²) |
| Switch | `ABS-03` (air-break, `CLOSED`) on `P-103` |
| Transformer | `DT-0482`, 160 kVA, on `P-104` |
| Meters on DT-0482 | `MTR-901` Silva Residence 5 kVA; `MTR-902` Katubedda Medical Clinic 45 kVA (critical, hospital); `MTR-903` Perera Domestic 5 kVA |
| Conflict | `CONF-001` on `P-102` |

Derived values used in the docs: DT-0482 has 55 kVA contract demand → 22.0 kVA ADMD → 13.8 % utilization, 138.0 kVA headroom, phase unbalance 3.5 %. A trace from `ABS-03` reaches `P-103`, `P-104`, `P-105` and isolates DT-0482 with 3 customers (1 critical).

### 9.2 Seed fixes required
**Done on 14 Dec 2026** (items 1–3, in `002`). Item 4 is not done.
1. `CONF-001`: `asset_type` `'SPUN_CONCRETE_POLE'` → `'POLE'`; set `asset_id`; compute `discrepancy_meters` with `ST_Distance(...::geography)` — the stored 4.82 is wrong; the real distance is **6.25 m**.
2. Recompute every `conductors.length_meters` as `ST_Length(geom::geography)`. Geometry gives 39.9 m for `SPAN-101-102` and **46.9 m** for the other three (the seed stores 39.5 / 42.0 / 41.2 / 38.4). The three 46.9 m live spans are above the 45 m planning limit; the span rule only checks draft conductors, so this does not block anything, but moving `P-103`…`P-105` slightly closer would make the demo cleaner.
3. `DT-0482`: set `oil_temp_celsius = 54.2`, `power_factor = 0.94`, `manufacturer = 'Lanka Transformers Limited (LTL)'`, `year_installed = 2021`, `telemetry_updated_at = now()`.
4. Optional overload demo: add a second transformer with enough real meters that its computed ADMD load exceeds its rating (the frontend fixtures call it `DT-0119`). Its load must come from meters, never a stored value.

---

## 10. OFFLINE MOBILE SCHEMA & CONFLICT WORKFLOW

### 10.1 Offline store on the device (`sqflite`)
The mobile app owns its SQLite schema (`gridx_mobile/lib/database/survey_database.dart`: tables `surveys` and `photos`). The server does not depend on those names, only on what each stored record can produce: one `records[]` item of `POST /sync/batch` (API §10.1).

| Sync field | What the device must keep | Closest current `surveys` column |
| :--- | :--- | :--- |
| `client_id` | A UUID made once per record, never changed | `id` (a UUID v4 today) |
| `asset_type` | `POLE`, `TRANSFORMER` or `METER` (upper case on the wire) | `asset_type` |
| `code` | The asset's code, e.g. `P-102` | `asset_id` |
| `longitude`, `latitude`, `accuracy_meters` | Position and GNSS accuracy | `longitude`, `latitude`, `accuracy` |
| `captured_at` | ISO 8601 UTC time of capture | `created_at` |
| `properties` | The required properties per asset type (API §10.1) | none yet (`asset_detail` and `condition` are free text) |
| `photo_exif_verified` | Result of the device's photo EXIF check | none yet (`photos` holds the files) |
| `notes` | Free text | `notes` |

The app keeps a `sync_status` per record (today `PENDING`, `SYNCED`, and `DEMO` for sample rows). Once upload exists it also needs states for the server's `CONFLICT` and `REJECTED` results. Because the server de-duplicates by `client_id`, a record whose upload was interrupted can be sent again safely.

### 10.2 Conflict workflow
```
[Mobile record uploaded]
         |
         v
[client_id already processed?] --yes--> [return stored result]
         | no
         v
[code matches a live asset?] --no--> [create asset if required properties present]
         | yes                         -> ACCEPTED_CREATED / REJECTED
         v
[offset = ST_Distance(asset.geom::geography, field_point::geography)]
         |
         +-- offset <= tolerance (rule, default 3.0 m) --> [update asset] -> ACCEPTED_UPDATED
         |
         +-- offset >  tolerance --> [spatial_conflicts: PENDING_RESOLUTION] -> CONFLICT
                                            |
                                            v
                              [Area Engineer reviews in the web app]
                                 |                         |
                         ACCEPTED_FIELD               KEPT_LEGACY
              (move asset; for poles also move      (no change)
               mounted switches/transformers and
               conductor end points, recompute lengths)
```

---

## 11. MIGRATION PROCESS & BACKUPS

### 11.1 Running migrations
Inside the backend container (`agent.md` §9.2), or from `backend/` in the optional virtual environment without the `docker compose exec backend` prefix:
```powershell
docker compose exec backend python -m app.db.migrate --status        # list APPLIED / PENDING files
docker compose exec backend python -m app.db.migrate                 # apply pending schema + seed files
docker compose exec backend python -m app.db.migrate --schema-only   # skip files with "seed" in the name
```
* Files are applied in name order and recorded in `schema_migrations`. Each file runs in one transaction.
* Forward-only: there are no down-migrations. To undo, write a new migration.
* Never edit a file that has been applied anywhere. Number new files `NNN_description.sql`; claim the number in your pull request.
* Migrations are applied only by this runner: by hand against the Docker database, or automatically when the `backend` container starts. Postgres init scripts are not used, because the runner could not record what they applied.
* In Docker, `POSTGRES_USER` is a superuser and the postgis image ships PostGIS, so `001` creates every extension itself. On a native install, create PostGIS as `postgres` first (`agent.md` §9.1, option C).

### 11.2 Test database
Use a separate `gridx_test` database (`TEST_DATABASE_URL` in `backend/.env`); in Docker, create it once with `docker compose exec db createdb -U gridx_user gridx_test`. Tests apply all migrations to it and may truncate tables freely. Never point tests at a shared or demo database.

### 11.3 Backups
Before a risky migration on a database you care about (e.g. the shared demo database):
```powershell
docker compose exec db pg_dump -Fc -U gridx_user -d gridx_db -f /tmp/gridx_backup.dump
docker compose cp db:/tmp/gridx_backup.dump .\gridx_backup.dump

# restore
docker compose cp .\gridx_backup.dump db:/tmp/gridx_backup.dump
docker compose exec db pg_restore -U gridx_user -d gridx_db --clean /tmp/gridx_backup.dump
```
`docker compose down -v` deletes the database volume, so take a backup first if the data matters. Supabase projects also have their own daily backups. Automated backup schedules, WAL archiving and off-site storage are deferred with the production deployment.

---

> **End of Document: GRIDX-DBD-001 (Version 3.0)**
