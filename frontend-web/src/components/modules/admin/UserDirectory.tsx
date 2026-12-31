import { DirectorySummary } from './DirectorySummary';
import { ADMIN_REQUEST_MS } from './operationalAreas';
import { EditUserDialog } from './EditUserDialog';
import { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { UserRole } from '../../../types';
import type { UserResponse as UserAccount } from '../../auth/userResponse';
import { isDenied } from '../../auth/sessionValidation';
import { getUsers, adminError } from './adminUsersApi';
import { CreateUserDialog } from './CreateUserDialog';
import { CreateUserAndAreaModal } from './CreateUserAndAreaModal';
import { UserDirectoryTable, buttonStyle, inputStyle } from './UserDirectoryTable';

interface UserDirectoryProps {
  accessToken: string;
  currentUserId: string;
  onDenied: () => void;
}
const PRESENCE_TIMEOUT_MS = 8_000;
const PRESENCE_POLL_MS = 15_000;
type RoleFilter = 'ALL' | UserRole;
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';
export function UserDirectory(props: UserDirectoryProps) {
  // A replacement session must not inherit form values or outstanding requests.
  return <DirectorySession key={props.accessToken} {...props} />;
}

function DirectorySession({ accessToken, currentUserId, onDenied }: UserDirectoryProps) {
  const [creating, setCreating] = useState(false);
  const [addingArea, setAddingArea] = useState(false);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [presenceError, setPresenceError] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);

  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const editing = users.find(user => user.id === editingUserId);

  // New: search and filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  // Suspend reads during edits and creation. Cleanup invalidates any outstanding poll.
  useEffect(() => {
    if (creating || addingArea || editingUserId) return;
    let active = true;
    let controller: AbortController | undefined;
    let interval: number | undefined;
    async function read(initial: boolean) {
      if (!active || controller) return;
      const request = new AbortController();
      controller = request;
      const timer = window.setTimeout(
        () => request.abort(),
        initial ? ADMIN_REQUEST_MS : PRESENCE_TIMEOUT_MS
      );
      try {
        const data = await getUsers(accessToken, request.signal);
        if (!active) return;
        setUsers(data);
        setPresenceError('');
        setError('');
      } catch (err) {
        if (!active) return;
        if (isDenied(err)) {
          onDenied();
          return;
        }
        if (initial)
          setError(
            request.signal.aborted
              ? 'The request timed out. Check that the backend is running.'
              : adminError(err)
          );
        else {
          setUsers(previous => previous.map(user => ({ ...user, presence: 'UNKNOWN' })));
          setPresenceError('Presence unavailable. ' + adminError(err));
        }
      } finally {
        window.clearTimeout(timer);
        controller = undefined;
        if (active && initial) setLoading(false);
      }
    }
    if (loading) void read(true);
    else interval = window.setInterval(() => void read(false), PRESENCE_POLL_MS);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(interval);
    };
  }, [accessToken, loading, refreshCount, editingUserId, creating, addingArea, onDenied]);

  function refresh() {
    setLoading(true);
    setSuccess('');
    setError('');
    setUsers([]);
    setRefreshCount(n => n + 1);
  }

  function startEditing(user: UserAccount) {
    setEditingUserId(user.id);
    setError('');
    setSuccess('');
  }

  // Working search and filters using loaded backend data.
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredUsers = users.filter(user => {
    const matchesSearch =
      normalizedQuery === '' ||
      user.username.toLowerCase().includes(normalizedQuery) ||
      user.email.toLowerCase().includes(normalizedQuery);

    const matchesRole = roleFilter === 'ALL' || user.role === roleFilter;

    const matchesStatus =
      statusFilter === 'ALL' ||
      (statusFilter === 'ACTIVE' && user.is_active) ||
      (statusFilter === 'INACTIVE' && !user.is_active);

    return matchesSearch && matchesRole && matchesStatus;
  });

  return (
    <section aria-labelledby="user-directory-heading" className="space-y-5">
      {creating && (
        <CreateUserDialog
          token={accessToken}
          onClose={() => setCreating(false)}
          onDenied={onDenied}
          onCreated={user => {
            setCreating(false);
            setUsers(previous =>
              [...previous.filter(item => item.id !== user.id), user].sort((a, b) =>
                a.username.localeCompare(b.username)
              )
            );
            setSuccess(user.username + ' was created.');
            setError('');
          }}
        />
      )}
      {editing && (
        <EditUserDialog
          user={editing}
          token={accessToken}
          currentUserId={currentUserId}
          key={editing.id}
          onClose={() => setEditingUserId(null)}
          onDenied={onDenied}
          onSaved={updated => {
            setUsers(previous =>
              previous.map(item => (item.id === updated.id ? updated : item))
            );
            setEditingUserId(null);
            setLoading(true);
            setSuccess(updated.username + ' was updated.');
          }}
        />
      )}
      {addingArea && (
        <CreateUserAndAreaModal
          accessToken={accessToken}
          isOpen={addingArea}
          onClose={() => setAddingArea(false)}
          onUserCreated={refresh}
          onDenied={onDenied}
        />
      )}
      <DirectorySummary users={users} loading={loading} />
      {/* Main user table */}
      <div className="overflow-hidden rounded-2xl border border-[#E2EAF5] bg-white shadow-sm">
        {/* Table heading */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EAF0F7] px-5 py-5">
          <div>
            <h3 id="user-directory-heading" className="text-lg font-bold text-[#17243C]">
              User Accounts
            </h3>

            <p className="mt-1 text-xs text-[#8492A8]">
              Manage platform users and role assignments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={buttonStyle}
              disabled={loading || !!editingUserId}
              onClick={() => setCreating(true)}
            >
              Create User
            </button>
            <button
              type="button"
              className={buttonStyle}
              disabled={loading || !!editingUserId}
              onClick={() => setAddingArea(true)}
            >
              Add Area
            </button>
            <button
              type="button"
              onClick={refresh}
              disabled={loading || editingUserId !== null}
              className={buttonStyle}
            >
              <RefreshCw className="h-4 w-4" />
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </div>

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
              onChange={event => setSearchQuery(event.target.value)}
              className={`${inputStyle} w-full pl-10`}
            />
          </div>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={event => setRoleFilter(event.target.value as RoleFilter)}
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
            onChange={event => setStatusFilter(event.target.value as StatusFilter)}
            className={inputStyle}
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>

        <p className="mx-5 mt-4 rounded-lg border border-[#F4D7A6] bg-[#FFF8EB] p-3 text-xs leading-5 text-[#9A6700]">
          You cannot edit your own account here.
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
          <p className="px-5 py-10 text-center text-sm text-[#8492A8]">Loading users…</p>
        ) : users.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-[#8492A8]">
            {error ? 'User directory unavailable.' : 'No users found.'}
          </p>
        ) : filteredUsers.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-[#8492A8]">
            No users match your search or filters.
          </p>
        ) : (
          <UserDirectoryTable
            {...{
              filteredUsers,
              currentUserId,
              editingUserId,
              startEditing,
            }}
          />
        )}

        {/* Table footer */}
        <div className="border-t border-[#EAF0F7] px-5 py-4 text-xs text-[#8492A8]">
          {loading
            ? 'Loading account records…'
            : `Showing ${filteredUsers.length} of ${users.length} users`}
        </div>
      </div>

      <p className="text-xs leading-5 text-[#8492A8]">
        Presence refreshes every 15 seconds. Online means the application contacted the
        backend within the last 90 seconds. Unknown means no heartbeat has been recorded
        or the latest check failed. An active account does not necessarily mean the user
        is online.
      </p>
    </section>
  );
}

export default UserDirectory;
