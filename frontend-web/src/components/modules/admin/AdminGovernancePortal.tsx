import { useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Clock3,
  ChevronRight,
  History,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  UserRoundCheck,
} from 'lucide-react';
import { useAdminOverview } from './useAdminOverview';
import { AdminOverviewPanels } from './AdminOverviewPanels';
import { AdminPermissionMatrix } from './AdminPermissionMatrix';
import { UserDirectory } from './UserDirectory';
import { SystemHealthWidget } from './SystemHealthWidget';
import { ElectricalRuleConfigurator } from './ElectricalRuleConfigurator';

interface AdminGovernancePortalProps {
  accessToken: string;
  currentUserId: string;
}

type AdminSection = 'overview' | 'users' | 'rules';
export function AdminGovernancePortal({
  accessToken,
  currentUserId,
}: AdminGovernancePortalProps) {
  const pendingRules = useRef(false);
  const [activeSection, setActiveSection] = useState<AdminSection>('overview');

  const {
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
  } = useAdminOverview(accessToken, activeSection);
  if (denied)
    return (
      <p role="alert">
        Administrator access denied. Sign in again to refresh your permissions.
      </p>
    );

  const activeUsers = users.filter(user => user.is_active).length;

  const fieldSurveyors = users.filter(
    user => user.role === 'FIELD_SURVEYOR'
  ).length;

  const onlineUsers = users.filter(user => user.presence === 'ONLINE').length;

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
            <span className="text-[#1155CC]">Super Admin</span>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-[#17243C] sm:text-[28px]">
            Super Admin Dashboard
          </h2>

          <p className="mt-2 text-sm text-[#8492A8]">
            Monitor platform activity, manage users, and configure electrical
            network validation.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-[#D9E5FA] bg-white px-4 py-2.5 text-xs font-semibold text-[#1155CC]">
          <ShieldCheck className="h-4 w-4" />
          Administrator Workspace
        </div>
      </div>

      {/* Dashboard tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-[#E2EAF5] pb-4">
        {tabs.map(tab => {
          const Icon = tab.icon;
          const selected = activeSection === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (
                  selected ||
                  (pendingRules.current &&
                    !window.confirm(
                      'Leave this section and discard unsaved rule edits?'
                    ))
                )
                  return;
                pendingRules.current = false;
                setActiveSection(tab.id);
              }}
              aria-current={selected ? 'page' : undefined}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1155CC] ${
                selected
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
            {summaryCards.map(card => {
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
              onClick={() => setRefreshCount(value => value + 1)}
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

          <AdminOverviewPanels
            {...{
              users,
              usersError,
              usersLoading,
              rules,
              rulesLoading,
              rulesError,
              setActiveSection,
            }}
          />
          <AdminPermissionMatrix />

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

          <UserDirectory
            accessToken={accessToken}
            currentUserId={currentUserId}
            onDenied={denyAccess}
          />
        </section>
      )}

      {/* Existing rule configurator */}
      {activeSection === 'rules' && (
        <section>
          <ElectricalRuleConfigurator
            accessToken={accessToken}
            onDenied={denyAccess}
            pendingRef={pendingRules}
          />
        </section>
      )}

      {/* Footer */}
      <footer className="mt-10 border-t border-[#E2EAF5] pt-5 text-xs text-[#94A3B8]">
        GridX — Electrical Network Management Platform
      </footer>
    </div>
  );
}

export default AdminGovernancePortal;
