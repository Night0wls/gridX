import type * as maplibregl from 'maplibre-gl';
import { isDarkBasemap, type BasemapId } from '../../common/mapBasemaps';
import { EMPTY_COLLECTION } from './outageMapGeoJson';

function addPrunedHaloLayer(
  map: maplibregl.Map,
  id: string,
  filter: maplibregl.FilterSpecification,
  translate: [number, number]
): void {
  map.addLayer({
    id,
    type: 'circle',
    source: 'analytics-nodes',
    filter,
    minzoom: 13.5,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 9, 16, 17],
      'circle-color': '#F59E0B',
      'circle-opacity': 0.25,
      'circle-stroke-width': 2.5,
      'circle-stroke-color': '#D97706',
      'circle-translate': translate,
    },
  });
}

function addOriginHaloLayer(
  map: maplibregl.Map,
  id: string,
  filter: maplibregl.FilterSpecification,
  translate: [number, number]
): void {
  map.addLayer({
    id,
    type: 'circle',
    source: 'analytics-nodes',
    filter,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 14, 16, 24],
      'circle-color': '#EF4444',
      'circle-opacity': 0.28,
      'circle-stroke-width': 3,
      'circle-stroke-color': '#DC2626',
      'circle-translate': translate,
    },
  });
}

export function registerOutageSourcesAndLayers(
  map: maplibregl.Map,
  darkMode: boolean
): void {
  const geoJsonSources = [
    'analytics-conductors',
    'analytics-nodes',
    'analytics-meters',
  ];
  for (const id of geoJsonSources) {
    map.addSource(id, { type: 'geojson', data: EMPTY_COLLECTION as never });
  }

  // The backend's isolation_polygon is a padded bounding box, so it also covers
  // customers who still have power. It is not drawn: the red lines show the outage.

  // Energized & de-energized conductors with zoom-scaled line widths
  map.addLayer({
    id: 'analytics-conductors-energized',
    type: 'line',
    source: 'analytics-conductors',
    filter: ['==', ['get', 'is_outage'], false],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': [
        'match',
        ['get', 'voltage_level'],
        '33kV',
        '#DC2626',
        '11kV',
        '#D97706',
        '400V_LV',
        '#0D9488',
        '#64748B',
      ],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 2.5, 16, 3.5],
      'line-opacity': 0.92,
    },
  });

  map.addLayer({
    id: 'analytics-conductors-outage',
    type: 'line',
    source: 'analytics-conductors',
    filter: ['==', ['get', 'is_outage'], true],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#EF4444',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 14, 3.5, 16, 5],
      'line-dasharray': [2, 1.5],
      'line-opacity': 0.95,
    },
  });

  // Directional flow arrows strictly following start_pole -> end_pole geometry.
  // Uses 'line-center' so short (~40m) distribution spans always render a crisp
  // midpoint arrow instead of being skipped by MapLibre's line-spacing margin.
  map.addLayer({
    id: 'analytics-conductor-arrows',
    type: 'symbol',
    source: 'analytics-conductors',
    layout: {
      'symbol-placement': 'line-center',
      'icon-image': [
        'case',
        ['==', ['get', 'is_outage'], true],
        'conductor-arrow-outage',
        [
          'match',
          ['get', 'voltage_level'],
          '33kV',
          'conductor-arrow-33kV',
          '11kV',
          'conductor-arrow-11kV',
          '400V_LV',
          'conductor-arrow-400V',
          'conductor-arrow-default',
        ],
      ],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.55, 16.5, 0.78],
      'icon-rotation-alignment': 'map',
      'icon-keep-upright': false,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
    minzoom: 16,
  });

  // Inline voltage tier labels centered along each conductor span (always upright)
  map.addLayer({
    id: 'analytics-conductor-labels',
    type: 'symbol',
    source: 'analytics-conductors',
    layout: {
      'symbol-placement': 'line-center',
      'text-field': ['get', 'voltage_label'],
      'text-font': ['Open Sans Regular'],
      'text-size': 10,
      'text-offset': [0, -1.15],
      'text-padding': 14,
      'text-keep-upright': true,
      'text-allow-overlap': false,
    },
    paint: {
      'text-color': darkMode ? '#F8FAFC' : '#1E293B',
      'text-halo-color': darkMode ? '#0F172A' : '#FFFFFF',
      'text-halo-width': 2,
    },
    minzoom: 17,
  });

  // Customer meters (only appear at neighbourhood/street zoom >= 14.5)
  map.addLayer({
    id: 'analytics-meters-layer',
    type: 'symbol',
    source: 'analytics-meters',
    minzoom: 14.5,
    layout: {
      'icon-image': [
        'case',
        ['==', ['get', 'is_critical'], true],
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-meter-critical-outage',
          'outage-meter-critical-normal',
        ],
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-meter-outage',
          'outage-meter-normal',
        ],
      ],
      'icon-size': [
        'interpolate',
        ['linear'],
        ['zoom'],
        14.5,
        ['case', ['==', ['get', 'is_critical'], true], 0.65, 0.48],
        16.5,
        ['case', ['==', ['get', 'is_critical'], true], 0.95, 0.72],
      ],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });

  // Pruned switch boundary halos: mounted switches sit SE ([17, 13]), perpendicular to SW->NE feeder
  addPrunedHaloLayer(
    map,
    'analytics-pruned-halo-base',
    [
      'all',
      ['==', ['get', 'is_pruned_switch'], true],
      ['!=', ['get', 'is_mounted_switch'], true],
    ],
    [0, 0]
  );
  addPrunedHaloLayer(
    map,
    'analytics-pruned-halo-mounted',
    [
      'all',
      ['==', ['get', 'is_pruned_switch'], true],
      ['==', ['get', 'is_mounted_switch'], true],
    ],
    [17, 13]
  );

  // Origin highlight halos aligned with poles, SE-offset switches ([17, 13]), and NW-offset transformers ([-19, -14])
  addOriginHaloLayer(
    map,
    'analytics-origin-halo-base',
    [
      'all',
      ['==', ['get', 'is_origin'], true],
      ['!=', ['get', 'is_mounted_switch'], true],
      ['!=', ['get', 'is_mounted_transformer'], true],
    ],
    [0, 0]
  );
  addOriginHaloLayer(
    map,
    'analytics-origin-halo-switch',
    [
      'all',
      ['==', ['get', 'is_origin'], true],
      ['==', ['get', 'is_mounted_switch'], true],
    ],
    [17, 13]
  );
  addOriginHaloLayer(
    map,
    'analytics-origin-halo-tx',
    [
      'all',
      ['==', ['get', 'is_origin'], true],
      ['==', ['get', 'is_mounted_transformer'], true],
    ],
    [-19, -14]
  );

  // Grid nodes with real-world GIS zoom-based LOD:
  // - Regional zoom (z <= 12): only substations visible (compact 0.52 scale)
  // - District zoom (z ~ 13.5): substations + transformers + switches emerge
  // - Street/engineering zoom (z >= 15.5): full icons + poles + crisp perpendicular offsets
  map.addLayer({
    id: 'analytics-nodes-layer',
    type: 'symbol',
    source: 'analytics-nodes',
    layout: {
      'icon-image': [
        'match',
        ['get', 'kind'],
        'SUBSTATION',
        'outage-substation-normal',
        'TRANSFORMER',
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-transformer-outage',
          'outage-transformer-normal',
        ],
        'SWITCH',
        [
          'case',
          ['==', ['get', 'is_open_switch'], true],
          'outage-switch-open',
          ['==', ['get', 'is_outage'], true],
          'outage-switch-outage',
          'outage-switch-normal',
        ],
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-pole-outage',
          'outage-pole-normal',
        ],
      ],
      'icon-size': [
        'interpolate',
        ['linear'],
        ['zoom'],
        10,
        ['match', ['get', 'kind'], 'SUBSTATION', 0.52, 0],
        13.5,
        [
          'match',
          ['get', 'kind'],
          'SUBSTATION',
          0.78,
          'TRANSFORMER',
          0.55,
          'SWITCH',
          0.52,
          0,
        ],
        15,
        [
          'match',
          ['get', 'kind'],
          'SUBSTATION',
          0.98,
          'TRANSFORMER',
          0.86,
          'SWITCH',
          0.8,
          0.58,
        ],
        16.5,
        [
          'match',
          ['get', 'kind'],
          'SUBSTATION',
          1.12,
          'TRANSFORMER',
          1.02,
          'SWITCH',
          0.94,
          0.74,
        ],
      ],
      // Perpendicular offsets off the SW->NE feeder:
      // Switches sit SE ([18, 14]), Transformers sit NW ([-18, -14])
      'icon-offset': [
        'case',
        ['==', ['get', 'is_mounted_switch'], true],
        ['literal', [18, 14]],
        ['==', ['get', 'is_mounted_transformer'], true],
        ['literal', [-18, -14]],
        ['literal', [0, 0]],
      ],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });

  // Asset code labels: non-overlapping perpendicular placement around the SW->NE feeder
  map.addLayer({
    id: 'analytics-labels',
    type: 'symbol',
    source: 'analytics-nodes',
    filter: ['!=', ['get', 'is_origin'], true],
    layout: {
      'text-field': ['get', 'code'],
      'text-font': ['Open Sans Regular'],
      'text-size': 10.5,
      'text-offset': [
        'case',
        ['==', ['get', 'kind'], 'SUBSTATION'],
        ['literal', [0, 1.75]],
        ['==', ['get', 'is_mounted_switch'], true],
        ['literal', [1.75, 2.35]],
        ['==', ['get', 'is_mounted_transformer'], true],
        ['literal', [-1.85, -2.75]],
        ['==', ['get', 'has_mounted_switch'], true],
        ['literal', [-0.75, -0.65]],
        ['literal', [0.75, 0.55]],
      ],
      'text-anchor': [
        'case',
        ['==', ['get', 'kind'], 'SUBSTATION'],
        'top',
        ['==', ['get', 'is_mounted_switch'], true],
        'top',
        ['==', ['get', 'is_mounted_transformer'], true],
        'bottom',
        ['==', ['get', 'has_mounted_switch'], true],
        'bottom-right',
        'top-left',
      ],
      'text-padding': 4,
      'text-allow-overlap': false,
    },
    paint: {
      'text-color': darkMode ? '#F8FAFC' : '#0F172A',
      'text-halo-color': darkMode ? '#0F172A' : '#FFFFFF',
      'text-halo-width': 2,
    },
    minzoom: 16.5,
  });

  // Always-visible callout label for the selected fault origin so picking an
  // item from the dropdown immediately stands out at any zoom level.
  map.addLayer({
    id: 'analytics-origin-label',
    type: 'symbol',
    source: 'analytics-nodes',
    filter: ['==', ['get', 'is_origin'], true],
    layout: {
      'text-field': ['get', 'code'],
      'text-font': ['Open Sans Bold'],
      'text-size': 12,
      'text-offset': [0, -2.1],
      'text-anchor': 'bottom',
      'text-allow-overlap': true,
      'text-ignore-placement': true,
    },
    paint: {
      'text-color': '#B91C1C',
      'text-halo-color': '#FFFFFF',
      'text-halo-width': 2.5,
    },
  });
}

export function updateLabelContrastForBasemap(
  map: maplibregl.Map,
  basemap: BasemapId
): void {
  const dark = isDarkBasemap(basemap);
  const labelLayers = ['analytics-labels', 'analytics-conductor-labels'];
  for (const id of labelLayers) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, 'text-color', dark ? '#F8FAFC' : '#0F172A');
    map.setPaintProperty(id, 'text-halo-color', dark ? '#0F172A' : '#FFFFFF');
  }
}
