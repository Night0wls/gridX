
import React from 'react';
import {
  Map,
  Activity,
  Layers,
  Compass,
  Sliders,
  Zap,
} from 'lucide-react';
import type { UserRole } from '../../types';

export type ActiveTab =
  | 'gis'
  | 'analytics'
  | 'planning'
  | 'survey'
  | 'admin';

interface NavigationProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  isDraftMode: boolean;
  role: UserRole;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onTabChange,
  isDraftMode,
  role,
}) => {
  const tabs = [
    {
      id: 'gis' as ActiveTab,
      label: 'Live GIS Dashboard',
      icon: Map,
      description: 'Live Map',
    },
    {
      id: 'analytics' as ActiveTab,
      label: 'Impact Analysis',
      icon: Activity,
      description: 'Outage & Thermal Analytics',
    },
    {
      id: 'planning' as ActiveTab,
      label: 'Planning Mode',
      icon: Layers,
      description: isDraftMode ? 'Staging Active' : 'Planning Sandbox',
    },
    {
      id: 'survey' as ActiveTab,
      label: 'Field Survey & Sync',
      icon: Compass,
      description: 'Survey Operations',
    },
    {
      id: 'admin' as ActiveTab,
      label: 'Super Admin Panel',
      icon: Sliders,
      description: 'System Administration',
    },
  ];

  // Preserve the existing Super Admin access restriction.
  const visibleTabs = tabs.filter(
    (tab) => tab.id !== 'admin' || role === 'SUPER_ADMIN'
  );

  return (
    <nav
      aria-label="Main navigation"
      className="
        flex w-full flex-col
        border-b border-[#E4EAF3]
        bg-white
        px-4 py-5
        lg:h-full lg:min-h-screen
        lg:w-[260px] lg:shrink-0
        lg:border-b-0 lg:border-r
        lg:px-4 lg:py-7 lg:sticky lg:top-0 lg:h-screen lg:self-start
      "
    >
      {/* GridX branding */}
      <div className="mb-7 flex items-center gap-3 px-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1155CC] text-white">
          <Zap size={24} strokeWidth={2.5} />
        </div>

        <div>
          <div className="text-[23px] font-extrabold tracking-tight">
            <span className="text-[#17243C]">Grid</span>
            <span className="text-[#1155CC]">X</span>
          </div>

          <p className="text-[10px] font-medium tracking-wide text-[#8492A8]">
            PLATFORM
          </p>
        </div>
      </div>

      {/* Section heading */}
      <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-[#94A3B8]">
        GridX Platform
      </p>

      {/* Navigation items */}
      <div className="flex flex-col gap-1.5">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`
                group flex w-full items-center gap-3
                rounded-xl px-3 py-3
                text-left transition-colors
                focus-visible:outline
                focus-visible:outline-2
                focus-visible:outline-offset-2
                focus-visible:outline-[#1155CC]
                ${
                  isActive
                    ? 'bg-[#EAF1FF] text-[#1155CC]'
                    : 'text-[#64748B] hover:bg-[#F4F7FC] hover:text-[#1155CC]'
                }
              `}
            >
              <Icon
                aria-hidden="true"
                className="h-5 w-5 shrink-0"
                strokeWidth={isActive ? 2.4 : 1.9}
              />

              <div className="min-w-0 flex-1">
                <p
                  className={`text-[13px] font-semibold ${
                    isActive ? 'text-[#1155CC]' : 'text-[#34435A]'
                  }`}
                >
                  {tab.label}
                </p>

                <p className="mt-0.5 truncate text-[10px] text-[#94A3B8]">
                  {tab.description}
                </p>
              </div>

              {tab.id === 'planning' && isDraftMode && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[#2563EB]"
                  title="Staging mode active"
                  aria-label="Staging mode active"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Sidebar footer */}
      <div className="mt-auto hidden border-t border-[#E4EAF3] pt-5 lg:block">
        <div className="rounded-xl bg-[#F5F8FD] px-4 py-3">
          <p className="text-xs font-bold text-[#17243C]">
            GridX Platform
          </p>
          <p className="mt-1 text-[11px] text-[#8492A8]">
            Electrical Network Management
          </p>
        </div>

        <p className="mt-5 px-3 text-[10px] text-[#94A3B8]">
          © 2026 GridX
        </p>
      </div>
    </nav>
  );
};
