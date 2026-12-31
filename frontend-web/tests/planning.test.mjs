import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { installSession } from './maintenance-fixtures.mjs';

const { Response } = globalThis;
const viteOptions = {
  configFile: false,
  envFile: false,
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
};
const vite = await createServer(viteOptions);
after(() => vite.close());
const MODULE = '/src/components/modules/planning/';
const { SESSION_STORAGE_KEY, ApiHttpError } = await vite.ssrLoadModule('/src/services/http.ts');
const drawing = await vite.ssrLoadModule(MODULE + 'drawingService.ts');
const { fromCanvas } = await vite.ssrLoadModule(MODULE + 'NetworkEditor.tsx');
const { evaluateDraftValidation } = await vite.ssrLoadModule(MODULE + 'networkRules.ts');
const { apiFetch, planningErrorMessage, root } = await vite.ssrLoadModule(MODULE + 'planningApi.ts');

const CODE = 'DRAFT-TEST-01';
const OWNER = 'engineer-1';
const TOKEN = 'test-only';
const URL = '/api/v1' + root;
const SESSION_MS = 60_000;
const POSITION = { xPercent: 50, yPercent: 50, lng: 79.9012, lat: 6.7983 };
const EMPTY = { items: [], wires: [] };
const OWN = { draftCode: CODE, author_id: OWNER, id: 'own', ...EMPTY };
const OTHER = { ...OWN, draftCode: 'OTHER', author_id: 'engineer-2', id: 'other' };

function signIn(role = 'AREA_ENGINEER', token = TOKEN) {
  installSession(token);
  sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    role, user_id: OWNER, username: 'engineer', token_type: 'bearer',
    access_token: token, expires_at: new Date(Date.now() + SESSION_MS).toISOString(),
  }));
}
beforeEach(() => signIn());

function backend(t, drafts = [OTHER, OWN]) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer ' + TOKEN);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, url, body });
    if (init.method === 'GET') return Response.json(drafts);
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json({ ...body, id: OWN.id });
  });
  return calls;
}

const asset = (kind, options = {}) =>
  drawing.createPlannedAsset({ draftCode: CODE, kind, position: POSITION, ...options });
const link = (a, b, kind) => drawing.createWireConnection(CODE, a.id, b.id, [], kind);
const elements = (items, wires) => fromCanvas(CODE, items, wires).staged_elements;

test('engineers load only their workspaces while admins can list all', async t => {
  const calls = backend(t);
  assert.deepEqual(await drawing.listDraftsWithFallback(CODE), [OWN]);
  assert.equal((await drawing.loadInitialPlanningDraft(OTHER.draftCode)).id, OWN.id);
  signIn('SUPER_ADMIN');
  assert.deepEqual(await drawing.listDraftsWithFallback(CODE), [OTHER, OWN]);
  assert.ok(calls.every(call => call.url === URL + '?workspace=true'));
});

test('an occupied default code starts a separate empty workspace', async t => {
  const code = 'DRAFT-MRT-2026-01';
  backend(t, [{ ...OTHER, draftCode: code }]);
  const draft = await drawing.loadInitialPlanningDraft(code);
  assert.notEqual(draft.draftCode, code);
  assert.deepEqual(draft.items, []);
  assert.deepEqual(draft.wires, []);
});

test('create and delete use authenticated workspace endpoints and escape ids', async t => {
  const calls = backend(t);
  const created = await drawing.createDraftWithFallback(CODE, 'Extension');
  assert.equal(created.title, 'Extension');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, URL);
  assert.equal(calls[0].body.draftCode, CODE);
  assert.deepEqual(calls[0].body.items, []);
  assert.deepEqual(calls[0].body.wires, []);
  await drawing.deleteWorkspace('id/1', CODE);
  assert.equal(calls[1].method, 'DELETE');
  assert.equal(calls[1].url, URL + '/id%2F1');
});

test('mock draft creation, reloading and the draft list all start empty', async t => {
  const server = await createServer(viteOptions);
  t.after(() => server.close());
  server.config.env.VITE_MOCK_MODE = 'true';
  const storage = new Map();
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  for (const [name, value] of Object.entries({ localStorage, window: { localStorage } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  const local = await server.ssrLoadModule(MODULE + 'drawingService.ts');
  const created = await local.createDraftWithFallback(CODE, 'Blank drawing');
  const reopened = await local.loadInitialPlanningDraft(CODE);
  const listed = (await local.listDraftsWithFallback(CODE)).find(d => d.draftCode === CODE);
  for (const draft of [created, reopened, listed]) {
    assert.deepEqual(draft.items, []);
    assert.deepEqual(draft.wires, []);
  }
});

test('saving a revised drawing drops removed poles and preserves voltage after reload', async t => {
  const pole = asset('pole');
  const tx = asset('transformer', { voltageSpec: '33kV' });
  const drafts = [];
  const calls = backend(t, drafts);
  await drawing.saveDraftWithFallback(CODE, { items: [pole, tx], wires: [link(pole, tx)] });
  const revised = { items: [tx], wires: [] };
  assert.equal(await drawing.saveDraftWithFallback(CODE, revised), OWN.id);
  assert.deepEqual(calls[1], { method: 'PUT', url: URL + '/' + CODE, body: JSON.parse(JSON.stringify(revised)) });
  drafts.push({ ...OWN, ...calls[1].body });
  const restored = await drawing.loadInitialPlanningDraft(CODE);
  assert.equal(restored.items.length, 1);
  assert.equal(restored.items[0].voltageSpec, '33kV');
});

test('self links and reversed duplicates are ignored', () => {
  const a = asset('pole'), b = asset('pole');
  assert.equal(link(a, a), null);
  assert.equal(drawing.createWireConnection(CODE, b.id, a.id, [link(a, b)]), null);
});

test('each transformer and switch uses its wired pole without extra spans', () => {
  const a = asset('pole'), b = asset('pole'), sw = asset('switch');
  const first = asset('transformer'), second = asset('transformer');
  const rows = elements([a, b, first, second, sw], [link(first, a), link(b, second), link(sw, b)]);
  assert.deepEqual(rows.slice(2).map(row => row.properties.pole_code),
    [a.generatedAssetId, b.generatedAssetId, b.generatedAssetId]);
  assert.equal(rows.length, 5);
  assert.equal(rows[2].properties.rated_kva, first.capacityKva);
});

test('only pole spans emit conductors and retain upstream direction and voltage', () => {
  const a = asset('pole'), b = asset('pole'), c = asset('pole');
  const rows = elements([a, b, c], [link(b, a, 'mv_line'), link(a, c)]);
  assert.deepEqual(rows[0].geometry.coordinates, [POSITION.lng, POSITION.lat]);
  const spans = rows.filter(row => row.element_type === 'CONDUCTOR');
  assert.deepEqual(spans.map(({ properties: p }) =>
    [p.start_pole_code, p.end_pole_code, p.voltage_level]), [
    [b.generatedAssetId, a.generatedAssetId, '11kV'],
    [a.generatedAssetId, c.generatedAssetId, '400V_LV'],
  ]);
});

for (const viaPole of [false, true]) {
  test('a meter uses the wired transformer ' + (viaPole ? 'through a pole' : 'directly'), () => {
    const tx = asset('transformer'), pole = asset('pole'), home = asset('home_connection');
    const wires = viaPole ? [link(tx, pole), link(pole, home)] : [link(home, tx)];
    const rows = elements([asset('transformer'), tx, pole, home], wires);
    const meter = rows.find(row => row.element_type === 'METER');
    assert.equal(meter.properties.transformer_code, tx.generatedAssetId);
    assert.equal(meter.properties.contract_demand_kva, home.capacityKva);
    assert.ok(!('pole_code' in meter.properties));
    assert.ok(!rows.some(row => row.element_type === 'CONDUCTOR'));
  });
}

test('grouping retains all messages, highest severity and unknown rules', () => {
  const report = evaluateDraftValidation({
    overall: 'BLOCKED', affected_transformers: [{}], violations: [
      { rule_code: 'R-TRANS-HEADROOM-80', severity: 'WARNING_NOTICE', message: 'Headroom' },
      { rule_code: 'RULE-5-ADMD-OVERLOAD', severity: 'BLOCK_ERROR', message: 'Overload' },
      { rule_code: 'LOCAL', severity: 'WARNING_NOTICE', message: 'Local warning' },
    ],
  });
  assert.equal(report.isBlocked, true);
  assert.deepEqual(report.counts, { passed: 0, warning: 1, blocked: 1 });
  assert.match(report.rules[0].detail, /Headroom.*Overload/);
  assert.match(report.rules[1].detail, /Local warning/);
});

test('a passing preview presents measured span, voltage match and drop', () => {
  const report = evaluateDraftValidation({
    overall: 'PASS', affected_transformers: [], violations: [],
    max_span_meters: 31.3, voltage_drop_pct: 2.5,
  });
  assert.equal(report.isBlocked, false);
  assert.equal(report.counts.passed, 3);
  assert.match(report.rules[0].detail, /31\.3 m/);
  assert.match(report.rules.at(-1).detail, /2\.50%/);
});

test('a failed save and approval are propagated without fake success', async t => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error_code: 'INVALID_STATE_TRANSITION', detail: 'Pending.' }, { status: 409 }));
  await assert.rejects(drawing.saveDraftWithFallback(CODE, EMPTY), { status: 409 });
  await assert.rejects(apiFetch(root + '/own/promote', 'POST'), { status: 409 });
  await assert.rejects(drawing.promoteDraftWithFallback(CODE, [], []), /review first/);
});

test('missing and mock sessions cannot send real Planning requests', async t => {
  const calls = backend(t);
  installSession(null);
  await assert.rejects(apiFetch(root), /AUTH_TOKEN_MISSING/);
  signIn('AREA_ENGINEER', 'mock-token');
  await assert.rejects(apiFetch(root), /AUTH_TOKEN_MISSING/);
  assert.equal(calls.length, 0);
});

test('a server-expired login clears the stored session', async t => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error_code: 'AUTH_TOKEN_EXPIRED', detail: 'Expired.' }, { status: 401 }));
  await assert.rejects(apiFetch(root), { status: 401 });
  assert.equal(sessionStorage.getItem(SESSION_STORAGE_KEY), null);
});

test('Planning banners display the server code and keep local fallback messages', () => {
  const error = new ApiHttpError(409, 'Pending review.', 'INVALID_STATE_TRANSITION');
  assert.equal(planningErrorMessage(error, 'Retry'), 'INVALID_STATE_TRANSITION · Pending review.');
  assert.equal(planningErrorMessage(new Error('Offline'), 'Retry'), 'Offline');
  assert.equal(planningErrorMessage(null, 'Retry'), 'Retry');
});

const rules = await vite.ssrLoadModule(MODULE + 'drawingRules.ts');

test('the approved overlay only contains assets promoted by the opened draft', () => {
  const feature = (id, draft_id, is_draft = false) => ({ id, properties: { draft_id, is_draft } });
  const base = feature('live', null);
  const own = feature('promoted', 'opened');
  const other = feature('another promotion', 'different');
  const staged = feature('staged', 'pending', true);
  const hidden = feature('hidden', 'different', true);
  const layer = [base, own, other, staged, hidden];
  assert.deepEqual(rules.networkOverlayFeatures(layer, 'opened', true), [own]);
  assert.deepEqual(rules.networkOverlayFeatures(layer, 'empty', true), []);
  assert.deepEqual(rules.networkOverlayFeatures(layer, 'pending', false), [base, own, other, staged]);
});

test('auto-connect uses a live pole as a reference and preserves the feeder and span properties', () => {
  const [live] = rules.liveSources([
    { id: 'pole', properties: { asset_type: 'POLE', code: 'P-105', feeder_code: 'F1', is_draft: false },
      geometry: { type: 'Point', coordinates: [79.9010, 6.7981] } },
    { id: 'line', properties: { asset_type: 'CONDUCTOR', end_pole_code: 'P-105', voltage_level: '400V_LV' } },
  ]);
  const pole = { ...asset('pole', { sourceAssetId: live.id }), feederCode: live.feederCode };
  const wire = { ...link(live, pole), voltage: live.voltageSpec, conductorType: 'ABC_50MM' };
  const snapshot = { items: [live, pole], wires: [wire] };
  const rows = elements(snapshot.items, snapshot.wires);
  assert.deepEqual(rows.map(r => r.element_type), ['POLE', 'CONDUCTOR']);
  assert.equal(rows[0].properties.feeder_code, 'F1');
  assert.equal(rows[1].properties.start_pole_code, 'P-105');
  assert.equal(rows[1].properties.voltage_level, '400V_LV');
  assert.equal(rows[1].properties.conductor_type, 'ABC_50MM');
  assert.ok(rules.connectedPoles(snapshot).has(pole.id));
  assert.ok(!rules.connectedPoles({ ...snapshot, wires: [] }).has(pole.id));
  assert.ok(Math.abs(rules.metres(live.position, pole.position) - 31.34) < 0.1);
  assert.equal(rules.placementOptions(live, snapshot)['add-transformer'], false);
});

test('dock enforces mounting and supply order, and branch removal preserves siblings', () => {
  const start = { ...asset('pole', {voltageSpec: '11kV'}), liveReference: true, status: 'approved' };
  const a = asset('pole', { sourceAssetId: start.id, voltageSpec: '11kV' });
  const b = asset('pole', { sourceAssetId: start.id });
  const tx = asset('transformer', { sourceAssetId: a.id });
  const meter = asset('home_connection', { sourceAssetId: tx.id });
  const wires = [link(start, a), link(start, b), link(a, tx), link(tx, meter, 'service_drop')];
  const snapshot = { items: [start, a, b, tx, meter], wires };
  assert.equal(rules.placementOptions(undefined, snapshot)['add-pole'], false);
  assert.equal(rules.placementOptions(a, snapshot)['add-transformer'], false);
  assert.equal(rules.placementOptions(a, snapshot)['connect-home'], false);
  assert.equal(rules.placementOptions(tx, snapshot)['connect-home'], true);
  assert.deepEqual(rules.removeBranch(snapshot, wires[0].id), {items:[start,b], wires:[wires[1]]});
  assert.equal(snapshot.items.length, 5);
});

test('submission and approval stay locked for incomplete or inconsistent reports', () => {
  for (const overall of ['WAITING', 'CHECKING', 'BLOCKED', 'WARNING'])
    assert.equal(rules.passed({overall, violations:[]}), false);
  assert.equal(rules.passed(null), false);
  assert.equal(rules.passed({overall:'PASS', violations:[{}]}), false);
  assert.equal(rules.passed({overall:'PASS', violations:[]}), true);
});

const notices = [
  ['R-ROAD-CLEARANCE', 'ROAD_CROSSING', 'Check clearance on Main Street.'],
  ['R-CONDUCTOR-CROSSING', 'CONDUCTOR_CROSSING', 'Verify span separation.'],
  ['R-ROAD-CLEARANCE', 'OUTSIDE_ROAD_MAP', 'Verify crossings outside the road map.'],
].map(([rule_code, spatial_check, message]) => ({
  rule_code, severity: 'WARNING_NOTICE', message, details: { spatial_check },
}));

test('only the three field-review notices unlock a warning report, alone or together', () => {
  const allowed = (...violations) => rules.passed({ overall: 'WARNING', violations });
  for (const notice of notices) {
    assert.equal(allowed(notice), true);
    assert.equal(allowed({ ...notice, severity: 'BLOCK_ERROR' }), false);
  }
  assert.equal(allowed(...notices), true);
  assert.equal(rules.passed({ overall: 'BLOCKED', violations: notices }), false);
  for (const extra of [
    { ...notices[0], details: { spatial_check: 'ROAD_MAP_UNAVAILABLE' } },
    { rule_code: 'R-MAX-SPAN-45M', severity: 'WARNING_NOTICE' },
    { rule_code: 'PLANNING-TX-DEMAND', severity: 'WARNING_NOTICE' },
    { rule_code: 'PLANNING-DISCONNECTED', severity: 'BLOCK_ERROR' },
    { rule_code: 'LOCAL', severity: 'WARNING_NOTICE', details: null },
  ]) assert.equal(allowed(...notices, extra), false);
});

test('the approver sees each field-review message and the original warning status', async () => {
  const { DraftReport } = await vite.ssrLoadModule(MODULE + 'NetworkPanel.tsx');
  const draft = {
    draft_code: 'DRF-0001', status: 'PENDING_APPROVAL', draft_name: 'North LV extension',
    feasibility: { overall: 'WARNING', affected_transformers: [], violations: notices },
  };
  const html = renderToStaticMarkup(createElement(DraftReport, { draft }));
  assert.match(html, />WARNING</);
  for (const notice of notices) assert.ok(html.includes(notice.message));
});

test('drawing properties keep live equipment read-only and show the selected draft value', async () => {
  const { DrawingProperties } = await vite.ssrLoadModule(MODULE + 'DrawingProperties.tsx');
  const render = target => renderToStaticMarkup(createElement(DrawingProperties, { target, ...EMPTY }));
  const pole = asset('pole');
  const live = render({ ...pole, liveReference: true });
  assert.match(live, /Read only/);
  assert.doesNotMatch(live, /Apply changes|name="value"/);
  assert.match(render({ ...pole, poleType: 'WOODEN' }), /selected="">WOODEN/);
  assert.match(render({ ...asset('switch'), switchState: 'OPEN' }), /selected="">OPEN/);
  assert.match(render(asset('transformer', { capacityKva: 100 })), /Rating .*value="100"/);
  assert.match(render(asset('home_connection', { capacityKva: 5 })), /Contract demand .*value="5"/);
  assert.match(render({ ...link(pole, asset('pole')), conductorType: 'COPPER' }), /selected="">COPPER/);
});

test('drawing markers respect zoom, visible layers and selection while spans retain distances', async () => {
  const { DrawingMarkers } = await vite.ssrLoadModule(MODULE + 'DrawingMarkers.tsx');
  const { DrawingSpans } = await vite.ssrLoadModule(MODULE + 'DrawingSpans.tsx');
  const live = { ...asset('pole'), liveReference: true, status: 'approved',
    position: { ...POSITION, lng: 79.901, lat: 6.7981 } };
  const pole = asset('pole');
  const map = {
    all: new Map([[live.id, live], [pole.id, pole]]), visible: () => true,
    positions: new Map([[live.id, { x: 50, y: 60 }], [pole.id, { x: 120, y: 100 }]]),
    width: 200, height: 160, zoom: 14,
  };
  const markers = overrides => renderToStaticMarkup(createElement(DrawingMarkers, {
    map: { ...map, ...overrides }, selectedId: pole.id, activeTool: 'select',
  }));
  assert.ok(markers().includes(live.generatedAssetId));
  assert.ok(!markers({ zoom: 13 }).includes(live.generatedAssetId));
  assert.match(markers(), /aria-pressed="true"/);
  assert.match(markers(), /Drag to move/);
  assert.doesNotMatch(markers({ visible: () => false }), /<button/);
  const wires = [link(live, pole)];
  const spans = showConductors => renderToStaticMarkup(
    createElement(DrawingSpans, { map, wires, showConductors, selectable: true })
  );
  assert.match(spans(true), /31\.3 m/);
  assert.doesNotMatch(spans(false), /<line/);
});
