-- ============================================================================
-- GridX Migration 003: Operational Areas (CEB / LECO Territory Declaration)
-- Idempotent — Safe to run multiple times
-- ============================================================================

SET search_path TO public, extensions;

CREATE TABLE IF NOT EXISTS operational_areas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(120) UNIQUE NOT NULL,
    province VARCHAR(100) NOT NULL DEFAULT 'Western Province South II',
    description TEXT,
    boundary_geom GEOMETRY(Polygon, 4326),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_operational_areas_geom
    ON operational_areas USING GIST (boundary_geom);

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS operational_area_id UUID
    REFERENCES operational_areas(id) ON DELETE SET NULL;

ALTER TABLE substations
    ADD COLUMN IF NOT EXISTS operational_area_id UUID
    REFERENCES operational_areas(id) ON DELETE SET NULL;

-- Seed default CEB Western Province South II operational areas
INSERT INTO operational_areas (code, name, province, description)
VALUES
    (
        'AREA-HQ',
        'Western Province South II (Headquarters)',
        'Western Province South II',
        'Regional headquarters and chief engineer governance office.'
    ),
    (
        'AREA-MORATUWA',
        'Moratuwa / Katubedda Area',
        'Western Province South II',
        'Katubedda Grid Substation (GSS-KATUBEDDA) and surrounding 11kV/400V feeders.'
    ),
    (
        'AREA-PANADURA',
        'Panadura Area',
        'Western Province South II',
        'Panadura coastal and urban distribution network.'
    ),
    (
        'AREA-DEHIWALA',
        'Dehiwala / Mount Lavinia Area',
        'Western Province South II',
        'Dehiwala and Mount Lavinia urban distribution feeders.'
    )
ON CONFLICT (code) DO NOTHING;

-- Backfill existing seeded users & Katubedda substation
UPDATE users u
SET operational_area_id = oa.id
FROM operational_areas oa
WHERE u.operational_area_id IS NULL
  AND u.assigned_area = oa.name;

UPDATE substations s
SET operational_area_id = oa.id
FROM operational_areas oa
WHERE s.operational_area_id IS NULL
  AND s.code = 'GSS-KATUBEDDA'
  AND oa.code = 'AREA-MORATUWA';
