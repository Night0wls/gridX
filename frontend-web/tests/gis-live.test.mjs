import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());

const { featureToSearchAsset, normalizeGeoJson } = await vite.ssrLoadModule(
  '/src/components/modules/gis/gisHelpers.ts'
);
const normalize = (asset_type, properties, geometry = null) =>
  normalizeGeoJson({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', id: 'id-1', geometry, properties: { asset_type, ...properties } }],
  }).features[0];

test('feeders get the voltage_level used for map colours and filters', () => {
  const feeder = normalize('FEEDER', { code: 'F-1', voltage_kv: 11 });
  assert.equal(feeder.properties.layer, 'feeders');
  assert.equal(feeder.properties.voltage_level, '11kV');
});

test('meters stay searchable by customer name', () => {
  const meter = featureToSearchAsset(
    normalize('METER', { code: 'M-1', customer_name: 'Katubedda Hospital' }, { type: 'Point', coordinates: [79.9, 6.79] })
  );
  assert.equal(meter.name, 'Katubedda Hospital');
  assert.deepEqual(meter.coordinates, [79.9, 6.79]);
  assert.equal(meter.id, 'id-1');
});

test('the map, cockpit and topbar search never import sample data unconditionally', () => {
  const root = new URL('../src/', import.meta.url);
  const gis = new URL('components/modules/gis/', root);
  const files = [new URL('App.tsx', root), ...readdirSync(gis).map(name => new URL(name, gis))];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    if (file.pathname.endsWith('/useLiveGisLayers.ts')) {
      assert.doesNotMatch(content, /^import\s+.*mockData/m, file.pathname);
      assert.match(
        content,
        /if\s*\(\s*import\.meta\.env\.VITE_MOCK_MODE\s*===\s*'true'\s*\)/,
        file.pathname
      );
      continue;
    }
    assert.doesNotMatch(content, /mockData|INITIAL_[A-Z]+/, file.pathname);
  }
});
