import { MapPin } from 'lucide-react';
import type { UserResponse } from '../../auth/userResponse';
import type { UserRole } from '../../../types';
type Presence = UserResponse['presence'];
import { roleLabels } from './adminUsersApi';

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

export const buttonStyle =
  'inline-flex items-center justify-center gap-2 rounded-lg ' +
  'border border-[#DDE6F2] bg-white px-3 py-2 text-xs ' +
  'font-semibold text-[#52647F] transition ' +
  'hover:border-[#1155CC] hover:bg-[#EAF1FF] ' +
  'hover:text-[#1155CC] ' +
  'focus-visible:outline focus-visible:outline-2 ' +
  'focus-visible:outline-[#1155CC] ' +
  'disabled:cursor-not-allowed disabled:opacity-50';

export const inputStyle =
  'rounded-lg border border-[#DDE6F2] bg-white px-3 py-2.5 ' +
  'text-sm text-[#17243C] outline-none ' +
  'focus:border-[#1155CC] focus:ring-2 focus:ring-[#1155CC]/10';

function formatDate(value: string | null): string {
  if (!value) return 'Not available';

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

interface Props {
  filteredUsers: UserResponse[];
  currentUserId: string;
  editingUserId: string | null;
  saving: boolean;
  selectedRole: UserRole;
  setSelectedRole: (role: UserRole) => void;
  saveRole: (user: UserResponse) => void;
  startEditing: (user: UserResponse) => void;
  cancelEditing: () => void;
}

export function UserDirectoryTable({
  filteredUsers,
  currentUserId,
  editingUserId,
  saving,
  selectedRole,
  setSelectedRole,
  saveRole,
  startEditing,
  cancelEditing,
}: Props) {
  return (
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
          {filteredUsers.map(user => {
            const isEditing = editingUserId === user.id;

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
                      onChange={event =>
                        setSelectedRole(event.target.value as UserRole)
                      }
                      disabled={saving}
                      className={inputStyle}
                    >
                      <option value="SUPER_ADMIN">Super Admin</option>
                      <option value="AREA_ENGINEER">Area Engineer</option>
                      <option value="FIELD_SURVEYOR">Field Surveyor</option>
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
                    {user.is_active ? 'Active' : 'Inactive'}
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
                      ? `Last contact: ${formatDate(user.last_seen)}`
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
                        onClick={() => void saveRole(user)}
                        disabled={saving || selectedRole === user.role}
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
                      onClick={() => startEditing(user)}
                      title={
                        user.id === currentUserId
                          ? 'You cannot change your own role.'
                          : undefined
                      }
                      disabled={
                        user.id === currentUserId ||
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
  );
}
