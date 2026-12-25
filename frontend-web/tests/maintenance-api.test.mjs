import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { installSession, collection, feature } from './maintenance-fixtures.mjs';

const { AbortController, AbortSignal, DOMException, Response } = globalThis;
const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
beforeEach(() => installSession());
const service = name => vite.ssrLoadModule('/src/services/' + name + '.ts');
const { maintenanceService: api } = await service('maintenanceService');
const { mapLiveInventory, canMapAsset } = await service('maintenanceAssetMapper');
const { loadMaintenanceSnapshot, canExport, maintenanceError } =
  await service('maintenanceSnapshot');
const { readStoredAccessToken } = await service('http');
const signal = () => new AbortController().signal;
const rules = [
  'max_span_distance_meters',
  'allow_cross_voltage_step',
  'transformer_headroom_pct',
  'max_phase_unbalance_pct',
].map((parameter_key, i) => ({
  id: '00000000-0000-4000-8000-00000000000' + i,
  rule_code: 'R-TEST-' + i,
  parameter_key,
  threshold_value: [45, 0, 80, 15][i],
  rule_name: 'Rule ' + i,
  description: '',
  unit: '',
  severity: 'WARNING_NOTICE',
  is_active: true,
  updated_at: '2026-12-25T00:00:00Z',
}));
const status = { mode: 'DATABASE', database: { status: 'CONNECTED' } };
function respond(url) {
  const data = collection();
  Object.assign(data.features[5].properties, {
    dynamic_admd_load_kva: 0,
    utilization_pct: 0,
    connected_customers: 0,
    load_status: 'NORMAL',
  });
  return Response.json(url.endsWith('/status') ? status : url.endsWith('/rules') ? rules : data);
}

test('GIS requests the complete live inventory and maps seven types', async t => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/v1/gis/layers');
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.get('Authorization'), 'Bearer test-only');
    assert.equal(init.cache, 'no-store');
    return Response.json(collection());
  });
  const { assets } = await api.getAssetSnapshot();
  assert.equal(assets.length, 7);
  const [station, feeder, pole, sw, line, tx, meter] = assets;
  assert.equal(station.voltage, '33/11 kV');
  assert.equal(feeder.geometry, null);
  assert.equal(pole.status, 'GOOD');
  assert.equal(sw.status, 'OPEN');
  assert.equal(line.properties.start_pole_id, 'p1');
  assert.equal(line.properties.end_pole_id, 'p2');
  assert.equal(meter.properties.transformer_id, tx.id);
  assert.equal(tx.properties.dynamic_admd_load_kva, null);
  assert.equal(canMapAsset(tx), false);
  assert.equal(canMapAsset(feeder), false);
  assert.equal(canMapAsset(line), true);
});

test('missing session never sends a request', async t => {
  installSession(null);
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail());
  await assert.rejects(api.getAssetSnapshot(), /Sign in/);
  assert.equal(fetch.mock.callCount(), 0);
});

for (const [code, error_code, retained] of [
  [401, 'AUTH_TOKEN_INVALID', false],
  [403, 'FORBIDDEN', true],
  [403, 'AUTH_ACCOUNT_DISABLED', false],
  [500, 'FAILURE', true],
]) {
  test('current session ' + error_code, async t => {
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ error_code, detail: 'Denied' }, { status: code })
    );
    await assert.rejects(api.getAssetSnapshot(), err => {
      if (error_code === 'FORBIDDEN') assert.match(maintenanceError(err), /Access denied/);
      return err.status === code;
    });
    assert.equal(!!readStoredAccessToken(), retained);
  });
}
for (const code of [401, 403, 200]) {
  test('replacement session survives stale ' + code, async t => {
    t.mock.method(globalThis, 'fetch', async () => {
      installSession('replacement');
      return Response.json(code === 200 ? collection() : { error_code: 'AUTH_ACCOUNT_DISABLED' }, {
        status: code,
      });
    });
    await assert.rejects(api.getAssetSnapshot());
    assert.equal(readStoredAccessToken(), 'replacement');
  });
}
for (const timeout of [false, true]) {
  test(timeout ? 'bounded GIS timeout' : 'caller cancellation', async t => {
    const controller = new AbortController();
    if (timeout)
      t.mock.method(AbortSignal, 'timeout', ms => {
        assert.equal(ms, 10000);
        return controller.signal;
      });
    t.mock.method(
      globalThis,
      'fetch',
      (_, init) =>
        new Promise((_, reject) =>
          init.signal.addEventListener('abort', () => reject(init.signal.reason))
        )
    );
    const pending = api.getAssetSnapshot(timeout ? undefined : controller.signal);
    controller.abort(timeout ? new DOMException('timeout', 'TimeoutError') : undefined);
    await assert.rejects(pending, { name: timeout ? 'TimeoutError' : 'AbortError' });
  });
}

test('network failure and malformed payloads cannot return fixtures', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('offline');
  });
  await assert.rejects(api.getAssetSnapshot(), /offline/);
  fetch.mock.mockImplementation(async () => new Response('{'));
  await assert.rejects(api.getAssetSnapshot(), SyntaxError);
  fetch.mock.mockImplementation(async () => Response.json({ features: [] }));
  await assert.rejects(api.getAssetSnapshot(), /Invalid/);
});

for (const [name, change] of Object.entries({
  collection: d => (d.type = 'Feature'),
  count: d => d.metadata.feature_count++,
  timestamp: d => (d.metadata.generated_at = 'invalid'),
  scope: d => (d.metadata.draft_id = 'plan'),
  bbox: d => (d.metadata.bbox_applied = true),
  voltage: d => (d.metadata.voltage_filter = '11kV'),
  duplicate: d => (d.features[1].id = d.features[0].id),
  id: d => (d.features[0].id = ''),
  unknown: d => (d.features[0].properties.asset_type = 'OTHER'),
  coordinates: d => (d.features[0].geometry.coordinates = [0, 91]),
  geometry: d => (d.features[2].geometry = null),
  line: d => d.features[4].geometry.coordinates.pop(),
  rating: d => (d.features[5].properties.rated_kva = '100'),
  connectivity: d => delete d.features[6].properties.transformer_id,
  draft: d => (d.features[6].properties.is_draft = true),
  invalidFlag: d => (d.features[3].properties.is_draft = 'false'),
  missingFlag: d => delete d.features[2].properties.is_draft,
})) {
  test('rejects invalid inventory: ' + name, () => {
    const data = collection();
    change(data);
    assert.throws(() => mapLiveInventory(data), /Invalid/);
  });
}
test('promoted live assets remain visible and meter data stays private', () => {
  const data = collection([
    feature('METER', {
      draft_id: 'historic',
      account_no: 'secret',
      customer_name: 'secret',
      extra: 'secret',
    }),
  ]);
  const result = mapLiveInventory(data);
  assert.equal(result.assets.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test('verified snapshot and export gate follow session, source and cancellation', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer test-only');
    return respond(url);
  });
  const snapshot = await loadMaintenanceSnapshot(signal());
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal(canExport(snapshot), true);
  for (const invalid of [
    null,
    { ...snapshot, mode: 'MOCK' },
    { ...snapshot, ruleSource: 'MOCK' },
    { ...snapshot, assetSource: 'MOCK' },
    { ...snapshot, rules: [] },
  ])
    assert.equal(canExport(invalid), false);
  const incomplete = mapLiveInventory(collection());
  assert.equal(incomplete.assets.length, 7);
  assert.equal(canExport({ ...snapshot, assets: incomplete.assets }), false);
  installSession('new');
  assert.equal(canExport(snapshot), false);
});

test('valid empty inventory remains empty and cannot export', async t => {
  t.mock.method(globalThis, 'fetch', async url =>
    url.endsWith('/layers') ? Response.json(collection([])) : respond(url)
  );
  const snapshot = await loadMaintenanceSnapshot(signal());
  assert.deepEqual(snapshot.assets, []);
  assert.equal(canExport(snapshot), false);
});

test('stale refresh cannot publish after cancellation or invalidate newer session', async t => {
  const old = new AbortController();
  const delayed = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async url =>
    url.endsWith('/layers') && !old.signal.aborted ? delayed.promise : respond(url)
  );
  const first = loadMaintenanceSnapshot(old.signal);
  old.abort();
  const latest = await loadMaintenanceSnapshot(signal());
  delayed.resolve(Response.json(collection([])));
  await assert.rejects(first);
  assert.equal(latest.assets.length, 7);
  assert.equal(canExport(latest), true);
});

test('unverified database mode or incomplete catalog prevents publication', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url =>
    url.endsWith('/status') ? Response.json({ mode: 'MOCK' }) : respond(url)
  );
  await assert.rejects(loadMaintenanceSnapshot(signal()), /database/);
  fetch.mock.mockImplementation(async url =>
    url.endsWith('/rules') ? Response.json(rules.slice(1)) : respond(url)
  );
  await assert.rejects(loadMaintenanceSnapshot(signal()), /Missing/);
});

test('refresh uses the updated authenticated rule snapshot without changing prior assessments', async t => {
  let limit = 0;
  const paths = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    paths.push(url);
    assert.equal(options.headers.get('Authorization'), 'Bearer test-only');
    return url.endsWith('/rules')
      ? Response.json(
          rules.map(rule =>
            rule.parameter_key === 'transformer_headroom_pct'
              ? { ...rule, threshold_value: limit }
              : rule
          )
        )
      : respond(url);
  });
  const before = await loadMaintenanceSnapshot(signal());
  limit = 90;
  const after = await loadMaintenanceSnapshot(signal());
  assert.equal(before.assessment.byId.get('TRANSFORMER').priority, 'MEDIUM');
  assert.equal(after.assessment.byId.get('TRANSFORMER').priority, 'LOW');
  assert.deepEqual(
    paths,
    Array(2).fill(['/api/v1/gis/layers', '/api/v1/rules', '/api/v1/status']).flat()
  );
});

test('a malformed refreshed rule cannot publish a new maintenance assessment', async t => {
  t.mock.method(globalThis, 'fetch', async url =>
    url.endsWith('/rules')
      ? Response.json(rules.map(rule => ({ ...rule, threshold_value: null })))
      : respond(url)
  );
  await assert.rejects(loadMaintenanceSnapshot(signal()), /invalid/i);
  assert.equal(readStoredAccessToken(), 'test-only');
});
