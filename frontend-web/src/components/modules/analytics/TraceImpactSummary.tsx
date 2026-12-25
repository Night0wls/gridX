import React, { useMemo, useState } from 'react';
import type { OutageTraceResult } from '../../../types';

interface TraceImpactSummaryProps {
  traceResult: OutageTraceResult;
  isBackupLink: boolean;
  searchQuery: string;
  onFocusCoordinates: (coords: [number, number]) => void;
}

const COLLAPSED_CUSTOMER_COUNT = 6;

function getCriticalLabel(priorityLevel: string, isCritical: boolean) {
  if (priorityLevel === 'HIGH_PRIORITY_HOSPITAL') return 'Medical';
  if (priorityLevel === 'HIGH_PRIORITY_WATER_PUMP') return 'Water pump';
  return isCritical ? 'Critical' : null;
}

function formatWhole(value: number): string {
  return Math.round(value).toLocaleString();
}

export const TraceImpactSummary: React.FC<TraceImpactSummaryProps> = ({
  traceResult,
  isBackupLink,
  searchQuery,
  onFocusCoordinates,
}) => {
  const [showAll, setShowAll] = useState(false);
  const query = searchQuery.trim().toLowerCase();

  const customers = useMemo(
    () =>
      traceResult.affected_meters
        .filter(
          m =>
            !query ||
            m.customer_name.toLowerCase().includes(query) ||
            m.meter_no.toLowerCase().includes(query) ||
            m.connected_transformer.toLowerCase().includes(query)
        )
        .sort((a, b) => {
          if (a.is_critical !== b.is_critical) return a.is_critical ? -1 : 1;
          return b.contract_demand_kva - a.contract_demand_kva;
        }),
    [traceResult, query]
  );

  const total = traceResult.total_affected_customers;

  if (total === 0) {
    return (
      <div>
        <p className="text-xl font-bold text-[#047857]">
          No customers lose power
        </p>
        <p className="mt-1 text-sm text-[#475569]">
          {isBackupLink
            ? 'This is a backup link between two feeders. It is normally open, so no customers depend on it.'
            : 'No customers are supplied through this point.'}
        </p>
      </div>
    );
  }

  const facts: Array<[string, string]> = [
    [
      'Critical sites affected',
      traceResult.critical_facilities_count.toLocaleString(),
    ],
    [
      'Transformers without power',
      traceResult.isolated_transformers.length.toLocaleString(),
    ],
    [
      'Estimated load lost',
      `${formatWhole(traceResult.admd_interrupted_load_kva)} kVA`,
    ],
    [
      'Energy not delivered',
      `${formatWhole(traceResult.estimated_unserved_energy_kwh_per_hour)} kWh per hour`,
    ],
  ];

  const visibleCustomers = showAll
    ? customers
    : customers.slice(0, COLLAPSED_CUSTOMER_COUNT);

  return (
    <div>
      <p className="text-xl font-bold text-[#B91C1C]">
        {total.toLocaleString()} {total === 1 ? 'customer loses' : 'customers lose'}{' '}
        power
      </p>

      <dl className="mt-3 space-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-[#475569]">{label}</dt>
            <dd className="font-semibold text-[#0F172A]">{value}</dd>
          </div>
        ))}
      </dl>

      <h3 className="mt-5 text-sm font-bold text-[#0F172A]">
        Affected customers
      </h3>
      {customers.length === 0 ? (
        <p className="mt-1 text-sm text-[#475569]">
          None match &quot;{searchQuery.trim()}&quot;.
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-[#eef2f7]">
          {visibleCustomers.map(meter => {
            const criticalLabel = getCriticalLabel(
              meter.priority_level,
              meter.is_critical
            );
            return (
              <li key={meter.meter_no}>
                <button
                  type="button"
                  disabled={!meter.coordinates}
                  title="Show on map"
                  onClick={() =>
                    meter.coordinates && onFocusCoordinates(meter.coordinates)
                  }
                  className="flex w-full items-center justify-between gap-2 py-2 text-left transition hover:bg-[#F8FAFC] disabled:cursor-default"
                >
                  <span className="min-w-0 truncate text-sm text-[#0F172A]">
                    {meter.customer_name}
                  </span>
                  {criticalLabel && (
                    <span className="shrink-0 rounded-full bg-[#FEE2E2] px-2 py-0.5 text-xs font-semibold text-[#B91C1C]">
                      {criticalLabel}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {customers.length > COLLAPSED_CUSTOMER_COUNT && (
        <button
          type="button"
          onClick={() => setShowAll(prev => !prev)}
          className="mt-1 text-xs font-semibold text-[#1D63ED] hover:underline"
        >
          {showAll ? 'Show fewer' : `Show all ${customers.length.toLocaleString()}`}
        </button>
      )}
    </div>
  );
};
