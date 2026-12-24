/**
 * ============================================================================
 * MODULE 3: NETWORK ANALYTICS, OUTAGE TRAVERSAL & TRANSFORMER LOADING
 * ============================================================================
 * Lead Developer : J.M.K.A. Jayasundara (Kavindu) - 244088V
 * Sprint Stories : FE-M3-1, FE-M3-2, FE-M3-3 (13 Story Points)
 * Live Backend   :
 *   - GET  /api/v1/gis/layers
 *   - POST /api/v1/analytics/outage-trace
 *   - GET  /api/v1/analytics/transformers/overload
 *   - GET  /api/v1/planning/drafts
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  FlaskConical,
  Map as MapIcon,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { MapFocusTarget } from '../../../App';
import { BasemapSwitcher } from '../../common/BasemapSwitcher';
import type { BasemapId } from '../../common/mapBasemaps';
import { AnalyticsLayersCard } from './AnalyticsLayersCard';
import { AnalyticsStatusFooter } from './AnalyticsStatusFooter';
import { CustomerImpactTable } from './CustomerImpactLedger';
import { OutageMap, type OutageMapLayers } from './OutageMap';
import { getSimulationModeBannerInfo } from './outageMapTooltips';
import { getPhaseUnbalanceSeverity } from './outageTraversal';
import { TraceResultsCard } from './TraceResultsCard';
import { TransformerHeadroomPanel } from './TransformerHeadroomPanel';
import { useAnalyticsData } from './useAnalyticsData';

interface OutageAnalyticsConsoleProps {
  searchQuery?: string;
  externalFocusCoordinates?: MapFocusTarget | null;
  resizeKey?: string | number;
}

type AnalyticsTab = 'map' | 'headroom';

export const OutageAnalyticsConsole: React.FC<OutageAnalyticsConsoleProps> = ({
  searchQuery = '',
  externalFocusCoordinates,
  resizeKey,
}) => {
  const analytics = useAnalyticsData();

  const [activeTab, setActiveTab] = useState<AnalyticsTab>('map');
  const [traceCardOpen, setTraceCardOpen] = useState(true);
  const [basemap, setBasemap] = useState<BasemapId>('muted');
  const [layers, setLayers] = useState<OutageMapLayers>({
    transformers: true,
    poles: true,
    meters: true,
    switches: true,
    feeders: true,
    conductors: true,
  });

  const { focusOnCoordinates, clearFocusRequest } = analytics;

  useEffect(() => {
    if (externalFocusCoordinates?.coordinates) {
      setActiveTab('map');
      focusOnCoordinates(externalFocusCoordinates.coordinates);
    }
  }, [externalFocusCoordinates, focusOnCoordinates]);

  const toggleLayer = (key: keyof OutageMapLayers) => {
    setLayers(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const transformersAtRisk = useMemo(() => {
    const summary = analytics.overloadReport?.summary;
    if (!summary) return 0;
    return summary.high_load_count + summary.overloaded_count;
  }, [analytics.overloadReport]);

  const phaseUnbalanceAlerts = useMemo(
    () =>
      (analytics.overloadReport?.transformers ?? []).filter(
        tr => getPhaseUnbalanceSeverity(tr.phase_unbalance_pct) === 'WARNING'
      ).length,
    [analytics.overloadReport]
  );

  const openSwitchesCount = useMemo(
    () =>
      analytics.network.switches.filter(
        sw =>
          (analytics.effectiveSwitchStates[sw.code] ?? sw.currentState) ===
          'OPEN'
      ).length,
    [analytics.network.switches, analytics.effectiveSwitchStates]
  );

  const overrideCount = Object.keys(analytics.switchOverrides).length;

  const selectedDraftLabel = useMemo(() => {
    if (!analytics.selectedDraftId) return null;
    const match = analytics.drafts.find(
      d => d.id === analytics.selectedDraftId
    );
    return match?.draft_code ?? match?.draft_name ?? null;
  }, [analytics.selectedDraftId, analytics.drafts]);

  const simulationBanner = useMemo(
    () =>
      getSimulationModeBannerInfo({
        switchOverrides: analytics.switchOverrides,
        selectedDraftId: analytics.selectedDraftId,
        draftLabel: selectedDraftLabel,
      }),
    [analytics.switchOverrides, analytics.selectedDraftId, selectedDraftLabel]
  );

  const handleFocusOnMap = (coords: [number, number]) => {
    setActiveTab('map');
    focusOnCoordinates(coords);
  };

  const topCorridorClasses =
    activeTab === 'map'
      ? traceCardOpen
        ? 'left-4 right-4 lg:left-[276px] lg:right-[382px]'
        : 'left-4 right-4 lg:left-[276px] lg:right-[130px]'
      : 'left-4 right-4';

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[580px] flex-col overflow-hidden bg-[#EFF6FF] text-[#0F172A]">
      {/* Main Interactive Workspace (Map Canvas or ADMD Headroom) */}
      <div className="relative isolate min-h-0 flex-1 overflow-hidden">
        {/* Top-Center Stacked Controls aligned inside open map corridor */}
        <div
          className={`pointer-events-none absolute top-4 z-40 flex flex-col items-center gap-2 ${topCorridorClasses}`}
        >
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-xl border border-[#dee6f0] bg-white/95 p-1 shadow-md backdrop-blur-sm">
            <button
              type="button"
              onClick={() => {
                clearFocusRequest();
                setActiveTab('map');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'map'
                  ? 'bg-[#1D63ED] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              Outage Trace Map
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('headroom')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === 'headroom'
                  ? 'bg-[#1D63ED] text-white shadow-sm'
                  : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Transformer ADMD &amp; Ledger
              {(transformersAtRisk > 0 || phaseUnbalanceAlerts > 0) && (
                <span className="rounded-full bg-[#EF4444] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {transformersAtRisk + phaseUnbalanceAlerts}
                </span>
              )}
            </button>
          </div>

          {/* Read-Only Simulation / Study Mode Banner */}
          {simulationBanner.isActive && (
            <div
              role="status"
              aria-live="polite"
              className={`pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border px-3 py-1.5 text-[11px] font-semibold shadow-md backdrop-blur-sm ${
                simulationBanner.tone === 'amber'
                  ? 'border-[#FCD34D] bg-[#FFFBEB]/95 text-[#92400E]'
                  : 'border-[#93C5FD] bg-[#EFF6FF]/95 text-[#1E40AF]'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5 shrink-0" />
              <span>{simulationBanner.summary}</span>
              <button
                type="button"
                onClick={analytics.resetSimulation}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold transition ${
                  simulationBanner.tone === 'amber'
                    ? 'border-[#F59E0B] bg-white text-[#92400E] hover:bg-[#FEF3C7]'
                    : 'border-[#60A5FA] bg-white text-[#1E40AF] hover:bg-[#DBEAFE]'
                }`}
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset
              </button>
            </div>
          )}

          {/* Live Network Error Banner (Zero Mock Fallback) */}
          {analytics.networkError && (
            <div className="pointer-events-auto flex w-full items-center justify-between gap-3 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B] shadow-lg">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
                <span>{analytics.networkError}</span>
              </div>
              <button
                type="button"
                onClick={analytics.refreshAll}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2.5 py-1 font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}
        </div>

        {activeTab === 'map' ? (
          <>
            {/* Full-Bleed MapLibre Canvas */}
            <div className="absolute inset-0">
              <OutageMap
                network={analytics.network}
                networkLoadKey={analytics.networkLoadKey}
                traceResult={analytics.traceResult}
                overloadReport={analytics.overloadReport}
                layers={layers}
                switchStates={analytics.effectiveSwitchStates}
                switchOverrides={analytics.switchOverrides}
                selectedOriginCode={analytics.selectedOriginCode}
                focusRequest={analytics.focusRequest}
                basemap={basemap}
                isDrawerOpen={traceCardOpen}
                hasSimulationBanner={simulationBanner.isActive}
                resizeKey={resizeKey}
                onSelectOrigin={(code, kind) => {
                  analytics.selectOrigin(code, kind);
                  setTraceCardOpen(true);
                }}
              />
            </div>

            {/* Top-Left Stacked Floating Controls: Territory + Basemap Picker + Map Layers */}
            <div className="absolute left-4 top-4 z-20 flex w-[258px] flex-col gap-2.5">
              <div className="rounded-2xl border border-[#dee6f0] bg-white/95 p-3.5 shadow-[0_12px_28px_rgba(32,56,88,0.12)] backdrop-blur-sm">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                    {analytics.selectedDraftId
                      ? 'Draft + Live Grid'
                      : 'Live Network'}
                  </p>
                  <button
                    type="button"
                    onClick={analytics.refreshAll}
                    aria-label="Refresh live network data"
                    className="rounded-md p-1 text-[#64748B] hover:bg-[#EFF6FF] hover:text-[#1D63ED]"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        analytics.isLoadingNetwork ? 'animate-spin' : ''
                      }`}
                    />
                  </button>
                </div>
                <h2 className="mt-0.5 text-[15px] font-bold leading-snug text-[#0F172A]">
                  Katubedda service territory
                </h2>
                <p className="mt-0.5 text-[11px] text-[#64748B]">
                  {analytics.isLoadingNetwork
                    ? 'Syncing PostGIS layers...'
                    : `${analytics.network.totalAssets.toLocaleString()} live assets • PostGIS API`}
                </p>
              </div>

              <BasemapSwitcher value={basemap} onChange={setBasemap} />

              <AnalyticsLayersCard
                network={analytics.network}
                layers={layers}
                onToggleLayer={toggleLayer}
              />
            </div>

            {/* Right Floating Trace Results Drawer */}
            {traceCardOpen ? (
              <TraceResultsCard
                traceResult={analytics.traceResult}
                originOptions={analytics.network.originOptions}
                selectedOriginCode={analytics.selectedOriginCode}
                faultType={analytics.faultType}
                switches={analytics.network.switches}
                switchOverrides={analytics.switchOverrides}
                effectiveSwitchStates={analytics.effectiveSwitchStates}
                overloadReport={analytics.overloadReport}
                transformerCoordsByCode={
                  analytics.network.transformerCoordsByCode
                }
                drafts={analytics.drafts}
                draftsUnavailable={analytics.draftsUnavailable}
                selectedDraftId={analytics.selectedDraftId}
                searchQuery={searchQuery}
                durationLabel={analytics.durationLabel}
                isTracing={analytics.isTracing}
                traceError={analytics.traceError}
                onSelectDraft={analytics.selectDraft}
                onChangeOrigin={code => analytics.selectOrigin(code)}
                onChangeFaultType={analytics.changeFaultType}
                onRunTrace={analytics.runTrace}
                onToggleSwitch={analytics.toggleSwitchOverride}
                onResetSwitchOverrides={analytics.resetSwitchOverrides}
                onClearTrace={analytics.clearTrace}
                onOpenHeadroom={() => setActiveTab('headroom')}
                onClose={() => setTraceCardOpen(false)}
                onFocusCoordinates={handleFocusOnMap}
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
          </>
        ) : (
          /* Transformer Headroom (ADMD 0.4) & Customer Impact Ledger View */
          <div
            className={`h-full overflow-y-auto px-6 pb-8 ${
              simulationBanner.isActive ? 'pt-28' : 'pt-20'
            }`}
          >
            <div className="mx-auto max-w-6xl space-y-6">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#1D63ED]">
                  Rule 5 Dynamic ADMD Engine • GET
                  /analytics/transformers/overload
                </p>
                <h2 className="mt-0.5 text-xl font-bold text-[#0F172A]">
                  Transformer Headroom &amp; Phase Balance Monitor
                </h2>
              </div>

              <TransformerHeadroomPanel
                overloadReport={analytics.overloadReport}
                transformerCoordsByCode={
                  analytics.network.transformerCoordsByCode
                }
                isolatedTransformers={
                  analytics.traceResult?.isolated_transformers ?? []
                }
                isLoading={analytics.isLoadingNetwork}
                error={analytics.networkError}
                onRefresh={analytics.refreshAll}
                onFocusCoordinates={handleFocusOnMap}
              />

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#0F172A]">
                      Outage Customer Impact Ledger
                    </h3>
                    <p className="text-xs text-[#64748B]">
                      {analytics.traceResult
                        ? `Origin ${analytics.traceResult.fault_origin} • ${analytics.traceResult.admd_interrupted_load_kva.toFixed(1)} kVA interrupted • ${analytics.traceResult.estimated_unserved_energy_kwh_per_hour.toFixed(1)} kWh/h unserved`
                        : 'Run an outage trace on the map to inspect downstream customer meters.'}
                    </p>
                  </div>
                </div>

                <CustomerImpactTable
                  traceResult={analytics.traceResult}
                  searchQuery={searchQuery}
                  onFocusCoordinates={handleFocusOnMap}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Slim Docked Bottom Status Strip (Outside Map Canvas — Un-occludes GSS-KATUBEDDA) */}
      <AnalyticsStatusFooter
        totalAssets={analytics.network.totalAssets}
        transformersAtRisk={transformersAtRisk}
        phaseUnbalanceAlerts={phaseUnbalanceAlerts}
        openSwitchesCount={openSwitchesCount}
        overrideCount={overrideCount}
        isDraftActive={Boolean(analytics.selectedDraftId)}
        onOpenHeadroom={() => setActiveTab('headroom')}
      />
    </div>
  );
};

export default OutageAnalyticsConsole;
