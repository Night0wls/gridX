import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());

const { chooseInitialOrigin, findStartOrigin } = await vite.ssrLoadModule(
  '/src/components/modules/analytics/outageOrigin.ts'
);
const { EMPTY_ANALYTICS_NETWORK } = await vite.ssrLoadModule(
  '/src/components/modules/analytics/outageTraversal.ts'
);

const option = (id, code, kind) => ({ id, code, kind, label: code, group: kind, coordinates: null });
const network = {
  ...EMPTY_ANALYTICS_NETWORK,
  meters: [{ id: 'm1', code: 'MTR-1', transformerCode: 'TX-1' }],
  originOptions: [
    option('s1', 'SW-OPEN', 'SWITCH'),
    option('s2', 'SW-CLOSED', 'SWITCH'),
    option('p1', 'P-1', 'POLE'),
    option('t1', 'TX-1', 'TRANSFORMER'),
  ],
  switchDefaults: { 'SW-OPEN': 'OPEN', 'SW-CLOSED': 'CLOSED' },
};

test('an outage starts at the asset picked on the map, by id or code', () => {
  assert.equal(findStartOrigin(network, 't1').code, 'TX-1');
  assert.equal(findStartOrigin(network, 'TX-1').code, 'TX-1');
  assert.equal(findStartOrigin(network, 'p1').code, 'P-1');
});

test('a meter starts the outage at its transformer', () => {
  assert.equal(findStartOrigin(network, 'm1').code, 'TX-1');
});

test('an asset that cannot fail on its own has no start', () => {
  assert.equal(findStartOrigin(network, 'substation-1'), null);
  const orphan = { ...network, meters: [{ id: 'm2', code: 'MTR-2', transformerCode: 'GONE' }] };
  assert.equal(findStartOrigin(orphan, 'm2'), null);
});

test('without a request the current place is kept, then the first closed switch', () => {
  assert.equal(chooseInitialOrigin(network, 'P-1').code, 'P-1');
  assert.equal(chooseInitialOrigin(network, '').code, 'SW-CLOSED');
  assert.equal(chooseInitialOrigin(network, 'REMOVED').code, 'SW-CLOSED');
  assert.equal(chooseInitialOrigin(EMPTY_ANALYTICS_NETWORK, ''), null);
});
