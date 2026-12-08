import React from 'react';
import './TopNavbar.css';

export interface TopNavBarProp {
  title: string;
  subtitle?: React.ReactNode;
  searchPlaceholder?: string;
  searchQuery: string;
  onSearchChange?: (value: string) => void;
  onClearSearch?: () => void;
  onFilterToggle?: () => void;
  hasUnreadNotifications?: boolean;
  activeFilterCount?: number;
  onLocateMe?: () => void;
  onToggleFilters?: () => void;
  onNotificationsClick?: () => void;
  isSidebarCollapsed?: boolean;
  collapsedLeftOffset?: string;
}

export const TopHeaderBar: React.FC<TopNavBarProp> = ({
  title,
  subtitle,
  searchQuery,
  searchPlaceholder = 'Search place, asset ID, feeder or GPS coordinates',
  onSearchChange,
  onClearSearch,
  onFilterToggle,
  hasUnreadNotifications = true,
  activeFilterCount = 0,
  onLocateMe,
  onToggleFilters,
  onNotificationsClick,
  isSidebarCollapsed = false,
  collapsedLeftOffset = '0px',
}) => {
  const handleClear = () => {
    if (onClearSearch) {
      onClearSearch();
    } else {
      onSearchChange?.('');
    }
  };

  const handleFilterClick = () => {
    if (onToggleFilters) {
      onToggleFilters();
    } else {
      onFilterToggle?.();
    }
  };

  return (
    <header
      className={`gx-topbar ${isSidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}
      style={
        isSidebarCollapsed
          ? { left: collapsedLeftOffset, paddingLeft: '116px' }
          : undefined
      }
      aria-label="GridX Top Header Bar"
    >
      <div className="gx-topbar-left">
        <div className="gx-topbar-title-stack">
          <h1 className="gx-topbar-title">{title}</h1>
          {subtitle && <div className="gx-topbar-subtitle">{subtitle}</div>}
        </div>
      </div>

      <div className="gx-topbar-right">
        <div className="gx-search-wrap">
          <span className="gx-search-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="15" height="15" fill="none">
              <circle
                cx="9"
                cy="9"
                r="6"
                stroke="#64748B"
                strokeWidth="1.7"
              />
              <path
                d="M13.5 13.5L17 17"
                stroke="#64748B"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </span>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder={searchPlaceholder}
            className="gx-search-input gx-mono"
            aria-label={searchPlaceholder}
          />

          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="gx-search-clear-btn"
              aria-label="Clear search query"
            >
              ×
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onLocateMe?.()}
          className="gx-header-action-btn"
        >
          <span className="gx-btn-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none">
              <circle
                cx="10"
                cy="10"
                r="6.5"
                stroke="#0F172A"
                strokeWidth="1.6"
              />
              <circle cx="10" cy="10" r="2" fill="#0B57D0" />
            </svg>
          </span>
          <span>Locate me</span>
        </button>

        <button
          type="button"
          onClick={handleFilterClick}
          className="gx-header-action-btn"
        >
          <span className="gx-btn-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none">
              <path
                d="M3 5H17M6 10H14M8.5 15H11.5"
                stroke="#0F172A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span className="gx-filter-badge gx-mono">{activeFilterCount}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNotificationsClick?.()}
          className="gx-notif-btn"
          aria-label="Notifications"
        >
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none">
            <path
              d="M10 3C7.5 3 5.8 4.8 5.8 7.3V10.8L4.3 13V13.8H15.7V13L14.2 10.8V7.3C14.2 4.8 12.5 3 10 3Z"
              stroke="#0F172A"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M8.3 14.5C8.5 15.6 9.2 16.2 10 16.2C10.8 16.2 11.5 15.6 11.7 14.5"
              stroke="#0F172A"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          {hasUnreadNotifications && (
            <span className="gx-notif-dot" aria-hidden="true" />
          )}
        </button>
      </div>
    </header>
  );
};