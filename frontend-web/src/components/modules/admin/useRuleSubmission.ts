import { useEffect, useState } from 'react';
import { isDenied } from '../../auth/sessionValidation';
import {
  ruleError,
  type RuleResponse,
} from '../../../services/electricalRuleService';

// Serialize a single card/dialog without preventing edits to other cards.
export function createRuleSubmission() {
  let active: AbortController | undefined;
  return {
    async run(
      send: (signal: AbortSignal) => Promise<RuleResponse>,
      success: (rule: RuleResponse) => void,
      failure: (error: unknown) => void,
      busy: (saving: boolean) => void
    ) {
      if (active) return;
      const request = new AbortController();
      active = request;
      busy(true);
      try {
        const rule = await send(request.signal);
        if (!request.signal.aborted) success(rule);
      } catch (error) {
        if (!request.signal.aborted) failure(error);
      } finally {
        if (active === request) {
          active = undefined;
          busy(false);
        }
      }
    },
    cancel() {
      active?.abort();
      active = undefined;
    },
  };
}

export function useRuleSubmission(onDenied: () => void) {
  const [submission] = useState(createRuleSubmission);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => submission.cancel, [submission]);
  function submit(
    send: (signal: AbortSignal) => Promise<RuleResponse>,
    success: (rule: RuleResponse) => void
  ) {
    setError('');
    return submission.run(
      send,
      success,
      err => {
        if (isDenied(err)) onDenied();
        else setError(ruleError(err));
      },
      setSaving
    );
  }
  return { submit, saving, error, clearError: () => setError('') };
}
