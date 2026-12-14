# GridX — Smart Distribution Network Mapping & Analysis Cockpit

> **Project:** GridX (Power Utility Distribution GIS & Analytics Engine)  
> **Target Utilities:** Ceylon Electricity Board (CEB) / LECO Context  
> **Course:** IN2901 Software Development Project (Level 2) — University of Moratuwa  
> **Team:** Nightowls (Group 36)  
> **Current phase:** Backend & database integration (from 2026-12-14). Docker is not used in this phase.

**Start here:** [`docs/agent.md`](docs/agent.md) — the domain rules, conventions, module ownership, setup steps and decision log. Endpoint contracts are in [`docs/API_Documentation_GRIDX.md`](docs/API_Documentation_GRIDX.md).

---

## 🚀 How to Run (Windows, no Docker)

Commands are for PowerShell, run from the repository root. Full setup, including installing PostgreSQL + PostGIS or using Supabase, is in `docs/agent.md` §9.

### 1. Backend API
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env      # set DATABASE_URL and SECRET_KEY
python -m app.db.migrate         # needs a PostgreSQL + PostGIS database
uvicorn app.main:app --reload --port 8000
```
- API status: `http://localhost:8000/api/v1/status`
- Interactive OpenAPI docs: `http://localhost:8000/docs`

Today the API routers still return built-in mock data, so the server starts without a database. Migrations need one.

### 2. Frontend web cockpit
```powershell
cd frontend-web
npm install
npm run dev
```
Open `http://localhost:3000`. Vite proxies `/api` to `http://127.0.0.1:8000`.

Today, some screens fall back to built-in fixtures when the backend is unreachable. That fallback is being limited to an explicit mock mode (`VITE_MOCK_MODE=true`) — see `docs/agent.md` §8.

### 3. Tests
```powershell
# Backend (backend/, venv active)
python -m pytest -v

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
│       │       └── gis/      # Wathsalya (Module 5)
│       ├── hooks/            # useHeartbeat
│       ├── services/         # API client, auth service, Katubedda mock fixtures
│       ├── types/            # Domain types matching the API document
│       ├── App.tsx
│       └── main.tsx
├── mobile-app/               # Flutter field survey client (not started)
├── docker-compose.yml        # Future deployment option — not used this phase
└── .github/                  # CI guardrails, Copilot instructions
```
