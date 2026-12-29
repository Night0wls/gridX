import React from 'react';
import {
  Smartphone,
  Navigation,
  BatteryCharging,
  Clock,
} from 'lucide-react';
import {
  IS_MOCK_MODE,
  SyncQueueResponse,
  formatTimestamp,
} from './surveyTypes';

interface SyncQueuePanelProps {
  queue: SyncQueueResponse | null;
  loading: boolean;
  error: string | null;
}

export const SyncQueuePanel: React.FC<SyncQueuePanelProps> = ({
  queue,
  loading,
  error,
}) => {
  const pendingCount = queue?.pending_conflicts ?? 0;
  const syncHealth = queue?.sync_health ?? 'OPTIMAL';
  const surveyors = queue?.surveyors ?? [];

  return (
    <aside className="w-72 2xl:w-80 shrink-0 border-r border-[#1e293b] bg-[#0d1522] p-4 flex flex-col justify-between overflow-y-auto">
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
            Mock fallback enabled (VITE_MOCK_MODE=true).
          </div>
        )}

        {error && (
          <div className="mb-3 px-3 py-2 rounded bg-red-500/10 border border-red-500/30 text-[11px] text-red-300">
            {error}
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
        <span className="font-mono text-amber-300">Pending: {pendingCount}</span>
      </div>
    </aside>
  );
};