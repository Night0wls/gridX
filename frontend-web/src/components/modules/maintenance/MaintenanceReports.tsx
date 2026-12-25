import React, { useEffect, useState } from 'react';

import { Download, RefreshCw, AlertCircle } from 'lucide-react';
import { MaintenanceReportControls } from './MaintenanceReportControls';
import { useMaintenanceSnapshot } from './useMaintenanceSnapshot';
import { canExport, maintenanceError } from '../../../services/maintenanceSnapshot';
import { ApiHttpError } from '../../../services/http';
import { createMaintenanceExporter, type ExportFormat } from '../../../services/maintenanceExport';
import { allAssets, selectRegister, describeScope } from '../../../services/maintenanceScope';

import { ElectricalCompliancePanel } from './ElectricalCompliancePanel';

import { MaintenancePriorityOverview } from './MaintenancePriorityOverview';

import { MaintenanceSummaryCards } from './MaintenanceSummaryCards';

import { AssetDistributionChart } from './AssetDistributionChart';

import { AssetMaintenanceTable } from './AssetMaintenanceTable';

import { MaintenanceNetworkAnalysis } from './MaintenanceNetworkAnalysis';

import './MaintenanceReports.css';
import { AssetMaintenanceDrawer, type ActionStatus } from './AssetMaintenanceDrawer';
export const MaintenanceReports: React.FC = () => {
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
  const [actions, setActions] = useState<Record<string, ActionStatus>>({});
  const [filters, setFilters] = useState(allAssets);
  const [exporter] = useState(createMaintenanceExporter);
  const job = React.useRef(0);
  const busy = React.useRef(false);
  const { snapshot, error, refresh, denyAccess } = useMaintenanceSnapshot();
  const loading = !snapshot && !error;
  const { assets = [], rules = [], assetSource = null, ruleSource = null } = snapshot ?? {};
  const count = snapshot ? selectRegister(assets, snapshot.assessment, filters).length : 0;
  useEffect(
    () => () => {
      job.current++;
      busy.current = false;
      exporter.cancel();
    },
    [exporter]
  );
  // Export states

  const [exporting, setExporting] = useState(false);

  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [exportError, setExportError] = useState('');

  const [exportSuccess, setExportSuccess] = useState('');

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Refresh asset inventory

  function handleRefresh() {
    setDrawerId(null);
    setFocusRequest(null);
    setFilters(allAssets);
    job.current++;
    busy.current = false;
    exporter.cancel();
    setExporting(false);

    setExportMenuOpen(false);

    setExportError('');
    setExportSuccess('');
    refresh();
  }

  const exportReady = canExport(snapshot);
  const exportDisabled = exporting || !exportReady || count === 0;
  async function handleExport(format: ExportFormat) {
    if (busy.current || exportDisabled || !snapshot || !canExport(snapshot)) return;
    busy.current = true;
    setExportMenuOpen(false);
    setExporting(true);
    setExportError('');
    setExportSuccess('');
    const id = ++job.current;
    try {
      const report = await exporter.run(snapshot, filters, format);
      if (id === job.current)
        setExportSuccess(`${format} download started. ${report.metadata.scope}.`);
    } catch (err) {
      if (id !== job.current) return;
      if (err instanceof ApiHttpError && err.status === 403 && snapshot.current()) {
        denyAccess();
        return;
      }
      setExportError(
        `Export failed. ${maintenanceError(err)} No file was downloaded. Choose Export Report to retry.`
      );
    } finally {
      if (id === job.current) {
        busy.current = false;
        setExporting(false);
      }
    }
  }
  return (
    <section className="maintenance-page">
      {/* Page heading */}

      <div className="maintenance-heading">
        <div>
          <span className="maintenance-eyebrow">03 · ASSET MANAGEMENT</span>

          <h1>Maintenance Reports &amp; Asset Analysis</h1>

          <p>
            Monitor electrical assets, assess network risks and prioritize maintenance activities.
          </p>
        </div>

        <MaintenanceReportControls
          {...{
            loading,
            exporting,
            exportDisabled,
            exportMenuOpen,
            setExportMenuOpen,
            handleExport,
            handleRefresh,
          }}
        />
      </div>
      {snapshot && (
        <p role="status" className="maintenance-data-notice">
          Assets and rules from the GridX database API. GIS snapshot generated{' '}
          {new Date(snapshot.generatedAt).toLocaleString()}.
        </p>
      )}
      {!loading && !error && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '12px 16px',
            border: '1px solid #DBEAFE',
            backgroundColor: '#EFF6FF',
            borderRadius: '8px',
            color: '#1D4ED8',
            fontSize: '13px',
          }}
        >
          <div>
            <strong>Report Export Scope</strong>

            <div style={{ marginTop: '4px' }}>
              {!assets.length
                ? 'No live assets to export.'
                : !exportReady
                  ? 'Export unavailable. Transformer loading data is incomplete.'
                  : count === 0
                    ? 'No matching assets. Change your filters to enable export.'
                    : describeScope(filters, count, assets.length)}
              {exportReady && count > 0 && (
                <div>Export reapplies these filters to fresh data. Counts may change.</div>
              )}
            </div>
          </div>

          <strong>
            {count} of {assets.length} assets
          </strong>
        </div>
      )}
      {/* Export error message */}

      {exportError && (
        <div
          role="alert"
          className="flex items-center gap-3
                     rounded-lg border border-red-200
                     bg-red-50 px-4 py-3
                     text-sm text-red-700"
        >
          <AlertCircle size={18} />

          <span>{exportError}</span>
        </div>
      )}

      {/* Export success message */}

      {exportSuccess && (
        <div
          role="status"
          className="flex items-center gap-3
                     rounded-lg border border-green-200
                     bg-green-50 px-4 py-3
                     text-sm text-green-700"
        >
          <Download size={18} />

          <span>{exportSuccess}</span>
        </div>
      )}

      {loading ? (
        /* Loading state */

        <div className="maintenance-placeholder" role="status">
          <RefreshCw size={30} className="maintenance-spinner" />

          <h2>Loading electrical assets...</h2>

          <p>Retrieving data from the GridX backend.</p>
        </div>
      ) : error ? (
        /* Error state */

        <div className="maintenance-placeholder" role="alert">
          <AlertCircle size={36} />

          <h2>Unable to load asset data</h2>

          <p>{error}</p>

          <button type="button" className="maintenance-refresh-button" onClick={handleRefresh}>
            Try Again
          </button>
        </div>
      ) : !snapshot || !assets.length ? (
        <p role="status">No live electrical assets found.</p>
      ) : (
        /* Maintenance dashboard */

        <>
          <MaintenanceSummaryCards context={snapshot.assessment} assets={assets} />

          <AssetDistributionChart assets={assets} />

          <MaintenanceNetworkAnalysis
            context={snapshot.assessment}
            assets={assets}
            assetSource={assetSource}
            focusRequest={focusRequest}
            onViewAsset={setDrawerId}
          />

          <MaintenancePriorityOverview context={snapshot.assessment} assets={assets} />

          <ElectricalCompliancePanel
            context={snapshot.assessment}
            rules={rules}
            ruleSource={ruleSource}
            onRefresh={handleRefresh}
          />
          <AssetMaintenanceTable
            context={snapshot.assessment}
            assets={assets}
            filters={filters}
            onFiltersChange={setFilters}
            onViewAsset={setDrawerId}
          />
        </>
      )}

      {snapshot && drawerId && assets.some(a => a.id === drawerId) && (
        <AssetMaintenanceDrawer
          asset={assets.find(a => a.id === drawerId)!}
          assessment={snapshot.assessment.byId.get(drawerId)!}
          sourceLabel={`${assetSource ?? 'UNKNOWN'} assets / ${ruleSource ?? 'UNKNOWN'} rules`}
          status={actions[`${assetSource}:${drawerId}`] ?? 'Pending'}
          onStatusChange={status =>
            setActions(previous => ({
              ...previous,
              [`${assetSource}:${drawerId}`]: status,
            }))
          }
          onClose={() => setDrawerId(null)}
          onLocate={() => {
            setDrawerId(null);
            setFocusRequest({ id: drawerId });
          }}
        />
      )}
    </section>
  );
};

export default MaintenanceReports;
