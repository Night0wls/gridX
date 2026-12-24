
import React, { useEffect, useState } from 'react';
import {
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { UserRole } from '../../../types';
import { CreateUserAndAreaModal } from './CreateUserAndAreaModal';

interface UserDirectoryProps {
  accessToken: string;
}

type Presence = 'ONLINE' | 'OFFLINE' | 'UNKNOWN';
type RoleFilter = 'ALL' | UserRole;
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

interface UserAccount {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  assigned_area?: string | null;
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

const presenceLabels: Record<Presence, string> = {
  ONLINE: 'Online',
  OFFLINE: 'Offline',
  UNKNOWN: 'Unknown',
};

const presenceStyles: Record<Presence, string> = {
  ONLINE: 'bg-[#EAF8F0] text-[#18794E]',
  OFFLINE: 'bg-[#F1F4F8] text-[#64748B]',
  UNKNOWN: 'bg-[#FFF5E5] text-[#A66A13]',
};

const presenceDotStyles: Record<Presence, string> = {
  ONLINE: 'bg-[#22A06B]',
  OFFLINE: 'bg-[#94A3B8]',
  UNKNOWN: 'bg-[#E4A23C]',
};

const buttonStyle =
  'inline-flex items-center justify-center gap-2 rounded-lg ' +
  'border border-[#DDE6F2] bg-white px-3 py-2 text-xs ' +
  'font-semibold text-[#52647F] transition ' +
  'hover:border-[#1155CC] hover:bg-[#EAF1FF] ' +
  'hover:text-[#1155CC] ' +
  'focus-visible:outline focus-visible:outline-2 ' +
  'focus-visible:outline-[#1155CC] ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

const inputStyle =
  'rounded-lg border border-[#DDE6F2] bg-white px-3 py-2.5 ' +
  'text-sm text-[#17243C] outline-none ' +
  'focus:border-[#1155CC] focus:ring-2 focus:ring-[#1155CC]/10';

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

async function getErrorMessage(response: Response): Promise<string> {
  if (response.status === 401) {
    return 'Your session has expired or is invalid. Log out and sign in again.';
  }

  if (response.status === 403) {
    return 'You do not have permission to manage users.';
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
    // Use the fallback message below.
  }

  return `Request failed (${response.status}). Please try again.`;
}

function formatDate(value: string | null): string {
  if (!value) return 'Not available';

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? 'Not available'
    : date.toLocaleString();
}

export function UserDirectory({
  accessToken,
}: UserDirectoryProps) {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [presenceError, setPresenceError] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [editingUserId, setEditingUserId] =
    useState<string | null>(null);

  const [selectedRole, setSelectedRole] =
    useState<UserRole>('AREA_ENGINEER');

  const [saving, setSaving] = useState(false);

  // New: search and filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] =
    useState<RoleFilter>('ALL');
  const [statusFilter, setStatusFilter] =
    useState<StatusFilter>('ALL');

  // Load users from the existing backend API.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const timeout = window.setTimeout(() => {
      controller.abort();
    }, 10000);

    async function loadUsers() {
      setLoading(true);
      setError('');
      setSuccess('');
      setPresenceError('');
      setUsers([]);
      setEditingUserId(null);

      try {
        const response = await fetch('/api/v1/auth/users', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: controller.signal,
          cache: 'no-store',
        });

        if (!response.ok) {
          throw new Error(await getErrorMessage(response));
        }

        const data: unknown = await response.json();

        if (!Array.isArray(data) || !data.every(isUserAccount)) {
          throw new Error(
            'The server returned invalid user data. Check that auth.py includes presence and last_seen.'
          );
        }

        if (active) setUsers(data);
      } catch (err) {
        if (!active) return;

        setError(
          controller.signal.aborted
            ? 'The request timed out. Check that the backend is running.'
            : err instanceof Error
              ? err.message
              : 'Unable to load users.'
        );
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    }

    void loadUsers();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [accessToken, refreshCount]);

  // Preserve the existing 15-second presence polling.
  useEffect(() => {
    if (loading) return;

    let active = true;
    let inFlight = false;
    let controller: AbortController | null = null;

    async function refreshPresence() {
      if (!active || inFlight) return;

      inFlight = true;

      const requestController = new AbortController();
      controller = requestController;

      const timeout = window.setTimeout(() => {
        requestController.abort();
      }, 8000);

      try {
        const response = await fetch('/api/v1/auth/users', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: requestController.signal,
          cache: 'no-store',
        });

        if (!response.ok) {
          throw new Error(await getErrorMessage(response));
        }

        const data: unknown = await response.json();

        if (!Array.isArray(data) || !data.every(isUserAccount)) {
          throw new Error(
            'The server returned invalid presence data.'
          );
        }

        if (!active) return;

        const latestUsers = new Map(
          data.map((user) => [user.id, user])
        );

        setUsers((previous) =>
          previous.map((user) => {
            const latest = latestUsers.get(user.id);

            return {
              ...user,
              presence: latest?.presence ?? 'UNKNOWN',
              last_seen: latest
                ? latest.last_seen
                : user.last_seen,
            };
          })
        );

        setPresenceError('');
      } catch (err) {
        if (!active) return;

        setUsers((previous) =>
          previous.map((user) => ({
            ...user,
            presence: 'UNKNOWN' as Presence,
          }))
        );

        setPresenceError(
          requestController.signal.aborted
            ? 'Presence check timed out. Statuses are shown as Unknown.'
            : err instanceof Error
              ? `Presence unavailable: ${err.message}`
              : 'Presence unavailable. Statuses are shown as Unknown.'
        );
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;

        if (controller === requestController) {
          controller = null;
        }
      }
    }

    const interval = window.setInterval(() => {
      void refreshPresence();
    }, 15000);

    return () => {
      active = false;
      window.clearInterval(interval);
      controller?.abort();
    };
  }, [accessToken, loading, refreshCount]);

  function startEditing(user: UserAccount) {
    setEditingUserId(user.id);
    setSelectedRole(user.role);
    setError('');
    setSuccess('');
  }

  function cancelEditing() {
    setEditingUserId(null);
    setError('');
  }

  async function saveRole(user: UserAccount) {
    if (saving || selectedRole === user.role) return;

    setSaving(true);
    setError('');
    setSuccess('');

    try {
      const response = await fetch(
        `/api/v1/auth/users/${encodeURIComponent(user.id)}/role`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ role: selectedRole }),
          signal: AbortSignal.timeout(10000),
        }
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      const updatedUser: unknown = await response.json();

      if (
        !isUserAccount(updatedUser) ||
        updatedUser.id !== user.id
      ) {
        throw new Error(
          'The server returned unexpected data. Cancel editing and refresh the directory to check the saved role.'
        );
      }

      setUsers((previous) =>
        previous.map((item) =>
          item.id === updatedUser.id
            ? { ...item, role: updatedUser.role }
            : item
        )
      );

      setEditingUserId(null);

      setSuccess(
        `${updatedUser.username}'s role is now ${
          roleLabels[updatedUser.role]
        }.`
      );
    } catch (err) {
      const networkFailure =
        err instanceof TypeError ||
        (
          err instanceof Error &&
          (
            err.name === 'TimeoutError' ||
            err.name === 'AbortError'
          )
        );

      setError(
        networkFailure
          ? 'Could not confirm the save. Cancel editing and refresh the directory to check whether the role changed.'
          : err instanceof Error
            ? err.message
            : 'Unable to update the role.'
      );
    } finally {
      setSaving(false);
    }
  }

  // Working search and filters using loaded backend data.
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      normalizedQuery === '' ||
      user.username.toLowerCase().includes(normalizedQuery) ||
      user.email.toLowerCase().includes(normalizedQuery);

    const matchesRole =
      roleFilter === 'ALL' || user.role === roleFilter;

    const matchesStatus =
      statusFilter === 'ALL' ||
      (statusFilter === 'ACTIVE' && user.is_active) ||
      (statusFilter === 'INACTIVE' && !user.is_active);

    return matchesSearch && matchesRole && matchesStatus;
  });

  const activeCount = users.filter(
    (user) => user.is_active
  ).length;

  const surveyorCount = users.filter(
    (user) => user.role === 'FIELD_SURVEYOR'
  ).length;

  const onlineCount = users.filter(
    (user) => user.presence === 'ONLINE'
  ).length;

  return (
    <section
      aria-labelledby="user-directory-heading"
      className="space-y-5"
    >
      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Active Users
            </span>
            <Users className="h-5 w-5 text-[#1155CC]" />
          </div>
          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : activeCount}
          </p>
          <p className="mt-1 text-xs text-[#8492A8]">
            Enabled accounts
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Field Surveyors
            </span>
            <ShieldCheck className="h-5 w-5 text-[#1155CC]" />
          </div>
          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : surveyorCount}
          </p>
          <p className="mt-1 text-xs text-[#8492A8]">
            Assigned surveyor roles
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2EAF5] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#8492A8]">
              Online Users
            </span>
            <ActivityIcon />
          </div>
          <p className="mt-3 text-3xl font-bold text-[#17243C]">
            {loading ? '—' : onlineCount}
          </p>
          <p className="mt-1 text-xs text-[#8492A8]">
            Recent backend heartbeat
          </p>
        </div>
      </div>

      {/* Main user table */}
      <div className="overflow-hidden rounded-2xl border border-[#E2EAF5] bg-white shadow-sm">

        {/* Table heading */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EAF0F7] px-5 py-5">
          <div>
            <h3
              id="user-directory-heading"
              className="text-lg font-bold text-[#17243C]"
            >
              User Accounts
            </h3>

            <p className="mt-1 text-xs text-[#8492A8]">
              Manage platform users and role assignments.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B57D0] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0842A0]"
            >
              <UserPlus className="h-4 w-4" />
              Add User / Area
            </button>
            <button
              type="button"
              onClick={() =>
                setRefreshCount((count) => count + 1)
              }
              disabled={
                loading || saving || editingUserId !== null
              }
              className={buttonStyle}
            >
              <RefreshCw className="h-4 w-4" />
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </div>

        <CreateUserAndAreaModal
          accessToken={accessToken}
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onUserCreated={() => setRefreshCount((count) => count + 1)}
        />

        {/* Search and filters */}
        <div className="flex flex-wrap items-center gap-3 border-b border-[#EAF0F7] px-5 py-4">
          <div className="relative min-w-[210px] flex-1">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
            />
            <input
              type="search"
              aria-label="Search users"
              placeholder="Search by name or email..."
              value={searchQuery}
              onChange={(event) =>
                setSearchQuery(event.target.value)
              }
              className={`${inputStyle} w-full pl-10`}
            />
          </div>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(
                event.target.value as RoleFilter
              )
            }
            className={inputStyle}
          >
            <option value="ALL">All Roles</option>
            <option value="SUPER_ADMIN">Super Admin</option>
            <option value="AREA_ENGINEER">Area Engineer</option>
            <option value="FIELD_SURVEYOR">Field Surveyor</option>
          </select>

          <select
            aria-label="Filter by account status"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(
                event.target.value as StatusFilter
              )
            }
            className={inputStyle}
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>

        {/* Development mode notice */}
        <p className="mx-5 mt-4 rounded-lg border border-[#F4D7A6] bg-[#FFF8EB] p-3 text-xs leading-5 text-[#9A6700]">
          Development mode: role changes and presence data are stored
          in backend memory and reset when the backend restarts.
          Your own role cannot be changed through this endpoint.
        </p>

        {/* Feedback */}
        {error && (
          <div
            role="alert"
            className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="mx-5 mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700"
          >
            {success}
          </div>
        )}

        {presenceError && users.length > 0 && (
          <div
            role="status"
            className="mx-5 mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
          >
            {presenceError}
          </div>
        )}

        {/* User table */}
        {loading ? (
          <p className="px-5 py-10 text-center text-sm text-[#8492A8]">
            Loading users…
          </p>
        ) : users.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-[#8492A8]">
            {error
              ? 'User directory unavailable.'
              : 'No users found.'}
          </p>
        ) : filteredUsers.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-[#8492A8]">
            No users match your search or filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-[#F8FAFD] text-xs text-[#8492A8]">
                <tr>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    User
                  </th>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    Role
                  </th>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    Account
                  </th>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    Presence
                  </th>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    Last Login
                  </th>
                  <th scope="col" className="px-5 py-4 font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#EAF0F7]">
                {filteredUsers.map((user) => {
                  const isEditing =
                    editingUserId === user.id;

                  return (
                    <tr
                      key={user.id}
                      className="transition-colors hover:bg-[#F8FAFD]"
                    >
                      <td className="px-5 py-4">
                        <div className="font-semibold text-[#17243C]">
                          {user.username}
                        </div>

                        <div className="mt-1 text-xs text-[#8492A8]">
                          {user.email}
                        </div>

                        {user.assigned_area && (
                          <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-medium text-[#0B57D0]">
                            <MapPin className="h-3 w-3" />
                            {user.assigned_area}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        {isEditing ? (
                          <select
                            aria-label={`Role for ${user.username}`}
                            value={selectedRole}
                            onChange={(event) =>
                              setSelectedRole(
                                event.target.value as UserRole
                              )
                            }
                            disabled={saving}
                            className={inputStyle}
                          >
                            <option value="SUPER_ADMIN">
                              Super Admin
                            </option>
                            <option value="AREA_ENGINEER">
                              Area Engineer
                            </option>
                            <option value="FIELD_SURVEYOR">
                              Field Surveyor
                            </option>
                          </select>
                        ) : (
                          <span className="inline-flex whitespace-nowrap rounded-full bg-[#EAF1FF] px-3 py-1.5 text-xs font-semibold text-[#1155CC]">
                            {roleLabels[user.role]}
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex rounded-full px-3 py-1.5 text-xs font-semibold ${
                            user.is_active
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
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                            presenceStyles[user.presence]
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              presenceDotStyles[user.presence]
                            }`}
                          />
                          {presenceLabels[user.presence]}
                        </span>

                        <p className="mt-2 text-[10px] text-[#94A3B8]">
                          {user.last_seen
                            ? `Last contact: ${formatDate(
                                user.last_seen
                              )}`
                            : 'No heartbeat recorded'}
                        </p>
                      </td>

                      <td className="px-5 py-4 text-xs text-[#64748B]">
                        {formatDate(user.last_login)}
                      </td>

                      <td className="px-5 py-4">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void saveRole(user)
                              }
                              disabled={
                                saving ||
                                selectedRole === user.role
                              }
                              className="rounded-lg bg-[#1155CC] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#0D47B2] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {saving ? 'Saving…' : 'Save'}
                            </button>

                            <button
                              type="button"
                              onClick={cancelEditing}
                              disabled={saving}
                              className={buttonStyle}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              startEditing(user)
                            }
                            disabled={
                              saving ||
                              editingUserId !== null
                            }
                            className={buttonStyle}
                          >
                            Edit Role
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Table footer */}
        <div className="border-t border-[#EAF0F7] px-5 py-4 text-xs text-[#8492A8]">
          {loading
            ? 'Loading account records…'
            : `Showing ${filteredUsers.length} of ${users.length} users`}
        </div>
      </div>

      <p className="text-xs leading-5 text-[#8492A8]">
        Presence refreshes every 15 seconds. Online means the
        application contacted the backend within the last 90 seconds.
        Unknown means no heartbeat has been recorded or the latest
        check failed. An active account does not necessarily mean
        the user is online.
      </p>
    </section>
  );
}

// Small icon component for the Online Users summary card.
function ActivityIcon() {
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EAF1FF] text-[#1155CC]">
      <span className="h-2.5 w-2.5 rounded-full bg-[#1155CC]" />
    </span>
  );
}

export default UserDirectory;
