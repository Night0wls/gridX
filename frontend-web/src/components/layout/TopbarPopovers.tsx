import React from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  Compass,
  FileClock,
  MapPin,
  RefreshCw,
  RotateCcw,
  Zap,
} from 'lucide-react';
import type { NavModuleId } from './Sidebar';

export interface GlobalFiltersState {
  voltages: {
    '33kV': boolean;
    '11kV': boolean;
    '400V_LV': boolean;
  };
  onlyOverloadedTransformers: boolean;
  onlyOpenSwitches: boolean;
}

export const DEFAULT_GLOBAL_FILTERS: GlobalFiltersState = {
  voltages: {
    '33kV': true,
    '11kV': true,
    '400V_LV': true,
  },
  onlyOverloadedTransformers: false,
  onlyOpenSwitches: false,
};

export function countActiveGlobalFilters(filters: GlobalFiltersState): number {
  let count = 0;
  if (!filters.voltages['33kV']) count += 1;
  if (!filters.voltages['11kV']) count += 1;
  if (!filters.voltages['400V_LV']) count += 1;
  if (filters.onlyOverloadedTransformers) count += 1;
  if (filters.onlyOpenSwitches) count += 1;
  return count;
}

export interface TopbarSearchResult {
  id: string;
  code: string;
  name: string;
  type: string;
  coordinates?: [number, number];
}

export interface TopbarNotification {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  targetModule: NavModuleId;
  timestamp?: string;
}

/**
 * Parses "lat, lon" or "lon, lat" coordinate pairs into GeoJSON [lon, lat].
 * Auto-orders Sri Lanka coordinates (lat ~5.5..10.5, lon ~79.0..82.5).
 */
export function parseGpsCoordinates(query: string): [number, number] | null {
  const match = query
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;

  const first = Number(match[1]);
  const second = Number(match[2]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;

  // If first looks like longitude (e.g. 79.90) and second like latitude (e.g. 6.79)
  if (Math.abs(first) > 40 && Math.abs(second) <= 40) {
    if (first >= -180 && first <= 180 && second >= -90 && second <= 90) {
      return [first, second];
    }
    return null;
  }

  // Default: user typed "lat, lon"
  if (first >= -90 && first <= 90 && second >= -180 && second <= 180) {
    return [second, first];
  }
  return null;
}

interface SearchDropdownProps {
  query: string;
  results: TopbarSearchResult[];
  parsedCoords: [number, number] | null;
  onSelectResult: (result: TopbarSearchResult) => void;
  onSelectCoordinates: (coords: [number, number]) => void;
}

export const SearchDropdown: React.FC<SearchDropdownProps> = ({
  query,
  results,
  parsedCoords,
  onSelectResult,
  onSelectCoordinates,
}) => {
  if (!query.trim()) return null;

  return (
    <div className="gx-topbar-popover gx-search-popover" role="listbox">
      {parsedCoords && (
        <button
          type="button"
          className="gx-search-result-row is-coords"
          onClick={() => onSelectCoordinates(parsedCoords)}
        >
          <span className="gx-search-result-main">
            <Compass size={14} className="gx-text-brand" />
            <span>
              <strong>Fly to coordinates</strong>
              <span className="gx-search-result-sub gx-mono">
                {parsedCoords[1].toFixed(5)}°N, {parsedCoords[0].toFixed(5)}°E
              </span>
            </span>
          </span>
          <span className="gx-search-result-tag">GPS</span>
        </button>
      )}

      {results.length > 0 ? (
        results.map((item) => (
          <button
            key={`${item.type}-${item.id}`}
            type="button"
            className="gx-search-result-row"
            onClick={() => onSelectResult(item)}
          >
            <span className="gx-search-result-main">
              <MapPin size={14} className="gx-text-muted" />
              <span>
                <strong className="gx-mono">{item.code}</strong>
                {item.name !== item.code && (
                  <span className="gx-search-result-sub">{item.name}</span>
                )}
              </span>
            </span>
            <span className="gx-search-result-tag">{item.type}</span>
          </button>
        ))
      ) : !parsedCoords ? (
        <div className="gx-popover-empty">
          No matching assets for &ldquo;{query.trim()}&rdquo;
        </div>
      ) : null}
    </div>
  );
};

interface FiltersPopoverProps {
  filters: GlobalFiltersState;
  onChange: (next: GlobalFiltersState) => void;
  onReset: () => void;
}

const VOLTAGE_OPTIONS: Array<{
  key: keyof GlobalFiltersState['voltages'];
  label: string;
  dotColor: string;
}> = [
  { key: '33kV', label: '33kV Primary', dotColor: '#DC2626' },
  { key: '11kV', label: '11kV Feeder', dotColor: '#D97706' },
  { key: '400V_LV', label: '400V LV', dotColor: '#0D9488' },
];

export const FiltersPopover: React.FC<FiltersPopoverProps> = ({
  filters,
  onChange,
  onReset,
}) => {
  const activeCount = countActiveGlobalFilters(filters);

  const toggleVoltage = (key: keyof GlobalFiltersState['voltages']) => {
    onChange({
      ...filters,
      voltages: {
        ...filters.voltages,
        [key]: !filters.voltages[key],
      },
    });
  };

  return (
    <div
      className="gx-topbar-popover gx-filters-popover"
      role="dialog"
      aria-label="Map and asset filters"
    >
      <div className="gx-popover-header">
        <span className="gx-popover-title">Quick Filters</span>
        <button
          type="button"
          className="gx-popover-link-btn"
          onClick={onReset}
          disabled={activeCount === 0}
        >
          <RotateCcw size={12} />
          <span>Reset</span>
        </button>
      </div>

      <div className="gx-popover-section">
        <div className="gx-popover-section-label">VOLTAGE LEVELS</div>
        <div className="gx-filter-pill-row">
          {VOLTAGE_OPTIONS.map((v) => {
            const active = filters.voltages[v.key];
            return (
              <button
                key={v.key}
                type="button"
                className={`gx-filter-pill ${active ? 'is-selected' : ''}`}
                onClick={() => toggleVoltage(v.key)}
                aria-pressed={active}
              >
                <span
                  className="gx-filter-pill-dot"
                  style={{ backgroundColor: v.dotColor }}
                />
                <span>{v.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="gx-popover-section">
        <div className="gx-popover-section-label">OPERATIONAL STATUS</div>
        <label className="gx-filter-check-row">
          <input
            type="checkbox"
            checked={filters.onlyOverloadedTransformers}
            onChange={(e) =>
              onChange({
                ...filters,
                onlyOverloadedTransformers: e.target.checked,
              })
            }
          />
          <span>Overloaded / high-load transformers only</span>
        </label>
        <label className="gx-filter-check-row">
          <input
            type="checkbox"
            checked={filters.onlyOpenSwitches}
            onChange={(e) =>
              onChange({
                ...filters,
                onlyOpenSwitches: e.target.checked,
              })
            }
          />
          <span>Open switches only</span>
        </label>
      </div>
    </div>
  );
};

interface NotificationsPopoverProps {
  notifications: TopbarNotification[];
  unreadIds: Set<string>;
  isLoading: boolean;
  onRefresh: () => void;
  onMarkAllRead: () => void;
  onSelect: (item: TopbarNotification) => void;
}

export const NotificationsPopover: React.FC<NotificationsPopoverProps> = ({
  notifications,
  unreadIds,
  isLoading,
  onRefresh,
  onMarkAllRead,
  onSelect,
}) => {
  const unreadCount = notifications.filter((n) => unreadIds.has(n.id)).length;

  return (
    <div
      className="gx-topbar-popover gx-notif-popover"
      role="dialog"
      aria-label="Operational notifications"
    >
      <div className="gx-popover-header">
        <span className="gx-popover-title">
          Alerts &amp; Notifications
          {unreadCount > 0 && (
            <span className="gx-popover-count gx-mono">{unreadCount}</span>
          )}
        </span>
        <div className="gx-popover-header-actions">
          <button
            type="button"
            className="gx-popover-link-btn"
            onClick={onRefresh}
            disabled={isLoading}
            title="Refresh alerts"
          >
            <RefreshCw size={12} className={isLoading ? 'gx-spin' : ''} />
          </button>
          <button
            type="button"
            className="gx-popover-link-btn"
            onClick={onMarkAllRead}
            disabled={unreadCount === 0}
          >
            <CheckCheck size={12} />
            <span>Mark read</span>
          </button>
        </div>
      </div>

      <div className="gx-notif-list">
        {isLoading && notifications.length === 0 ? (
          <div className="gx-popover-empty">Checking live grid alerts…</div>
        ) : notifications.length === 0 ? (
          <div className="gx-popover-empty">
            <Bell size={18} className="gx-text-muted" />
            <span>All clear — no active grid alerts.</span>
          </div>
        ) : (
          notifications.map((item) => {
            const isUnread = unreadIds.has(item.id);
            const Icon =
              item.severity === 'critical'
                ? Zap
                : item.severity === 'warning'
                ? AlertTriangle
                : FileClock;
            return (
              <button
                key={item.id}
                type="button"
                className={`gx-notif-item ${isUnread ? 'is-unread' : ''}`}
                onClick={() => onSelect(item)}
              >
                <span className={`gx-notif-icon is-${item.severity}`}>
                  <Icon size={14} />
                </span>
                <span className="gx-notif-body">
                  <span className="gx-notif-title">{item.title}</span>
                  <span className="gx-notif-msg">{item.message}</span>
                </span>
                {isUnread && <span className="gx-notif-unread-dot" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
