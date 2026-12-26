import type { TransformerLoadStatus } from '../../../types';

export type LayerKey =
  | 'substations'
  | 'feeders'
  | 'poles'
  | 'conductors'
  | 'transformers'
  | 'switches'
  | 'meters';

export interface GisFeature {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: string;
    coordinates: unknown;
  } | null;
  properties?: Record<string, unknown>;
}

export interface GisFeatureCollection {
  type: 'FeatureCollection';
  features: GisFeature[];
}

export interface SearchAsset {
  id: string;
  code: string;
  name: string;
  type: string;
  coordinates?: [number, number];
  details: Array<[string, string]>;
}

export type TransformerData = Record<string, unknown>;

const LAYER_TYPE_MAP: Record<string, LayerKey> = {
  SUBSTATION: 'substations',
  SUBSTATIONS: 'substations',
  PRIMARY_SUBSTATION: 'substations',
  FEEDER: 'feeders',
  FEEDERS: 'feeders',
  POLE: 'poles',
  POLES: 'poles',
  CONDUCTOR: 'conductors',
  CONDUCTORS: 'conductors',
  TRANSFORMER: 'transformers',
  TRANSFORMERS: 'transformers',
  SWITCH: 'switches',
  SWITCHES: 'switches',
  METER: 'meters',
  METERS: 'meters',
};

const ASSET_TYPE_LABELS: Record<LayerKey, string> = {
  substations: 'Substation',
  feeders: 'Feeder',
  poles: 'Pole',
  conductors: 'Conductor',
  transformers: 'Transformer',
  switches: 'Switch',
  meters: 'Meter',
};

export function getLayerKey(value: unknown): LayerKey | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return LAYER_TYPE_MAP[normalized] ?? null;
}

export function getFeatureCollection(
  value: unknown
): GisFeatureCollection | null {
  if (!value || typeof value !== 'object') return null;

  const response = value as Record<string, unknown>;
  if (
    response.type === 'FeatureCollection' &&
    Array.isArray(response.features)
  ) {
    return response as unknown as GisFeatureCollection;
  }

  return null;
}

export function getCoordinatePair(
  value: unknown
): [number, number] | undefined {
  if (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number'
  ) {
    return [value[0], value[1]];
  }

  return undefined;
}

export interface AssetLoadingDetail {
  connected_customers?: number;
  total_contract_kva?: number;
  dynamic_admd_load_kva?: number;
  utilization_pct?: number;
  thermal_headroom_kva?: number;
  load_status?: string;
  critical_loads?: string[];
}

export interface AssetWarningBanner {
  key: string;
  title: string;
  message: string;
}

export function formatDetailValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  if (Array.isArray(value)) {
    if (value.length === 0) return 'None';
    return value.map(item => formatDetailValue(item)).join(', ');
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== null && item !== undefined);

    if (entries.length === 0) return '—';

    return entries
      .map(([key, item]) => {
        const label = key
          .replace(/_/g, ' ')
          .replace(/\b\w/g, letter => letter.toUpperCase());
        return `${label}: ${formatDetailValue(item)}`;
      })
      .join(', ');
  }

  return String(value);
}

export function getFeatureCode(feature: GisFeature): string {
  const properties = feature.properties ?? {};
  return String(
    properties.code ?? properties.asset_code ?? properties.meter_no ?? feature.id ?? 'Unknown asset'
  );
}

export function getFeatureAssetId(feature: GisFeature): string {
  const properties = feature.properties ?? {};
  return String(
    properties.asset_id ?? properties.id ?? feature.id ?? getFeatureCode(feature)
  );
}

export function normalizeGeoJson(
  collection: GisFeatureCollection
): GisFeatureCollection {
  return {
    ...collection,
    features: collection.features.map(feature => {
      const properties = { ...(feature.properties ?? {}) };

      const layer =
        getLayerKey(properties.layer) ??
        getLayerKey(properties.asset_type) ??
        getLayerKey(properties.type);

      const assetId = getFeatureAssetId(feature);
      const code = getFeatureCode(feature);

      return {
        ...feature,
        id: feature.id ?? assetId,
        properties: {
          ...properties,
          asset_id: assetId,
          code,
          name: String(
            properties.name ??
            properties.asset_name ??
            properties.customer_name ??
            code
          ),
          // Feeders report voltage_kv; the map colours and filters by voltage_level.
          ...(layer === 'feeders' && properties.voltage_kv != null
            ? { voltage_level: `${Number(properties.voltage_kv)}kV` }
            : {}),
          ...(layer ? { layer } : {}),
        },
      };
    }),
  };
}

export function featureToSearchAsset(
  feature: GisFeature
): SearchAsset | null {
  const properties = feature.properties ?? {};

  const layer =
    getLayerKey(properties.layer) ??
    getLayerKey(properties.asset_type) ??
    getLayerKey(properties.type);

  if (!layer) return null;

  const code = getFeatureCode(feature);
  const id = getFeatureAssetId(feature);

  const coordinates =
    feature.geometry?.type === 'Point'
      ? getCoordinatePair(feature.geometry?.coordinates)
      : undefined;

  const details = Object.entries(properties)
    .filter(([key]) => !['layer', 'asset_type', 'type'].includes(key))
    .slice(0, 12)
    .map(([key, value]) => [
      key.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()),
      formatDetailValue(value),
    ] as [string, string]);

  return {
    id,
    code,
    name: String(properties.name ?? properties.asset_name ?? code),
    type: ASSET_TYPE_LABELS[layer],
    coordinates,
    details,
  };
}

// Use the ADMD load calculated by the backend.
export function getTransformerAdmdLoadKva(transformer: TransformerData): number {
  const backendLoad = Number(transformer.dynamic_admd_load_kva);
  return Number.isFinite(backendLoad) ? backendLoad : 0;
}

export function getApiDetails(value: unknown): Array<[string, string]> {
  if (!value || typeof value !== 'object') return [];
  const response = value as Record<string, unknown>;
  const excludedKeys = new Set([
    'telemetry',
    'specifications',
    'properties',
    'coordinates',
    'geometry',
    'loading',
    'warnings',
  ]);
  const details: Array<[string, string]> = [];

  const addEntries = (source: unknown, prefix = '') => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return;
    Object.entries(source as Record<string, unknown>).forEach(([key, item]) => {
      if (item === null || item === undefined) return;
      const label = `${prefix}${key}`
        .replace(/_/g, ' ')
        .replace(/\b\w/g, letter => letter.toUpperCase());
      if (typeof item === 'object' && !Array.isArray(item)) return;
      details.push([label, formatDetailValue(item)]);
    });
  };

  addEntries(response);
  addEntries(response.properties, 'Property: ');
  addEntries(response.telemetry, 'Telemetry: ');
  addEntries(response.specifications, 'Specification: ');

  return details
    .filter(([label]) => {
      const key = label.toLowerCase();
      return !Array.from(excludedKeys).some(excluded => key === excluded);
    })
    .slice(0, 30);
}

export interface MockGisSource {
  substations: Array<Record<string, unknown>>;
  feeders: Array<Record<string, unknown>>;
  poles: Array<Record<string, unknown>>;
  switches: Array<Record<string, unknown>>;
  conductors: Array<Record<string, unknown>>;
  transformers: Array<Record<string, unknown>>;
  meters: Array<Record<string, unknown>>;
}

function toMockFeature(
  item: Record<string, unknown>,
  assetType: string,
  geometryType: 'Point' | 'LineString' | null
): GisFeature {
  const { coordinates, ...rest } = item;
  const geometry =
    geometryType && Array.isArray(coordinates)
      ? { type: geometryType, coordinates }
      : null;

  return {
    type: 'Feature',
    id: typeof item.id === 'string' || typeof item.id === 'number' ? item.id : undefined,
    geometry,
    properties: {
      ...rest,
      asset_type: assetType,
    },
  };
}

export function buildMockGisFeatureCollection(
  source: MockGisSource
): GisFeatureCollection {
  const features: GisFeature[] = [
    ...source.substations.map(item => toMockFeature(item, 'SUBSTATION', 'Point')),
    ...source.feeders.map(item => toMockFeature(item, 'FEEDER', null)),
    ...source.poles.map(item => toMockFeature(item, 'POLE', 'Point')),
    ...source.switches.map(item => toMockFeature(item, 'SWITCH', 'Point')),
    ...source.conductors.map(item => toMockFeature(item, 'CONDUCTOR', 'LineString')),
    ...source.transformers.map(item => toMockFeature(item, 'TRANSFORMER', 'Point')),
    ...source.meters.map(item => toMockFeature(item, 'METER', 'Point')),
  ];

  return normalizeGeoJson({
    type: 'FeatureCollection',
    features,
  });
}

export function normalizeTransformerLoadStatus(
  value: unknown
): TransformerLoadStatus | null {
  if (typeof value !== 'string') return null;

  const normalized = value.trim().toUpperCase();
  if (
    normalized === 'NORMAL' ||
    normalized === 'HIGH_LOAD' ||
    normalized === 'OVERLOADED'
  ) {
    return normalized;
  }

  return null;
}

export function isTransformerAtRiskStatus(value: unknown): boolean {
  const status = normalizeTransformerLoadStatus(value);
  return status === 'HIGH_LOAD' || status === 'OVERLOADED';
}

export function getAssetDetailLoading(
  value: unknown
): AssetLoadingDetail | null {
  if (!value || typeof value !== 'object') return null;

  const loading = (value as Record<string, unknown>).loading;
  if (!loading || typeof loading !== 'object' || Array.isArray(loading)) {
    return null;
  }

  return loading as AssetLoadingDetail;
}

export function getAssetDetailWarnings(
  value: unknown
): AssetWarningBanner[] {
  if (!value || typeof value !== 'object') return [];

  const response = value as Record<string, unknown>;
  const warnings = response.warnings;

  if (!warnings || typeof warnings !== 'object' || Array.isArray(warnings)) {
    return [];
  }

  const warningRecord = warnings as Record<string, unknown>;
  const telemetry =
    response.telemetry &&
    typeof response.telemetry === 'object' &&
    !Array.isArray(response.telemetry)
      ? (response.telemetry as Record<string, unknown>)
      : {};

  const banners: AssetWarningBanner[] = [];

  if (warningRecord.phase_unbalance) {
    const rawMaxPct = warningRecord.max_phase_unbalance_pct;
    const rawCurrentPct = telemetry.unbalance_pct;
    const maxPct =
      rawMaxPct !== null && rawMaxPct !== undefined ? Number(rawMaxPct) : NaN;
    const currentPct =
      rawCurrentPct !== null && rawCurrentPct !== undefined
        ? Number(rawCurrentPct)
        : NaN;

    let message = 'Phase unbalance exceeds the configured threshold.';
    if (Number.isFinite(currentPct) && Number.isFinite(maxPct)) {
      message = `Current phase unbalance (${currentPct}%) exceeds the ${maxPct}% threshold.`;
    } else if (Number.isFinite(maxPct)) {
      message = `Phase unbalance exceeds the configured threshold of ${maxPct}%.`;
    }

    banners.push({
      key: 'phase_unbalance',
      title: 'Phase unbalance warning',
      message,
    });
  }

  Object.entries(warningRecord).forEach(([key, rawValue]) => {
    if (key === 'phase_unbalance' || key === 'max_phase_unbalance_pct') {
      return;
    }
    if (rawValue === null || rawValue === undefined || rawValue === false) {
      return;
    }

    const title = key
      .replace(/_/g, ' ')
      .replace(/\b\w/g, letter => letter.toUpperCase());

    const message =
      typeof rawValue === 'string' && rawValue.toUpperCase() !== 'WARNING'
        ? rawValue
        : `${title} requires attention.`;

    banners.push({
      key,
      title,
      message,
    });
  });

  return banners;
}
