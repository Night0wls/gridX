import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import {
  INITIAL_METERS,
  INITIAL_SWITCHES,
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';
import {
  computeTransformerAdmdMetrics,
  exportAffectedMetersCsv,
  type ExtendedOutageTraceResult,
  type FaultOriginOption,
} from './outageTraversal';

interface TraceResultsCardProps {
  traceResult: ExtendedOutageTraceResult | null;
  originOptions: FaultOriginOption[];
  selectedOriginCode: string;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  searchQuery?: string;
  durationSec: string;
  onChangeOrigin: (originCode: string) => void;
  onRunTrace: () => void;
  onToggleSwitch: (switchCode: string) => void;
  onClearTrace: () => void;
  onClose: () => void;
  onFocusCoordinates: (coords: [number, number]) => void;
}

const PHASE_BADGES = [
  { label: 'R', bg: 'bg-[#FCE7F3] text-[#BE185D] border-[#F9A8D4]' },
  { label: 'Y', bg: 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]' },
  { label: 'B', bg: 'bg-[#DBEAFE] text-[#1D4ED8] border-[#93C5FD]' },
];

export const TraceResultsCard: React.FC<TraceResultsCardProps> = ({
  traceResult,
  originOptions,
  selectedOriginCode,
  switchStates,
  searchQuery = '',
  durationSec,
  onChangeOrigin,
  onRunTrace,
  onToggleSwitch,
  onClearTrace,
  onClose,
  onFocusCoordinates,
}) => {
  const primarySwitch = INITIAL_SWITCHES.find(sw => !sw.is_draft);
  const switchCode = primarySwitch?.code ?? 'ABS-03';
  const switchState =
    switchStates[switchCode] ?? primarySwitch?.current_state ?? 'CLOSED';
  const isSwitchOpen = switchState === 'OPEN';

  const adjacentRisk = useMemo(() => {
    const liveTransformers = INITIAL_TRANSFORMERS.filter(tr => !tr.is_draft);
    let highest: {
      code: string;
      pct: number;
      admdLoadKva: number;
      ratedKva: number;
      coordinates: [number, number];
    } | null = null;

    for (const tr of liveTransformers) {
      const metrics = computeTransformerAdmdMetrics(tr, INITIAL_METERS);
      if (!highest || metrics.utilizationPct > highest.pct) {
        highest = {
          code: tr.code,
          pct: Math.round(metrics.utilizationPct),
          admdLoadKva: metrics.admdLoadKva,
          ratedKva: tr.rated_kva,
          coordinates: tr.coordinates,
        };
      }
    }
    return highest;
  }, []);

  const filteredMeters = useMemo(() => {
    const list = traceResult?.affected_meters ?? [];
    const query = searchQuery.trim().toLowerCase();
    if (!query) return list;

    return list.filter(
      m =>
        m.customer_name.toLowerCase().includes(query) ||
        m.meter_no.toLowerCase().includes(query) ||
        m.connected_transformer.toLowerCase().includes(query)
    );
  }, [traceResult, searchQuery]);

  const coordsText = traceResult?.fault_origin_coordinates
    ? `${traceResult.fault_origin_coordinates[1].toFixed(4)}°N, ${traceResult.fault_origin_coordinates[0].toFixed(4)}°E`
    : '6.7975°N, 79.9004°E';

  const boundaryText =
    traceResult && traceResult.pruned_switches.length > 0
      ? `Open switch ${traceResult.pruned_switches[0]}`
      : isSwitchOpen
        ? `Open switch ${switchCode}`
        : traceResult?.isolated_switches[0]
          ? `Switch ${traceResult.isolated_switches[0]}`
          : 'Downstream end';

  const downstreamNodesCount = traceResult
    ? traceResult.downstream_poles.length +
      traceResult.isolated_transformers.length +
      traceResult.affected_meters.length
    : 0;

  return (
    <aside
      aria-label="Trace Results"
      className="absolute right-4 top-4 bottom-[84px] z-30 flex w-[348px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl border border-[#dee6f0] bg-white shadow-[0_16px_36px_rgba(15,23,42,0.14)]"
    >
      {/* Card Header */}
      <div className="relative border-b border-[#eef2f7] px-4 pb-3 pt-4">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close trace results"
          className="absolute right-3.5 top-3.5 flex h-7 w-7 items-center justify-center rounded-lg bg-[#F8FAFC] text-[#64748B] hover:bg-[#EFF6FF] hover:text-[#0F172A]"
        >
          <X className="h-4 w-4" />
        </button>

        <p className="text-[10px] font-bold uppercase tracking-wider text-[#EF4444]">
          Outage Analysis
        </p>
        <h2 className="mt-0.5 text-[20px] font-bold leading-tight text-[#0F172A]">
          Trace Results
        </h2>

        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#10B981]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              traceResult ? 'bg-[#10B981]' : 'bg-[#94A3B8]'
            }`}
          />
          <span className={traceResult ? 'text-[#10B981]' : 'text-[#64748B]'}>
            {traceResult
              ? `Completed in ${durationSec} seconds`
              : 'No active trace — click any node on map'}
          </span>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {/* Fault Origin Card */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#FDA4AF] bg-[#FFF5F6] p-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#E11D48]">
              Fault Origin
            </p>
            <select
              aria-label="Select fault origin"
              value={selectedOriginCode}
              onChange={e => onChangeOrigin(e.target.value)}
              className="mt-0.5 w-full truncate bg-transparent font-mono text-xs font-bold text-[#0F172A] outline-none"
            >
              {originOptions.map(opt => (
                <option key={opt.code} value={opt.code}>
                  {opt.code} ({opt.kind})
                </option>
              ))}
            </select>
            <p className="mt-0.5 text-[11px] text-[#64748B]">
              11kV MV feeder • Moratuwa South
            </p>
          </div>

          <button
            type="button"
            onClick={onRunTrace}
            className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
              traceResult
                ? 'border-[#FDA4AF] bg-white text-[#E11D48] hover:bg-[#FFF1F2]'
                : 'border-[#0B57D0] bg-[#0B57D0] text-white hover:bg-[#0842A0]'
            }`}
          >
            {traceResult ? 'Active' : 'Run Trace'}
          </button>
        </div>

        {/* Isolation Switch Card */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#FDA4AF] bg-[#FFF5F6] p-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#E11D48]">
              Isolation Switch
            </p>
            <p className="mt-0.5 font-mono text-xs font-bold text-[#0F172A]">
              {switchCode} • {isSwitchOpen ? 'Open' : 'Closed'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748B]">
              {isSwitchOpen
                ? 'Trace terminates at this boundary'
                : 'Click to open isolation boundary'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onToggleSwitch(switchCode)}
            className={`shrink-0 rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
              isSwitchOpen
                ? 'bg-[#B91C1C] text-white hover:bg-[#991B1B]'
                : 'border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#B91C1C] hover:text-[#B91C1C]'
            }`}
          >
            {isSwitchOpen ? 'Open' : 'Closed'}
          </button>
        </div>

        {/* 2x2 Summary Grid */}
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <div className="border-b border-r border-[#E2E8F0] p-2.5">
            <p className="text-[10px] text-[#64748B]">GPS coordinates</p>
            <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#0F172A]">
              {coordsText}
            </p>
          </div>
          <div className="border-b border-[#E2E8F0] p-2.5">
            <p className="text-[10px] text-[#64748B]">Isolation boundary</p>
            <p className="mt-0.5 text-[11px] font-semibold text-[#0F172A]">
              {boundaryText}
            </p>
          </div>
          <div className="border-r border-[#E2E8F0] p-2.5">
            <p className="text-[10px] text-[#64748B]">Affected assets</p>
            <p className="mt-0.5 text-[11px] font-semibold text-[#0F172A]">
              {downstreamNodesCount} downstream nodes
            </p>
          </div>
          <div className="p-2.5">
            <p className="text-[10px] text-[#64748B]">Estimated load lost</p>
            <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#0F172A]">
              {traceResult?.admd_interrupted_load_kva ?? 0} kVA
            </p>
          </div>
        </div>

        {/* Adjacent Overload Risk Banner */}
        {adjacentRisk && (
          <button
            type="button"
            onClick={() => onFocusCoordinates(adjacentRisk.coordinates)}
            className="w-full rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-3 text-left transition hover:border-[#F59E0B]"
          >
            <p className="text-xs font-semibold text-[#D97706]">
              Adjacent overload risk
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#B45309]">
              <span className="font-mono font-semibold">
                {adjacentRisk.code}
              </span>{' '}
              is at {adjacentRisk.pct}% ADMD load ({adjacentRisk.admdLoadKva} /{' '}
              {adjacentRisk.ratedKva} kVA) and risks overload during network
              reconfiguration.
            </p>
          </button>
        )}

        {/* Affected Customers List */}
        <div className="pt-1">
          <h3 className="text-sm font-bold text-[#0F172A]">
            Affected customers
          </h3>
          <p className="text-[11px] text-[#64748B]">
            {traceResult?.total_affected_customers ?? 0} customer meters
            downstream
          </p>

          <div className="mt-2.5 grid grid-cols-[1fr_44px_64px] items-center border-b border-[#eef2f7] pb-1.5 text-[10px] font-semibold text-[#64748B]">
            <span>Customer / meter</span>
            <span className="text-center">Phase</span>
            <span className="text-right">Priority</span>
          </div>

          {filteredMeters.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-[#64748B]">
              No affected customer meters for the current trace.
            </p>
          ) : (
            <div className="divide-y divide-[#eef2f7]">
              {filteredMeters.map((meter, idx) => {
                const phase = PHASE_BADGES[idx % PHASE_BADGES.length];
                return (
                  <button
                    key={meter.meter_no}
                    type="button"
                    onClick={() => onFocusCoordinates(meter.coordinates)}
                    className="grid w-full grid-cols-[1fr_44px_64px] items-center gap-1 py-2 text-left transition hover:bg-[#F8FAFC]"
                  >
                    <div className="min-w-0 pr-1">
                      <p className="truncate text-xs font-semibold text-[#0F172A]">
                        {meter.customer_name}
                      </p>
                      <p className="font-mono text-[10px] text-[#64748B]">
                        {meter.meter_no} • {meter.connected_transformer}
                      </p>
                    </div>

                    <div className="flex justify-center">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[10px] font-bold ${phase.bg}`}
                      >
                        {phase.label}
                      </span>
                    </div>

                    <div className="flex justify-end">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          meter.is_critical
                            ? 'bg-[#FCE7F3] text-[#BE185D]'
                            : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {meter.is_critical ? 'Critical' : 'Standard'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Footer */}
      <div className="grid grid-cols-2 gap-2.5 border-t border-[#eef2f7] bg-white px-4 py-3">
        <button
          type="button"
          disabled={!traceResult || traceResult.affected_meters.length === 0}
          onClick={() => traceResult && exportAffectedMetersCsv(traceResult)}
          className="rounded-xl bg-[#1D63ED] px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1552CC] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Export Impact Report
        </button>
        <button
          type="button"
          onClick={onClearTrace}
          className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-xs font-semibold text-[#475569] transition hover:bg-[#EFF6FF] hover:text-[#0F172A]"
        >
          Clear Trace
        </button>
      </div>
    </aside>
  );
};

export default TraceResultsCard;
