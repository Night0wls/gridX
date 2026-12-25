
import React, { useEffect, useMemo, useState } from 'react';
import { X, Minus, Plus, AlertTriangle } from 'lucide-react';

import GisMap, { type GisMapViewport } from './GisMap';
import { ApprovedAssets } from '../planning/ApprovedAssets';
import { VOLTAGE_LEVEL_COLORS } from './voltageColors';
import { BasemapSwitcher } from '../../common/BasemapSwitcher';
import type { BasemapId } from '../../common/mapBasemaps';
import { useDraggablePanel } from '../../../hooks/useDraggablePanel';
import type { GlobalFiltersState } from '../../layout';
import type { MapFocusTarget } from '../../../App';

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
  selectedExternalAssetId?: string | null;
  focusTarget?: MapFocusTarget | null;
  globalFilters?: GlobalFiltersState;
  resizeKey?: string | number;
  isDraftMode?: boolean;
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
  const [viewport,setViewport] = useState<GisMapViewport|null>(null);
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

  const allAssets = useMemo<SearchAsset[]>(() => [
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
  ], []);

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
    INITIAL_TRANSFORMERS.length +
    INITIAL_POLES.length +
    INITIAL_METERS.length +
    INITIAL_SWITCHES.length;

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
      count: INITIAL_TRANSFORMERS.length,
      color: '#3875FF',
      shape: 'square',
    },
    {
      key: 'poles' as const,
      label: 'Poles',
      count: INITIAL_POLES.length,
      color: '#FF7518',
      shape: 'circle',
    },
    {
      key: 'meters' as const,
      label: 'Meters',
      count: INITIAL_METERS.length,
      color: '#FF3048',
      shape: 'circle',
    },
    {
      key: 'switches' as const,
      label: 'Switches',
      count: INITIAL_SWITCHES.length,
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
          onViewportChange={setViewport}
          layers={layers}
          onSelectAsset={handleSelectAsset}
          focusAssetId={focusAssetId}
          focusTarget={focusTarget}
          globalFilters={globalFilters}
          resizeKey={resizeKey}
          basemap={basemap}
          onBasemapChange={setBasemap}
        />
        <ApprovedAssets viewport={viewport} layers={layers}/>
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
