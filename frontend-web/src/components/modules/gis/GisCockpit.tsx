
import React, { useEffect, useMemo, useState } from 'react';
import { X, Minus, Plus, AlertTriangle } from 'lucide-react';

import GisMap from './GisMap';
import { VOLTAGE_LEVEL_COLORS } from './voltageColors';
import { BasemapSwitcher } from '../../common/BasemapSwitcher';
import type { BasemapId } from '../../common/mapBasemaps';
import { useDraggablePanel } from '../../../hooks/useDraggablePanel';
import type { GlobalFiltersState } from '../../layout';
import type { MapFocusTarget } from '../../../App';

import { api } from '../../../services/api';
import type { GisGeoJsonFeature } from '../../../types';
import type { MaintenanceAsset } from '../../../services/maintenanceService';

interface GisCockpitProps {
  onTriggerOutage?: (originId: string) => void;
  onSelectAsset?: (assetId: string) => void;
  searchQuery?: string;
  selectedExternalAssetId?: string | null;
  focusTarget?: MapFocusTarget | null;
  globalFilters?: GlobalFiltersState;
  resizeKey?: string | number;
  isDraftMode?: boolean;
}

interface LiveTransformerSummary {
  id: string;
  code: string;
  status: string;
  rated_kva: number;
  dynamic_admd_load_kva: number;
  utilization_pct: number;
  load_status: string;
}

function toMaintenanceAsset(feature: GisGeoJsonFeature): MaintenanceAsset | null {
  if (!feature.geometry) return null;
  const props = feature.properties;
  const assetType = String(props.asset_type ?? '').toUpperCase();
  const code = String(props.code ?? props.meter_no ?? feature.id);
  const voltage = String(
    props.voltage_level ??
      (props.voltage_kv ? `${props.voltage_kv}kV` : undefined) ??
      (props.primary_voltage_kv ? `${props.primary_voltage_kv}kV` : '')
  );
  return {
    id: feature.id,
    code,
    type: assetType,
    status: String(props.status ?? props.current_state ?? 'NORMAL'),
    voltage,
    geometry: {
      type: feature.geometry.type,
      coordinates: feature.geometry.coordinates,
    },
    properties: props,
  };
}

function firstCoordinate(feature: GisGeoJsonFeature): [number, number] | undefined {
  if (!feature.geometry) return undefined;
  if (feature.geometry.type === 'Point') {
    return feature.geometry.coordinates as [number, number];
  }
  if (feature.geometry.type === 'LineString' && feature.geometry.coordinates.length > 0) {
    return feature.geometry.coordinates[0] as [number, number];
  }
  return undefined;
}

function toSearchAsset(feature: GisGeoJsonFeature): SearchAsset {
  const props = feature.properties;
  const assetType = String(props.asset_type ?? '').toUpperCase();
  const code = String(props.code ?? props.meter_no ?? feature.id);
  const coordinates = firstCoordinate(feature);

  switch (assetType) {
    case 'SUBSTATION':
      return {
        id: feature.id,
        code,
        name: String(props.name ?? code),
        type: 'Substation',
        coordinates,
        details: [
          ['Code', code],
          ['Primary Voltage', `${props.primary_voltage_kv ?? '—'} kV`],
          ['Secondary Voltage', `${props.secondary_voltage_kv ?? '—'} kV`],
          ['Capacity', `${props.capacity_mva ?? '—'} MVA`],
          ['Status', props.is_draft ? 'Draft' : 'Live'],
        ],
      };
    case 'FEEDER':
      return {
        id: feature.id,
        code,
        name: code,
        type: 'Feeder',
        coordinates,
        details: [
          ['Feeder Code', code],
          ['Voltage', `${props.voltage_kv ?? '—'} kV`],
          ['Maximum Capacity', `${props.max_capacity_amps ?? '—'} A`],
          ['Status', String(props.status ?? '—')],
          ['Substation', String(props.substation_code ?? '—')],
        ],
      };
    case 'POLE':
      return {
        id: feature.id,
        code,
        name: code,
        type: 'Pole',
        coordinates,
        details: [
          ['Pole Code', code],
          ['Feeder', String(props.feeder_code ?? '—')],
          ['Pole Type', String(props.pole_type ?? '—')],
          ['Height', `${props.height_meters ?? '—'} m`],
          ['Condition', String(props.status ?? '—')],
        ],
      };
    case 'CONDUCTOR':
      return {
        id: feature.id,
        code,
        name: code,
        type: 'Conductor',
        coordinates,
        details: [
          ['Segment', code],
          ['Feeder', String(props.feeder_code ?? '—')],
          ['Start Pole', String(props.start_pole_code ?? '—')],
          ['End Pole', String(props.end_pole_code ?? '—')],
          ['Voltage', String(props.voltage_level ?? '—')],
          ['Length', `${props.length_meters ?? '—'} m`],
        ],
      };
    case 'TRANSFORMER':
      return {
        id: feature.id,
        code,
        name: code,
        type: 'Transformer',
        coordinates,
        details: [
          ['Transformer Code', code],
          ['Feeder', String(props.feeder_code ?? '—')],
          ['Pole', String(props.pole_code ?? '—')],
          ['Rated Capacity', `${props.rated_kva ?? '—'} kVA`],
          ['Connected Meters', String(props.connected_customers ?? 0)],
          ['Load Status', String(props.load_status ?? 'NORMAL')],
        ],
      };
    case 'SWITCH':
      return {
        id: feature.id,
        code,
        name: code,
        type: 'Switch',
        coordinates,
        details: [
          ['Switch Code', code],
          ['Pole', String(props.pole_code ?? '—')],
          ['Type', String(props.switch_type ?? '—')],
          ['Current State', String(props.current_state ?? '—')],
          ['Normal State', String(props.normal_state ?? '—')],
        ],
      };
    default:
      return {
        id: feature.id,
        code,
        name: String(props.customer_name ?? code),
        type: 'Meter',
        coordinates,
        details: [
          ['Meter No', code],
          ['Customer', String(props.customer_name ?? '—')],
          ['Transformer', String(props.transformer_code ?? '—')],
          ['Tariff', String(props.tariff_category ?? '—')],
          ['Contract Demand', `${props.contract_demand_kva ?? '—'} kVA`],
        ],
      };
  }
}

interface SearchAsset {
  id: string;
  code: string;
  name: string;
  type: string;
  coordinates?: [number, number];
  details: Array<[string, string]>;
}

export const GisCockpit: React.FC<GisCockpitProps> = ({
  onSelectAsset,
  searchQuery,
  selectedExternalAssetId,
  focusTarget,
  globalFilters,
  resizeKey,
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
  const [basemap, setBasemap] = useState<BasemapId>('muted');

  const [layersOpen, setLayersOpen] = useState(true);
  const [layersMinimized, setLayersMinimized] = useState(false);
  const {
    bindPanel: bindLayersPanel,
    panelStyle: layersPanelStyle,
    handleProps: layersHandleProps,
  } = useDraggablePanel<HTMLElement>();

  const [inspectorOpen, setInspectorOpen] = useState(false);

  useEffect(() => {
    if (!selectedExternalAssetId) return;
    setSelectedAssetId(selectedExternalAssetId);
    setFocusAssetId(selectedExternalAssetId);
    setInspectorOpen(true);
  }, [selectedExternalAssetId]);

  const [liveFeatures, setLiveFeatures] = useState<GisGeoJsonFeature[]>([]);

  useEffect(() => {
    let active = true;
    api
      .getGisLayers()
      .then(response => {
        if (!active) return;
        setLiveFeatures(response.features ?? []);
      })
      .catch(() => {
        if (!active) return;
        setLiveFeatures([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const mapAssets = useMemo<MaintenanceAsset[]>(
    () =>
      liveFeatures
        .map(toMaintenanceAsset)
        .filter((item): item is MaintenanceAsset => item !== null),
    [liveFeatures]
  );

  const allAssets = useMemo<SearchAsset[]>(
    () => liveFeatures.map(toSearchAsset),
    [liveFeatures]
  );

  const liveTransformers = useMemo<LiveTransformerSummary[]>(
    () =>
      liveFeatures
        .filter(
          feature =>
            String(feature.properties.asset_type ?? '').toUpperCase() ===
            'TRANSFORMER'
        )
        .map(feature => {
          const props = feature.properties;
          return {
            id: feature.id,
            code: String(props.code ?? feature.id),
            status: String(props.status ?? 'NORMAL'),
            rated_kva: Number(props.rated_kva ?? 0),
            dynamic_admd_load_kva: Number(props.dynamic_admd_load_kva ?? 0),
            utilization_pct: Number(props.utilization_pct ?? 0),
            load_status: String(props.load_status ?? 'NORMAL'),
          };
        }),
    [liveFeatures]
  );

  const layerCounts = useMemo(() => {
    let transformers = 0;
    let poles = 0;
    let meters = 0;
    let switches = 0;
    let openSwitchCount = 0;

    for (const feature of liveFeatures) {
      const t = String(feature.properties.asset_type ?? '').toUpperCase();
      if (t === 'TRANSFORMER') transformers += 1;
      else if (t === 'POLE') poles += 1;
      else if (t === 'METER') meters += 1;
      else if (t === 'SWITCH') {
        switches += 1;
        if (
          String(feature.properties.current_state ?? '').toUpperCase() ===
          'OPEN'
        ) {
          openSwitchCount += 1;
        }
      }
    }

    return { transformers, poles, meters, switches, openSwitchCount };
  }, [liveFeatures]);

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

  const selectedTransformer = liveTransformers.find(
    asset => asset.id === selectedAssetId
  );

  const toggleLayer = (key: keyof typeof layers) => {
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

  const totalVisibleAssets =
    layerCounts.transformers +
    layerCounts.poles +
    layerCounts.meters +
    layerCounts.switches;

  const transformersAtRisk = liveTransformers.filter(
    asset =>
      asset.load_status === 'HIGH_LOAD' || asset.load_status === 'OVERLOADED'
  ).length;

  const openSwitches = layerCounts.openSwitchCount;

  const layerOptions = [
    {
      key: 'transformers' as const,
      label: 'Transformers',
      count: layerCounts.transformers,
      color: '#3875FF',
      shape: 'square',
    },
    {
      key: 'poles' as const,
      label: 'Poles',
      count: layerCounts.poles,
      color: '#FF7518',
      shape: 'circle',
    },
    {
      key: 'meters' as const,
      label: 'Meters',
      count: layerCounts.meters,
      color: '#FF3048',
      shape: 'circle',
    },
    {
      key: 'switches' as const,
      label: 'Switches',
      count: layerCounts.switches,
      color: '#43546B',
      shape: 'diamond',
    },
  ];

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[550px] flex-col overflow-hidden bg-[#f4f7fb] text-[#0d172a]">
      <div className="relative isolate min-h-0 flex-1 overflow-hidden">
      {/* GIS MAP */}
      <main className="absolute inset-0">
        <GisMap
          assets={mapAssets}
          layers={layers}
          onSelectAsset={handleSelectAsset}
          focusAssetId={focusAssetId}
          focusTarget={focusTarget}
          globalFilters={globalFilters}
          resizeKey={resizeKey}
          basemap={basemap}
          onBasemapChange={setBasemap}
        />
      </main>

      {/* TOP-LEFT STACK: SERVICE TERRITORY + BASEMAP PICKER */}
      <div className="absolute left-4 top-4 z-20 flex w-[284px] flex-col gap-2">
        <div className="rounded-xl border border-[#dee6f0] bg-white p-3.5 shadow-lg">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#60779a]">
            Network
          </p>
          <h2 className="mt-0.5 text-base font-semibold text-[#0d172a]">
            Moratuwa South
          </h2>
          <p className="mt-0.5 text-xs text-[#60779a]">
            Electrical distribution network
          </p>
        </div>
        <BasemapSwitcher value={basemap} onChange={setBasemap} />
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
          className="absolute left-4 top-[158px] z-30 rounded-lg border border-[#dee6f0] bg-white px-3 py-2 text-xs font-semibold text-[#0d172a] shadow-md hover:bg-[#f7f9fc]"
        >
          Map layers
        </button>
      )}
      {layersOpen && (
        <aside
          ref={bindLayersPanel}
          style={layersPanelStyle}
          className={`absolute left-4 top-[158px] z-30 flex w-[284px] flex-col overflow-hidden rounded-xl border border-[#dee6f0] bg-white shadow-[0_12px_28px_rgba(32,56,88,0.14)] ${
            layersMinimized ? 'h-auto' : ''
          }`}
        >
          <div
            {...layersHandleProps}
            className="flex h-[52px] items-center gap-2 border-b border-[#eef2f7] px-4"
          >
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
              {layersMinimized
                ? <Plus size={15} />
                : <Minus size={15} />
              }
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
                    className="flex items-center gap-3 border-b border-[#eef2f7] py-2.5"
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
        <aside className="absolute right-4 top-4 bottom-4 z-30 flex w-[390px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-xl border border-[#dee6f0] bg-white shadow-xl">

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
          </div>

          <div className="flex-1 overflow-y-auto">

            {/* OVERLOAD ALERT */}
            {selectedTransformer && (() => {
              const percentage = selectedTransformer.utilization_pct;

              if (
                selectedTransformer.load_status !== 'HIGH_LOAD' &&
                selectedTransformer.load_status !== 'OVERLOADED' &&
                percentage < 80
              ) {
                return null;
              }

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
                {selectedAsset.details.map(([label, value]) => (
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
              const rated = selectedTransformer.rated_kva;
              const load = selectedTransformer.dynamic_admd_load_kva;
              const percentage = Math.min(selectedTransformer.utilization_pct, 100);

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

      </div>

      {/* DOCKED NETWORK STATISTICS FOOTER (Outside Map Canvas — Keeps Bottom-Left Controls Unoccluded) */}
      <footer
        aria-label="GIS network KPI status strip"
        className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-[#dee6f0] bg-white px-4 text-xs"
      >
        <div className="flex min-w-0 items-center divide-x divide-[#eef2f7]">
          <div className="flex items-center gap-2 pr-4">
            <span className="text-[11px] text-[#60779a]">Visible assets</span>
            <span className="font-mono text-xs font-semibold text-[#0d172a]">
              {totalVisibleAssets.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-2 px-4">
            <span className="text-[11px] text-[#60779a]">Transformers at risk</span>
            <span className="font-mono text-xs font-semibold text-[#ff202a]">
              {transformersAtRisk}
            </span>
          </div>
          <div className="flex items-center gap-2 px-4">
            <span className="text-[11px] text-[#60779a]">Open switches</span>
            <span className="font-mono text-xs font-semibold text-[#0d172a]">
              {openSwitches}
            </span>
          </div>
          <div className="flex items-center gap-2 pl-4">
            <span className="text-[11px] text-[#60779a]">Active field teams</span>
            <span className="font-mono text-xs font-semibold text-[#00a575]">
              —
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default GisCockpit;
