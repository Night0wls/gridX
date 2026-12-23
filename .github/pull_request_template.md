## Summary
<!-- Briefly describe what this PR builds or fixes and which module (M1–M5) it belongs to. -->

## IN2901 Code Review Rubric Checklist
- [ ] **A1 Formatting:** Formatter & linter pass (`npm run lint` / `ruff check`)
- [ ] **A2 Naming:** Consistent conventions (`snake_case` in Python/SQL, `camelCase` for TS functions/vars, `PascalCase` for React components & classes, `UPPER_SNAKE` for constants)
- [ ] **A3 Comments:** Meaningful docstrings/comments on services & non-obvious blocks; **no commented-out code** or debug `console.log` / `print`
- [ ] **A4 No Hardcoding:** Thresholds read from `electrical_rules`, config, or named constants (no magic literals in business logic)
- [ ] **A5 Separation of Concerns:** Thin routers/components (< ~450 lines), business logic in `services/` or pure helpers
- [ ] **C2 & C4 Testing & Error Handling:** Inputs validated; errors use `ApiError` / `apiFetch`; happy-path & error-path tests pass
- [ ] **C1 & C3 Ownership:** I understand and can modify every line of this PR live without AI assistance
