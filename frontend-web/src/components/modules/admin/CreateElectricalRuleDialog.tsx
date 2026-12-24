import { useEffect, useRef, type FormEvent } from 'react';
import {
  createRule,
  type RuleResponse,
} from '../../../services/electricalRuleService';
import { useRuleSubmission } from './useRuleSubmission';

interface Props {
  accessToken: string;
  onDenied: () => void;
  onCreated: (rule: RuleResponse) => void;
  onClose: () => void;
}
const field = 'mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2';
export function CreateElectricalRuleDialog({
  accessToken,
  onCreated,
  onDenied,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { saving, error, submit } = useRuleSubmission(onDenied);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? '').trim();
    const body = {
      rule_code: read('rule_code'),
      parameter_key: read('parameter_key'),
      rule_name: read('rule_name'),
      description: read('description'),
      unit: read('unit'),
      threshold_value:
        read('threshold_value') === '' ? NaN : Number(read('threshold_value')),
      severity: read('severity') as RuleResponse['severity'],
      is_active: form.has('is_active'),
    };
    void submit(signal => createRule(accessToken, body, signal), onCreated);
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="create-rule"
      aria-describedby="rule-enforcement"
      onCancel={event => {
        event.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto w-full max-w-lg rounded-2xl p-6 text-sm text-slate-800 shadow-xl backdrop:bg-slate-900/40"
    >
      <h2 id="create-rule" className="text-lg font-bold">
        Create Electrical Rule
      </h2>
      <p id="rule-enforcement" className="my-3 text-xs text-slate-600">
        Saving a new parameter adds it to the catalog. Engineering checks apply
        it only when a service reads that parameter.
      </p>
      <form onSubmit={create} aria-busy={saving}>
        <fieldset disabled={saving} className="grid gap-3">
          <label>
            Rule code (immutable)
            <input
              className={field}
              name="rule_code"
              placeholder="R-EXAMPLE"
              required
              maxLength={30}
            />
          </label>
          <label>
            Rule name
            <input
              className={field}
              name="rule_name"
              required
              maxLength={100}
            />
          </label>
          <label>
            Parameter key (immutable)
            <input
              className={field}
              name="parameter_key"
              required
              maxLength={50}
            />
          </label>
          <label>
            Description
            <textarea className={field} name="description" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              Threshold
              <input
                className={field}
                name="threshold_value"
                type="number"
                required
                min="0"
                step="any"
              />
            </label>
            <label>
              Unit (immutable)
              <input className={field} name="unit" maxLength={30} />
            </label>
          </div>
          <label>
            Severity
            <select className={field} name="severity">
              <option value="BLOCK_ERROR">Block Error</option>
              <option value="WARNING_NOTICE">Warning Notice</option>
            </select>
          </label>
          <label>
            <input type="checkbox" name="is_active" defaultChecked /> Enabled
          </label>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1155CC] px-4 py-2 font-semibold text-white"
            >
              {saving ? 'Creating…' : 'Create Rule'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
