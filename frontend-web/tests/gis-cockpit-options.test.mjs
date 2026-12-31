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

const { buildGisLayerOptions, getNetworkTitle } = await vite.ssrLoadModule(
  '/src/components/modules/gis/gisCockpitHelpers.ts'
);

const feature = (layer, properties = {}) => ({
  type: 'Feature',
  geometry: null,
  properties: { layer, ...properties },
});

test('network title handles no substations, one substation and several substations', () => {
  assert.equal(getNetworkTitle([]), 'No network data');
  assert.equal(
    getNetworkTitle([feature('SUBSTATION', { name: 'Katubedda Grid' })]),
    'Katubedda Grid'
  );
  assert.equal(
    getNetworkTitle([feature('SUBSTATION', { name: '', code: 'GSS-01' })]),
    'GSS-01'
  );
  assert.equal(
    getNetworkTitle([
      feature('SUBSTATION', { name: 'Katubedda Grid' }),
      feature('SUBSTATION', { name: 'Moratuwa Grid' }),
    ]),
    'All areas'
  );
});

test('all seven layer options include counts from loaded GIS features', () => {
  const features = [
    feature('SUBSTATION'),
    feature('FEEDER'),
    feature('FEEDER'),
    feature('POLE'),
    feature('POLE'),
    feature('POLE'),
    feature('CONDUCTOR'),
    feature('CONDUCTOR'),
    feature('TRANSFORMER'),
    feature('SWITCH'),
    feature('SWITCH'),
    feature('METER'),
    feature('METER'),
    feature('METER'),
    feature('METER'),
  ];
  const visibleLayers = {
    substations: true,
    feeders: true,
    poles: true,
    conductors: true,
    transformers: true,
    switches: true,
    meters: true,
  };
  const options = buildGisLayerOptions(features, visibleLayers);

  assert.deepEqual(
    options.map(({ key, count }) => [key, count]),
    [
      ['substations', 1],
      ['feeders', 2],
      ['poles', 3],
      ['conductors', 2],
      ['transformers', 1],
      ['switches', 2],
      ['meters', 4],
    ]
  );
});

test('conductors are disabled with an explanation while feeders are hidden', () => {
  const options = buildGisLayerOptions([], {
    substations: true,
    feeders: false,
    poles: true,
    conductors: true,
    transformers: true,
    switches: true,
    meters: true,
  });
  const conductors = options.find(option => option.key === 'conductors');
  assert.equal(conductors.disabled, true);
  assert.equal(conductors.hint, 'Turn on Feeders to show conductors');
});
