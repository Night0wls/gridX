import React, { useMemo, useState } from 'react';

import {
  Search,
  List,
  Eye,
  X,
  ShieldAlert,
  ArrowUpDown,
} from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';

import {
  assessAsset,
  PRIORITY_LABELS,
  PRIORITY_COLORS,
  PRIORITY_ORDER,
} from '../../../services/maintenancePriorityEngine';

import type {
  MaintenancePriority,
} from '../../../services/maintenancePriorityEngine';

interface Props {
  assets: MaintenanceAsset[];
}

export const AssetMaintenanceTable: React.FC<Props> = ({
  assets,
}) => {

  const [search, setSearch] = useState('');

  const [assetType, setAssetType] = useState('ALL');

  const [status, setStatus] = useState('ALL');

  const [priority, setPriority] =
    useState<MaintenancePriority | 'ALL'>('ALL');

  const [sortByPriority, setSortByPriority] =
    useState(false);

  const [selectedAssetId, setSelectedAssetId] =
    useState<string | null>(null);

  // Generate assessments for every asset
  const assessedAssets = useMemo(
    () =>
      assets.map((asset) => ({
        asset,
        assessment: assessAsset(asset),
      })),
    [assets]
  );

  // Available asset types
  const assetTypes = [
    ...new Set(assets.map((asset) => asset.type)),
  ].sort();

  // Available operational statuses
  const statuses = [
    ...new Set(assets.map((asset) => asset.status)),
  ].sort();

  // Search, filter and sort assets
  const filteredAssets = useMemo(() => {

    const query = search.trim().toLowerCase();

    const result = assessedAssets.filter(
      ({ asset, assessment }) => {

        const matchesSearch =
          asset.code.toLowerCase().includes(query) ||
          asset.id.toLowerCase().includes(query) ||
          asset.type.toLowerCase().includes(query);

        const matchesType =
          assetType === 'ALL' ||
          asset.type === assetType;

        const matchesStatus =
          status === 'ALL' ||
          asset.status === status;

        const matchesPriority =
          priority === 'ALL' ||
          assessment.priority === priority;

        return (
          matchesSearch &&
          matchesType &&
          matchesStatus &&
          matchesPriority
        );
      }
    );

    if (sortByPriority) {
      result.sort(
        (a, b) =>
          PRIORITY_ORDER.indexOf(
            a.assessment.priority
          ) -
          PRIORITY_ORDER.indexOf(
            b.assessment.priority
          )
      );
    }

    return result;

  }, [
    assessedAssets,
    search,
    assetType,
    status,
    priority,
    sortByPriority,
  ]);

  // Find the selected asset and its assessment
  const selectedRecord = assessedAssets.find(
    ({ asset }) => asset.id === selectedAssetId
  );

  // Reset all filters
  function clearFilters() {
    setSearch('');
    setAssetType('ALL');
    setStatus('ALL');
    setPriority('ALL');
    setSortByPriority(false);
  }

  return (
    <article className="maintenance-panel">

      {/* Panel heading */}
      <div className="maintenance-panel-heading">

        <div className="maintenance-panel-icon">
          <List size={20} />
        </div>

        <div>
          <h2>Electrical Asset Register</h2>

          <p>
            Search, filter and inspect electrical
            assets and maintenance assessments.
          </p>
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
            onChange={(event) =>
              setSearch(event.target.value)
            }
          />

        </div>

        {/* Asset type filter */}
        <select
          aria-label="Filter by asset type"
          value={assetType}
          onChange={(event) =>
            setAssetType(event.target.value)
          }
        >
          <option value="ALL">
            All Asset Types
          </option>

          {assetTypes.map((type) => (
            <option key={type} value={type}>
              {type.replace(/_/g, ' ')}
            </option>
          ))}
        </select>

        {/* Operational status filter */}
        <select
          aria-label="Filter by operational status"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value)
          }
        >
          <option value="ALL">
            All Statuses
          </option>

          {statuses.map((item) => (
            <option key={item} value={item}>
              {item.replace(/_/g, ' ')}
            </option>
          ))}
        </select>

        {/* Maintenance priority filter */}
        <select
          aria-label="Filter by maintenance priority"
          value={priority}
          onChange={(event) =>
            setPriority(
              event.target.value as
                MaintenancePriority | 'ALL'
            )
          }
        >
          <option value="ALL">
            All Priorities
          </option>

          {PRIORITY_ORDER.map((item) => (
            <option key={item} value={item}>
              {PRIORITY_LABELS[item]}
            </option>
          ))}
        </select>

        {/* Sort by priority */}
        <button
          type="button"
          aria-pressed={sortByPriority}
          className={
            sortByPriority
              ? 'maintenance-sort-button active'
              : 'maintenance-sort-button'
          }
          onClick={() =>
            setSortByPriority((previous) => !previous)
          }
        >
          <ArrowUpDown size={15} />
          Priority
        </button>

        <button
          type="button"
          className="maintenance-refresh-button"
          onClick={clearFilters}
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

            {filteredAssets.map(
              ({ asset, assessment }) => (

                <tr key={asset.id}>

                  <td className="maintenance-asset-code">
                    {asset.code}
                  </td>

                  <td>
                    {asset.type.replace(/_/g, ' ')}
                  </td>

                  <td>{asset.voltage}</td>

                  <td>
                    <span className="maintenance-status">
                      {asset.status.replace(/_/g, ' ')}
                    </span>
                  </td>

                  <td>
                    <span
                      className="maintenance-assessment"
                      style={{
                        color:
                          PRIORITY_COLORS[
                            assessment.priority
                          ],
                        backgroundColor:
                          `${PRIORITY_COLORS[
                            assessment.priority
                          ]}15`,
                      }}
                    >
                      {
                        PRIORITY_LABELS[
                          assessment.priority
                        ]
                      }
                    </span>
                  </td>

                  <td>
                    <button
                      type="button"
                      className="maintenance-details-button"
                      onClick={() =>
                        setSelectedAssetId(asset.id)
                      }
                    >
                      <Eye size={15} />
                      View
                    </button>
                  </td>

                </tr>

              )
            )}

            {filteredAssets.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="maintenance-empty"
                >
                  No matching assets found.
                </td>
              </tr>
            )}

          </tbody>

        </table>

      </div>

      <div className="maintenance-table-footer">
        Showing {filteredAssets.length} of
        {' '}{assets.length} electrical assets
      </div>

      {/* Selected asset details */}
      {selectedRecord && (

        <section className="maintenance-asset-details">

          <div className="maintenance-details-heading">

            <div>
              <h3>
                {selectedRecord.asset.code}
              </h3>

              <p>
                Electrical Asset Details
              </p>
            </div>

            <button
              type="button"
              aria-label="Close asset details"
              className="maintenance-details-button"
              onClick={() =>
                setSelectedAssetId(null)
              }
            >
              <X size={20} />
            </button>

          </div>

          {/* Asset information */}
          <div className="maintenance-details-grid">

            <div>
              <span>Asset ID</span>
              <strong>
                {selectedRecord.asset.id}
              </strong>
            </div>

            <div>
              <span>Asset Type</span>
              <strong>
                {selectedRecord.asset.type}
              </strong>
            </div>

            <div>
              <span>Voltage Level</span>
              <strong>
                {selectedRecord.asset.voltage}
              </strong>
            </div>

            <div>
              <span>Operational Status</span>
              <strong>
                {selectedRecord.asset.status}
              </strong>
            </div>

            <div>
              <span>Maintenance Priority</span>

              <strong
                style={{
                  color:
                    PRIORITY_COLORS[
                      selectedRecord.assessment.priority
                    ],
                }}
              >
                {
                  PRIORITY_LABELS[
                    selectedRecord.assessment.priority
                  ]
                }
              </strong>
            </div>

            <div>
              <span>Geometry Type</span>
              <strong>
                {selectedRecord.asset.geometry.type}
              </strong>
            </div>

          </div>

          {/* Maintenance assessment */}
          <div className="maintenance-assessment-details">

            <div className="maintenance-assessment-heading">
              <ShieldAlert size={20} />
              <h3>Maintenance Assessment</h3>
            </div>

            <div className="maintenance-assessment-information">

              <h4>Assessment Reason</h4>

              <p>
                {selectedRecord.assessment.reason}
              </p>

              <h4>Recommended Action</h4>

              <p>
                {
                  selectedRecord.assessment
                    .recommendation
                }
              </p>

              <h4>Assessment Method</h4>

              <p>
                Rule-based evaluation of available
                asset status and condition information.
              </p>

            </div>

            <div className="maintenance-data-notice">
              Preliminary assessment only.
              Engineering verification is required.
            </div>

          </div>

        </section>

      )}

    </article>
  );
};

export default AssetMaintenanceTable;