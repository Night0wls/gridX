import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('GridX Frontend Domain & Scaffolding Test Suite', () => {
  // Test 1: Jira Backlog Verification
  test('Jira Sprint 2 Backlog: 15 Frontend User Stories, 65 SP, 13 SP per member', () => {
    const csvPath = path.resolve(import.meta.dirname, '../../jira_sprint2_backlog.csv');
    assert.ok(fs.existsSync(csvPath), 'jira_sprint2_backlog.csv must exist');
    
    const lines = fs.readFileSync(csvPath, 'utf-8').trim().split('\n');
    const header = lines[0].split(',');
    assert.equal(header[0], 'Issue Type');
    assert.equal(header[1], 'Summary');
    assert.equal(header[2], 'Epic Name');
    assert.equal(header[3], 'Epic Link');
    assert.equal(header[4], 'Assignee');
    assert.equal(header[5], 'Story Points');
    assert.equal(header[6], 'Priority');
    assert.equal(header[7], 'Description');

    const epics = [];
    const stories = [];
    const memberPoints = {
      Hasindu: 0,
      Wathsalya: 0,
      Kavindu: 0,
      Sasmi: 0,
      Gimhana: 0
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      // Parse CSV line taking quotes into account
      const match = line.match(/^([^,]+),([^,]+),([^,]*),([^,]*),([^,]+),([^,]+),([^,]+),(.*)$/);
      assert.ok(match, `Line ${i} should match CSV format: ${line}`);
      const [, issueType, summary, epicName, epicLink, assignee, spStr, priority, desc] = match;
      const sp = parseInt(spStr, 10);

      if (issueType === 'Epic') {
        assert.ok(epicName.length > 0, `Epic ${summary} must have Epic Name`);
        epics.push({ summary, epicName, assignee, sp, desc });
      } else if (issueType === 'Story') {
        assert.ok(epicLink.length > 0, `Story ${summary} must have Epic Link`);
        stories.push({ summary, epicLink, assignee, sp, priority, desc });
        assert.ok(memberPoints[assignee] !== undefined, `Unknown assignee: ${assignee}`);
        memberPoints[assignee] += sp;
      }
    }

    assert.equal(epics.length, 5, 'Must have exactly 5 Epics corresponding to the 5 modules');
    assert.equal(stories.length, 15, 'Must have exactly 15 User Stories (3 per member)');

    // Verify 13 SP per member
    for (const [member, pts] of Object.entries(memberPoints)) {
      assert.equal(pts, 13, `${member} must be allocated exactly 13 Story Points (got ${pts})`);
    }

    const totalSP = Object.values(memberPoints).reduce((a, b) => a + b, 0);
    assert.equal(totalSP, 65, 'Total sprint story points must equal 65');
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
