import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { collection, feature, installSession } from './maintenance-fixtures.mjs';

const { Response, AbortController } = globalThis;
const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
beforeEach(() => installSession());
const service = name => vite.ssrLoadModule('/src/services/' + name + '.ts');
const { createMaintenanceExporter } = await service('maintenanceExport');
const { loadMaintenanceSnapshot } = await service('maintenanceSnapshot');
const { allAssets, selectRegister } = await service('maintenanceScope');
const { renderMaintenanceCsv, buildMaintenanceReport } = await service('maintenanceReportService');
const { renderMaintenancePdf } = await service('maintenancePdfService');
const { readStoredAccessToken } = await service('http');

function catalog(limit = 80) {
  return [
    'max_span_distance_meters',
    'allow_cross_voltage_step',
    'transformer_headroom_pct',
    'max_phase_unbalance_pct',
  ].map((parameter_key, i) => ({
    id: '00000000-0000-4000-8000-00000000000' + i,
    rule_code: 'R-TEST-' + i,
    rule_name: ['Maximum span', 'Voltage match', 'Headroom', 'Phase unbalance'][i],
    parameter_key,
    threshold_value: [45, 0, limit, 15][i],
    unit: ['m', 'boolean_flag', '%', '%'][i],
    severity: i < 2 ? 'BLOCK_ERROR' : 'WARNING_NOTICE',
    is_active: true,
    description: '',
    updated_at: '2026-12-24T12:00:00Z',
  }));
}
function inventory(load = 22) {
  const data = collection();
  Object.assign(data.features[5].properties, {
    code: 'DT-0482',
    rated_kva: 160,
    dynamic_admd_load_kva: load,
    utilization_pct: (load / 160) * 100,
    connected_customers: 3,
    load_status: load > 160 ? 'OVERLOADED' : 'NORMAL',
  });
  return data;
}
async function setup(t) {
  const state = { data: inventory(), rules: catalog(), mode: 'DATABASE', calls: [], files: [] };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    state.calls.push(url);
    assert.equal(init.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init.cache, 'no-store');
    if (url.endsWith('/layers'))
      return state.layers ? state.layers(init.signal) : Response.json(state.data);
    if (url.endsWith('/rules')) return Response.json(state.rules);
    if (url.endsWith('/status'))
      return Response.json({ mode: state.mode, database: { status: 'CONNECTED' } });
    throw Error('Unexpected request');
  });
  const dashboard = await loadMaintenanceSnapshot(new AbortController().signal);
  state.calls.length = 0;
  const exporter = createMaintenanceExporter((blob, name) => state.files.push({ blob, name }));
  return Object.assign(state, {
    dashboard,
    exporter,
    run: (filters = allAssets, format = 'CSV') => exporter.run(dashboard, filters, format),
  });
}

test('export reloads authenticated GIS, rules and database status and reapplies changed priorities', async t => {
  const s = await setup(t);
  s.rules = catalog(10);
  s.data = inventory(24);
  s.data.metadata.generated_at = '2026-12-25T11:00:00Z';
  const report = await s.run();
  assert.deepEqual(s.calls, ['/api/v1/gis/layers', '/api/v1/rules', '/api/v1/status']);
  assert.equal(s.dashboard.assessment.byId.get('TRANSFORMER').priority, 'LOW');
  assert.equal(report.byId.get('TRANSFORMER').priority, 'MEDIUM');
  assert.equal(report.assets.length, 7);
  assert.match(report.metadata.scope, /All GIS assets/);
  assert.equal(report.byId.get('TRANSFORMER').capacity.demand, 24);
  assert.equal(report.metadata.gisGeneratedAt, s.data.metadata.generated_at);
  assert.ok(Date.parse(report.metadata.rulesReceivedAt) <= report.generatedAt.getTime());
  assert.equal(s.files.length, 1);
  const csv = await s.files[0].blob.text();
  assert.match(csv, /2026-12-25T11:00:00Z/);
  assert.match(csv, /Rules Received At/);
  assert.match(csv, /2026-12-24T12:00:00Z/);
  assert.match(csv, /DT-0482","160","3","24","136","15"/);
  assert.match(csv, /retrieved separately/);
});

test('full and filtered exports use only their own totals, including changes to register membership', async t => {
  const s = await setup(t);
  const filter = { ...allAssets, priority: 'LOW', sortByPriority: true };
  assert.equal(selectRegister(s.dashboard.assets, s.dashboard.assessment, filter).length, 2);
  s.rules = catalog(10);
  const report = await s.run(filter);
  assert.deepEqual(
    report.assets.map(a => a.type),
    ['POLE']
  );
  assert.equal(report.assessedCount, 1);
  assert.equal(report.coverage, 100);
  assert.equal(report.priorities.LOW, 1);
  assert.equal(report.priorities.MEDIUM, 0);
  assert.equal(report.compliance.total, 0);
  assert.equal(report.byId.size, 1);
  assert.match(report.metadata.scope, /1 of 7 assets.*Priority LOW.*Sorted/);
  assert.doesNotMatch(await s.files[0].blob.text(), /DT-0482/);
  const fresh = await s.run({
    ...allAssets,
    search: ' dt-04 ',
    assetType: 'TRANSFORMER',
    status: 'NORMAL',
  });
  assert.equal(fresh.assets.length, 1);
  assert.equal(fresh.compliance.violations, 1);
  assert.equal(fresh.compliance.notEvaluated, 1);
  assert.equal(fresh.transformers.length, 1);
  assert.match(fresh.metadata.scope, /Search.*Type TRANSFORMER.*Status NORMAL/);
});

test('priority sorting and filters matching all rows remain explicit', async t => {
  const s = await setup(t);
  s.data = inventory(180);
  const sorted = await s.run({ ...allAssets, sortByPriority: true });
  assert.equal(sorted.assets[0].type, 'TRANSFORMER');
  s.data = collection([feature('POLE')]);
  const all = await s.run({ ...allAssets, assetType: 'POLE' });
  assert.match(all.metadata.scope, /Filtered register \(1 of 1 assets\)/);
});

for (const [name, change] of [
  [
    'offline',
    s =>
      (s.layers = () => {
        throw new TypeError('offline');
      }),
  ],
  ['backend error', s => (s.layers = () => Response.json({ detail: 'error' }, { status: 500 }))],
  ['invalid rules', s => (s.rules = [])],
  ['malformed GIS', s => (s.data = { features: [] })],
  ['draft contamination', s => (s.data.features[1].properties.is_draft = true)],
  ['simulated data', s => (s.mode = 'MOCK')],
  ['empty inventory', s => (s.data = collection([]))],
  [
    'incomplete transformer outside filter',
    s => (s.data.features[5].properties.connected_customers = null),
  ],
  ['no current matches', s => (s.data.features[2].properties.status = 'DAMAGED')],
]) {
  test(name + ' prevents any fallback download', async t => {
    const s = await setup(t);
    change(s);
    await assert.rejects(s.run({ ...allAssets, assetType: 'POLE', status: 'GOOD' }, 'PDF'));
    assert.equal(s.files.length, 0);
  });
}

for (const [code, error_code, retained] of [
  [401, 'AUTH_TOKEN_INVALID', false],
  [403, 'FORBIDDEN', true],
  [403, 'AUTH_ACCOUNT_DISABLED', false],
]) {
  test('export ' + error_code, async t => {
    const s = await setup(t);
    s.layers = () => Response.json({ detail: 'denied', error_code }, { status: code });
    await assert.rejects(s.run(), { status: code });
    assert.equal(s.files.length, 0);
    assert.equal(!!readStoredAccessToken(), retained);
  });
}

test('duplicate exports are locked until failure and retry loads fresh data', async t => {
  const s = await setup(t);
  const delayed = Promise.withResolvers();
  s.layers = () => delayed.promise;
  const first = s.run();
  await assert.rejects(s.run(allAssets, 'PDF'), /already running/);
  assert.equal(s.calls.length, 3);
  delayed.reject(new TypeError('offline'));
  await assert.rejects(first);
  assert.equal(s.files.length, 0);
  s.layers = null;
  await s.run();
  assert.equal(s.files.length, 1);
});

for (const action of ['cancel', 'replace', 'late 401']) {
  test(action + ' while export is loading cannot save stale data', async t => {
    const s = await setup(t);
    const delayed = Promise.withResolvers();
    let request;
    s.layers = signal => {
      request = signal;
      return delayed.promise;
    };
    const first = s.run();
    if (action === 'cancel') {
      s.exporter.cancel();
      assert.ok(request.aborted);
    } else installSession('replacement');
    delayed.resolve(
      action === 'late 401'
        ? Response.json({ detail: 'expired' }, { status: 401 })
        : Response.json(inventory())
    );
    await assert.rejects(first);
    assert.equal(s.files.length, 0);
    assert.equal(readStoredAccessToken(), action === 'cancel' ? 'test-only' : 'replacement');
  });
}

test('real jsPDF and CSV render the same fresh model, zero demand and absent phase data', async t => {
  const s = await setup(t);
  s.data = inventory(0);
  const report = await s.run({ ...allAssets, assetType: 'TRANSFORMER' }, 'PDF');
  const file = s.files[0];
  assert.equal(file.blob.type, 'application/pdf');
  assert.match(file.name, /\.pdf$/);
  const bytes = await file.blob.text();
  assert.match(bytes, /^%PDF/);
  assert.match(bytes, /DT-0482/);
  assert.match(bytes, /Unavailable/);
  assert.match(bytes, /NOT EVALUATED/);
  const csv = renderMaintenanceCsv(report);
  assert.match(csv, /"DT-0482","160","3","0","160","0","Unavailable","Unavailable"/);
  assert.match(csv, /NOT_EVALUATED/);
  assert.equal(report.compliance.notEvaluated, 1);
  assert.equal(report.compliance.compliant, 1);
});

test('disabled headroom cannot hide overload or negative capacity in either format', async t => {
  const s = await setup(t);
  s.rules[2].is_active = false;
  s.data = inventory(170);
  const report = await s.run();
  const csv = renderMaintenanceCsv(report);
  assert.match(csv, /"170","-10","106.25"/);
  assert.match(csv, /OVERLOADED/);
  assert.match(csv, /exceeds rated capacity/);
  const pdf = renderMaintenancePdf(report).output();
  assert.match(pdf, /OVERLOADED/);
  assert.match(pdf, /\(-10\)/);
  assert.equal(report.priorities.HIGH, 1);
});

test('CSV quotes embedded delimiters, lines and quotes and neutralizes formula-like text', async t => {
  const s = await setup(t);
  const report = await s.run();
  for (const value of [
    '=1+1',
    '  +123',
    '-42',
    '@test',
    '\tvalue',
    '\nvalue',
    '\u200b=cmd',
    '＝cmd',
  ]) {
    report.assets[0].code = value;
    assert.ok(renderMaintenanceCsv(report).includes('"\'' + value + '"'));
  }
  report.assets[0].code = 'A, "quoted"\r\nB';
  const text = renderMaintenanceCsv(report);
  assert.ok(text.startsWith('\uFEFF'));
  assert.ok(text.includes('"A, ""quoted""\r\nB"'));
});

test('multipage PDF repeats register headings, all identifiers and page numbers', async t => {
  const s = await setup(t);
  const source = s.dashboard.assets[2];
  const assets = Array.from({ length: 100 }, (_, i) => ({
    ...source,
    id: 'asset-' + i,
    code: 'POLE-' + i,
  }));
  const doc = renderMaintenancePdf(buildMaintenanceReport(assets, s.rules));
  assert.ok(doc.getNumberOfPages() > 5);
  const pdf = doc.output();
  assert.ok(pdf.split('Electrical asset register').length > 2);
  for (const asset of assets) assert.ok(pdf.includes('(' + asset.code + ')'));
  for (let i = 1; i <= doc.getNumberOfPages(); i++)
    assert.ok(pdf.includes('Page ' + i + ' of ' + doc.getNumberOfPages()));
});

test('synthetic 16-asset baseline agrees across scope, capacity, coverage and findings', async t => {
  const s = await setup(t);
  const features = s.data.features;
  for (const [type, count] of [
    ['POLE', 4],
    ['CONDUCTOR', 3],
    ['METER', 2],
  ]) {
    for (let i = 0; i < count; i++) {
      const code = type + '-' + i;
      features.push({
        ...feature(type, { code, meter_no: code, length_meters: 50 + i }),
        id: code,
      });
    }
  }
  s.data = collection(features);
  const report = await s.run();
  assert.equal(report.distribution.length, 7);
  assert.equal(report.assessedCount, 6);
  assert.equal(report.priorities.LOW, 6);
  assert.equal(report.priorities.NOT_ASSESSED, 10);
  assert.equal(report.coverage, 37.5);
  assert.deepEqual(report.compliance, {
    total: 6,
    evaluated: 5,
    compliant: 2,
    violations: 3,
    notEvaluated: 1,
  });
  const csv = await s.files[0].blob.text();
  assert.match(csv, /"DT-0482","160","3","22","138","13.75"/);
  assert.match(csv, /"Assessment Coverage \(%\)","37.5"/);
  const pdf = renderMaintenancePdf(report).output();
  for (const value of ['37.5%', '13.75', '138', 'DT-0482', 'NOT EVALUATED'])
    assert.ok(pdf.includes('(' + value + ')'));
});

test('losing the original dashboard session at the final PDF save check prevents download', async t => {
  const s = await setup(t);
  let checks = 0;
  const source = { ...s.dashboard, current: () => ++checks < 3 };
  await assert.rejects(s.exporter.run(source, allAssets, 'PDF'), { name: 'AbortError' });
  assert.equal(s.files.length, 0);
});
