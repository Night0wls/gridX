import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { OutageTraceResult, PlanningDraft } from '../../../types';
import {
  getSwitchTypeLabel,
  type AnalyticsSwitchAsset,
} from './outageTraversal';

interface TraceSimulationControlsProps {
  traceResult: OutageTraceResult;
  switches: AnalyticsSwitchAsset[];
  switchOverrides: Record<string, 'OPEN' | 'CLOSED'>;
  effectiveSwitchStates: Record<string, 'OPEN' | 'CLOSED'>;
  drafts: PlanningDraft[];
  selectedDraftId: string | null;
  isTracing: boolean;
  onSelectDraft: (draftId: string | null) => void;
  onToggleSwitch: (switchCode: string) => void;
  onResetSwitchOverrides: () => void;
}

/** Collapsed "what if" section: only switches that can change this outage. */
export const TraceSimulationControls: React.FC<
  TraceSimulationControlsProps
> = ({
  traceResult,
  switches,
  switchOverrides,
  effectiveSwitchStates,
  drafts,
  selectedDraftId,
  isTracing,
  onSelectDraft,
  onToggleSwitch,
  onResetSwitchOverrides,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const reached = new Set([
    ...(traceResult.isolated_switches ?? []),
    ...(traceResult.pruned_switches ?? []),
  ]);
  const relevantSwitches = switches.filter(
    sw =>
      sw.code in switchOverrides ||
      (reached.has(sw.code) &&
        sw.code !== traceResult.fault_origin &&
        sw.normalState !== 'OPEN')
  );
  const hasDraftChoice = drafts.length > 0 || Boolean(selectedDraftId);

  if (relevantSwitches.length === 0 && !hasDraftChoice) return null;

  return (
    <section className="border-t border-[#eef2f7] pt-3">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(prev => !prev)}
        className="flex w-full items-center justify-between text-left text-sm font-bold text-[#0F172A]"
      >
        Try a what-if
        <ChevronDown
          className={`h-4 w-4 text-[#475569] transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="mt-2 space-y-3">
          {hasDraftChoice && (
            <label className="block text-xs text-[#475569]">
              Network to check
              <select
                value={selectedDraftId ?? ''}
                onChange={e => onSelectDraft(e.target.value || null)}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-sm text-[#0F172A] outline-none focus:border-[#1D63ED]"
              >
                <option value="">Current network</option>
                {drafts.map(draft => (
                  <option key={draft.id} value={draft.id}>
                    With plan: {draft.draft_name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {relevantSwitches.length > 0 && (
            <div>
              <p className="text-xs text-[#475569]">
                Open a switch to keep the outage from spreading past it. This
                assumes the area beyond gets power from another feeder. Nothing
                changes on the real network.
              </p>
              <ul className="mt-2 divide-y divide-[#eef2f7]">
                {relevantSwitches.map(sw => {
                  const isSwitchOpen =
                    (effectiveSwitchStates[sw.code] ?? sw.currentState) ===
                    'OPEN';
                  return (
                    <li
                      key={sw.code}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <span className="min-w-0 text-sm text-[#0F172A]">
                        {getSwitchTypeLabel(sw)}{' '}
                        <span className="text-xs text-[#64748B]">{sw.code}</span>
                        {isSwitchOpen && (
                          <span className="ml-1.5 text-xs font-semibold text-[#B45309]">
                            Open
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={isTracing}
                        onClick={() => onToggleSwitch(sw.code)}
                        aria-label={`${isSwitchOpen ? 'Close' : 'Open'} ${sw.code}`}
                        className="shrink-0 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D63ED] hover:text-[#1D63ED] disabled:opacity-50"
                      >
                        {isSwitchOpen ? 'Close it' : 'Open it'}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {Object.keys(switchOverrides).length > 0 && (
                <button
                  type="button"
                  onClick={onResetSwitchOverrides}
                  className="mt-1 text-xs font-semibold text-[#1D63ED] hover:underline"
                >
                  Undo switch changes
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
