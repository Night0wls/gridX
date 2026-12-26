import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());

const {
  buildMockGisFeatureCollection,
  formatDetailValue,
  getAssetDetailLoading,
  getAssetDetailWarnings,
  isTransformerAtRiskStatus,
  normalizeTransformerLoadStatus,
} = await vite.ssrLoadModule('/src/components/modules/gis/gisHelpers.ts');

const mockDataModule = await vite.ssrLoadModule('/src/services/mockData.ts');

test('formatDetailValue never returns raw JSON.stringify output', () => {
  assert.equal(formatDetailValue(['Hospital', 'School']), 'Hospital, School');
  assert.equal(formatDetailValue([]), 'None');
  assert.equal(
    formatDetailValue({ phase_a: 12, phase_b: 14 }),
    'Phase A: 12, Phase B: 14'
  );
  assert.equal(formatDetailValue(true), 'Yes');
  assert.equal(formatDetailValue(null), '—');
});

test('getAssetDetailLoading extracts backend loading object safely', () => {
  assert.equal(getAssetDetailLoading(null), null);
  assert.equal(getAssetDetailLoading({ loading: null }), null);

  const loading = getAssetDetailLoading({
    loading: {
      connected_customers: 42,
      dynamic_admd_load_kva: 118.4,
      utilization_pct: 118.4,
      load_status: 'OVERLOADED',
      critical_loads: ['Katubedda Hospital'],
    },
  });

  assert.equal(loading?.connected_customers, 42);
  assert.equal(loading?.utilization_pct, 118.4);
  assert.equal(loading?.load_status, 'OVERLOADED');
});

test('getAssetDetailWarnings converts backend warnings into readable banners', () => {
  const banners = getAssetDetailWarnings({
    telemetry: { unbalance_pct: 22.5 },
    warnings: {
      max_phase_unbalance_pct: 15,
      phase_unbalance: 'WARNING',
    },
  });

  assert.equal(banners.length, 1);
  assert.equal(banners[0].title, 'Phase unbalance warning');
  assert.match(banners[0].message, /22\.5%/);
  assert.match(banners[0].message, /15%/);
});

test('normalizeTransformerLoadStatus and isTransformerAtRiskStatus handle backend statuses safely', () => {
  assert.equal(normalizeTransformerLoadStatus('OVERLOADED'), 'OVERLOADED');
  assert.equal(normalizeTransformerLoadStatus('high_load'), 'HIGH_LOAD');
  assert.equal(normalizeTransformerLoadStatus('NORMAL'), 'NORMAL');
  assert.equal(normalizeTransformerLoadStatus('UNKNOWN'), null);
  assert.equal(normalizeTransformerLoadStatus(undefined), null);

  assert.equal(isTransformerAtRiskStatus('OVERLOADED'), true);
  assert.equal(isTransformerAtRiskStatus('HIGH_LOAD'), true);
  assert.equal(isTransformerAtRiskStatus('NORMAL'), false);
  assert.equal(isTransformerAtRiskStatus('UNEXPECTED'), false);
  assert.equal(isTransformerAtRiskStatus(null), false);
});

test('buildMockGisFeatureCollection converts mockData arrays into normalized 7-layer GeoJSON', () => {
  const collection = buildMockGisFeatureCollection({
    substations: mockDataModule.INITIAL_SUBSTATIONS,
    feeders: mockDataModule.INITIAL_FEEDERS,
    poles: mockDataModule.INITIAL_POLES,
    switches: mockDataModule.INITIAL_SWITCHES,
    conductors: mockDataModule.INITIAL_CONDUCTORS,
    transformers: mockDataModule.INITIAL_TRANSFORMERS,
    meters: mockDataModule.INITIAL_METERS,
  });
  assert.equal(collection.type, 'FeatureCollection');
  assert.ok(collection.features.length > 0);

  const layers = new Set(collection.features.map(f => f.properties?.layer));
  for (const expected of [
    'substations',
    'feeders',
    'poles',
    'switches',
    'conductors',
    'transformers',
    'meters',
  ]) {
    assert.ok(layers.has(expected), `missing mock layer: ${expected}`);
  }
});
