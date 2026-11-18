
import React from 'react';
import {
  Bell,
  LogOut,
  Radio,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { UserRole } from '../../types';

interface HeaderProps {
  currentUser: {
    username: string;
    role: UserRole;
  };
  onLogout: () => void;
  isBackendConnected: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  onLogout,
  isBackendConnected,
}) => {
  const roleLabel =
    currentUser.role === 'SUPER_ADMIN'
      ? 'Super Admin'
      : currentUser.role === 'AREA_ENGINEER'
        ? 'Area Engineer'
        : 'Field Surveyor';

  const pageTitle =
    currentUser.role === 'SUPER_ADMIN'
      ? 'Super Admin Panel'
      : currentUser.role === 'AREA_ENGINEER'
        ? 'GridX Workspace'
        : 'Field Survey Workspace';

  const initials = currentUser.username
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'GX';

  return (
    <header className="sticky top-0 z-40 border-b border-[#E4EAF3] bg-white">
      <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-4 px-5 py-3 lg:px-8">

        {/* Page title */}
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-bold text-[#17243C] sm:text-xl">
              {pageTitle}
            </h1>

            {currentUser.role === 'SUPER_ADMIN' && (
              <ShieldCheck
                aria-label="Super Admin"
                className="h-5 w-5 shrink-0 text-[#1155CC]"
              />
            )}
          </div>

          <p className="mt-1 text-xs text-[#8492A8]">
            {currentUser.role === 'SUPER_ADMIN'
              ? 'System administration and governance'
              : 'Electrical network management platform'}
          </p>
        </div>

        {/* Header actions */}
        <div className="flex flex-wrap items-center gap-3">

          {/* Backend connection status */}
          <div
            role="status"
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
              isBackendConnected
                ? 'border-[#C8E5D6] bg-[#F0FAF4] text-[#18794E]'
                : 'border-[#F4D7A6] bg-[#FFF8EB] text-[#9A6700]'
            }`}
          >
            <Radio className="h-4 w-4" />
            <span className="hidden sm:inline">
              {isBackendConnected
                ? 'Backend Connected'
                : 'Backend Unavailable'}
            </span>
            <span className="sm:hidden">
              {isBackendConnected ? 'Online' : 'Offline'}
            </span>
          </div>

          {/* Search preview — not an active search control */}
          <div
            aria-label="Search preview"
            className="hidden items-center gap-2 rounded-xl border border-[#E4EAF3] bg-[#F8FAFD] px-3 py-2.5 text-[#94A3B8] xl:flex"
          >
            <Search className="h-4 w-4" />
            <span className="w-28 text-xs">
              Search
            </span>
          </div>

          {/* Notification preview — no notification service yet */}
          <div
            aria-label="Notifications preview"
            className="hidden h-10 w-10 items-center justify-center rounded-xl border border-[#E4EAF3] text-[#64748B] sm:flex"
          >
            <Bell className="h-5 w-5" />
          </div>

          {/* User identity */}
          <div className="flex items-center gap-2 border-l border-[#E4EAF3] pl-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAF1FF] text-xs font-bold text-[#1155CC]">
              {initials}
            </div>

            <div className="hidden min-w-0 text-left md:block">
              <p className="max-w-32 truncate text-xs font-bold text-[#17243C]">
                {currentUser.username}
              </p>

              <p className="text-[11px] text-[#8492A8]">
                {roleLabel}
              </p>
            </div>
          </div>

          {/* Working logout button */}
          <button
            type="button"
            onClick={onLogout}
            aria-label="Log out"
            className="flex items-center gap-2 rounded-xl border border-[#E4EAF3] bg-white px-3 py-2.5 text-xs font-semibold text-[#52647F] transition hover:border-[#1155CC] hover:bg-[#EAF1FF] hover:text-[#1155CC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1155CC]"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">
              Log out
            </span>
          </button>

        </div>
      </div>
    </header>
  );
};
