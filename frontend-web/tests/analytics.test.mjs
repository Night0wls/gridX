import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());

const {
  parseGisLayersToAnalyticsNetwork,
  getPhaseUnbalanceSeverity,
  defaultFaultTypeForKind,
  EMPTY_ANALYTICS_NETWORK,
} = await vite.ssrLoadModule(
  '/src/components/modules/analytics/outageTraversal.ts'
);
const {
  buildAllOutageCollections,
  computeNetworkBounds,
  computeSafeFitPadding,
  formatVoltageLabel,
} = await vite.ssrLoadModule(
  '/src/components/modules/analytics/outageMapGeoJson.ts'
);
const {
  buildNodeTooltipHtml,
  buildMeterTooltipHtml,
  buildConductorArrowSvg,
  getSimulationModeBannerInfo,
} = await vite.ssrLoadModule(
  '/src/components/modules/analytics/outageMapTooltips.ts'
);
const {
  createBaseMapStyle,
  applyBasemapMode,
  isDarkBasemap,
  BASEMAP_OPTIONS,
} = await vite.ssrLoadModule('/src/components/common/mapBasemaps.ts');
const {
  registerOutageSourcesAndLayers,
  updateLabelContrastForBasemap,
} = await vite.ssrLoadModule(
  '/src/components/modules/analytics/outageMapLayers.ts'
);
const { api } = await vite.ssrLoadModule('/src/services/api.ts');
const { ApiHttpError } = await vite.ssrLoadModule('/src/services/http.ts');
const { saveSession } = await vite.ssrLoadModule('/src/services/authService.ts');

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: createMemoryStorage(),
    configurable: true,
    writable: true,
  });
});

const SAMPLE_GIS_LAYERS = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'sub-1',
      geometry: { type: 'Point', coordinates: [79.8997, 6.7969] },
      properties: { asset_type: 'SUBSTATION', code: 'GSS-KATUBEDDA', is_draft: false },
    },
    {
      type: 'Feature',
      id: 'pole-103',
      geometry: { type: 'Point', coordinates: [79.9004, 6.7975] },
      properties: { asset_type: 'POLE', code: 'P-103', feeder_code: '11kV-F04', is_draft: false },
    },
    {
      type: 'Feature',
      id: 'pole-104',
      geometry: { type: 'Point', coordinates: [79.9007, 6.7978] },
      properties: { asset_type: 'POLE', code: 'P-104', feeder_code: '11kV-F04', is_draft: false },
    },
    {
      type: 'Feature',
      id: 'sw-abs03',
      geometry: { type: 'Point', coordinates: [79.9004, 6.7975] },
      properties: {
        asset_type: 'SWITCH',
        code: 'ABS-03',
        pole_code: 'P-103',
        switch_type: 'AIR_BREAK_SWITCH',
        normal_state: 'CLOSED',
        current_state: 'CLOSED',
        is_draft: false,
      },
    },
    {
      type: 'Feature',
      id: 'tx-0482',
      geometry: { type: 'Point', coordinates: [79.9007, 6.7978] },
      properties: {
        asset_type: 'TRANSFORMER',
        code: 'DT-0482',
        pole_code: 'P-104',
        feeder_code: '11kV-F04',
        rated_kva: 160,
        load_status: 'NORMAL',
        is_draft: false,
      },
    },
    {
      type: 'Feature',
      id: 'cond-103-104',
      geometry: {
        type: 'LineString',
        coordinates: [
          [79.9004, 6.7975],
          [79.9007, 6.7978],
        ],
      },
      properties: {
        asset_type: 'CONDUCTOR',
        code: 'SPAN-103-104',
        voltage_level: '11kV',
        is_draft: false,
      },
    },
    {
      type: 'Feature',
      id: 'mtr-902',
      geometry: { type: 'Point', coordinates: [79.9008, 6.7976] },
      properties: {
        asset_type: 'METER',
        code: 'MTR-902',
        meter_no: 'MTR-902',
        customer_name: 'Katubedda Medical Clinic',
        transformer_code: 'DT-0482',
        is_critical: true,
        is_draft: false,
      },
    },
  ],
  metadata: {
    feature_count: 7,
    bbox_applied: false,
    voltage_filter: null,
    draft_id: null,
    generated_at: '2026-12-23T11:10:00Z',
  },
};

test('parseGisLayersToAnalyticsNetwork parses live GeoJSON layers without mock data', () => {
  const network = parseGisLayersToAnalyticsNetwork(SAMPLE_GIS_LAYERS);

  assert.equal(network.substations.length, 1);
  assert.equal(network.poles.length, 2);
  assert.equal(network.switches.length, 1);
  assert.equal(network.transformers.length, 1);
  assert.equal(network.conductors.length, 1);
  assert.equal(network.meters.length, 1);
  assert.equal(network.totalAssets, 5); // poles + switches + transformers + meters
  assert.equal(network.switchDefaults['ABS-03'], 'CLOSED');
  assert.deepEqual(network.transformerCoordsByCode['DT-0482'], [79.9007, 6.7978]);
  assert.equal(network.originOptions[0].code, 'ABS-03');
  assert.equal(network.originOptions[0].kind, 'SWITCH');
  assert.equal(defaultFaultTypeForKind('SWITCH'), 'AIR_BREAK_SWITCH_OPEN');
  assert.equal(defaultFaultTypeForKind('TRANSFORMER'), 'TRANSFORMER_FAILURE');
});

test('buildAllOutageCollections renders isolation polygon, outage flags, and pruned switch halos', () => {
  const network = parseGisLayersToAnalyticsNetwork(SAMPLE_GIS_LAYERS);
  const traceResult = {
    status: 'ISOLATED',
    fault_origin: 'P-103',
    fault_origin_kind: 'POLE',
    fault_type: 'CONDUCTOR_FAULT',
    fault_origin_coordinates: [79.9004, 6.7975],
    draft_id: null,
    root_pole: 'P-103',
    isolated_switches: [],
    pruned_switches: ['ABS-03'],
    downstream_poles: ['P-103'],
    downstream_conductors: ['SPAN-103-104'],
    isolated_transformers: ['DT-0482'],
    total_affected_customers: 1,
    critical_facilities_count: 1,
    aggregate_contract_demand_kva: 45,
    admd_interrupted_load_kva: 18,
    estimated_unserved_energy_kwh_per_hour: 16.2,
    affected_meters: [
      {
        meter_no: 'MTR-902',
        account_no: 'ACC-1002',
        customer_name: 'Katubedda Medical Clinic',
        priority_level: 'HIGH_PRIORITY_HOSPITAL',
        is_critical: true,
        contract_demand_kva: 45,
        connected_transformer: 'DT-0482',
        coordinates: [79.9008, 6.7976],
      },
    ],
    isolation_polygon: [
      [79.9002, 6.7973],
      [79.9012, 6.7973],
      [79.9012, 6.7984],
      [79.9002, 6.7984],
      [79.9002, 6.7973],
    ],
  };

  const collections = buildAllOutageCollections({
    network,
    traceResult,
    layers: {
      transformers: true,
      poles: true,
      meters: true,
      switches: true,
      feeders: true,
      conductors: true,
    },
    switchStates: { 'ABS-03': 'OPEN' },
    selectedOriginCode: 'P-103',
  });

  assert.equal(collections.zone.features.length, 1);
  assert.equal(collections.zone.features[0].geometry.type, 'Polygon');

  const abs03Node = collections.nodes.features.find(
    (f) => f.properties.code === 'ABS-03'
  );
  assert.equal(abs03Node?.properties.is_open_switch, true);
  assert.equal(abs03Node?.properties.is_pruned_switch, true);

  const meterNode = collections.meters.features.find(
    (f) => f.properties.code === 'MTR-902'
  );
  assert.equal(meterNode?.properties.is_outage, true);
  assert.equal(meterNode?.properties.is_critical, true);
});

test('api.runOutageTrace forwards switch_overrides and draft_id without mock fallback', async (t) => {
  saveSession({
    access_token: 'eng-jwt',
    token_type: 'bearer',
    role: 'AREA_ENGINEER',
    username: 'kavindu_engineer',
    user_id: 'u-2',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });

  let sentBody = null;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    sentBody = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({
        status: 'NO_CUSTOMER_IMPACT',
        fault_origin: 'P-101',
        fault_origin_kind: 'POLE',
        fault_type: 'CONDUCTOR_FAULT',
        fault_origin_coordinates: [79.8998, 6.797],
        draft_id: '8a41d2c6-1f0b-4c3e-9a77-5e2d0b9c3f18',
        root_pole: 'P-101',
        isolated_switches: [],
        pruned_switches: ['ABS-03'],
        downstream_poles: ['P-101', 'P-102', 'P-103'],
        downstream_conductors: ['SPAN-101-102', 'SPAN-102-103'],
        isolated_transformers: [],
        total_affected_customers: 0,
        critical_facilities_count: 0,
        aggregate_contract_demand_kva: 0,
        admd_interrupted_load_kva: 0,
        estimated_unserved_energy_kwh_per_hour: 0,
        affected_meters: [],
        isolation_polygon: [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  const res = await api.runOutageTrace('P-101', 'CONDUCTOR_FAULT', {
    draftId: '8a41d2c6-1f0b-4c3e-9a77-5e2d0b9c3f18',
    switchOverrides: { 'ABS-03': 'OPEN' },
  });

  assert.deepEqual(sentBody, {
    fault_origin_id: 'P-101',
    fault_type: 'CONDUCTOR_FAULT',
    draft_id: '8a41d2c6-1f0b-4c3e-9a77-5e2d0b9c3f18',
    switch_overrides: { 'ABS-03': 'OPEN' },
  });
  assert.deepEqual(res.pruned_switches, ['ABS-03']);

  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        detail: 'Switch ABS-99 not found.',
        error_code: 'ENTITY_NOT_FOUND',
      }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    )
  );

  await assert.rejects(
    () =>
      api.runOutageTrace('P-101', 'CONDUCTOR_FAULT', {
        switchOverrides: { 'ABS-99': 'OPEN' },
      }),
    (err) => err instanceof ApiHttpError && err.status === 404
  );
});

test('api.getTransformerOverload sends query params and phase unbalance threshold classifies > 15%', async (t) => {
  let capturedUrl = '';
  t.mock.method(globalThis, 'fetch', async (url) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        transformers: [],
        summary: {
          total_monitored: 0,
          normal_count: 0,
          high_load_count: 0,
          overloaded_count: 0,
          headroom_threshold_pct: 80,
          generated_at: '2026-12-23T11:10:00Z',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });

  await api.getTransformerOverload({
    draftId: 'draft-123',
    loadStatus: 'OVERLOADED',
  });
  assert.equal(
    capturedUrl,
    '/api/v1/analytics/transformers/overload?draft_id=draft-123&load_status=OVERLOADED'
  );

  assert.equal(getPhaseUnbalanceSeverity(18.4), 'WARNING');
  assert.equal(getPhaseUnbalanceSeverity(15.0), 'NORMAL');
  assert.equal(getPhaseUnbalanceSeverity(3.5), 'NORMAL');
  assert.equal(getPhaseUnbalanceSeverity(null), 'UNKNOWN');
});

test('P0.1 mapBasemaps builds desaturated muted default and switches basemap layers in-place', () => {
  const mutedStyle = createBaseMapStyle('muted');
  assert.equal(BASEMAP_OPTIONS.length, 4);

  const mutedLayer = mutedStyle.layers.find((l) => l.id === 'basemap-muted');
  const streetsLayer = mutedStyle.layers.find((l) => l.id === 'basemap-streets');
  const satLayer = mutedStyle.layers.find((l) => l.id === 'basemap-satellite');
  const darkLayer = mutedStyle.layers.find((l) => l.id === 'basemap-dark');

  assert.equal(mutedLayer?.layout?.visibility, 'visible');
  assert.equal(mutedLayer?.paint?.['raster-saturation'], -0.8);
  assert.equal(streetsLayer?.layout?.visibility, 'none');
  assert.equal(satLayer?.layout?.visibility, 'none');
  assert.equal(darkLayer?.layout?.visibility, 'none');

  assert.equal(isDarkBasemap('muted'), false);
  assert.equal(isDarkBasemap('streets'), false);
  assert.equal(isDarkBasemap('satellite'), true);
  assert.equal(isDarkBasemap('dark'), true);

  const layoutCalls = new Map();
  const paintCalls = new Map();
  const mockMap = {
    getLayer: () => ({}),
    setLayoutProperty: (id, prop, val) => layoutCalls.set(`${id}:${prop}`, val),
    setPaintProperty: (id, prop, val) => paintCalls.set(`${id}:${prop}`, val),
  };

  applyBasemapMode(mockMap, 'dark');
  assert.equal(layoutCalls.get('basemap-dark:visibility'), 'visible');
  assert.equal(layoutCalls.get('basemap-muted:visibility'), 'none');
  assert.equal(paintCalls.get('basemap-bg:background-color'), '#0F172A');
});

test('P0.3 computeNetworkBounds & computeSafeFitPadding frame full network and handle edge cases', () => {
  assert.equal(computeNetworkBounds(EMPTY_ANALYTICS_NETWORK), null);

  const network = parseGisLayersToAnalyticsNetwork(SAMPLE_GIS_LAYERS);
  const bounds = computeNetworkBounds(network);
  assert.ok(bounds);
  assert.deepEqual(bounds[0], [79.8997, 6.7969]);
  assert.deepEqual(bounds[1], [79.9008, 6.7978]);

  // Single-point degenerate network expands smoothly instead of 0-area bbox
  const singlePointNetwork = {
    ...EMPTY_ANALYTICS_NETWORK,
    poles: [
      { id: 'p-1', code: 'P-1', coordinates: [79.9, 6.79], isDraft: false },
    ],
  };
  const singleBounds = computeNetworkBounds(singlePointNetwork);
  assert.ok(singleBounds);
  assert.ok(singleBounds[1][0] > singleBounds[0][0]);
  assert.ok(singleBounds[1][1] > singleBounds[0][1]);

  // Desktop vs narrow viewport padding safety
  const desktopOpen = computeSafeFitPadding(1440, 900, true);
  assert.deepEqual(desktopOpen, { left: 290, right: 390, top: 76, bottom: 56 });

  const desktopWithBanner = computeSafeFitPadding(1440, 900, true, true);
  assert.equal(desktopWithBanner.top, 112);

  const desktopClosed = computeSafeFitPadding(1440, 900, false);
  assert.equal(desktopClosed.right, 48);

  const narrow = computeSafeFitPadding(480, 360, true);
  assert.ok(narrow.left + narrow.right < 480);
  assert.ok(narrow.top + narrow.bottom < 360);
});

test('P1.5 & P1.6 GeoJSON includes mounted asset offsets, voltage labels, enriched metrics, and XSS-safe tooltips', () => {
  const network = parseGisLayersToAnalyticsNetwork(SAMPLE_GIS_LAYERS);
  const overloadReport = {
    transformers: [
      {
        id: 'tx-0482',
        code: 'DT-0482',
        pole_code: 'P-104',
        feeder_code: '11kV-F04',
        rated_kva: 160,
        connected_customers: 3,
        total_contract_kva: 130,
        dynamic_admd_load_kva: 52,
        utilization_pct: 32.5,
        thermal_headroom_kva: 108,
        load_status: 'NORMAL',
        phase_unbalance_pct: 4.2,
        oil_temp_celsius: 46.5,
        critical_loads: ['MTR-902'],
      },
    ],
    summary: {
      total_monitored: 1,
      normal_count: 1,
      high_load_count: 0,
      overloaded_count: 0,
      headroom_threshold_pct: 80,
      generated_at: '2026-12-23T11:10:00Z',
    },
  };

  const collections = buildAllOutageCollections({
    network,
    traceResult: null,
    overloadReport,
    layers: {
      transformers: true,
      poles: true,
      meters: true,
      switches: true,
      feeders: true,
      conductors: true,
    },
    switchStates: { 'ABS-03': 'OPEN' },
    switchOverrides: { 'ABS-03': 'OPEN' },
    selectedOriginCode: 'ABS-03',
  });

  const conductor = collections.conductors.features[0];
  assert.equal(conductor.properties.voltage_label, '11kV');
  assert.equal(formatVoltageLabel('400V_LV'), '400V LV');
  assert.equal(formatVoltageLabel('33kV'), '33kV');
  assert.ok(buildConductorArrowSvg('#D97706', '#FFFFFF').includes('<svg'));

  const abs03 = collections.nodes.features.find(
    (f) => f.properties.code === 'ABS-03'
  );
  assert.equal(abs03?.properties.is_mounted_switch, true);
  assert.equal(abs03?.properties.is_overridden, true);

  const tx0482 = collections.nodes.features.find(
    (f) => f.properties.code === 'DT-0482'
  );
  assert.equal(tx0482?.properties.is_mounted_transformer, true);
  assert.equal(tx0482?.properties.dynamic_admd_load_kva, 52);
  assert.equal(tx0482?.properties.utilization_pct, 32.5);

  const txHtml = buildNodeTooltipHtml(tx0482.properties);
  assert.ok(txHtml.includes('DT-0482'));
  assert.ok(txHtml.includes('52.0 / 160 kVA (32.5%)'));

  const swHtml = buildNodeTooltipHtml(abs03.properties);
  assert.ok(swHtml.includes('OPEN'));
  assert.ok(swHtml.includes('OVERRIDE'));

  const meterHtml = buildMeterTooltipHtml({
    code: 'MTR-902',
    customer_name: '<script>alert(1)</script> Clinic',
    transformer_code: 'DT-0482',
    contract_demand_kva: 45,
    priority_level: 'HIGH_PRIORITY_HOSPITAL',
    is_critical: true,
    is_outage: true,
    is_draft: true,
  });
  assert.ok(!meterHtml.includes('<script>'));
  assert.ok(meterHtml.includes('&lt;script&gt;'));
  assert.ok(meterHtml.includes('HOSPITAL • CRITICAL'));
  assert.ok(meterHtml.includes('45.0 kVA'));
  assert.ok(meterHtml.includes('DRAFT'));
});

test('P1.5 & P1.6 MapLibre style passes validateStyleMin with line-center arrows/labels, split pruned halos, and non-overlapping mounted labels', () => {
  const style = createBaseMapStyle('muted');
  const fakeMap = {
    addSource(id, spec) {
      style.sources[id] = spec;
    },
    addLayer(layer) {
      style.layers.push(layer);
    },
  };
  registerOutageSourcesAndLayers(fakeMap, false);

  const specErrors = validateStyleMin(style);
  assert.deepEqual(specErrors, []);

  const arrowsLayer = style.layers.find((l) => l.id === 'analytics-conductor-arrows');
  assert.equal(arrowsLayer?.layout?.['symbol-placement'], 'line-center');
  assert.equal(arrowsLayer?.layout?.['icon-rotation-alignment'], 'map');
  assert.equal(arrowsLayer?.layout?.['icon-keep-upright'], false);

  const voltageLabelLayer = style.layers.find((l) => l.id === 'analytics-conductor-labels');
  assert.equal(voltageLabelLayer?.layout?.['symbol-placement'], 'line-center');
  assert.equal(voltageLabelLayer?.layout?.['text-keep-upright'], true);

  const prunedBase = style.layers.find((l) => l.id === 'analytics-pruned-halo-base');
  const prunedMounted = style.layers.find((l) => l.id === 'analytics-pruned-halo-mounted');
  assert.deepEqual(prunedBase?.paint?.['circle-translate'], [0, 0]);
  assert.deepEqual(prunedMounted?.paint?.['circle-translate'], [17, 13]);
  assert.equal(prunedMounted?.minzoom, 13.5);

  const metersLayer = style.layers.find((l) => l.id === 'analytics-meters-layer');
  assert.equal(metersLayer?.minzoom, 14.5);

  const assetLabels = style.layers.find((l) => l.id === 'analytics-labels');
  assert.ok(Array.isArray(assetLabels?.layout?.['text-anchor']));
  assert.ok(JSON.stringify(assetLabels?.layout?.['text-anchor']).includes('bottom'));

  // Basemap contrast update switches label colors for dark/satellite vs muted/streets
  const paintUpdates = new Map();
  const contrastMap = {
    getLayer: (id) => style.layers.find((l) => l.id === id),
    setPaintProperty: (id, prop, val) => paintUpdates.set(`${id}:${prop}`, val),
  };
  updateLabelContrastForBasemap(contrastMap, 'satellite');
  assert.equal(paintUpdates.get('analytics-labels:text-color'), '#F8FAFC');
  assert.equal(paintUpdates.get('analytics-conductor-labels:text-halo-color'), '#0F172A');
});

test('P1.7 getSimulationModeBannerInfo handles live, overrides, draft, and combined states', () => {
  const idle = getSimulationModeBannerInfo({
    switchOverrides: {},
    selectedDraftId: null,
  });
  assert.equal(idle.isActive, false);

  const oneOverride = getSimulationModeBannerInfo({
    switchOverrides: { 'ABS-03': 'OPEN' },
    selectedDraftId: null,
  });
  assert.equal(oneOverride.isActive, true);
  assert.equal(oneOverride.tone, 'amber');
  assert.equal(
    oneOverride.summary,
    'What-if: 1 switch changed. The real network is not affected.'
  );

  const twoOverrides = getSimulationModeBannerInfo({
    switchOverrides: { 'ABS-03': 'OPEN', 'ABS-04': 'CLOSED' },
    selectedDraftId: null,
  });
  assert.ok(twoOverrides.summary.includes('2 switches changed'));

  const draftOnly = getSimulationModeBannerInfo({
    switchOverrides: {},
    selectedDraftId: '8a41d2c6-1f0b-4c3e-9a77-5e2d0b9c3f18',
    draftLabel: 'DRF-0001',
  });
  assert.equal(draftOnly.isActive, true);
  assert.equal(draftOnly.tone, 'blue');
  assert.equal(
    draftOnly.summary,
    'What-if: plan DRF-0001 included. The real network is not affected.'
  );

  const both = getSimulationModeBannerInfo({
    switchOverrides: { 'ABS-03': 'OPEN' },
    selectedDraftId: '8a41d2c6-1f0b-4c3e-9a77-5e2d0b9c3f18',
    draftLabel: 'DRF-0001',
  });
  assert.equal(both.isActive, true);
  assert.equal(both.tone, 'amber');
  assert.equal(
    both.summary,
    'What-if: plan DRF-0001 included, 1 switch changed. The real network is not affected.'
  );
});
