# GridX — Mobile Survey Client (Flutter 3.x Architecture)

> **Module 2 Owner:** P.A.G.N. Gunathunga (Gimhana — `244070J`)  
> **Course:** IN2901 Software Development Project (Level 2)  
> **Target:** Field Linemen & Surveyors Data Collection Client  
> **Active Source Code:** [../gridx\_mobile/](https://www.google.com/search?q=..%2Fgridx_mobile%2F) *(see `docs/agent.md` §13.5)*

---

## 📱 Architecture Overview

The active Flutter mobile client lives in [../gridx\_mobile/](https://www.google.com/search?q=..%2Fgridx_mobile%2F) and is designed for offline-first resilience in rural Sri Lankan distribution zones where 4G cellular connectivity is intermittent or unavailable:

1. **Local Storage Engine:** `sqflite` local SQLite database mirroring the central PostGIS schema for `POLE`, `TRANSFORMER`, and `METER` records, scoped per user/server.
2. **GNSS Geolocation:** Coordinate capture with accuracy threshold warnings (`±1.0 m` target). Mocked/demo coordinates are marked `DEMO` and excluded from live sync uploads.
3. **Photo Evidence:** Camera and gallery capture storing local photo copies on the device *(server-side multipart photo upload and EXIF checks are deferred in API v3.0 §11)*.
4. **Offline Queue & Batch Sync:** UUID `client_id` idempotency keys pushing API §10.1 payloads to `POST /api/v1/sync/batch`, tracking per-record statuses (`PENDING`, `SYNCED`, `CONFLICT`, `REJECTED`).
5. **Authentication:** JWT Bearer login against `POST /api/v1/auth/login` + `GET /api/v1/auth/me` with `FlutterSecureStorage` token persistence (`FIELD_SURVEYOR` / `SUPER_ADMIN`).

---

## 🔗 Endpoints for Mobile & Web Integration

See [../docs/API\_Documentation\_GRIDX.md](https://www.google.com/search?q=..%2Fdocs%2FAPI_Documentation_GRIDX.md) §10 for the settled contract:

- **Auth Login:** `POST /api/v1/auth/login` (`FIELD_SURVEYOR`, `SUPER_ADMIN`)
- **Batch Sync Upload:** `POST /api/v1/sync/batch` (`FIELD_SURVEYOR`, `SUPER_ADMIN`)
- **Spatial Conflicts Inspection:** `GET /api/v1/sync/conflicts` (`AREA_ENGINEER`, `SUPER_ADMIN`)
- **Conflict Resolution:** `POST /api/v1/sync/conflicts/{conflict_id}/resolve` (`AREA_ENGINEER`, `SUPER_ADMIN`)
- **Surveyor Queue Status:** `GET /api/v1/sync/queue` (all roles; surveyors see only their own row)

*Note: In the web cockpit (`frontend-web/src/components/modules/survey/`), `FieldSurveyHub.tsx` is wired directly to the live `/sync/conflicts`, `/sync/conflicts/{conflict_id}/resolve`, and `/sync/queue` endpoints via `apiFetch`, with mock fallbacks gated behind `VITE_MOCK_MODE=true`.*
