# GridX — Master Developer & AI Agent Reference (`agent.md`)

> **Project:** GridX (Smart Electrical Distribution Network Mapping & Spatial Engine)
> **Course:** IN2901 Software Development Project — Level 2, Faculty of Information Technology, University of Moratuwa
> **Team:** Nightowls (Group 36)
> **Current phase:** Backend development (started 2026-12-14). The local database runs in Docker (Docker Compose).
> **Last settled:** 2026-12-14 (see the decision log in §12)
> **Purpose:** Single Source of Truth (SSOT) for all team members, IDE coding assistants and subagents.

---

## 0. Which Document Owns What

When two documents disagree, the owner below wins and the other document must be fixed.

| Topic | Owner |
| :--- | :--- |
| Domain rules, shared conventions, enums, setup, decisions | `docs/agent.md` (this file) |
| Endpoint contracts (paths, bodies, responses, errors, RBAC) | `docs/API_Documentation_GRIDX.md` |
| Database schema (executable) | `backend/migrations/*.sql` |
| Database schema (explained), traversal SQL, ADMD SQL | `docs/Database_Design_Document_GRIDX.md` |
| Architecture, module boundaries, security model, deployment | `docs/Technical_Architecture_Document_GRIDX.md` |
| `database/` folder (`init/`, `queries/`) | **Deprecated.** Superseded by `backend/migrations/`. Do not use or extend. |

**Status note:** as of 2026-12-14 every endpoint is still served by the mock routers in `backend/app/api/v1/`. The API document is the **target contract** the real implementation must meet. Items marked *(planned)* in any doc are not built yet; §13 lists them.

---

## 1. Project Overview & Architecture

GridX is an offline-resilient, Web GIS-based electrical distribution network mapping and operational analysis platform for Sri Lankan utility operators (Ceylon Electricity Board / LECO context). Field teams capture poles, transformers and meters with GPS; engineers use the central web platform to inspect the network, trace outages, monitor transformer loading and plan extensions safely.

```
            +-------------------------------------------+
            |  Web GIS Frontend (React 18 + Vite :3000) |
            |  MapLibre GL JS | Tailwind 3.4 | TS 5     |
            +---------------------+---------------------+
                                  | /api/v1 (Vite dev proxy)
                                  v
            +-------------------------------------------+
            |  FastAPI Backend (:8000)                  |
            |  Pydantic v2 | SQLAlchemy 2.0 (sync)      |
            |  MOCK_MODE=true -> in-memory fixtures     |
            +---------------------+---------------------+
                                  | psycopg2
                                  v
   +--------------------------------+     +--------------------------------+
   | PostgreSQL 16 + PostGIS 3.4+   |     | Mobile Field Survey (Flutter)  |
   | Docker Compose or Supabase     |<----| SQLite offline queue -> /sync  |
   +--------------------------------+     +--------------------------------+
```

### Technology Stack (this phase)
* **Web frontend:** React 18, TypeScript 5, Vite 5, Tailwind CSS 3.4, MapLibre GL JS, Lucide icons, jsPDF (maintenance report export).
* **Backend:** Python 3.11+ (3.12 in the Docker image, 3.13 tested), FastAPI, Pydantic v2, SQLAlchemy 2.0 **synchronous** sessions with psycopg2, GeoAlchemy2, PyJWT, `bcrypt`.
* **Database:** PostgreSQL 16 + PostGIS 3.4 or newer, all geometry in `EPSG:4326` (WGS84).
* **Mobile:** Flutter 3.x app in `gridx_mobile/` with `sqflite`, `geolocator`, `maplibre_gl` and Riverpod (on Gimhana's branch, not yet in `dev`).
* **Local infrastructure:** Docker Desktop + Docker Compose: a `postgis/postgis:16-3.4-alpine` database container and an optional backend container (§9).
* **Not used in this phase:** Nginx, Redis, MinIO, Martin vector tiles. They stay in the architecture document as future deployment options only.

---

## 2. The 6 Non-Negotiable Domain Rules (SSOT)

> [!IMPORTANT]
> **Any code, component, DTO, fixture or query that violates these rules is invalid and fails code review.** Rules 3 and 6 were clarified on 2026-12-14 (see §12).

1. **Conductor Foreign Keys.** Conductor endpoints are named `start_pole_id` and `end_pole_id` (in DTOs and fixtures: `start_pole_code` / `end_pole_code`). Never `from_pole_*` or `to_pole_*`. `CHECK (start_pole_id <> end_pole_id)`. **Direction matters:** `start_pole_id` is the source-side (upstream) pole. Tracing only walks start → end, so every span must point away from the substation.
2. **Customer Meter Connectivity.** Meters link **only** to distribution transformers via `transformer_id` (DTOs: `transformer_code`). Meters never carry a pole foreign key, and a service drop is not modelled as a conductor.
3. **Database-Side Switch Pruning.** During downstream traversal, a pole carrying a switch whose state is `OPEN` **is reached** (it is fed by the faulted section, so it is de-energised) but traversal **does not continue past it**. That switch is reported in `pruned_switches`. The fault-origin pole is never pruned. Pruning happens inside the recursive SQL, not in Python.
4. **Cycle Guard.** Every recursive step must check the visited array: `NOT (c.end_pole_id = ANY(trace.visited))`. Client-side traversals use a `visited` set.
5. **Dynamic ADMD Transformer Loading.** No stored load anywhere: no `current_load_kva` column, DTO field or fixture field.
   $$\text{Load (kVA)} = \sum (\text{contract\_demand\_kva} \times 0.4) \qquad \text{Utilization (\%)} = \frac{\text{Load}}{\text{rated\_kva}} \times 100$$
   `load_status` is `OVERLOADED` when utilization > 100 %, `HIGH_LOAD` when utilization ≥ the headroom threshold (rule `R-TRANS-HEADROOM-80`, default 80 %), otherwise `NORMAL`. The 0.4 factor is fixed and not configurable.
6. **Planning Sandbox Isolation.** Every spatial table has `is_draft BOOLEAN` and `draft_id UUID`.
   * **Live queries:** `WHERE is_draft = FALSE`.
   * **Planning queries for draft D:** `WHERE is_draft = FALSE OR draft_id = :D` — the live network plus that one draft's elements, never other drafts.
   * **Promotion:** flips `is_draft` to `FALSE` for every element of D in one transaction.

---

## 3. Shared Conventions

### 3.1 IDs and codes
* Every table's primary key is a UUID column `id`. API responses expose it as `id` (exceptions kept for frontend compatibility: `user_id` in the login response, `conflict_id` on spatial conflicts).
* Every asset also has a unique human code: `code` (substations, feeders, poles, conductors, switches, transformers), `meter_no` (meters), `rule_code`, `draft_code`, `conflict_code`.
* Path parameters (`{asset_id}`, `{rule_id}`, `{draft_id}`, `{conflict_id}`, `{user_id}`) accept **either the UUID or the code**.
* Codes are unique across live and draft rows (database `UNIQUE` constraint), so promotion never collides.

### 3.2 Coordinates and geometry
* All geometry is `EPSG:4326`. JSON coordinates are always `[longitude, latitude]` (GeoJSON order).
* Map layers are GeoJSON `FeatureCollection`s; single points elsewhere are `"coordinates": [lon, lat]`.
* The mobile sync body uses explicit `longitude` / `latitude` fields to avoid order mistakes.
* Distances are geodesic: `ST_Distance(a::geography, b::geography)` and `ST_Length(geom::geography)`, in metres.
* `conductors.length_meters` is **computed by the server** from geometry. Clients never send it.

### 3.3 Canonical enumerations
| Name | Values |
| :--- | :--- |
| User role | `SUPER_ADMIN`, `AREA_ENGINEER`, `FIELD_SURVEYOR` |
| Voltage level | `33kV`, `11kV`, `400V_LV` (never plain `400V`) |
| Pole type | `SPUN_CONCRETE`, `WOODEN`, `TUBULAR_STEEL`, `LATTICE` |
| Pole status | `GOOD`, `DAMAGED`, `NEEDS_REPLACEMENT` |
| Switch type | `AIR_BREAK_SWITCH`, `DDLO_FUSE`, `AUTO_RECLOSER`, `LOAD_BREAK_SWITCH` |
| Switch state (`normal_state`, `current_state`) | `OPEN`, `CLOSED` |
| Conductor type | `ABC_70MM`, `ABC_50MM`, `BARE_ALL_ALUMINIUM`, `COPPER` |
| Tariff category | `DOMESTIC`, `COMMERCIAL`, `INDUSTRIAL`, `RELIGIOUS` |
| Priority level | `STANDARD`, `HIGH_PRIORITY_HOSPITAL`, `HIGH_PRIORITY_WATER_PUMP` |
| Feeder status | `ENERGIZED`, `DE_ENERGIZED`, `FAULT_TRIPPED` |
| Transformer `status` (equipment condition, stored) | `NORMAL`, `CRITICAL_FAULT` (`WARNING_OVERLOAD` exists in the DB enum but must never be written — loading is computed, Rule 5) |
| Transformer `load_status` (computed, never stored) | `NORMAL`, `HIGH_LOAD`, `OVERLOADED` |
| Rule severity | `BLOCK_ERROR`, `WARNING_NOTICE` |
| Draft status | `STAGED_DRAFT`, `PENDING_APPROVAL`, `PROMOTED_LIVE`, `REJECTED` |
| Feasibility result | `PASS`, `WARNING`, `BLOCKED` |
| Conflict status | `PENDING_RESOLUTION`, `ACCEPTED_FIELD`, `KEPT_LEGACY` |
| Fault type | `AIR_BREAK_SWITCH_OPEN`, `BREAKER_TRIP`, `CONDUCTOR_FAULT`, `TRANSFORMER_FAILURE` |
| Survey asset type | `POLE`, `TRANSFORMER`, `METER` |
| Survey record result | `ACCEPTED_CREATED`, `ACCEPTED_UPDATED`, `CONFLICT`, `REJECTED` |
| User presence (computed) | `ONLINE`, `OFFLINE`, `UNKNOWN` |

Frontend mapping for the planning module's internal states: `draft` → `STAGED_DRAFT`, `pending_chief_engineer` → `PENDING_APPROVAL`, `approved` → `PROMOTED_LIVE`, `rejected` → `REJECTED`.

### 3.4 Fixed constants and formulas
| Constant / formula | Value | Used by |
| :--- | :--- | :--- |
| ADMD diversity factor | `0.4` (fixed, Rule 5) | GIS, analytics, planning |
| Power factor for unserved energy and voltage drop | `0.9` | analytics, planning |
| Unserved energy (kWh per hour) | `ADMD load (kVA) × 0.9` | outage trace |
| Phase unbalance (%) | `max(|I_x − I_avg|) / I_avg × 100` over phases A, B, C | GIS, analytics |
| Presence | `ONLINE` if `last_seen` within 90 s, `OFFLINE` if older, `UNKNOWN` if never seen | auth |
| Rounding | kVA, %, metres: 1 decimal place in API responses; coordinates as stored | all |

### 3.5 Thresholds come from `electrical_rules`
Services read thresholds by `parameter_key` at request time. A rule with `is_active = false` is not enforced.

| `rule_code` | `parameter_key` | Default | Severity | Read by |
| :--- | :--- | :--- | :--- | :--- |
| `R-MAX-SPAN-45M` | `max_span_distance_meters` | 45.0 | `BLOCK_ERROR` | planning feasibility |
| `R-MAX-VDROP-6PCT` | `max_voltage_drop_pct` | 6.0 | `BLOCK_ERROR` | planning feasibility |
| `R-VOLT-MATCH` | `allow_cross_voltage_step` | 0 (not allowed) | `BLOCK_ERROR` | planning feasibility |
| `R-TRANS-HEADROOM-80` | `transformer_headroom_pct` | 80.0 | `WARNING_NOTICE` | `load_status`, planning feasibility |
| `R-PHASE-UNBALANCE-15` | `max_phase_unbalance_pct` | 15.0 | `WARNING_NOTICE` | GIS asset detail, overload report |
| `R-SYNC-OFFSET-3M` | `spatial_conflict_tolerance_meters` | 3.0 | `WARNING_NOTICE` | sync conflict detection |

Transformer utilization above 100 % in a planning draft is always blocking (Rule 5), independent of the rules table.

### 3.6 Responses, errors and time
* Success responses are the resource itself (no `{success, data}` wrapper).
* Errors are `{"detail": "<human message>", "error_code": "<CODE>"}`; statutory failures add `violations`. FastAPI's default validation list stays under `detail` for `422 VALIDATION_ERROR`. Full catalogue: API document §2.4.
* Timestamps are ISO 8601 in UTC with `Z`. "Today" for daily counters means the `Asia/Colombo` calendar day.

---

## 4. Figma Design System Tokens (Visual SSOT)

### 4.1 Colour palette
| Token | Hex | Tailwind | Usage |
| :--- | :--- | :--- | :--- |
| Page Background | `#EFF6FF` | `bg-[#EFF6FF]` | Main viewport background |
| Surface / Card | `#FFFFFF` | `bg-white` | Dialogs, panels, cards, drawers |
| Brand Primary | `#0B57D0` | `bg-[#0B57D0]` / `text-[#0B57D0]` | Primary buttons, active tabs, brand icons |
| Brand Primary Dark | `#0842A0` | `hover:bg-[#0842A0]` | Button hover |
| Input Background | `#F8FAFC` | `bg-slate-50` | Inputs, selects, search bars |
| Input & Card Border | `#E2E8F0` | `border-slate-200` | Dividers, card borders, tables |
| Primary Text | `#0F172A` | `text-slate-900` | Headings, titles, table headers |
| Secondary Text | `#64748B` | `text-slate-500` | Subtitles, descriptions, metadata |
| Success / Energized | `#10B981` | `text-emerald-500` / `bg-emerald-50` | Energized feeders, compliant spans, `NORMAL` |
| Alert / Tripped | `#EF4444` | `text-red-500` / `bg-red-50` | Tripped breakers, `OVERLOADED`, errors |
| Warning / Notice | `#F59E0B` | `text-amber-500` / `bg-amber-50` | `HIGH_LOAD`, conflicts, warnings |
| Planning Draft | `#7C3AED` | `text-violet-600` / `border-violet-600` | Draft (sandbox) assets on maps |
| 33kV Primary Grid | `#DC2626` | `text-red-600` | 33kV lines and substations |
| 11kV Feeder Line | `#D97706` | `text-amber-600` | 11kV spans |
| 400V Low-Voltage | `#0D9488` | `text-teal-600` | 400V/230V service lines |

The light palette above is the only palette. The older dark palette in previous versions of the architecture document is retired.

### 4.2 Typography
* Brand logo & primary headings: `Space Grotesk` Bold 700
* Section headings (H1/H2): `Plus Jakarta Sans` Bold 700, 22px / 18px
* Labels, table headers, buttons: `Plus Jakarta Sans` SemiBold 600, 14–15px
* Body text: `Plus Jakarta Sans` Regular 400, 14px
* Codes, GPS, telemetry: `JetBrains Mono` / `Roboto Mono` SemiBold 600, 12–13px

### 4.3 Component geometry
* Modal / dialog cards: `rounded-2xl`, `p-6` or `p-8`, `shadow-xl shadow-slate-900/5`
* Form inputs: `rounded-xl`, `h-[48px]`–`h-[52px]`, `border border-slate-200`, `bg-slate-50`
* Primary buttons: `rounded-xl`, `h-[48px]`, `bg-[#0B57D0]`, `text-white font-semibold`
* Secondary / ghost buttons: `rounded-xl`, `h-[48px]`, `bg-white`, `border border-slate-200`
* Status badges: `rounded-full`, `px-2.5 py-0.5`, `text-xs font-semibold`

Figma prototypes are referenced by figure number (Figures 6.1–6.6). The image files are not stored in the repository.

---

## 5. Module Ownership

| Member | Index | Module | Frontend (`frontend-web/src/`) | Backend (`backend/app/`) |
| :--- | :--- | :--- | :--- | :--- |
| **Sasmi** | `244003J` | **M1** Simulation & Planning Sandbox (Fig 6.1) | `components/modules/planning/` | `api/v1/planning.py`, `schemas/planning.py`, `models/planning.py`, `services/planning_service.py`, `services/feasibility.py` |
| **Gimhana** | `244070J` | **M2** Mobile Survey & Offline Sync (Fig 6.2) | `components/modules/survey/`, `gridx_mobile/` (Flutter app) | `api/v1/sync.py`, `schemas/sync.py`, `models/sync.py`, `services/sync_service.py` |
| **Kavindu** | `244088V` | **M3** Network Analytics & Outage Traversal (Figs 6.3, 6.4) | `components/modules/analytics/` | `api/v1/analytics.py`, `schemas/analytics.py`, `services/outage_trace.py`, `services/admd.py` |
| **Hasindu** | `244013N` | **M4** Admin Governance, RBAC, Rules & Maintenance Reports (Fig 6.5) | `components/modules/admin/`, `components/modules/maintenance/`, `components/auth/`, `hooks/useHeartbeat.ts`; in `services/`: `maintenance*.ts`, `electricalRuleService.ts`, `electricalComplianceEngine.ts` | `api/v1/auth.py`, `api/v1/rules.py`, `schemas/auth.py`, `schemas/rules.py`, `models/user.py`, `models/rule.py`, `core/security.py`, `core/deps.py`, `services/rules_service.py`, `services/audit.py` |
| **Wathsalya** | `244180V` | **M5** Web GIS & Spatial Engine (Fig 6.6) | `components/modules/gis/` | `api/v1/gis.py`, `schemas/gis.py`, `models/network.py`, `services/gis_service.py` |

* **Shared (team-lead approval needed):** `App.tsx`, `components/layout/`, `components/common/`, `types/`, `services/` (except the M4 files above), `hooks/` (frontend); `main.py`, `core/config.py`, `core/errors.py`, `db/`, `mock/`, `migrations/`, `requirements.txt`, `Dockerfile`, `.dockerignore` (backend); `docker-compose.yml`, `docker-compose.build.yml`, `docker-compose.dev.yml`, the `.env.example` files, `docs/`, `.github/` (repository). The CI guardrail fails a pull request that touches these paths unless the team lead adds the `allow-shared-edit` label, and `.github/CODEOWNERS` asks the team lead to review it.
* `models/network.py` (substations, feeders, poles, conductors, switches, transformers, meters) is owned by M5 but used by every module. `services/admd.py` is owned by M3 and is the only place the ADMD calculation lives on the backend.
* **Branches:** backend work goes on `backend-<name>` with a pull request into `backend-dev`, the backend integration branch. Frontend work goes on your own branch (e.g. `Kavindu`) with a pull request into `dev`. The team lead merges `backend-dev` into `dev` after each checkpoint and on Friday, then fast-forwards `backend-dev` to `dev`; `dev` goes into `main` on Friday. Backend branches change only `backend/` and frontend branches only `frontend-web/` (shared files only with team-lead approval), so these merges stay conflict-free.
* **Sync endpoints:** the M2 backend files above (`/sync`, API §10) are built by Kavindu in the week of 14 Dec 2026 while Gimhana builds the Flutter app. They stay part of M2.
* **Maintenance Reports** (sidebar item `reports`) belongs to Hasindu (M4). It runs in the browser: it reads `GET /gis/layers` and `GET /rules`, ranks assets for maintenance, checks electrical compliance and exports PDFs. It has no endpoints of its own in this contract.

---

## 6. API Endpoint Summary

Full request/response contracts live in `API_Documentation_GRIDX.md`. Base URL `http://localhost:8000/api/v1`. "All" = any authenticated role.

| Module | Method & path | Roles |
| :--- | :--- | :--- |
| System | `GET /health` (outside `/api/v1`), `GET /status` | Public |
| M4 | `POST /auth/login` | Public |
| M4 | `GET /auth/me`, `POST /auth/heartbeat` | All |
| M4 | `GET /auth/users`, `POST /auth/users`, `PUT /auth/users/{user_id}/role` | SUPER_ADMIN |
| M4 | `GET /rules`, `GET /rules/{rule_id}` | All |
| M4 | `POST /rules`, `PUT /rules/{rule_id}` | SUPER_ADMIN |
| M5 | `GET /gis/layers`, `GET /gis/assets/{asset_id}` | All (`draft_id` param: AREA_ENGINEER, SUPER_ADMIN) |
| M3 | `POST /analytics/outage-trace` | AREA_ENGINEER, SUPER_ADMIN |
| M3 | `GET /analytics/transformers/overload` | All (`draft_id` param: AREA_ENGINEER, SUPER_ADMIN) |
| M1 | `GET /planning/drafts`, `POST /planning/drafts` | AREA_ENGINEER, SUPER_ADMIN |
| M1 | `GET`, `PUT`, `DELETE /planning/drafts/{draft_id}`; `POST /planning/drafts/{draft_id}/submit` | AREA_ENGINEER (own drafts), SUPER_ADMIN |
| M1 | `POST /planning/drafts/{draft_id}/promote`, `POST /planning/drafts/{draft_id}/reject` | SUPER_ADMIN |
| M2 | `POST /sync/batch` | FIELD_SURVEYOR, SUPER_ADMIN |
| M2 | `GET /sync/conflicts`, `POST /sync/conflicts/{conflict_id}/resolve` | AREA_ENGINEER, SUPER_ADMIN |
| M2 | `GET /sync/queue` | All |

Removed or renamed on 2026-12-14: `GET /spatial/layers` alias (use `/gis/layers`), `PUT /sync/conflicts/{id}` (use `POST .../resolve`), the `approved_by` query parameter on promote (the signed-in SUPER_ADMIN is the approver).

---

## 7. Backend Structure & Conventions

```
backend/
├── app/
│   ├── main.py                 # App factory, CORS, error handlers, router mounting
│   ├── core/
│   │   ├── config.py           # Settings from backend/.env
│   │   ├── security.py         # JWT encode/decode, bcrypt hash/verify       (planned)
│   │   ├── deps.py             # get_db, get_current_user, require_roles()   (planned)
│   │   └── errors.py           # ApiError + handlers -> {detail, error_code} (planned)
│   ├── db/
│   │   ├── session.py          # Engine, SessionLocal, Base, get_db
│   │   └── migrate.py          # SQL migration runner
│   ├── models/                 # SQLAlchemy 2.0 + GeoAlchemy2 ORM models     (planned)
│   ├── schemas/                # Pydantic v2 request/response models          (planned)
│   ├── services/               # Business logic: tracing, ADMD, feasibility, sync, audit (planned)
│   ├── api/v1/                 # Thin routers: validate, authorize, call a service
│   └── mock/                   # Frozen in-memory fixtures, mounted when MOCK_MODE=true
├── migrations/NNN_description.sql
├── tests/
├── Dockerfile                  # Backend image: applies migrations, then starts uvicorn
├── .dockerignore
└── .env                        # Local only, never committed
```

* **Settings (`backend/.env`):** `DATABASE_URL`, `SECRET_KEY` (required unless `MOCK_MODE=true`: the API refuses to start without one), `ACCESS_TOKEN_EXPIRE_MINUTES` (1440), `BACKEND_CORS_ORIGINS` (default `["http://localhost:3000"]`), `MOCK_MODE` (default `false`), `TEST_DATABASE_URL` (for pytest).
* **Mock mode:** `MOCK_MODE=true` mounts the routers in `app/mock/` (the original fixtures, frozen) so frontend work continues without a database. `MOCK_MODE=false` mounts the real routers. `/status` reports which mode is active.
* **Routers stay thin.** SQL and domain logic live in `services/`. Spatial queries use parameterised SQL (`sqlalchemy.text` with bound parameters) or GeoAlchemy2 functions — never string-formatted SQL.
* **Authorization** is a dependency: `Depends(require_roles("AREA_ENGINEER", "SUPER_ADMIN"))`. The role is read from the database on every request, so role changes apply immediately.
* **Audit:** every state-changing action calls `services/audit.py` to append one `audit_logs` row in the same transaction (action codes in the database document §4.16).
* **Migrations:** forward-only numbered SQL files run by `python -m app.db.migrate`. Never edit a file that anyone has already applied; add the next number instead. Claim your migration number in your pull request description; if another branch merges first with the same number, renumber yours. Seed files contain `seed` in the name so `--schema-only` can skip them.
* **Dependencies:** use the `bcrypt` package directly for password hashing; `passlib` is unmaintained and breaks with `bcrypt` 5.x.

---

## 8. Frontend Structure & Conventions

```
frontend-web/src/
├── App.tsx                    # Shell: session, module switching
├── components/
│   ├── auth/LoginPage.tsx
│   ├── layout/                # Sidebar.tsx, TopNavbar.tsx, mapLayerFloatingCard.tsx
│   ├── common/                # Shared asset icons (GridAssetIcon.tsx, gridAssetSvg.ts); not yet in dev
│   └── modules/               # gis/, analytics/, planning/, admin/, maintenance/, survey/
├── hooks/useHeartbeat.ts
├── services/                  # api.ts, authService.ts, mockData.ts; maintenance and compliance services (M4)
└── types/index.ts             # Domain types; must match the API document
```

* There is no `components/ui/` primitive library yet; follow the tokens in §4. Keep components under ~450 lines and move pure logic into `.ts` helpers.
* Imports are relative (`../../../types`). The `@/` alias is not configured.
* Dev server: `http://localhost:3000`; `/api` is proxied to `http://127.0.0.1:8000` (`vite.config.ts`).
* **All backend calls must go through one shared helper** *(planned: `services/http.ts` `apiFetch`)* that adds `Authorization: Bearer <token>`, parses `{detail, error_code}` errors and returns the user to the login page on `401`.
* **Mock fallback** *(planned)*: fixtures from `mockData.ts` are used only when `VITE_MOCK_MODE=true`. With it off, a failed request shows an error instead of silently falling back to fake data or a fake login.

---

## 9. Local Development Setup (Docker)

You need Docker Desktop (Windows: WSL 2 backend) and Git; frontend work also needs Node 18+, mobile work Flutter. **Python is not needed:** PostGIS, the backend and its packages all run in containers, from the image CI publishes (`ghcr.io/night0wls/gridx-backend`). The root `.env` is the only settings file you edit; it is git-ignored.
```powershell
Copy-Item .env.example .env      # once, repository root; then put a SECRET_KEY in it, e.g. from:
docker run --rm ghcr.io/night0wls/gridx-backend:backend-dev python -c "import secrets; print(secrets.token_urlsafe(48))"
```
If a native PostgreSQL already uses port 5432, or another program uses port 8000, stop it first.

### 9.1 Database
**Option A (recommended): PostGIS in Docker.** Each developer has their own database container, so resets and migration experiments affect nobody else. `docker compose up -d` (§9.2) starts it together with the backend; on its own:
```powershell
docker compose up -d db                                    # PostgreSQL 16 + PostGIS 3.4 on 127.0.0.1:5432
docker compose exec db createdb -U gridx_user gridx_test   # test database, once
```
* The container only creates the empty `gridx_db`. Migrations are applied by `python -m app.db.migrate`, which the backend container runs on every start (§9.2), never by Postgres init scripts.
* `docker compose stop` keeps the data. `docker compose down -v` **deletes** the database volume (a full reset).

**Option B (shared demo database): Supabase.** Create a project, enable `postgis` under Database → Extensions, copy the Session Pooler URI (port 5432) and append `?sslmode=require`. Free projects pause after inactivity.

**Option C (fallback without Docker): native PostgreSQL 16 + PostGIS.** Install with the EDB Windows installer and add PostGIS through Stack Builder (Spatial Extensions). Then, as the `postgres` superuser:
```powershell
psql -U postgres -c "CREATE ROLE gridx_user LOGIN PASSWORD 'choose-a-local-password';"
psql -U postgres -c "CREATE DATABASE gridx_db OWNER gridx_user;"
psql -U postgres -d gridx_db -c "CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\";"
```
Repeat the last two commands with `gridx_test`.

### 9.2 Backend
Three ways to run it; each serves `http://localhost:8000` (Swagger UI at `/docs`).

**A. Use the API (frontend and mobile work).** You pull the published image; you never build it, and you change no backend or Docker files:
```powershell
docker compose up -d             # db + backend; pulls the latest backend-dev image, applies migrations and the seed on start
docker compose logs -f backend
```
`docker compose up -d` pulls a newer image whenever `backend-dev` has changed (set `GRIDX_BACKEND_TAG=dev` in the root `.env` to stay on the `dev` build), so restarting is how you update. The backend reaches the database as `db:5432`; its `DATABASE_URL` is built from the `POSTGRES_*` values in the root `.env`. Set `MOCK_MODE=true` in the root `.env` to get the in-memory fixtures instead.

**B. Develop the backend (recommended for backend work).** Uncomment the two `COMPOSE_*` lines in the root `.env` once. From then on `docker compose up -d` also applies `docker-compose.dev.yml`: the container runs **your** `backend/` code with the packages from the image, and reloads when you save.
```powershell
docker compose up -d
docker compose logs -f backend                                   # reloads and errors
docker compose exec backend python -m pytest -v                  # tests, against gridx_test
docker compose exec backend python -m app.db.migrate --status    # `... migrate` applies a new migration
```
* A package added to `requirements.txt` (team-lead approval) is not in the pulled image until CI rebuilds it after the merge. Until then build it locally: `docker compose -f docker-compose.yml -f docker-compose.dev.yml -f docker-compose.build.yml up -d --build`.
* Your editor has no local Python packages, so it may mark imports as unresolved; the container is unaffected. For autocomplete and a debugger, use C.

**C. Virtual environment (optional).** Needs Python 3.11+. Stop the backend container first (`docker compose stop backend`), since both use port 8000.
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env      # set SECRET_KEY; DATABASE_URL must use the POSTGRES_PASSWORD from the root .env
python -m app.db.migrate
uvicorn app.main:app --reload --port 8000
```

Building the image from source is for the team lead only: `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.

### 9.3 Frontend
```powershell
cd frontend-web
npm install
npm run dev
```
Open `http://localhost:3000`.

### 9.4 Seeded development accounts
Created by `002_seed_katubedda_grid.sql` (development only — never on a public server):

| Email | Password | Role | Username |
| :--- | :--- | :--- | :--- |
| `admin@gridx.ceb.lk` | `password123` | `SUPER_ADMIN` | `hasindu_admin` |
| `engineer@gridx.ceb.lk` | `password123` | `AREA_ENGINEER` | `kavindu_engineer` |
| `surveyor@gridx.ceb.lk` | `password123` | `FIELD_SURVEYOR` | `gimhana_surveyor` |

### 9.5 Reference dataset
The seed migrations are the reference dataset: Katubedda Grid Substation (`GSS-KATUBEDDA`), feeder `11kV-F04`, poles `P-101`…`P-105`, switch `ABS-03` on `P-103`, transformer `DT-0482` (160 kVA) on `P-104`, meters `MTR-901`…`MTR-903`, conflict `CONF-001`. **Examples in every document are computed from this seed.** `frontend-web/src/services/mockData.ts` is a separate offline fixture and may differ.

---

## 10. Verification Commands

```powershell
# Frontend (frontend-web/)
npm test            # tsc --noEmit + node tests
npm run build       # type-check + production bundle

# Backend (repository root, backend container running: §9.2 B)
docker compose exec backend python -m pytest -v
```
CI (`.github/workflows/pr-check.yml`) runs on pull requests to `backend-dev`, `dev` and `main` and on pushes to `backend-dev` and `dev`: the domain guardrail script, `npm ci` + the frontend build, and (on pull requests) a Gemini review. `.github/workflows/backend-image.yml` builds the backend image on pull requests and pushes that touch `backend/`, smoke-tests it against a fresh PostGIS (migrations, seed, `/status`), and on `backend-dev`, `dev` and `main` publishes it to `ghcr.io/night0wls/gridx-backend` (tagged with the branch name). CI does not run pytest or Flutter, so run those locally. Its Rule 5 check only scans `components/` today (§13.4).

---

## 11. AI Prompting Templates

**Frontend component**
```markdown
Act as a senior React 18 + TypeScript + Tailwind engineer on GridX.
Task: implement / update `frontend-web/src/components/modules/<module>/<File>.tsx`.
Constraints:
1. Follow docs/agent.md: the 6 domain rules (§2), conventions (§3) and design tokens (§4).
2. Use types from `src/types/index.ts`; field names must match docs/API_Documentation_GRIDX.md.
3. Call the backend only through the shared API helper; mock data only when VITE_MOCK_MODE=true.
4. Stay inside my module folder; no edits to shared paths without team-lead approval.
5. Match Figma Figure 6.x. No TypeScript errors, no unused imports, components under ~450 lines.
```

**Backend endpoint**
```markdown
Act as a senior FastAPI + SQLAlchemy 2.0 + PostGIS engineer on GridX.
Task: implement `<METHOD> /api/v1/<path>` exactly as specified in docs/API_Documentation_GRIDX.md §<n>.
Constraints:
1. Follow docs/agent.md: the 6 domain rules (§2), conventions (§3), backend structure (§7).
2. Schema comes from backend/migrations/*.sql; never invent columns. If a column is missing, write a new migration.
3. Router stays thin: Pydantic schema in app/schemas/, logic in app/services/, RBAC via require_roles().
4. Parameterised SQL only. Errors as {detail, error_code}. Audit-log every state change.
5. Add pytest coverage against the test database, including one RBAC-denied case.
```

---

## 12. Decision Log (settled 2026-12-14)

| # | Topic | Before | Settled |
| :--- | :--- | :--- | :--- |
| 1 | Document precedence | Four documents each called themselves authoritative | §0 ownership table |
| 2 | Schema source | `database/init/` vs `backend/migrations/` | `backend/migrations/`; `database/` deprecated |
| 3 | Migration tool | Alembic (DB doc) vs SQL runner (code) | Numbered SQL files + `python -m app.db.migrate`, forward-only |
| 4 | Docker | Required by the old architecture doc, then briefly dropped at kickoff | Docker Compose for the local database and an optional backend container; Supabase for a shared demo; native install as fallback |
| 5 | DB driver | `asyncpg` (architecture doc) vs sync psycopg2 (code) | Sync SQLAlchemy 2.0 + psycopg2 + GeoAlchemy2 |
| 6 | Password hashing | `passlib[bcrypt]` | `bcrypt` directly |
| 7 | IDs | Short ids (`pole-101`, `r-001`, `u0000000-…`) | UUID `id` + unique codes; paths accept either |
| 8 | Response format | `{success, data}` envelope + "RFC 7807" | Plain resources; errors `{detail, error_code}` |
| 9 | Rule 3 | Pole with an open switch excluded from the trace | Pole reached, not traversed past; listed in `pruned_switches` |
| 10 | Rule 6 | Planning sees only `is_draft = true` rows | Planning sees live ∪ draft D (`draft_id`) |
| 11 | Fault types | Three different lists | `AIR_BREAK_SWITCH_OPEN`, `BREAKER_TRIP`, `CONDUCTOR_FAULT`, `TRANSFORMER_FAILURE` |
| 12 | Trace request | `feeder_code` / `is_draft` | `fault_origin_id`, `fault_type`, `draft_id`, `switch_overrides` |
| 13 | Origin pole in `downstream_poles` | Included in one doc, excluded in another | Included |
| 14 | Transformer status | Four vocabularies | Computed `load_status` (`NORMAL`/`HIGH_LOAD`/`OVERLOADED`); stored `status` is equipment condition only |
| 15 | Conflict statuses | API `ACCEPTED_FIELD` vs DB `RESOLVED_ACCEPT_FIELD` | `PENDING_RESOLUTION`, `ACCEPTED_FIELD`, `KEPT_LEGACY` |
| 16 | Conflict resolution route | `PUT /{id}`, `PUT /{id}/resolve`, `POST /{id}/resolve` | `POST /sync/conflicts/{conflict_id}/resolve` |
| 17 | Sync batch body | Two incompatible shapes | `device` + `records` with `longitude`/`latitude`; surveyor taken from the token |
| 18 | Survey photos / EXIF | Multipart upload to MinIO | Deferred; client sends `photo_exif_verified` |
| 19 | GIS draft parameter | `include_draft` vs `is_draft` | `draft_id` |
| 20 | Voltage values | `400V` vs `400V_LV` | `400V_LV` everywhere |
| 21 | Promotion approver | `approved_by` free-text query parameter | The signed-in SUPER_ADMIN |
| 22 | Draft author | Free-text `author` | `author_id` from the token; `author` returned as username |
| 23 | Planning feasibility | Numbers with no formula | Algorithm in API document §9.2 |
| 24 | Conductor length | Client supplied | Server computes from geometry |
| 25 | Thresholds | Hardcoded in SQL and docs | Read from `electrical_rules` (§3.5); ADMD 0.4 fixed |
| 26 | Seed vs doc examples | Different meters, loads and distances | Seed is the reference dataset (§9.5) |
| 27 | `/status` | Undocumented `database` object | `mode` (`DATABASE`/`MOCK`) + `database.status` |
| 28 | Frontend-only endpoints | Heartbeat, role update, presence undocumented | Documented in the API document |
| 29 | Dev port | 5173 | 3000 |
| 30 | Palette | Architecture doc dark palette | §4 light tokens only |
| 31 | Component catalogue | `components/ui/*`, `Header.tsx`, `Navigation.tsx`, `src/context/` | Real folder structure (§8) |
| 32 | Import alias | `@/types` | Relative imports |
| 33 | Maintenance Reports owner | Unassigned | Hasindu (M4) |
| 34 | Mobile app folder | `mobile-app/` (README only) | `gridx_mobile/` Flutter project; `mobile-app/README.md` keeps the original notes |
| 35 | Mobile SQLite schema | Fixed tables in the database document | Owned by the app; each stored record must map to one sync record (database document §10.1) |
| 36 | Migrations in Docker | Applied by Postgres init scripts and again by the runner | Only `python -m app.db.migrate` applies migrations |
| 37 | Who builds the `/sync` endpoints | Unassigned while Gimhana builds the mobile app | Kavindu, week of 14 Dec 2026; M2 keeps the module |

---

## 13. Pending Work Required by These Docs

### 13.1 Migration `003` (schema)
**Done on 14 Dec 2026:** folded into `001` before anyone applied it. The list stays for reference; any new schema change goes in `003_*.sql` or later.
1. `users`: add `last_login`, `last_seen` (`TIMESTAMPTZ NULL`).
2. `transformers`: add `oil_temp_celsius`, `power_factor`, `telemetry_updated_at`, `manufacturer`, `year_installed`.
3. `conflict_status_enum`: rename `RESOLVED_ACCEPT_FIELD` → `ACCEPTED_FIELD`, `RESOLVED_KEEP_LEGACY` → `KEPT_LEGACY`.
4. `spatial_conflicts`: add `asset_id`, `submission_id`, `resolution_notes`.
5. New tables `sync_batches` and `survey_submissions`.
6. `planning_drafts`: add `submitted_at`, `reviewed_at`, `review_notes`, `updated_at`; rename `approved_by_id` → `reviewed_by_id`.
7. All seven spatial tables: `CHECK (NOT is_draft OR draft_id IS NOT NULL)`.
8. Replace `fn_trace_downstream_poles` with `fn_trace_downstream` (Rule 3 and Rule 6 semantics, switch overrides).
9. Replace the `v_transformer_admd_loading` view with `fn_transformer_loading(draft_id)` and redefine the view on top of it, without hardcoded status thresholds.
10. Optional: a trigger that blocks `UPDATE`/`DELETE` on `audit_logs`.

Details and SQL: database document §8.

### 13.2 Seed fixes
**Done on 14 Dec 2026** (items 1–3, folded into `002`). Item 4 is not done: the docs' examples assume DT-0482 is the only transformer.
1. `CONF-001`: `asset_type = 'POLE'`, `discrepancy_meters` computed with `ST_Distance` (6.25 m, not 4.82).
2. `conductors.length_meters`: recompute from geometry (P-102→P-103, P-103→P-104 and P-104→P-105 are 46.9 m; P-101→P-102 is 39.9 m).
3. `DT-0482`: set `oil_temp_celsius` 54.2, `power_factor` 0.94, `manufacturer` "Lanka Transformers Limited (LTL)", `year_installed` 2021.
4. Optional demo case: an overloaded transformer (the frontend fixtures use `DT-0119`), seeded with real meters so its load is computed, not stored.

### 13.3 Backend code
Done: `MOCK_MODE` flag and `app/mock/`; `/status` per the API document. Open: `core/security.py`, `core/deps.py`, `core/errors.py` (Checkpoint 2); replace `passlib[bcrypt]` with `bcrypt` in `requirements.txt`; delete the `database/` folder once nobody depends on it.

**Not yet in `dev`:** `frontend-web/src/components/common/` exists only on the team lead's machine. Gimhana's branch adds its own `backend/.env.example`; keep the `dev` version when merging.

### 13.4 Frontend code
1. Add the shared `apiFetch` helper (§8) and route every module through it.
2. Gate `authService` and `api.ts` fallbacks behind `VITE_MOCK_MODE`.
3. `types/index.ts`: remove `Transformer.current_load_kva`; add `load_status`, `dynamic_admd_load_kva`, `utilization_pct`; `Switchgear.normal_state` becomes `'OPEN' | 'CLOSED'`; update `PlanningDraft` and `SpatialConflict` to the API document.
4. `mockData.ts`: remove `current_load_kva` (Rule 5).
5. Replace direct `mockData` imports in gis/, analytics/, planning/ and survey/ with API calls (mock only in mock mode).
6. Mount `FieldSurveyHub` in the app shell (it currently has no navigation entry).
7. Maintenance services (`maintenanceService.ts`, `maintenancePriorityEngine.ts`, `electricalComplianceEngine.ts`): stop writing and reading `current_load_kva` (Rule 5). Use `dynamic_admd_load_kva`, which `GET /gis/layers` returns.
8. The maintenance services call `/gis/layers` and `/rules` without a token, so they will fall back to mock data once those endpoints require one. Route them through the shared helper.
9. CI guardrail (`.github/scripts/check-domain-rules.mjs`): extend the Rule 5 check from `components/` to all of `frontend-web/src/`, so services are covered.

### 13.5 Mobile app (`gridx_mobile/`)
1. Merge Gimhana's branch into `dev` once the app builds.
2. Login screen: call `POST /auth/login` and keep the token (today it opens the app without the backend).
3. Make each stored survey able to produce one `records[]` item of `POST /sync/batch` (API §10.1, database document §10.1): the asset `code`, the required properties per asset type, `captured_at` in UTC.
4. Upload once the real `/sync/batch` exists; then point `mobile-app/README.md` at `gridx_mobile/`.

### 13.6 Deferred (not in the current contract)
Server-side maintenance report endpoints; survey photo upload and server-side EXIF checks; audit-log viewer endpoint; operating live switch states; area-based data partitioning; logout token revocation and refresh tokens; rate limiting; Martin vector tiles, Redis, MinIO; production deployment (Nginx, TLS, hosting).
