# GridX Copilot Instructions

Always follow `docs/agent.md` as the Single Source of Truth.

## 1. Strict Module Boundaries (Do Not Touch Other People's Code)
- **Module 1 (Planning - Sasmi):** `frontend-web/src/components/modules/planning/`
- **Module 2 (Field Survey - Gimhana):** `frontend-web/src/components/modules/survey/`
- **Module 3 (Impact Analysis - Kavindu):** `frontend-web/src/components/modules/analytics/`
- **Module 4 (Admin & Auth - Hasindu):** `frontend-web/src/components/modules/admin/` and `frontend-web/src/components/auth/`
- **Module 5 (Web GIS - Wathsalya):** `frontend-web/src/components/modules/gis/`

**Rules for AI Agents & Contributors:**
- NEVER modify another member's module folder, `App.tsx`, `components/layout/`, `src/types/`, or `src/services/` unless explicitly requested and approved by the Team Lead (`@Kav1nduAkalanka`).
- Keep components small, modular, and under 450 lines. Extract pure logic into dedicated `.ts` helpers and subcomponents.
- NEVER create empty 0-byte placeholder files.

## 2. The 6 Non-Negotiable Domain Rules
1. **Conductor Foreign Keys:** Always `start_pole_id` / `end_pole_id` (or `start_pole_code` / `end_pole_code` in fixtures). Never `from_pole_id` or `to_pole_id`.
2. **Customer Meter Connectivity:** Meters link only to transformers via `transformer_id` / `transformer_code`. Never directly to poles.
3. **Open-Switch Pruning:** Graph traversal must stop immediately at switches with `current_state = 'OPEN'`.
4. **Cycle Guard:** Always maintain a visited set/array during graph traversal.
5. **Dynamic ADMD Transformer Loading:** Never read or store static `current_load_kva` in components. Always compute $\sum(\text{contract\_demand\_kva} \times 0.4)$.
6. **Planning Sandbox Isolation:** Respect `is_draft` (`false` for live operations, `true` for planning).

## 3. Visual Design System
- Page background `#EFF6FF`, cards `#FFFFFF`, borders `#E2E8F0`, primary `#0B57D0`, text `#0F172A` / `#64748B`.
- Fonts: `Plus Jakarta Sans` (UI) and `JetBrains Mono` (telemetry/asset codes).
