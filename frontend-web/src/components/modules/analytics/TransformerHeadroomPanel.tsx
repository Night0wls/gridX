import React, { useMemo, useState } from 'react';
import { Info, Loader2, RefreshCw } from 'lucide-react';
import type {
  OverloadReportResponse,
  TransformerLoadStatus,
} from '../../../types';
import { TransformerHeadroomCard } from './TransformerHeadroomCard';

interface TransformerHeadroomPanelProps {
  overloadReport: OverloadReportResponse | null;
  transformerCoordsByCode: Record<string, [number, number]>;
  isolatedTransformers: string[];
  isLoading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onFocusCoordinates: (coords: [number, number]) => void;
}

export const TransformerHeadroomPanel: React.FC<
  TransformerHeadroomPanelProps
> = ({
  overloadReport,
  transformerCoordsByCode,
  isolatedTransformers,
  isLoading = false,
  error = null,
  onRefresh,
  onFocusCoordinates,
}) => {
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | TransformerLoadStatus
  >('ALL');
  const [whatIfDemandById, setWhatIfDemandById] = useState<
    Record<string, number>
  >({});

  const isolatedSet = useMemo(
    () => new Set(isolatedTransformers),
    [isolatedTransformers]
  );

  const transformers = useMemo(() => {
    const list = overloadReport?.transformers ?? [];
    if (statusFilter === 'ALL') return list;
    return list.filter(tr => tr.load_status === statusFilter);
  }, [overloadReport, statusFilter]);

  const headroomThreshold =
    overloadReport?.summary.headroom_threshold_pct ?? 80;

  const totalConnectedCustomers = useMemo(
    () =>
      (overloadReport?.transformers ?? []).reduce(
        (sum, tr) => sum + tr.connected_customers,
        0
      ),
    [overloadReport]
  );

  if (isLoading && !overloadReport) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-10 text-xs font-medium text-[#64748B]">
        <Loader2 className="h-4 w-4 animate-spin text-[#1D63ED]" />
        Loading dynamic ADMD transformer overload report...
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs text-[#991B1B]">
        <div>
          <p className="font-bold">Unable to load transformer overload data</p>
          <p className="mt-0.5">{error}</p>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-white px-3 py-1.5 font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Honest ADMD Estimate Disclosure */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs text-[#1E3A8A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0B57D0]" />
        <p>
          <span className="font-semibold">Estimated load:</span> Based on
          connected customers&apos; contract demand (40% diversity factor), not
          live sensor readings.
        </p>
      </div>

      {/* Summary KPI Strip + Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="block text-[10px] font-semibold uppercase text-[#64748B]">
              Monitored
            </span>
            <span className="font-mono text-base font-bold text-[#0F172A]">
              {overloadReport?.summary.total_monitored ?? 0}
            </span>
          </div>
          <div className="border-l border-[#E2E8F0] pl-4">
            <span className="block text-[10px] font-semibold uppercase text-[#64748B]">
              High Load (≥{headroomThreshold}%)
            </span>
            <span className="font-mono text-base font-bold text-[#F59E0B]">
              {overloadReport?.summary.high_load_count ?? 0}
            </span>
          </div>
          <div className="border-l border-[#E2E8F0] pl-4">
            <span className="block text-[10px] font-semibold uppercase text-[#64748B]">
              Overloaded (&gt;100%)
            </span>
            <span className="font-mono text-base font-bold text-[#EF4444]">
              {overloadReport?.summary.overloaded_count ?? 0}
            </span>
          </div>
          <div className="border-l border-[#E2E8F0] pl-4">
            <span className="block text-[10px] font-semibold uppercase text-[#64748B]">
              Connected Meters
            </span>
            <span className="font-mono text-base font-bold text-[#0F172A]">
              {totalConnectedCustomers}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
            {(
              [
                ['ALL', 'All'],
                ['OVERLOADED', 'Overloaded'],
                ['HIGH_LOAD', 'High Load'],
                ['NORMAL', 'Normal'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                  statusFilter === key
                    ? 'bg-white text-[#1D63ED] shadow-sm'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#1D63ED] hover:text-[#1D63ED]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          )}
        </div>
      </div>

      {/* Transformer Cards */}
      {transformers.length === 0 ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center text-xs text-[#64748B]">
          No transformers match the selected load status filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {transformers.map(tr => (
            <TransformerHeadroomCard
              key={tr.id}
              transformer={tr}
              headroomThreshold={headroomThreshold}
              extraContractKva={whatIfDemandById[tr.id] ?? 0}
              isIsolated={isolatedSet.has(tr.code)}
              coordinates={transformerCoordsByCode[tr.code]}
              onChangeExtraDemand={val =>
                setWhatIfDemandById(prev => ({ ...prev, [tr.id]: val }))
              }
              onFocusCoordinates={onFocusCoordinates}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default TransformerHeadroomPanel;
