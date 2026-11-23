import React from 'react';
import './Sidebar.css';

export type NavModuleId =
  | 'gis'
  | 'analytics'
  | 'planning'
  | 'reports'
  | 'admin';

export interface NavItemConfig {
  id: NavModuleId;
  label: string;
  badge: string;
}

export interface SidebarUserProfile {
  initials: string;
  name: string;
  roleLabel: string;
}

interface SidebarNavProps {
  activeModule: NavModuleId;
  onSelectModule: (moduleId: NavModuleId) => void;
  workspaceName?: string;
  workspaceSubtitle?: string;
  workspaceBadge?: string;
  items?: NavItemConfig[];
  user?: SidebarUserProfile;
  onMoreClick?: () => void;
}

const DEFAULT_NAV_ITEMS: NavItemConfig[] = [
  { id: 'gis', label: 'Live GIS Dashboard', badge: 'OP' },
  { id: 'analytics', label: 'Impact Analysis', badge: 'OP' },
  { id: 'planning', label: 'Planning Mode', badge: 'EN' },
  { id: 'reports', label: 'Maintenance Reports', badge: 'EN' },
  { id: 'admin', label: 'Super Admin Panel', badge: 'SA' },
];

const DEFAULT_USER: SidebarUserProfile = {
  initials: 'SA',
  name: 'Sasmi Abeywardhana.',
  roleLabel: 'Area Engineer',
};

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeModule,
  onSelectModule,
  workspaceName = 'GridX Platform',
  workspaceSubtitle = 'Area Engineer',
  workspaceBadge = 'AE',
  items = DEFAULT_NAV_ITEMS,
  user = DEFAULT_USER,
  onMoreClick,
}) => {
  return (
    <aside className="gx-sidebar" aria-label="GridX Primary Sidebar">
      <div className="gx-sidebar-header">
        <div className="gx-sidebar-brand">
          <span className="gx-sidebar-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
              <path
                d="M5 7L12 3L19 7V17L12 21L5 17V7Z"
                stroke="#0B57D0"
                strokeWidth="2.2"
              />
              <path
                d="M12 7L9.5 12.5H12.5L11.5 17L15 11.5H12L12 7Z"
                fill="#0B57D0"
              />
            </svg>
          </span>
          <span className="gx-sidebar-wordmark">Grid<span className='gx-sidebar-wordmarkX'>X</span></span>
         
        </div>

        <div className="gx-workspace-box">
          <span className="gx-workspace-avatar gx-mono">{workspaceBadge}</span>
          <div className="gx-workspace-text">
            <div className="gx-workspace-name">{workspaceName}</div>
            <div className="gx-workspace-sub">{workspaceSubtitle}</div>
          </div>
        </div>
      </div>

      <div className="gx-sidebar-section-label">OPERATIONS</div>

      <nav className="gx-sidebar-nav">
        {items.map((item) => {
          const isActive = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectModule(item.id)}
              className={`gx-nav-link ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="gx-nav-link-label">{item.label}</span>
              <span className="gx-nav-link-badge gx-mono">{item.badge}</span>
            </button>
          );
        })}
      </nav>

      <div className="gx-sidebar-footer">
        <div className="gx-user-profile">
          <span className="gx-user-badge gx-mono">{user.initials}</span>
          <div className="gx-user-details">
            <div className="gx-user-name">{user.name}</div>
            <div className="gx-user-role">{user.roleLabel}</div>
          </div>
        </div>

        {onMoreClick && (
          <button
            type="button"
            onClick={onMoreClick}
            className="gx-more-btn"
            aria-label="Account options"
          >
            •••
          </button>
        )}
      </div>
    </aside>
  );
};