import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';
import {
  ruleChanges,
  updateRule,
  type RuleResponse,
  type RuleUpdate,
} from '../../../services/electricalRuleService';
import { useRuleSubmission } from './useRuleSubmission';
const inputStyle =
  'w-full rounded-xl border border-[#DDE6F2] bg-[#F8FAFD] ' +
  'px-3 py-2.5 text-sm text-[#17243C] outline-none ' +
  'focus:border-[#1155CC] focus:ring-2 focus:ring-[#1155CC]/10 ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

const buttonStyle =
  'inline-flex items-center justify-center gap-2 rounded-xl ' +
  'border border-[#DDE6F2] bg-white px-4 py-2.5 ' +
  'text-xs font-semibold text-[#52647F] transition ' +
  'hover:border-[#1155CC] hover:bg-[#EAF1FF] ' +
  'hover:text-[#1155CC] focus-visible:outline ' +
  'focus-visible:outline-2 focus-visible:outline-[#1155CC] ' +
  'disabled:cursor-not-allowed disabled:opacity-50';
function getRange(parameter: string) {
  switch (parameter) {
    case 'max_span_distance_meters':
      return { min: 1, max: 200, step: 1, unit: 'm' };

    case 'transformer_headroom_pct':
    case 'max_phase_unbalance_pct':
      return { min: 0, max: 100, step: 1, unit: '%' };

    default:
      return null;
  }
}

interface SwitchProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function Switch({ label, checked, disabled, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1155CC] disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-[#1155CC]' : 'bg-[#CBD5E1]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export type RuleDraft = Omit<RuleUpdate, 'threshold_value'> & {
  threshold_value?: string;
};
export function draftChanges(rule: RuleResponse, edits: RuleDraft) {
  const { threshold_value: raw, ...fields } = edits;
  if (raw === undefined) return ruleChanges(rule, fields);
  return ruleChanges(rule, {
    ...fields,
    threshold_value: raw.trim() === '' ? NaN : Number(raw),
  });
}

interface Props {
  rule: RuleResponse;
  accessToken: string;
  edits: RuleDraft;
  onEdit: (edits: RuleDraft) => void;
  onSaved: (rule: RuleResponse) => void;
  onDenied: () => void;
}

export function ElectricalRuleCard({
  rule,
  accessToken,
  edits,
  onEdit,
  onSaved,
  onDenied,
}: Props) {
  const { saving, error, submit, clearError } = useRuleSubmission(onDenied);
  const [success, setSuccess] = useState('');
  const draft = {
    ...rule,
    ...edits,
    threshold_value: edits.threshold_value ?? String(rule.threshold_value),
  };
  const range = getRange(rule.parameter_key);
  const isVoltageRule = rule.parameter_key === 'allow_cross_voltage_step';
  const changes = draftChanges(rule, edits);
  const dirty = Object.keys(changes).length > 0;
  function change(patch: RuleDraft) {
    const next = { ...edits, ...patch };
    onEdit(Object.keys(draftChanges(rule, next)).length ? next : {});
    clearError();
    setSuccess('');
  }
  function cancel() {
    onEdit({});
    clearError();
    setSuccess('');
  }
  function save() {
    if (!dirty) return;
    void submit(
      signal => updateRule(accessToken, rule, changes, signal),
      data => {
        onSaved(data);
        setSuccess('Changes saved successfully.');
      }
    );
  }
  return (
    <article className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6">
      {/* Rule heading */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold tracking-wide text-[#1155CC]">
            {rule.rule_code}
          </p>

          <h3 className="mt-2 text-base font-bold text-[#17243C]">
            {rule.rule_name}
          </h3>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-bold ${
            draft.severity === 'BLOCK_ERROR'
              ? 'bg-[#FFF0F0] text-[#C24141]'
              : 'bg-[#FFF5E5] text-[#A66A13]'
          }`}
        >
          {draft.severity === 'BLOCK_ERROR' ? (
            <ShieldCheck className="h-3.5 w-3.5" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5" />
          )}
          {draft.severity === 'BLOCK_ERROR' ? 'Block Error' : 'Warning Notice'}
        </span>
      </div>

      <p className="mt-2 text-xs text-slate-500 break-all">
        Parameter: {rule.parameter_key} · Unit: {rule.unit || 'None'} · Updated{' '}
        <time dateTime={rule.updated_at}>
          {new Date(rule.updated_at).toLocaleString()}
        </time>
      </p>
      <label className="mt-4 block text-xs font-semibold">
        Rule name
        <input
          className={inputStyle}
          required
          maxLength={100}
          disabled={saving}
          value={draft.rule_name}
          onChange={e => change({ rule_name: e.target.value })}
        />
      </label>
      <label className="mt-3 block text-xs font-semibold">
        Description
        <textarea
          className={inputStyle}
          disabled={saving}
          value={draft.description}
          onChange={e => change({ description: e.target.value })}
        />
      </label>
      {/* Enable rule */}
      <div className="mt-5 flex items-center justify-between rounded-xl bg-[#F8FAFD] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[#17243C]">Rule Status</p>

          <p className="mt-1 text-xs text-[#8492A8]">
            {draft.is_active ? 'Enabled' : 'Disabled'}
          </p>
        </div>

        <Switch
          label={`Enable ${rule.rule_name}`}
          checked={draft.is_active}
          disabled={saving}
          onChange={checked => change({ is_active: checked })}
        />
      </div>

      {/* Threshold / voltage configuration */}
      {isVoltageRule ? (
        <div className="mt-5 rounded-xl border border-[#E2EAF5] p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#17243C]">
                Require Voltage Matching
              </p>

              <p className="mt-1 text-xs text-[#8492A8]">
                Enforce matching voltage levels.
              </p>
            </div>

            <Switch
              label="Require voltage matching"
              checked={draft.threshold_value === '0'}
              disabled={saving}
              onChange={checked =>
                change({
                  threshold_value: checked ? '0' : '1',
                })
              }
            />
          </div>

          <p className="mt-3 text-xs leading-5 text-[#8492A8]">
            {draft.threshold_value === '0'
              ? 'Cross-voltage connections are not permitted.'
              : draft.threshold_value === '1'
                ? 'Cross-voltage connections are permitted.'
                : 'Unsupported voltage setting. Select 0 or 1 before saving.'}
            {!draft.is_active && ' This validation rule is currently disabled.'}
          </p>
        </div>
      ) : (
        <div className="mt-5">
          <label className="text-xs font-semibold">
            Threshold {rule.unit}
            <input
              className={inputStyle}
              type="number"
              step="any"
              min="0"
              required
              value={draft.threshold_value}
              disabled={saving}
              onChange={e => change({ threshold_value: e.target.value })}
            />
          </label>
          {range &&
            draft.threshold_value !== '' &&
            Number(draft.threshold_value) >= range.min &&
            Number(draft.threshold_value) <= range.max && (
              <>
                <input
                  id={`threshold-${rule.id}`}
                  type="range"
                  aria-label={rule.rule_name + ' threshold slider'}
                  min={range.min}
                  max={range.max}
                  step="any"
                  value={draft.threshold_value}
                  disabled={saving}
                  onChange={event =>
                    change({
                      threshold_value: event.target.value,
                    })
                  }
                  className="mt-5 w-full cursor-pointer accent-[#1155CC] disabled:cursor-not-allowed disabled:opacity-50"
                />

                <div className="mt-2 flex justify-between text-xs text-[#94A3B8]">
                  <span>
                    {range.min} {range.unit}
                  </span>
                  <span>
                    {range.max} {range.unit}
                  </span>
                </div>
              </>
            )}
        </div>
      )}

      {/* Severity selector */}
      <div className="mt-5">
        <label
          htmlFor={`severity-${rule.id}`}
          className="mb-2 block text-xs font-semibold text-[#52647F]"
        >
          Validation Severity
        </label>

        <select
          id={`severity-${rule.id}`}
          value={draft.severity}
          disabled={saving}
          onChange={event =>
            change({
              severity: event.target.value as RuleResponse['severity'],
            })
          }
          className={inputStyle}
        >
          <option value="BLOCK_ERROR">BLOCK_ERROR — Block Action</option>

          <option value="WARNING_NOTICE">
            WARNING_NOTICE — Display Warning
          </option>
        </select>
      </div>

      {/* Actions */}
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[#EAF0F7] pt-5">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1155CC] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0D47B2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1155CC] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCircle2 className="h-4 w-4" />
          {saving ? 'Saving…' : 'Save Changes'}
        </button>

        <button
          type="button"
          onClick={cancel}
          disabled={saving || !dirty}
          className={buttonStyle}
        >
          Cancel
        </button>

        {dirty && (
          <span className="text-xs font-semibold text-[#A66A13]">
            Unsaved changes
          </span>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {success && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700"
        >
          {success}
        </p>
      )}
    </article>
  );
}
