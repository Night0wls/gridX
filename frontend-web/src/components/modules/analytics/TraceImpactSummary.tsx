import React from 'react';
import { AlertTriangle, Hospital, ShieldAlert, Waves } from 'lucide-react';
import type {
  OutageTraceResult,
  OverloadTransformerItem,
} from '../../../types';
import { PHASE_UNBALANCE_LIMIT_PCT } from './outageTraversal';

interface TraceImpactSummaryProps {
  traceResult: OutageTraceResult | null;
  downstreamNodesCount: number;
  highestRiskTx: OverloadTransformerItem | null;
  unbalancedTransformers: OverloadTransformerItem[];
  transformerCoordsByCode: Record<string, [number, number]>;
  filteredMeters: OutageTraceResult['affected_meters'];
  onOpenHeadroom: () => void;
  onFocusCoordinates: (coords: [number, number]) => void;
}

function getPriorityBadge(priorityLevel: string, isCritical: boolean) {
  if (priorityLevel === 'HIGH_PRIORITY_HOSPITAL') {
    return {
      label: 'Hospital',
      classes: 'bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]',
      icon: 'hospital' as const,
    };
  }
  if (priorityLevel === 'HIGH_PRIORITY_WATER_PUMP') {
    return {
      label: 'Water Pump',
      classes: 'bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]',
      icon: 'water' as const,
    };
  }
  if (isCritical) {
    return {
      label: 'Critical',
      classes: 'bg-[#FCE7F3] text-[#BE185D] border border-[#FBCFE8]',
      icon: 'alert' as const,
    };
  }
  return {
    label: 'Standard',
    classes: 'bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]',
    icon: null,
  };
}

export const TraceImpactSummary: React.FC<TraceImpactSummaryProps> = ({
  traceResult,
  downstreamNodesCount,
  highestRiskTx,
  unbalancedTransformers,
  transformerCoordsByCode,
  filteredMeters,
  onOpenHeadroom,
  onFocusCoordinates,
}) => {
  return (
    <>
      {/* 2x2 Outage KPI Grid */}
      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
        <div className="border-b border-r border-[#E2E8F0] p-2">
          <p className="text-[10px] text-[#64748B]">ADMD load lost (0.4)</p>
          <p className="mt-0.5 font-mono text-xs font-bold text-[#0F172A]">
            {(traceResult?.admd_interrupted_load_kva ?? 0).toFixed(1)} kVA
          </p>
          <p className="text-[9px] text-[#64748B]">
            Contract:{' '}
            {(traceResult?.aggregate_contract_demand_kva ?? 0).toFixed(1)} kVA
          </p>
        </div>
        <div className="border-b border-[#E2E8F0] p-2">
          <p className="text-[10px] text-[#64748B]">Unserved energy</p>
          <p className="mt-0.5 font-mono text-xs font-bold text-[#E11D48]">
            {(
              traceResult?.estimated_unserved_energy_kwh_per_hour ?? 0
            ).toFixed(1)}{' '}
            kWh/h
          </p>
          <p className="text-[9px] text-[#64748B]">PF 0.90 estimate</p>
        </div>
        <div className="border-r border-[#E2E8F0] p-2">
          <p className="text-[10px] text-[#64748B]">Affected assets</p>
          <p className="mt-0.5 text-[11px] font-semibold text-[#0F172A]">
            {downstreamNodesCount} downstream
          </p>
          <p className="text-[9px] text-[#64748B]">
            {traceResult?.downstream_poles.length ?? 0} poles •{' '}
            {traceResult?.isolated_transformers.length ?? 0} TX
          </p>
        </div>
        <div className="p-2">
          <p className="text-[10px] text-[#64748B]">Critical facilities</p>
          <p
            className={`mt-0.5 font-mono text-xs font-bold ${
              (traceResult?.critical_facilities_count ?? 0) > 0
                ? 'text-[#E11D48]'
                : 'text-[#10B981]'
            }`}
          >
            {traceResult?.critical_facilities_count ?? 0} impacted
          </p>
          <p className="text-[9px] text-[#64748B]">
            of {traceResult?.total_affected_customers ?? 0} meters
          </p>
        </div>
      </div>

      {/* Phase Unbalance Warning (R-PHASE-UNBAL-15) */}
      {unbalancedTransformers.length > 0 && (
        <button
          type="button"
          onClick={onOpenHeadroom}
          className="w-full rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-2.5 py-2 text-left transition hover:border-[#EF4444]"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#B91C1C]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              Phase unbalance ({unbalancedTransformers.length}) &gt;{' '}
              {PHASE_UNBALANCE_LIMIT_PCT}%
            </span>
          </div>
          <p className="mt-0.5 truncate text-[10px] text-[#991B1B]">
            {unbalancedTransformers
              .map(tr => `${tr.code} (${tr.phase_unbalance_pct?.toFixed(1)}%)`)
              .join(', ')}
          </p>
        </button>
      )}

      {/* Peak Transformer Banner */}
      {highestRiskTx && (
        <button
          type="button"
          onClick={() => {
            const coords = transformerCoordsByCode[highestRiskTx.code];
            if (coords) onFocusCoordinates(coords);
            else onOpenHeadroom();
          }}
          className={`w-full rounded-xl border px-2.5 py-2 text-left transition ${
            highestRiskTx.load_status === 'OVERLOADED'
              ? 'border-[#FCA5A5] bg-[#FEF2F2] hover:border-[#EF4444]'
              : highestRiskTx.load_status === 'HIGH_LOAD'
                ? 'border-[#FCD34D] bg-[#FFFBEB] hover:border-[#F59E0B]'
                : 'border-[#BFDBFE] bg-[#EFF6FF] hover:border-[#3B82F6]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#0F172A]">
              Peak transformer:{' '}
              <span className="font-mono">{highestRiskTx.code}</span>
            </p>
            <span className="font-mono text-[11px] font-bold text-[#1D4ED8]">
              {highestRiskTx.utilization_pct.toFixed(1)}%
            </span>
          </div>
          <p className="mt-0.5 text-[10px] text-[#475569]">
            {highestRiskTx.dynamic_admd_load_kva} / {highestRiskTx.rated_kva}{' '}
            kVA ADMD • Unbal:{' '}
            {highestRiskTx.phase_unbalance_pct !== null
              ? `${highestRiskTx.phase_unbalance_pct.toFixed(1)}%`
              : '—'}{' '}
            • Oil:{' '}
            {highestRiskTx.oil_temp_celsius !== null
              ? `${highestRiskTx.oil_temp_celsius.toFixed(1)}°C`
              : '—'}
          </p>
        </button>
      )}

      {/* Affected Customers List (Critical Facilities Pinned First) */}
      <div className="pt-0.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F172A]">
            Affected customers ({traceResult?.total_affected_customers ?? 0})
          </h3>
          <button
            type="button"
            onClick={onOpenHeadroom}
            className="text-[11px] font-semibold text-[#1D63ED] hover:underline"
          >
            Full ledger →
          </button>
        </div>

        {filteredMeters.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-[#64748B]">
            No affected customer meters for the current trace.
          </p>
        ) : (
          <div className="mt-1.5 divide-y divide-[#eef2f7]">
            {filteredMeters.map(meter => {
              const badge = getPriorityBadge(
                meter.priority_level,
                meter.is_critical
              );
              return (
                <button
                  key={meter.meter_no}
                  type="button"
                  disabled={!meter.coordinates}
                  onClick={() =>
                    meter.coordinates && onFocusCoordinates(meter.coordinates)
                  }
                  className="flex w-full items-center justify-between gap-2 py-1.5 text-left transition hover:bg-[#F8FAFC] disabled:cursor-default"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#0F172A]">
                      {meter.customer_name}
                    </p>
                    <p className="font-mono text-[10px] text-[#64748B]">
                      {meter.meter_no} • {meter.connected_transformer} •{' '}
                      {meter.contract_demand_kva.toFixed(1)} kVA
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.classes}`}
                  >
                    {badge.icon === 'hospital' && (
                      <Hospital className="h-2.5 w-2.5" />
                    )}
                    {badge.icon === 'water' && <Waves className="h-2.5 w-2.5" />}
                    {badge.icon === 'alert' && (
                      <ShieldAlert className="h-2.5 w-2.5" />
                    )}
                    {badge.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};
