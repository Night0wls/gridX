# GRIDX ELECTRICAL DISTRIBUTION NETWORK MANAGEMENT SYSTEM
# COMPREHENSIVE TECHNICAL ARCHITECTURE DOCUMENT

> **Document ID:** `GRIDX-TAD-001`  
> **Version:** `2.0 — Consolidated Technical Architecture`  
> **Date:** November 2026  
> **Organization:** GridX Engineering Team (Nightowls — Group 36)  
> **Academic Context:** IN2901 Software Development Project — Level 2, Faculty of Information Technology, University of Moratuwa  
> **Target Utilities:** Ceylon Electricity Board (CEB) & Lanka Electricity Company (LECO)  
> **Backend Framework:** FastAPI (Python 3.10+) / Pydantic v2 / SQLAlchemy 2.0  
> **Frontend Stack:** React 18 / TypeScript 5 / Vite / Tailwind CSS 3.4 / MapLibre GL JS  
> **Mobile Client:** Flutter 3.x / Dart / SQLite (`sqflite`) / Hardware GNSS  
> **Spatial Persistence:** PostgreSQL 16.2 with PostGIS 3.4 (`EPSG:4326` WGS84)  
> **Tile Server & Storage:** Martin Vector Tile Server (Rust) & MinIO S3 Object Storage  
> **Document Status:** Authoritative Technical Architecture Baseline — Approved for Sprint Execution  

---

## 1. INTRODUCTION

### 1.1 Purpose
This Comprehensive Technical Architecture Document defines the software architecture, system decomposition, runtime environment, data persistence layers, communication protocols, security controls, deployment topology, and operational boundaries for the **GridX Smart Electrical Distribution Network Mapping & Spatial Engine**. 

GridX provides Ceylon Electricity Board (CEB) and Lanka Electricity Company (LECO) area electrical engineers, planning officers, and field survey crews with an offline-resilient, Web GIS-driven operational intelligence platform. This document establishes the engineering foundations and architectural decisions that govern all sub-modules across backend, web, and mobile development.

### 1.2 Technical Objectives
The GridX system architecture is engineered to fulfill the following technical objectives:
1. **Sovereign Geospatial Foundation:** Decouple utility network management from costly proprietary GIS and SCADA licenses (e.g., Esri ArcGIS, Oracle NMS) through a fully sovereign, open-source stack (PostGIS, Martin, MapLibre GL JS).
2. **Deterministic Engineering Reliability:** Eliminate black-box machine-learning models for asset health. Thermal constraints, overloading risk, and load aggregation are strictly governed by statutory utility formulas, primarily the **CEB After Diversity Maximum Demand (ADMD = 0.4)** factor.
3. **Database-Kernel Graph Traversal:** Execute topological tracing (downstream outage propagation and de-energization trees) directly within the PostGIS engine using recursive Common Table Expressions (CTEs), eliminating client-server roundtrips and high application memory footprints.
4. **Physical Switch Pruning:** Accurately evaluate power flow isolation by dynamically terminating recursive network traversals at open air-break switches (`current_state = 'OPEN'`).
5. **Cycle Guard Loop Prevention:** Prevent infinite recursive loops during topological queries across looped feeders or interconnected ring-bus configurations via visited array path checking.
6. **Dual-Plane Data Isolation:** Isolate live operational network topology from proposed grid expansion simulations using an indexed non-destructive partitioning flag (`is_draft: boolean`), preventing unapproved engineering drafts from contaminating active operations.
7. **Offline-First Field Mobility:** Support field linesmen working in remote terrains lacking cellular connectivity through an embedded SQLite relational database, automatic GNSS EXIF verification, and deterministic batch synchronization.
8. **Spatial Proximity Conflict Arbitration:** Automatically detect and isolate spatial survey discrepancies exceeding $3.0\text{ meters}$ between field RTK GNSS fixes and legacy GIS coordinates.
9. **Role-Based Governance (RBAC):** Strictly enforce least-privilege administrative access control across Super Administrators, Area Engineers, and Field Surveyors.
10. **High-Performance Vector Tile Streaming:** Stream hundreds of thousands of spatial features smoothly at 60 FPS using GPU-accelerated Mapbox Vector Tiles (MVT) generated directly in PostGIS and served via Martin.

### 1.3 Scope
This document covers:
* The 4-tier distributed architectural pattern.
* Backend service specifications, Pydantic v2 contracts, and database engine configurations.
* Frontend Web GIS interactive workstation and Flutter mobile field survey architectures.
* The 5 sub-module work allocations, team ownership boundaries, and academic workload equity.
* The 6 Non-Negotiable Domain Rules (Single Source of Truth).
* Role-based access control, security headers, token lifecycles, and audit logging.
* Network planning sandbox workflows and atomic schema promotion pipelines.
* Offline field data synchronization, conflict detection, and reconciliation protocols.
* Docker Compose multi-container deployment architecture and container health checks.

### 1.4 Phase Boundaries
* **Sprint 1 (Architecture & Database Foundations):** Completed. PostGIS relational schema, spatial GiST indexing, seed datasets for Katubedda Grid Substation and Feeder 11kV-F04, and core domain models established.
* **Sprint 2 (Architecture Gate, Core Backend & Frontend Scaffolding):** Current Phase. Finalization of all 10 ORM models, 30+ Pydantic schemas, 14 API endpoints, 5 React sub-modules, and comprehensive test suites (65 Story Points total, exactly 13 SP per member).
* **Sprint 3 (Full-Stack Feature Integration & Mobile Offline Database):** Integration of Flutter `sqflite` offline sync client, full reactive UI state wiring, and live PostGIS containerization.
* **Sprint 4 (Advanced Network Analytics & Rule Engine Tuning):** Optimization of recursive CTE graph traversals, dynamic ADMD fleet calculators, and voltage drop simulation algorithms.
* **Sprint 5 (Vector Tile Pipeline & Field Deployment):** Martin vector tile streaming, MapLibre GL JS GPU rendering, production container orchestration, and CEB field pilot trials.

### 1.5 Architectural Constraints & SSOT Domain Rules
All components, services, database queries, and client applications must strictly satisfy the **6 Non-Negotiable Domain Rules** set forth in `agent.md`. Any pull request violating these rules will fail continuous integration and code review:

```
+----------------------------------------------------------------------------------------------------+
|                                 THE 6 NON-NEGOTIABLE DOMAIN RULES                                  |
+---+----------------------------------+-------------------------------------------------------------+
| 1 | Conductor Foreign Keys           | MUST be named start_pole_id and end_pole_id.                |
|   |                                  | Check constraint: (start_pole_id <> end_pole_id).           |
+---+----------------------------------+-------------------------------------------------------------+
| 2 | Customer Meter Connectivity      | Meters link ONLY to distribution transformers via           |
|   |                                  | transformer_id. Meters NEVER link directly to poles.        |
+---+----------------------------------+-------------------------------------------------------------+
| 3 | Database-Side Switch Pruning     | Open switches (current_state = 'OPEN') must immediately     |
|   |                                  | stop recursive graph traversal on the downstream pole.      |
+---+----------------------------------+-------------------------------------------------------------+
| 4 | Visited-Array Cycle Guard        | Recursive queries must assert NOT (end_pole_id =            |
|   |                                  | ANY(visited)) to prevent infinite loops in ring grids.      |
+---+----------------------------------+-------------------------------------------------------------+
| 5 | Dynamic ADMD Transformer Loading | NO static column current_load_kva on transformers! Apparent |
|   |                                  | load = SUM(contract_demand_kva * 0.4).                      |
+---+----------------------------------+-------------------------------------------------------------+
| 6 | Planning Sandbox Isolation       | All spatial assets must support is_draft: boolean. Live     |
|   |                                  | queries enforce is_draft = false; planning uses true.       |
+---+----------------------------------+-------------------------------------------------------------+
```

---

## 2. ARCHITECTURAL PATTERN

### 2.1 Four-Tier Geospatial Decoupled Architecture
GridX implements a **Four-Tier Decoupled Distributed Geospatial Architecture**. By isolating presentation, API gateway/security, domain computation, and spatial persistence into discrete tiers, the system guarantees high maintainability, independent horizontal scalability, and strict security isolation.

```mermaid
flowchart TB
    subgraph Presentation_Tier ["Tier 1: Presentation & Field Mobility Tier"]
        WEB["React 18 + Vite Web GIS Console\n(MapLibre GL JS + SVG Schematic Workstation)"]
        MOB["Flutter 3.x Mobile Survey Client\n(SQLite sqflite + Hardware GNSS RTK)"]
    end

    subgraph Gateway_Tier ["Tier 2: API Gateway & Security Ingress Tier"]
        NGX["Nginx Reverse Proxy & TLS 1.3 Terminator\n(Rate Limiting & Static Asset Caching)"]
        JWT_GUARD["OAuth2 / JWT Security Interceptor\n(RBAC Claim Verification Middleware)"]
    end

    subgraph Application_Tier ["Tier 3: Domain Application & Analytics Tier (FastAPI)"]
        AUTH_SVC["Auth & Identity Service\n(/api/v1/auth)"]
        GIS_SVC["Spatial Layer & BBox Engine\n(/api/v1/gis)"]
        ANALYTICS_SVC["Outage & Dynamic ADMD Engine\n(/api/v1/analytics)"]
        PLANNING_SVC["Simulation Sandbox Engine\n(/api/v1/planning)"]
        SYNC_SVC["Batch Sync & Conflict Arbiter\n(/api/v1/sync)"]
        RULE_SVC["Electrical Rule Governance Engine\n(/api/v1/rules)"]
    end

    subgraph Persistence_Tier ["Tier 4: Spatial Persistence, Caching & Storage Tier"]
        POSTGIS[("PostgreSQL 16.2 + PostGIS 3.4\nEPSG:4326 WGS84 + GiST R-Tree Indexes")]
        MARTIN["Martin Vector Tile Server\n(ST_AsMVT Binary Protocol Buffers)"]
        REDIS[("Redis 7.x In-Memory Cache\n(Session Blacklist & Active Rule Cache)")]
        MINIO["MinIO S3-Compatible Storage\n(Encrypted Field Survey Photographs)"]
    end

    WEB -->|HTTPS / WSS| NGX
    MOB -->|HTTPS Multipart Sync| NGX
    NGX --> JWT_GUARD
    JWT_GUARD --> AUTH_SVC
    JWT_GUARD --> GIS_SVC
    JWT_GUARD --> ANALYTICS_SVC
    JWT_GUARD --> PLANNING_SVC
    JWT_GUARD --> SYNC_SVC
    JWT_GUARD --> RULE_SVC

    GIS_SVC -->|ST_MakeEnvelope BBox SQL| POSTGIS
    GIS_SVC -.->|Proxy Tile Requests| MARTIN
    MARTIN -->|ST_AsMVT Vector Query| POSTGIS
    ANALYTICS_SVC -->|Recursive CTE + Switch Pruning| POSTGIS
    PLANNING_SVC -->|WHERE is_draft = TRUE| POSTGIS
    SYNC_SVC -->|Batch ACID Inserts| POSTGIS
    SYNC_SVC -->|Offload EXIF Photos| MINIO
    RULE_SVC -->|Rule Configurations| POSTGIS
    RULE_SVC -.->|Cache Hot Rules| REDIS
    AUTH_SVC -.->|Session Blacklist| REDIS
```

### 2.2 Why a Decoupled Architecture Instead of a Monolith?
Traditional monolithic utility GIS systems suffer from critical operational liabilities:
1. **Compute vs. Spatial I/O Contention:** Complex electrical graph traversals and bounding box spatial intersections place high I/O and CPU demands on the database kernel. Monolithic application servers handling spatial serialization in-memory quickly encounter thread starvation. Decoupling the spatial persistence layer (PostGIS + Martin) from the RESTful application layer (FastAPI) ensures that spatial tiling and graph recursion run on optimized database kernels while the API service remains responsive.
2. **Field Mobility Independence:** Survey linesmen in rural grid corridors submit large multipart payloads containing high-resolution photographs and batch GIS coordinates. By routing survey ingestion to a dedicated batch synchronization endpoint (`/sync/batch`), heavy network uploads do not degrade live operational map streaming.
3. **Statutory Planning Isolation:** Power systems engineers require a dedicated CAD-like planning environment where they can manipulate draft conductors and transformers without acquiring table locks on production operational schemas.

### 2.3 Scalability Principles & GPU Vector Tiles
* **Database-Pushed Graph Computation:** Rather than retrieving hundreds of thousands of network edges over HTTP into Python memory, topological tracing is executed inside PostgreSQL via recursive SQL CTEs, returning only the final de-energized subgraph.
* **GPU-Accelerated Mapbox Vector Tiles:** For client-side mapping, raw GeoJSON is replaced at scale by pre-computed binary vector tiles (MVT) generated via `ST_AsMVT` in PostGIS and streamed through Martin, allowing client GPUs to render 100,000+ electrical spans at 60 FPS.
* **Stateless API Ingress:** The FastAPI application layer stores no session state in memory. Authentication relies on self-contained cryptographic JWT tokens, enabling horizontal container auto-scaling behind Nginx.

### 2.4 Architectural Decision Records (ADRs)
* **ADR-001 (Spatial Coordinate System):** Standardize all internal database storage on **`EPSG:4326` (WGS84)** geographic coordinates. Real-time geodesic distance calculations (such as the $3.0\text{ m}$ survey conflict threshold) use PostGIS `geography` type casting (`ST_Distance(geom1::geography, geom2::geography)`).
* **ADR-002 (ADMD Diversity over Static Loading):** Eliminate static transformer load columns. Compute thermal utilization dynamically using the CEB statutory diversity factor ($0.4$).
* **ADR-003 (Recursive CTE Switch Pruning):** Embed switch state filtering (`current_state = 'OPEN'`) directly within the recursive CTE anchor/member anti-join rather than post-processing in application code.

---

## 3. TECHNOLOGY STACK

```
+-------------------------------------------------------------------------------------------------------+
|                                     GRIDX COMPLETE TECHNOLOGY STACK                                   |
+--------------------------+------------------------------+---------------------------------------------+
| Layer                    | Technology                   | Primary Function                            |
+--------------------------+------------------------------+---------------------------------------------+
| Web GIS Workstation      | React 18, TypeScript 5, Vite | Interactive electrical engineering cockpit  |
| UI Design System         | Tailwind CSS 3.4, Lucide     | Modern, clean engineering console styling   |
| Web Mapping Engine       | MapLibre GL JS / SVG Canvas  | Dual-mode schematic & geospatial rendering  |
| Mobile Survey Client     | Flutter 3.x, Dart            | Offline-first GNSS data collection client   |
| Mobile Local Database    | SQLite (via sqflite plugin)  | Offline caching and transactional queue     |
| Backend API Engine       | FastAPI (Python 3.10+)       | High-speed asynchronous REST API framework  |
| Runtime Validation       | Pydantic v2                  | DTO validation & OpenAPI 3.1 auto-generation|
| Object-Relational Mapper | SQLAlchemy 2.0               | Type-safe SQL query generation and mapping  |
| Spatial Database Engine  | PostgreSQL 16.2              | Enterprise ACID relational persistence      |
| Geospatial Extension     | PostGIS 3.4                  | Spatial functions, GiST indexing, ST_AsMVT  |
| Vector Tile Streaming    | Martin Vector Tile Server    | Rust-based GPU MVT tile generator           |
| Cache & Session Store    | Redis 7.x                    | Distributed caching, JWT revocation lists   |
| Photographic Storage     | MinIO S3 Object Storage      | Self-hosted, on-premise photographic storage|
| Web Server & Gateway     | Nginx 1.25                   | Reverse proxy, TLS 1.3 termination, CORS    |
| Container Orchestration  | Docker & Docker Compose v2   | Containerized reproducible infrastructure   |
+--------------------------+------------------------------+---------------------------------------------+
```

### 3.1 Frontend Web GIS Console
* **React 18 & TypeScript 5:** Strict static typing prevents runtime null pointer exceptions across complex spatial geometries.
* **Vite Build Tool:** Delivers sub-second Hot Module Replacement (HMR) and optimized Tree-Shaken production JavaScript bundles.
* **Tailwind CSS 3.4:** Provides a standardized design system optimized for high-density electrical engineering dashboards with accessible contrast ratios.

### 3.2 Mobile Field Survey Client
* **Flutter 3.x (Dart):** Cross-platform framework compiling to native ARM machine code on Android field ruggedized tablets.
* **SQLite (`sqflite`):** Provides a robust local ACID relational database enabling linesmen to record surveyed poles, conductor spans, and transformers in deep rural environments without internet.
* **Hardware GNSS & Camera Integration:** Direct hardware integration for RTK differential GPS positioning and automatic EXIF metadata stamping.

### 3.3 Backend API & Spatial Engine
* **FastAPI:** High-performance asynchronous framework built on Starlette and Uvicorn, delivering near-C throughput.
* **Pydantic v2:** Rust-backed validation core (`pydantic-core`) enforcing strict input contracts, field ranges, and automatic RFC 7807 problem detail generation.
* **SQLAlchemy 2.0:** Modern 2.0-style execution syntax (`select()`, `insert()`) with explicit session management and connection pooling.

### 3.4 Spatial Database & GIS Kernel
* **PostgreSQL 16.2 with PostGIS 3.4:** The industry gold standard for geospatial information systems. Supports R-tree Generalized Search Tree (GiST) indexing, geodesic geometry functions, and native GeoJSON generation.

---

## 4. LOGICAL COMPONENTS & COMMUNICATION

### 4.1 Logical Components
GridX is structured into seven logical architectural components:
1. **Identity & RBAC Authority:** Manages user authentication, Bcrypt password hashing, JWT generation, and role authorization policies.
2. **Web GIS Spatial Cockpit:** Streams bounding-box filtered GeoJSON network layers, manages multi-voltage toggles, and renders technical asset telemetry.
3. **Network Analytics & Outage Engine:** Coordinates downstream graph traversal, evaluates open switchgear boundaries, and computes dynamic ADMD load profiles.
4. **Planning & Simulation Sandbox:** Provides staging isolation for proposed grid assets, evaluates statutory clearances, and coordinates atomic plan promotions.
5. **Mobile Survey & Sync Gateway:** Ingests field survey batches, verifies photographic EXIF metadata, and computes spatial proximity conflicts.
6. **Electrical Governance Rule Engine:** Exposes runtime statutory rule thresholds (e.g., maximum conductor span, voltage drop limits) to engineering services.
7. **Spatial Vector Tile Dispatcher:** Generates and caches binary Mapbox Vector Tiles (MVT) for high-density geographic visualization.

### 4.2 High-Level Architecture Diagram

```mermaid
graph TD
    subgraph Clients ["Client Applications"]
        W1["React 18 Web GIS Console"]
        M1["Flutter Mobile Survey App"]
    end

    subgraph Edge ["Edge Ingress & Reverse Proxy"]
        N1["Nginx Ingress (Port 80/443)"]
    end

    subgraph Backend ["FastAPI Application Services (Port 8000)"]
        A1["/api/v1/auth (Identity & RBAC)"]
        G1["/api/v1/gis (Spatial Layers & Assets)"]
        O1["/api/v1/analytics (Outage & ADMD Engine)"]
        P1["/api/v1/planning (Simulation Sandbox)"]
        S1["/api/v1/sync (Mobile Sync Gateway)"]
        R1["/api/v1/rules (Electrical Rules Engine)"]
    end

    subgraph SpatialTiler ["Tile Generation Engine"]
        T1["Martin Tile Server (Port 3000)"]
    end

    subgraph Storage ["Persistence & Data Tier"]
        DB[("PostgreSQL 16 + PostGIS 3.4\nEPSG:4326 PostGIS Tables")]
        RD[("Redis 7.x Cache")]
        OBJ[("MinIO Object Storage")]
    end

    W1 -->|HTTPS| N1
    M1 -->|HTTPS Multipart| N1
    N1 -->|Reverse Proxy| Backend
    N1 -->|Tile Proxy| T1
    T1 -->|SQL ST_AsMVT| DB
    Backend -->|SQLAlchemy 2.0| DB
    Backend -->|Key-Value Ops| RD
    Backend -->|S3 API| OBJ
```

### 4.3 Intersystem Communication Protocols
* **Client-to-Gateway:** HTTPS with TLS 1.3 encryption. JSON payloads conforming to OpenAPI 3.1.
* **Mobile-to-Gateway:** HTTPS multipart/form-data for batch sync bundles containing JSON metadata and binary JPEG/PNG assets.
* **Backend-to-PostGIS:** Asynchronous PostgreSQL wire protocol (TCP port 5432) using connection pooling (`pool_size=20, max_overflow=10`).
* **Backend-to-Redis:** Redis binary protocol (TCP port 6379) with keepalive connections.
* **Tile Client-to-Martin:** HTTP/2 streaming binary Protocol Buffers (`application/x-protobuf`).

### 4.4 Public vs. Private Interfaces
* **Public Endpoints (No Bearer Token):**
  * `GET /health` (Container health probe)
  * `GET /api/v1/status` (API operational routing status)
  * `POST /api/v1/auth/login` (User credential verification)
* **Protected Endpoints (Require Bearer Token & RBAC Role):**
  * All `/api/v1/gis/*`, `/api/v1/analytics/*`, `/api/v1/planning/*`, `/api/v1/sync/*`, `/api/v1/rules/*`, and `/api/v1/auth/users/*` endpoints.

---

## 5. FRONTEND WEB & MOBILE ARCHITECTURE

### 5.1 Web GIS Engineering Console Architecture
The Web GIS Engineering Console (`frontend-web`) is organized around a modular, domain-driven structure:
* `src/components/layout/`: Global navigation header, user status drawer, and sub-module tab switcher.
* `src/components/modules/`: Five dedicated feature modules corresponding to the team work distribution:
  * `gis/`: Spatial viewport canvas, multi-voltage layer toggle, and asset inspection slide-over drawer.
  * `analytics/`: Outage root-cause selector, hazard polygon renderer, and dynamic ADMD transformer loading dials.
  * `planning/`: Sandbox canvas, proposed element drafting palette, statutory clearance validator, and promotion modal.
  * `admin/`: User administration table, role assignment drawer, and electrical rule threshold sliders.
  * `survey/`: Mobile survey upload monitor, queue status cards, and spatial conflict side-by-side resolution modal.
* `src/context/`: Centralized React Contexts (`AuthContext`, `PlanningContext`, `GisLayerContext`).
* `src/types/`: Authoritative TypeScript domain type definitions matching backend Pydantic schemas.

### 5.2 Mobile Field Survey Architecture
The Flutter mobile application (`mobile-survey`) is structured for offline autonomy:
* **Presentation Layer:** Field surveyor UI widgets, GPS accuracy indicators, compass headings, and camera preview screens.
* **Domain Layer:** Survey validation logic, statutory clearance boundary checks, and offline data transformations.
* **Data Access Layer:** SQLite database helper (`sqflite`), persistent batch queue tables, and background network connectivity monitors.
* **Hardware Services:** Geolocation service listening to Android location providers (`ACCESS_FINE_LOCATION`) and EXIF tag extraction services.

### 5.3 Design System & Theme
The GridX UI adheres to an enterprise engineering aesthetic optimized for low cognitive fatigue:
* **Primary Palette:** Deep Slate Navy (`#0F172A`), Slate Panel (`#1E293B`), Neutral Borders (`#334155`).
* **Electrical Voltage Hierarchy Colors:**
  * **33 kV Primary Sub-transmission:** Crimson Red (`#DC2626`).
  * **11 kV Distribution Feeder:** Amber Orange (`#D97706`).
  * **400 V Low-Voltage Network:** Bright Teal (`#0D9488`).
* **Status Badges:**
  * Normal / Healthy: Emerald Green (`#059669`).
  * Warning / Headroom Alert: Amber Gold (`#D97706`).
  * Critical / Overloaded: Crimson (`#DC2626`).
  * Planning Draft / Sandbox: Deep Violet (`#7C3AED`).

### 5.4 Dynamic Layer Management
The Web GIS console provides granular layer toggling, dynamically filtering visible vector features on the schematic canvas while recalculating live element tallies (Poles, Feeders, Conductors, Transformers, Meters).

---

## 6. MODULE STRUCTURE & OWNERSHIP FOR ALL 5 MEMBERS

### 6.1 Module Distribution Overview
The GridX project is distributed across 5 specialized sub-modules. Each member holds **13 Story Points (SP)** in Sprint 2, ensuring **academic workload equity (Total: 65 SP)**:

```
Total Sprint 2 Capacity: 65 Story Points (SP)
├── Sasmi     (244003J) - Module 1: Simulation Engine & Planning Sandbox (13 SP)
├── Gimhana   (244070J) - Module 2: Mobile Survey & Offline Sync Engine (13 SP)
├── Kavindu   (244088V) - Module 3: Network Analytics & Outage Traversal Engine (13 SP)
├── Hasindu   (244013N) - Module 4: Administrative Governance, RBAC & Rules Engine (13 SP)
└── Wathsalya (244180V) - Module 5: Web GIS Mapping & Spatial Engine (13 SP)
```

```mermaid
classDiagram
    direction TB
    class Module1_Sasmi {
        +PlanningSandbox.tsx
        +PlanningPromotionModal.tsx
        +GET /planning/drafts
        +POST /planning/drafts
        +POST /planning/drafts/{id}/promote
        +Rule 6: is_draft isolation
    }
    class Module2_Gimhana {
        +FieldSurveyHub.tsx
        +SpatialConflictModal.tsx
        +POST /sync/batch
        +GET /sync/conflicts
        +PUT /sync/conflicts/{id}/resolve
        +Geodesic 3.0m offset check
    }
    class Module3_Kavindu {
        +OutageAnalyticsConsole.tsx
        +TransformerHeadroomModal.tsx
        +POST /analytics/outage-trace
        +GET /analytics/transformers/overload
        +Rule 3: Switch Pruning
        +Rule 4: Cycle Guard
        +Rule 5: Dynamic ADMD 0.4
    }
    class Module4_Hasindu {
        +AdminGovernancePortal.tsx
        +ElectricalRuleModal.tsx
        +POST /auth/login
        +GET /auth/users
        +GET/PUT /rules
        +RBAC Enforcement
    }
    class Module5_Wathsalya {
        +GisCockpit.tsx
        +AssetInspectionDrawer.tsx
        +GET /gis/layers
        +GET /gis/assets/{id}
        +Rule 1: start_pole / end_pole
        +Rule 2: Meter-Transformer FK
        +PostGIS GiST Indexing
    }
```

### 6.2 Module 1: Sasmi (`244003J`) — Simulation Engine & Planning Sandbox
* **Scope:** Non-destructive planning sandbox mode, CAD drafting tool palette for candidate poles/conductors, statutory clearance checks (max span $\le 45\text{ m}$, voltage drop $< 6\%$), network change diffs, and atomic live promotion workflow.
* **Figma Reference:** `Figure 6.1: Planning Sandbox Canvas`
* **Assigned Sprint 2 User Stories (13 SP):**
  * `FE-M1-1` (5 SP): Planning Sandbox Canvas & Visual Quarantining (`is_draft = true`).
  * `FE-M1-2` (5 SP): Proposed Asset Placement Form & Statutory Rule Checks.
  * `FE-M1-3` (3 SP): Proposed Network Diff & Sandbox Plan Promotion Workflow.
* **Primary Source Files:**
  * Frontend: `frontend-web/src/components/modules/planning/PlanningSandbox.tsx`, `PlanningPromotionModal.tsx`.
  * Backend: `backend/app/api/v1/planning.py`, `backend/app/schemas/planning.py`.

### 6.3 Module 2: Gimhana (`244070J`) — Mobile Survey & Offline Sync Engine
* **Scope:** Mobile survey batch upload monitoring, offline device queue synchronization, hardware GPS EXIF metadata verification, and spatial proximity discrepancy resolution ($> 3.0\text{ m}$).
* **Figma Reference:** `Figure 6.2: Field Survey Hub & Spatial Conflict Modal`
* **Assigned Sprint 2 User Stories (13 SP):**
  * `FE-M2-1` (5 SP): Mobile Field Survey Upload Monitor & Sync Status Dashboard.
  * `FE-M2-2` (5 SP): Spatial Proximity Discrepancy & Conflict Resolution Modal.
  * `FE-M2-3` (3 SP): Offline Queue Status & Manual Bulk Reconciliation Trigger.
* **Primary Source Files:**
  * Frontend: `frontend-web/src/components/modules/survey/FieldSurveyHub.tsx`, `SpatialConflictModal.tsx`.
  * Backend: `backend/app/api/v1/sync.py`, `backend/app/schemas/sync.py`.

### 6.4 Module 3: Kavindu (`244088V`) — Network Analytics, Outage Traversal & Dynamic ADMD
* **Scope:** Downstream power outage tracing from tripped protective switchgear, database-kernel recursive graph traversal, open-switch pruning, visited-array cycle guard, de-energized customer counts, and dynamic CEB ADMD transformer loading.
* **Figma References:** `Figure 6.3: Outage Analysis Console` & `Figure 6.4: Transformer Headroom Dashboard`
* **Assigned Sprint 2 User Stories (13 SP):**
  * `FE-M3-1` (5 SP): Outage Root-Cause Selector & Breaker Trip Simulation.
  * `FE-M3-2` (5 SP): Real-Time Dynamic ADMD Transformer Loading Gauges.
  * `FE-M3-3` (3 SP): De-Energized Customer Count & High-Priority Facility Alarms.
* **Primary Source Files:**
  * Frontend: `frontend-web/src/components/modules/analytics/OutageAnalyticsConsole.tsx`, `TransformerHeadroomModal.tsx`.
  * Backend: `backend/app/api/v1/analytics.py`, `backend/app/schemas/analytics.py`.

### 6.5 Module 4: Hasindu (`244013N`) — Administrative Governance, RBAC & Rules Engine
* **Scope:** User authentication, password encryption (Bcrypt), JWT generation, role-based navigation and middleware enforcement (`SUPER_ADMIN`, `AREA_ENGINEER`, `FIELD_SURVEYOR`), dynamic electrical rule parameter sliders, and tamper-evident audit logging.
* **Figma Reference:** `Figure 6.5: Administrative Governance Portal & Rule Configuration Drawer`
* **Assigned Sprint 2 User Stories (13 SP):**
  * `FE-M4-1` (5 SP): User Authentication Screen & Session State Management.
  * `FE-M4-2` (3 SP): Role-Based UI Access Control.
  * `FE-M4-3` (5 SP): Electrical Governance Rule Management Portal.
* **Primary Source Files:**
  * Frontend: `frontend-web/src/components/modules/admin/AdminGovernancePortal.tsx`, `ElectricalRuleModal.tsx`.
  * Backend: `backend/app/api/v1/auth.py`, `backend/app/api/v1/rules.py`, `backend/app/schemas/auth.py`, `backend/app/schemas/rules.py`.

### 6.6 Module 5: Wathsalya (`244180V`) — Web GIS Mapping & Spatial Engine
* **Scope:** Interactive Web GIS schematic viewport, dynamic voltage layer filtering (33kV, 11kV, 400V), viewport bounding-box synchronization, and technical asset inspection.
* **Figma Reference:** `Figure 6.6: Web GIS Mapping Console`
* **Assigned Sprint 2 User Stories (13 SP):**
  * `FE-M5-1` (5 SP): Web GIS Interactive Electrical Schematic Canvas.
  * `FE-M5-2` (3 SP): Multi-Voltage Layer Filtering.
  * `FE-M5-3` (5 SP): Detailed Asset Inspection Drawer.
* **Primary Source Files:**
  * Frontend: `frontend-web/src/components/modules/gis/GisCockpit.tsx`, `AssetInspectionDrawer.tsx`.
  * Backend: `backend/app/api/v1/gis.py`, `backend/app/schemas/gis.py`.

---

## 7. TENANCY & ROLE-BASED ACCESS CONTROL (RBAC)

### 7.1 Multi-Tenant / Multi-Area Utility Model
GridX models power distribution organizations hierarchically:
* **Utility Authority:** Ceylon Electricity Board (CEB) or Lanka Electricity Company (LECO).
* **Distribution Province:** (e.g., Western Province South - WPS II).
* **Operational Area:** (e.g., Moratuwa Area Electrical Engineer's Division).
* **Grid Substation:** (e.g., Katubedda Grid Substation 33/11 kV).
* **Feeder Corridor:** (e.g., Feeder 11kV-F04).

All operational queries default to the authenticated engineer's assigned Area division, enforcing multi-area logical partitioning.

### 7.2 Role-Based Access Control (RBAC) Matrix
The system defines three standard roles:
1. `SUPER_ADMIN`: Chief Electrical Engineers, System Architects, and Executive Utility IT Administrators.
2. `AREA_ENGINEER`: Operational Distribution Engineers, Maintenance Technicians, and Planning Officers.
3. `FIELD_SURVEYOR`: Linesmen, Field Technicians, and GPS Survey Crews.

```
+------------------------------------+----------------+----------------+-----------------+---------------+
| Resource Namespace / Action        | HTTP Method    | FIELD_SURVEYOR | AREA_ENGINEER   | SUPER_ADMIN   |
+------------------------------------+----------------+----------------+-----------------+---------------+
| /api/v1/auth/login                 | POST           | Permitted      | Permitted       | Permitted     |
| /api/v1/auth/me                    | GET            | Permitted      | Permitted       | Permitted     |
| /api/v1/auth/users/**              | GET, POST, PUT | Denied (403)   | Denied (403)    | Permitted     |
| /api/v1/gis/layers                 | GET            | Permitted      | Permitted       | Permitted     |
| /api/v1/gis/assets/**              | GET            | Permitted      | Permitted       | Permitted     |
| /api/v1/analytics/outage-trace     | POST           | Denied (403)   | Permitted       | Permitted     |
| /api/v1/analytics/transformers/**  | GET            | Permitted      | Permitted       | Permitted     |
| /api/v1/planning/drafts            | GET, POST      | Denied (403)   | Permitted       | Permitted     |
| /api/v1/planning/drafts/*/promote  | POST           | Denied (403)   | Denied (403)    | Permitted     |
| /api/v1/sync/batch                 | POST           | Permitted      | Denied (403)    | Permitted     |
| /api/v1/sync/conflicts             | GET, PUT       | Denied (403)   | Permitted       | Permitted     |
| /api/v1/rules/**                   | GET            | Permitted      | Permitted       | Permitted     |
| /api/v1/rules/**                   | POST, PUT      | Denied (403)   | Denied (403)    | Permitted     |
+------------------------------------+----------------+----------------+-----------------+---------------+
```

---

## 8. AUTHENTICATION & AUTHORIZATION

### 8.1 JWT Authentication Architecture
Authentication is implemented via cryptographic JSON Web Tokens (JWT) adhering to RFC 7519:
* **Token Structure:** Standard three-part token (`header.payload.signature`).
* **Signature Algorithm:** HMAC-SHA256 (`HS256`) using an enterprise-grade `SECRET_KEY`.
* **Payload Claims:**
  * `sub`: User UUID (`user_id`).
  * `username`: System username.
  * `role`: User RBAC designation (`SUPER_ADMIN`, `AREA_ENGINEER`, `FIELD_SURVEYOR`).
  * `exp`: Expiration UNIX timestamp (Default: 24 Hours / 1440 minutes).
  * `iat`: Issuance UNIX timestamp.

### 8.2 Token Lifecycle & Verification Pipeline
1. Client submits credentials to `POST /api/v1/auth/login`.
2. Backend verifies email and password against Bcrypt hash ($2b$12).
3. If valid, backend generates signed JWT and returns `LoginResponse`.
4. Client stores JWT in memory / secure storage and sends `Authorization: Bearer <token>` on all requests.
5. Ingress middleware intercepts incoming requests, decodes signature, checks expiry, and extracts role claims.
6. If the endpoint requires `SUPER_ADMIN` and user has `FIELD_SURVEYOR`, an RFC 7807 `403 Forbidden` response is returned immediately.

---

## 9. PLANNING SANDBOX & ELECTRICAL RULES ENGINE

### 9.1 Dual-Plane Data Isolation Protocol (Rule 6 SSOT)
To safeguard live distribution network operations, GridX implements **Dual-Plane Data Quarantining**:
* All spatial tables (`substations`, `feeders`, `poles`, `conductors`, `switches`, `transformers`, `meters`) contain the column `is_draft: boolean NOT NULL DEFAULT FALSE`.
* **Operational Live Queries:** Enforce `WHERE is_draft = FALSE`. Live dispatch consoles and SCADA integration feeds only see verified physical assets.
* **Planning Simulation Queries:** Enforce `WHERE is_draft = TRUE AND project_id = :project_id`. Engineers can draft proposed extensions without impacting live operators.

### 9.2 Statutory Electrical Rules Engine
All proposed network designs are verified against active statutory rules stored in `electrical_rules`:
* `R-MAX-SPAN-45M`: Maximum allowed conductor span between consecutive support poles ($\le 45.0\text{ meters}$).
* `R-MAX-VDROP-6PCT`: Maximum permissible end-of-line voltage drop ($< 6.0\%$).
* `R-MIN-CLEARANCE-ROADS`: Minimum ground clearance over public roadways ($\ge 5.8\text{ meters}$).
* `R-MAX-TX-UTILIZATION`: Maximum transformer continuous loading before triggering mandatory re-feed ($\le 100\%$).

### 9.3 Atomic Plan Promotion Pipeline
When a Chief Electrical Engineer approves a proposed network expansion, the system executes an atomic PostgreSQL transaction:
```sql
BEGIN;
-- Flip draft status to live for all staged assets
UPDATE poles SET is_draft = FALSE WHERE project_id = :project_id AND is_draft = TRUE;
UPDATE conductors SET is_draft = FALSE WHERE project_id = :project_id AND is_draft = TRUE;
UPDATE transformers SET is_draft = FALSE WHERE project_id = :project_id AND is_draft = TRUE;
UPDATE meters SET is_draft = FALSE WHERE project_id = :project_id AND is_draft = TRUE;

-- Record immutable audit log
INSERT INTO audit_logs (id, user_id, action, entity_type, entity_id, details, created_at)
VALUES (
    uuid_generate_v4(),
    :admin_user_id,
    'PROMOTE_PLAN',
    'PLANNING_PROJECT',
    :project_id,
    json_build_object('project_id', :project_id, 'approved_at', CURRENT_TIMESTAMP),
    CURRENT_TIMESTAMP
);
COMMIT;
```
If any database constraint or statutory check fails, the entire transaction rolls back cleanly, leaving production data completely untouched.

---

## 10. SPATIAL SYNC PROTOCOL

### 10.1 Offline SQLite Persistence
Field surveyors capture network modifications offline using a local SQLite schema mirroring the PostGIS production schema. Every staged record holds a sync status: `STAGED_OFFLINE`, `UPLOADING`, or `SYNC_CONFLICT`.

### 10.2 Geodesic Proximity Conflict Arbitration ($> 3.0\text{ m}$)
When field survey batches are uploaded to `POST /api/v1/sync/batch`:
1. If the asset exists in the GIS database, PostGIS computes the geodesic surface distance between the legacy coordinate and the newly surveyed RTK GNSS fix:
   $$\text{Offset Distance (meters)} = \text{ST\_Distance}(\text{legacy\_geom}::\text{geography}, \text{field\_geom}::\text{geography})$$
2. If $\text{Offset Distance} > 3.0\text{ meters}$, the system halts automatic overwrite, marks the survey record as `PENDING_RESOLUTION`, and registers a `SpatialConflict` entry.
3. An Area Electrical Engineer reviews the discrepancy side-by-side on the Web UI, comparing the photographic evidence and RTK dilution of precision (HDOP) before deciding whether to accept field coordinates or keep legacy coordinates.

### 10.3 Photographic EXIF Audit
The sync gateway inspects embedded EXIF tags on uploaded survey images:
* **EXIF Geolocation:** Asserts that photo GPS coordinates match the surveyed pole coordinates within $15.0\text{ m}$.
* **EXIF Timestamp:** Asserts that photo capture time falls within the active survey shift window ($\pm 4\text{ hours}$).

---

## 11. SECURITY ARCHITECTURE

### 11.1 Transport Layer Security & Perimeter Ingress
* **TLS 1.3:** Enforced on all external ingress endpoints via Nginx with strict cipher suites (`TLS_AES_256_GCM_SHA384`, `TLS_CHACHA20_POLY1305_SHA256`).
* **HTTP Security Headers:**
  * `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  * `X-Content-Type-Options: nosniff`
  * `X-Frame-Options: DENY`
  * `Content-Security-Policy: default-src 'self'`
* **Rate Limiting:** Enforced via Nginx `limit_req_zone` (100 req/min for general API traffic; 10 req/min for authentication).

### 11.2 Spatial SQL Injection Prevention
All spatial operations use parameterized SQL queries through SQLAlchemy 2.0 ORM or strict Pydantic DTO validation. User-supplied coordinate inputs for bounding box queries are validated via regex and range checks before evaluation in `ST_MakeEnvelope()`.

### 11.3 Immutable Audit Logging
All security-sensitive operations (user provisioning, rule modification, plan promotion, conflict resolution) generate append-only records in `audit_logs`:
* Record ID (UUID)
* Operator User ID
* Action (`PROMOTE_PLAN`, `UPDATE_RULE`, `RESOLVE_CONFLICT`)
* Affected Entity Type & Entity UUID
* JSONB Details Snapshot
* Timestamp with Time Zone

---

## 12. DEPLOYMENT & DOCKER ARCHITECTURE

### 12.1 Containerized Microservices Topology
The entire GridX infrastructure is packaged into discrete, portable Docker containers coordinated via Docker Compose:

```mermaid
graph TD
    subgraph Host ["GridX Production Host (Ubuntu 22.04 LTS)"]
        NGX_C["Nginx Container (Port 80/443)"]
        API_C["FastAPI Container (Port 8000)"]
        TILER_C["Martin Vector Tile Container (Port 3000)"]
        DB_C["PostgreSQL 16 + PostGIS 3.4 Container (Port 5432)"]
        REDIS_C["Redis 7.x Container (Port 6379)"]
        MINIO_C["MinIO S3 Container (Port 9000/9001)"]
    end

    Internet((Internet / Utility WAN)) -->|Port 80/443| NGX_C
    NGX_C -->|HTTP| API_C
    NGX_C -->|HTTP| TILER_C
    API_C -->|TCP 5432| DB_C
    API_C -->|TCP 6379| REDIS_C
    API_C -->|HTTP 9000| MINIO_C
    TILER_C -->|TCP 5432| DB_C
```

### 12.2 Production Docker Compose Specification
```yaml
version: '3.8'

services:
  db:
    image: postgis/postgis:16-3.4
    container_name: gridx_postgis
    environment:
      POSTGRES_DB: gridx
      POSTGRES_USER: gridx_user
      POSTGRES_PASSWORD: gridx_secure_password
    volumes:
      - postgis_data:/var/lib/postgresql/data
      - ./database/init:/docker-entrypoint-initdb.d
    ports:
      - "5432:5432"
    restart: unless-stopped
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U gridx_user -d gridx"]
      interval: 10s
      timeout: 5s
      retries: 5

  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: gridx_backend
    environment:
      DATABASE_URL: postgresql+asyncpg://gridx_user:gridx_secure_password@db:5432/gridx
      SECRET_KEY: enterprise_secret_key_gridx_ceb_2026
      REDIS_URL: redis://redis:6379/0
      MINIO_ENDPOINT: minio:9000
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "8000:8000"
    restart: unless-stopped

  martin:
    image: maplibre/martin:v0.13.0
    container_name: gridx_martin
    environment:
      DATABASE_URL: postgresql://gridx_user:gridx_secure_password@db:5432/gridx
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "3000:3000"
    restart: unless-stopped

  nginx:
    image: nginx:1.25-alpine
    container_name: gridx_nginx
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./frontend-web/dist:/usr/share/nginx/html:ro
    depends_on:
      - backend
      - martin
    restart: unless-stopped

volumes:
  postgis_data:
```

### 12.3 Container Health Checks & Auto-Recovery
* All database and API containers implement active health checks (`pg_isready`, `GET /health`).
* Service dependencies use `condition: service_healthy` to guarantee that API services do not boot until database spatial extensions and tables are initialized.
* Production containers use `restart: unless-stopped` to guarantee high availability across host reboots.

---

> **End of Document: GRIDX-TAD-001 (Version 2.0)**  
> *Authoritative technical baseline certified for IN2901 Level 2 Sprint 2 development.*
