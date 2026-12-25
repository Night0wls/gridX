import {
  Download,
  RefreshCw,
  ChevronDown,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface Props {
  loading: boolean;
  exporting: boolean;
  exportDisabled: boolean;
  exportMenuOpen: boolean;
  setExportMenuOpen: Dispatch<SetStateAction<boolean>>;
  handleExport: (format: 'CSV' | 'PDF') => Promise<void>;
  handleRefresh: () => void;
}

export function MaintenanceReportControls({
  loading,
  exporting,
  exportDisabled,
  exportMenuOpen,
  setExportMenuOpen,
  handleExport,
  handleRefresh,
}: Props) {
  return (
    <div className="maintenance-heading-actions">
      <button
        type="button"
        className="maintenance-refresh-button"
        disabled={loading || exporting}
        onClick={handleRefresh}
      >
        <RefreshCw size={16} className={loading ? 'maintenance-spinner' : ''} />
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
          onClick={() => setExportMenuOpen(previous => !previous)}
        >
          {exporting ? (
            <RefreshCw size={18} className="maintenance-spinner" />
          ) : (
            <Download size={18} />
          )}

          {exporting ? 'Generating Report...' : 'Export Report'}

          {!exporting && <ChevronDown size={16} />}
        </button>

        {exportMenuOpen && (
          <div
            id="maintenance-export-options"
            className="absolute right-0 top-full
                           z-50 mt-2 w-72 rounded-xl
                           border border-slate-200
                           bg-white p-2 shadow-lg"
          >
            <div
              className="px-3 py-2
                                text-xs font-semibold
                                text-slate-500"
            >
              SELECT REPORT FORMAT
            </div>

            {/* CSV export */}

            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleExport('CSV')}
              className="flex w-full items-center
                             gap-3 rounded-lg p-3
                             text-left hover:bg-blue-50"
            >
              <div
                className="rounded-lg
                                  bg-green-50 p-2
                                  text-green-600"
              >
                <FileSpreadsheet size={22} />
              </div>

              <div>
                <div
                  className="text-sm
                                    font-semibold
                                    text-slate-800"
                >
                  Export as CSV
                </div>

                <div
                  className="mt-1 text-xs
                                    text-slate-500"
                >
                  Excel-compatible data report
                </div>
              </div>
            </button>

            <div
              className="my-1 border-t
                                border-slate-100"
            />

            {/* PDF export */}

            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleExport('PDF')}
              className="flex w-full items-center
                             gap-3 rounded-lg p-3
                             text-left hover:bg-blue-50"
            >
              <div
                className="rounded-lg
                                  bg-red-50 p-2
                                  text-red-600"
              >
                <FileText size={22} />
              </div>

              <div>
                <div
                  className="text-sm
                                    font-semibold
                                    text-slate-800"
                >
                  Export as PDF
                </div>

                <div
                  className="mt-1 text-xs
                                    text-slate-500"
                >
                  Formatted maintenance report
                </div>
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
