import React, { useMemo, useState } from 'react';
import { Loader2, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import type {
  OutageTraceResult,
  OverloadReportResponse,
  PlanningDraft,
} from '../../../types';
import {
  exportAffectedMetersCsv,
  getPhaseUnbalanceSeverity,
  type AnalyticsSwitchAsset,
  type FaultOriginOption,
  type FaultType,
} from './outageTraversal';
import { TraceImpactSummary } from './TraceImpactSummary';
import { TraceSimulationControls } from './TraceSimulationControls';

interface TraceResultsCardProps {
  traceResult: OutageTraceResult | null;
  originOptions: FaultOriginOption[];
  selectedOriginCode: string;
  faultType: FaultType;
  switches: AnalyticsSwitchAsset[];
  switchOverrides: Record<string, 'OPEN' | 'CLOSED'>;
  effectiveSwitchStates: Record<string, 'OPEN' | 'CLOSED'>;
  overloadReport: OverloadReportResponse | null;
  transformerCoordsByCode: Record<string, [number, number]>;
  drafts: PlanningDraft[];
  draftsUnavailable: boolean;
  selectedDraftId: string | null;
  searchQuery?: string;
  durationLabel: string;
  isTracing: boolean;
  traceError: string | null;
  onSelectDraft: (draftId: string | null) => void;
  onChangeOrigin: (originCode: string) => void;
  onChangeFaultType: (faultType: FaultType) => void;
  onRunTrace: () => void;
  onToggleSwitch: (switchCode: string) => void;
  onResetSwitchOverrides: () => void;
  onClearTrace: () => void;
  onOpenHeadroom: () => void;
  onClose: () => void;
  onFocusCoordinates: (coords: [number, number]) => void;
}

type DrawerTab = 'impact' | 'simulate';

export const TraceResultsCard: React.FC<TraceResultsCardProps> = ({
  traceResult,
  originOptions,
  selectedOriginCode,
  faultType,
  switches,
  switchOverrides,
  effectiveSwitchStates,
  overloadReport,
  transformerCoordsByCode,
  drafts,
  draftsUnavailable,
  selectedDraftId,
  searchQuery = '',
  durationLabel,
  isTracing,
  traceError,
  onSelectDraft,
  onChangeOrigin,
  onChangeFaultType,
  onRunTrace,
  onToggleSwitch,
  onResetSwitchOverrides,
  onClearTrace,
  onOpenHeadroom,
  onClose,
  onFocusCoordinates,
}) => {
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('impact');
  const prunedSwitches = traceResult?.pruned_switches ?? [];
  const overrideCount = Object.keys(switchOverrides).length;
  const activeSimCount = overrideCount + (selectedDraftId ? 1 : 0);

  const prioritizedSwitches = useMemo(() => {
    const prunedSet = new Set(traceResult?.pruned_switches ?? []);
    return [...switches].sort((a, b) => {
      const aActive =
        (a.code in switchOverrides ? 2 : 0) + (prunedSet.has(a.code) ? 1 : 0);
      const bActive =
        (b.code in switchOverrides ? 2 : 0) + (prunedSet.has(b.code) ? 1 : 0);
      return bActive - aActive;
    });
  }, [switches, switchOverrides, traceResult]);

  const { highestRiskTx, unbalancedTransformers } = useMemo(() => {
    const list = overloadReport?.transformers ?? [];
    const highest = list.length > 0 ? list[0] : null;
    const unbalanced = list.filter(
      tr => getPhaseUnbalanceSeverity(tr.phase_unbalance_pct) === 'WARNING'
    );
    return { highestRiskTx: highest, unbalancedTransformers: unbalanced };
  }, [overloadReport]);

  const filteredMeters = useMemo(() => {
    const list = [...(traceResult?.affected_meters ?? [])].sort((a, b) => {
      if (a.is_critical !== b.is_critical) return a.is_critical ? -1 : 1;
      return b.contract_demand_kva - a.contract_demand_kva;
    });
    const query = searchQuery.trim().toLowerCase();
    if (!query) return list;

    return list.filter(
      m =>
        m.customer_name.toLowerCase().includes(query) ||
        m.meter_no.toLowerCase().includes(query) ||
        m.connected_transformer.toLowerCase().includes(query) ||
        m.priority_level.toLowerCase().includes(query)
    );
  }, [traceResult, searchQuery]);

  const coordsText = traceResult?.fault_origin_coordinates
    ? `${traceResult.fault_origin_coordinates[1].toFixed(4)}°N, ${traceResult.fault_origin_coordinates[0].toFixed(4)}°E`
    : '—';

  const downstreamNodesCount = traceResult
    ? traceResult.downstream_poles.length +
      traceResult.isolated_transformers.length +
      traceResult.affected_meters.length
    : 0;

  return (
    <aside
      aria-label="Trace Results"
      className="absolute bottom-4 right-4 top-4 z-30 flex w-[364px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl border border-[#dee6f0] bg-white shadow-[0_16px_36px_rgba(15,23,42,0.14)]"
    >
      {/* Compact Header */}
      <div className="relative border-b border-[#eef2f7] px-4 pb-2.5 pt-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close trace results"
          className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg bg-[#F8FAFC] text-[#64748B] hover:bg-[#EFF6FF] hover:text-[#0F172A]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 pr-8">
          <h2 className="text-[16px] font-bold leading-tight text-[#0F172A]">
            Trace Results
          </h2>
          <span className="rounded bg-[#FEF2F2] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#EF4444]">
            PostGIS
          </span>
        </div>

        <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium">
          {isTracing ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-[#1D63ED]" />
              <span className="text-[#1D63ED]">Running downstream trace...</span>
            </>
          ) : traceResult ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              <span className="text-[#10B981]">
                {traceResult.status === 'ISOLATED'
                  ? `Isolated in ${durationLabel || 'live'}`
                  : `No customer impact (${durationLabel || 'live'})`}
              </span>
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-[#94A3B8]" />
              <span className="text-[#64748B]">
                Select or click any node on map
              </span>
            </>
          )}
        </div>

        {/* Segmented Drawer Tabs: Impact vs Simulate */}
        <div
          role="tablist"
          aria-label="Trace drawer views"
          className="mt-2.5 grid grid-cols-2 gap-1 rounded-xl bg-[#F1F5F9] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === 'impact'}
            onClick={() => setDrawerTab('impact')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              drawerTab === 'impact'
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <span>Impact</span>
            <span className="rounded-full bg-[#EFF6FF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1D63ED]">
              {traceResult?.total_affected_customers ?? 0}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={drawerTab === 'simulate'}
            onClick={() => setDrawerTab('simulate')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              drawerTab === 'simulate'
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>Simulate</span>
            {activeSimCount > 0 && (
              <span className="rounded-full bg-[#FEF3C7] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#B45309]">
                {activeSimCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {drawerTab === 'impact' ? (
          <>
            {/* Compact Fault Origin Bar + Quick Switch Override Pill */}
            <div className="rounded-xl border border-[#FECDD3] bg-[#FFF5F6] p-2">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Select fault origin"
                  value={selectedOriginCode}
                  onChange={e => onChangeOrigin(e.target.value)}
                  disabled={originOptions.length === 0}
                  className="min-w-0 flex-1 rounded-lg border border-[#FECDD3] bg-white px-2 py-1 font-mono text-[11px] font-semibold text-[#0F172A] outline-none focus:border-[#E11D48]"
                >
                  {originOptions.length === 0 ? (
                    <option value="">Loading origins...</option>
                  ) : (
                    originOptions.map(opt => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={isTracing || !selectedOriginCode}
                  onClick={onRunTrace}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#E11D48] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#BE123C] disabled:opacity-50"
                >
                  {isTracing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  Re-run
                </button>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
                <div className="flex flex-wrap items-center gap-1">
                  {prioritizedSwitches.slice(0, 2).map(sw => {
                    const effective =
                      effectiveSwitchStates[sw.code] ?? sw.currentState;
                    const isOpen = effective === 'OPEN';
                    const isPruned = prunedSwitches.includes(sw.code);
                    return (
                      <button
                        key={sw.code}
                        type="button"
                        disabled={isTracing}
                        onClick={() => onToggleSwitch(sw.code)}
                        title={`Toggle ${sw.code} (${sw.poleCode})`}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold transition ${
                          isOpen
                            ? 'border-[#F59E0B] bg-[#FEF3C7] text-[#B45309] hover:bg-[#FDE68A]'
                            : 'border-[#E2E8F0] bg-white text-[#334155] hover:border-[#E11D48] hover:text-[#B91C1C]'
                        }`}
                      >
                        <span>
                          {sw.code}: {effective}
                        </span>
                        {isPruned && <span className="text-[9px]">• PRUNED</span>}
                      </button>
                    );
                  })}
                  {prioritizedSwitches.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setDrawerTab('simulate')}
                      className="rounded-full border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#64748B] hover:border-[#1D63ED] hover:text-[#1D63ED]"
                    >
                      +{prioritizedSwitches.length - 2}
                    </button>
                  )}
                  {selectedDraftId && (
                    <span className="rounded-full bg-[#DBEAFE] px-2 py-0.5 text-[9px] font-bold text-[#1D4ED8]">
                      DRAFT
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerTab('simulate')}
                  className="text-[10px] font-semibold text-[#1D63ED] hover:underline"
                >
                  Simulate ▸
                </button>
              </div>
            </div>

            {traceError && (
              <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-2.5 text-[11px] text-[#991B1B]">
                <p className="font-semibold">Outage trace failed</p>
                <p className="mt-0.5 text-[#B91C1C]">{traceError}</p>
              </div>
            )}

            <TraceImpactSummary
              traceResult={traceResult}
              downstreamNodesCount={downstreamNodesCount}
              highestRiskTx={highestRiskTx}
              unbalancedTransformers={unbalancedTransformers}
              transformerCoordsByCode={transformerCoordsByCode}
              filteredMeters={filteredMeters}
              onOpenHeadroom={onOpenHeadroom}
              onFocusCoordinates={onFocusCoordinates}
            />
          </>
        ) : (
          <>
            <TraceSimulationControls
              originOptions={originOptions}
              selectedOriginCode={selectedOriginCode}
              faultType={faultType}
              switches={switches}
              switchOverrides={switchOverrides}
              effectiveSwitchStates={effectiveSwitchStates}
              prunedSwitches={prunedSwitches}
              drafts={drafts}
              draftsUnavailable={draftsUnavailable}
              selectedDraftId={selectedDraftId}
              hasTraceResult={Boolean(traceResult)}
              isTracing={isTracing}
              traceError={traceError}
              onSelectDraft={onSelectDraft}
              onChangeOrigin={onChangeOrigin}
              onChangeFaultType={onChangeFaultType}
              onRunTrace={() => {
                onRunTrace();
                setDrawerTab('impact');
              }}
              onToggleSwitch={onToggleSwitch}
              onResetSwitchOverrides={onResetSwitchOverrides}
            />

            {/* Isolation Boundary & Root Pole Details */}
            {traceResult && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-[#475569]">
                    Root pole:{' '}
                    <span className="font-mono text-[#0F172A]">
                      {traceResult.root_pole ?? '—'}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] text-[#64748B]">
                    {coordsText}
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {prunedSwitches.length > 0 ? (
                    prunedSwitches.map(code => (
                      <span
                        key={code}
                        className="inline-flex items-center gap-1 rounded-full border border-[#FCD34D] bg-[#FEF3C7] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B45309]"
                      >
                        Pruned at {code} (OPEN)
                      </span>
                    ))
                  ) : (
                    <span className="rounded-full border border-[#E2E8F0] bg-white px-2 py-0.5 text-[10px] text-[#64748B]">
                      Pruned switches: None
                    </span>
                  )}

                  {traceResult.isolated_switches.map(code => (
                    <span
                      key={code}
                      className="rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B91C1C]"
                    >
                      Isolated: {code}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky Footer */}
      <div className="grid grid-cols-2 gap-2.5 border-t border-[#eef2f7] bg-white px-4 py-2.5">
        <button
          type="button"
          disabled={!traceResult || traceResult.affected_meters.length === 0}
          onClick={() => traceResult && exportAffectedMetersCsv(traceResult)}
          className="rounded-xl bg-[#1D63ED] px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1552CC] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Export Impact CSV
        </button>
        <button
          type="button"
          onClick={onClearTrace}
          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#475569] transition hover:bg-[#EFF6FF] hover:text-[#0F172A]"
        >
          Clear Trace
        </button>
      </div>
    </aside>
  );
};

export default TraceResultsCard;
