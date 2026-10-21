# GridX — Smart Distribution Network Mapping & Analysis Cockpit

> **Project:** GridX (Power Utility Distribution GIS & Analytics Engine)  
> **Target Utilities:** Ceylon Electricity Board (CEB) / LECO Context  
> **Course:** IN2901 Software Development Project (Level 2) — University of Moratuwa  
> **Team:** Nightowls (Group 36)  
> **Sprint Focus:** Sprint 2 — 100% High-Fidelity Frontend Cockpit Implementation & Mock API Layer

---

## ⚡ Sprint 2 Update: Pure Frontend Implementation

In alignment with team priorities, **Sprint 2 focuses exclusively on delivering the high-fidelity frontend cockpit and mobile client interfaces**, supported by a dedicated, zero-database-required FastAPI Mock API Engine and seamless client fallback fixtures:

1. **Frontend Web Cockpit (`frontend-web/`):** React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, and SVG/Canvas spatial rendering.
2. **Mock API Layer (`backend/`):** FastAPI 0.141+ mock server returning authentic CEB domain data for Katubedda Grid (`GSS-KATUBEDDA`, `11kV-F04`, `P-101`..`P-105`, `DT-0482`, `ABS-03`) with zero PostgreSQL/PostGIS setup needed.
3. **Jira Sprint 2 Backlog (`jira_sprint4_backlog.csv`):** 15 balanced frontend User Stories (3 per member, exactly 13 SP each, 65 SP total) mapped across 5 core Epics.

---

## 👥 5-Member Module Allocations

| Team Member | Module & Role | Sprint 2 Frontend Deliverables | Story Points |
| :--- | :--- | :--- | :---: |
| **Wathsalya (244180V)** | **Module 5: Web GIS Mapping & Spatial Cockpit** | Multi-layer spatial viewport, voltage hierarchy toggles (33kV/11kV/400V), PostGIS GeoJSON streaming, asset telemetry inspector drawer (`Ia, Ib, Ic`, oil temp, kVA). | **13 SP** |
| **Kavindu (244088V)** | **Module 3: Outage Traversal & Network Analytics** | Outage trigger UI, red polygon downstream blast radius visualization, de-energized customer ledger with critical facility prioritization, dynamic ADMD 0.4 transformer loading gauges. | **13 SP** |
| **Sasmi (244003J)** | **Module 1: Planning Sandbox & Draft Staging** | `is_draft` staging mode toggle (violet theme), CAD-style drafting tool palette (poles, LV ABC spans, consumer meters), statutory voltage drop (< 6%) calculator, atomic promotion modal. | **13 SP** |
| **Gimhana (244070J)** | **Module 2: Field Survey & Offline Sync Queue** | Mobile field survey client UI, RTK GNSS coordinate picker (±0.04m), photo EXIF verification, local SQLite staging queue tracker, interactive spatial conflict reconciliation drawer. | **13 SP** |
| **Hasindu (244013N)** | **Module 4: Admin Governance & Rule Engine** | Dark industrial authentication view with JWT session management, role switcher (Super Admin, Area Engineer, Field Surveyor), dynamic electrical rule sliders (`R-MAX-SPAN-45M`, `R-VOLT-MATCH`), user directory. | **13 SP** |
| **Total** | **5 Full Vertical Frontend Modules** | **15 User Stories (US-FE-01 through US-FE-15)** | **65 SP** |

---

## 🚀 How to Run the Frontend & Mock API

### 1. Start the FastAPI Mock API Server (Zero Database Required)
In terminal 1:
```bash
cd /home/kavi-athena/gridX/backend
python3 -m uvicorn app.main:app --reload --port 8000
```
- API Status: `http://localhost:8000/api/v1/status`
- Interactive OpenAPI Docs: `http://localhost:8000/docs`

### 2. Start the Frontend React Web Cockpit
In terminal 2:
```bash
cd /home/kavi-athena/gridX/frontend-web
npm run dev
```
Open `http://localhost:3000` in your browser.  
*(Note: If the backend is not running, the frontend automatically falls back to built-in in-memory fixtures, allowing 100% offline development!)*

### 3. Run Automated Tests
```bash
# Test Mock API endpoints across all 5 modules:
cd /home/kavi-athena/gridX/backend
python3 -m pytest tests/test_mock_api.py -v

# Run frontend domain and backlog unit tests:
cd /home/kavi-athena/gridX/frontend-web
npm test

# Type-check and build the frontend application:
npm run build
```

---

## 📁 Repository Directory Structure

```
gridX/
├── backend/
│   ├── app/
│   │   ├── api/v1/           # Mock API routers (auth, rules, gis, analytics, planning, sync)
│   │   ├── core/config.py    # Resilient Pydantic settings
│   │   └── main.py           # FastAPI entrypoint with CORS
│   ├── tests/
│   │   └── test_mock_api.py  # Automated pytest suite covering all 5 modules
│   └── requirements.txt
├── database/                 # PostGIS reference schemas & seed data (retained for future sprint)
│   ├── init/
│   └── queries/
├── frontend-web/             # React 18 + TypeScript + Vite Cockpit
│   ├── src/
│   │   ├── components/
│   │   │   ├── layout/       # Header, Navigation, Role Switcher
│   │   │   └── modules/
│   │   │       ├── gis/      # Wathsalya (Module 5)
│   │   │       ├── analytics/# Kavindu (Module 3)
│   │   │       ├── planning/ # Sasmi (Module 1)
│   │   │       ├── survey/   # Gimhana (Module 2)
│   │   │       └── admin/    # Hasindu (Module 4)
│   │   ├── services/         # Typed API client + Katubedda mock fixtures
│   │   ├── types/            # Domain interfaces matching agent.md SSOT
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
├── mobile-app/               # Flutter mobile survey app documentation & architecture
│   └── README.md
├── jira_sprint4_backlog.csv  # Jira Sprint 2 backlog (15 frontend user stories, 65 SP)
└── agent.md                  # Single Source of Truth architectural specification
```
