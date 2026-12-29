import React, { useMemo } from 'react';
import { Loader2, X } from 'lucide-react';
import type { OutageTraceResult, PlanningDraft } from '../../../types';
import {
  exportAffectedMetersCsv,
  type AnalyticsSwitchAsset,
  type FaultOriginOption,
} from './outageTraversal';
import { TraceImpactSummary } from './TraceImpactSummary';
import { TraceSimulationControls } from './TraceSimulationControls';

interface TraceResultsCardProps {
  traceResult: OutageTraceResult | null;
  originOptions: FaultOriginOption[];
  selectedOriginCode: string;
  switches: AnalyticsSwitchAsset[];
  switchOverrides: Record<string, 'OPEN' | 'CLOSED'>;
  effectiveSwitchStates: Record<string, 'OPEN' | 'CLOSED'>;
  drafts: PlanningDraft[];
  selectedDraftId: string | null;
  searchQuery?: string;
  isTracing: boolean;
  traceError: string | null;
  onSelectDraft: (draftId: string | null) => void;
  onChangeOrigin: (originCode: string) => void;
  onRunTrace: () => void;
  onToggleSwitch: (switchCode: string) => void;
  onResetSwitchOverrides: () => void;
  onClearTrace: () => void;
  onClose: () => void;
  onFocusCoordinates: (coords: [number, number]) => void;
}

export const TraceResultsCard: React.FC<TraceResultsCardProps> = ({
  traceResult,
  originOptions,
  selectedOriginCode,
  switches,
  switchOverrides,
  effectiveSwitchStates,
  drafts,
  selectedDraftId,
  searchQuery = '',
  isTracing,
  traceError,
  onSelectDraft,
  onChangeOrigin,
  onRunTrace,
  onToggleSwitch,
  onResetSwitchOverrides,
  onClearTrace,
  onClose,
  onFocusCoordinates,
}) => {
  // Poles and backup links stay out of the list (there are hundreds of poles, and
  // backup links carry no power), but either can still be picked on the map.
  const originGroups = useMemo(() => {
    const groups = new Map<string, FaultOriginOption[]>();
    for (const opt of originOptions) {
      const isListed = opt.kind !== 'POLE' && !opt.isNormallyOpen;
      if (!isListed && opt.code !== selectedOriginCode) continue;
      const group = groups.get(opt.group) ?? [];
      group.push(opt);
      groups.set(opt.group, group);
    }
    return [...groups];
  }, [originOptions, selectedOriginCode]);

  const selectedOrigin =
    originOptions.find(opt => opt.code === selectedOriginCode) ?? null;

  return (
    <aside
      aria-label="Outage check"
      className="absolute bottom-4 right-4 top-4 z-30 flex w-[364px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl border border-[#dee6f0] bg-white shadow-[0_16px_36px_rgba(15,23,42,0.14)]"
    >
      <div className="relative border-b border-[#eef2f7] px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close outage check"
          className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg bg-[#F8FAFC] text-[#475569] hover:bg-[#EFF6FF] hover:text-[#0F172A]"
        >
          <X className="h-4 w-4" />
        </button>
        <h2 className="pr-8 text-base font-bold text-[#0F172A]">
          Who loses power?
        </h2>
        <label
          htmlFor="analytics-origin-select"
          className="mt-2 block text-xs text-[#475569]"
        >
          If power fails at:
        </label>
        <div className="mt-1 flex items-center gap-2">
          <select
            id="analytics-origin-select"
            value={selectedOriginCode}
            onChange={e => onChangeOrigin(e.target.value)}
            disabled={originOptions.length === 0}
            className="min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#1D63ED]"
          >
            <option value="" disabled>
              {originOptions.length === 0 ? 'Loading...' : 'Choose a place'}
            </option>
            {originGroups.map(([group, options]) => (
              <optgroup key={group} label={group}>
                {options.map(opt => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {(selectedOriginCode || traceResult || traceError) && (
            <button
              type="button"
              onClick={onClearTrace}
              className="shrink-0 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#334155] transition hover:border-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            >
              Clear
            </button>
          )}
        </div>
        <p className="mt-1.5 text-xs text-[#64748B]">
          Or click a switch or transformer on the map.
        </p>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {traceError ? (
          <div
            role="alert"
            className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
          >
            <p className="font-semibold">Could not check this outage</p>
            <p className="mt-0.5">{traceError}</p>
            {selectedOriginCode && (
              <button
                type="button"
                onClick={onRunTrace}
                className="mt-2 rounded-lg border border-[#FCA5A5] bg-white px-2.5 py-1 font-semibold hover:bg-[#FEE2E2]"
              >
                Try again
              </button>
            )}
          </div>
        ) : traceResult ? (
          <div className={isTracing ? 'opacity-50' : undefined}>
            <TraceImpactSummary
              key={traceResult.fault_origin}
              traceResult={traceResult}
              isBackupLink={Boolean(selectedOrigin?.isNormallyOpen)}
              searchQuery={searchQuery}
              onFocusCoordinates={onFocusCoordinates}
            />
          </div>
        ) : isTracing ? (
          <p className="flex items-center gap-2 text-sm text-[#475569]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking...
          </p>
        ) : (
          <p className="text-sm text-[#475569]">
            Choose a place above to see which customers would lose power.
          </p>
        )}

        {traceResult && !traceError && (
          <TraceSimulationControls
            traceResult={traceResult}
            switches={switches}
            switchOverrides={switchOverrides}
            effectiveSwitchStates={effectiveSwitchStates}
            drafts={drafts}
            selectedDraftId={selectedDraftId}
            isTracing={isTracing}
            onSelectDraft={onSelectDraft}
            onToggleSwitch={onToggleSwitch}
            onResetSwitchOverrides={onResetSwitchOverrides}
          />
        )}
      </div>

      {traceResult && (
        <div className="flex gap-2 border-t border-[#eef2f7] px-4 py-3">
          {traceResult.affected_meters.length > 0 && (
            <button
              type="button"
              onClick={() => exportAffectedMetersCsv(traceResult)}
              className="flex-1 rounded-xl bg-[#1D63ED] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#1552CC]"
            >
              Download customer list
            </button>
          )}
          <button
            type="button"
            onClick={onClearTrace}
            className="flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#475569] transition hover:bg-[#F8FAFC] hover:text-[#0F172A]"
          >
            Clear
          </button>
        </div>
      )}
    </aside>
  );
};

export default TraceResultsCard;
