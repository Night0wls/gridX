import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Hospital,
  LocateFixed,
  ShieldAlert,
  Waves,
} from 'lucide-react';
import type { OutageTraceResult } from '../../../types';
import { ADMD_DIVERSITY_FACTOR, exportAffectedMetersCsv } from './outageTraversal';

type AffectedMeter = OutageTraceResult['affected_meters'][number];

interface CriticalFacilitiesDrawerProps {
  traceResult: OutageTraceResult | null;
  onFocusCoordinates: (coords: [number, number]) => void;
}

export const CriticalFacilitiesDrawer: React.FC<
  CriticalFacilitiesDrawerProps
> = ({ traceResult, onFocusCoordinates }) => {
  const criticalMeters = useMemo(
    () =>
      (traceResult?.affected_meters ?? []).filter(meter => meter.is_critical),
    [traceResult]
  );

  return (
    <div className="flex flex-1 flex-col min-h-0">
      <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#EF4444]" />
          <h2 className="text-sm font-bold text-[#0F172A]">
            Critical Facilities
          </h2>
        </div>
        <span
          className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
            criticalMeters.length > 0
              ? 'bg-red-50 text-[#EF4444]'
              : 'bg-emerald-50 text-[#10B981]'
          }`}
        >
          {criticalMeters.length} impacted
        </span>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {criticalMeters.length === 0 ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-center">
            <CheckCircle2 className="mx-auto h-6 w-6 text-[#10B981]" />
            <p className="mt-2 text-xs font-semibold text-[#0F172A]">
              No Critical Facilities De-Energized
            </p>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Hospitals and water pumping stations are currently energized or
              isolated by open switchgear.
            </p>
          </div>
        ) : (
          criticalMeters.map((meter: AffectedMeter) => {
            const isHospital =
              meter.priority_level === 'HIGH_PRIORITY_HOSPITAL';

            return (
              <div
                key={meter.meter_no}
                className={`rounded-xl border p-3 ${
                  isHospital
                    ? 'border-red-200 bg-red-50/60'
                    : 'border-amber-200 bg-amber-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      isHospital
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {isHospital ? (
                      <Hospital className="h-3 w-3" />
                    ) : (
                      <Waves className="h-3 w-3" />
                    )}
                    {isHospital ? 'Medical Priority' : 'Water Utility'}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-[#64748B]">
                    {meter.meter_no}
                  </span>
                </div>

                <h3 className="mt-2 text-xs font-bold text-[#0F172A]">
                  {meter.customer_name}
                </h3>

                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#64748B]">
                  <span>
                    TX:{' '}
                    <span className="font-mono text-[#0F172A]">
                      {meter.connected_transformer}
                    </span>
                  </span>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {meter.contract_demand_kva} kVA
                  </span>
                </div>

                <button
                  type="button"
                  disabled={!meter.coordinates}
                  onClick={() =>
                    meter.coordinates && onFocusCoordinates(meter.coordinates)
                  }
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] hover:border-[#0B57D0] hover:text-[#0B57D0] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <LocateFixed className="h-3 w-3" />
                  Locate Facility
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

interface CustomerImpactTableProps {
  traceResult: OutageTraceResult | null;
  searchQuery?: string;
  onFocusCoordinates: (coords: [number, number]) => void;
}

export const CustomerImpactTable: React.FC<CustomerImpactTableProps> = ({
  traceResult,
  searchQuery = '',
  onFocusCoordinates,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'CRITICAL' | 'STANDARD'>(
    'ALL'
  );

  const meters = useMemo(() => {
    const list = traceResult?.affected_meters ?? [];
    const normalized = searchQuery.trim().toLowerCase();

    return list.filter(meter => {
      if (filterMode === 'CRITICAL' && !meter.is_critical) return false;
      if (filterMode === 'STANDARD' && meter.is_critical) return false;
      if (!normalized) return true;

      return (
        meter.meter_no.toLowerCase().includes(normalized) ||
        meter.customer_name.toLowerCase().includes(normalized) ||
        meter.connected_transformer.toLowerCase().includes(normalized)
      );
    });
  }, [traceResult, filterMode, searchQuery]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
          {(
            [
              ['ALL', 'All Meters'],
              ['CRITICAL', 'Critical Only'],
              ['STANDARD', 'Standard'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterMode(key)}
              className={`rounded-lg px-3 py-1 font-semibold transition ${
                filterMode === key
                  ? 'bg-white text-[#0B57D0] shadow-sm'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={!traceResult || traceResult.affected_meters.length === 0}
          onClick={() => traceResult && exportAffectedMetersCsv(traceResult)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#0B57D0] hover:text-[#0B57D0] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {meters.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-xs text-[#64748B]">
          No de-energized customer meters match the current trace or filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-[#F8FAFC] text-[11px] font-semibold text-[#64748B]">
              <tr>
                <th className="px-3 py-2">Meter No</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Priority</th>
                <th className="px-3 py-2">Transformer</th>
                <th className="px-3 py-2 text-right">Demand</th>
                <th className="px-3 py-2 text-right">
                  ADMD ({ADMD_DIVERSITY_FACTOR})
                </th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] bg-white">
              {meters.map(meter => (
                <tr key={meter.meter_no} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-2 font-mono font-semibold text-[#0F172A]">
                    {meter.meter_no}
                  </td>
                  <td className="px-3 py-2 font-medium text-[#0F172A]">
                    {meter.customer_name}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        meter.is_critical
                          ? 'bg-red-50 text-[#EF4444]'
                          : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      {meter.is_critical ? 'CRITICAL' : 'STANDARD'}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-[#0B57D0]">
                    {meter.connected_transformer}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[#0F172A]">
                    {meter.contract_demand_kva.toFixed(1)} kVA
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold text-[#0F172A]">
                    {(meter.contract_demand_kva * ADMD_DIVERSITY_FACTOR).toFixed(1)}{' '}
                    kVA
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      disabled={!meter.coordinates}
                      onClick={() =>
                        meter.coordinates &&
                        onFocusCoordinates(meter.coordinates)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-semibold text-[#0F172A] hover:border-[#0B57D0] hover:text-[#0B57D0] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <LocateFixed className="h-3 w-3" />
                      Locate
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
