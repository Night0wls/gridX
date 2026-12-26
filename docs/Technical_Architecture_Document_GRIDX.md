# GRIDX ELECTRICAL DISTRIBUTION NETWORK MANAGEMENT SYSTEM
# TECHNICAL ARCHITECTURE DOCUMENT

> **Document ID:** `GRIDX-TAD-001`
> **Version:** `3.0 — Settled Architecture (2026-12-14)`
> **Organization:** GridX Engineering Team (Nightowls — Group 36)
> **Academic Context:** IN2901 Software Development Project — Level 2, Faculty of Information Technology, University of Moratuwa
> **Target Utilities:** Ceylon Electricity Board (CEB) & Lanka Electricity Company (LECO)
> **Backend:** FastAPI (Python 3.11+) / Pydantic v2 / SQLAlchemy 2.0 (sync) / GeoAlchemy2
> **Frontend:** React 18 / TypeScript 5 / Vite 5 / Tailwind CSS 3.4 / MapLibre GL JS
> **Mobile:** Flutter 3.x / Dart / SQLite (`sqflite`)
> **Database:** PostgreSQL 16 + PostGIS 3.4 or newer (`EPSG:4326`)
> **Current phase:** Backend & database integration — local database in Docker Compose

Domain rules, conventions and setup steps are defined in `docs/agent.md`; endpoint contracts in `docs/API_Documentation_GRIDX.md`; schema detail in `docs/Database_Design_Document_GRIDX.md`. This document covers how the pieces fit together.

---

## 1. INTRODUCTION

### 1.1 Purpose
This document defines the software architecture of GridX: system decomposition, runtime topology, data persistence, communication, security, module ownership and deployment for the Smart Electrical Distribution Network Mapping & Spatial Engine.

GridX gives CEB/LECO area engineers, planning officers and field survey crews an offline-resilient, Web GIS-driven platform to map the distribution network, trace outages, monitor transformer loading and plan extensions without disturbing live data.

### 1.2 Technical objectives
1. **Open-source geospatial foundation:** PostgreSQL/PostGIS, FastAPI, React and MapLibre instead of proprietary GIS/SCADA licences.
2. **Deterministic engineering:** loading and risk follow statutory formulas — chiefly the CEB ADMD factor 0.4 — not black-box models.
3. **Traversal in the database:** outage tracing runs as recursive CTEs inside PostGIS, returning only the affected sub-network.
4. **Switch pruning:** traces stop past poles with open switches (Rule 3).
5. **Cycle guard:** visited-array checks make traces safe on ring and meshed feeders (Rule 4).
6. **Draft isolation:** proposed extensions live beside the live network, flagged with `is_draft` + `draft_id`, and are promoted atomically (Rule 6).
7. **Offline-first field mobility:** the mobile app queues records in SQLite and syncs idempotent batches.
8. **Positional conflict arbitration:** survey positions more than the tolerance (default 3.0 m) from the GIS record become conflicts for an engineer to resolve.
9. **Role-based governance:** least-privilege access for Super Admins, Area Engineers and Field Surveyors.
10. **Scalable map delivery (future):** GeoJSON with bounding-box filtering now; vector tiles later if data volume requires it.

### 1.3 Scope
This document covers the current development topology, the target production topology (deferred), backend and frontend structure, module ownership, RBAC, authentication, the planning and sync workflows, security and deployment.

### 1.4 Phase boundaries
| Phase | Status | Content |
| :--- | :--- | :--- |
| Sprint 1 — Architecture & database design | Complete | PostGIS schema design, domain rules, Katubedda seed data |
| Sprint 2 — Web cockpit & mock API | Complete | Five React modules, FastAPI mock routers, frontend fixtures |
| **Current — Backend & database integration** | **In progress (from 2026-12-14)** | Real FastAPI on PostgreSQL/PostGIS, JWT + RBAC, every endpoint in the API document, migration 003, pytest against a test database. PostGIS runs in Docker Compose. |
| Next — Frontend integration & mobile sync | Planned | Shared API helper, fixtures only in mock mode, mobile upload to `/sync/batch` (the Flutter app itself is under way in `gridx_mobile/`) |
| Later — Tuning & deployment | Planned | Analytics tuning, photo upload, vector tiles, production deployment with Nginx and TLS |

### 1.5 Domain rules
All components must satisfy the 6 non-negotiable domain rules in `agent.md` §2. In short:

| # | Rule | Architectural consequence |
| :---: | :--- | :--- |
| 1 | `start_pole_id` / `end_pole_id`, source → load | Traversal is directional; data entry and sync must keep spans pointing away from the source |
| 2 | Meters link only to transformers | Customer impact is always resolved through transformers |
| 3 | Open switches stop traversal past their pole | Pruning lives in the recursive SQL, not in Python |
| 4 | Visited-array cycle guard | Safe recursion on ring feeders |
| 5 | Load = Σ contract demand × 0.4, never stored | One loading function in the database (`fn_transformer_loading`) and one service (`services/admd.py`) |
| 6 | Live: `is_draft = false`; planning: live ∪ draft D | Every spatial query takes an optional `draft_id` |

---

## 2. ARCHITECTURAL PATTERN

### 2.1 Current development topology (Docker Compose)
```mermaid
flowchart LR
    subgraph Dev["Developer machine"]
        BROWSER["Browser"]
        VITE["Vite dev server :3000\n(React app, proxies /api)"]
        API["FastAPI + Uvicorn :8000\n(backend container; dev mode reloads your code)"]
        PG[("PostgreSQL 16 + PostGIS\nDocker container, 127.0.0.1:5432")]
    end
    SUPA[("Supabase PostgreSQL\n(optional shared demo DB)")]
    MOB["Flutter app\n(later phase)"]

    BROWSER --> VITE
    VITE -->|"/api/v1 proxy"| API
    API -->|"psycopg2 / SQLAlchemy"| PG
    API -.->|"alternative DATABASE_URL"| SUPA
    MOB -.->|"HTTPS /api/v1/sync"| API
```
* The browser only talks to Vite; Vite forwards `/api` to `http://127.0.0.1:8000`, so CORS is not involved in development.
* The database is the `db` service of `docker-compose.yml`. The API runs as the `backend` service from the image CI publishes: as published when only a running API is needed (mobile and frontend work), or with the developer's own `backend/` code mounted and reloading (`docker-compose.dev.yml`). A virtual environment is optional.
* With `MOCK_MODE=true` the backend serves in-memory fixtures and needs no database.

### 2.2 Target production topology (deferred)
When the project is deployed beyond developer machines, the intended topology adds an Nginx reverse proxy with TLS, the built frontend served as static files, and optionally Martin vector tiles, Redis and S3-compatible photo storage. None of these are used or required in the current phase; see §12.3.

### 2.3 Why a decoupled architecture
1. **Compute vs. spatial I/O:** graph traversal and bounding-box queries run inside PostGIS, keeping the API process light.
2. **Field mobility independence:** mobile batch uploads go through a dedicated `/sync` endpoint and do not affect map browsing.
3. **Planning isolation:** engineers draft in the same tables, flagged as drafts, without locking or altering live rows.

### 2.4 Scalability principles
* **Database-side computation:** traces and loading aggregates are computed in SQL; only results cross the wire.
* **Bounding-box filtering:** `GET /gis/layers?bbox=` uses GiST-indexed `&&` queries. Vector tiles (`ST_AsMVT` + Martin) are the upgrade path if GeoJSON becomes too large.
* **Stateless API:** authentication uses self-contained JWTs; any number of API processes can run side by side.

### 2.5 Architectural Decision Records
| ADR | Decision | Rationale |
| :--- | :--- | :--- |
| ADR-001 | Store all geometry in `EPSG:4326`; compute distances with `::geography` | One coordinate system; correct metres for the 3 m and 45 m limits |
| ADR-002 | Compute transformer loading with ADMD 0.4; no stored load | Rule 5; values can never go stale |
| ADR-003 | Switch pruning inside the recursive CTE | Rule 3; no post-processing in application code |
| ADR-004 | Docker Compose for the local database; backend container optional | Same PostGIS version on every machine without a native install; one command to reset |
| ADR-005 | Numbered SQL migrations + `app.db.migrate` (not Alembic) | Spatial DDL, functions and enums are clearer in plain SQL; runner already exists |
| ADR-006 | Synchronous SQLAlchemy 2.0 + psycopg2 | Simpler code and testing; load is small; FastAPI runs sync endpoints in a thread pool |
| ADR-007 | Planning reads live ∪ draft D via `draft_id` | A draft extension must connect to live poles to be traced and validated |
| ADR-008 | Plain resource responses; errors `{detail, error_code}` | Matches FastAPI defaults and what the frontend already parses |
| ADR-009 | Server computes conductor lengths from geometry | One source of truth for the span rule |
| ADR-010 | Rule thresholds read from `electrical_rules` at request time; ADMD factor fixed | Admins tune limits without code changes; Rule 5 stays non-negotiable |

---

## 3. TECHNOLOGY STACK

### 3.1 In use now
| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| Web UI | React 18, TypeScript 5, Vite 5 | Engineering cockpit |
| Styling | Tailwind CSS 3.4, Lucide icons | Design tokens in `agent.md` §4 |
| Web mapping | MapLibre GL JS | Map rendering of GeoJSON layers |
| API | FastAPI, Uvicorn | REST API, OpenAPI docs at `/docs` |
| Validation | Pydantic v2, pydantic-settings | DTOs and settings from `backend/.env` |
| Data access | SQLAlchemy 2.0 (sync), psycopg2, GeoAlchemy2 | ORM and parameterised SQL |
| Auth | PyJWT (HS256), `bcrypt` | Tokens and password hashing |
| Database | PostgreSQL 16 + PostGIS 3.4+ | Persistence, spatial indexes, recursive CTEs |
| Tests | pytest + httpx `TestClient`; `node --test` + `tsc` | Backend and frontend checks |
| PDF export | jsPDF + jspdf-autotable | Maintenance report PDFs |
| Mobile | Flutter 3.x, `sqflite`, `geolocator`, `maplibre_gl`, Riverpod | Offline field survey app (`gridx_mobile/`) |
| Local infrastructure | Docker Desktop + Docker Compose | PostGIS container, optional backend container |
| CI | GitHub Actions (`pr-check.yml`) | Domain guardrails, frontend build, Gemini PR review |

### 3.2 Planned or deferred
| Technology | Purpose | When |
| :--- | :--- | :--- |
| Martin vector tiles | High-volume map delivery | Only if GeoJSON becomes too slow |
| Redis | Token revocation, rule caching | Deferred |
| MinIO / S3 storage | Survey photographs | With photo upload |
| Nginx + TLS | Reverse proxy, HTTPS, rate limiting, security headers | Deployment |

---

## 4. LOGICAL COMPONENTS & COMMUNICATION

### 4.1 Logical components
1. **Identity & RBAC authority** (`/auth`): bcrypt verification, JWT issuance, role checks, presence via heartbeats.
2. **Web GIS spatial service** (`/gis`): GeoJSON layers with bbox/voltage/draft filters; asset inspection with telemetry and computed loading.
3. **Network analytics engine** (`/analytics`): outage tracing and fleet loading report.
4. **Planning sandbox** (`/planning`): drafts, feasibility checks, submit/promote/reject workflow.
5. **Mobile sync gateway** (`/sync`): idempotent batch ingestion, conflict detection and resolution, device status.
6. **Electrical rule engine** (`/rules`): stores thresholds that the other services read.
7. **Audit service** (internal): appends one `audit_logs` row per state change.

### 4.2 Request lifecycle (backend)
```
HTTP request
  -> router (app/api/v1/<module>.py)           validate body/query with Pydantic schema
  -> dependencies (core/deps.py)               get_db session, get_current_user, require_roles(...)
  -> service (app/services/<module>_service.py) domain logic, parameterised SQL / ORM, audit
  -> PostgreSQL/PostGIS                         recursive CTEs, ADMD function, GiST queries
  <- Pydantic response model                    plain JSON / GeoJSON
  (errors: ApiError -> {detail, error_code} via core/errors.py)
```

### 4.3 Communication
* **Browser → API:** HTTP JSON through the Vite proxy in development; HTTPS in a future deployment.
* **Mobile → API:** JSON `POST /sync/batch` (photo upload deferred).
* **API → database:** PostgreSQL wire protocol (port 5432) via a SQLAlchemy connection pool; `sslmode=require` for Supabase.

### 4.4 Public vs protected endpoints
* **Public:** `GET /health`, `GET /api/v1/status`, `POST /api/v1/auth/login`.
* **Protected:** everything else, with `Authorization: Bearer <token>` and the role rules in the API document §3.2.

---

## 5. FRONTEND & MOBILE ARCHITECTURE

### 5.1 Web console structure
```
frontend-web/src/
├── App.tsx                 # Session handling and module switching (no router library)
├── components/
│   ├── auth/               # LoginPage
│   ├── layout/             # Sidebar, TopNavbar, map layer card
│   ├── common/             # Shared asset icons (not yet in dev)
│   └── modules/
│       ├── gis/            # M5: GisCockpit, GisMap (MapLibre)
│       ├── analytics/      # M3: OutageAnalyticsConsole, OutageMap, TraceResultsCard,
│       │                   #     TransformerHeadroomPanel, CustomerImpactLedger, outageTraversal.ts
│       ├── planning/       # M1: planningSandbox, bottomToolBar, ruleEngine, planningService,
│       │                   #     simulationEngine, planning.ts
│       ├── admin/          # M4: AdminGovernancePortal, UserDirectory,
│       │                   #     ElectricalRuleConfigurator, SystemHealthWidget
│       ├── maintenance/    # M4: MaintenanceReports and its panels, PDF export
│       └── survey/         # M2: FieldSurveyHub (not yet mounted in App)
├── hooks/useHeartbeat.ts   # POST /auth/heartbeat every 30 s
├── services/               # api.ts, authService.ts, mockData.ts, maintenance services (M4)
└── types/index.ts          # Domain types matching the API document
```
State is held in React component state; there is no global context or state library yet.

### 5.2 Data access
* Today, the admin module and the maintenance services call the backend directly (maintenance reads `/gis/layers` and `/rules` without a token and falls back to mock data on failure); the other modules read `services/mockData.ts`.
* Target: every call goes through one shared helper *(planned `services/http.ts`)* that adds the bearer token, parses `{detail, error_code}` errors and sends the user back to login on `401`. Fixtures are used only when `VITE_MOCK_MODE=true` (`agent.md` §8).

### 5.3 Mobile field survey architecture
The Flutter app lives in `gridx_mobile/` (on Gimhana's branch until merged; `mobile-app/README.md` holds the original notes):
* **Presentation:** login, home, asset capture, GNSS picker, asset details and sync-queue screens, and a MapLibre map of saved surveys.
* **State:** Riverpod.
* **Data:** a local `sqflite` store (`surveys`, `photos`) owned by the app; each stored record must map to one sync record (database document §10.1). `connectivity_plus` is in place to trigger `POST /sync/batch`.
* **Device services:** `geolocator` (position and accuracy), `image_picker` (photos).

### 5.4 Design system
The light-theme tokens in `agent.md` §4 are the only palette (page `#EFF6FF`, cards white, primary `#0B57D0`, voltage colours 33 kV `#DC2626`, 11 kV `#D97706`, 400 V `#0D9488`, planning drafts `#7C3AED`). The dark palette from earlier versions of this document is retired.

### 5.5 Layer management
The GIS console toggles substations, feeders, poles, conductors, transformers, switches and meters, and recounts visible features. The planning view requests `GET /gis/layers?draft_id=…` so draft elements (violet) appear over the live network.

---

## 6. MODULE STRUCTURE & OWNERSHIP

### 6.1 Overview
| Member | Index | Module |
| :--- | :--- | :--- |
| Sasmi | 244003J | M1 — Simulation Engine & Planning Sandbox |
| Gimhana | 244070J | M2 — Mobile Survey & Offline Sync |
| Kavindu | 244088V | M3 — Network Analytics & Outage Traversal |
| Hasindu | 244013N | M4 — Administrative Governance, RBAC, Rules & Maintenance Reports |
| Wathsalya | 244180V | M5 — Web GIS Mapping & Spatial Engine |

Each member held 13 story points in Sprint 2 (65 SP in total). File-level ownership, including backend files, is in `agent.md` §5. Shared paths need team-lead approval.

### 6.2 M1 — Sasmi: Simulation Engine & Planning Sandbox (Figure 6.1)
* **Scope:** drafting proposed poles, conductors, transformers, switches and meters; feasibility checks (span, voltage matching, transformer loading, LV voltage drop); submit → promote/reject workflow; atomic promotion.
* **Sprint 2 stories:** `FE-M1-1` Sandbox canvas & visual quarantining (5 SP); `FE-M1-2` Proposed asset placement & statutory checks (5 SP); `FE-M1-3` Network diff & promotion workflow (3 SP).
* **Backend work now:** `/planning/drafts` endpoints (API §9), `services/feasibility.py`.

### 6.3 M2 — Gimhana: Mobile Survey & Offline Sync (Figure 6.2)
* **Scope:** batch upload of offline records, idempotent processing, geodesic conflict detection, conflict resolution, device status monitor; the Flutter client (`gridx_mobile/`).
* **Sprint 2 stories:** `FE-M2-1` Upload monitor & sync dashboard (5 SP); `FE-M2-2` Conflict resolution modal (5 SP); `FE-M2-3` Offline queue status & manual reconciliation (3 SP).
* **Work now:** the Flutter app. Kavindu builds the `/sync` endpoints (API §10) and the `sync_batches` and `survey_submissions` tables in the week of 14 Dec 2026, while Gimhana builds the app.

### 6.4 M3 — Kavindu: Network Analytics & Outage Traversal (Figures 6.3, 6.4)
* **Scope:** downstream outage tracing with switch pruning and cycle guard, what-if switch overrides, customer and critical-facility impact, ADMD fleet loading.
* **Sprint 2 stories:** `FE-M3-1` Outage root-cause selector & trip simulation (5 SP); `FE-M3-2` ADMD transformer loading gauges (5 SP); `FE-M3-3` De-energised customer count & priority alarms (3 SP).
* **Backend work now:** `/analytics` endpoints (API §8), `fn_trace_downstream`, `fn_transformer_loading`, `services/admd.py` (shared with GIS and planning).

### 6.5 M4 — Hasindu: Administrative Governance, RBAC, Rules & Maintenance Reports (Figure 6.5)
* **Scope:** login, bcrypt, JWT, role enforcement, user directory with presence, role changes, rule thresholds, audit logging; the Maintenance Reports module (asset maintenance priority, electrical compliance checks, PDF export), which runs in the browser on `GET /gis/layers` and `GET /rules`.
* **Sprint 2 stories:** `FE-M4-1` Authentication & session state (5 SP); `FE-M4-2` Role-based UI access (3 SP); `FE-M4-3` Rule management portal (5 SP).
* **Backend work now:** `/auth` and `/rules` endpoints (API §5, §6), `core/security.py`, `core/deps.py`, `services/audit.py`. Every other module depends on this, so it comes first. Also remove `current_load_kva` from the maintenance services (Rule 5).

### 6.6 M5 — Wathsalya: Web GIS Mapping & Spatial Engine (Figure 6.6)
* **Scope:** map viewport, voltage layer filtering, bounding-box loading, asset inspection.
* **Sprint 2 stories:** `FE-M5-1` Interactive map canvas (5 SP); `FE-M5-2` Multi-voltage filtering (3 SP); `FE-M5-3` Asset inspection drawer (5 SP).
* **Backend work now:** `/gis` endpoints (API §7), `models/network.py` (shared ORM models), GiST-backed bbox queries.

---

## 7. TENANCY & ROLE-BASED ACCESS CONTROL

### 7.1 Organisational model
The utility hierarchy is Utility (CEB/LECO) → Distribution Province → Operational Area → Grid Substation → Feeder. `AREA_ENGINEER` queries are limited to the area in `users.operational_area_id`, matched through feeder → substation (`substations.operational_area_id`). `SUPER_ADMIN` and `FIELD_SURVEYOR` are not limited by area. See API document §3.3.

### 7.2 Roles
1. `SUPER_ADMIN` — chief engineers and system administrators: user management, rule changes, plan approval.
2. `AREA_ENGINEER` — distribution and planning engineers: outage analysis, planning drafts, conflict resolution.
3. `FIELD_SURVEYOR` — linesmen and survey crews: field uploads; read-only map access.

The endpoint-level matrix is in the API document §3.2 (single source).

---

## 8. AUTHENTICATION & AUTHORIZATION

### 8.1 JWT
* HS256 tokens signed with `SECRET_KEY` (from `backend/.env`, never committed).
* Claims: `sub` (user UUID), `username`, `role`, `iat`, `exp`. Lifetime 1440 minutes.
* No refresh tokens or server-side revocation in this version.

### 8.2 Verification pipeline
1. The client sends credentials to `POST /api/v1/auth/login`.
2. The backend looks up the user by email and checks the password with `bcrypt.checkpw` against the stored hash (cost 12).
3. On success it returns a signed token and updates `last_login` / `last_seen`.
4. The client keeps the token in `sessionStorage` and sends `Authorization: Bearer <token>` on every request.
5. The `get_current_user` dependency verifies the signature and expiry, loads the user, and rejects disabled accounts.
6. `require_roles(...)` compares the **database** role with the endpoint's allowed roles and returns `403 RBAC_PERMISSION_DENIED` if it does not match.

---

## 9. PLANNING SANDBOX & ELECTRICAL RULES ENGINE

### 9.1 Draft isolation (Rule 6)
* All seven spatial tables have `is_draft` and `draft_id`.
* Live consoles query `is_draft = FALSE`.
* Planning for draft D queries `is_draft = FALSE OR draft_id = D`, so a draft extension can connect to live poles and be traced and validated, while other drafts stay invisible.

### 9.2 Statutory rules
The seeded rules are listed in `agent.md` §3.5: maximum span (45 m), LV voltage drop (6 %), voltage step matching, transformer headroom (80 %), phase unbalance (15 %) and survey offset tolerance (3 m). Transformer utilization above 100 % always blocks a plan (Rule 5). Road-clearance checks are not modelled yet.

### 9.3 Workflow
`STAGED_DRAFT` → submit → `PENDING_APPROVAL` → promote (`PROMOTED_LIVE`) or reject (`REJECTED`, editable again). Feasibility is recomputed on every read and write; submit and promote refuse a `BLOCKED` draft. Details: API document §9.

### 9.4 Atomic promotion
```sql
BEGIN;
UPDATE substations  SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;
UPDATE feeders      SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;
UPDATE poles        SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;
UPDATE conductors   SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;
UPDATE switches     SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;
UPDATE transformers SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;
UPDATE meters       SET is_draft = FALSE WHERE draft_id = :draft_id AND is_draft = TRUE;

UPDATE planning_drafts
SET status = 'PROMOTED_LIVE', reviewed_by_id = :admin_user_id,
    reviewed_at = CURRENT_TIMESTAMP, promoted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
WHERE id = :draft_id AND status = 'PENDING_APPROVAL';

INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details)
VALUES (:admin_user_id, 'PROMOTE_PLAN', 'PLANNING_DRAFT', :draft_id,
        jsonb_build_object('draft_code', :draft_code, 'promoted_elements', :count));
COMMIT;
```
Feasibility is re-checked inside the same transaction before the updates. Any failure rolls back everything; `draft_id` stays on promoted rows as lineage.

---

## 10. SPATIAL SYNC PROTOCOL

### 10.1 Offline queue
The mobile app stores each capture in its local SQLite store (`surveys`, photos in `photos`) with `sync_status` `PENDING` until the server accepts it (`SYNCED`). Upload will add states for the server's `CONFLICT` and `REJECTED` results (database document §10.1).

### 10.2 Idempotent batches
Each record carries a device-generated `client_id`. The server stores every processed record in `survey_submissions` and returns the stored result if the same `client_id` arrives again, so retries after a dropped connection are safe. Each record is processed in its own savepoint.

### 10.3 Geodesic conflict arbitration
For a record whose code matches a live asset:
$$\text{Offset (m)} = \text{ST\_Distance}(\text{asset.geom}::\text{geography},\ \text{field\_point}::\text{geography})$$
* Offset ≤ tolerance (`spatial_conflict_tolerance_meters`, default 3.0): the asset is updated.
* Offset above the tolerance: the asset is left unchanged and a `PENDING_RESOLUTION` conflict is created.

An Area Engineer compares the two positions in the web app and chooses `ACCEPTED_FIELD` (move the asset; for a pole, also move mounted equipment and conductor end points and recompute span lengths) or `KEPT_LEGACY`.

### 10.4 Photographic evidence
In this version the device reports `photo_exif_verified`. Photo upload and server-side EXIF location/time checks (photo within 15 m of the surveyed point, taken within ±4 h of the survey shift) are deferred with photo storage.

---

## 11. SECURITY ARCHITECTURE

### 11.1 Current phase (local development)
* Secrets (`SECRET_KEY`, database passwords) live in the root `.env` (Docker Compose), and in `backend/.env` only for the optional virtual environment. Both are git-ignored; the `.env.example` files hold placeholders only.
* Docker Compose binds PostgreSQL to `127.0.0.1:5432`, so the database is not reachable from the network.
* Seeded accounts use `password123` and must never be used on a publicly reachable database.
* CORS allows only `BACKEND_CORS_ORIGINS` (default `["http://localhost:3000"]`); in development requests go through the Vite proxy anyway.
* Supabase connections use `sslmode=require`.

### 11.2 SQL injection prevention
All SQL uses bound parameters (SQLAlchemy `text()` with parameters, ORM queries or GeoAlchemy2 functions). `bbox` values are validated as four finite numbers within range before reaching `ST_MakeEnvelope()`.

### 11.3 Passwords and tokens
bcrypt with cost 12; passwords are never logged or returned. Login failures return the same message for unknown email and wrong password. Disabled accounts are rejected on every request, not only at login.

### 11.4 Audit logging
Every state-changing action (user provisioning, role changes, rule changes, draft lifecycle, sync batches, conflict resolution) appends one `audit_logs` row in the same transaction: user, action, entity type and id, JSONB details, timestamp. Rows are never updated or deleted.

### 11.5 Deferred to deployment
TLS termination, HSTS and other security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Content-Security-Policy`), and rate limiting (e.g. 10 requests/min on login) will be handled by Nginx when the system is deployed.

---

## 12. DEPLOYMENT

### 12.1 Local development (current)
Each developer runs `docker compose up -d` (the PostGIS container and the backend container, which backend developers switch to their own code with `docker-compose.dev.yml`) and `npm run dev` in `frontend-web/`. No local Python install is needed. Step-by-step setup: `agent.md` §9.

### 12.2 Shared demo database
A Supabase project (PostGIS enabled) can serve as a shared demo database. Apply migrations with `python -m app.db.migrate` using that `DATABASE_URL`. Do not run tests or experimental migrations against it.

### 12.3 Production deployment (deferred)
The same `docker-compose.yml` can start the database and backend on a server. There, set strong values in `.env`, keep port 5432 bound to localhost, and apply migrations with `--schema-only` so no development accounts are seeded. A production deployment would add Nginx (TLS, the built frontend, rate limiting) and use `GET /health` for health checks; Martin, Redis and S3 storage only if needed.

---

> **End of Document: GRIDX-TAD-001 (Version 3.0)**
