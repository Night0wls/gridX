import { installSession, collection, feature } from './maintenance-fixtures.mjs';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const { Response } = globalThis;

// Use the project's TypeScript loader without starting an HTTP listener.
const vite = await createServer({
  configFile: false,
  envFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
const service = name => vite.ssrLoadModule('/src/services/' + name + '.ts');
const { maintenanceService, getMockMaintenanceAssets } = await service('maintenanceService');
const { INITIAL_METERS, INITIAL_TRANSFORMERS } = await service('mockData');
const { assessAsset, createMaintenanceAssessment } = await service('maintenancePriorityEngine');
const { evaluateElectricalCompliance } = await service('electricalComplianceEngine');

const { generateMaintenanceCsv } = await service('maintenanceReportService');
const components = '/src/components/modules/maintenance/';
const { AssetMaintenanceDrawer } = await vite.ssrLoadModule(components + 'AssetMaintenanceDrawer.tsx');
const { MaintenanceTransformerPanel } = await vite.ssrLoadModule(components + 'MaintenanceTransformerPanel.tsx');

const rules = [{
  id: 'headroom', rule_name: 'Headroom', parameter_key: 'transformer_headroom_pct',
  threshold_value: 80, is_active: true, severity: 'WARNING_NOTICE',
}];

function drawer(asset) {
  return renderToStaticMarkup(createElement(AssetMaintenanceDrawer, {
    asset, assessment: assessAsset(asset, rules), sourceLabel: 'API',
  }));
}

function compliance(asset, active = true) {
  return evaluateElectricalCompliance([asset], [{
    ...rules[0], is_active: active,
  }])[0];
}

function checkProperties(assets) {
  for (const { properties } of assets) {
    for (const key of ['current_load_kva', 'account_no', 'customer_name']) {
      assert.ok(!(key in properties), key);
    }
    assert.notEqual(properties.is_draft, true);
  }
}

function mockTransformer(t, demands) {
  const saved = INITIAL_METERS.slice();
  t.after(() => INITIAL_METERS.splice(0, INITIAL_METERS.length, ...saved));
  const code = INITIAL_TRANSFORMERS[0].code;
  const meter = { ...saved[0], transformer_code: code, is_draft: false };
  INITIAL_METERS.splice(0, saved.length,
    ...demands.map(contract_demand_kva => ({ ...meter, contract_demand_kva })),
    { ...meter, contract_demand_kva: 999, is_draft: true },
    { ...meter, contract_demand_kva: 999, transformer_code: 'other' });
  const assets = getMockMaintenanceAssets();
  checkProperties(assets);
  return assets.find(asset => asset.code === code);
}

async function live(t, overrides) {
  const features = [
    feature('TRANSFORMER', {
      asset_type: 'TRANSFORMER', code: 'T', rated_kva: 100, status: 'NORMAL',
      current_load_kva: 999, estimated_load_kva: 888, loading_pct: 777, ...overrides,
    }),
    feature('METER', {
      asset_type: 'METER', transformer_code: 'T', contract_demand_kva: 5,
      customer_name: 'private', account_no: 'private',
    }),
  ];
  installSession();
  t.mock.method(globalThis, 'fetch', async () => Response.json(collection(features)));
  const { assets, source } = await maintenanceService.getAssetSnapshot();
  assert.equal(source, 'API');
  assert.equal(assets.length, 2);
  checkProperties(assets);
  return assets[0];
}

test('mock ADMD excludes draft and unrelated meters, 52 / 160 = 32.5%', t => {
  const asset = mockTransformer(t, [80, 45, 5]);
  const p = asset.properties;
  assert.equal(p.connected_customers, 3);
  assert.equal(p.dynamic_admd_load_kva, 52);
  assert.equal(p.estimated_load_kva, 52);
  assert.equal(p.loading_pct, 32.5);
  assert.equal(p.headroom_kva, 108);
  assert.equal(p.load_source, 'ADMD_ESTIMATE');
  assert.equal(assessAsset(asset, rules).priority, 'LOW');
  assert.equal(compliance(asset).measuredValue, 32.5);
});

for (const demands of [[], [10, -1], [10, NaN], [10, Infinity], [10, null], [10, undefined]]) {
  test('mock rejects absent or invalid demand ' + (demands.length ? String(demands[1]) : 'collection'), t => {
    const p = mockTransformer(t, demands).properties;
    assert.equal(p.dynamic_admd_load_kva, null);
    assert.equal(p.total_contract_kva, null);
    assert.equal(p.load_source, 'UNAVAILABLE');
  });
}

test('zero demand and zero backend load remain valid', async t => {
  const api = await live(t, { dynamic_admd_load_kva: 0, connected_customers: 0 });
  assert.equal(api.properties.connected_customers, 0);
  for (const asset of [api, mockTransformer(t, [0])]) {
    assert.equal(asset.properties.dynamic_admd_load_kva, 0);
    assert.equal(asset.properties.loading_pct, 0);
    assert.equal(compliance(asset).measuredValue, 0);
  }
});

test('backend overload wins over partial meters and preserves equipment status', async t => {
  const asset = await live(t, {
    dynamic_admd_load_kva: 106, connected_customers: 12, load_status: 'OVERLOADED',
  });
  const p = asset.properties;
  assert.equal(p.dynamic_admd_load_kva, 106);
  assert.equal(p.estimated_load_kva, 106);
  assert.equal(p.loading_pct, 106);
  assert.equal(p.headroom_kva, -6);
  const html = drawer(asset);
  assert.ok(html.includes(assessAsset(asset, rules).recommendation));
  assert.doesNotMatch(html, /maintenance-action-status|Pending|In Progress|Completed|session-only demonstration/i);
  assert.match(html, /Calculated headroom<\/span><strong>-6 kVA</);
  assert.equal(p.connected_customers, 12);
  assert.equal(p.load_status, 'OVERLOADED');
  assert.equal(asset.status, 'NORMAL');
  assert.equal(assessAsset(asset, rules).priority, 'HIGH');
  assert.equal(compliance(asset).status, 'VIOLATION');
  assert.equal(compliance(asset, false).status, 'NOT_EVALUATED');
});

test('API utilization takes precedence over local rounding', async t => {
  const asset = await live(t, { dynamic_admd_load_kva: 79.999, utilization_pct: 80 });
  assert.equal(asset.properties.utilization_pct, 80);
  assert.equal(asset.properties.loading_pct, 80);
  assert.equal(compliance(asset).measuredValue, 80);
  assert.equal(assessAsset(asset, rules).priority, 'MEDIUM');
});

for (const load of [undefined, null, -1, NaN, Infinity, 'bad']) {
  test('live load unavailable for ' + String(load), async t => {
    const asset = await live(t, { dynamic_admd_load_kva: load });
    const p = asset.properties;
    assert.equal(p.dynamic_admd_load_kva, null);
    assert.equal(p.estimated_load_kva, null);
    assert.equal(p.loading_pct, null);
    assert.equal(p.headroom_kva, null);
    assert.equal(p.load_source, 'UNAVAILABLE');
    assert.equal(assessAsset(asset, rules).priority, 'NOT_ASSESSED');
    assert.equal(compliance(asset).status, 'NOT_EVALUATED');
  });
}

test('zero rated capacity prevents division and headroom calculation', async t => {
  const asset = await live(t, { rated_kva: 0, dynamic_admd_load_kva: 52 });
  assert.equal(asset.properties.loading_pct, null);
  assert.equal(asset.properties.headroom_kva, null);
  assert.equal(compliance(asset).status, 'NOT_EVALUATED');
  assert.equal(assessAsset(asset, rules).priority, 'NOT_ASSESSED');
});

test('engines consume canonical kVA alone at warning and overload boundaries', () => {
  for (const [load, priority, status] of [
    [80, 'MEDIUM', 'VIOLATION'], [100, 'MEDIUM', 'VIOLATION'], [106, 'HIGH', 'VIOLATION'],
  ]) {
    const asset = { type: 'TRANSFORMER', status: 'NORMAL',
      properties: { rated_kva: 100, dynamic_admd_load_kva: load } };
    assert.equal(assessAsset(asset, rules).priority, priority);
    assert.equal(compliance(asset).measuredValue, load);
    assert.equal(compliance(asset).status, status);
  }
});

for (const [description, load, utilization, expected, priority] of [
  ['authoritative utilization without a load', null, 85, 85, 'MEDIUM'],
  ['authoritative zero over conflicting load', 106, 0, 0, 'LOW'],
  ['invalid utilization with valid dynamic load', 52, -1, 52, 'LOW'],
]) {
  test(description + ' agrees across drawer, panel, engines and CSV', async t => {
    const asset = await live(t, { dynamic_admd_load_kva: load, utilization_pct: utilization });
    assert.ok(drawer(asset).includes('Loading</span><strong>' + expected + ' %</strong>'));
    const panel = renderToStaticMarkup(createElement(MaintenanceTransformerPanel, { assets: [asset], context: createMaintenanceAssessment([asset], rules) }));
    assert.ok(panel.includes('>' + expected + ' %<'));
    assert.equal(assessAsset(asset, rules).priority, priority);
    assert.equal(compliance(asset).measuredValue, expected);
    const csv = generateMaintenanceCsv([asset], rules, { assetSource: 'API', ruleSource: 'API', scope: 'All' });
    const row = csv.split('\n').find(line => line.startsWith('"T","100",'));
    assert.equal(row.split(',')[5], '"' + expected + '"');
  });
}

test('drawer and engines prefer valid derived utilization then canonical load', async t => {
  const asset = await live(t, { dynamic_admd_load_kva: 106 });
  const p = asset.properties;
  for (const invalid of [-1, Infinity, NaN, '', 'invalid', false, null]) {
    p.utilization_pct = invalid;
    p.loading_pct = 42;
    assert.match(drawer(asset), /Loading<\/span><strong>42 %</);
    assert.equal(assessAsset(asset, rules).priority, 'LOW');
    assert.equal(compliance(asset).measuredValue, 42);
    p.loading_pct = invalid;
    assert.match(drawer(asset), /Loading<\/span><strong>106 %</);
  }
  p.rated_kva = 0;
  assert.match(drawer(asset), /Loading<\/span><strong>Unavailable</);
});

test('live conductor keeps map geometry and electrical assessment fields', async t => {
  const geometry = { type: 'LineString', coordinates: [[79, 6], [80, 7]] };
  installSession();
  const properties = {
    ...feature('CONDUCTOR').properties,
    asset_type: 'CONDUCTOR', code: 'C1', feeder_code: 'F1', length_meters: 48,
    start_pole_code: 'P1', end_pole_code: 'P2', voltage_level: '11kV',
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json(
    collection([{ type: 'Feature', id: 'line', geometry, properties }])
  ));
  const { source, assets } = await maintenanceService.getAssetSnapshot();
  assert.equal(source, 'API');
  assert.deepEqual(assets[0].geometry, geometry);
  assert.deepEqual(assets[0].properties, properties);
  assert.equal(assets[0].voltage, '11kV');
  const [result] = evaluateElectricalCompliance(assets, [{
    severity: 'BLOCK_ERROR', parameter_key: 'max_span_distance_meters', threshold_value: 45, is_active: true,
  }]);
  assert.equal(result.status, 'VIOLATION');
});
