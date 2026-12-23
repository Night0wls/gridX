import React, { useState } from 'react';
import { LocateFixed, Thermometer, Zap } from 'lucide-react';
import {
  INITIAL_METERS,
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';
import type { Transformer } from '../../../types';
import { computeTransformerAdmdMetrics } from './outageTraversal';

interface TransformerHeadroomPanelProps {
  isolatedTransformers: string[];
  onFocusCoordinates: (coords: [number, number]) => void;
}

export const TransformerHeadroomPanel: React.FC<
  TransformerHeadroomPanelProps
> = ({ isolatedTransformers, onFocusCoordinates }) => {
  const [whatIfDemandById, setWhatIfDemandById] = useState<
    Record<string, number>
  >({});

  const liveTransformers = INITIAL_TRANSFORMERS.filter(tr => !tr.is_draft);
  const isolatedSet = new Set(isolatedTransformers);

  const getStatusTokens = (
    status: 'NORMAL' | 'HIGH_LOAD' | 'OVERLOADED'
  ): {
    stroke: string;
    track: string;
    badge: string;
    text: string;
    label: string;
  } => {
    if (status === 'OVERLOADED') {
      return {
        stroke: '#EF4444',
        track: '#FEE2E2',
        badge: 'bg-red-50 text-red-700 border-red-200',
        text: 'text-[#EF4444]',
        label: 'OVERLOADED',
      };
    }
    if (status === 'HIGH_LOAD') {
      return {
        stroke: '#F59E0B',
        track: '#FEF3C7',
        badge: 'bg-amber-50 text-amber-700 border-amber-200',
        text: 'text-[#F59E0B]',
        label: 'HIGH LOAD (>80%)',
      };
    }
    return {
      stroke: '#10B981',
      track: '#D1FAE5',
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      text: 'text-[#10B981]',
      label: 'NORMAL',
    };
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {liveTransformers.map((tr: Transformer) => {
        const extraContractKva = whatIfDemandById[tr.id] ?? 0;
        const metrics = computeTransformerAdmdMetrics(
          tr,
          INITIAL_METERS,
          extraContractKva
        );
        const tokens = getStatusTokens(metrics.status);
        const isIsolated = isolatedSet.has(tr.code);

        const radius = 30;
        const circumference = 2 * Math.PI * radius;
        const clampedPct = Math.min(metrics.utilizationPct, 100);
        const strokeOffset = circumference * (1 - clampedPct / 100);

        const maxPhase = Math.max(
          tr.phase_a_amps,
          tr.phase_b_amps,
          tr.phase_c_amps,
          1
        );

        return (
          <div
            key={tr.id}
            className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm"
          >
            {/* Header + SVG Circular Gauge */}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#0F172A]">
                    {tr.code}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tokens.badge}`}
                  >
                    {tokens.label}
                  </span>
                  {isIsolated && (
                    <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">
                      DE-ENERGIZED
                    </span>
                  )}
                </div>

                <p className="mt-1 text-xs text-[#64748B]">
                  Pole <span className="font-mono">{tr.pole_code}</span> •{' '}
                  {tr.rated_kva} kVA Nameplate • {metrics.connectedCustomers}{' '}
                  meters
                </p>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
                  <div>
                    <span className="block text-[10px] text-[#64748B]">
                      ADMD Load (0.4)
                    </span>
                    <span className={`font-mono font-bold ${tokens.text}`}>
                      {metrics.admdLoadKva} kVA
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-[#64748B]">
                      Headroom
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        metrics.headroomKva < 0
                          ? 'text-[#EF4444]'
                          : 'text-[#0F172A]'
                      }`}
                    >
                      {metrics.headroomKva >= 0
                        ? `+${metrics.headroomKva}`
                        : metrics.headroomKva}{' '}
                      kVA
                    </span>
                  </div>
                  <div>
                    <span className="flex items-center gap-1 text-[10px] text-[#64748B]">
                      <Thermometer className="h-3 w-3" /> Oil Temp
                    </span>
                    <span className="font-mono font-bold text-[#0F172A]">
                      {tr.oil_temp_celsius}°C
                    </span>
                  </div>
                </div>
              </div>

              {/* SVG Progress Ring */}
              <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
                <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90">
                  <circle
                    cx="40"
                    cy="40"
                    r={radius}
                    fill="none"
                    stroke={tokens.track}
                    strokeWidth="7"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r={radius}
                    fill="none"
                    stroke={tokens.stroke}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span
                    className={`font-mono text-sm font-bold ${tokens.text}`}
                  >
                    {Math.round(metrics.utilizationPct)}%
                  </span>
                </div>
              </div>
            </div>

            {/* 3-Phase Load Balance + What-If Slider */}
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#0F172A]">
                    3-Phase Balance
                  </span>
                  <span className="font-mono text-[#64748B]">
                    Unbalance: {metrics.phaseUnbalancePct}%
                  </span>
                </div>
                <div className="space-y-1">
                  {[
                    ['Ia', tr.phase_a_amps],
                    ['Ib', tr.phase_b_amps],
                    ['Ic', tr.phase_c_amps],
                  ].map(([label, amps]) => (
                    <div
                      key={String(label)}
                      className="flex items-center gap-2 text-[10px]"
                    >
                      <span className="w-4 font-mono text-[#64748B]">
                        {label}
                      </span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                        <div
                          className="h-full rounded-full bg-[#0B57D0]"
                          style={{
                            width: `${(Number(amps) / maxPhase) * 100}%`,
                          }}
                        />
                      </div>
                      <span className="w-12 text-right font-mono text-[#0F172A]">
                        {amps} A
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1 font-semibold text-[#0F172A]">
                    <Zap className="h-3 w-3 text-[#0B57D0]" />
                    What-If Added Demand
                  </span>
                  <span className="font-mono font-semibold text-[#0B57D0]">
                    +{extraContractKva} kVA
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={extraContractKva}
                  onChange={e =>
                    setWhatIfDemandById(prev => ({
                      ...prev,
                      [tr.id]: Number(e.target.value),
                    }))
                  }
                  aria-label={`Simulate added contract demand for ${tr.code}`}
                  className="my-1.5 w-full accent-[#0B57D0]"
                />
                <button
                  type="button"
                  onClick={() => onFocusCoordinates(tr.coordinates)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:border-[#0B57D0] hover:text-[#0B57D0]"
                >
                  <LocateFixed className="h-3 w-3" />
                  Locate on Map
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default TransformerHeadroomPanel;
