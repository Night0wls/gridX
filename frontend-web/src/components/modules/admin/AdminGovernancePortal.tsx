
import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  ChevronRight,
  Clock3,
  History,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  UserRoundCheck,
  X,
} from 'lucide-react';

import type { ElectricalRule, UserRole } from '../../../types';
import { UserDirectory } from './UserDirectory';
import { SystemHealthWidget } from './SystemHealthWidget';
import { ElectricalRuleConfigurator } from './ElectricalRuleConfigurator';
import { AuditLogViewer } from './AuditLogViewer';

interface AdminGovernancePortalProps {
  accessToken: string;
}

type AdminSection = 'overview' | 'users' | 'rules' | 'audit';
type Presence = 'ONLINE' | 'OFFLINE' | 'UNKNOWN';

interface UserAccount {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  last_login: string | null;
  presence: Presence;
  last_seen: string | null;
}

const roleLabels: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  AREA_ENGINEER: 'Area Engineer',
  FIELD_SURVEYOR: 'Field Surveyor',
};

function isUserAccount(value: unknown): value is UserAccount {
  if (typeof value !== 'object' || value === null) return false;

  const user = value as Record<string, unknown>;

  return (
    typeof user.id === 'string' &&
    typeof user.username === 'string' &&
    typeof user.email === 'string' &&
    (
      user.role === 'SUPER_ADMIN' ||
      user.role === 'AREA_ENGINEER' ||
      user.role === 'FIELD_SURVEYOR'
    ) &&
    typeof user.is_active === 'boolean' &&
    (
      user.last_login === null ||
      typeof user.last_login === 'string'
    ) &&
    (
      user.presence === 'ONLINE' ||
      user.presence === 'OFFLINE' ||
      user.presence === 'UNKNOWN'
    ) &&
    (
      user.last_seen === null ||
      typeof user.last_seen === 'string'
    )
  );
}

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

async function getApiError(response: Response): Promise<string> {
  if (response.status === 401) {
    return 'Your session has expired. Log out and sign in again.';
  }

  if (response.status === 403) {
    return 'You do not have permission to access this information.';
  }

  try {
    const data: unknown = await response.json();

    if (
      typeof data === 'object' &&
      data !== null &&
      'detail' in data &&
      typeof data.detail === 'string'
    ) {
      return data.detail;
    }
  } catch {
    // Use fallback.
  }

  return `Request failed (HTTP ${response.status}).`;
}

async function fetchData(
  path: string,
  accessToken: string,
  signal: AbortSignal
): Promise<unknown> {
  const response = await fetch(path, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal,
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(await getApiError(response));
  }

  return response.json();
}

function formatDate(value: string | null): string {
  if (!value) return 'Not available';

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? 'Not available'
    : date.toLocaleString();
}

function getInitials(username: string): string {
  return (
    username
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || 'GX'
  );
}

function PermissionMark({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span
      aria-label="Allowed"
      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#EAF8F0] text-[#18794E]"
    >
      <Check className="h-3.5 w-3.5" />
    </span>
  ) : (
    <span
      aria-label="Not available in this role"
      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F1F4F8] text-[#94A3B8]"
    >
      <X className="h-3.5 w-3.5" />
    </span>
  );
}

export const AdminGovernancePortal: React.FC<
  AdminGovernancePortalProps
> = ({ accessToken }) => {
  const [activeSection, setActiveSection] =
    useState<AdminSection>('overview');

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [rules, setRules] = useState<ElectricalRule[]>([]);

  const [usersLoading, setUsersLoading] = useState(true);
  const [rulesLoading, setRulesLoading] = useState(true);

  const [usersError, setUsersError] = useState('');
  const [rulesError, setRulesError] = useState('');

  const [refreshCount, setRefreshCount] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Load dashboard data from the existing authenticated APIs.
  useEffect(() => {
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
        fetchData(
          '/api/v1/auth/users',
          accessToken,
          controller.signal
        ),
        fetchData(
          '/api/v1/rules',
          accessToken,
          controller.signal
        ),
      ]);

      if (!active) return;

      const [userResult, ruleResult] = results;

      if (userResult.status === 'fulfilled') {
        const data = userResult.value;

        if (Array.isArray(data) && data.every(isUserAccount)) {
          setUsers(data);
        } else {
          setUsersError('The backend returned invalid user data.');
        }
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
  }, [accessToken, activeSection, refreshCount]);

  // Refresh the overview periodically for updated user presence.
  useEffect(() => {
    if (activeSection !== 'overview') return;

    const interval = window.setInterval(() => {
      setRefreshCount((value) => value + 1);
    }, 15000);

    return () => window.clearInterval(interval);
  }, [activeSection]);

  const activeUsers = users.filter(
    (user) => user.is_active
  ).length;

  const fieldSurveyors = users.filter(
    (user) => user.role === 'FIELD_SURVEYOR'
  ).length;

  const onlineUsers = users.filter(
    (user) => user.presence === 'ONLINE'
  ).length;

  const activeRules = rules.filter(
    (rule) => rule.is_active
  ).length;

  const blockingRules = rules.filter(
    (rule) =>
      rule.is_active && rule.severity === 'BLOCK_ERROR'
  ).length;

  const tabs = [
    {
      id: 'overview' as const,
      label: 'Overview',
      icon: Activity,
    },
    {
      id: 'users' as const,
      label: 'User Management',
      icon: Users,
    },
    {
      id: 'rules' as const,
      label: 'Validation Rules',
      icon: SlidersHorizontal,
    },
    {
      id: 'audit' as const,
      label: 'Audit Trail',
      icon: History,
    },
  ];

  const summaryCards = [
    {
      label: 'Active Users',
      value: usersLoading || usersError ? '—' : activeUsers,
      description: 'Enabled user accounts',
      icon: Users,
      available: !usersLoading && !usersError,
    },
    {
      label: 'Validation Rules',
      value: rulesLoading || rulesError ? '—' : rules.length,
      description: 'Configured rules',
      icon: SlidersHorizontal,
      available: !rulesLoading && !rulesError,
    },
    {
      label: 'Field Surveyors',
      value: usersLoading || usersError ? '—' : fieldSurveyors,
      description: 'Assigned surveyor roles',
      icon: UserRoundCheck,
      available: !usersLoading && !usersError,
    },
    {
      label: 'Online Users',
      value: usersLoading || usersError ? '—' : onlineUsers,
      description: 'Recent user heartbeats',
      icon: Activity,
      available: !usersLoading && !usersError,
    },
  ];

  return (
    <div className="min-h-full bg-[#F5F8FD] px-4 py-6 text-[#17243C] sm:px-6 lg:px-8 lg:py-8">

      {/* Page title */}
      <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[#8492A8]">
            <span>GridX Platform</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-[#1155CC]">
              Super Admin
            </span>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-[#17243C] sm:text-[28px]">
            Super Admin Dashboard
          </h2>

          <p className="mt-2 text-sm text-[#8492A8]">
            Monitor platform activity, manage users, and configure
            electrical network validation.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-[#D9E5FA] bg-white px-4 py-2.5 text-xs font-semibold text-[#1155CC]">
          <ShieldCheck className="h-4 w-4" />
          Administrator Workspace
        </div>
      </div>

      {/* Dashboard tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-[#E2EAF5] pb-4">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = activeSection === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              aria-current={selected ? 'page' : undefined}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1155CC] ${selected
                  ? 'bg-[#1155CC] text-white shadow-sm'
                  : 'border border-[#E2EAF5] bg-white text-[#64748B] hover:bg-[#EAF1FF] hover:text-[#1155CC]'
                }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}

        <span
          title="Audit Trail Explorer is planned"
          className="flex cursor-not-allowed items-center gap-2 rounded-xl border border-[#E2EAF5] bg-[#F0F3F8] px-4 py-2.5 text-xs text-[#94A3B8]"
        >
          <History className="h-4 w-4" />
          Audit Trail
          <span className="text-[10px]">(Planned)</span>
        </span>
      </div>

      {/* Full dashboard overview */}
      {activeSection === 'overview' && (
        <div className="space-y-6">

          {/* KPI cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {summaryCards.map((card) => {
              const Icon = card.icon;

              return (
                <div
                  key={card.label}
                  className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs font-semibold text-[#8492A8]">
                      {card.label}
                    </p>

                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#1155CC]">
                      <Icon className="h-5 w-5" />
                    </div>
                  </div>

                  <p className="mt-3 text-3xl font-bold text-[#17243C]">
                    {card.value}
                  </p>

                  <p className="mt-2 text-xs text-[#8492A8]">
                    {card.available
                      ? card.description
                      : 'Data unavailable or loading'}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Refresh and API errors */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#8492A8]">
              <Clock3 className="h-4 w-4" />
              <span>
                Overview refreshes every 15 seconds
                {lastUpdated
                  ? ` · Last checked ${lastUpdated.toLocaleTimeString()}`
                  : ''}
              </span>
            </div>

            <button
              type="button"
              onClick={() =>
                setRefreshCount((value) => value + 1)
              }
              disabled={usersLoading || rulesLoading}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DDE6F2] bg-white px-4 py-2.5 text-xs font-semibold text-[#52647F] transition hover:border-[#1155CC] hover:bg-[#EAF1FF] hover:text-[#1155CC] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh Overview
            </button>
          </div>

          {(usersError || rulesError) && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />

                <div>
                  {usersError && <p>Users: {usersError}</p>}
                  {rulesError && <p>Rules: {rulesError}</p>}
                </div>
              </div>
            </div>
          )}

          {/* User accounts preview and rules summary */}
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
            {/* User accounts preview */}
            <section className="overflow-hidden rounded-2xl border border-[#E2EAF5] bg-white shadow-sm xl:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAF0F7] px-5 py-5">
                <div>
                  <h3 className="text-base font-bold text-[#17243C]">
                    User Accounts
                  </h3>

                  <p className="mt-1 text-xs text-[#8492A8]">
                    Recent account and presence information.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveSection('users')}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#1155CC] hover:underline"
                >
                  View All
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {usersLoading ? (
                <p className="px-5 py-8 text-sm text-[#8492A8]">
                  Loading user accounts…
                </p>
              ) : usersError ? (
                <p className="px-5 py-8 text-sm text-[#8492A8]">
                  User accounts unavailable.
                </p>
              ) : users.length === 0 ? (
                <p className="px-5 py-8 text-sm text-[#8492A8]">
                  No user accounts found.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead className="bg-[#F8FAFD] text-[#8492A8]">
                      <tr>
                        <th className="px-5 py-3 font-semibold">
                          User
                        </th>
                        <th className="px-5 py-3 font-semibold">
                          Role
                        </th>
                        <th className="px-5 py-3 font-semibold">
                          Account
                        </th>
                        <th className="px-5 py-3 font-semibold">
                          Presence
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[#EAF0F7]">
                      {users.slice(0, 5).map((user) => (
                        <tr key={user.id}>
                          <td className="px-5 py-4">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EAF1FF] text-xs font-bold text-[#1155CC]">
                                {getInitials(user.username)}
                              </div>

                              <div>
                                <p className="font-semibold text-[#17243C]">
                                  {user.username}
                                </p>
                                <p className="mt-1 text-[11px] text-[#8492A8]">
                                  {user.email}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="px-5 py-4">
                            <span className="whitespace-nowrap rounded-full bg-[#EAF1FF] px-2.5 py-1.5 font-semibold text-[#1155CC]">
                              {roleLabels[user.role]}
                            </span>
                          </td>

                          <td className="px-5 py-4">
                            <span
                              className={`rounded-full px-2.5 py-1.5 font-semibold ${user.is_active
                                  ? 'bg-[#EAF8F0] text-[#18794E]'
                                  : 'bg-[#F1F4F8] text-[#64748B]'
                                }`}
                            >
                              {user.is_active
                                ? 'Active'
                                : 'Inactive'}
                            </span>
                          </td>

                          <td className="px-5 py-4">
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold ${user.presence === 'ONLINE'
                                  ? 'text-[#18794E]'
                                  : user.presence === 'OFFLINE'
                                    ? 'text-[#64748B]'
                                    : 'text-[#A66A13]'
                                }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${user.presence === 'ONLINE'
                                    ? 'bg-[#22A06B]'
                                    : user.presence === 'OFFLINE'
                                      ? 'bg-[#94A3B8]'
                                      : 'bg-[#E4A23C]'
                                  }`}
                              />
                              {user.presence === 'ONLINE'
                                ? 'Online'
                                : user.presence === 'OFFLINE'
                                  ? 'Offline'
                                  : 'Unknown'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="border-t border-[#EAF0F7] px-5 py-3 text-xs text-[#8492A8]">
                {usersError
                  ? 'Unable to display account totals'
                  : usersLoading
                    ? 'Loading accounts…'
                    : `Showing ${Math.min(users.length, 5)} of ${users.length} accounts`}
              </div>
            </section>

            {/* Rules summary */}
            <section className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#17243C]">
                    Validation Rules
                  </h3>

                  <p className="mt-1 text-xs text-[#8492A8]">
                    Current backend configuration
                  </p>
                </div>

                <SlidersHorizontal className="h-5 w-5 text-[#1155CC]" />
              </div>

              {rulesLoading || rulesError ? (
                <p className="mt-6 text-sm text-[#8492A8]">
                  {rulesLoading
                    ? 'Loading validation rules…'
                    : 'Rule information unavailable.'}
                </p>
              ) : (
                <>
                  <div className="mt-6 space-y-5">
                    <div>
                      <div className="mb-2 flex items-center justify-between text-xs">
                        <span className="text-[#64748B]">
                          Active Rules
                        </span>

                        <span className="font-bold text-[#17243C]">
                          {activeRules} / {rules.length}
                        </span>
                      </div>

                      <div className="h-2 overflow-hidden rounded-full bg-[#EAF1FF]">
                        <div
                          className="h-full rounded-full bg-[#1155CC]"
                          style={{
                            width: `${rules.length > 0
                                ? (activeRules / rules.length) * 100
                                : 0
                              }%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl bg-[#F8FAFD] p-4">
                      <span className="text-xs font-medium text-[#64748B]">
                        Blocking Rules
                      </span>

                      <span className="text-lg font-bold text-[#17243C]">
                        {blockingRules}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {rules.slice(0, 4).map((rule) => (
                        <div
                          key={rule.id}
                          className="flex items-center justify-between gap-3 border-b border-[#EAF0F7] pb-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#17243C]">
                              {rule.rule_name}
                            </p>

                            <p className="mt-1 text-[11px] text-[#8492A8]">
                              {rule.rule_code}
                            </p>
                          </div>

                          <span
                            className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${rule.is_active
                                ? 'bg-[#EAF8F0] text-[#18794E]'
                                : 'bg-[#F1F4F8] text-[#64748B]'
                              }`}
                          >
                            {rule.is_active
                              ? 'Enabled'
                              : 'Disabled'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveSection('rules')}
                    className="mt-5 flex items-center gap-1 text-xs font-bold text-[#1155CC] hover:underline"
                  >
                    Manage Rules
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
            </section>
          </div>

          {/* Role permissions matrix */}
          <section className="overflow-hidden rounded-2xl border border-[#E2EAF5] bg-white shadow-sm">
            <div className="border-b border-[#EAF0F7] px-5 py-5">
              <h3 className="text-base font-bold text-[#17243C]">
                Role Permissions Matrix
              </h3>

              <p className="mt-1 text-xs text-[#8492A8]">
                Current GridX role-based navigation and administrative
                access design. This is a reference matrix, not a
                live permissions API.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-xs">
                <thead className="bg-[#F8FAFD] text-[#64748B]">
                  <tr>
                    <th className="px-5 py-4 font-semibold">
                      Workspace / Action
                    </th>
                    <th className="px-5 py-4 text-center font-semibold">
                      Super Admin
                    </th>
                    <th className="px-5 py-4 text-center font-semibold">
                      Area Engineer
                    </th>
                    <th className="px-5 py-4 text-center font-semibold">
                      Field Surveyor
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-[#EAF0F7]">
                  {[
                    {
                      name: 'View GIS Workspace',
                      permissions: [true, true, true],
                    },
                    {
                      name: 'View Analytics Workspace',
                      permissions: [true, true, true],
                    },
                    {
                      name: 'View Planning Workspace',
                      permissions: [true, true, true],
                    },
                    {
                      name: 'View Field Survey Workspace',
                      permissions: [true, true, true],
                    },
                    {
                      name: 'Open Super Admin Panel',
                      permissions: [true, false, false],
                    },
                    {
                      name: 'Manage User Roles',
                      permissions: [true, false, false],
                    },
                    {
                      name: 'Update Electrical Rules',
                      permissions: [true, false, false],
                    },
                  ].map((row) => (
                    <tr key={row.name}>
                      <td className="px-5 py-4 font-medium text-[#17243C]">
                        {row.name}
                      </td>

                      {row.permissions.map((allowed, index) => (
                        <td
                          key={`${row.name}-${index}`}
                          className="px-5 py-4 text-center"
                        >
                          <PermissionMark allowed={allowed} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* System health */}
          <section>
            <div className="mb-4">
              <h3 className="text-lg font-bold text-[#17243C]">
                System Monitoring
              </h3>

              <p className="mt-1 text-xs text-[#8492A8]">
                Backend and environment status.
              </p>
            </div>

            <SystemHealthWidget />
          </section>
        </div>
      )}

      {/* Existing user management */}
      {activeSection === 'users' && (
        <section>
          <div className="mb-5">
            <h3 className="text-lg font-bold text-[#17243C]">
              User Accounts & Permissions
            </h3>

            <p className="mt-1 text-sm text-[#8492A8]">
              Manage user accounts and assigned roles.
            </p>
          </div>

          <UserDirectory accessToken={accessToken} />
        </section>
      )}

      {/* Existing rule configurator */}
      {activeSection === 'rules' && (
        <section>
          <ElectricalRuleConfigurator accessToken={accessToken} />
        </section>
      )}

      {/* Immutable Audit Trail */}
      {activeSection === 'audit' && (
        <section>
          <AuditLogViewer accessToken={accessToken} />
        </section>
      )}

      {/* Footer */}
      <footer className="mt-10 border-t border-[#E2EAF5] pt-5 text-xs text-[#94A3B8]">
        GridX — Electrical Network Management Platform
      </footer>
    </div>
  );
};

export default AdminGovernancePortal;
