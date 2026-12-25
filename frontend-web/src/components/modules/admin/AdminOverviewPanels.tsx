import { ChevronRight, SlidersHorizontal } from 'lucide-react';
import type { ElectricalRule } from '../../../types';
import type { UserResponse } from '../../auth/userResponse';
import { roleLabels } from './adminUsersApi';

function getInitials(username: string): string {
  return (
    username
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0].toUpperCase())
      .join('') || 'GX'
  );
}

interface Props {
  users: UserResponse[];
  usersError: string;
  usersLoading: boolean;
  rules: ElectricalRule[];
  rulesLoading: boolean;
  rulesError: string;
  setActiveSection: (section: 'users' | 'rules') => void;
}
export function AdminOverviewPanels({
  users,
  usersError,
  usersLoading,
  rules,
  rulesLoading,
  rulesError,
  setActiveSection,
}: Props) {
  const activeRules = rules.filter(rule => rule.is_active).length;

  const blockingRules = rules.filter(
    rule => rule.is_active && rule.severity === 'BLOCK_ERROR'
  ).length;
  return (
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
                  <th className="px-5 py-3 font-semibold">User</th>
                  <th className="px-5 py-3 font-semibold">Role</th>
                  <th className="px-5 py-3 font-semibold">Account</th>
                  <th className="px-5 py-3 font-semibold">Presence</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#EAF0F7]">
                {users.slice(0, 5).map(user => (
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
                        className={`rounded-full px-2.5 py-1.5 font-semibold ${
                          user.is_active
                            ? 'bg-[#EAF8F0] text-[#18794E]'
                            : 'bg-[#F1F4F8] text-[#64748B]'
                        }`}
                      >
                        {user.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          user.presence === 'ONLINE'
                            ? 'text-[#18794E]'
                            : user.presence === 'OFFLINE'
                              ? 'text-[#64748B]'
                              : 'text-[#A66A13]'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            user.presence === 'ONLINE'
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
                  <span className="text-[#64748B]">Active Rules</span>

                  <span className="font-bold text-[#17243C]">
                    {activeRules} / {rules.length}
                  </span>
                </div>

                <div className="h-2 overflow-hidden rounded-full bg-[#EAF1FF]">
                  <div
                    className="h-full rounded-full bg-[#1155CC]"
                    style={{
                      width: `${
                        rules.length > 0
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
                {rules.slice(0, 4).map(rule => (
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
                      className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${
                        rule.is_active
                          ? 'bg-[#EAF8F0] text-[#18794E]'
                          : 'bg-[#F1F4F8] text-[#64748B]'
                      }`}
                    >
                      {rule.is_active ? 'Enabled' : 'Disabled'}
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
  );
}
