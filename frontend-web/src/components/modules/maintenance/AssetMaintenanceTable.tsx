import type { AssessmentContext } from '../../../services/maintenancePriorityEngine';
import React from 'react';
import {
  allAssets,
  selectRegister,
  type RegisterFilters,
} from '../../../services/maintenanceScope';

import { Search, List, Eye, ArrowUpDown } from 'lucide-react';

import type { MaintenanceAsset } from '../../../services/maintenanceService';

import {
  PRIORITY_LABELS,
  PRIORITY_COLORS,
  PRIORITY_ORDER,
} from '../../../services/maintenancePriorityEngine';

import type { MaintenancePriority } from '../../../services/maintenancePriorityEngine';

interface Props {
  onViewAsset: (id: string) => void;
  context: AssessmentContext;
  assets: MaintenanceAsset[];

  filters: RegisterFilters;
  onFiltersChange: (filters: RegisterFilters) => void;
}

export const AssetMaintenanceTable: React.FC<Props> = ({
  context,
  assets,
  filters = allAssets,
  onFiltersChange,
  onViewAsset,
}) => {
  const { search, assetType, status, priority, sortByPriority } = filters;
  const filteredAssets = selectRegister(assets, context, filters);
  function update(change: Partial<RegisterFilters>) {
    onFiltersChange({ ...filters, ...change });
  }

  // Available asset types
  const assetTypes = [...new Set(assets.map(asset => asset.type))].sort();

  // Available operational statuses
  const statuses = [...new Set(assets.map(asset => asset.status))].sort();

  return (
    <article className="maintenance-panel">
      {/* Panel heading */}
      <div className="maintenance-panel-heading">
        <div className="maintenance-panel-icon">
          <List size={20} />
        </div>

        <div>
          <h2>Electrical Asset Register</h2>

          <p>Search, filter and inspect electrical assets and maintenance assessments.</p>
        </div>
      </div>

      {/* Search and filters */}
      <div className="maintenance-filters">
        <div className="maintenance-search">
          <Search size={17} />

          <input
            type="search"
            placeholder="Search asset ID or type..."
            aria-label="Search electrical assets"
            value={search}
            onChange={event => update({ search: event.target.value })}
          />
        </div>

        {/* Asset type filter */}
        <select
          aria-label="Filter by asset type"
          value={assetType}
          onChange={event => update({ assetType: event.target.value })}
        >
          <option value="ALL">All Asset Types</option>

          {assetTypes.map(type => (
            <option key={type} value={type}>
              {type.replace(/_/g, ' ')}
            </option>
          ))}
        </select>

        {/* Operational status filter */}
        <select
          aria-label="Filter by operational status"
          value={status}
          onChange={event => update({ status: event.target.value })}
        >
          <option value="ALL">All Statuses</option>

          {statuses.map(item => (
            <option key={item} value={item}>
              {item.replace(/_/g, ' ')}
            </option>
          ))}
        </select>

        {/* Maintenance priority filter */}
        <select
          aria-label="Filter by maintenance priority"
          value={priority}
          onChange={event =>
            update({ priority: event.target.value as MaintenancePriority | 'ALL' })
          }
        >
          <option value="ALL">All Priorities</option>

          {PRIORITY_ORDER.map(item => (
            <option key={item} value={item}>
              {PRIORITY_LABELS[item]}
            </option>
          ))}
        </select>

        {/* Sort by priority */}
        <button
          type="button"
          aria-pressed={sortByPriority}
          className={sortByPriority ? 'maintenance-sort-button active' : 'maintenance-sort-button'}
          onClick={() => update({ sortByPriority: !sortByPriority })}
        >
          <ArrowUpDown size={15} />
          Priority
        </button>

        <button
          type="button"
          className="maintenance-refresh-button"
          onClick={() => onFiltersChange(allAssets)}
        >
          Clear Filters
        </button>
      </div>

      {/* Asset register */}
      <div className="maintenance-table-wrapper">
        <table className="maintenance-table">
          <thead>
            <tr>
              <th>Asset Code</th>
              <th>Asset Type</th>
              <th>Voltage Level</th>
              <th>Operational Status</th>
              <th>Maintenance Priority</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody>
            {filteredAssets.map(({ asset, assessment }) => (
              <tr key={asset.id}>
                <td className="maintenance-asset-code">{asset.code}</td>

                <td>{asset.type.replace(/_/g, ' ')}</td>

                <td>{asset.voltage}</td>

                <td>
                  <span className="maintenance-status">{asset.status.replace(/_/g, ' ')}</span>
                </td>

                <td>
                  <span
                    className="maintenance-assessment"
                    style={{
                      color: PRIORITY_COLORS[assessment.priority],
                      backgroundColor: `${PRIORITY_COLORS[assessment.priority]}15`,
                    }}
                  >
                    {PRIORITY_LABELS[assessment.priority]}
                  </span>
                </td>

                <td>
                  <button
                    type="button"
                    className="maintenance-details-button"
                    onClick={() => onViewAsset(asset.id)}
                  >
                    <Eye size={15} />
                    View
                  </button>
                </td>
              </tr>
            ))}

            {filteredAssets.length === 0 && (
              <tr>
                <td colSpan={6} className="maintenance-empty">
                  No matching assets found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="maintenance-table-footer">
        Showing {filteredAssets.length} of {assets.length} electrical assets
      </div>
    </article>
  );
};

export default AssetMaintenanceTable;
