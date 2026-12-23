# GridX Copilot Instructions

Always follow `docs/agent.md` as the Single Source of Truth. Endpoint contracts are in `docs/API_Documentation_GRIDX.md`; the executable schema is `backend/migrations/*.sql`. The local database runs in Docker Compose (`docker compose up -d db`).

## 1. Strict Module Boundaries (Do Not Touch Other People's Code)
- **Module 1 (Planning - Sasmi):** `frontend-web/src/components/modules/planning/`
- **Module 2 (Field Survey - Gimhana):** `frontend-web/src/components/modules/survey/` and the Flutter app `gridx_mobile/`
- **Module 3 (Impact Analysis - Kavindu):** `frontend-web/src/components/modules/analytics/`
- **Module 4 (Admin, Auth & Maintenance Reports - Hasindu):** `frontend-web/src/components/modules/admin/`, `frontend-web/src/components/modules/maintenance/`, `frontend-web/src/components/auth/`, and the maintenance and compliance services in `src/services/`
- **Module 5 (Web GIS - Wathsalya):** `frontend-web/src/components/modules/gis/`
- **Backend files per module:** see `docs/agent.md` §5.

**Rules for AI Agents & Contributors:**
- NEVER modify another member's module folder or a shared path unless explicitly requested and approved by the Team Lead (`@Kav1nduAkalanka`). Shared paths: `App.tsx`, `components/layout/`, `components/common/`, `src/types/`, `src/services/`, `src/hooks/`; backend `main.py`, `core/config.py`, `core/errors.py`, `db/`, `migrations/`, `Dockerfile`; `docker-compose.yml`, the `.env.example` files, `docs/`, `.github/`.
- Never edit a migration that has been applied; add the next numbered file.
- Keep components small, modular, and under 450 lines. Extract pure logic into dedicated `.ts` helpers and subcomponents.
- NEVER create empty 0-byte placeholder files.

## 2. The 6 Non-Negotiable Domain Rules
1. **Conductor Foreign Keys:** Always `start_pole_id` / `end_pole_id` (or `start_pole_code` / `end_pole_code` in fixtures). Never `from_pole_id` or `to_pole_id`.
2. **Customer Meter Connectivity:** Meters link only to transformers via `transformer_id` / `transformer_code`. Never directly to poles.
3. **Open-Switch Pruning:** A pole carrying a switch with `current_state = 'OPEN'` is reached (de-energised) but traversal does not continue past it; report that switch in `pruned_switches`. The fault-origin pole is never pruned.
4. **Cycle Guard:** Always maintain a visited set/array during graph traversal.
5. **Dynamic ADMD Transformer Loading:** Never read or store static `current_load_kva` anywhere (no column, DTO or fixture field). Always compute $\sum(\text{contract\_demand\_kva} \times 0.4)$.
6. **Planning Sandbox Isolation:** Live queries use `is_draft = FALSE`. Planning queries for draft D use `is_draft = FALSE OR draft_id = D` (live network plus that one draft). Promotion flips draft D to live in one transaction.

## 3. Visual Design System
- Page background `#EFF6FF`, cards `#FFFFFF`, borders `#E2E8F0`, primary `#0B57D0`, text `#0F172A` / `#64748B`.
- Fonts: `Plus Jakarta Sans` (UI) and `JetBrains Mono` (telemetry/asset codes).
