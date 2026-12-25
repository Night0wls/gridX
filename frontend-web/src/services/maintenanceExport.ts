import {
  canExport,
  loadMaintenanceSnapshot,
  type MaintenanceSnapshot,
} from './maintenanceSnapshot';
import { describeScope, selectRegister, type RegisterFilters } from './maintenanceScope';
import {
  buildMaintenanceReport,
  renderMaintenanceCsv,
  type MaintenanceReport,
} from './maintenanceReportService';

export type ExportFormat = 'PDF' | 'CSV';

function saveDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function renderReport(report: MaintenanceReport, format: ExportFormat, signal: AbortSignal) {
  if (format === 'CSV') {
    return new Blob([renderMaintenanceCsv(report)], { type: 'text/csv;charset=utf-8;' });
  }
  const { renderMaintenancePdf } = await import('./maintenancePdfService');
  signal.throwIfAborted();
  return renderMaintenancePdf(report).output('blob');
}

// One controller per mounted dashboard. The lock is synchronous even before React rerenders.
export function createMaintenanceExporter(save = saveDownload) {
  let active: AbortController | null = null;
  return {
    cancel() {
      active?.abort();
      active = null;
    },
    async run(snapshot: MaintenanceSnapshot, filters: RegisterFilters, format: ExportFormat) {
      if (active) throw new Error('A maintenance export is already running.');
      if (!canExport(snapshot))
        throw new Error('Refresh the maintenance inventory before exporting.');
      const selected = { ...filters };
      const controller = new AbortController();
      active = controller;
      const { signal } = controller;
      try {
        const fresh = await loadMaintenanceSnapshot(signal);
        signal.throwIfAborted();
        if (!snapshot.current() || !fresh.current())
          throw new DOMException('Session changed.', 'AbortError');
        if (!fresh.assets.length)
          throw new Error('The fresh GIS inventory is empty. Refresh the register.');
        // Preserve the Phase A completeness policy across the entire live inventory.
        if (!canExport(fresh))
          throw new Error('Live loading data is incomplete. Refresh the register and retry.');
        const assets = selectRegister(fresh.assets, fresh.assessment, selected).map(
          row => row.asset
        );
        if (!assets.length)
          throw new Error('No fresh assets match these filters. Refresh the register and retry.');
        const report = buildMaintenanceReport(
          assets,
          fresh.rules,
          {
            assetSource: fresh.assetSource,
            ruleSource: fresh.ruleSource,
            databaseVerified: true,
            gisGeneratedAt: fresh.generatedAt,
            rulesReceivedAt: fresh.rulesReceivedAt,
            scope: describeScope(selected, assets.length, fresh.assets.length),
          },
          fresh.assessment
        );
        const blob = await renderReport(report, format, signal);
        signal.throwIfAborted();
        if (!snapshot.current() || !fresh.current())
          throw new DOMException('Session changed.', 'AbortError');
        save(
          blob,
          `GridX_Maintenance_Report_${report.generatedAt.toISOString().slice(0, 10)}.${format.toLowerCase()}`
        );
        return report;
      } finally {
        if (active === controller) active = null;
      }
    },
  };
}
