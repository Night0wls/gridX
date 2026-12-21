import type * as maplibregl from 'maplibre-gl';
import {
  INITIAL_CONDUCTORS,
  INITIAL_METERS,
  INITIAL_POLES,
  INITIAL_SUBSTATIONS,
  INITIAL_SWITCHES,
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';
import type { GridAssetMapIconDef } from '../../common/gridAssetSvg';
import type { ExtendedOutageTraceResult } from './outageTraversal';

export interface OutageMapLayers {
  transformers: boolean;
  poles: boolean;
  meters: boolean;
  switches: boolean;
  feeders: boolean;
  conductors: boolean;
}

export const EMPTY_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [],
};

export const OUTAGE_MAP_DEFAULT_CENTER: [number, number] = [79.9004, 6.7975];
export const OUTAGE_MAP_DEFAULT_ZOOM = 16.6;

export const OUTAGE_MAP_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-basemap',
      type: 'raster',
      source: 'osm',
    },
  ],
};

export const OUTAGE_MAP_ICONS: GridAssetMapIconDef[] = [
  { id: 'outage-substation-normal', kind: 'substation' },
  { id: 'outage-transformer-normal', kind: 'transformer' },
  {
    id: 'outage-transformer-outage',
    kind: 'transformer',
    options: { state: 'outage' },
  },
  { id: 'outage-pole-normal', kind: 'pole', options: { color: '#10B981' } },
  { id: 'outage-pole-outage', kind: 'pole', options: { state: 'outage' } },
  { id: 'outage-switch-normal', kind: 'switch', options: { color: '#10B981' } },
  { id: 'outage-switch-open', kind: 'switch', options: { state: 'open' } },
  { id: 'outage-switch-outage', kind: 'switch', options: { state: 'outage' } },
  { id: 'outage-meter-normal', kind: 'meter' },
  {
    id: 'outage-meter-outage',
    kind: 'meter',
    options: { state: 'outage' },
  },
  {
    id: 'outage-meter-critical-normal',
    kind: 'meter',
    options: { isCritical: true },
  },
  {
    id: 'outage-meter-critical-outage',
    kind: 'meter',
    options: { state: 'outage', isCritical: true },
  },
];

export function buildOutageZoneCollection(polygon: number[][]) {
  return {
    type: 'FeatureCollection' as const,
    features:
      polygon.length >= 4
        ? [
            {
              type: 'Feature' as const,
              geometry: {
                type: 'Polygon' as const,
                coordinates: [polygon],
              },
              properties: {},
            },
          ]
        : [],
  };
}

export function buildConductorsCollection(
  layers: OutageMapLayers,
  outageConductors: Set<string>
) {
  return {
    type: 'FeatureCollection' as const,
    features: INITIAL_CONDUCTORS.filter(c => {
      if (c.is_draft) return false;
      if (c.voltage_level === '400V_LV') return layers.conductors;
      return layers.feeders;
    }).map(c => ({
      type: 'Feature' as const,
      geometry: {
        type: 'LineString' as const,
        coordinates: c.coordinates,
      },
      properties: {
        code: c.code,
        voltage_level: c.voltage_level,
        is_outage: outageConductors.has(c.code),
      },
    })),
  };
}

export function buildNodesCollection(params: {
  layers: OutageMapLayers;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  selectedOriginCode: string;
  outagePoles: Set<string>;
  outageTransformers: Set<string>;
  outageSwitches: Set<string>;
}) {
  const {
    layers,
    switchStates,
    selectedOriginCode,
    outagePoles,
    outageTransformers,
    outageSwitches,
  } = params;

  const features = [
    ...INITIAL_SUBSTATIONS.filter(s => !s.is_draft).map(s => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: s.coordinates },
      properties: {
        code: s.code,
        kind: 'SUBSTATION',
        is_outage: false,
        is_origin: false,
        is_open_switch: false,
      },
    })),
    ...(layers.poles
      ? INITIAL_POLES.filter(p => !p.is_draft).map(p => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: p.coordinates },
          properties: {
            code: p.code,
            kind: 'POLE',
            is_outage: outagePoles.has(p.code),
            is_origin: selectedOriginCode === p.code,
            is_open_switch: false,
          },
        }))
      : []),
    ...(layers.transformers
      ? INITIAL_TRANSFORMERS.filter(tr => !tr.is_draft).map(tr => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: tr.coordinates },
          properties: {
            code: tr.code,
            kind: 'TRANSFORMER',
            is_outage: outageTransformers.has(tr.code),
            is_origin: selectedOriginCode === tr.code,
            is_open_switch: false,
          },
        }))
      : []),
    ...(layers.switches
      ? INITIAL_SWITCHES.filter(sw => !sw.is_draft).map(sw => {
          const effectiveState = switchStates[sw.code] ?? sw.current_state;
          return {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: sw.coordinates },
            properties: {
              code: sw.code,
              kind: 'SWITCH',
              is_outage: outageSwitches.has(sw.code),
              is_origin: selectedOriginCode === sw.code,
              is_open_switch: effectiveState === 'OPEN',
            },
          };
        })
      : []),
  ];

  return {
    type: 'FeatureCollection' as const,
    features,
  };
}

export function buildMetersCollection(
  layers: OutageMapLayers,
  outageMeters: Set<string>
) {
  return {
    type: 'FeatureCollection' as const,
    features: layers.meters
      ? INITIAL_METERS.filter(m => !m.is_draft).map(m => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: m.coordinates },
          properties: {
            code: m.meter_no,
            is_critical: m.is_critical,
            is_outage: outageMeters.has(m.meter_no),
          },
        }))
      : [],
  };
}

export function buildAllOutageCollections(params: {
  traceResult: ExtendedOutageTraceResult | null;
  layers: OutageMapLayers;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  selectedOriginCode: string;
}) {
  const { traceResult, layers, switchStates, selectedOriginCode } = params;
  const outagePoles = new Set(traceResult?.downstream_poles ?? []);
  const outageConductors = new Set(traceResult?.downstream_conductors ?? []);
  const outageTransformers = new Set(traceResult?.isolated_transformers ?? []);
  const outageSwitches = new Set(traceResult?.isolated_switches ?? []);
  const outageMeters = new Set(
    (traceResult?.affected_meters ?? []).map(m => m.meter_no)
  );

  return {
    zone: buildOutageZoneCollection(traceResult?.isolation_polygon ?? []),
    conductors: buildConductorsCollection(layers, outageConductors),
    nodes: buildNodesCollection({
      layers,
      switchStates,
      selectedOriginCode,
      outagePoles,
      outageTransformers,
      outageSwitches,
    }),
    meters: buildMetersCollection(layers, outageMeters),
  };
}
