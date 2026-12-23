
import React, { useEffect, useState } from 'react';

import {
    Download,
    RefreshCw,
    AlertCircle,
    ChevronDown,
    FileSpreadsheet,
    FileText,
} from 'lucide-react';

import {
    maintenanceService,
} from '../../../services/maintenanceService';

import type {
    MaintenanceAsset,
} from '../../../services/maintenanceService';

import {
    electricalRuleService,
} from '../../../services/electricalRuleService';

import {
    downloadMaintenanceCsv,
} from '../../../services/maintenanceReportService';

import {
    ElectricalCompliancePanel,
} from './ElectricalCompliancePanel';

import {
    MaintenancePriorityOverview,
} from './MaintenancePriorityOverview';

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
import { AssetMaintenanceDrawer, type ActionStatus } from './AssetMaintenanceDrawer';
import type {
    ElectricalRule,
} from '../../../services/electricalRuleService';

import type {
    MaintenanceDataSource,
} from '../../../services/maintenanceService';
import type {
    MaintenanceReportMetadata,
} from '../../../services/maintenanceReportService';


type ExportFormat = 'CSV' | 'PDF';


export const MaintenanceReports: React.FC = () => {

    const [drawerId, setDrawerId] = useState<string | null>(null);
    const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
    const [actions, setActions] = useState<Record<string, ActionStatus>>({});
    const [assets, setAssets] =
        useState<MaintenanceAsset[]>([]);

    const [filteredAssets, setFilteredAssets] =
  useState<MaintenanceAsset[]>([]);

    const [rules, setRules] =
        useState<ElectricalRule[]>([]);

    const [assetSource, setAssetSource] =
        useState<MaintenanceDataSource | null>(null);

    const [ruleSource, setRuleSource] =
        useState<MaintenanceDataSource | null>(null);

    const [loading, setLoading] =
        useState(true);

    const [error, setError] =
        useState('');

    const [refreshKey, setRefreshKey] =
        useState(0);


    // Export states

    const [exporting, setExporting] =
        useState(false);

    const [exportMenuOpen, setExportMenuOpen] =
        useState(false);

    const [exportError, setExportError] =
        useState('');

    const [exportSuccess, setExportSuccess] =
        useState('');


    // Load electrical assets

    useEffect(() => {

        const controller = new AbortController();

        async function loadAssets() {

            setLoading(true);
            setError('');
            setExportError('');
            setExportSuccess('');
            setExportMenuOpen(false);

            try {

                const [assetSnapshot, ruleSnapshot] =
                    await Promise.all([
                        maintenanceService.getAssetSnapshot(
                            controller.signal
                        ),
                        electricalRuleService.getRuleSnapshot(
                            controller.signal
                        ),
                    ]);

                if (!controller.signal.aborted) {
                    setAssets(assetSnapshot.assets);
                    setRules(ruleSnapshot.rules);

                    setAssetSource(assetSnapshot.source);
                    setRuleSource(ruleSnapshot.source);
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


    // Close export menu using Escape

    useEffect(() => {

        function handleKeyDown(event: KeyboardEvent) {

            if (event.key === 'Escape') {
                setExportMenuOpen(false);
            }

        }

        window.addEventListener(
            'keydown',
            handleKeyDown
        );

        return () => {

            window.removeEventListener(
                'keydown',
                handleKeyDown
            );

        };

    }, []);


    // Refresh asset inventory

    function handleRefresh() {
        setDrawerId(null);
        setFocusRequest(null);
        setFilteredAssets([]);

        setExportMenuOpen(false);

        setLoading(true);

        setRefreshKey(
            previous => previous + 1
        );

    }


    // Export CSV or PDF report

    async function handleExport(
        format: ExportFormat
    ) {

        if (
  loading ||
  exporting ||
  error ||
  filteredAssets.length === 0
) {
  return;
}

        setExportMenuOpen(false);
        setExporting(true);
        setExportError('');
        setExportSuccess('');

        try {

            // Retrieve latest electrical rules



            const requiredParameters = [
                'max_span_distance_meters',
                'allow_cross_voltage_step',
                'transformer_headroom_pct',
                'max_phase_unbalance_pct',
            ];

            const missingRules =
                requiredParameters.filter(
                    parameter =>
                        !rules.some(
                            rule =>
                                rule.parameter_key === parameter
                        )
                );

            if (missingRules.length > 0) {

                throw new Error(
                    'Required electrical rules are missing. ' +
                    'Please check the rule configuration.'
                );

            }

            const metadata: MaintenanceReportMetadata = {
  assetSource,
  ruleSource,

  scope:
    filteredAssets.length === assets.length

      ? `All loaded electrical assets (${assets.length})`

      : `Filtered electrical assets (${filteredAssets.length} of ${assets.length})`,
};
            // Generate selected report format

            if (format === 'CSV') {
               downloadMaintenanceCsv(
  filteredAssets,
  rules,
  metadata
);

            } else {

                // Load PDF libraries only when required

                const {
                    downloadMaintenancePdf,
                } = await import(
                    '../../../services/maintenancePdfService'
                );

                downloadMaintenancePdf(
  filteredAssets,
  rules,
  metadata
);

            }

            setExportSuccess(
                `${format} maintenance report download initiated.`
            );

        } catch (err) {

            setExportError(
                err instanceof Error
                    ? err.message
                    : `Unable to export ${format} report.`
            );

        } finally {

            setExporting(false);

        }

    }
    const dataMode =
        assetSource === null || ruleSource === null
            ? 'UNKNOWN'
            : assetSource === 'API' && ruleSource === 'API'
                ? 'API'
                : assetSource === 'MOCK' && ruleSource === 'MOCK'
                    ? 'MOCK'
                    : 'MIXED';

  const exportDisabled =
  loading ||
  exporting ||
  Boolean(error) ||
  filteredAssets.length === 0;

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
                        disabled={loading || exporting}
                        onClick={handleRefresh}
                    >

                        <RefreshCw
                            size={16}
                            className={
                                loading
                                    ? 'maintenance-spinner'
                                    : ''
                            }
                        />

                        Refresh

                    </button>


                    {/* Export dropdown */}

                    <div className="relative">

                        <button
                            type="button"
                            className="maintenance-export-button"
                            disabled={exportDisabled}
                            aria-expanded={exportMenuOpen}
                            aria-controls="maintenance-export-options"
                            onClick={() =>
                                setExportMenuOpen(
                                    previous => !previous
                                )
                            }
                        >

                            {exporting ? (

                                <RefreshCw
                                    size={18}
                                    className="maintenance-spinner"
                                />

                            ) : (

                                <Download size={18} />

                            )}

                            {exporting
                                ? 'Generating Report...'
                                : 'Export Report'}

                            {!exporting && (
                                <ChevronDown size={16} />
                            )}

                        </button>


                        {exportMenuOpen && (

                            <div
                                id="maintenance-export-options"
                                className="absolute right-0 top-full
                           z-50 mt-2 w-72 rounded-xl
                           border border-slate-200
                           bg-white p-2 shadow-lg"
                            >

                                <div className="px-3 py-2
                                text-xs font-semibold
                                text-slate-500">

                                    SELECT REPORT FORMAT

                                </div>


                                {/* CSV export */}

                                <button
                                    type="button"
                                    disabled={exportDisabled}
                                    onClick={() =>
                                        void handleExport('CSV')
                                    }
                                    className="flex w-full items-center
                             gap-3 rounded-lg p-3
                             text-left hover:bg-blue-50"
                                >

                                    <div className="rounded-lg
                                  bg-green-50 p-2
                                  text-green-600">

                                        <FileSpreadsheet size={22} />

                                    </div>

                                    <div>

                                        <div className="text-sm
                                    font-semibold
                                    text-slate-800">

                                            Export as CSV

                                        </div>

                                        <div className="mt-1 text-xs
                                    text-slate-500">

                                            Excel-compatible data report

                                        </div>

                                    </div>

                                </button>


                                <div className="my-1 border-t
                                border-slate-100" />


                                {/* PDF export */}

                                <button
                                    type="button"
                                    disabled={exportDisabled}
                                    onClick={() =>
                                        void handleExport('PDF')
                                    }
                                    className="flex w-full items-center
                             gap-3 rounded-lg p-3
                             text-left hover:bg-blue-50"
                                >

                                    <div className="rounded-lg
                                  bg-red-50 p-2
                                  text-red-600">

                                        <FileText size={22} />

                                    </div>

                                    <div>

                                        <div className="text-sm
                                    font-semibold
                                    text-slate-800">

                                            Export as PDF

                                        </div>

                                        <div className="mt-1 text-xs
                                    text-slate-500">

                                            Formatted maintenance report

                                        </div>

                                    </div>

                                </button>

                            </div>

                        )}

                    </div>

                </div>

            </div>

            {!loading && !error && dataMode !== 'UNKNOWN' && (
                <div
                    role="status"
                    style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '12px',
                        padding: '14px 18px',
                        borderRadius: '10px',
                        border: `1px solid ${dataMode === 'API' ? '#BFDBFE' : '#FDE68A'
                            }`,
                        backgroundColor:
                            dataMode === 'API' ? '#EFF6FF' : '#FFFBEB',
                        color:
                            dataMode === 'API' ? '#1D4ED8' : '#92400E',
                    }}
                >
                    <AlertCircle size={20} />

                    <div>
                        <strong>
                            {dataMode === 'API'
                                ? 'API Data Mode'
                                : dataMode === 'MOCK'
                                    ? 'Offline Mock Mode'
                                    : 'Mixed Data Mode'}
                        </strong>

                        <div style={{ marginTop: '4px', fontSize: '13px' }}>
                            {dataMode === 'API'
                                ? 'Assets and rules retrieved from the GridX backend.'
                                : dataMode === 'MOCK'
                                    ? 'Using local demonstration assets and rules. Not live operational data.'
                                    : 'Backend and demonstration data are mixed. Results are for demonstration only.'}
                        </div>

                        <div style={{ marginTop: '6px', fontSize: '12px' }}>
                            Assets: {assetSource === 'API' ? 'Backend API' : 'Mock'}
                            {' | '}
                            Rules: {ruleSource === 'API' ? 'Backend API' : 'Mock'}
                        </div>
                    </div>
                </div>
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
        {filteredAssets.length === 0

          ? 'No matching assets. Change your filters to enable export.'

          : filteredAssets.length === assets.length

            ? 'Export includes all loaded electrical assets.'

            : 'Export includes only assets matching the current asset register filters.'}
      </div>
    </div>

    <strong>
      {filteredAssets.length} of {assets.length} assets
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

                    <MaintenanceSummaryCards
                        assets={assets}
                    />

                    <AssetDistributionChart
                        assets={assets}
                    />

                    <MaintenanceNetworkAnalysis
                        assets={assets}
                        assetSource={assetSource}
                        focusRequest={focusRequest}
                        onViewAsset={setDrawerId}
                    />

                    <MaintenancePriorityOverview
                        assets={assets}
                    />

                    <ElectricalCompliancePanel
                        assets={assets}
                        rules={rules}
                        ruleSource={ruleSource}
                        onRefresh={handleRefresh}
                    />
<AssetMaintenanceTable
  assets={assets}
  onFilteredAssetsChange={setFilteredAssets}
  onViewAsset={setDrawerId}
/>

                </>

            )}

            {!loading && !error && drawerId && assets.some(a => a.id === drawerId) && (
                <AssetMaintenanceDrawer
                    asset={assets.find(a => a.id === drawerId)!}
                    rules={rules}
                    sourceLabel={`${assetSource ?? 'UNKNOWN'} assets / ${ruleSource ?? 'UNKNOWN'} rules`}
                    status={actions[`${assetSource}:${drawerId}`] ?? 'Pending'}
                    onStatusChange={status => setActions(previous => ({ ...previous, [`${assetSource}:${drawerId}`]: status }))}
                    onClose={() => setDrawerId(null)}
                    onLocate={() => { setDrawerId(null); setFocusRequest({ id: drawerId }); }}
                />
            )}
        </section>

    );

};

export default MaintenanceReports;
