import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { installSession } from './maintenance-fixtures.mjs';

const { Response } = globalThis;
const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
beforeEach(() => installSession());

const {
  advancePlanningDraft,
  createPlannedAsset,
  createWireConnection,
  loadInitialPlanningDraft,
  saveDraftWithFallback,
} = await vite.ssrLoadModule(
  '/src/components/modules/planning/planningService.ts'
);

const TOKEN = 'test-only';
const CODE = 'DRAFT-TEST-01';
const draft = { id: 'd1', draft_code: CODE, draft_name: 'Test', status: 'STAGED_DRAFT' };
const point = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
const live = [
  { id: 'f1', geometry: { type: 'LineString', coordinates: [[79.9, 6.79], [79.91, 6.8]] }, properties: { asset_type: 'FEEDER', code: 'F-1' } },
  { id: 'p1', geometry: point(79.9, 6.79), properties: { asset_type: 'POLE', code: 'P-1', feeder_code: 'F-1', has_transformer: false } },
  { id: 'p2', geometry: point(79.9002, 6.79), properties: { asset_type: 'POLE', code: 'P-2', feeder_code: 'F-1', has_transformer: false } },
  { id: 't1', geometry: point(79.905, 6.795), properties: { asset_type: 'TRANSFORMER', code: 'TX-LIVE', pole_code: 'P-9' } },
];
const removed = {
  id: 'gone',
  geometry: point(79.90001, 6.79),
  properties: { asset_type: 'POLE', code: 'P-REMOVED', feeder_code: 'F-1', is_draft: true, has_transformer: false },
};

function backend(t, { drafts = [draft], staged = [removed] } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: init.headers.get('Authorization'), body: init.body && JSON.parse(init.body) });
    if (url === '/api/v1/planning/drafts') return Response.json(drafts);
    if (url.startsWith('/api/v1/gis/layers')) {
      return Response.json({ features: url.includes('draft_id') ? [...live, ...staged] : live });
    }
    return Response.json(draft);
  });
  return calls;
}
const saved = calls => calls.find(call => call.method === 'PUT').body.staged_elements;
const place = (kind, lng, lat) =>
  createPlannedAsset({ draftCode: CODE, kind, position: { xPercent: 50, yPercent: 50, lng, lat } });

test('every planning request carries the login token', async t => {
  const calls = backend(t);
  await saveDraftWithFallback(CODE, { items: [], wires: [] }, TOKEN);
  assert.ok(calls.length >= 4);
  assert.ok(calls.every(call => call.auth === 'Bearer ' + TOKEN));
});

test('saving ignores poles removed since the last save', async t => {
  const calls = backend(t);
  await saveDraftWithFallback(CODE, { items: [place('switch', 79.90001, 6.79)], wires: [] }, TOKEN);
  assert.equal(saved(calls)[0].properties.pole_code, 'P-1');
});

test('two new transformers do not share a pole', async t => {
  const calls = backend(t);
  const items = [place('transformer', 79.9, 6.79), place('transformer', 79.9, 6.79)];
  await saveDraftWithFallback(CODE, { items, wires: [] }, TOKEN);
  assert.deepEqual(saved(calls).map(element => element.properties.pole_code), ['P-1', 'P-2']);
  // The API only accepts pole statuses here; new transformers default to NORMAL.
  assert.ok(saved(calls).every(element => !('status' in element.properties)));
});

test('a drawn service line decides which transformer supplies a home', async t => {
  const calls = backend(t);
  const transformer = place('transformer', 79.9, 6.79);
  const home = place('home_connection', 79.905, 6.795);
  const wire = createWireConnection(CODE, home.id, transformer.id, [], 'service_drop');
  await saveDraftWithFallback(CODE, { items: [transformer, home], wires: [wire] }, TOKEN);
  const meter = saved(calls).find(element => element.element_type === 'METER');
  assert.equal(meter.properties.transformer_code, transformer.generatedAssetId);
});

test('a home wired through a pole is supplied by the transformer on that line', async t => {
  const calls = backend(t);
  const transformer = place('transformer', 79.9, 6.79);
  const pole = place('pole', 79.904, 6.794);
  const home = place('home_connection', 79.905, 6.795);
  const wires = [
    createWireConnection(CODE, transformer.id, pole.id),
    createWireConnection(CODE, pole.id, home.id, [], 'service_drop'),
  ];
  await saveDraftWithFallback(CODE, { items: [transformer, pole, home], wires }, TOKEN);
  const meter = saved(calls).find(element => element.element_type === 'METER');
  assert.equal(meter.properties.transformer_code, transformer.generatedAssetId);
});

test('wiring a transformer to its own pole saves without an extra conductor', async t => {
  const calls = backend(t);
  const pole = place('pole', 79.95, 6.85);
  const transformer = place('transformer', 79.95, 6.85);
  const wires = [createWireConnection(CODE, transformer.id, pole.id)];
  await saveDraftWithFallback(CODE, { items: [pole, transformer], wires }, TOKEN);
  assert.deepEqual(saved(calls).map(element => element.element_type), ['POLE', 'TRANSFORMER']);
  assert.equal(saved(calls)[1].properties.pole_code, pole.generatedAssetId);
});

test('a 33kV transformer keeps its voltage after reload', async t => {
  backend(t, {
    staged: [{ id: 't2', geometry: point(79.9, 6.79), properties: { asset_type: 'TRANSFORMER', code: 'TX-2', pole_code: 'P-1', rated_kva: 250, primary_voltage_v: 33000, is_draft: true } }],
  });
  const { items } = await loadInitialPlanningDraft(CODE, TOKEN);
  assert.equal(items[0].voltageSpec, '33kV');
});

test('a failed save or approval is reported, never faked', async t => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error_code: 'STATUTORY_RULE_VIOLATION', detail: 'Blocked' }, { status: 422 })
  );
  await assert.rejects(saveDraftWithFallback(CODE, { items: [], wires: [] }, TOKEN), /STATUTORY_RULE_VIOLATION/);
  await assert.rejects(advancePlanningDraft(CODE, 'promote', TOKEN), /Blocked/);
});

test('an expired login clears the stored session', async t => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error_code: 'AUTH_TOKEN_EXPIRED', detail: 'Expired.' }, { status: 401 })
  );
  await assert.rejects(advancePlanningDraft(CODE, 'submit', TOKEN), /sign in again/);
  assert.equal(globalThis.sessionStorage.getItem('gridx.session'), null);
});

test('Planning banners show the server code and detail and keep local messages', async () => {
  const { planningErrorMessage } = await vite.ssrLoadModule(
    '/src/components/modules/planning/planningApi.ts'
  );
  const { ApiHttpError } = await vite.ssrLoadModule('/src/services/http.ts');
  const error = new ApiHttpError(409, 'Pending review.', 'INVALID_STATE_TRANSITION');
  assert.equal(planningErrorMessage(error, 'Retry'), 'INVALID_STATE_TRANSITION · Pending review.');
  assert.equal(planningErrorMessage(new Error('Offline'), 'Retry'), 'Offline');
  assert.equal(planningErrorMessage(null, 'Retry'), 'Retry');
});
