import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  esbuild: { jsx: 'automatic' },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
const { assessAsset, createMaintenanceAssessment } = await vite.ssrLoadModule(
  '/src/services/maintenancePriorityEngine.ts'
);
const { buildMaintenanceReport, generateMaintenanceCsv } = await vite.ssrLoadModule(
  '/src/services/maintenanceReportService.ts'
);
async function render(name, props) {
  const module = await vite.ssrLoadModule('/src/components/modules/maintenance/' + name + '.tsx');
  return renderToStaticMarkup(createElement(module[name], props));
}
const headroom = {
  parameter_key: 'transformer_headroom_pct',
  rule_code: 'R-TRANS-HEADROOM-80',
  threshold_value: 87,
  id: 'headroom',
  is_active: true,
  unit: '%',
  severity: 'WARNING_NOTICE',
  rule_name: 'Headroom',
};
const phase = {
  ...headroom,
  parameter_key: 'max_phase_unbalance_pct',
  rule_code: 'R-PHASE-UNBALANCE-15',
  threshold_value: 12,
  id: 'phase',
  rule_name: 'Phase unbalance',
};
function transformer(load, extra = {}, status = 'NORMAL') {
  return {
    id: 'tx',
    code: 'T-1',
    type: 'TRANSFORMER',
    status,
    geometry: null,
    voltage: '11kV',
    properties: { rated_kva: 100, utilization_pct: load, dynamic_admd_load_kva: load, ...extra },
  };
}

for (const [value, limit, status, priority] of [
  [86.99, 87, 'COMPLIANT', 'LOW'],
  [87, 87, 'VIOLATION', 'MEDIUM'],
  [87.01, 87, 'VIOLATION', 'MEDIUM'],
  [0, 0, 'VIOLATION', 'MEDIUM'],
  [0, 1, 'COMPLIANT', 'LOW'],
  [100, 100, 'VIOLATION', 'MEDIUM'],
  [100.01, 110, 'COMPLIANT', 'HIGH'],
  [106, 87, 'VIOLATION', 'HIGH'],
]) {
  test('headroom ' + value + '% against ' + limit + '%', () => {
    const item = assessAsset(transformer(value), [{ ...headroom, threshold_value: limit }]);
    assert.equal(item.priority, priority);
    assert.equal(item.checks[0].status, status);
    assert.equal(item.checks[0].measuredValue, value);
    assert.equal(!!item.safetyFinding, value > 100);
    assert.equal(item.capacity.headroom, 100 - value);
    if (value === limit) assert.match(item.checks[0].reason, /reaches/);
  });
}

for (const severity of ['BLOCK_ERROR', 'WARNING_NOTICE']) {
  test(severity + ' stays separate from maintenance priority and independent overload', () => {
    const rule = { ...headroom, severity };
    const warning = assessAsset(transformer(90), [rule]);
    assert.equal(warning.priority, 'MEDIUM');
    assert.equal(warning.checks[0].severity, severity);
    const disabled = [{ ...rule, is_active: false }];
    const below = assessAsset(transformer(99, { load_status: 'HIGH_LOAD' }), disabled);
    assert.equal(below.checks[0].status, 'NOT_EVALUATED');
    assert.equal(below.loadingStatus, 'NORMAL');
    assert.equal(below.priority, 'LOW');
    const overload = assessAsset(transformer(105), disabled);
    assert.equal(overload.loadingStatus, 'OVERLOADED');
    assert.equal(overload.priority, 'HIGH');
    assert.equal(overload.checks[0].status, 'NOT_EVALUATED');
    assert.match(overload.safetyFinding, /100%/);
  });
}

test('raw backend overload survives rounding to 100 and a simultaneous equipment fault', () => {
  const item = assessAsset(transformer(100, { load_status: 'OVERLOADED' }, 'CRITICAL_FAULT'), []);
  assert.equal(item.priority, 'CRITICAL');
  assert.equal(item.loadingStatus, 'OVERLOADED');
  assert.match(item.reason, /100%/);
  assert.equal(item.checks.length, 0);
});

test('missing and malformed headroom never supply an implicit threshold', () => {
  for (const rules of [
    [],
    ...[
      { threshold_value: NaN },
      { threshold_value: -1 },
      { severity: 'OTHER' },
      { is_active: 'true' },
    ].map(change => [{ ...headroom, ...change }]),
  ]) {
    const item = assessAsset(transformer(95), rules);
    assert.equal(item.priority, 'NOT_ASSESSED');
    assert.equal(item.loadingStatus, 'UNAVAILABLE');
    assert.ok(item.checks.every(c => c.status === 'NOT_EVALUATED'));
    assert.equal(assessAsset(transformer(101), rules).priority, 'HIGH');
  }
});

for (const [value, limit, status] of [
  [11.99, 12, 'COMPLIANT'],
  [12, 12, 'COMPLIANT'],
  [12.01, 12, 'VIOLATION'],
  [0, 0, 'COMPLIANT'],
  [0.01, 0, 'VIOLATION'],
  [null, 12, 'NOT_EVALUATED'],
  [undefined, 12, 'NOT_EVALUATED'],
  [-1, 12, 'NOT_EVALUATED'],
  [NaN, 12, 'NOT_EVALUATED'],
]) {
  test('phase ' + String(value) + ' against ' + limit, () => {
    const item = assessAsset(transformer(45, { phase_unbalance_pct: value }), [
      { ...phase, threshold_value: limit },
      headroom,
    ]);
    assert.equal(item.checks[0].status, status);
    assert.equal(item.checks[0].measuredValue, status === 'NOT_EVALUATED' ? null : value);
    if (status === 'VIOLATION') assert.match(item.recommendation, /phase unbalance/);
  });
}
test('inactive phase rule does not produce a finding or a false pass', () => {
  const item = assessAsset(transformer(20, { phase_unbalance_pct: 25 }), [
    headroom,
    { ...phase, is_active: false },
  ]);
  assert.equal(item.checks[1].status, 'NOT_EVALUATED');
  assert.match(item.checks[1].reason, /disabled/);
  assert.equal(item.priority, 'LOW');
});
test('equipment and calculated loading remain distinct', () => {
  const unknown = assessAsset(transformer(null, { condition: 'GOOD' }), [headroom]);
  assert.equal(unknown.priority, 'NOT_ASSESSED');
  assert.equal(unknown.capacity.loading, null);
  assert.equal(assessAsset(transformer(40, {}, 'CRITICAL_FAULT'), [headroom]).priority, 'CRITICAL');
  assert.equal(
    assessAsset(transformer(40, {}, 'WARNING_OVERLOAD'), [headroom]).loadingStatus,
    'NORMAL'
  );
  for (const [type, status, priority] of [
    ['POLE', 'GOOD', 'LOW'],
    ['POLE', 'DAMAGED', 'HIGH'],
    ['POLE', 'NEEDS_REPLACEMENT', 'HIGH'],
    ['FEEDER', 'FAULT_TRIPPED', 'NOT_ASSESSED'],
    ['FEEDER', 'DE_ENERGIZED', 'NOT_ASSESSED'],
    ['SWITCH', 'OPEN', 'NOT_ASSESSED'],
  ])
    assert.equal(assessAsset({ type, status, properties: {} }, []).priority, priority);
});

test('same assessment drives distribution, recommendations, drawer, capacity, table and report inputs', async () => {
  const asset = transformer(87, { estimated_load_kva: 999, loading_pct: 999, headroom_kva: 999 });
  const assets = [asset];
  const rules = [{ ...headroom, severity: 'BLOCK_ERROR' }, phase];
  const context = createMaintenanceAssessment(assets, rules);
  const item = context.byId.get(asset.id);
  const report = buildMaintenanceReport(assets, rules);
  assert.equal(context.priorities.MEDIUM, 1);
  assert.deepEqual(report.assessments, context.assessments);
  assert.deepEqual(report.complianceResults, context.complianceResults);
  assert.equal(report.compliance.notEvaluated, 1);
  assert.equal(report.compliance.violations, 1);
  const props = {
    assets,
    context,
    rules,
    ruleSource: 'API',
    asset,
    assessment: item,
  };
  const drawer = await render('AssetMaintenanceDrawer', props);
  assert.match(drawer, /Recommended action/);
  assert.ok(drawer.includes(item.recommendation));
  assert.doesNotMatch(drawer, /<select\b|maintenance action status|session-only demonstration/i);
  const overview = await render('MaintenancePriorityOverview', props);
  const register = await render('ElectricalCompliancePanel', props);
  const panel = await render('MaintenanceTransformerPanel', props);
  const table = await render('AssetMaintenanceTable', props);
  assert.ok(drawer.includes(item.reason) && overview.includes(item.reason));
  assert.match(drawer, /Medium/);
  assert.match(table, /Medium/);
  assert.match(panel, /HIGH LOAD/);
  assert.match(panel, /87%/);
  assert.match(panel, /NOT EVALUATED/);
  assert.match(register, /BLOCK ERROR/);
  assert.match(register, /Unavailable/);
  const csv = generateMaintenanceCsv(assets, rules, {
    assetSource: 'API',
    ruleSource: 'API',
    scope: 'All',
  });
  assert.ok(csv.includes(item.reason));
  assert.ok(!csv.includes('999'));
});
test('disabled warning still shows independent overload in capacity and compliance panels', async () => {
  const assets = [transformer(105)];
  const rules = [{ ...headroom, is_active: false }];
  const context = createMaintenanceAssessment(assets, rules);
  for (const name of ['MaintenanceTransformerPanel', 'ElectricalCompliancePanel']) {
    const markup = await render(name, { assets, rules, context, ruleSource: 'API' });
    assert.match(markup, /exceeds rated capacity/);
    assert.match(markup, /Disabled/);
  }
});
