import type * as maplibregl from 'maplibre-gl';
import type {
  OutageTraceResult,
  OverloadReportResponse,
  OverloadTransformerItem,
} from '../../../types';
import type { GridAssetMapIconDef } from '../../common/gridAssetSvg';
import { createBaseMapStyle } from '../../common/mapBasemaps';
import type { AnalyticsNetworkSnapshot } from './outageTraversal';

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

export const OUTAGE_MAP_STYLE: maplibregl.StyleSpecification =
  createBaseMapStyle('muted');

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

export function formatVoltageLabel(voltageLevel: string): string {
  const normalized = voltageLevel.trim();
  if (normalized === '400V_LV') return '400V LV';
  if (normalized === '11kV' || normalized === '33kV') return normalized;
  return normalized ? normalized.replace(/_/g, ' ') : 'Line';
}

/**
 * Computes the geographic bounding box [[minLng, minLat], [maxLng, maxLat]]
 * across all loaded network features. Expands degenerate single-point bounds
 * slightly so MapLibre `fitBounds` stays well-conditioned.
 */
export function computeNetworkBounds(
  network: AnalyticsNetworkSnapshot
): [[number, number], [number, number]] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const include = (coord: [number, number]) => {
    const [lng, lat] = coord;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  };

  for (const s of network.substations) include(s.coordinates);
  for (const p of network.poles) include(p.coordinates);
  for (const sw of network.switches) include(sw.coordinates);
  for (const tr of network.transformers) include(tr.coordinates);
  for (const m of network.meters) include(m.coordinates);
  for (const c of network.conductors) {
    for (const pt of c.coordinates) include(pt);
  }

  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) {
    return null;
  }

  // Prevent degenerate 0-area bounding box on single-asset datasets
  const minSpan = 0.0008;
  if (maxLng - minLng < minSpan) {
    const midLng = (minLng + maxLng) / 2;
    minLng = midLng - minSpan / 2;
    maxLng = midLng + minSpan / 2;
  }
  if (maxLat - minLat < minSpan) {
    const midLat = (minLat + maxLat) / 2;
    minLat = midLat - minSpan / 2;
    maxLat = midLat + minSpan / 2;
  }

  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

/**
 * Computes responsive MapLibre `fitBounds` padding so floating left/right
 * drawers never occlude feeder endpoints while staying safe on smaller screens.
 */
export function computeSafeFitPadding(
  containerWidth: number,
  containerHeight: number,
  drawerOpen: boolean,
  hasBanner = false
): { left: number; right: number; top: number; bottom: number } {
  const safeW = Math.max(200, containerWidth);
  const safeH = Math.max(200, containerHeight);

  const targetLeft = 290;
  const targetRight = drawerOpen ? 390 : 48;
  const targetTop = hasBanner ? 112 : 76;
  const targetBottom = 56;

  return {
    left: Math.min(targetLeft, Math.floor(safeW * 0.28)),
    right: Math.min(targetRight, Math.floor(safeW * (drawerOpen ? 0.38 : 0.15))),
    top: Math.min(targetTop, Math.floor(safeH * (hasBanner ? 0.22 : 0.16))),
    bottom: Math.min(targetBottom, Math.floor(safeH * 0.14)),
  };
}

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
  network: AnalyticsNetworkSnapshot,
  layers: OutageMapLayers,
  outageConductors: Set<string>
) {
  return {
    type: 'FeatureCollection' as const,
    features: network.conductors
      .filter(c => {
        if (c.voltageLevel === '400V_LV') return layers.conductors;
        return layers.feeders;
      })
      .map(c => ({
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: c.coordinates,
        },
        properties: {
          code: c.code,
          voltage_level: c.voltageLevel,
          voltage_label: formatVoltageLabel(c.voltageLevel),
          is_outage: outageConductors.has(c.code),
          is_draft: c.isDraft,
        },
      })),
  };
}

export function buildNodesCollection(params: {
  network: AnalyticsNetworkSnapshot;
  layers: OutageMapLayers;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  switchOverrides?: Record<string, 'OPEN' | 'CLOSED'>;
  overloadByCode?: Record<string, OverloadTransformerItem>;
  selectedOriginCode: string;
  outagePoles: Set<string>;
  outageTransformers: Set<string>;
  outageSwitches: Set<string>;
  prunedSwitches: Set<string>;
}) {
  const {
    network,
    layers,
    switchStates,
    switchOverrides = {},
    overloadByCode = {},
    selectedOriginCode,
    outagePoles,
    outageTransformers,
    outageSwitches,
    prunedSwitches,
  } = params;

  const poleCoordsSet = new Set(
    network.poles.map(p => `${p.coordinates[0].toFixed(6)},${p.coordinates[1].toFixed(6)}`)
  );
  const switchMountedPoles = new Set(
    network.switches.map(sw => sw.poleCode).filter(Boolean)
  );

  const isColocatedWithPole = (poleCode: string, coords: [number, number]) =>
    Boolean(poleCode) ||
    poleCoordsSet.has(`${coords[0].toFixed(6)},${coords[1].toFixed(6)}`);

  const features = [
    ...network.substations.map(s => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: s.coordinates },
      properties: {
        code: s.code,
        name: s.name ?? s.code,
        capacity_mva: s.capacityMva ?? null,
        kind: 'SUBSTATION',
        is_outage: false,
        is_origin: false,
        is_open_switch: false,
        is_pruned_switch: false,
        is_overridden: false,
        is_mounted_switch: false,
        is_mounted_transformer: false,
        is_draft: s.isDraft,
      },
    })),
    ...(layers.poles
      ? network.poles.map(p => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: p.coordinates },
          properties: {
            code: p.code,
            feeder_code: p.feederCode ?? '',
            kind: 'POLE',
            is_outage: outagePoles.has(p.code),
            is_origin: selectedOriginCode === p.code,
            is_open_switch: false,
            is_pruned_switch: false,
            is_overridden: false,
            is_mounted_switch: false,
            is_mounted_transformer: false,
            has_mounted_switch: switchMountedPoles.has(p.code),
            is_draft: p.isDraft,
          },
        }))
      : []),
    ...(layers.transformers
      ? network.transformers.map(tr => {
          const liveOverload = overloadByCode[tr.code];
          const mounted = isColocatedWithPole(tr.poleCode, tr.coordinates);
          return {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: tr.coordinates },
            properties: {
              code: tr.code,
              pole_code: tr.poleCode,
              feeder_code: tr.feederCode ?? '',
              rated_kva: liveOverload?.rated_kva ?? tr.ratedKva,
              dynamic_admd_load_kva:
                liveOverload?.dynamic_admd_load_kva ??
                tr.dynamicAdmdLoadKva ??
                null,
              utilization_pct:
                liveOverload?.utilization_pct ?? tr.utilizationPct ?? null,
              load_status: liveOverload?.load_status ?? tr.loadStatus ?? 'NORMAL',
              kind: 'TRANSFORMER',
              is_outage: outageTransformers.has(tr.code),
              is_origin: selectedOriginCode === tr.code,
              is_open_switch: false,
              is_pruned_switch: false,
              is_overridden: false,
              is_mounted_switch: false,
              is_mounted_transformer: mounted,
              is_draft: tr.isDraft,
            },
          };
        })
      : []),
    ...(layers.switches
      ? network.switches.map(sw => {
          const effectiveState = switchStates[sw.code] ?? sw.currentState;
          const mounted = isColocatedWithPole(sw.poleCode, sw.coordinates);
          return {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: sw.coordinates },
            properties: {
              code: sw.code,
              pole_code: sw.poleCode,
              switch_type: sw.switchType,
              kind: 'SWITCH',
              is_outage: outageSwitches.has(sw.code),
              is_origin: selectedOriginCode === sw.code,
              is_open_switch: effectiveState === 'OPEN',
              is_pruned_switch: prunedSwitches.has(sw.code),
              is_overridden: sw.code in switchOverrides,
              is_mounted_switch: mounted,
              is_mounted_transformer: false,
              is_draft: sw.isDraft,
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
  network: AnalyticsNetworkSnapshot,
  layers: OutageMapLayers,
  outageMeters: Set<string>,
  traceMetersByNo: Record<
    string,
    { contract_demand_kva: number; priority_level: string; customer_name: string }
  > = {}
) {
  return {
    type: 'FeatureCollection' as const,
    features: layers.meters
      ? network.meters.map(m => {
          const traced = traceMetersByNo[m.meterNo];
          return {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: m.coordinates },
            properties: {
              code: m.meterNo,
              customer_name: traced?.customer_name || m.customerName,
              transformer_code: m.transformerCode,
              contract_demand_kva:
                m.contractDemandKva > 0
                  ? m.contractDemandKva
                  : (traced?.contract_demand_kva ?? 0),
              priority_level: traced?.priority_level || m.priorityLevel,
              is_critical: m.isCritical,
              is_outage: outageMeters.has(m.meterNo),
              is_draft: m.isDraft,
            },
          };
        })
      : [],
  };
}

export function buildAllOutageCollections(params: {
  network: AnalyticsNetworkSnapshot;
  traceResult: OutageTraceResult | null;
  layers: OutageMapLayers;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  switchOverrides?: Record<string, 'OPEN' | 'CLOSED'>;
  overloadReport?: OverloadReportResponse | null;
  selectedOriginCode: string;
}) {
  const {
    network,
    traceResult,
    layers,
    switchStates,
    switchOverrides = {},
    overloadReport = null,
    selectedOriginCode,
  } = params;
  const outagePoles = new Set(traceResult?.downstream_poles ?? []);
  const outageConductors = new Set(traceResult?.downstream_conductors ?? []);
  const outageTransformers = new Set(traceResult?.isolated_transformers ?? []);
  const outageSwitches = new Set(traceResult?.isolated_switches ?? []);
  const prunedSwitches = new Set(traceResult?.pruned_switches ?? []);
  const outageMeters = new Set(
    (traceResult?.affected_meters ?? []).map(m => m.meter_no)
  );

  const overloadByCode: Record<string, OverloadTransformerItem> = {};
  for (const tr of overloadReport?.transformers ?? []) {
    overloadByCode[tr.code] = tr;
  }

  const traceMetersByNo: Record<
    string,
    { contract_demand_kva: number; priority_level: string; customer_name: string }
  > = {};
  for (const m of traceResult?.affected_meters ?? []) {
    traceMetersByNo[m.meter_no] = {
      contract_demand_kva: m.contract_demand_kva,
      priority_level: m.priority_level,
      customer_name: m.customer_name,
    };
  }

  return {
    zone: buildOutageZoneCollection(traceResult?.isolation_polygon ?? []),
    conductors: buildConductorsCollection(network, layers, outageConductors),
    nodes: buildNodesCollection({
      network,
      layers,
      switchStates,
      switchOverrides,
      overloadByCode,
      selectedOriginCode,
      outagePoles,
      outageTransformers,
      outageSwitches,
      prunedSwitches,
    }),
    meters: buildMetersCollection(
      network,
      layers,
      outageMeters,
      traceMetersByNo
    ),
  };
}
