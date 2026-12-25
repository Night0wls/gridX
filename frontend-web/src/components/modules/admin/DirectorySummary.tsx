import { Users, ShieldCheck } from 'lucide-react';
import type { UserResponse } from '../../auth/userResponse';
export function DirectorySummary({
  users,
  loading,
}: {
  users: UserResponse[];
  loading: boolean;
}) {
  const activeCount = users.filter(user => user.is_active).length;

  const surveyorCount = users.filter(
    user => user.role === 'FIELD_SURVEYOR'
  ).length;

  const onlineCount = users.filter(user => user.presence === 'ONLINE').length;

  return (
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
        <p className="mt-1 text-xs text-[#8492A8]">Enabled accounts</p>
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
        <p className="mt-1 text-xs text-[#8492A8]">Assigned surveyor roles</p>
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
        <p className="mt-1 text-xs text-[#8492A8]">Recent backend heartbeat</p>
      </div>
    </div>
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
