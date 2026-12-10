import React, { useEffect, useState } from 'react';
import {
  ElectricalCompliancePanel,
} from './ElectricalCompliancePanel';

import {
  MaintenancePriorityOverview,
} from './MaintenancePriorityOverview';
import {
  Download,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';

import {
  maintenanceService,
} from '../../../services/maintenanceService';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';

import {
  MaintenanceSummaryCards,
} from './MaintenanceSummaryCards';

import {
  AssetDistributionChart,
} from './AssetDistributionChart';

import {
  AssetMaintenanceTable,
} from './AssetMaintenanceTable';

import {
  MaintenanceNetworkAnalysis,
} from './MaintenanceNetworkAnalysis';

import './MaintenanceReports.css';

export const MaintenanceReports: React.FC = () => {

  const [assets, setAssets] =
    useState<MaintenanceAsset[]>([]);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState('');

  const [refreshKey, setRefreshKey] = useState(0);

  // Load electrical assets
  useEffect(() => {

    const controller = new AbortController();

    async function loadAssets() {

      setLoading(true);
      setError('');

      try {

        const result =
          await maintenanceService.getAssets(
            controller.signal
          );

        if (!controller.signal.aborted) {
          setAssets(result);
        }

      } catch (err) {

        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load asset data'
          );
        }

      } finally {

        if (!controller.signal.aborted) {
          setLoading(false);
        }

      }
    }

    void loadAssets();

    return () => controller.abort();

  }, [refreshKey]);

  // Refresh asset inventory
  function handleRefresh() {
    setRefreshKey((previous) => previous + 1);
  }

  return (
    <section className="maintenance-page">

      {/* Page heading */}
      <div className="maintenance-heading">

        <div>

          <span className="maintenance-eyebrow">
            03 · ASSET MANAGEMENT
          </span>

          <h1>
            Maintenance Reports &amp; Asset Analysis
          </h1>

          <p>
            Monitor electrical assets, assess network
            risks and prioritize maintenance activities.
          </p>

        </div>

        {/* Page actions */}
        <div className="maintenance-heading-actions">

          <button
            type="button"
            className="maintenance-refresh-button"
            disabled={loading}
            onClick={handleRefresh}
          >
            <RefreshCw
              size={16}
              className={
                loading ? 'maintenance-spinner' : ''
              }
            />

            Refresh
          </button>

          <button
            type="button"
            className="maintenance-export-button"
            disabled
          >
            <Download size={18} />
            Export Report
          </button>

        </div>

      </div>

      {loading ? (

        /* Loading state */
        <div
          className="maintenance-placeholder"
          role="status"
        >

          <RefreshCw
            size={30}
            className="maintenance-spinner"
          />

          <h2>Loading electrical assets...</h2>

          <p>
            Retrieving data from the GridX backend.
          </p>

        </div>

      ) : error ? (

        /* Error state */
        <div
          className="maintenance-placeholder"
          role="alert"
        >

          <AlertCircle size={36} />

          <h2>Unable to load asset data</h2>

          <p>{error}</p>

          <button
            type="button"
            className="maintenance-refresh-button"
            onClick={handleRefresh}
          >
            Try Again
          </button>

        </div>

      ) : (

        /* Maintenance dashboard */
        <>

          {/* Summary cards */}
          <MaintenanceSummaryCards
            assets={assets}
          />

          {/* Asset distribution */}
          <AssetDistributionChart
            assets={assets}
          />

          {/* Shared GIS and transformer analysis */}
          <MaintenanceNetworkAnalysis />
          <MaintenancePriorityOverview assets={assets} />
          <ElectricalCompliancePanel assets={assets} />

          {/* Electrical asset register */}
          <AssetMaintenanceTable
            assets={assets}
          />

        </>

      )}

    </section>
  );
};

export default MaintenanceReports;