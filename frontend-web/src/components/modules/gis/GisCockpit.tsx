
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  Minus,
  Plus,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

import GisMap from './GisMap';
import { VOLTAGE_LEVEL_COLORS } from './voltageColors';

import { api } from '../../../services/api';

import {
  INITIAL_SUBSTATIONS,
  INITIAL_FEEDERS,
  INITIAL_POLES,
  INITIAL_CONDUCTORS,
  INITIAL_TRANSFORMERS,
  INITIAL_SWITCHES,
  INITIAL_METERS,
} from '../../../services/mockData';

interface GisCockpitProps {
  onTriggerOutage?: (originId: string) => void;
  onSelectAsset?: (assetId: string) => void;
  searchQuery?: string;
  resizeKey?: string | number;
  isDraftMode?: boolean;
}

type LayerKey =
  | 'substations'
  | 'feeders'
  | 'poles'
  | 'conductors'
  | 'transformers'
  | 'switches'
  | 'meters';

interface GisFeature {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties?: Record<string, unknown>;
}

interface GisFeatureCollection {
  type: 'FeatureCollection';
  features: GisFeature[];
}

interface SearchAsset {
  id: string;
  code: string;
  name: string;
  type: string;
  coordinates?: [number, number];
  details: Array<[string, string]>;
}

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

function getLayerKey(value: unknown): LayerKey | null {
  if (typeof value !== 'string') return null;

  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_');

  return LAYER_TYPE_MAP[normalized] ?? null;
}

function getFeatureCollection(value: unknown): GisFeatureCollection | null {
  if (!value || typeof value !== 'object') return null;

  const response = value as Record<string, unknown>;

  // The current API returns a GeoJSON FeatureCollection directly.
  if (
    response.type === 'FeatureCollection' &&
    Array.isArray(response.features)
  ) {
    return response as unknown as GisFeatureCollection;
  }

  return null;
}

function getCoordinatePair(value: unknown): [number, number] | undefined {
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

function formatDetailValue(value: unknown): string {
  if (value === null || value === undefined) return '—';

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }

  if (typeof value === 'object') {
    return JSON.stringify(value);
  }

  return String(value);
}

function getFeatureCode(feature: GisFeature): string {
  const properties = feature.properties ?? {};

  return String(
    properties.code ??
    properties.asset_code ??
    properties.meter_no ??
    feature.id ??
    'Unknown asset'
  );
}

function getFeatureAssetId(feature: GisFeature): string {
  const properties = feature.properties ?? {};

  return String(
    properties.asset_id ??
    properties.id ??
    feature.id ??
    getFeatureCode(feature)
  );
}

function normalizeGeoJson(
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
          name: String(properties.name ?? properties.asset_name ?? code),
          ...(layer ? { layer } : {}),
        },
      };
    }),
  };
}

function featureToSearchAsset(feature: GisFeature): SearchAsset | null {
  const properties = feature.properties ?? {};

  const layer =
    getLayerKey(properties.layer) ??
    getLayerKey(properties.asset_type) ??
    getLayerKey(properties.type);

  if (!layer) return null;

  const code = getFeatureCode(feature);
  const id = getFeatureAssetId(feature);

  const coordinates =
    feature.geometry.type === 'Point'
      ? getCoordinatePair(feature.geometry.coordinates)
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

function getTransformerAdmdLoadKva(
  transformer: (typeof INITIAL_TRANSFORMERS)[number]
): number {
  const connectedMeters = INITIAL_METERS.filter(
    meter => meter.transformer_code === transformer.code
  );

  if (connectedMeters.length > 0) {
    return connectedMeters.reduce(
      (sum, meter) => sum + meter.contract_demand_kva * 0.4,
      0
    );
  }

  return transformer.dynamic_admd_load_kva ?? 0;
}

function getApiDetails(value: unknown): Array<[string, string]> {
  if (!value || typeof value !== 'object') return [];

  const response = value as Record<string, unknown>;

  const excludedKeys = new Set([
    'telemetry',
    'specifications',
    'properties',
    'coordinates',
    'geometry',
  ]);

  const details: Array<[string, string]> = [];

  const addEntries = (
    source: unknown,
    prefix = ''
  ) => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      return;
    }

    Object.entries(source as Record<string, unknown>).forEach(([key, item]) => {
      if (item === null || item === undefined) return;

      const label = `${prefix}${key}`
        .replace(/_/g, ' ')
        .replace(/\b\w/g, letter => letter.toUpperCase());

      if (typeof item === 'object' && !Array.isArray(item)) {
        return;
      }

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

export const GisCockpit: React.FC<GisCockpitProps> = ({
  onTriggerOutage,
  onSelectAsset,
  searchQuery,
  resizeKey,
  isDraftMode = false,
}) => {
  const [layers, setLayers] = useState({
    substations: true,
    feeders: true,
    poles: true,
    conductors: true,
    transformers: true,
    switches: true,
    meters: true,
  });

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [focusAssetId, setFocusAssetId] = useState<string | null>(null);

  const [layersOpen, setLayersOpen] = useState(true);
  const [layersMinimized, setLayersMinimized] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [geoJsonData, setGeoJsonData] =
    useState<GisFeatureCollection | null>(null);

  const [usingFallback, setUsingFallback] = useState(false);
  const [layersLoading, setLayersLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  const [assetDetail, setAssetDetail] = useState<unknown>(null);
  const [assetDetailLoading, setAssetDetailLoading] = useState(false);
  const [assetDetailError, setAssetDetailError] = useState<string | null>(null);

  const loadGisLayers = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLayersLoading(true);
    }

    setApiError(null);

    try {
      const response = await api.getGisLayers();

      if (!response) {
        setGeoJsonData(null);
        setUsingFallback(true);
        setApiError(
          'Unable to load GIS data from the server. Showing local sample data.'
        );
        return;
      }

      const collection = getFeatureCollection(response);

      if (!collection) {
        setGeoJsonData(null);
        setUsingFallback(true);
        setApiError(
          'The GIS server returned an unexpected data format. Showing local sample data.'
        );
        return;
      }

      setGeoJsonData(normalizeGeoJson(collection));
      setUsingFallback(false);
    } catch (error) {
      console.error('GIS layer loading failed:', error);
      setGeoJsonData(null);
      setUsingFallback(true);
      setApiError(
        'Could not connect to the GIS service. Showing local sample data.'
      );
    } finally {
      setLayersLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadGisLayers();
  }, [loadGisLayers]);

  const allAssets = useMemo<SearchAsset[]>(() => {
    const mockAssets: SearchAsset[] = [
      ...INITIAL_SUBSTATIONS.map(asset => ({
        id: asset.id,
        code: asset.code,
        name: asset.name,
        type: 'Substation',
        coordinates: asset.coordinates,
        details: [
          ['Code', asset.code],
          ['Primary Voltage', `${asset.primary_voltage_kv} kV`],
          ['Secondary Voltage', `${asset.secondary_voltage_kv} kV`],
          ['Capacity', `${asset.capacity_mva} MVA`],
          ['Status', asset.is_draft ? 'Draft' : 'Live'],
        ] as Array<[string, string]>,
      })),

      ...INITIAL_FEEDERS.map(asset => ({
        id: asset.id,
        code: asset.code,
        name: asset.code,
        type: 'Feeder',
        details: [
          ['Feeder Code', asset.code],
          ['Voltage', `${asset.voltage_kv} kV`],
          ['Maximum Capacity', `${asset.max_capacity_amps} A`],
          ['Status', asset.status],
          ['Substation', asset.substation_id],
        ] as Array<[string, string]>,
      })),

      ...INITIAL_POLES.map(asset => ({
        id: asset.id,
        code: asset.code,
        name: asset.code,
        type: 'Pole',
        coordinates: asset.coordinates,
        details: [
          ['Pole Code', asset.code],
          ['Feeder', asset.feeder_code],
          ['Pole Type', asset.pole_type],
          ['Height', `${asset.height_meters} m`],
          ['Condition', asset.status],
        ] as Array<[string, string]>,
      })),

      ...INITIAL_CONDUCTORS.map(asset => ({
        id: asset.id,
        code: asset.code,
        name: asset.code,
        type: 'Conductor',
        coordinates: asset.coordinates[0],
        details: [
          ['Segment', asset.code],
          ['Feeder', asset.feeder_code],
          ['Start Pole', asset.start_pole_code],
          ['End Pole', asset.end_pole_code],
          ['Voltage', asset.voltage_level],
          ['Length', `${asset.length_meters} m`],
        ] as Array<[string, string]>,
      })),

      ...INITIAL_TRANSFORMERS.map(asset => ({
        id: asset.id,
        code: asset.code,
        name: asset.code,
        type: 'Transformer',
        coordinates: asset.coordinates,
        details: [
          ['Voltage level', `${asset.primary_voltage_v / 1000}kV / ${asset.secondary_voltage_v}V`],
          ['GPS coordinates', asset.coordinates.join(', ')],
          ['Connected feeder', asset.feeder_code],
          ['Connected pole', asset.pole_code],
        ] as Array<[string, string]>,
      })),

      ...INITIAL_SWITCHES.map(asset => ({
        id: asset.id,
        code: asset.code,
        name: asset.code,
        type: 'Switch',
        coordinates: asset.coordinates,
        details: [
          ['Switch Code', asset.code],
          ['Connected Pole', asset.pole_code],
          ['Switch Type', asset.switch_type],
          ['Rated Current', `${asset.rated_current_amps} A`],
          ['Current State', asset.current_state],
        ] as Array<[string, string]>,
      })),

      ...INITIAL_METERS.map(asset => ({
        id: asset.id,
        code: asset.meter_no,
        name: asset.customer_name,
        type: 'Meter',
        coordinates: asset.coordinates,
        details: [
          ['Meter Number', asset.meter_no],
          ['Customer', asset.customer_name],
          ['Transformer', asset.transformer_code],
          ['Tariff', asset.tariff_category],
          ['Priority', asset.priority_level],
        ] as Array<[string, string]>,
      })),
    ];

    if (!geoJsonData) return mockAssets;

    const backendAssets = geoJsonData.features
      .map(featureToSearchAsset)
      .filter((asset): asset is SearchAsset => asset !== null);

    // Backend assets take priority when an ID is present in both sources.
    const combined = new Map<string, SearchAsset>();

    mockAssets.forEach(asset => combined.set(asset.id, asset));
    backendAssets.forEach(asset => combined.set(asset.id, asset));

    return Array.from(combined.values());
  }, [geoJsonData]);

  const normalizedSearch = (searchQuery ?? '').trim().toLowerCase();

  const searchMatches = useMemo(() => {
    if (!normalizedSearch) return [];

    return allAssets
      .filter(
        asset =>
          asset.code.toLowerCase().includes(normalizedSearch) ||
          asset.name.toLowerCase().includes(normalizedSearch) ||
          asset.type.toLowerCase().includes(normalizedSearch)
      )
      .slice(0, 6);
  }, [allAssets, normalizedSearch]);

  const selectedAsset = allAssets.find(
    asset => asset.id === selectedAssetId
  );

  const selectedTransformer = INITIAL_TRANSFORMERS.find(
    asset => asset.id === selectedAssetId
  );

  useEffect(() => {
    if (!selectedAssetId) {
      setAssetDetail(null);
      setAssetDetailError(null);
      return;
    }

    let cancelled = false;

    const loadAssetDetail = async () => {
      setAssetDetailLoading(true);
      setAssetDetailError(null);
      setAssetDetail(null);

      try {
        const response = await api.getAssetDetail(selectedAssetId);

        if (cancelled) return;

        if (response) {
          setAssetDetail(response);
        } else {
          setAssetDetailError(
            'Live asset details are unavailable. Showing available local details.'
          );
        }
      } catch (error) {
        console.error('Asset detail loading failed:', error);

        if (!cancelled) {
          setAssetDetailError(
            'Could not load live asset details. Showing available local details.'
          );
        }
      } finally {
        if (!cancelled) {
          setAssetDetailLoading(false);
        }
      }
    };

    void loadAssetDetail();

    return () => {
      cancelled = true;
    };
  }, [selectedAssetId]);

  const toggleLayer = (key: LayerKey) => {
    setLayers(previous => ({
      ...previous,
      [key]: !previous[key],
    }));
  };

  const handleSelectAsset = (assetId: string) => {
    setSelectedAssetId(assetId);
    setFocusAssetId(assetId);
    setInspectorOpen(true);
    onSelectAsset?.(assetId);
  };

  const handleMapError = useCallback((message: string | null) => {
    setMapError(message);
  }, []);

  const handleSimulateOutage = () => {
    if (!selectedAssetId || !onTriggerOutage) return;
    onTriggerOutage(selectedAssetId);
  };

  const backendFeatures = geoJsonData?.features ?? [];

  const getLayerCount = (layer: LayerKey, fallbackCount: number) => {
    if (!geoJsonData) return fallbackCount;

    return backendFeatures.filter(feature => {
      const properties = feature.properties ?? {};

      const featureLayer =
        getLayerKey(properties.layer) ??
        getLayerKey(properties.asset_type) ??
        getLayerKey(properties.type);

      return featureLayer === layer;
    }).length;
  };

  const totalVisibleAssets = geoJsonData
    ? backendFeatures.filter(feature => {
        const properties = feature.properties ?? {};

        const layer =
          getLayerKey(properties.layer) ??
          getLayerKey(properties.asset_type) ??
          getLayerKey(properties.type);

        return layer ? layers[layer] : false;
      }).length
    : (
        (layers.transformers ? INITIAL_TRANSFORMERS.length : 0) +
        (layers.poles ? INITIAL_POLES.length : 0) +
        (layers.meters ? INITIAL_METERS.length : 0) +
        (layers.switches ? INITIAL_SWITCHES.length : 0)
      );

  const transformersAtRisk = INITIAL_TRANSFORMERS.filter(asset => {
    const rated = Number(asset.rated_kva);
    const load = getTransformerAdmdLoadKva(asset);
    return rated > 0 && load / rated >= 0.9;
  }).length;

  const openSwitches = INITIAL_SWITCHES.filter(
    asset => String(asset.current_state).toLowerCase() === 'open'
  ).length;

  const layerOptions = [
    {
      key: 'transformers' as const,
      label: 'Transformers',
      count: getLayerCount('transformers', INITIAL_TRANSFORMERS.length),
      color: '#3875FF',
      shape: 'square',
    },
    {
      key: 'poles' as const,
      label: 'Poles',
      count: getLayerCount('poles', INITIAL_POLES.length),
      color: '#FF7518',
      shape: 'circle',
    },
    {
      key: 'meters' as const,
      label: 'Meters',
      count: getLayerCount('meters', INITIAL_METERS.length),
      color: '#FF3048',
      shape: 'circle',
    },
    {
      key: 'switches' as const,
      label: 'Switches',
      count: getLayerCount('switches', INITIAL_SWITCHES.length),
      color: '#43546B',
      shape: 'diamond',
    },
  ];

  const apiAssetDetails = getApiDetails(assetDetail);

  const displayedDetails =
    apiAssetDetails.length > 0
      ? apiAssetDetails
      : selectedAsset?.details ?? [];

  return (
    <div className="relative isolate h-[calc(100vh-4rem)] min-h-[550px] overflow-hidden bg-[#f4f7fb] text-[#0d172a]">

      {/* GIS MAP */}
      <main className="absolute inset-0">
        <GisMap
          layers={layers}
          onSelectAsset={handleSelectAsset}
          focusAssetId={focusAssetId}
          resizeKey={resizeKey}
          geoJsonData={geoJsonData as any}
          onMapError={handleMapError}
        />
      </main>

      {/* DATA STATUS AND REFRESH */}
      <div className="absolute right-4 top-4 z-20 flex items-center gap-2">
        <span className={`rounded-lg border px-3 py-2 text-[11px] font-medium shadow-sm ${
          usingFallback
            ? 'border-[#ffcd97] bg-[#fff8ef] text-[#d66a00]'
            : 'border-[#b8ead8] bg-white text-[#008d66]'
        }`}>
          {layersLoading
            ? 'Loading GIS data...'
            : usingFallback
              ? 'Local sample data'
              : 'Backend GIS data'}
        </span>

        <button
          type="button"
          onClick={() => void loadGisLayers(true)}
          disabled={refreshing || layersLoading}
          className="flex h-9 items-center gap-2 rounded-lg border border-[#dee6f0] bg-white px-3 text-xs font-semibold text-[#0d172a] shadow-md hover:bg-[#f7f9fc] disabled:cursor-not-allowed disabled:opacity-60"
          aria-label="Refresh GIS data"
        >
          <RefreshCw
            size={14}
            className={refreshing ? 'animate-spin' : ''}
          />
          {refreshing ? 'Refreshing' : 'Refresh'}
        </button>
      </div>

      {/* API STATUS MESSAGE */}
      {apiError && (
        <div className="absolute right-4 top-[60px] z-30 flex max-w-[360px] items-start gap-2 rounded-lg border border-[#ffcd97] bg-[#fff8ef] p-3 shadow-lg">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff7900]" />
          <p className="text-[11px] leading-5 text-[#a95700]">
            {apiError}
          </p>
          <button
            type="button"
            onClick={() => setApiError(null)}
            className="ml-1 text-[#a95700]"
            aria-label="Dismiss API message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* MAP ERROR MESSAGE */}
      {mapError && (
        <div className="absolute bottom-24 left-1/2 z-40 flex max-w-[min(560px,calc(100%-2rem))] -translate-x-1/2 items-start gap-2 rounded-lg border border-[#ffcaca] bg-white px-4 py-3 shadow-xl">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e33445]" />
          <p className="text-xs leading-5 text-[#a51f2d]">
            {mapError}
          </p>
          <button
            type="button"
            onClick={() => setMapError(null)}
            className="ml-2 text-[#a51f2d]"
            aria-label="Dismiss map error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* SERVICE TERRITORY */}
      <div className="absolute left-4 top-4 z-20 w-[284px] rounded-xl border border-[#dee6f0] bg-white p-4 shadow-lg">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#60779a]">
          Network
        </p>
        <h2 className="mt-1 text-lg font-semibold text-[#0d172a]">
          Moratuwa South
        </h2>
        <p className="mt-1 text-xs text-[#60779a]">
          Electrical distribution network
        </p>
      </div>

      {/* SEARCH RESULTS */}
      {normalizedSearch && (
        <div className="absolute left-[312px] top-4 z-30 w-[280px] rounded-xl border border-[#dee6f0] bg-white p-2 shadow-lg">
          {searchMatches.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-[#60779a]">
              No matching assets
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {searchMatches.map(asset => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => handleSelectAsset(asset.id)}
                  className="flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#f4f7fb]"
                >
                  <span className="font-semibold text-[#0d172a]">
                    {asset.code}
                  </span>
                  <span className="text-[11px] text-[#60779a]">
                    {asset.type}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MAP LAYERS PANEL */}
      {!layersOpen && (
        <button
          type="button"
          onClick={() => setLayersOpen(true)}
          className="absolute left-4 top-28 z-30 rounded-lg border border-[#dee6f0] bg-white px-3 py-2 text-xs font-semibold text-[#0d172a] shadow-md hover:bg-[#f7f9fc]"
        >
          Map layers
        </button>
      )}

      {layersOpen && (
        <aside
          className={`absolute left-4 top-28 z-30 flex w-[270px] flex-col overflow-hidden rounded-xl border border-[#dee6f0] bg-white shadow-[0_12px_28px_rgba(32,56,88,0.14)] ${
            layersMinimized ? 'h-auto' : ''
          }`}
        >
          <div className="flex h-[52px] items-center gap-2 border-b border-[#eef2f7] px-4">
            <div className="flex-1">
              <h2 className="text-xs font-bold text-[#0d172a]">
                Map layers
              </h2>
              <p className="text-[10px] text-[#00b388]">
                Live asset visibility
              </p>
            </div>

            <button
              type="button"
              onClick={() => setLayersMinimized(previous => !previous)}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-[#f7f9fc] text-[#60779a] hover:bg-[#eaf0f7]"
              aria-label={layersMinimized ? 'Expand layers' : 'Minimize layers'}
            >
              {layersMinimized ? <Plus size={15} /> : <Minus size={15} />}
            </button>

            <button
              type="button"
              onClick={() => setLayersOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-[#f7f9fc] text-[#60779a] hover:bg-[#eaf0f7]"
              aria-label="Close map layers"
            >
              <X size={15} />
            </button>
          </div>

          {!layersMinimized && (
            <>
              <div className="flex flex-col px-4">
                {layerOptions.map(option => (
                  <div
                    key={option.key}
                    className="flex h-[78px] items-center gap-3 border-b border-[#eef2f7]"
                  >
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center"
                      style={{
                        border: `1px solid ${option.color}`,
                        borderRadius: option.shape === 'circle' ? '50%' : '3px',
                      }}
                    >
                      <span
                        className="h-[8px] w-[8px]"
                        style={{
                          backgroundColor: option.color,
                          borderRadius: option.shape === 'circle' ? '50%' : '2px',
                          transform: option.shape === 'diamond' ? 'rotate(45deg)' : undefined,
                        }}
                      />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[#0d172a]">
                        {option.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#60779a]">
                        {option.count.toLocaleString()} assets
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={layers[option.key]}
                      aria-label={`Toggle ${option.label}`}
                      onClick={() => toggleLayer(option.key)}
                      className={`relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors ${
                        layers[option.key] ? 'bg-[#0755df]' : 'bg-[#cbd5e1]'
                      }`}
                    >
                      <span
                        className={`absolute left-0 top-[3px] h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                          layers[option.key] ? 'translate-x-[17px]' : 'translate-x-[3px]'
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>

              {/* NETWORK LEGEND */}
              <div className="flex flex-col gap-2 px-[13px] py-[11px]">
                <div className="flex items-center gap-[7px]">
                  <span
                    className="h-[3px] w-[22px] rounded"
                    style={{ backgroundColor: VOLTAGE_LEVEL_COLORS['33kV'] }}
                  />
                  <span className="text-[11px] text-[#60779a]">
                    33kV Primary
                  </span>
                </div>

                <div className="flex items-center gap-[7px]">
                  <span
                    className="h-[3px] w-[22px] rounded"
                    style={{ backgroundColor: VOLTAGE_LEVEL_COLORS['11kV'] }}
                  />
                  <span className="text-[11px] text-[#60779a]">
                    11kV Feeder
                  </span>
                </div>

                <div className="flex items-center gap-[7px]">
                  <span
                    className="h-[3px] w-[22px] rounded"
                    style={{ backgroundColor: VOLTAGE_LEVEL_COLORS['400V_LV'] }}
                  />
                  <span className="text-[11px] text-[#60779a]">
                    400V LV drop
                  </span>
                </div>
              </div>
            </>
          )}
        </aside>
      )}

      {/* SELECTED ASSET DETAILS */}
      {inspectorOpen && selectedAsset && (
        <aside className="absolute right-4 top-16 bottom-4 z-30 flex w-[390px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-xl border border-[#dee6f0] bg-white shadow-xl">

          {/* ASSET HEADING */}
          <div className="relative border-b border-[#dee6f0] px-[18px] pb-4 pt-6">
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              className="absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-md bg-[#f7f9fc] text-[#60779a] hover:bg-[#eaf0f7]"
              aria-label="Close asset details"
            >
              <X size={16} />
            </button>

            <p className="text-[10px] font-medium uppercase text-[#005bff]">
              {selectedAsset.type}
            </p>

            <h2 className="mt-2 text-[21px] font-semibold text-[#080f1a]">
              {selectedAsset.code}
            </h2>

            <div className="mt-2 flex items-center gap-2">
              <span className="h-[6px] w-[6px] rounded-full bg-[#00b388]" />
              <span className="text-[11px] text-[#00b388]">
                {selectedTransformer?.status ?? 'Asset selected'}
              </span>
            </div>

            {isDraftMode && (
              <span className="mt-3 inline-flex rounded-md border border-[#ffcd97] bg-[#fff8ef] px-2 py-1 text-[10px] font-semibold text-[#d66a00]">
                Draft mode
              </span>
            )}

            {onTriggerOutage && (
              <button
                type="button"
                onClick={handleSimulateOutage}
                disabled={!selectedAssetId}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#e33445] px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#c92536] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <AlertTriangle size={14} />
                Simulate Outage
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">

            {assetDetailLoading && (
              <div className="border-b border-[#dee6f0] px-[18px] py-3 text-[11px] text-[#60779a]">
                Loading live asset details...
              </div>
            )}

            {assetDetailError && (
              <div className="border-b border-[#dee6f0] bg-[#fff8ef] px-[18px] py-3 text-[11px] text-[#a95700]">
                {assetDetailError}
              </div>
            )}

            {/* OVERLOAD ALERT */}
            {selectedTransformer && (() => {
              const rated = Number(selectedTransformer.rated_kva);
              const load = getTransformerAdmdLoadKva(selectedTransformer);
              const percentage = rated > 0
                ? Math.min((load / rated) * 100, 100)
                : 0;

              if (percentage < 90) return null;

              return (
                <div className="border-b border-[#dee6f0] p-3">
                  <div className="flex gap-3 rounded-lg border border-[#ffcd97] bg-[#fff8ef] p-3">
                    <AlertTriangle className="h-[17px] w-[17px] shrink-0 text-[#ff7900]" />
                    <div>
                      <p className="text-xs text-[#ff7900]">
                        Overload risk detected
                      </p>
                      <p className="mt-1 text-[11px] text-[#f74f00]">
                        Current demand is approaching rated capacity.
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ASSET DETAILS */}
            <section className="border-b border-[#dee6f0] px-[18px] py-[18px]">
              <h3 className="mb-4 text-[13px] font-bold text-[#080f1a]">
                Asset details
              </h3>

              <div className="space-y-3">
                {displayedDetails.map(([label, value]) => (
                  <div
                    key={label}
                    className="flex items-start justify-between gap-3 text-[11px]"
                  >
                    <span className="text-[#60779a]">{label}</span>
                    <span className="max-w-[60%] break-words text-right text-[#08254e]">
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* TRANSFORMER CAPACITY */}
            {selectedTransformer && (() => {
              const rated = Number(selectedTransformer.rated_kva);
              const load = getTransformerAdmdLoadKva(selectedTransformer);
              const percentage = rated > 0
                ? Math.min((load / rated) * 100, 100)
                : 0;

              return (
                <section className="border-b border-[#dee6f0] px-[18px] py-[18px]">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-bold text-[#080f1a]">
                      Capacity loading
                    </h3>
                    <span className="text-[13px] font-bold text-[#ff202a]">
                      {percentage.toFixed(0)}%
                    </span>
                  </div>

                  <div className="mt-4 h-[7px] overflow-hidden rounded-full bg-[#ffe0e0]">
                    <div
                      className="h-full rounded-full bg-[#f21c2a]"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <div className="mt-3 flex justify-between">
                    <div>
                      <p className="text-xs text-[#08254e]">
                        {Number(load.toFixed(1))} kVA
                      </p>
                      <p className="mt-1 text-[10px] text-[#60779a]">
                        Dynamic ADMD load (0.4)
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-xs text-[#08254e]">
                        {rated} kVA
                      </p>
                      <p className="mt-1 text-[10px] text-[#60779a]">
                        Rated capacity
                      </p>
                    </div>
                  </div>
                </section>
              );
            })()}
          </div>
        </aside>
      )}

      {/* NETWORK STATISTICS */}
      <div className="absolute bottom-4 left-1/2 z-20 grid w-[min(919px,calc(100%-2rem))] -translate-x-1/2 grid-cols-4 overflow-hidden rounded-xl border border-[#dee6f0] bg-white/95 shadow-lg">
        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">Visible assets</p>
          <p className="mt-1 text-[17px] font-semibold text-[#0d172a]">
            {totalVisibleAssets.toLocaleString()}
          </p>
        </div>

        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">Transformers at risk</p>
          <p className="mt-1 text-[17px] font-semibold text-[#ff202a]">
            {transformersAtRisk}
          </p>
        </div>

        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">Open switches</p>
          <p className="mt-1 text-[17px] font-semibold text-[#0d172a]">
            {openSwitches}
          </p>
        </div>

        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">Active field teams</p>
          <p className="mt-1 text-[17px] font-semibold text-[#00a575]">
            —
          </p>
        </div>
      </div>
    </div>
  );
};

export default GisCockpit;
