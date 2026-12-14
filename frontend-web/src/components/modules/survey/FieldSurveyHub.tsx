
/**
 * ============================================================================
 * MODULE 2: MOBILE FIELD SURVEY CLIENT & OFFLINE SYNC PROTOCOL
 * ============================================================================
 * Lead Developer : P.A.G.N. Gunathunga (Gimhana) - 244070J
 * Sprint Stories : FE-M2-1, FE-M2-2, FE-M2-3 (13 Story Points)
 * Design Reference: docs/figma_prototypes/fig_6_2_mobile_field_survey.png (Figure 6.2)
 */

import React, { useState } from 'react';
import {
  Smartphone,
  RefreshCw,
  Navigation,
  MapPin,
  AlertTriangle
} from 'lucide-react';

import { api } from '../../../services/api';

interface SurveyQueueItem {
  client_id: string;
  entity_type: string;
  payload: {
    code: string;
    lat: number;
    lng: number;
  };
  sync_status: 'PENDING' | 'SYNCED' | 'CONFLICT';
}

const DEFAULT_QUEUE: SurveyQueueItem[] = [
  {
    client_id: 'sq-101',
    entity_type: 'POLE',
    payload: { code: 'P-106', lat: 6.7984, lng: 79.9013 },
    sync_status: 'PENDING'
  },
  {
    client_id: 'sq-102',
    entity_type: 'METER',
    payload: { code: 'MTR-904', lat: 6.7978, lng: 79.9007 },
    sync_status: 'PENDING'
  },
  {
    client_id: 'sq-103',
    entity_type: 'POLE',
    payload: { code: 'P-102', lat: 6.79724, lng: 79.90013 },
    sync_status: 'CONFLICT'
  }
];

export const FieldSurveyHub: React.FC = () => {
  const [queue, setQueue] = useState<SurveyQueueItem[]>(DEFAULT_QUEUE);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const pendingCount = queue.filter(
    item => item.sync_status === 'PENDING'
  ).length;

  const conflictCount = queue.filter(
    item => item.sync_status === 'CONFLICT'
  ).length;

  const handleSyncNow = async () => {
    if (isSyncing || pendingCount === 0) return;

    setIsSyncing(true);
    setSyncError(null);
    setSyncMessage(null);

    try {
      const pendingRecords = queue.filter(
        item => item.sync_status === 'PENDING'
      );

      // Convert frontend queue fields into the backend API schema.
      const records = pendingRecords.map(item => ({
        client_id: item.client_id,
        asset_type: item.entity_type,
        code: item.payload.code,
        latitude: item.payload.lat,
        longitude: item.payload.lng,
        accuracy_meters: 0.8,
        notes: '',
        photo_exif_verified: true
      }));

      const result = await api.submitBatchSync(records);

      // Do not mark records as synced when the API uses mock fallback.
      if (result.source !== 'server') {
        throw new Error(
          result.data.message ||
          'Backend unavailable. Records remain in the local survey queue.'
        );
      }

      const successfulInserts = result.data.successful_inserts;

      if (
        result.data.status !== 'COMPLETED' ||
        typeof successfulInserts !== 'number' ||
        successfulInserts < pendingRecords.length
      ) {
        throw new Error(
          'The server did not confirm that all records were successfully synced.'
        );
      }

      const syncedIds = new Set(
        pendingRecords.map(item => item.client_id)
      );

      setQueue(previous =>
        previous.map(item =>
          syncedIds.has(item.client_id)
            ? { ...item, sync_status: 'SYNCED' }
            : item
        )
      );

      setSyncMessage(
        `${successfulInserts} survey record(s) successfully synced with the backend.`
      );

    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'An unexpected synchronization error occurred.';

      setSyncError(message);

    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">

      {/* Left Mobile Device Emulation / Telemetry */}
      <div className="w-96 border-r border-[#1e293b] bg-[#0d1522] p-6 flex flex-col items-center justify-between">
        <div className="w-full">

          <div className="flex items-center gap-2 pb-3 border-b border-[#1e293b] mb-4">
            <Smartphone className="w-5 h-5 text-emerald-400" />
            <h2 className="font-semibold text-white tracking-wide">
              Mobile Survey Client
            </h2>
          </div>

          {/* GNSS Accuracy Badge */}
          <div className="bg-[#131d2e] border border-emerald-500/30 p-3 rounded mb-4 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-emerald-400" />
              <span className="text-white font-medium">
                GNSS Hardware Lock
              </span>
            </div>

            <span className="font-mono text-emerald-400 font-bold">
              ±2.4 m
            </span>
          </div>

          {/* Mobile Frame Simulation */}
          <div className="w-full border-2 border-slate-700 rounded-2xl p-4 bg-[#090e15] text-center shadow-xl">

            <span className="text-[10px] text-slate-500 uppercase tracking-widest block mb-2">
              Field Collector UI Shell
            </span>

            <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto mb-3 border border-emerald-500/30">
              <MapPin className="w-6 h-6 text-emerald-400" />
            </div>

            <h4 className="font-bold text-white text-sm mb-1">
              Digitize New Asset
            </h4>

            <p className="text-xs text-slate-400 mb-4">
              Touch-optimized form for recording spun concrete poles and consumer meters.
            </p>

            <button
              onClick={handleSyncNow}
              disabled={isSyncing || pendingCount === 0}
              className="w-full py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 font-semibold text-xs text-white flex items-center justify-center gap-2 transition"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isSyncing ? 'animate-spin' : ''
                }`}
              />

              {isSyncing
                ? 'Synchronizing...'
                : syncError
                  ? `Retry Sync (${pendingCount})`
                  : `Sync Queue (${pendingCount})`}
            </button>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3 w-full text-center">
          Assigned to:{' '}
          <span className="text-slate-300">
            Gimhana (244070J)
          </span>
        </div>
      </div>

      {/* Main Queue & Conflict Resolution Ledger */}
      <div className="flex-1 p-6 overflow-y-auto">

        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <RefreshCw className="w-6 h-6 text-emerald-400" />
              Offline Staging Queue & Conflict Reconciliation
            </h1>

            <p className="text-xs text-slate-400 mt-1">
              Field survey records captured offline on Flutter mobile client awaiting central GIS ingestion.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-full text-xs font-mono">
              PENDING: {pendingCount}
            </span>

            {conflictCount > 0 && (
              <span className="px-3 py-1 bg-red-500/20 text-red-300 border border-red-500/30 rounded-full text-xs font-mono">
                CONFLICTS: {conflictCount}
              </span>
            )}
          </div>
        </div>

        {/* Synchronization Error */}
        {syncError && (
          <div className="mb-4 p-4 rounded-lg border border-red-500/30 bg-red-500/10">
            <div className="flex items-center gap-2 text-red-400 font-semibold text-sm">
              <AlertTriangle className="w-4 h-4" />
              Synchronization Failed
            </div>

            <p className="text-xs text-red-300 mt-2">
              {syncError}
            </p>

            <p className="text-xs text-slate-400 mt-2">
              Your survey records are still in the local queue. Please retry when the backend is available.
            </p>

            <button
              onClick={handleSyncNow}
              disabled={isSyncing || pendingCount === 0}
              className="mt-3 px-3 py-2 rounded bg-red-600/30 hover:bg-red-600/50 disabled:opacity-40 text-red-200 text-xs font-semibold"
            >
              Retry Synchronization
            </button>
          </div>
        )}

        {/* Successful Synchronization */}
        {syncMessage && (
          <div className="mb-4 p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
            <p className="text-sm text-emerald-400 font-semibold">
              Synchronization Successful
            </p>

            <p className="text-xs text-emerald-300 mt-1">
              {syncMessage}
            </p>
          </div>
        )}

        {/* Queue Table */}
        <div className="bg-[#0d1522] border border-[#1e293b] rounded-lg overflow-hidden">

          <table className="w-full text-left text-xs text-slate-300">

            <thead className="bg-[#131d2e] border-b border-[#1e293b] text-slate-400 uppercase font-semibold text-[10px]">
              <tr>
                <th className="p-3">Client Queue ID</th>
                <th className="p-3">Asset Type</th>
                <th className="p-3">Captured Code</th>
                <th className="p-3">GNSS Coordinates</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#1e293b]">

              {queue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    <div className="flex flex-col items-center gap-2">
                      <RefreshCw className="w-6 h-6 text-slate-500" />

                      <span className="font-semibold text-white">
                        Queue is empty
                      </span>

                      <span>
                        There are no survey records waiting for synchronization.
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                queue.map((item: SurveyQueueItem) => (
                  <tr
                    key={item.client_id}
                    className="hover:bg-[#131d2e]/50"
                  >
                    <td className="p-3 font-mono text-slate-400">
                      {item.client_id}
                    </td>

                    <td className="p-3 font-semibold text-white">
                      {item.entity_type}
                    </td>

                    <td className="p-3 font-mono text-emerald-400">
                      {item.payload.code}
                    </td>

                    <td className="p-3 font-mono text-slate-400">
                      {item.payload.lat.toFixed(4)}° N,{' '}
                      {item.payload.lng.toFixed(4)}° E
                    </td>

                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          item.sync_status === 'SYNCED'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : item.sync_status === 'CONFLICT'
                              ? 'bg-red-500/20 text-red-400'
                              : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {item.sync_status}
                      </span>
                    </td>

                    <td className="p-3 text-right">
                      {item.sync_status === 'CONFLICT' ? (
                        <button
                          disabled
                          className="px-2 py-1 bg-red-600/30 text-red-300 rounded font-semibold text-[10px] opacity-70"
                        >
                          Resolve Offset (&gt;3.0m)
                        </button>
                      ) : (
                        <span className="text-slate-500 text-[10px]">
                          Ready
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}

            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default FieldSurveyHub;
