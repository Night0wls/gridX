import { useState, useEffect, type MutableRefObject } from 'react';
import {
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  activeBlockingCount,
  listRules,
  ruleError,
  type RuleResponse,
} from '../../../services/electricalRuleService';
import { isDenied } from '../../auth/sessionValidation';
import { ElectricalRuleCard, type RuleDraft } from './ElectricalRuleCard';
import { CreateElectricalRuleDialog } from './CreateElectricalRuleDialog';

interface Props {
  accessToken: string;
  onDenied: () => void;
  pendingRef: MutableRefObject<boolean>;
}

const buttonStyle =
  'inline-flex items-center justify-center gap-2 rounded-xl ' +
  'border border-[#DDE6F2] bg-white px-4 py-2.5 ' +
  'text-xs font-semibold text-[#52647F] transition ' +
  'hover:border-[#1155CC] hover:bg-[#EAF1FF] ' +
  'hover:text-[#1155CC] focus-visible:outline ' +
  'focus-visible:outline-2 focus-visible:outline-[#1155CC] ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

export function insertRule(rules: RuleResponse[], created: RuleResponse) {
  if (
    rules.some(
      r =>
        r.id === created.id ||
        r.rule_code === created.rule_code ||
        r.parameter_key === created.parameter_key
    )
  )
    throw new Error('Unexpected duplicate rule. Refresh before retrying.');
  return [...rules, created].sort((a, b) =>
    a.rule_code < b.rule_code ? -1 : a.rule_code > b.rule_code ? 1 : 0
  );
}

export function ElectricalRuleConfigurator({
  accessToken,
  onDenied,
  pendingRef,
}: Props) {
  const [rules, setRules] = useState<RuleResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, RuleDraft>>({});
  const dirty = Object.keys(drafts).length > 0;

  useEffect(() => {
    pendingRef.current = dirty || creating;
    if (!dirty && !creating) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, creating, pendingRef]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    listRules(accessToken, signal)
      .then(data => {
        if (!signal.aborted) setRules(data);
      })
      .catch(err => {
        if (signal.aborted) return;
        if (isDenied(err)) onDenied();
        else setError(ruleError(err));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, attempt, onDenied]);

  function refresh() {
    if (dirty || creating || loading) return;
    setError('');
    setLoading(true);
    setRules([]);
    setAttempt(n => n + 1);
  }
  function edit(id: string, changes: RuleDraft) {
    setDrafts(previous => {
      const next = { ...previous };
      if (Object.keys(changes).length) next[id] = changes;
      else delete next[id];
      return next;
    });
  }

  const activeRules = rules.filter(rule => rule.is_active).length;
  const blockingRules = activeBlockingCount(rules);
  return (
    <section aria-labelledby="rules-heading" className="space-y-5">
      {/* Heading */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 id="rules-heading" className="text-lg font-bold text-[#17243C]">
            Electrical Validation Rules
          </h3>

          <p className="mt-1 text-sm text-[#8492A8]">
            Configure thresholds, severity and enabled status. Save each rule
            separately.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || !!error || dirty}
          className={buttonStyle}
          onClick={() => setCreating(true)}
        >
          Create Electrical Rule
        </button>
        <button
          type="button"
          onClick={refresh}
          disabled={loading || dirty || creating}
          className={buttonStyle}
        >
          <RefreshCw className="h-4 w-4" />
          Refresh Rules
        </button>
      </div>

      {dirty && (
        <p className="text-sm text-amber-800">
          Save or cancel pending edits before refreshing or creating a rule.
        </p>
      )}
      {creating && (
        <CreateElectricalRuleDialog
          accessToken={accessToken}
          onDenied={onDenied}
          onClose={() => setCreating(false)}
          onCreated={created => {
            setRules(insertRule(rules, created));
            setCreating(false);
          }}
        />
      )}
      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Total Rules
            </span>

            <SlidersHorizontal className="h-5 w-5 text-[#1155CC]" />
          </div>

          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : rules.length}
          </p>

          <p className="mt-1 text-xs text-[#8492A8]">
            Configured validation rules
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Active Rules
            </span>

            <CheckCircle2 className="h-5 w-5 text-[#1155CC]" />
          </div>

          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : activeRules}
          </p>

          <p className="mt-1 text-xs text-[#8492A8]">Currently enabled</p>
        </div>

        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Active Blocking Rules
            </span>

            <ShieldCheck className="h-5 w-5 text-[#1155CC]" />
          </div>

          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : blockingRules}
          </p>

          <p className="mt-1 text-xs text-[#8492A8]">Block-error severity</p>
        </div>
      </div>

      {/* Configuration notice */}
      <div className="rounded-xl border border-[#D9E5FA] bg-[#F0F5FF] p-4 text-xs leading-6 text-[#52647F]">
        <p className="font-semibold text-[#1155CC]">
          Configuration Information
        </p>

        <p className="mt-1">
          Rule values are loaded from the GridX backend. Saved changes use the
          authenticated rules API. Use numeric inputs for precise thresholds.
          Rule storage does not by itself confirm enforcement by the GIS
          validation engine. Save or cancel edits before leaving this section.
        </p>
      </div>

      {/* Feedback and rule cards */}
      {loading ? (
        <p className="rounded-xl bg-white p-6 text-sm text-[#8492A8]">
          Loading rules…
        </p>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5">
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>

          <button
            type="button"
            onClick={refresh}
            className={`${buttonStyle} mt-4`}
          >
            Retry
          </button>
        </div>
      ) : rules.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-sm text-[#8492A8]">
          No validation rules available.
        </p>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {rules.map(rule => (
            <ElectricalRuleCard
              key={rule.id}
              rule={rule}
              accessToken={accessToken}
              edits={drafts[rule.id] ?? {}}
              onEdit={patch => edit(rule.id, patch)}
              onDenied={onDenied}
              onSaved={updated => {
                setRules(previous =>
                  previous.map(r => (r.id === updated.id ? updated : r))
                );
                edit(rule.id, {});
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}
