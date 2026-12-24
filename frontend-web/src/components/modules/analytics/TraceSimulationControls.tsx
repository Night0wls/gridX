import React from 'react';
import { Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import type { PlanningDraft } from '../../../types';
import type {
  AnalyticsSwitchAsset,
  FaultOriginOption,
  FaultType,
} from './outageTraversal';

interface TraceSimulationControlsProps {
  originOptions: FaultOriginOption[];
  selectedOriginCode: string;
  faultType: FaultType;
  switches: AnalyticsSwitchAsset[];
  switchOverrides: Record<string, 'OPEN' | 'CLOSED'>;
  effectiveSwitchStates: Record<string, 'OPEN' | 'CLOSED'>;
  prunedSwitches: string[];
  drafts: PlanningDraft[];
  draftsUnavailable: boolean;
  selectedDraftId: string | null;
  hasTraceResult: boolean;
  isTracing: boolean;
  traceError: string | null;
  onSelectDraft: (draftId: string | null) => void;
  onChangeOrigin: (originCode: string) => void;
  onChangeFaultType: (faultType: FaultType) => void;
  onRunTrace: () => void;
  onToggleSwitch: (switchCode: string) => void;
  onResetSwitchOverrides: () => void;
}

const FAULT_TYPE_OPTIONS: Array<{ value: FaultType; label: string }> = [
  { value: 'AIR_BREAK_SWITCH_OPEN', label: 'Air-Break Switch Open' },
  { value: 'BREAKER_TRIP', label: 'Feeder Breaker Trip' },
  { value: 'CONDUCTOR_FAULT', label: 'Conductor Fault' },
  { value: 'TRANSFORMER_FAILURE', label: 'Transformer Failure' },
];

export const TraceSimulationControls: React.FC<
  TraceSimulationControlsProps
> = ({
  originOptions,
  selectedOriginCode,
  faultType,
  switches,
  switchOverrides,
  effectiveSwitchStates,
  prunedSwitches,
  drafts,
  draftsUnavailable,
  selectedDraftId,
  hasTraceResult,
  isTracing,
  traceError,
  onSelectDraft,
  onChangeOrigin,
  onChangeFaultType,
  onRunTrace,
  onToggleSwitch,
  onResetSwitchOverrides,
}) => {
  const overrideCount = Object.keys(switchOverrides).length;

  return (
    <>
      {/* Draft Scenario Selector (Rule 6) */}
      <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="analytics-draft-select"
            className="text-[10px] font-bold uppercase tracking-wider text-[#475569]"
          >
            Network Scenario (draft_id)
          </label>
          {selectedDraftId && (
            <span className="rounded-full bg-[#DBEAFE] px-2 py-0.5 text-[9px] font-bold text-[#1D4ED8]">
              DRAFT ACTIVE
            </span>
          )}
        </div>
        <select
          id="analytics-draft-select"
          value={selectedDraftId ?? ''}
          onChange={e => onSelectDraft(e.target.value || null)}
          className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-medium text-[#0F172A] outline-none focus:border-[#1D63ED]"
        >
          <option value="">Live Network Only (is_draft = false)</option>
          {drafts.map(draft => (
            <option key={draft.id} value={draft.id}>
              {draft.draft_code ?? draft.id.slice(0, 8)} — {draft.draft_name} (
              {draft.status})
            </option>
          ))}
        </select>
        {draftsUnavailable && (
          <p className="mt-1 text-[10px] text-[#64748B]">
            Planning drafts list unavailable on server; live topology active.
          </p>
        )}
      </div>

      {/* Fault Origin & Fault Type Card */}
      <div className="rounded-xl border border-[#FDA4AF] bg-[#FFF5F6] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#E11D48]">
            Fault Origin
          </p>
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
            {hasTraceResult ? 'Re-run' : 'Run Trace'}
          </button>
        </div>

        <select
          aria-label="Select fault origin"
          value={selectedOriginCode}
          onChange={e => onChangeOrigin(e.target.value)}
          disabled={originOptions.length === 0}
          className="mt-1.5 w-full rounded-lg border border-[#FECDD3] bg-white px-2 py-1.5 font-mono text-xs font-semibold text-[#0F172A] outline-none focus:border-[#E11D48]"
        >
          {originOptions.length === 0 ? (
            <option value="">Loading network origins...</option>
          ) : (
            originOptions.map(opt => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))
          )}
        </select>

        <select
          aria-label="Select fault type"
          value={faultType}
          onChange={e => onChangeFaultType(e.target.value as FaultType)}
          className="mt-1.5 w-full rounded-lg border border-[#FECDD3] bg-white px-2 py-1 text-[11px] font-medium text-[#475569] outline-none focus:border-[#E11D48]"
        >
          {FAULT_TYPE_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Backend Trace Error */}
      {traceError && (
        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-2.5 text-[11px] text-[#991B1B]">
          <p className="font-semibold">Outage trace failed</p>
          <p className="mt-0.5 text-[#B91C1C]">{traceError}</p>
        </div>
      )}

      {/* Interactive Switch Overrides Panel (Rule 3 What-If Simulation) */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#475569]">
              Switch Overrides (What-If)
            </p>
            <p className="text-[10px] text-[#64748B]">
              Toggle switches OPEN to test Rule 3 downstream pruning
            </p>
          </div>
          {overrideCount > 0 && (
            <button
              type="button"
              onClick={onResetSwitchOverrides}
              className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[10px] font-semibold text-[#475569] hover:bg-[#EFF6FF] hover:text-[#0F172A]"
            >
              <RotateCcw className="h-3 w-3" />
              Reset ({overrideCount})
            </button>
          )}
        </div>

        {switches.length === 0 ? (
          <p className="mt-2 text-[11px] text-[#64748B]">
            No switches loaded in current scenario.
          </p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {switches.map(sw => {
              const effective =
                effectiveSwitchStates[sw.code] ?? sw.currentState;
              const isOpen = effective === 'OPEN';
              const isOverridden = sw.code in switchOverrides;
              const isPruned = prunedSwitches.includes(sw.code);

              return (
                <div
                  key={sw.code}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                    isPruned
                      ? 'border-[#FCD34D] bg-[#FFFBEB]'
                      : isOverridden
                        ? 'border-[#93C5FD] bg-[#EFF6FF]'
                        : 'border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-[#0F172A]">
                      {sw.code}
                    </span>
                    <span className="text-[10px] text-[#64748B]">
                      ({sw.poleCode})
                    </span>
                    {isOverridden && (
                      <span className="rounded bg-[#DBEAFE] px-1.5 py-0.5 text-[9px] font-bold text-[#1D4ED8]">
                        OVERRIDE
                      </span>
                    )}
                    {isPruned && (
                      <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[9px] font-bold text-[#B45309]">
                        PRUNED
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isTracing}
                    onClick={() => onToggleSwitch(sw.code)}
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[10px] font-bold transition ${
                      isOpen
                        ? 'bg-[#B91C1C] text-white hover:bg-[#991B1B]'
                        : 'border border-[#CBD5E1] bg-white text-[#0F172A] hover:border-[#B91C1C] hover:text-[#B91C1C]'
                    }`}
                  >
                    {isOpen ? 'OPEN' : 'CLOSED'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
};
