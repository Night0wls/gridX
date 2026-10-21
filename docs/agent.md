# GridX — Developer & AI Agent Reference Manual (`agent.md`)

> **Project:** GridX (Smart Electrical Distribution Network Mapping & Spatial Engine)  
> **Course:** IN2901 Software Development Project — Level 2, Faculty of IT, University of Moratuwa  
> **Team:** Nightowls (Group 36) | **Sprint:** Sprint 2 (Frontend Development Kickoff)  
> **Purpose:** Single Source of Truth (SSOT) for all team members, IDE coding assistants, and subagents.

---

## 1. Project Overview & Architecture

GridX is an offline-resilient, Web GIS-based electrical distribution network mapping and operational analysis platform designed for Sri Lankan utility operators (Ceylon Electricity Board / LECO context).

### Technology Stack
* **Web Frontend:** React 18, TypeScript 5, Vite, Tailwind CSS 3.4, Lucide React Icons.
* **Geospatial Mapping:** SVG Schematic Canvas (Sprint 2) transitioning to MapLibre GL JS vector tiles (Sprint 5).
* **Mobile Field Survey:** Flutter 3.x, SQLite (`sqflite`), hardware GNSS / GPS integration.
* **Backend API (Reference):** FastAPI, Pydantic v2, PostgreSQL 16 + PostGIS 3.4 (`EPSG:4326` WGS84).

---

## 2. The 6 Non-Negotiable Domain Rules (SSOT)

> [!IMPORTANT]
> **ANY code, component, DTO, or query that violates these 6 rules is invalid and will fail code review:**

1. **Conductor Foreign Keys:** Conductor endpoints **must** be named `start_pole_id` and `end_pole_id`.  
   *(Never `from_pole_id` or `to_pole_id`).*
2. **Customer Meter Connectivity:** Customer meters link **only** to distribution transformers via `transformer_id`.  
   *(Meters NEVER have a direct foreign key to poles).*
3. **Database-Side Switch Pruning:** Open air-break switches (`current_state = 'OPEN'`) must be pruned during recursive graph traversal. Traversal stops immediately at an open switch.
4. **Cycle Guard:** Candidate poles must be validated against the visited array (`NOT (c.end_pole_id = ANY(trace.visited))`) to prevent infinite circular loops.
5. **Dynamic ADMD Transformer Loading:** There is **NO** static column `current_load_kva` on transformers!  
   Transformer apparent power load is computed dynamically using the CEB After Diversity Maximum Demand factor:
   $$\text{Aggregate Load (kVA)} = \sum (\text{contract\_demand\_kva} \times 0.4)$$
   $$\text{Overload Status} = \text{Aggregate Load} > \text{rated\_kva}$$
6. **Planning Sandbox Isolation:** All spatial assets must support `is_draft: boolean`.  
   Live operations query `WHERE is_draft = false`; planning simulations query `WHERE is_draft = true`.

---

## 3. Team Member Modules & Updated Figma Assets

The team has 5 specialized sub-modules. Each member has **13 Story Points** in Sprint 2. Team members will place their updated Figma screen exports directly into `docs/figma_prototypes/`:

| Member | Index | Sub-Module | Working Component | Figma Reference |
| :--- | :--- | :--- | :--- | :--- |
| **Wathsalya** | `244180V` | **Module 5:** Web GIS Spatial Engine | [`src/components/modules/gis/GisCockpit.tsx`](file:///home/kavi-athena/gridX/frontend-web/src/components/modules/gis/GisCockpit.tsx) | `Figure 6.6` |
| **Kavindu** | `244088V` | **Module 3:** Network Analytics & Outage Traversal | [`src/components/modules/analytics/OutageAnalyticsConsole.tsx`](file:///home/kavi-athena/gridX/frontend-web/src/components/modules/analytics/OutageAnalyticsConsole.tsx) | `Figures 6.3 & 6.4` |
| **Sasmi** | `244003J` | **Module 1:** Simulation & Planning Sandbox | [`src/components/modules/planning/PlanningSandbox.tsx`](file:///home/kavi-athena/gridX/frontend-web/src/components/modules/planning/PlanningSandbox.tsx) | `Figure 6.1` |
| **Hasindu** | `244013N` | **Module 4:** Administrative Governance & RBAC | [`src/components/modules/admin/AdminGovernancePortal.tsx`](file:///home/kavi-athena/gridX/frontend-web/src/components/modules/admin/AdminGovernancePortal.tsx) | `Figure 6.5` |
| **Gimhana** | `244070J` | **Module 2:** Mobile Survey & Offline Sync | [`src/components/modules/survey/FieldSurveyHub.tsx`](file:///home/kavi-athena/gridX/frontend-web/src/components/modules/survey/FieldSurveyHub.tsx) | `Figure 6.2` |

---

## 4. Frontend User Stories Breakdown (Sprint 2: 65 SP)

### Module 5: Wathsalya (13 SP)
* `FE-M5-1` (5 SP): Web GIS Interactive Electrical Schematic Canvas. Render the Katubedda Substation and Feeder 11kV-F04 poles and spans.
* `FE-M5-2` (3 SP): Multi-Voltage Layer Filtering (33kV Primary Crimson, 11kV Feeder Amber, 400V Low-Voltage Teal).
* `FE-M5-3` (5 SP): Detailed Asset Inspection Drawer displaying technical metadata when an asset is clicked.

### Module 3: Kavindu (13 SP)
* `FE-M3-1` (5 SP): Outage Root-Cause Selector & Breaker Trip Simulation with pulsing red hazard zone.
* `FE-M3-2` (5 SP): Real-Time Dynamic ADMD Transformer Loading Gauges (Green <80%, Amber 80–100%, Red >100%).
* `FE-M3-3` (3 SP): De-Energized Customer Count & High-Priority Facility Alarms (Hospitals, Water Pumps).

### Module 1: Sasmi (13 SP)
* `FE-M1-1` (5 SP): Planning Sandbox Canvas with non-destructive staging isolation (`is_draft = true`).
* `FE-M1-2` (5 SP): Proposed Asset Placement Form with statutory checks (Max span distance $\le 45\text{ m}$).
* `FE-M1-3` (3 SP): Proposed Network Diff & Sandbox Plan Promotion Workflow.

### Module 4: Hasindu (13 SP)
* `FE-M4-1` (5 SP): User Authentication Screen & Session State Management.
* `FE-M4-2` (3 SP): Role-Based UI Access Control (`SUPER_ADMIN`, `AREA_ENGINEER`, `FIELD_SURVEYOR`).
* `FE-M4-3` (5 SP): Electrical Governance Rule Management Portal with dynamic parameter sliders.

### Module 2: Gimhana (13 SP)
* `FE-M2-1` (5 SP): Mobile Field Survey Upload Monitor & Sync Status Dashboard.
* `FE-M2-2` (5 SP): Spatial Proximity Discrepancy & Conflict Resolution Modal (flag offsets $> 3.0\text{ m}$).
* `FE-M2-3` (3 SP): Offline Queue Status & Manual Bulk Reconciliation Trigger.

---

## 5. Standard Domain TypeScript Types

All frontend components build upon the strong domain types defined in [`frontend-web/src/types/index.ts`](file:///home/kavi-athena/gridX/frontend-web/src/types/index.ts):

* `Substation`: Primary grid injection (33 kV $\to$ 11 kV).
* `Feeder`: Medium-voltage distribution feeder (11 kV, 400 A).
* `Pole`: Mounting hubs (`SPUN_CONCRETE`, `WOODEN`, etc.).
* `ConductorSegment`: Cable spans between `start_pole_id` and `end_pole_id`.
* `Switchgear`: Air-break switches and circuit breakers (`current_state: OPEN | CLOSED`).
* `Transformer`: Step-down units (11 kV $\to$ 400 V / 230 V, rated kVA).
* `CustomerMeter`: Consumer meters linked via `transformer_id` with `contract_demand_kva`.
* `ElectricalRule`: Dynamic system constraints (`max_span_distance_meters`, `allow_cross_voltage_step`).

---

## 6. How to Run & Verify

```bash
# 1. Install dependencies
cd frontend-web
npm install

# 2. Run local development server (http://localhost:5173)
npm run dev

# 3. Verify type-safety and domain rules
npm test

# 4. Verify production bundle build
npm run build
```
