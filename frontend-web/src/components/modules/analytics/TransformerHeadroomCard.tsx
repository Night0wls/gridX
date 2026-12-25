import React from 'react';
import {
  LocateFixed,
  ShieldAlert,
  Users,
  Zap,
} from 'lucide-react';
import type {
  OverloadTransformerItem,
  TransformerLoadStatus,
} from '../../../types';
import { ADMD_DIVERSITY_FACTOR } from './outageTraversal';

interface TransformerHeadroomCardProps {
  transformer: OverloadTransformerItem;
  headroomThreshold: number;
  extraContractKva: number;
  isIsolated: boolean;
  coordinates?: [number, number];
  onChangeExtraDemand: (value: number) => void;
  onFocusCoordinates: (coords: [number, number]) => void;
}

function getStatusTokens(status: TransformerLoadStatus) {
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
      label: 'HIGH LOAD',
    };
  }
  return {
    stroke: '#10B981',
    track: '#D1FAE5',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    text: 'text-[#10B981]',
    label: 'NORMAL',
  };
}

export const TransformerHeadroomCard: React.FC<
  TransformerHeadroomCardProps
> = ({
  transformer: tr,
  headroomThreshold,
  extraContractKva,
  isIsolated,
  coordinates,
  onChangeExtraDemand,
  onFocusCoordinates,
}) => {
  const simulatedAdmd = Number(
    (
      tr.dynamic_admd_load_kva +
      extraContractKva * ADMD_DIVERSITY_FACTOR
    ).toFixed(1)
  );
  const simulatedUtilPct =
    tr.rated_kva > 0
      ? Number(((simulatedAdmd / tr.rated_kva) * 100).toFixed(1))
      : 0;
  const simulatedHeadroom = Number((tr.rated_kva - simulatedAdmd).toFixed(1));
  const effectiveStatus: TransformerLoadStatus =
    extraContractKva === 0
      ? tr.load_status
      : simulatedUtilPct > 100
        ? 'OVERLOADED'
        : simulatedUtilPct >= headroomThreshold
          ? 'HIGH_LOAD'
          : 'NORMAL';

  const tokens = getStatusTokens(effectiveStatus);

  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const strokeOffset =
    circumference * (1 - Math.min(simulatedUtilPct, 100) / 100);

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
      {/* Header + Circular Utilization Gauge */}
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
                NO POWER
              </span>
            )}
          </div>

          <p className="mt-1 text-xs text-[#64748B]">
            {tr.feeder_code} • {tr.rated_kva} kVA capacity •{' '}
            {tr.connected_customers} customers
          </p>

          <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
            <div>
              <span className="block text-[10px] text-[#64748B]">
                Estimated load
              </span>
              <span className={`font-mono font-bold ${tokens.text}`}>
                {simulatedAdmd} kVA
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#64748B]">Headroom</span>
              <span
                className={`font-mono font-bold ${
                  simulatedHeadroom < 0 ? 'text-[#EF4444]' : 'text-[#0F172A]'
                }`}
              >
                {simulatedHeadroom >= 0
                  ? `+${simulatedHeadroom}`
                  : simulatedHeadroom}{' '}
                kVA
              </span>
            </div>
            <div>
              <span className="flex items-center gap-1 text-[10px] text-[#64748B]">
                <Users className="h-3 w-3" /> Contract
              </span>
              <span className="font-mono font-bold text-[#0F172A]">
                {tr.total_contract_kva} kVA
              </span>
            </div>
          </div>
        </div>

        {/* SVG Utilization Ring */}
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
            <span className={`font-mono text-sm font-bold ${tokens.text}`}>
              {Math.round(simulatedUtilPct)}%
            </span>
          </div>
        </div>
      </div>

      {/* Critical Loads + What-If Slider */}
      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-3 sm:grid-cols-2">
        <div className="flex flex-col justify-between space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#0F172A]">
              Critical Facilities
            </span>
            <span className="font-mono font-semibold text-[#64748B]">
              {tr.critical_loads.length}
            </span>
          </div>
          {tr.critical_loads.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              {tr.critical_loads.map(name => (
                <span
                  key={name}
                  className="inline-flex items-center gap-1 rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]"
                >
                  <ShieldAlert className="h-2.5 w-2.5" />
                  {name}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-[#64748B]">
              No priority hospitals or water pumps on this transformer.
            </p>
          )}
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
            onChange={e => onChangeExtraDemand(Number(e.target.value))}
            aria-label={`Simulate added contract demand for ${tr.code}`}
            className="my-1.5 w-full accent-[#0B57D0]"
          />
          <button
            type="button"
            disabled={!coordinates}
            onClick={() => coordinates && onFocusCoordinates(coordinates)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:border-[#0B57D0] hover:text-[#0B57D0] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LocateFixed className="h-3 w-3" />
            Locate on Map
          </button>
        </div>
      </div>
    </div>
  );
};
