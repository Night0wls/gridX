
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type { ElectricalRule } from '../../../types';

interface Props {
  accessToken: string;
}

type RuleChanges = Pick<
  ElectricalRule,
  'threshold_value' | 'severity' | 'is_active'
>;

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

function isElectricalRule(value: unknown): value is ElectricalRule {
  if (typeof value !== 'object' || value === null) return false;

  const rule = value as Record<string, unknown>;

  return (
    typeof rule.id === 'string' &&
    typeof rule.rule_code === 'string' &&
    typeof rule.rule_name === 'string' &&
    typeof rule.description === 'string' &&
    typeof rule.parameter_key === 'string' &&
    typeof rule.threshold_value === 'number' &&
    Number.isFinite(rule.threshold_value) &&
    typeof rule.unit === 'string' &&
    (
      rule.severity === 'BLOCK_ERROR' ||
      rule.severity === 'WARNING_NOTICE'
    ) &&
    typeof rule.is_active === 'boolean'
  );
}

async function request(
  path: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(path, {
      ...options,
      headers: {
        ...options.headers,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: options.signal ?? AbortSignal.timeout(10000),
      cache: 'no-store',
    });
  } catch {
    throw new Error(
      options.method === 'PUT'
        ? 'Could not confirm the save. Reload the rules to check the stored value before retrying.'
        : 'Cannot load rules. Check that the backend is running.'
    );
  }

  if (response.status === 401) {
    throw new Error('Your session is invalid or expired. Sign in again.');
  }

  if (response.status === 403) {
    throw new Error('Only Super Admin can update electrical rules.');
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    if (
      typeof data === 'object' &&
      data !== null &&
      'detail' in data &&
      typeof data.detail === 'string'
    ) {
      throw new Error(data.detail);
    }

    throw new Error(
      `Request rejected (${response.status}). Check your values.`
    );
  }

  return data;
}

function getChanges(rule: ElectricalRule): RuleChanges {
  return {
    threshold_value: rule.threshold_value,
    severity: rule.severity,
    is_active: rule.is_active,
  };
}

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

function Switch({
  label,
  checked,
  disabled,
  onChange,
}: SwitchProps) {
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

function RuleCard({
  rule,
  accessToken,
  onSaved,
}: {
  rule: ElectricalRule;
  accessToken: string;
  onSaved: (rule: ElectricalRule) => void;
}) {
  const [draft, setDraft] = useState<RuleChanges>(
    () => getChanges(rule)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setDraft(getChanges(rule));
  }, [rule]);

  const range = getRange(rule.parameter_key);
  const isVoltageRule =
    rule.parameter_key === 'allow_cross_voltage_step';

  const dirty =
    draft.threshold_value !== rule.threshold_value ||
    draft.severity !== rule.severity ||
    draft.is_active !== rule.is_active;

  function change(patch: Partial<RuleChanges>) {
    setDraft((previous) => ({
      ...previous,
      ...patch,
    }));
    setError('');
    setSuccess('');
  }

  function cancel() {
    setDraft(getChanges(rule));
    setError('');
    setSuccess('');
  }

  async function save() {
    if (saving || !dirty) return;

    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const data = await request(
        `/api/v1/rules/${encodeURIComponent(rule.id)}`,
        accessToken,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(draft),
        }
      );

      if (!isElectricalRule(data) || data.id !== rule.id) {
        throw new Error(
          'Unexpected save response. Reload the rules to check the stored value.'
        );
      }

      onSaved(data);
      setDraft(getChanges(data));
      setSuccess('Changes saved successfully.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to save the rule.'
      );
    } finally {
      setSaving(false);
    }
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
          {draft.severity === 'BLOCK_ERROR'
            ? 'Block Error'
            : 'Warning Notice'}
        </span>
      </div>

      <p className="mt-3 min-h-[36px] text-xs leading-6 text-[#8492A8]">
        {rule.description}
      </p>

      {/* Enable rule */}
      <div className="mt-5 flex items-center justify-between rounded-xl bg-[#F8FAFD] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[#17243C]">
            Rule Status
          </p>

          <p className="mt-1 text-xs text-[#8492A8]">
            {draft.is_active ? 'Enabled' : 'Disabled'}
          </p>
        </div>

        <Switch
          label={`Enable ${rule.rule_name}`}
          checked={draft.is_active}
          disabled={saving}
          onChange={(checked) =>
            change({ is_active: checked })
          }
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
              checked={draft.threshold_value === 0}
              disabled={saving}
              onChange={(checked) =>
                change({
                  threshold_value: checked ? 0 : 1,
                })
              }
            />
          </div>

          <p className="mt-3 text-xs leading-5 text-[#8492A8]">
            {draft.threshold_value === 0
              ? 'Cross-voltage connections are not permitted.'
              : 'Cross-voltage connections are permitted.'}
            {!draft.is_active &&
              ' This validation rule is currently disabled.'}
          </p>
        </div>
      ) : range ? (
        <div className="mt-5">
          <label
            htmlFor={`threshold-${rule.id}`}
            className="flex items-center justify-between gap-3 text-sm"
          >
            <span className="font-semibold text-[#17243C]">
              Threshold
            </span>

            <span className="rounded-lg bg-[#EAF1FF] px-3 py-1.5 font-bold text-[#1155CC]">
              {draft.threshold_value} {range.unit}
            </span>
          </label>

          <input
            id={`threshold-${rule.id}`}
            type="range"
            min={range.min}
            max={range.max}
            step={range.step}
            value={draft.threshold_value}
            disabled={saving}
            onChange={(event) =>
              change({
                threshold_value: Number(event.target.value),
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
        </div>
      ) : (
        <div className="mt-5 rounded-xl bg-[#F8FAFD] p-4">
          <p className="text-xs font-semibold text-[#8492A8]">
            Configured Threshold
          </p>

          <p className="mt-2 text-lg font-bold text-[#17243C]">
            {draft.threshold_value} {rule.unit}
          </p>

          <p className="mt-1 text-xs text-[#8492A8]">
            Threshold editing is not configured for this parameter.
          </p>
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
          onChange={(event) =>
            change({
              severity:
                event.target.value as ElectricalRule['severity'],
            })
          }
          className={inputStyle}
        >
          <option value="BLOCK_ERROR">
            BLOCK_ERROR — Block Action
          </option>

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

export function ElectricalRuleConfigurator({
  accessToken,
}: Props) {
  const [rules, setRules] = useState<ElectricalRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const timeout = window.setTimeout(
      () => controller.abort(),
      10000
    );

    async function load() {
      setLoading(true);
      setError('');
      setRules([]);

      try {
        const data = await request(
          '/api/v1/rules',
          accessToken,
          {
            signal: controller.signal,
          }
        );

        if (
          !Array.isArray(data) ||
          !data.every(isElectricalRule)
        ) {
          throw new Error(
            'The server returned invalid rule data.'
          );
        }

        if (active) setRules(data);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load rules.'
          );
        }
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    }

    void load();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [accessToken, attempt]);

  function updateSavedRule(updated: ElectricalRule) {
    setRules((previous) =>
      previous.map((rule) =>
        rule.id === updated.id ? updated : rule
      )
    );
  }

  const activeRules = rules.filter(
    (rule) => rule.is_active
  ).length;

  const blockingRules = rules.filter(
    (rule) => rule.severity === 'BLOCK_ERROR'
  ).length;

  return (
    <section
      aria-labelledby="rules-heading"
      className="space-y-5"
    >
      {/* Heading */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3
            id="rules-heading"
            className="text-lg font-bold text-[#17243C]"
          >
            Electrical Validation Rules
          </h3>

          <p className="mt-1 text-sm text-[#8492A8]">
            Configure thresholds, severity and enabled status.
            Save each rule separately.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setAttempt((value) => value + 1)
          }
          disabled={loading}
          className={buttonStyle}
        >
          <RefreshCw className="h-4 w-4" />
          Refresh Rules
        </button>
      </div>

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

          <p className="mt-1 text-xs text-[#8492A8]">
            Currently enabled
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Blocking Rules
            </span>

            <ShieldCheck className="h-5 w-5 text-[#1155CC]" />
          </div>

          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : blockingRules}
          </p>

          <p className="mt-1 text-xs text-[#8492A8]">
            Block-error severity
          </p>
        </div>
      </div>

      {/* Configuration notice */}
      <div className="rounded-xl border border-[#D9E5FA] bg-[#F0F5FF] p-4 text-xs leading-6 text-[#52647F]">
        <p className="font-semibold text-[#1155CC]">
          Configuration Information
        </p>

        <p className="mt-1">
          Rule values are loaded from the GridX backend.
          Saved changes use the authenticated rules API.
          Slider ranges are configured for the current demo.
          Rule storage does not by itself confirm enforcement
          by the GIS validation engine.
          Save or cancel edits before leaving this section.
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
            onClick={() =>
              setAttempt((value) => value + 1)
            }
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
          {rules.map((rule) => (
            <RuleCard
              key={rule.id}
              rule={rule}
              accessToken={accessToken}
              onSaved={updateSavedRule}
            />
          ))}
        </div>
      )}
    </section>
  );
}
