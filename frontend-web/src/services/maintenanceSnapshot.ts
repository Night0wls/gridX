import { createMaintenanceAssessment } from './maintenancePriorityEngine';
import { sessionRequest } from '../components/auth/sessionValidation';
import { electricalRuleService } from './electricalRuleService';
import { ApiHttpError, readStoredAccessToken } from './http';
import { maintenanceService } from './maintenanceService';

export async function loadMaintenanceSnapshot(signal: AbortSignal) {
  const token = readStoredAccessToken();
  if (!token) throw new Error('Sign in to view maintenance reports.');
  const requests = new AbortController();
  const timeout = AbortSignal.timeout(10000);
  const combined = AbortSignal.any([signal, requests.signal, timeout]);
  const current = () => !signal.aborted && readStoredAccessToken() === token;
  try {
    // Start together. Both Stage 15 and GIS read the current token synchronously.
    const [inventory, catalog, status] = await Promise.all([
      maintenanceService.getAssetSnapshot(combined),
      electricalRuleService.getRuleSnapshot(combined).then(result => ({
        ...result,
        receivedAt: new Date().toISOString(),
      })),
      sessionRequest<{ mode?: string; database?: { status?: string } }>(token, '/status', {
        signal: combined,
      }),
    ]);
    combined.throwIfAborted();
    if (!current()) throw new Error('Session changed. Sign in again.');
    if (status?.mode !== 'DATABASE' || status.database?.status !== 'CONNECTED')
      throw new Error(
        'Live database access could not be verified. Maintenance reports are unavailable.'
      );
    return {
      assessment: createMaintenanceAssessment(inventory.assets, catalog.rules),
      assets: inventory.assets,
      assetSource: inventory.source,
      rules: catalog.rules,
      ruleSource: catalog.source,
      generatedAt: inventory.generatedAt,
      rulesReceivedAt: catalog.receivedAt,
      mode: status.mode,
      current,
    };
  } finally {
    requests.abort();
  }
}

export type MaintenanceSnapshot = Awaited<ReturnType<typeof loadMaintenanceSnapshot>>;

export function canExport(snapshot: MaintenanceSnapshot | null) {
  return (
    !!snapshot &&
    snapshot.current() &&
    snapshot.mode === 'DATABASE' &&
    snapshot.assetSource === 'API' &&
    snapshot.ruleSource === 'API' &&
    snapshot.assets.length > 0 &&
    snapshot.rules.length > 0 &&
    snapshot.assets.every(
      ({ type, properties: p }) =>
        type !== 'TRANSFORMER' ||
        (Number(p.rated_kva) > 0 &&
          p.dynamic_admd_load_kva != null &&
          p.utilization_pct != null &&
          p.connected_customers != null &&
          !!p.load_status)
    )
  );
}

export function maintenanceError(error: unknown) {
  if (error instanceof ApiHttpError) {
    if (error.status === 403 && error.error_code !== 'AUTH_ACCOUNT_DISABLED')
      return 'Access denied. You do not have permission to view these reports.';
    if (error.status === 401 || error.error_code === 'AUTH_ACCOUNT_DISABLED')
      return 'Session unavailable. Sign in again.';
    return `Maintenance service unavailable (HTTP ${error.status}). Try again.`;
  }
  if (error instanceof Error && error.name === 'TimeoutError')
    return 'Maintenance request timed out. Try again.';
  if (error instanceof Error && error.name === 'AbortError')
    return 'Session changed. Reload maintenance reports.';
  if (error instanceof SyntaxError) return 'Invalid maintenance response.';
  if (error instanceof TypeError) return 'Network unavailable. Check your connection and retry.';
  return error instanceof Error ? error.message : 'Unable to retrieve maintenance data.';
}
