# GridX — Mobile Survey Client (Flutter 3.x Architecture)

> **Module 2 Owner:** P.A.G.N. Gunathunga (Gimhana — `244070J`)  
> **Course:** IN2901 Software Development Project (Level 2)  
> **Target:** Field Linemen & Surveyors Data Collection Client

---

## 📱 Architecture Overview

The GridX Mobile Survey Client is designed for offline-first resilience in rural Sri Lankan distribution zones where 4G cellular connectivity is intermittent or unavailable:

1. **Local Storage Engine:** `sqflite` local SQLite database mirroring the central PostGIS schema for `poles`, `transformers`, and `meters`.
2. **GNSS Geolocation:** High-precision hardware RTK GNSS coordinate capture with accuracy threshold validation (±1.0m warning, ±0.5m target).
3. **EXIF Photo Evidence:** Camera capture storing photographic evidence with embedded EXIF geolocation metadata.
4. **Offline Queue & Batch Sync:** UUID-based local primary keys with idempotency tokens pushing to FastAPI `POST /api/v1/sync/batch`.

---

## 🔗 Endpoints for Mobile Integration

During Sprint 4 (Frontend-Focused Milestone), the mobile client can connect directly to the FastAPI Mock API Server:

- **Batch Sync Upload:** `POST /api/v1/sync/batch`
- **Spatial Conflicts Inspection:** `GET /api/v1/sync/conflicts`
- **Surveyor Queue Status:** `GET /api/v1/sync/queue`
- **Auth Login:** `POST /api/v1/auth/login` (Role: `FIELD_SURVEYOR`)

*Note: In the web cockpit (`frontend-web`), Gimhana's Field Survey Hub is fully operational and provides a web-based simulation of the mobile client and spatial reconciliation drawer.*
