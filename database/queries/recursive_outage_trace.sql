-- ============================================================================
-- GridX Outage Traversal Engine (Module 3: Kavindu)
-- Golden Rules 1, 2, 3, 4, 5, 6 Compliant Recursive CTE
--
-- Parameters:
--   :root_pole_id (UUID) - Pole where outage originates (e.g. downstream of tripped switch)
--   :is_draft (BOOLEAN)  - Sandbox isolation flag (default FALSE for live grid)
-- ============================================================================

WITH RECURSIVE downstream_trace AS (
    -- Anchor member: Start at the specified root pole
    SELECT 
        p.id AS pole_id,
        p.code AS pole_code,
        p.feeder_id,
        0 AS depth,
        ARRAY[p.id] AS visited
    FROM poles p
    WHERE p.id = 'c0000000-0000-0000-0000-000000000103' -- Replace with :root_pole_id
      AND p.is_draft = FALSE

    UNION ALL

    -- Recursive member: Traverse conductors downstream
    SELECT 
        c.end_pole_id AS pole_id,
        p.code AS pole_code,
        p.feeder_id,
        t.depth + 1 AS depth,
        t.visited || c.end_pole_id AS visited
    FROM downstream_trace t
    JOIN conductors c ON c.start_pole_id = t.pole_id
    JOIN poles p ON p.id = c.end_pole_id
    WHERE c.is_draft = FALSE
      AND p.is_draft = FALSE
      -- Rule 4: Cycle Guard to prevent infinite graph loops
      AND NOT (c.end_pole_id = ANY(t.visited))
      -- Rule 3: Database-Side Switch Pruning (Stop traversal if switch on end pole is OPEN)
      AND NOT EXISTS (
          SELECT 1 
          FROM switches sw 
          WHERE sw.pole_id = c.end_pole_id 
            AND sw.current_state = 'OPEN' 
            AND sw.is_draft = FALSE
      )
),
affected_transformers AS (
    SELECT 
        tr.id AS transformer_id,
        tr.code AS transformer_code,
        tr.pole_id,
        tr.rated_kva,
        dt.depth
    FROM downstream_trace dt
    JOIN transformers tr ON tr.pole_id = dt.pole_id
    WHERE tr.is_draft = FALSE
),
transformer_loading AS (
    -- Rule 2: Meters connected ONLY via transformers
    -- Rule 5: Dynamic ADMD calculation: sum(contract_demand_kva * 0.4)
    SELECT 
        at.transformer_id,
        at.transformer_code,
        at.rated_kva,
        COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) AS calculated_admd_kva,
        COUNT(m.id) AS total_customer_meters,
        COUNT(CASE WHEN m.is_critical THEN 1 END) AS critical_customers_count,
        CASE 
            WHEN COALESCE(SUM(m.contract_demand_kva * 0.4), 0.0) > at.rated_kva THEN 'OVERLOADED'
            ELSE 'NORMAL'
        END AS load_status
    FROM affected_transformers at
    LEFT JOIN meters m ON m.transformer_id = at.transformer_id AND m.is_draft = FALSE
    GROUP BY at.transformer_id, at.transformer_code, at.rated_kva
)
SELECT 
    (SELECT COUNT(DISTINCT pole_id) FROM downstream_trace) AS de_energized_poles_count,
    (SELECT COUNT(*) FROM affected_transformers) AS de_energized_transformers_count,
    (SELECT COALESCE(SUM(total_customer_meters), 0) FROM transformer_loading) AS de_energized_meters_count,
    (SELECT COALESCE(SUM(critical_customers_count), 0) FROM transformer_loading) AS critical_facilities_affected,
    (SELECT json_agg(transformer_loading.*) FROM transformer_loading) AS transformer_load_breakdown;
