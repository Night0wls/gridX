/**
 * ============================================================================
 * MODULE 2: MOBILE FIELD SURVEY CLIENT & OFFLINE SYNC PROTOCOL
 * ============================================================================
 * Lead Developer : P.A.G.N. Gunathunga (Gimhana) - 244070J
 * Sprint Stories : FE-M2-1, FE-M2-2, FE-M2-3 (13 Story Points)
 * API Contract   : docs/API_Documentation_GRIDX.md §10.2, §10.4
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Smartphone,
  RefreshCw,
  Navigation,
  AlertTriangle,
  CheckCircle2,
  BatteryCharging,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch, ApiHttpError } from '../../../services/http';
import { INITIAL_CONFLICTS } from '../../../services/mockData';
import {
  ConflictFilter,
  ConflictsListResponse,
  IS_MOCK_MODE,
  MOCK_SYNC_QUEUE,
  SpatialConflictItem,
  SyncQueueResponse,
  formatCoordPair,
  formatTimestamp,
} from './surveyTypes';

const FILTER_OPTIONS: { value: ConflictFilter; label: string }[] = [
  { value: 'PENDING_RESOLUTION', label: 'Pending' },
  { value: 'ACCEPTED_FIELD', label: 'Accepted Field' },
  { value: 'KEPT_LEGACY', label: 'Kept Legacy' },
  { value: 'ALL', label: 'All' },
];

function normalizeMockConflicts(filter: ConflictFilter): SpatialConflictItem[] {
  const items = INITIAL_CONFLICTS as unknown as SpatialConflictItem[];
  if (filter === 'ALL') return items;
  return items.filter((item) => item.status === filter);
}

function statusBadgeClass(status: SpatialConflictItem['status']): string {
  switch (status) {
    case 'ACCEPTED_FIELD':
      return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30';
    case 'KEPT_LEGACY':
      return 'bg-sky-500/20 text-sky-300 border border-sky-500/30';
    default:
      return 'bg-red-500/20 text-red-300 border border-red-500/30';
  }
}

export const FieldSurveyHub: React.FC = () => {
  const [filter, setFilter] = useState<ConflictFilter>('PENDING_RESOLUTION');
  const [conflicts, setConflicts] = useState<SpatialConflictItem[]>([]);
  const [queue, setQueue] = useState<SyncQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [conflictsError, setConflictsError] = useState<string | null>(null);
  const [conflictsForbidden, setConflictsForbidden] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);

  const loadData = useCallback(async (selectedFilter: ConflictFilter) => {
    setLoading(true);
    setConflictsError(null);
    setConflictsForbidden(false);
    setQueueError(null);

    const [conflictsResult, queueResult] = await Promise.allSettled([
      apiFetch<ConflictsListResponse>(
        `/sync/conflicts?status=${encodeURIComponent(selectedFilter)}`
      ),
      apiFetch<SyncQueueResponse>('/sync/queue'),
    ]);

    if (conflictsResult.status === 'fulfilled') {
      setConflicts(conflictsResult.value.conflicts ?? []);
    } else if (
      conflictsResult.reason instanceof ApiHttpError &&
      conflictsResult.reason.status === 403
    ) {
      setConflicts([]);
      setConflictsForbidden(true);
    } else if (IS_MOCK_MODE) {
      setConflicts(normalizeMockConflicts(selectedFilter));
    } else {
      const msg =
        conflictsResult.reason instanceof Error
          ? conflictsResult.reason.message
          : 'Unable to load spatial conflicts.';
      setConflicts([]);
      setConflictsError(msg);
    }

    if (queueResult.status === 'fulfilled') {
      setQueue(queueResult.value);
    } else if (IS_MOCK_MODE) {
      setQueue(MOCK_SYNC_QUEUE);
    } else {
      const msg =
        queueResult.reason instanceof Error
          ? queueResult.reason.message
          : 'Unable to load sync queue status.';
      setQueue(null);
      setQueueError(msg);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData(filter);
  }, [filter, loadData]);

  const pendingCount = queue?.pending_conflicts ?? 0;
  const syncHealth = queue?.sync_health ?? 'OPTIMAL';
  const surveyors = queue?.surveyors ?? [];

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      {/* Left Panel: Sync Queue & Device Telemetry (§10.4) */}
      <aside className="w-96 border-r border-[#1e293b] bg-[#0d1522] p-5 flex flex-col justify-between overflow-y-auto">
        <div>
          <div className="flex items-center justify-between pb-3 border-b border-[#1e293b] mb-4">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-emerald-400" />
              <h2 className="font-semibold text-white tracking-wide">
                Field Sync Queue
              </h2>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                syncHealth === 'ATTENTION'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {syncHealth}
            </span>
          </div>

          {IS_MOCK_MODE && (
            <div className="mb-3 px-3 py-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
              Mock fallback enabled (`VITE_MOCK_MODE=true`).
            </div>
          )}

          {queueError && (
            <div className="mb-3 px-3 py-2 rounded bg-red-500/10 border border-red-500/30 text-[11px] text-red-300">
              {queueError}
            </div>
          )}

          {loading && !queue ? (
            <p className="text-xs text-slate-400 py-4">Loading sync queue...</p>
          ) : surveyors.length === 0 ? (
            <div className="bg-[#131d2e] border border-[#1e293b] rounded-lg p-4 text-xs text-slate-400">
              No field surveyors have uploaded a sync batch yet.
            </div>
          ) : (
            <div className="space-y-3">
              {surveyors.map((surveyor) => (
                <div
                  key={surveyor.surveyor_id}
                  className="bg-[#131d2e] border border-[#1e293b] rounded-lg p-3.5 text-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-white">
                        {surveyor.surveyor_name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {surveyor.assigned_area ?? 'Area unassigned'}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      {surveyor.device_id ?? 'Unknown'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                    <div className="flex items-center gap-1.5 text-emerald-300">
                      <Navigation className="w-3.5 h-3.5" />
                      <span>
                        {surveyor.gnss_fix ?? 'GPS'}{' '}
                        {surveyor.gnss_accuracy_meters != null
                          ? `(±${surveyor.gnss_accuracy_meters.toFixed(2)} m)`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-300">
                      <BatteryCharging className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        {surveyor.battery_pct != null
                          ? `${surveyor.battery_pct}%`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#1e293b] pt-2 text-[11px] text-slate-400">
                    <span>
                      Queued:{' '}
                      <strong className="text-amber-300 font-mono">
                        {surveyor.queued_records}
                      </strong>
                    </span>
                    <span>
                      Synced today:{' '}
                      <strong className="text-emerald-300 font-mono">
                        {surveyor.synced_today}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-slate-500">
                    <Clock className="w-3 h-3" />
                    <span>Last sync: {formatTimestamp(surveyor.last_sync_at)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3 mt-4 flex items-center justify-between">
          <span>Module M2 · Gimhana (244070J)</span>
          <span className="font-mono text-amber-300">
            Pending: {pendingCount}
          </span>
        </div>
      </aside>

      {/* Main Panel: Spatial Conflict Reconciliation Queue (§10.2) */}
      <main className="flex-1 p-6 overflow-y-auto">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              Survey Conflict Queue
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Spatial offsets exceeding the configured rule tolerance (R-SYNC-OFFSET-3M).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void loadData(filter)}
              disabled={loading}
              className="px-3 py-1.5 rounded bg-[#131d2e] hover:bg-[#1e293b] border border-[#1e293b] text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-4">
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.value}
              onClick={() => setFilter(option.value)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                filter === option.value
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#131d2e] text-slate-300 border border-[#1e293b] hover:bg-[#1e293b]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {conflictsForbidden ? (
          <div className="bg-[#0d1522] border border-amber-500/30 rounded-lg p-6 text-sm text-amber-200 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <p className="font-semibold">Restricted to Engineers & Admins</p>
              <p className="text-xs text-amber-200/80 mt-1">
                Sign in as an AREA_ENGINEER or SUPER_ADMIN to review and resolve
                spatial survey conflicts. Your own sync queue status is shown on
                the left.
              </p>
            </div>
          </div>
        ) : conflictsError ? (
          <div className="bg-[#0d1522] border border-red-500/30 rounded-lg p-4 text-xs text-red-300">
            {conflictsError}
          </div>
        ) : loading ? (
          <div className="bg-[#0d1522] border border-[#1e293b] rounded-lg p-6 text-xs text-slate-400">
            Loading spatial conflicts from backend...
          </div>
        ) : conflicts.length === 0 ? (
          <div className="bg-[#0d1522] border border-[#1e293b] rounded-lg p-8 text-center text-xs text-slate-400">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
            No conflicts found for this filter.
          </div>
        ) : (
          <div className="bg-[#0d1522] border border-[#1e293b] rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-[#131d2e] border-b border-[#1e293b] text-slate-400 uppercase font-semibold text-[10px]">
                <tr>
                  <th className="p-3">Conflict</th>
                  <th className="p-3">Asset</th>
                  <th className="p-3">Offset</th>
                  <th className="p-3">Legacy GIS</th>
                  <th className="p-3">Field Submission</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Notes / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e293b]">
                {conflicts.map((item) => (
                  <tr key={item.conflict_id} className="hover:bg-[#131d2e]/50">
                    <td className="p-3 font-mono text-white font-semibold whitespace-nowrap">
                      {item.conflict_code}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <p className="font-mono text-emerald-400 font-semibold">
                        {item.asset_code}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {item.asset_type}
                        {item.feeder_code ? ` · ${item.feeder_code}` : ''}
                      </p>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full font-mono text-[11px] font-bold bg-red-500/20 text-red-300 border border-red-500/30">
                        {item.discrepancy_meters.toFixed(2)} m
                      </span>
                      <p className="text-[10px] text-slate-500 mt-1">
                        max {item.tolerance_meters.toFixed(1)} m
                      </p>
                    </td>
                    <td className="p-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {formatCoordPair(item.legacy_gis.coordinates)}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <p className="font-mono text-[11px] text-slate-200">
                        {formatCoordPair(item.field_submission.coordinates)}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {item.field_submission.surveyor}
                        {item.field_submission.device
                          ? ` · ${item.field_submission.device}`
                          : ''}
                      </p>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${statusBadgeClass(
                          item.status
                        )}`}
                      >
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="p-3 text-[11px] text-slate-400 max-w-xs">
                      {item.resolution_notes ?? item.conflict_reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
};

export default FieldSurveyHub;
