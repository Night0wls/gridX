# GridX — Smart Distribution Network Mapping & Analysis Cockpit

> **Project:** GridX (Power Utility Distribution GIS & Analytics Engine)  
> **Target Utilities:** Ceylon Electricity Board (CEB) / LECO Context  
> **Course:** IN2901 Software Development Project (Level 2) — University of Moratuwa  
> **Team:** Nightowls (Group 36)  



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

```
