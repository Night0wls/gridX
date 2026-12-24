-- GENERATED. Removes the demo feeders and everything attached to them; the 002 seed stays.
BEGIN;
DELETE FROM spatial_conflicts WHERE conflict_code LIKE 'CONF-DEMO-%';
DELETE FROM conductors WHERE feeder_id IN ('5f0b3b65-8d38-5a15-9aa5-b3b75742b25a', 'b0f79415-8d48-5cbe-898d-bc7e9e8ba527', '72c2dbeb-610b-54f1-89f5-430a5f258c0c', '8f0b886b-b658-5f3f-973e-c12b9fc29438');
DELETE FROM feeders WHERE id IN ('5f0b3b65-8d38-5a15-9aa5-b3b75742b25a', 'b0f79415-8d48-5cbe-898d-bc7e9e8ba527', '72c2dbeb-610b-54f1-89f5-430a5f258c0c', '8f0b886b-b658-5f3f-973e-c12b9fc29438');
COMMIT;
