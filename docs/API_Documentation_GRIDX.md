# GRIDX ELECTRICAL DISTRIBUTION NETWORK MANAGEMENT SYSTEM
# COMPREHENSIVE API DESIGN AND INTEGRATION DOCUMENT

> **Document ID:** `GRIDX-API-001`  
> **Version:** `2.0 — Comprehensive API Specification`  
> **Date:** November 2026  
> **Organization:** GridX Engineering Team (Nightowls — Group 36)  
> **Academic Context:** IN2901 Software Development Project — Level 2, Faculty of Information Technology, University of Moratuwa  
> **Backend Framework:** FastAPI (Python 3.10+) with Pydantic v2  
> **API Architectural Style:** RESTful / JSON / GeoJSON / RFC 7807 Problem Details  
> **Standard:** OpenAPI Specification 3.1  
> **Base Development URL:** `http://localhost:8000/api/v1`  
> **Production URL:** `https://gridx.ceb.lk/api/v1`  
> **Documentation URL:** `http://localhost:8000/docs` (Swagger UI) | `/redoc` (ReDoc)  
> **Document Status:** Authoritative API Contract — Approved for Sprint Execution  

---

## 1. INTRODUCTION & API OBJECTIVES

### 1.1 Purpose
This Comprehensive API Design and Integration Document defines the Application Programming Interfaces (APIs), communication contracts, payload structures, authentication headers, error codes, and role permissions for the **GridX Smart Electrical Distribution Network Mapping & Spatial Engine**.

The API layer acts as the centralized business logic and geospatial processing engine between the persistent PostGIS database and client applications (React 18 Web GIS Console and Flutter Mobile Field Survey Client). Direct access to the database from client presentation tiers is prohibited.

### 1.2 API Objectives
The GridX API architecture is designed to:
1. **Centralize Domain Engineering Calculations:** Centralize electrical rules, dynamic ADMD formulas, and graph traversals on the server.
2. **Enforce Role-Based Governance:** Verify user roles (`SUPER_ADMIN`, `AREA_ENGINEER`, `FIELD_SURVEYOR`) on every sensitive endpoint.
3. **Stream Optimized GeoJSON:** Stream bounding-box filtered GeoJSON `FeatureCollection` structures for high-performance map rendering.
4. **Execute Database-Side Switch Pruning:** Terminate downstream power flow traces dynamically at open switches (`current_state = 'OPEN'`).
5. **Prevent Traversal Graph Cycles:** Safeguard graph traversal from circular network loops through array cycle guards.
6. **Provide Atomic Plan Promotion:** Coordinate ACID merge transactions when promoting planning sandboxes (`is_draft = true` $\to$ `false`).
7. **Detect Field Survey Conflicts:** Automatically flag spatial discrepancies exceeding $3.0\text{ meters}$ between field RTK GNSS fixes and legacy GIS coordinates.
8. **Provide RFC 7807 Error Details:** Return consistent, structured problem envelopes across all $4xx$ and $5xx$ errors.

### 1.3 Scope & Base URLs
* **Local Development Base URL:** `http://localhost:8000/api/v1`
* **Production Deployment Base URL:** `https://gridx.ceb.lk/api/v1`
* **Interactive OpenAPI Docs:** `http://localhost:8000/docs`
* **Raw OpenAPI JSON Spec:** `http://localhost:8000/api/v1/openapi.json`

---

## 2. GLOBAL API CONVENTIONS & STANDARDS

### 2.1 RESTful Resource Design
Resource identifiers are modeled as lowercase plural nouns. Nested sub-resources reflect topological ownership (e.g., `/planning/drafts/{id}/promote`, `/sync/conflicts/{id}/resolve`).

### 2.2 Standard HTTP Verbs
* `GET`: Safe, idempotent retrieval of resource representations.
* `POST`: Creation of subordinate resources, simulation requests, or batch ingestions.
* `PUT`: Complete idempotent replacement of an existing resource state.
* `DELETE`: Removal or logical deactivation of a resource.

### 2.3 Universal HTTP Status Codes
* `200 OK`: Request succeeded.
* `201 Created`: Resource successfully created.
* `400 Bad Request`: Syntax error or invalid query parameter.
* `401 Unauthorized`: Missing, expired, or invalid JWT Bearer token.
* `403 Forbidden`: Authenticated user lacks required RBAC role.
* `404 Not Found`: Target entity identifier does not exist.
* `422 Unprocessable Entity`: Schema validation or statutory electrical rule violation.
* `500 Internal Server Error`: Unhandled server exception logged with stack trace.

---

## 3. AUTHENTICATION & RBAC PERMISSIONS

### 3.1 JWT Bearer Token Header
All protected API endpoints require an HTTP `Authorization` header containing a valid JSON Web Token:
```http
Authorization: Bearer <signed-jwt-token>
```
* **Algorithm:** HMAC-SHA256 (`HS256`)
* **Expiration (TTL):** 1,440 minutes (24 hours)

### 3.2 Role-Based Access Control (RBAC) Matrix

| Endpoint Route | Method | `FIELD_SURVEYOR` | `AREA_ENGINEER` | `SUPER_ADMIN` |
| :--- | :---: | :---: | :---: | :---: |
| `/auth/login` | POST | Permitted | Permitted | Permitted |
| `/auth/me` | GET | Permitted | Permitted | Permitted |
| `/auth/users/**` | GET, POST, PUT | Denied (403) | Denied (403) | Permitted |
| `/gis/layers` | GET | Permitted | Permitted | Permitted |
| `/gis/assets/**` | GET | Permitted | Permitted | Permitted |
| `/analytics/outage-trace` | POST | Denied (403) | Permitted | Permitted |
| `/analytics/transformers/**` | GET | Permitted | Permitted | Permitted |
| `/planning/drafts` | GET, POST | Denied (403) | Permitted | Permitted |
| `/planning/drafts/*/promote` | POST | Denied (403) | Denied (403) | Permitted |
| `/sync/batch` | POST | Permitted | Denied (403) | Permitted |
| `/sync/conflicts` | GET | Denied (403) | Permitted | Permitted |
| `/sync/conflicts/**` | PUT, POST | Denied (403) | Permitted | Permitted |
| `/sync/queue` | GET | Permitted | Permitted | Permitted |
| `/rules` | GET | Permitted | Permitted | Permitted |
| `/rules/**` | POST, PUT | Denied (403) | Denied (403) | Permitted |
| `/status` | GET | Permitted | Permitted | Permitted |

---

## 4. REQUEST/RESPONSE ENVELOPES & ERROR HANDLING

### 4.1 Standard Success Envelope
For mutation and diagnostic requests, responses adhere to the standard envelope:
```json
{
  "success": true,
  "data": { ... },
  "message": "Operation completed successfully.",
  "timestamp": "2026-11-09T18:00:00.000Z"
}
```

### 4.2 RFC 7807 Standard Error Envelope
When a request fails, the API returns a structured Problem Details envelope:
```json
{
  "success": false,
  "error_code": "STATUTORY_RULE_VIOLATION",
  "message": "Proposed conductor span distance (48.5m) exceeds statutory limit (45.0m).",
  "details": [
    {
      "code": "R-MAX-SPAN-45M",
      "message": "Conductor span between P-104 and P-105 exceeds maximum span threshold of 45.0m.",
      "field": "staged_elements[1].properties.length_meters"
    }
  ],
  "timestamp": "2026-11-09T18:00:00.000Z"
}
```

### 4.3 Error Code Catalogue
* `AUTH_INVALID_CREDENTIALS` (401): Email or password incorrect.
* `AUTH_TOKEN_EXPIRED` (401): Provided JWT token has passed expiration.
* `RBAC_PERMISSION_DENIED` (403): User lacks requisite role clearance.
* `ENTITY_NOT_FOUND` (404): Requested UUID not found in database.
* `STATUTORY_RULE_VIOLATION` (422): Plan violates engineering clearance constraints.
* `SPATIAL_PROXIMITY_CONFLICT` (422): Field coordinate offset exceeds $3.0\text{ m}$.
* `GRAPH_CYCLE_DETECTED` (422): Network topology forms an illegal closed loop.
* `INTERNAL_ENGINE_ERROR` (500): Unexpected database or runtime fault.

---

## 5. AUTHENTICATION ENDPOINTS (Module 4: Hasindu)

### 5.1 User Authentication (`POST /auth/login`)
* **Description:** Verifies user credentials and returns signed JWT token with RBAC role.
* **Authentication:** Public (No Bearer token required).
* **Request Body:**
```json
{
  "email": "admin@gridx.ceb.lk",
  "password": "password123"
}
```
* **Response `200 OK` (`LoginResponse`):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "role": "SUPER_ADMIN",
  "username": "hasindu_admin",
  "user_id": "u0000000-0000-0000-0000-000000000001",
  "expires_at": "2026-11-10T18:00:00.000Z"
}
```

### 5.2 Current User Profile (`GET /auth/me`)
* **Description:** Returns profile and active role of authenticated user.
* **Authentication:** Required (`FIELD_SURVEYOR`, `AREA_ENGINEER`, `SUPER_ADMIN`).
* **Response `200 OK`:**
```json
{
  "id": "u0000000-0000-0000-0000-000000000001",
  "username": "hasindu_admin",
  "email": "admin@gridx.ceb.lk",
  "role": "SUPER_ADMIN",
  "is_active": true
}
```

### 5.3 List System Users (`GET /auth/users`)
* **Description:** Retrieves registered utility users across all engineering divisions.
* **Authentication:** Required (`SUPER_ADMIN`).
* **Response `200 OK`:**
```json
[
  {
    "id": "u0000000-0000-0000-0000-000000000001",
    "username": "hasindu_admin",
    "email": "admin@gridx.ceb.lk",
    "role": "SUPER_ADMIN",
    "is_active": true
  },
  {
    "id": "u0000000-0000-0000-0000-000000000002",
    "username": "kavindu_engineer",
    "email": "kavindu@gridx.ceb.lk",
    "role": "AREA_ENGINEER",
    "is_active": true
  }
]
```

### 5.4 Provision User (`POST /auth/users`)
* **Description:** Creates a new authorized utility personnel account.
* **Authentication:** Required (`SUPER_ADMIN`).
* **Request Body:**
```json
{
  "username": "gimhana_field",
  "email": "gimhana@gridx.ceb.lk",
  "password": "SecurePassword#2026",
  "role": "FIELD_SURVEYOR"
}
```
* **Response `201 Created`:**
```json
{
  "id": "u0000000-0000-0000-0000-000000000005",
  "username": "gimhana_field",
  "email": "gimhana@gridx.ceb.lk",
  "role": "FIELD_SURVEYOR",
  "is_active": true
}
```

---

## 6. ELECTRICAL RULE ENGINE ENDPOINTS (Module 4: Hasindu)

### 6.1 List Active Rules (`GET /rules`)
* **Description:** Lists all active statutory electrical governance rules, parameter thresholds, and enforcement severities.
* **Authentication:** Required (All roles: `FIELD_SURVEYOR`, `AREA_ENGINEER`, `SUPER_ADMIN`).
* **Response `200 OK` (`List[ElectricalRuleResponse]`):**
```json
[
  {
    "id": "r-001",
    "rule_code": "R-MAX-SPAN-45M",
    "rule_name": "Maximum Conductor Span Length",
    "description": "Rejects conductor spans exceeding statutory tensile load limits between low-voltage / 11kV spun concrete poles.",
    "parameter_key": "max_span_distance_meters",
    "threshold_value": 45.0,
    "unit": "meters",
    "severity": "BLOCK_ERROR",
    "is_active": true
  },
  {
    "id": "r-002",
    "rule_code": "R-VOLT-MATCH",
    "rule_name": "Voltage Step Matching Enforcement",
    "description": "Prohibits illegal cross-voltage connections (e.g., 33kV directly to 400V) without a transformer intermediary.",
    "parameter_key": "allow_cross_voltage_step",
    "threshold_value": 0.0,
    "unit": "boolean_flag",
    "severity": "BLOCK_ERROR",
    "is_active": true
  },
  {
    "id": "r-003",
    "rule_code": "R-TRANS-HEADROOM-80",
    "rule_name": "Transformer Thermal Headroom Ceiling",
    "description": "Flags warning notice when dynamic ADMD 0.4 aggregated loading exceeds 80% of rated nameplate kVA.",
    "parameter_key": "transformer_headroom_pct",
    "threshold_value": 80.0,
    "unit": "%",
    "severity": "WARNING_NOTICE",
    "is_active": true
  },
  {
    "id": "r-004",
    "rule_code": "R-PHASE-UNBALANCE-15",
    "rule_name": "Three-Phase Current Unbalance Limit",
    "description": "Alerts operations engineers when phase current unbalance percentage between Phase A, B, and C exceeds standard threshold.",
    "parameter_key": "max_phase_unbalance_pct",
    "threshold_value": 15.0,
    "unit": "%",
    "severity": "WARNING_NOTICE",
    "is_active": true
  }
]
```

### 6.2 Create Electrical Governance Rule (`POST /rules`)
* **Description:** Provisions a new statutory engineering constraint in the rules catalog.
* **Authentication:** Required (`SUPER_ADMIN`).
* **Request Body (`ElectricalRuleCreate`):**
```json
{
  "rule_code": "R-VOLT-DROP-6PCT",
  "rule_name": "Maximum Feeder Voltage Drop",
  "description": "Statutory limit < 6.0% between substation busbar and terminal consumer meter.",
  "parameter_key": "max_voltage_drop_pct",
  "threshold_value": 6.0,
  "unit": "%",
  "severity": "BLOCK_ERROR",
  "is_active": true
}
```
* **Response `201 Created` (`ElectricalRuleResponse`):**
```json
{
  "id": "r-9a1b",
  "rule_code": "R-VOLT-DROP-6PCT",
  "rule_name": "Maximum Feeder Voltage Drop",
  "description": "Statutory limit < 6.0% between substation busbar and terminal consumer meter.",
  "parameter_key": "max_voltage_drop_pct",
  "threshold_value": 6.0,
  "unit": "%",
  "severity": "BLOCK_ERROR",
  "is_active": true
}
```

### 6.3 Get Rule Details (`GET /rules/{rule_id}`)
* **Description:** Retrieves the detailed parameter configuration of a statutory electrical rule by ID or code.
* **Authentication:** Required (All roles).
* **Response `200 OK` (`ElectricalRuleResponse`):**
```json
{
  "id": "r-001",
  "rule_code": "R-MAX-SPAN-45M",
  "rule_name": "Maximum Conductor Span Length",
  "description": "Rejects conductor spans exceeding statutory tensile load limits between low-voltage / 11kV spun concrete poles.",
  "parameter_key": "max_span_distance_meters",
  "threshold_value": 45.0,
  "unit": "meters",
  "severity": "BLOCK_ERROR",
  "is_active": true
}
```

### 6.4 Update Electrical Rule Threshold (`PUT /rules/{rule_id}`)
* **Description:** Updates statutory rule threshold parameters dynamically. Validates that numerical limits are non-negative.
* **Authentication:** Required (`SUPER_ADMIN`).
* **Request Body (`ElectricalRuleUpdate`):**
```json
{
  "threshold_value": 42.0,
  "severity": "BLOCK_ERROR",
  "is_active": true
}
```
* **Response `200 OK` (`ElectricalRuleResponse`):**
```json
{
  "id": "r-001",
  "rule_code": "R-MAX-SPAN-45M",
  "rule_name": "Maximum Conductor Span Length",
  "description": "Rejects conductor spans exceeding statutory tensile load limits between low-voltage / 11kV spun concrete poles.",
  "parameter_key": "max_span_distance_meters",
  "threshold_value": 42.0,
  "unit": "meters",
  "severity": "BLOCK_ERROR",
  "is_active": true
}
```
* **Validation Failure `422 Unprocessable Entity`:**
Triggered if `threshold_value < 0` (e.g. negative distance or percentage).
```json
{
  "detail": [
    {
      "type": "greater_than_equal",
      "loc": ["body", "threshold_value"],
      "msg": "Input should be greater than or equal to 0",
      "input": -10.0
    }
  ]
}
```

---

## 7. WEB GIS SPATIAL ENDPOINTS (Module 5: Wathsalya)

### 7.1 Viewport Spatial Layers (`GET /gis/layers`)
* **Description:** Streams GeoJSON `FeatureCollection` filtered by bounding box and voltage level.
* **Authentication:** Required (All roles: `FIELD_SURVEYOR`, `AREA_ENGINEER`, `SUPER_ADMIN`).
* **Query Parameters:**
  * `bbox` (string, optional): Bounding box string formatted as `min_lon,min_lat,max_lon,max_lat` (e.g., `79.8900,6.7900,79.9100,6.8100`).
  * `voltage` (string, optional): Voltage filter (`33kV`, `11kV`, `400V`).
  * `is_draft` (boolean, default: `false`): **Rule 6 SSOT** flag (`false` for live operational grid; `true` for planning drafts).
* **Response `200 OK` (`GeoJsonFeatureCollection`):**
```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "id": "sub-01",
      "geometry": {
        "type": "Point",
        "coordinates": [79.8997, 6.7969]
      },
      "properties": {
        "asset_type": "SUBSTATION",
        "code": "GSS-KATUBEDDA",
        "name": "Katubedda Grid Substation",
        "voltage_level": "33kV / 11kV",
        "capacity_mva": 63.0,
        "status": "ENERGIZED",
        "is_draft": false
      }
    },
    {
      "type": "Feature",
      "id": "pole-101",
      "geometry": {
        "type": "Point",
        "coordinates": [79.8998, 6.7970]
      },
      "properties": {
        "asset_type": "POLE",
        "code": "P-101",
        "pole_type": "SPUN_CONCRETE",
        "height_m": 11.0,
        "feeder_code": "11kV-F04",
        "status": "GOOD",
        "is_draft": false
      }
    },
    {
      "type": "Feature",
      "id": "cond-01",
      "geometry": {
        "type": "LineString",
        "coordinates": [
          [79.8998, 6.7970],
          [79.9001, 6.7972]
        ]
      },
      "properties": {
        "asset_type": "CONDUCTOR",
        "code": "SPAN-101-102",
        "voltage_level": "11kV",
        "conductor_type": "ABC_70MM",
        "length_meters": 38.5,
        "feeder_code": "11kV-F04",
        "start_pole": "P-101",
        "end_pole": "P-102",
        "is_draft": false
      }
    }
  ],
  "metadata": {
    "substation": "GSS-KATUBEDDA",
    "feeder": "11kV-F04",
    "total_assets": 11,
    "bbox_filter_applied": false
  }
}
```

### 7.2 Detailed Asset Inspection Telemetry (`GET /gis/assets/{asset_id}`)
* **Description:** Returns comprehensive technical telemetry, nameplate specifications, and real-time phase readings for a specified asset ID or code.
* **Authentication:** Required (All roles).
* **Response `200 OK` (`AssetDetailResponse`):**
```json
{
  "asset_id": "pole-104",
  "type": "TRANSFORMER",
  "coordinates": [79.9007, 6.7978],
  "properties": {
    "code": "DT-0482",
    "rated_kva": 160.0,
    "feeder_code": "11kV-F04",
    "pole_code": "P-104",
    "status": "NORMAL",
    "is_draft": false
  },
  "telemetry": {
    "phase_a_amps": 142.5,
    "phase_b_amps": 138.2,
    "phase_c_amps": 145.0,
    "unbalance_pct": 2.8,
    "oil_temp_celsius": 54.2,
    "power_factor": 0.94,
    "last_updated": "2026-10-21T17:10:00Z"
  },
  "specifications": {
    "manufacturer": "Lanka Transformers Limited (LTL)",
    "year_installed": 2021,
    "standard": "BS 78-1 / CEB Standard",
    "inspection_status": "CERTIFIED_GOOD"
  }
}
```

---

## 8. NETWORK ANALYTICS & OUTAGE TRAVERSAL ENDPOINTS (Module 3: Kavindu)

### 8.1 Downstream Outage Traversal (`POST /analytics/outage-trace`)
* **Description:** Executes downstream recursive graph traversal from a tripped breaker or opened switchgear. Enforces **Rule 3 SSOT** (database-side switch pruning at open switches) and **Rule 4 SSOT** (visited-array cycle guards to prevent infinite circular graph loops). Computes dynamic CEB ADMD aggregate load interruption.
* **Authentication:** Required (`AREA_ENGINEER`, `SUPER_ADMIN`).
* **Request Body (`OutageTraceRequest`):**
```json
{
  "fault_origin_id": "ABS-03",
  "fault_type": "MANUAL_ISOLATION",
  "is_draft": false
}
```
* **Response `200 OK` (`OutageTraceResponse`):**
```json
{
  "status": "SUCCESS",
  "fault_origin": "ABS-03",
  "fault_type": "MANUAL_ISOLATION",
  "isolated_switches": ["ABS-03"],
  "downstream_poles": ["P-104", "P-105"],
  "downstream_conductors": ["SPAN-103-104", "SPAN-104-105"],
  "isolated_transformers": ["DT-0482"],
  "total_affected_customers": 3,
  "critical_facilities_count": 2,
  "aggregate_contract_demand_kva": 130.0,
  "admd_interrupted_load_kva": 52.0,
  "estimated_unserved_energy_kwh_per_hour": 46.8,
  "affected_meters": [
    {
      "meter_no": "MTR-88019",
      "account_no": "ACC-CRIT-001",
      "customer_name": "Katubedda Medical Clinic",
      "priority_level": "HIGH_PRIORITY_HOSPITAL",
      "is_critical": true,
      "contract_demand_kva": 45.0,
      "connected_transformer": "DT-0482",
      "coordinates": [79.9008, 6.7979]
    },
    {
      "meter_no": "MTR-88020",
      "account_no": "ACC-CRIT-002",
      "customer_name": "Rawatawatta Water Pumping Station",
      "priority_level": "HIGH_PRIORITY_WATER_PUMP",
      "is_critical": true,
      "contract_demand_kva": 60.0,
      "connected_transformer": "DT-0482",
      "coordinates": [79.9009, 6.7980]
    },
    {
      "meter_no": "MTR-88021",
      "account_no": "ACC-RES-1042",
      "customer_name": "Commercial Complex",
      "priority_level": "STANDARD_COMMERCIAL",
      "is_critical": false,
      "contract_demand_kva": 25.0,
      "connected_transformer": "DT-0482",
      "coordinates": [79.9011, 6.7982]
    }
  ],
  "isolation_polygon": [
    [79.9004, 6.7975],
    [79.9013, 6.7975],
    [79.9013, 6.7984],
    [79.9004, 6.7984],
    [79.9004, 6.7975]
  ]
}
```

### 8.2 Transformer Fleet Dynamic Overload Analysis (`GET /analytics/transformers/overload`)
* **Description:** Evaluates apparent load and thermal headroom across all operational distribution transformers using dynamic ADMD ($0.4$). Enforces **Rule 5 SSOT** (strictly no static load column on transformers; apparent load is calculated dynamically as $\sum \text{contract\_demand\_kva} \times 0.4$).
* **Authentication:** Required (All roles).
* **Response `200 OK` (`TransformerOverloadResponse`):**
```json
{
  "transformers": [
    {
      "code": "DT-0482",
      "pole_code": "P-104",
      "rated_kva": 160.0,
      "connected_customers": 3,
      "total_contract_kva": 130.0,
      "dynamic_admd_load_kva": 52.0,
      "utilization_pct": 32.5,
      "oil_temperature_celsius": 54.2,
      "status": "NORMAL",
      "thermal_headroom_kva": 108.0,
      "critical_loads": [
        "Rawatawatta Water Pumping",
        "Katubedda Medical Clinic"
      ]
    },
    {
      "code": "DT-0119",
      "pole_code": "P-088",
      "rated_kva": 100.0,
      "connected_customers": 42,
      "total_contract_kva": 265.0,
      "dynamic_admd_load_kva": 106.0,
      "utilization_pct": 106.0,
      "oil_temperature_celsius": 78.6,
      "status": "WARNING_OVERLOAD",
      "thermal_headroom_kva": -6.0,
      "critical_loads": []
    }
  ],
  "summary": {
    "total_monitored": 2,
    "normal_count": 1,
    "overloaded_count": 1,
    "timestamp": "2026-10-21T17:15:00Z"
  }
}
```

---

## 9. PLANNING SANDBOX ENDPOINTS (Module 1: Sasmi)

### 9.1 List Planning Sandbox Projects (`GET /planning/drafts`)
* **Description:** Retrieves all staged simulation projects with statutory feasibility summaries, voltage drop calculations, and transformer headroom assessments.
* **Authentication:** Required (`AREA_ENGINEER`, `SUPER_ADMIN`).
* **Response `200 OK` (`List[PlanningDraftResponse]`):**
```json
[
  {
    "id": "draft-104",
    "draft_name": "Katubedda Scheme Extension — Scheme #4",
    "description": "Proposed 3-pole LV ABC extension to electrify 12 new residential units at Katubedda North.",
    "author": "Sasmi (Area Planning Officer)",
    "created_at": "2026-10-21T10:30:00Z",
    "status": "STAGED_DRAFT",
    "staged_counts": {
      "poles": 3,
      "conductors": 3,
      "transformers": 0,
      "meters": 12
    },
    "feasibility": {
      "voltage_drop_pct": 3.82,
      "voltage_drop_status": "COMPLIANT",
      "transformer_headroom_remaining_kva": 48.2,
      "span_distance_check": "PASS (All spans <= 42.0m)",
      "admd_added_load_kva": 24.0
    }
  }
]
```

### 9.2 Create Planning Sandbox Scenario (`POST /planning/drafts`)
* **Description:** Stages proposed network elements tagged with `is_draft = true` (**Rule 6 SSOT**). Validates statutory limits (conductor span $\le 45\text{ m}$, voltage drop $< 6\%$) before persisting into draft plane.
* **Authentication:** Required (`AREA_ENGINEER`, `SUPER_ADMIN`).
* **Request Body (`CreateDraftRequest`):**
```json
{
  "draft_name": "Katubedda Scheme Extension — Scheme #5",
  "description": "Proposed 2-pole extension with LV ABC conductor",
  "author": "Sasmi (Area Planning Officer)",
  "staged_elements": [
    {
      "element_type": "POLE",
      "code": "P-DRAFT-01",
      "coordinates": [79.9015, 6.7985],
      "properties": {
        "pole_type": "SPUN_CONCRETE",
        "height_m": 10.0
      }
    },
    {
      "element_type": "CONDUCTOR",
      "code": "SPAN-105-DRAFT01",
      "coordinates": [
        [79.9010, 6.7981],
        [79.9015, 6.7985]
      ],
      "properties": {
        "conductor_type": "ABC_70MM",
        "length_m": 38.5
      }
    }
  ]
}
```
* **Response `201 Created` (`PlanningDraftResponse`):**
```json
{
  "id": "draft-3f8a12",
  "draft_name": "Katubedda Scheme Extension — Scheme #5",
  "description": "Proposed 2-pole extension with LV ABC conductor",
  "author": "Sasmi (Area Planning Officer)",
  "created_at": "2026-10-21T17:20:00Z",
  "status": "STAGED_DRAFT",
  "staged_counts": {
    "poles": 1,
    "conductors": 1,
    "transformers": 0,
    "meters": 0
  },
  "feasibility": {
    "voltage_drop_pct": 4.15,
    "voltage_drop_status": "COMPLIANT",
    "transformer_headroom_remaining_kva": 42.5,
    "span_distance_check": "PASS (Span 38.5m <= 45.0m)",
    "admd_added_load_kva": 18.0
  }
}
```

### 9.3 Promote Planning Scenario to Live Grid (`POST /planning/drafts/{draft_id}/promote`)
* **Description:** Atomically promotes staged assets to live production (`is_draft = true` $\to$ `false`) within an ACID transaction.
* **Authentication:** Strictly Restricted (`SUPER_ADMIN`).
* **Query Parameters:**
  * `approved_by` (string, optional, default: `"Chief Electrical Engineer"`).
* **Response `200 OK` (`DraftPromotionResponse`):**
```json
{
  "message": "Draft draft-104 successfully promoted to Live Production (is_draft=False)",
  "promoted_elements_count": 18,
  "status": "PROMOTED_LIVE",
  "certified_by": "Chief Electrical Engineer"
}
```

---

## 10. FIELD SURVEY & MOBILE SYNC ENDPOINTS (Module 2: Gimhana)

### 10.1 Ingest Field Survey Batch (`POST /sync/batch`)
* **Description:** Ingests batch survey records uploaded from the Flutter mobile field survey client. Verifies hardware GNSS accuracy and photo EXIF metadata.
* **Authentication:** Required (`FIELD_SURVEYOR`, `SUPER_ADMIN`).
* **Request Body (`BatchSyncRequest`):**
```json
{
  "surveyor_id": "u0000000-0000-0000-0000-000000000003",
  "client_timestamp": "2026-10-21T17:15:00Z",
  "records": [
    {
      "client_id": "mob-rec-101",
      "asset_type": "POLE",
      "code": "P-101",
      "latitude": 6.796912,
      "longitude": 79.899723,
      "accuracy_meters": 0.45,
      "notes": "Spun concrete pole in good condition",
      "photo_exif_verified": true
    }
  ]
}
```
* **Response `200 OK` (`BatchSyncResponse`):**
```json
{
  "status": "COMPLETED",
  "surveyor_id": "u0000000-0000-0000-0000-000000000003",
  "processed_records": 1,
  "successful_inserts": 1,
  "conflicts_detected": 1,
  "conflicts": [
    {
      "conflict_id": "conf-01",
      "asset_code": "P-102",
      "asset_type": "SPUN_CONCRETE_POLE",
      "feeder_code": "11kV-F04",
      "legacy_gis": {
        "source": "Legacy 2018 Paper Digitization",
        "coordinates": [79.90010, 6.79720],
        "recorded_height_m": 10.0
      },
      "field_submission": {
        "surveyor": "Gimhana (Field Surveyor)",
        "device": "Trimble RTK GNSS Receiver",
        "coordinates": [79.90014, 6.79724],
        "accuracy_m": 0.45,
        "measured_height_m": 10.0,
        "timestamp": "2026-10-21T15:32:10Z",
        "photo_verified": true
      },
      "discrepancy_meters": 4.82,
      "conflict_reason": "Spatial distance offset exceeds 3.0m tolerance threshold",
      "status": "PENDING_RESOLUTION"
    }
  ],
  "server_timestamp": "2026-10-21T17:15:05Z"
}
```

### 10.2 List Spatial Proximity Conflicts (`GET /sync/conflicts`)
* **Description:** Retrieves pending spatial proximity conflicts where field RTK GNSS coordinates diverge from legacy GIS records by $> 3.0\text{ meters}$.
* **Authentication:** Required (`AREA_ENGINEER`, `SUPER_ADMIN`).
* **Response `200 OK` (`ConflictsListResponse`):**
```json
{
  "total_conflicts": 1,
  "conflicts": [
    {
      "conflict_id": "conf-01",
      "asset_code": "P-102",
      "asset_type": "SPUN_CONCRETE_POLE",
      "feeder_code": "11kV-F04",
      "legacy_gis": {
        "source": "Legacy 2018 Paper Digitization",
        "coordinates": [79.90010, 6.79720],
        "recorded_height_m": 10.0
      },
      "field_submission": {
        "surveyor": "Gimhana (Field Surveyor)",
        "device": "Trimble RTK GNSS Receiver",
        "coordinates": [79.90014, 6.79724],
        "accuracy_m": 0.45,
        "measured_height_m": 10.0,
        "timestamp": "2026-10-21T15:32:10Z",
        "photo_verified": true
      },
      "discrepancy_meters": 4.82,
      "conflict_reason": "Spatial distance offset exceeds 3.0m tolerance threshold",
      "status": "PENDING_RESOLUTION"
    }
  ]
}
```

### 10.3 Adjudicate Spatial Discrepancy (`PUT /sync/conflicts/{conflict_id}`)
* **Description:** Resolves a spatial proximity discrepancy by accepting field RTK GNSS coordinates (`ACCEPTED_FIELD`) or retaining the legacy GIS baseline (`KEPT_LEGACY`). Also accessible via alias `POST /sync/conflicts/{conflict_id}/resolve`.
* **Authentication:** Required (`AREA_ENGINEER`, `SUPER_ADMIN`).
* **Request Body (`ConflictResolutionRequest`):**
```json
{
  "resolution": "ACCEPTED_FIELD",
  "adjudicated_by": "Chief Electrical Engineer",
  "notes": "RTK GNSS differential fix confirmed with pole physical baseplate photograph."
}
```
* **Response `200 OK` (`SpatialConflictItem`):**
```json
{
  "conflict_id": "conf-01",
  "asset_code": "P-102",
  "asset_type": "SPUN_CONCRETE_POLE",
  "feeder_code": "11kV-F04",
  "legacy_gis": {
    "source": "Legacy 2018 Paper Digitization",
    "coordinates": [79.90010, 6.79720],
    "recorded_height_m": 10.0
  },
  "field_submission": {
    "surveyor": "Gimhana (Field Surveyor)",
    "device": "Trimble RTK GNSS Receiver",
    "coordinates": [79.90014, 6.79724],
    "accuracy_m": 0.45,
    "measured_height_m": 10.0,
    "timestamp": "2026-10-21T15:32:10Z",
    "photo_verified": true
  },
  "discrepancy_meters": 4.82,
  "conflict_reason": "Spatial distance offset exceeds 3.0m tolerance threshold",
  "status": "ACCEPTED_FIELD"
}
```

### 10.4 Surveyor Queue & Hardware Health Monitor (`GET /sync/queue`)
* **Description:** Monitors active mobile surveyor devices, hardware GNSS fix lock qualities, battery levels, and local SQLite offline queue sizes.
* **Authentication:** Required (All roles).
* **Response `200 OK` (`SurveyQueueStatusResponse`):**
```json
{
  "active_surveyors": [
    {
      "surveyor_name": "Gimhana (Lineman / Surveyor)",
      "assigned_feeder": "11kV-F04 Katubedda",
      "battery_pct": 84,
      "gnss_lock": "RTK_FIXED (±0.04m)",
      "queued_records": 12,
      "synced_today": 48,
      "last_sync_time": "12 mins ago"
    }
  ],
  "sync_health": "OPTIMAL",
  "sqlite_local_db_status": "INTEGRITY_VERIFIED"
}
```

---

> **End of Document: GRIDX-API-001 (Version 2.0)**  
> *Authoritative API contract specification baseline certified for IN2901 Level 2 Sprint 2 development.*
