# GridX — Smart Distribution Network Mapping & Analysis Cockpit

> **Project:** GridX (Power Utility Distribution GIS & Analytics Engine)  
> **Target Utilities:** Ceylon Electricity Board (CEB) / LECO Context  
> **Course:** IN2901 Software Development Project (Level 2) — University of Moratuwa  
> **Team:** Nightowls (Group 36)  
> **Current phase:** Backend & database integration (from 2026-12-14). The local database runs in Docker.

**Start here:** [`docs/agent.md`](docs/agent.md) — the domain rules, conventions, module ownership, setup steps and decision log. Endpoint contracts are in [`docs/API_Documentation_GRIDX.md`](docs/API_Documentation_GRIDX.md).

---

## 🚀 How to Run (Windows)

You need Docker Desktop and Git, plus Node 18+ for the frontend. **No Python install:** the database and the backend run in containers from the image CI publishes. Commands are for PowerShell, run from the repository root. Full setup, including backend development and the Supabase and native-PostgreSQL alternatives, is in `docs/agent.md` §9.

### 1. Settings (once)
```powershell
Copy-Item .env.example .env      # then put a SECRET_KEY in it (docs/agent.md §9 shows how to generate one)
```

### 2. Database + backend API
```powershell
docker compose up -d             # PostGIS + backend on http://localhost:8000; applies migrations and the seed on start
docker compose exec db createdb -U gridx_user gridx_test   # test database, once
```
- API status: `http://localhost:8000/api/v1/status`
- Interactive OpenAPI docs: `http://localhost:8000/docs`

Working on the backend? Uncomment the two `COMPOSE_*` lines in `.env` and run the same command: the container then runs your own `backend/` code and reloads on save (`docs/agent.md` §9.2 B). The real endpoints are being built this week; `MOCK_MODE=true` in `.env` serves the old in-memory fixtures meanwhile.

### 3. Frontend web cockpit
```powershell
cd frontend-web
npm install
npm run dev
```
Open `http://localhost:3000`. Vite proxies `/api` to `http://127.0.0.1:8000`.

Today, some screens fall back to built-in fixtures when the backend is unreachable. That fallback is being limited to an explicit mock mode (`VITE_MOCK_MODE=true`) — see `docs/agent.md` §8.

### 4. Tests
```powershell
# Backend (backend container running)
docker compose exec backend python -m pytest -v

# Frontend (frontend-web/)
npm test          # type-check + domain unit tests
npm run build     # type-check + production bundle
```

### Seeded development accounts
Created by `backend/migrations/002_seed_katubedda_grid.sql` — development only, never on a public server:

| Email | Password | Role |
| :--- | :--- | :--- |
| `admin@gridx.ceb.lk` | `password123` | `SUPER_ADMIN` |
| `engineer@gridx.ceb.lk` | `password123` | `AREA_ENGINEER` |
| `surveyor@gridx.ceb.lk` | `password123` | `FIELD_SURVEYOR` |

---

## 📁 Repository Structure

```
GridX/
├── backend/
│   ├── app/
│   │   ├── api/v1/           # Routers: auth, rules, gis, analytics, planning, sync (mock data today)
│   │   ├── core/config.py    # Settings from backend/.env
│   │   ├── db/               # session.py (SQLAlchemy engine), migrate.py (migration runner)
│   │   └── main.py           # FastAPI entrypoint with CORS
│   ├── migrations/           # Numbered SQL migrations: executable PostGIS schema + seed
│   ├── tests/                # pytest suite
│   ├── Dockerfile            # Backend image: migrations, then uvicorn
│   └── requirements.txt
├── database/                 # DEPRECATED — superseded by backend/migrations/
├── docs/                     # agent.md (SSOT), API, database and architecture documents
├── frontend-web/             # React 18 + TypeScript + Vite cockpit
│   └── src/
│       ├── components/
│       │   ├── auth/         # Login (Hasindu, Module 4)
│       │   ├── layout/       # Sidebar, TopNavbar, map layer card
│       │   ├── common/       # Shared asset icons
│       │   └── modules/
│       │       ├── planning/ # Sasmi (Module 1)
│       │       ├── survey/   # Gimhana (Module 2)
│       │       ├── analytics/# Kavindu (Module 3)
│       │       ├── admin/    # Hasindu (Module 4)
│       │       ├── maintenance/ # Maintenance Reports — Hasindu (Module 4)
│       │       └── gis/      # Wathsalya (Module 5)
│       ├── hooks/            # useHeartbeat
│       ├── services/         # API client, auth service, maintenance services, Katubedda mock fixtures
│       ├── types/            # Domain types matching the API document
│       ├── App.tsx
│       └── main.tsx
├── gridx_mobile/             # Flutter field survey app — Gimhana (Module 2); on the gimhana branch until merged
├── mobile-app/               # Original mobile notes (README only)
├── docker-compose.yml        # PostGIS database + backend containers
├── .env.example              # Settings for Docker Compose (copy to .env)
└── .github/                  # CI guardrails, Copilot instructions
```
