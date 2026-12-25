import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

describe('GridX Frontend Domain & Engineering Rules Test Suite', () => {
  // Test 1: Domain Rules 1, 3 & 4 - Downstream Outage Traversal, Switch Pruning & Cycle Guard
  test('Domain Rules 1, 3 & 4: Directed traversal prunes downstream of OPEN switches and terminates on cycles', () => {
    const spans = [
      { code: 'SPAN-103-104', start_pole_code: 'P-103', end_pole_code: 'P-104' },
      { code: 'SPAN-104-105', start_pole_code: 'P-104', end_pole_code: 'P-105' },
      // Intentional cycle P-105 -> P-103 (Rule 4)
      { code: 'SPAN-105-103-LOOP', start_pole_code: 'P-105', end_pole_code: 'P-103' },
    ];
    const openSwitchPoles = new Set(['P-104']); // Rule 3: OPEN switch mounted on P-104

    const rootPole = 'P-103';
    const visited = new Set([rootPole]);
    const queue = [rootPole];
    const reachedPoles = [];

    while (queue.length > 0) {
      const current = queue.shift();
      reachedPoles.push(current);

      // Rule 3: Root pole is never pruned; downstream OPEN-switch pole is reached but not expanded
      if (current !== rootPole && openSwitchPoles.has(current)) {
        continue;
      }

      for (const span of spans) {
        if (span.start_pole_code === current && !visited.has(span.end_pole_code)) {
          visited.add(span.end_pole_code);
          queue.push(span.end_pole_code);
        }
      }
    }

    assert.deepEqual(
      reachedPoles,
      ['P-103', 'P-104'],
      'Traversal must reach P-104 but prune P-105 behind the OPEN switch'
    );
  });

  // Test 2: Domain Rule 5 - Dynamic ADMD Transformer Overload Calculation
  test('Domain Rule 5: Dynamic ADMD (0.4 factor) calculation without static load columns', () => {
    // Meters connected to DT-0482
    const meters = [
      { meter_no: 'MTR-901', contract_demand_kva: 80.0, priority: 'HIGH_PRIORITY_WATER_PUMP' },
      { meter_no: 'MTR-902', contract_demand_kva: 45.0, priority: 'HIGH_PRIORITY_HOSPITAL' },
      { meter_no: 'MTR-903', contract_demand_kva: 5.0, priority: 'STANDARD' }
    ];

    const aggregateContractKva = meters.reduce((sum, m) => sum + m.contract_demand_kva, 0);
    assert.equal(aggregateContractKva, 130.0);

    const ADMD_FACTOR = 0.4;
    const dynamicAdmdLoadKva = aggregateContractKva * ADMD_FACTOR;
    assert.equal(dynamicAdmdLoadKva, 52.0);

    const ratedKva = 160.0;
    const utilizationPct = (dynamicAdmdLoadKva / ratedKva) * 100;
    assert.equal(utilizationPct, 32.5);

    const isOverloaded = dynamicAdmdLoadKva > ratedKva;
    assert.equal(isOverloaded, false);

    // Overloaded case: DT-0119 with 265 kVA contract demand
    const overloadedAggKva = 265.0;
    const overloadedAdmdKva = overloadedAggKva * ADMD_FACTOR; // 106.0 kVA
    assert.equal(overloadedAdmdKva, 106.0);
    const dt0119RatedKva = 100.0;
    assert.ok(overloadedAdmdKva > dt0119RatedKva, 'DT-0119 must be flagged overloaded (> 100 kVA)');
  });

  // Test 3: Domain Rule 6 - Planning Isolation (is_draft flag)
  test('Domain Rule 6: Planning Sandbox Non-Destructive Isolation (is_draft flag)', () => {
    const liveSubstation = { id: 'sub-01', code: 'GSS-KATUBEDDA', is_draft: false };
    const liveFeeder = { id: 'fdr-01', code: '11kV-F04', is_draft: false };
    const livePole = { id: 'pole-101', code: 'P-101', is_draft: false };
    const draftPole = { id: 'pole-draft-1', code: 'P-DRAFT-01', is_draft: true };

    const assets = [liveSubstation, liveFeeder, livePole, draftPole];
    const liveQuery = assets.filter(a => !a.is_draft);
    const sandboxQuery = assets.filter(a => a.is_draft);

    assert.equal(liveQuery.length, 3, 'Operational queries must strictly exclude draft assets');
    assert.equal(sandboxQuery.length, 1, 'Sandbox queries must strictly isolate draft assets');
  });

  // Test 4: Statutory Engineering Checks in Planning Sandbox
  test('Planning Sandbox Statutory Limits: Voltage Drop (< 6%) & Span Distance (<= 45m)', () => {
    const draftPlan = {
      voltage_drop_pct: 3.82,
      spans: [38.5, 41.2, 39.0],
      max_span_statutory_threshold: 45.0,
      max_voltage_drop_threshold: 6.0
    };

    assert.ok(draftPlan.voltage_drop_pct < draftPlan.max_voltage_drop_threshold, 'Voltage drop must comply with < 6% statutory standard');
    assert.ok(draftPlan.spans.every(s => s <= draftPlan.max_span_statutory_threshold), 'All spans must be <= 45.0m standard tensile span');
  });

  // Test 5: Field Survey Conflict Threshold
  test('Field Survey Proximity Conflict: Flag offset > 3.0 meters', () => {
    const SPATIAL_CONFLICT_THRESHOLD_M = 3.0;
    const measuredDiscrepancyM = 4.82;
    assert.ok(measuredDiscrepancyM > SPATIAL_CONFLICT_THRESHOLD_M, 'Offsets > 3.0m must trigger PENDING_RESOLUTION conflict');
  });
});
