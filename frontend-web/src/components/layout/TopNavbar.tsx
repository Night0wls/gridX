import React, { useEffect, useMemo, useRef, useState } from 'react';
import './TopNavbar.css';
import {
  DEFAULT_GLOBAL_FILTERS,
  FiltersPopover,
  type GlobalFiltersState,
  NotificationsPopover,
  parseGpsCoordinates,
  SearchDropdown,
  type TopbarNotification,
  type TopbarSearchResult,
} from './TopbarPopovers';

export interface TopNavBarProp {
  title: string;
  subtitle?: React.ReactNode;
  searchPlaceholder?: string;
  searchQuery: string;
  onSearchChange?: (value: string) => void;
  onClearSearch?: () => void;
  searchResults?: TopbarSearchResult[];
  onSelectSearchResult?: (result: TopbarSearchResult) => void;
  onSearchCoordinates?: (coords: [number, number]) => void;
  onFilterToggle?: () => void;
  hasUnreadNotifications?: boolean;
  activeFilterCount?: number;
  filters?: GlobalFiltersState;
  onChangeFilters?: (next: GlobalFiltersState) => void;
  onResetFilters?: () => void;
  onLocateMe?: () => void;
  isLocating?: boolean;
  locateFeedback?: string | null;
  onToggleFilters?: () => void;
  onNotificationsClick?: () => void;
  notifications?: TopbarNotification[];
  unreadNotificationIds?: Set<string>;
  notificationsLoading?: boolean;
  onRefreshNotifications?: () => void;
  onMarkAllNotificationsRead?: () => void;
  onSelectNotification?: (item: TopbarNotification) => void;
  isSidebarCollapsed?: boolean;
  collapsedLeftOffset?: string;
}

export const TopHeaderBar: React.FC<TopNavBarProp> = ({
  title,
  subtitle,
  searchQuery,
  searchPlaceholder = 'Search asset ID, feeder, or GPS...',
  onSearchChange,
  onClearSearch,
  searchResults = [],
  onSelectSearchResult,
  onSearchCoordinates,
  onFilterToggle,
  hasUnreadNotifications = false,
  activeFilterCount = 0,
  filters = DEFAULT_GLOBAL_FILTERS,
  onChangeFilters,
  onResetFilters,
  onLocateMe,
  isLocating = false,
  locateFeedback = null,
  onToggleFilters,
  onNotificationsClick,
  notifications = [],
  unreadNotificationIds = new Set<string>(),
  notificationsLoading = false,
  onRefreshNotifications,
  onMarkAllNotificationsRead,
  onSelectNotification,
  isSidebarCollapsed = false,
  collapsedLeftOffset = '164px',
}) => {
  const [openMenu, setOpenMenu] = useState<'filters' | 'notifications' | null>(
    null
  );
  const [searchFocused, setSearchFocused] = useState(false);
  const rightBarRef = useRef<HTMLDivElement>(null);

  const parsedCoords = useMemo(
    () => parseGpsCoordinates(searchQuery),
    [searchQuery]
  );

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (
        rightBarRef.current &&
        !rightBarRef.current.contains(event.target as Node)
      ) {
        setOpenMenu(null);
        setSearchFocused(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleClear = () => {
    if (onClearSearch) {
      onClearSearch();
    } else {
      onSearchChange?.('');
    }
  };

  const handleFilterClick = () => {
    setSearchFocused(false);
    setOpenMenu((prev) => (prev === 'filters' ? null : 'filters'));
    if (onToggleFilters) {
      onToggleFilters();
    } else {
      onFilterToggle?.();
    }
  };

  const handleNotificationsClick = () => {
    setSearchFocused(false);
    setOpenMenu((prev) => {
      const next = prev === 'notifications' ? null : 'notifications';
      if (next === 'notifications') {
        onRefreshNotifications?.();
      }
      return next;
    });
    onNotificationsClick?.();
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    if (parsedCoords) {
      event.preventDefault();
      onSearchCoordinates?.(parsedCoords);
      setSearchFocused(false);
      return;
    }
    if (searchResults.length > 0) {
      event.preventDefault();
      onSelectSearchResult?.(searchResults[0]);
      setSearchFocused(false);
    }
  };

  return (
    <header
      className={`gx-topbar ${isSidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}
      style={
        isSidebarCollapsed ? { left: collapsedLeftOffset } : undefined
      }
      aria-label="GridX Top Header Bar"
    >
      <div className="gx-topbar-left">
        <div className="gx-topbar-title-stack">
          <h1 className="gx-topbar-title">{title}</h1>
          {subtitle && <div className="gx-topbar-subtitle">{subtitle}</div>}
        </div>
      </div>

      <div className="gx-topbar-right" ref={rightBarRef}>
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
            onFocus={() => {
              setOpenMenu(null);
              setSearchFocused(true);
            }}
            onChange={(e) => {
              onSearchChange?.(e.target.value);
              setSearchFocused(true);
            }}
            onKeyDown={handleSearchKeyDown}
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

          {searchFocused && searchQuery.trim().length > 0 && (
            <SearchDropdown
              query={searchQuery}
              results={searchResults}
              parsedCoords={parsedCoords}
              onSelectResult={(result) => {
                onSelectSearchResult?.(result);
                setSearchFocused(false);
              }}
              onSelectCoordinates={(coords) => {
                onSearchCoordinates?.(coords);
                setSearchFocused(false);
              }}
            />
          )}
        </div>

        <div className="gx-topbar-control-wrap">
          <button
            type="button"
            onClick={() => onLocateMe?.()}
            disabled={isLocating}
            className={`gx-header-action-btn ${isLocating ? 'is-active' : ''}`}
          >
            <span className="gx-btn-icon" aria-hidden="true">
              <svg
                viewBox="0 0 20 20"
                width="14"
                height="14"
                fill="none"
                className={isLocating ? 'gx-spin' : ''}
              >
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
            <span>{isLocating ? 'Locating…' : 'Locate me'}</span>
          </button>

          {locateFeedback && (
            <div className="gx-locate-toast" role="status">
              {locateFeedback}
            </div>
          )}
        </div>

        <div className="gx-topbar-control-wrap">
          <button
            type="button"
            onClick={handleFilterClick}
            aria-expanded={openMenu === 'filters'}
            className={`gx-header-action-btn ${
              openMenu === 'filters' || activeFilterCount > 0 ? 'is-active' : ''
            }`}
          >
            <span className="gx-btn-icon" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="14" height="14" fill="none">
                <path
                  d="M3 5H17M6 10H14M8.5 15H11.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="gx-filter-badge gx-mono">
                {activeFilterCount}
              </span>
            )}
          </button>

          {openMenu === 'filters' && onChangeFilters && onResetFilters && (
            <FiltersPopover
              filters={filters}
              onChange={onChangeFilters}
              onReset={onResetFilters}
            />
          )}
        </div>

        <div className="gx-topbar-control-wrap">
          <button
            type="button"
            onClick={handleNotificationsClick}
            aria-expanded={openMenu === 'notifications'}
            className={`gx-notif-btn ${
              openMenu === 'notifications' ? 'is-active' : ''
            }`}
            aria-label="Notifications"
          >
            <svg viewBox="0 0 20 20" width="17" height="17" fill="none">
              <path
                d="M10 3C7.5 3 5.8 4.8 5.8 7.3V10.8L4.3 13V13.8H15.7V13L14.2 10.8V7.3C14.2 4.8 12.5 3 10 3Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M8.3 14.5C8.5 15.6 9.2 16.2 10 16.2C10.8 16.2 11.5 15.6 11.7 14.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            {hasUnreadNotifications && (
              <span className="gx-notif-dot" aria-hidden="true" />
            )}
          </button>

          {openMenu === 'notifications' && (
            <NotificationsPopover
              notifications={notifications}
              unreadIds={unreadNotificationIds}
              isLoading={notificationsLoading}
              onRefresh={() => onRefreshNotifications?.()}
              onMarkAllRead={() => onMarkAllNotificationsRead?.()}
              onSelect={(item) => {
                onSelectNotification?.(item);
                setOpenMenu(null);
              }}
            />
          )}
        </div>
      </div>
    </header>
  );
};
