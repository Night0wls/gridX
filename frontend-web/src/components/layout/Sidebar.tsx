import React, { useState } from 'react';
import {
  Map,
  Zap,
  VectorPolygon,
  Smartphone,
  FileChartColumnIncreasing,
  ShieldUser,
  PanelLeftClose,
  PanelLeftOpen,
  LucideIcon,
} from 'lucide-react';
import type { UserRole } from '../../types';
import './Sidebar.css';

export type NavModuleId =
  | 'gis'
  | 'analytics'
  | 'planning'
  | 'survey'
  | 'reports'
  | 'admin';

export interface NavItemConfig {
  id: NavModuleId;
  label: string;
  badge: string;
  icon: LucideIcon;
  allowedRoles?: UserRole[];
}

export interface SidebarUserProfile {
  initials: string;
  name: string;
  roleLabel: string;
}

interface SidebarNavProps {
  activeModule: NavModuleId;
  onSelectModule: (moduleId: NavModuleId) => void;
  isCollapsed?: boolean;
  defaultCollapsed?: boolean;
  onToggleCollapse?: (nextCollapsed: boolean) => void;
  workspaceName?: string;
  workspaceSubtitle?: string;
  workspaceBadge?: string;
  userRole?: UserRole;
  items?: NavItemConfig[];
  user?: SidebarUserProfile;
  onMoreClick?: () => void;
}

export const DEFAULT_NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'gis',
    label: 'Live GIS Dashboard',
    badge: 'OP',
    icon: Map,
    allowedRoles: ['SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR'],
  },
  {
    id: 'analytics',
    label: 'Impact Analysis',
    badge: 'OP',
    icon: Zap,
    allowedRoles: ['SUPER_ADMIN', 'AREA_ENGINEER'],
  },
  {
    id: 'planning',
    label: 'Planning Mode',
    badge: 'EN',
    icon: VectorPolygon,
    allowedRoles: ['SUPER_ADMIN', 'AREA_ENGINEER'],
  },
  {
    id: 'survey',
    label: 'Field Survey & Sync',
    badge: 'FS',
    icon: Smartphone,
    allowedRoles: ['SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR'],
  },
  {
    id: 'reports',
    label: 'Maintenance Reports',
    badge: 'EN',
    icon: FileChartColumnIncreasing,
    allowedRoles: ['SUPER_ADMIN', 'AREA_ENGINEER'],
  },
  {
    id: 'admin',
    label: 'Super Admin Panel',
    badge: 'SA',
    icon: ShieldUser,
    allowedRoles: ['SUPER_ADMIN'],
  },
];

const DEFAULT_USER: SidebarUserProfile = {
  initials: 'SA',
  name: 'Sasmi Abeywardhana.',
  roleLabel: 'Area Engineer',
};

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activeModule,
  onSelectModule,
  isCollapsed,
  defaultCollapsed = false,
  onToggleCollapse,
  workspaceName = 'GridX Platform',
  workspaceSubtitle = 'Area Engineer',
  workspaceBadge = 'AE',
  userRole,
  items = DEFAULT_NAV_ITEMS,
  user = DEFAULT_USER,
  onMoreClick,
}) => {
  const visibleItems = userRole
    ? items.filter(
        (item) => !item.allowedRoles || item.allowedRoles.includes(userRole)
      )
    : items;
  const [internalCollapsed, setInternalCollapsed] =
    useState<boolean>(defaultCollapsed);

  const collapsed = isCollapsed !== undefined ? isCollapsed : internalCollapsed;

  const updateCollapsed = (nextCollapsed: boolean) => {
    if (isCollapsed === undefined) {
      setInternalCollapsed(nextCollapsed);
    }
    onToggleCollapse?.(nextCollapsed);
  };

  const handleHideSidebar = () => {
    updateCollapsed(true);
  };

  const handleShowSidebar = () => {
    updateCollapsed(false);
  };

  return (
    <>
      <div
        className={`gx-sidebar-brand ${collapsed ? 'is-collapsed' : ''}`}
      >
        <button
          type="button"
          onClick={handleShowSidebar}
          className="gx-sidebar-logo-btn"
          aria-label="Show navigation sidebar"
          title={collapsed ? 'Show sidebar' : 'GridX'}
          style={{
            border: 'none',
            background: 'transparent',
            padding: 0,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <span className="gx-sidebar-logo" aria-hidden="true">
            <img
              src="/GridX — Logo@4x 1.svg"
              alt=""
              width={90}
              height={90}
              className="gx-sidebar-logo-img"
            />
          </span>
        </button>

        <button
          type="button"
          onClick={collapsed ? handleShowSidebar : handleHideSidebar}
          className="gx-menu-toggle-btn"
          aria-label={
            collapsed ? 'Show navigation sidebar' : 'Hide navigation sidebar'
          }
          aria-expanded={!collapsed}
          title={collapsed ? 'Show sidebar' : 'Hide sidebar'}
        >
          {collapsed ? (
            <PanelLeftOpen size={18} strokeWidth={2} />
          ) : (
            <PanelLeftClose size={18} strokeWidth={2} />
          )}
        </button>
      </div>

      {!collapsed && (
        <aside className="gx-sidebar" aria-label="GridX Primary Sidebar">
          <div className="gx-sidebar-header">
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
            {visibleItems.map((item) => {
              const isActive = activeModule === item.id;
              const IconComponent = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectModule(item.id)}
                  className={`gx-nav-link ${isActive ? 'is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="gx-nav-link-main">
                    <IconComponent
                      size={16}
                      strokeWidth={2}
                      className="gx-nav-link-icon"
                      aria-hidden="true"
                    />
                    <span className="gx-nav-link-label">{item.label}</span>
                  </span>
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
                onClick={() => onMoreClick()}
                className="gx-more-btn"
                aria-label="Account options"
              >
                •••
              </button>
            )}
          </div>
        </aside>
      )}
    </>
  );
};