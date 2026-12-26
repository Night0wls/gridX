/**
 * ============================================================================
 * MODULE 2: MOBILE FIELD SURVEY CLIENT & OFFLINE SYNC PROTOCOL
 * ============================================================================
 * Lead Developer : P.A.G.N. Gunathunga (Gimhana) - 244070J
 * Sprint Stories : FE-M2-1, FE-M2-2, FE-M2-3 (13 Story Points)
 * API Contract   : docs/API_Documentation_GRIDX.md §10.2, §10.3, §10.4
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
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
} from './surveyTypes';
import {
  ConflictResolution,
  ConflictResolveModal,
} from './ConflictResolveModal';
import { SyncQueuePanel } from './SyncQueuePanel';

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
  const [selectedConflict, setSelectedConflict] =
    useState<SpatialConflictItem | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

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

  const handleResolveConflict = async (
    resolution: ConflictResolution,
    notes: string | null
  ) => {
    if (!selectedConflict) return;
    setResolving(true);
    setResolveError(null);
    setBanner(null);

    try {
      const updated = await apiFetch<SpatialConflictItem>(
        `/sync/conflicts/${encodeURIComponent(
          selectedConflict.conflict_id
        )}/resolve`,
        {
          method: 'POST',
          body: { resolution, notes },
        }
      );
      setSelectedConflict(null);
      setBanner(
        `${updated.conflict_code} (${updated.asset_code}) marked ${updated.status.replace(/_/g, ' ')}.`
      );
      await loadData(filter);
    } catch (err) {
      if (IS_MOCK_MODE) {
        const mockUpdated: SpatialConflictItem = {
          ...selectedConflict,
          status: resolution,
          resolution_notes: notes,
          resolved_at: new Date().toISOString(),
        };
        setConflicts((prev) =>
          filter === 'ALL'
            ? prev.map((c) =>
                c.conflict_id === mockUpdated.conflict_id ? mockUpdated : c
              )
            : prev.filter((c) => c.conflict_id !== mockUpdated.conflict_id)
        );
        setSelectedConflict(null);
        setBanner(
          `[Mock] ${mockUpdated.conflict_code} marked ${resolution.replace(/_/g, ' ')}.`
        );
      } else {
        const message =
          err instanceof Error ? err.message : 'Unable to resolve conflict.';
        setResolveError(message);
      }
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      <SyncQueuePanel queue={queue} loading={loading} error={queueError} />

      <main className="flex-1 min-w-0 p-4 lg:p-6 overflow-y-auto">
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

        {banner && (
          <div className="mb-4 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between">
            <span>{banner}</span>
            <button
              onClick={() => setBanner(null)}
              className="text-emerald-200 hover:text-white text-[11px] underline ml-3"
            >
              Dismiss
            </button>
          </div>
        )}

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
                  <th className="px-2.5 py-2.5">Conflict / Asset</th>
                  <th className="px-2.5 py-2.5">Offset</th>
                  <th className="px-2.5 py-2.5">Coordinates &amp; Source</th>
                  <th className="px-2.5 py-2.5">Status</th>
                  <th className="px-2.5 py-2.5">Notes / Reason</th>
                  {/* Keep Actions pinned right so Resolve stays visible at 1366px+. */}
                  <th className="sticky right-0 bg-[#131d2e] px-2.5 py-2.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e293b]">
                {conflicts.map((item) => (
                  <tr key={item.conflict_id} className="group hover:bg-[#131d2e]/50">
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <p className="font-mono text-white font-semibold">
                        {item.conflict_code}
                      </p>
                      <p className="font-mono text-emerald-400 text-[11px] font-semibold">
                        {item.asset_code}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {item.asset_type}
                        {item.feeder_code ? ` · ${item.feeder_code}` : ''}
                      </p>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full font-mono text-[11px] font-bold bg-red-500/20 text-red-300 border border-red-500/30">
                        {item.discrepancy_meters.toFixed(2)} m
                      </span>
                      <p className="text-[10px] text-slate-500 mt-1">
                        max {item.tolerance_meters.toFixed(1)} m
                      </p>
                    </td>
                    <td className="px-2.5 py-2.5 text-[11px] whitespace-nowrap">
                      <p className="font-mono text-slate-400">
                        <span className="text-slate-500">GIS: </span>
                        {formatCoordPair(item.legacy_gis.coordinates)}
                      </p>
                      <p className="font-mono text-slate-200 mt-0.5">
                        <span className="text-slate-500">Field: </span>
                        {formatCoordPair(item.field_submission.coordinates)}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {item.field_submission.surveyor}
                        {item.field_submission.device
                          ? ` · ${item.field_submission.device}`
                          : ''}
                      </p>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${statusBadgeClass(
                          item.status
                        )}`}
                      >
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 text-[11px] text-slate-400 min-w-[140px] max-w-[220px] break-words">
                      {item.resolution_notes ?? item.conflict_reason}
                    </td>
                    <td className="sticky right-0 bg-[#0d1522] group-hover:bg-[#131d2e] px-2.5 py-2.5 text-right whitespace-nowrap">
                      {item.status === 'PENDING_RESOLUTION' ? (
                        <button
                          onClick={() => {
                            setResolveError(null);
                            setSelectedConflict(item);
                          }}
                          className="px-2.5 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/45 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold"
                        >
                          Resolve
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-500">
                          {item.resolved_by ?? 'Resolved'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {selectedConflict && (
        <ConflictResolveModal
          conflict={selectedConflict}
          submitting={resolving}
          error={resolveError}
          onClose={() => {
            if (!resolving) setSelectedConflict(null);
          }}
          onResolve={(resolution, notes) =>
            void handleResolveConflict(resolution, notes)
          }
        />
      )}
    </div>
  );
};

export default FieldSurveyHub;