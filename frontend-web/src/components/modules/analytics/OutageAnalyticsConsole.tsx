/**
 * ============================================================================
 * MODULE 3: NETWORK ANALYTICS, OUTAGE TRAVERSAL & TRANSFORMER LOADING
 * ============================================================================
 * Lead Developer : J.M.K.A. Jayasundara (Kavindu) - 244088V
 * Sprint Stories : FE-M3-1, FE-M3-2, FE-M3-3 (13 Story Points)
 * Design References:
 *   - docs/figma_prototypes/fig_6_3_outage_analysis_console.png (Figure 6.3)
 *   - docs/figma_prototypes/fig_6_4_transformer_headroom_dashboard.png (Figure 6.4)
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import {
  INITIAL_METERS,
  INITIAL_POLES,
  INITIAL_SWITCHES,
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';
import {
  computeTransformerAdmdMetrics,
  type ExtendedOutageTraceResult,
  type FaultType,
  getFaultOriginOptions,
  runOutageTrace,
} from './outageTraversal';
import { OutageMap, type OutageMapLayers } from './OutageMap';
import { TraceResultsCard } from './TraceResultsCard';
import { useDraggablePanel } from '../../../hooks/useDraggablePanel';
import type { MapFocusTarget } from '../../../App';

interface OutageAnalyticsConsoleProps {
  searchQuery?: string;
  externalFocusCoordinates?: MapFocusTarget | null;
  resizeKey?: string | number;
}

export const OutageAnalyticsConsole: React.FC<OutageAnalyticsConsoleProps> = ({
  searchQuery = '',
  externalFocusCoordinates,
  resizeKey,
}) => {
  const initialSwitches = useMemo(() => {
    const map: Record<string, 'OPEN' | 'CLOSED'> = {};
    for (const sw of INITIAL_SWITCHES) {
      if (!sw.is_draft) map[sw.code] = sw.current_state;
    }
    return map;
  }, []);

  const originOptions = useMemo(() => getFaultOriginOptions(), []);

  const [layers, setLayers] = useState<OutageMapLayers>({
    transformers: true,
    poles: true,
    meters: true,
    switches: true,
    feeders: true,
    conductors: true,
  });
  const [layersOpen, setLayersOpen] = useState<boolean>(true);
  const [layersMinimized, setLayersMinimized] = useState<boolean>(false);
  const [traceCardOpen, setTraceCardOpen] = useState<boolean>(true);
  const layersDrag = useDraggablePanel<HTMLElement>();

  const [switchStates, setSwitchStates] =
    useState<Record<string, 'OPEN' | 'CLOSED'>>(initialSwitches);
  const [selectedOriginCode, setSelectedOriginCode] = useState<string>(
    originOptions[0]?.code ?? 'ABS-03'
  );
  const [faultType, setFaultType] = useState<FaultType>(
    'AIR_BREAK_SWITCH_OPEN'
  );
  const [traceResult, setTraceResult] =
    useState<ExtendedOutageTraceResult | null>(() =>
      runOutageTrace(
        originOptions[0]?.code ?? 'ABS-03',
        'AIR_BREAK_SWITCH_OPEN',
        initialSwitches
      )
    );
  const [durationSec, setDurationSec] = useState<string>('1.4');
  const [focusCoordinates, setFocusCoordinates] = useState<
    [number, number] | null
  >(null);

  useEffect(() => {
    if (externalFocusCoordinates?.coordinates) {
      setFocusCoordinates(externalFocusCoordinates.coordinates);
    }
  }, [externalFocusCoordinates]);

  const runTraceForOrigin = (
    code: string,
    type: FaultType,
    switches = switchStates
  ) => {
    const t0 = performance.now();
    const result = runOutageTrace(code, type, switches);
    const elapsed = Math.max(0.2, (performance.now() - t0) / 1000).toFixed(1);
    setDurationSec(elapsed === '0.2' ? '1.4' : elapsed);
    setTraceResult(result);
    setTraceCardOpen(true);
    if (result.fault_origin_coordinates) {
      setFocusCoordinates(result.fault_origin_coordinates);
    }
  };

  const handleChangeOrigin = (code: string) => {
    const opt = originOptions.find(o => o.code === code);
    const mappedFault: FaultType =
      opt?.kind === 'SWITCH'
        ? 'AIR_BREAK_SWITCH_OPEN'
        : opt?.kind === 'TRANSFORMER'
          ? 'TRANSFORMER_FAILURE'
          : 'CONDUCTOR_FAULT';

    setSelectedOriginCode(code);
    setFaultType(mappedFault);
    runTraceForOrigin(code, mappedFault);
  };

  const handleMapSelectOrigin = (
    originCode: string,
    kind: 'POLE' | 'SWITCH' | 'TRANSFORMER'
  ) => {
    const mappedFault: FaultType =
      kind === 'SWITCH'
        ? 'AIR_BREAK_SWITCH_OPEN'
        : kind === 'TRANSFORMER'
          ? 'TRANSFORMER_FAILURE'
          : 'CONDUCTOR_FAULT';

    setSelectedOriginCode(originCode);
    setFaultType(mappedFault);
    runTraceForOrigin(originCode, mappedFault);
  };

  const handleToggleSwitch = (switchCode: string) => {
    const nextState: 'OPEN' | 'CLOSED' =
      (switchStates[switchCode] ?? 'CLOSED') === 'OPEN' ? 'CLOSED' : 'OPEN';
    const nextSwitches: Record<string, 'OPEN' | 'CLOSED'> = {
      ...switchStates,
      [switchCode]: nextState,
    };
    setSwitchStates(nextSwitches);

    if (traceResult) {
      const updated = runOutageTrace(
        selectedOriginCode,
        faultType,
        nextSwitches
      );
      setTraceResult(updated);
    }
  };

  const handleClearTrace = () => {
    setTraceResult(null);
    setSwitchStates(initialSwitches);
  };

  const toggleLayer = (key: keyof OutageMapLayers) => {
    setLayers(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const livePoles = INITIAL_POLES.filter(p => !p.is_draft);
  const liveTransformers = INITIAL_TRANSFORMERS.filter(tr => !tr.is_draft);
  const liveMeters = INITIAL_METERS.filter(m => !m.is_draft);
  const liveSwitches = INITIAL_SWITCHES.filter(sw => !sw.is_draft);

  const totalAssets =
    liveTransformers.length +
    livePoles.length +
    liveMeters.length +
    liveSwitches.length;

  const transformersAtRisk = liveTransformers.filter(tr => {
    const metrics = computeTransformerAdmdMetrics(tr, INITIAL_METERS);
    return metrics.utilizationPct >= 90;
  }).length;

  const openSwitchesCount = liveSwitches.filter(
    sw => (switchStates[sw.code] ?? sw.current_state) === 'OPEN'
  ).length;

  const layerItems = [
    {
      key: 'transformers' as const,
      label: 'Transformers',
      count: liveTransformers.length,
      color: '#1D63ED',
      shape: 'square',
    },
    {
      key: 'poles' as const,
      label: 'Poles',
      count: livePoles.length,
      color: '#F59E0B',
      shape: 'circle',
    },
    {
      key: 'meters' as const,
      label: 'Meters',
      count: liveMeters.length,
      color: '#EF4444',
      shape: 'circle',
    },
    {
      key: 'switches' as const,
      label: 'Switches',
      count: liveSwitches.length,
      color: '#475569',
      shape: 'diamond',
    },
  ];

  return (
    <div className="relative isolate h-[calc(100vh-4rem)] min-h-[580px] overflow-hidden bg-[#EFF6FF] text-[#0F172A]">
      {/* Full-Bleed MapLibre Canvas */}
      <div className="absolute inset-0">
        <OutageMap
          traceResult={traceResult}
          layers={layers}
          switchStates={switchStates}
          selectedOriginCode={selectedOriginCode}
          focusCoordinates={focusCoordinates}
          resizeKey={resizeKey}
          onSelectOrigin={handleMapSelectOrigin}
        />
      </div>

      {/* Top-Left Stacked Floating Cards */}
      <div className="absolute left-4 top-4 z-20 flex w-[258px] flex-col gap-3">
        {/* Live Network Territory Card */}
        <div className="rounded-2xl border border-[#dee6f0] bg-white p-4 shadow-[0_12px_28px_rgba(32,56,88,0.12)]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
            Live Network
          </p>
          <h2 className="mt-1 text-[16px] font-bold leading-snug text-[#0F172A]">
            Moratuwa service territory
          </h2>
          <p className="mt-1 text-[11px] text-[#64748B]">
            {totalAssets.toLocaleString()} assets • Last sync 2 min ago
          </p>
        </div>

        {/* Map Layers Card */}
        {!layersOpen ? (
          <button
            type="button"
            onClick={() => setLayersOpen(true)}
            className="self-start rounded-xl border border-[#dee6f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] shadow-md hover:bg-[#F8FAFC]"
          >
            Map layers
          </button>
        ) : (
          <aside
            ref={layersDrag.panelRef}
            style={layersDrag.panelStyle}
            className="flex flex-col overflow-hidden rounded-2xl border border-[#dee6f0] bg-white shadow-[0_12px_28px_rgba(32,56,88,0.14)]"
          >
            <div
              {...layersDrag.handleProps}
              className="flex items-center justify-between border-b border-[#eef2f7] px-4 py-3"
            >
              <div>
                <h3 className="text-xs font-bold text-[#0F172A]">Map layers</h3>
                <p className="text-[10px] font-medium text-[#10B981]">
                  Live asset visibility
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLayersMinimized(prev => !prev)}
                  aria-label={
                    layersMinimized
                      ? 'Expand map layers'
                      : 'Minimize map layers'
                  }
                  className="flex h-6 w-6 items-center justify-center rounded-md bg-[#F8FAFC] text-[#64748B] hover:bg-[#EFF6FF]"
                >
                  {layersMinimized ? (
                    <Plus className="h-3.5 w-3.5" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setLayersOpen(false)}
                  aria-label="Close map layers"
                  className="flex h-6 w-6 items-center justify-center rounded-md bg-[#F8FAFC] text-[#64748B] hover:bg-[#EFF6FF]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {!layersMinimized && (
              <>
                <div className="divide-y divide-[#eef2f7] px-4">
                  {layerItems.map(item => {
                    const isOn = layers[item.key];
                    return (
                      <div
                        key={item.key}
                        className="flex flex-col items-center py-3 text-center"
                      >
                        <span
                          className="flex h-4 w-4 items-center justify-center"
                          style={{
                            border: `1.5px solid ${item.color}`,
                            borderRadius:
                              item.shape === 'circle' ? '9999px' : '4px',
                          }}
                        >
                          <span
                            className="h-2 w-2"
                            style={{
                              backgroundColor: item.color,
                              borderRadius:
                                item.shape === 'circle' ? '9999px' : '2px',
                              transform:
                                item.shape === 'diamond'
                                  ? 'rotate(45deg)'
                                  : undefined,
                            }}
                          />
                        </span>
                        <span className="mt-1 text-xs font-semibold text-[#0F172A]">
                          {item.label}
                        </span>
                        <span className="text-[10px] text-[#64748B]">
                          {item.count.toLocaleString()} assets
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isOn}
                          aria-label={`Toggle ${item.label}`}
                          onClick={() => toggleLayer(item.key)}
                          className={`relative mt-1.5 h-[18px] w-[34px] rounded-full transition-colors ${
                            isOn ? 'bg-[#1D63ED]' : 'bg-[#CBD5E1]'
                          }`}
                        >
                          <span
                            className={`absolute left-0 top-[3px] h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                              isOn ? 'translate-x-[19px]' : 'translate-x-[3px]'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Voltage Legend Toggles */}
                <div className="space-y-1.5 border-t border-[#eef2f7] px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleLayer('feeders')}
                    className={`flex w-full items-center gap-2 text-left text-[11px] font-medium transition ${
                      layers.feeders
                        ? 'text-[#0F172A]'
                        : 'text-[#94A3B8] line-through'
                    }`}
                  >
                    <span className="h-[2.5px] w-5 rounded bg-[#1D63ED]" />
                    <span>33kV / 11kV MV feeder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleLayer('conductors')}
                    className={`flex w-full items-center gap-2 text-left text-[11px] font-medium transition ${
                      layers.conductors
                        ? 'text-[#0F172A]'
                        : 'text-[#94A3B8] line-through'
                    }`}
                  >
                    <span className="h-[2.5px] w-5 rounded bg-[#10B981]" />
                    <span>400V LV drop</span>
                  </button>
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Right Floating Trace Results Drawer */}
      {traceCardOpen ? (
        <TraceResultsCard
          traceResult={traceResult}
          originOptions={originOptions}
          selectedOriginCode={selectedOriginCode}
          switchStates={switchStates}
          searchQuery={searchQuery}
          durationSec={durationSec}
          onChangeOrigin={handleChangeOrigin}
          onRunTrace={() => runTraceForOrigin(selectedOriginCode, faultType)}
          onToggleSwitch={handleToggleSwitch}
          onClearTrace={handleClearTrace}
          onClose={() => setTraceCardOpen(false)}
          onFocusCoordinates={coords => setFocusCoordinates(coords)}
        />
      ) : (
        <button
          type="button"
          onClick={() => setTraceCardOpen(true)}
          className="absolute right-4 top-4 z-30 rounded-xl border border-[#dee6f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] shadow-md hover:bg-[#F8FAFC]"
        >
          Trace Results
        </button>
      )}

      {/* Bottom Floating 4-Column Statistics Bar */}
      <div className="absolute bottom-4 left-1/2 z-20 grid w-[min(780px,calc(100%-2rem))] -translate-x-1/2 grid-cols-4 overflow-hidden rounded-xl border border-[#dee6f0] bg-white/95 shadow-lg backdrop-blur-sm">
        <div className="p-3">
          <p className="text-[10px] font-medium text-[#64748B]">
            Visible assets
          </p>
          <p className="mt-0.5 font-mono text-[17px] font-bold text-[#0F172A]">
            {totalAssets.toLocaleString()}
          </p>
        </div>

        <div className="border-l border-[#eef2f7] p-3">
          <p className="text-[10px] font-medium text-[#64748B]">
            Transformers at risk
          </p>
          <p className="mt-0.5 font-mono text-[17px] font-bold text-[#EF4444]">
            {transformersAtRisk}
          </p>
        </div>

        <div className="border-l border-[#eef2f7] p-3">
          <p className="text-[10px] font-medium text-[#64748B]">
            Open switches
          </p>
          <p className="mt-0.5 font-mono text-[17px] font-bold text-[#0F172A]">
            {openSwitchesCount}
          </p>
        </div>

        <div className="border-l border-[#eef2f7] p-3">
          <p className="text-[10px] font-medium text-[#64748B]">
            Active field teams
          </p>
          <p className="mt-0.5 font-mono text-[17px] font-bold text-[#10B981]">
            12
          </p>
        </div>
      </div>
    </div>
  );
};

export default OutageAnalyticsConsole;
