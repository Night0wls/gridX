# GridX: Electricity Distribution Network Mapping and Analysis

GridX is a web and mobile system for electricity distribution engineers. It maps the network, shows who loses power when something fails, checks network plans before they are built, and collects asset data from the field.

**Course:** IN2901 Software Development Project (Level 2), Faculty of Information Technology, University of Moratuwa
**Team:** Nightowls (Group 36)
**Context:** Sri Lankan distribution utilities (CEB / LECO)
**Live site:** https://grid-x-rho.vercel.app (the server sleeps when idle, so the first sign-in can take about a minute)

![Impact Analysis: customers who lose power when switch ABS-03 fails](docs/images/impact-analysis.png)

**Reviewing the code?** Start with [Where to find each feature](#where-to-find-each-feature), then [Follow one request](#follow-one-request).

## Contents

1. [What it does](#what-it-does)
2. [Architecture](#architecture)
3. [Where to find each feature](#where-to-find-each-feature)
4. [Follow one request](#follow-one-request)
5. [Rules the code must follow](#rules-the-code-must-follow)
6. [Run it locally](#run-it-locally)
7. [Tests and CI](#tests-and-ci)
8. [Repository structure](#repository-structure)
9. [Known limits](#known-limits)
10. [More documentation](#more-documentation)

## What it does

| Module | What the user can do | Owner |
| :--- | :--- | :--- |
| **M1 Planning** | Draw a network change as a draft, check it against the electrical rules, and send it for approval | Sasmi |
| **M2 Field survey** | Record poles, transformers and meters on a phone without signal, sync later, and resolve location conflicts on the web | Gimhana |
| **M3 Outage and load analysis** | See which customers lose power from a fault, and which transformers are near or over capacity | Kavindu |
| **M4 Administration and maintenance** | Manage users, areas, electrical rules and the audit log; produce maintenance reports | Hasindu |
| **M5 Network map** | Browse, search and filter the live network, and inspect any asset | Wathsalya |

### Roles

| Role | Access |
| :--- | :--- |
| `SUPER_ADMIN` | Everything, including users, rules, and approving or rejecting plans |
| `AREA_ENGINEER` | Map, analysis, planning, survey conflicts and maintenance, for their own area only |
| `FIELD_SURVEYOR` | Mobile survey and sync, and the web map |

Roles are checked by the API (`require_roles` in `backend/app/core/deps.py`). Hiding a page in the web app is only for convenience.

| Survey conflicts | Maintenance reports |
| :---: | :---: |
| ![Survey conflict queue](docs/images/survey-conflicts.png) | ![Maintenance reports](docs/images/maintenance-reports.png) |

## Architecture

```mermaid
flowchart LR
    web["Web app<br/>React 18, TypeScript, MapLibre GL"]
    mobile["Mobile app<br/>Flutter, SQLite"]
    api["REST API<br/>FastAPI, Pydantic v2"]
    services["Services<br/>business logic"]
    db[("PostgreSQL 16<br/>PostGIS 3.4")]

    web -- "HTTPS, JWT" --> api
    mobile -- "batch sync, JWT" --> api
    api --> services
    services -- "SQLAlchemy and SQL functions" --> db
```

| Decision | Reason |
| :--- | :--- |
| Outage tracing is a recursive SQL function | The network is followed inside the database, without loading it all into Python |
| Routers are thin and logic is in `services/` | Rules can be tested and changed without touching the HTTP layer |
| Drafts share the live tables, marked with `is_draft` and `draft_id` | A plan is checked against the real network, and approval publishes it in one transaction |
| Limits are stored in the `electrical_rules` table | An administrator can change a limit without a code change |
| Transformer load is calculated, never stored | The figure cannot become out of date |
| Mobile surveys are saved to SQLite first, each with a `client_id` | Work continues without signal, and sending twice does not create duplicates |

## Where to find each feature

Web paths are inside `frontend-web/src/components/`, API paths inside `backend/app/`, and tests inside `backend/tests/` or `frontend-web/tests/`.

| Feature | Web or mobile | API and logic | Tests |
| :--- | :--- | :--- | :--- |
| Outage trace | `modules/analytics/` | `api/v1/analytics.py`, `services/outage_trace.py`, SQL function `fn_trace_downstream` | `test_analytics.py`, `analytics.test.mjs`, `outage-origin.test.mjs` |
| Transformer loading | `modules/analytics/` | `services/admd.py`, SQL function `fn_transformer_loading` | `test_admd.py` |
| Network map | `modules/gis/` | `api/v1/gis.py`, `services/gis_service.py` | `test_gis.py`, `gis-live.test.mjs`, `gis-tasks.test.mjs` |
| Planning drafts and approval | `modules/planning/` | `api/v1/planning.py`, `services/planning_service.py` | `test_planning*.py`, `planning.test.mjs` |
| Electrical checks on a plan | `modules/planning/CanvasValidation.tsx` | `services/feasibility.py` | `test_feasibility.py` |
| Mobile survey | `gridx_mobile/lib/` | (uses the sync API) | `gridx_mobile/test/` |
| Sync and conflicts | `modules/survey/` | `api/v1/sync.py`, `services/sync_service.py` | `test_sync.py`, `survey.test.mjs` |
| Sign-in and roles | `auth/` | `api/v1/auth.py`, `core/security.py`, `core/deps.py` | `test_auth_*.py`, `module4-auth.test.mjs` |
| Access limited by area | (applied by the API) | `services/area_scope.py` | `test_area_scope.py` |
| Electrical rules | `modules/admin/` | `api/v1/rules.py`, `services/rules_service.py` | `test_rules.py`, `electrical-rules.test.mjs` |
| Maintenance reports | `modules/maintenance/`, `../services/maintenance*.ts` | (uses the map and rules APIs) | `maintenance-*.test.mjs` |

**Who wrote what:** each owner in the table above wrote their own web or mobile module. The sync API belongs to M2 but was built by Kavindu while Gimhana built the mobile app. `git log` and `git blame` show the author of every line.

## Follow one request

What happens when an engineer asks who loses power at a switch:

1. **Screen:** the engineer picks a switch in `modules/analytics/`. `useAnalyticsData.ts` calls `api.runOutageTrace`.
2. **HTTP client:** `services/http.ts` adds the bearer token and turns error replies into one error type.
3. **Router:** `POST /api/v1/analytics/outage-trace` in `api/v1/analytics.py` validates the body and allows only engineers and administrators.
4. **Service:** `services/outage_trace.py` finds the starting pole and checks that it is in the engineer's area.
5. **Database:** `fn_trace_downstream` in `001_initial_postgis_schema.sql` follows the lines away from the substation. It stops at open switches and never visits a pole twice.
6. **Reply:** the service adds the affected transformers, customers and lost load, and the map draws the result.

## Rules the code must follow

| # | Rule | Enforced in |
| :--- | :--- | :--- |
| 1 | Lines run from `start_pole_id` (supply side) to `end_pole_id` | Schema in migration `001` |
| 2 | A meter connects to a transformer, never to a pole | Schema in migration `001` |
| 3 | A trace reaches a pole with an open switch but does not go past it | `fn_trace_downstream` |
| 4 | A trace never visits the same pole twice | `visited` array in `fn_trace_downstream` |
| 5 | Load (kVA) = sum of contract demand × 0.4 (diversity factor) | `services/admd.py`, `fn_transformer_loading` |
| 6 | Live screens never show draft assets, and a draft never shows another draft's assets | `is_draft` and `draft_id` filters |

The full wording is in [`docs/agent.md`](docs/agent.md) section 2.

**Default electrical limits:** 45 m span, 6% voltage drop, 80% transformer loading warning, 15% phase unbalance, 3 m survey offset. An administrator can change them on the Validation Rules page.

**Security:**
- Passwords are hashed with bcrypt (cost 12). Sign-in gives a JWT that expires after 24 hours by default.
- The API refuses to start without a strong `SECRET_KEY`.
- The audit log is append-only: a database trigger blocks changes and deletions.
- An asset in another area returns 404, so the reply does not reveal that it exists.

## Run it locally

You need **Git**, **Docker Desktop** and **Node.js 22**. Python is not needed, because the backend runs in a container. Commands are for PowerShell, from the repository root.

### 1. Settings (once)

```powershell
Copy-Item .env.example .env
```

Open `.env` and set `SECRET_KEY` to a random text of at least 32 characters. The file shows a command that makes one.

### 2. Database and API

```powershell
docker compose up -d
```

This starts PostGIS and the API, and applies the migrations and a small sample network.

- API documentation: http://localhost:8000/docs
- Status: http://localhost:8000/api/v1/status

### 3. Larger sample network (recommended)

```powershell
docker cp database/demo/katubedda_demo.sql gridx-postgis:/tmp/demo.sql
docker exec gridx-postgis psql -U gridx_user -d gridx_db -f /tmp/demo.sql
```

You then have 793 poles, 44 transformers, 992 meters and 5 feeders around Katubedda. The customers are made up. `database/demo/katubedda_demo_remove.sql` removes them again.

### 4. Web app

```powershell
cd frontend-web
npm ci
npm run dev
```

Open http://localhost:3000.

### Demo accounts

| Email | Password | Role |
| :--- | :--- | :--- |
| `admin@gridx.ceb.lk` | `password123` | `SUPER_ADMIN` |
| `engineer@gridx.ceb.lk` | `password123` | `AREA_ENGINEER` |
| `surveyor@gridx.ceb.lk` | `password123` | `FIELD_SURVEYOR` |

These are for demonstration with sample data only. They must be changed before any real use.

### 5. Mobile app (optional)

You need Flutter with Dart 3.14 or newer. For the Android emulator:

```powershell
cd gridx_mobile
flutter run --dart-define=GRIDX_API_BASE=http://10.0.2.2:8000/api/v1
```

On a real phone, `GRIDX_API_BASE` must be an HTTPS address.

## Tests and CI

| Part | Command | Result on 29 Dec 2026 (`dev`, `f33b1d3`) |
| :--- | :--- | :--- |
| Backend | see below | 225 passed, 1 skipped |
| Web | `npm test` in `frontend-web/` | 229 passed |
| Mobile | `flutter test` in `gridx_mobile/` | 24 passed (at `92bac85`) |

The backend tests need the developer setup, because the published image does not contain them. They use a separate `gridx_test` database and refuse to run against any other:

```powershell
docker compose exec db createdb -U gridx_user gridx_test      # once
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend python -m pytest -q
```

GitHub Actions checks every pull request:

- `pr-check.yml`: module boundary and domain rule checks, ESLint, web tests, type check and production build.
- `backend-image.yml` (when `backend/` changes): builds the image, runs the backend tests on PostGIS, applies the migrations to an empty database, and checks that the API starts. The image is published only after a merge.

The mobile tests are run by hand.

## Repository structure

```
gridX/
├── backend/
│   ├── app/
│   │   ├── api/v1/        # Routers: check the request and the role, then call a service
│   │   ├── services/      # Business logic
│   │   ├── models/        # SQLAlchemy models
│   │   ├── schemas/       # Pydantic request and response types
│   │   ├── core/          # Settings, security, roles, error handling
│   │   ├── db/            # Database session and migration runner
│   │   └── mock/          # Sample replies, used only when MOCK_MODE=true
│   ├── migrations/        # Numbered SQL files: the only source of the schema
│   └── tests/
├── frontend-web/
│   ├── src/
│   │   ├── components/
│   │   │   ├── auth/      # Sign-in
│   │   │   ├── layout/    # Sidebar and top bar
│   │   │   ├── common/    # Shared icons
│   │   │   └── modules/   # One folder for each module
│   │   ├── services/      # HTTP client, session, maintenance logic
│   │   ├── hooks/
│   │   └── types/
│   └── tests/
├── gridx_mobile/          # Flutter survey app
├── database/demo/         # Optional sample network
├── docs/                  # Design documents and images
└── .github/               # CI workflows, code owners, pull request template
```

**Branches:** web and mobile work goes to `dev`, and backend work goes to `backend-dev`, which is then merged into `dev`. `main` is the released version.

## Known limits

- GridX gives advice only. It does not control real switches.
- Voltage drop is an estimate for a balanced three-phase line. It does not include power sent back by rooftop solar.
- Impact Analysis uses a fixed 15% phase unbalance limit. The map and the maintenance reports use the limit set by the administrator.
- Survey photos stay on the phone.
- Users cannot change their own password, and there is no limit on sign-in attempts.
- The map does not update by itself. Use **Refresh** to see new surveys.

## More documentation

| Document | Contents |
| :--- | :--- |
| [`docs/agent.md`](docs/agent.md) | Domain rules, conventions, module ownership, detailed setup and decision log |
| [`docs/API_Documentation_GRIDX.md`](docs/API_Documentation_GRIDX.md) | Every endpoint, with examples and error codes |
| [`docs/Database_Design_Document_GRIDX.md`](docs/Database_Design_Document_GRIDX.md) | Tables, constraints and indexes |
| [`docs/Technical_Architecture_Document_GRIDX.md`](docs/Technical_Architecture_Document_GRIDX.md) | Architecture and design decisions |
