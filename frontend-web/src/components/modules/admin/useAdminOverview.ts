import { useState, useEffect, useCallback } from 'react';
import type { ElectricalRule } from '../../../types';
import type { UserResponse as UserAccount } from '../../auth/userResponse';
import { sessionRequest, isDenied } from '../../auth/sessionValidation';
import { getUsers } from './adminUsersApi';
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
    (rule.severity === 'BLOCK_ERROR' || rule.severity === 'WARNING_NOTICE') &&
    typeof rule.is_active === 'boolean'
  );
}

export function useAdminOverview(accessToken: string, activeSection: string) {
  const [denied, setDenied] = useState(false);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [rules, setRules] = useState<ElectricalRule[]>([]);

  const [usersLoading, setUsersLoading] = useState(true);
  const [rulesLoading, setRulesLoading] = useState(true);

  const [usersError, setUsersError] = useState('');
  const [rulesError, setRulesError] = useState('');

  const [refreshCount, setRefreshCount] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const denyAccess = useCallback(() => {
    setUsers([]);
    setRules([]);
    setDenied(true);
  }, []);

  // Load dashboard data from the existing authenticated APIs.
  useEffect(() => {
    if (denied) return;
    if (activeSection !== 'overview') return;

    let active = true;
    const controller = new AbortController();

    const timeout = window.setTimeout(() => {
      controller.abort();
    }, 10000);

    async function loadOverview() {
      setUsersLoading(true);
      setRulesLoading(true);
      setUsersError('');
      setRulesError('');

      // Clear previous data so stale values are not shown as current.
      setUsers([]);
      setRules([]);
      setLastUpdated(null);

      const results = await Promise.allSettled([
        getUsers(accessToken, controller.signal),
        sessionRequest<unknown>(accessToken, '/rules', {
          signal: controller.signal,
        }),
      ]);

      if (!active) return;

      const [userResult, ruleResult] = results;

      if (
        results.some(
          result => result.status === 'rejected' && isDenied(result.reason)
        )
      ) {
        denyAccess();
        return;
      }
      if (userResult.status === 'fulfilled') {
        setUsers(userResult.value);
      } else {
        setUsersError(
          controller.signal.aborted
            ? 'User request timed out.'
            : userResult.reason instanceof Error
              ? userResult.reason.message
              : 'Unable to load users.'
        );
      }

      if (ruleResult.status === 'fulfilled') {
        const data = ruleResult.value;

        if (Array.isArray(data) && data.every(isElectricalRule)) {
          setRules(data);
        } else {
          setRulesError('The backend returned invalid rule data.');
        }
      } else {
        setRulesError(
          controller.signal.aborted
            ? 'Rule request timed out.'
            : ruleResult.reason instanceof Error
              ? ruleResult.reason.message
              : 'Unable to load rules.'
        );
      }

      setUsersLoading(false);
      setRulesLoading(false);
      setLastUpdated(new Date());
    }

    void loadOverview();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [accessToken, activeSection, refreshCount, denied, denyAccess]);

  // Refresh the overview periodically for updated user presence.
  useEffect(() => {
    if (denied) return;
    if (activeSection !== 'overview') return;

    const interval = window.setInterval(() => {
      setRefreshCount(value => value + 1);
    }, 15000);

    return () => window.clearInterval(interval);
  }, [activeSection, denied]);
  return {
    users,
    rules,
    usersLoading,
    rulesLoading,
    usersError,
    rulesError,
    denied,
    denyAccess,
    lastUpdated,
    setRefreshCount,
  };
}
