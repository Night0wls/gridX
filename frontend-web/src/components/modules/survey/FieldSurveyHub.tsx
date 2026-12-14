
/**
 * ============================================================================
 * MODULE 2: MOBILE FIELD SURVEY CLIENT & OFFLINE SYNC PROTOCOL
 * ============================================================================
 * Lead Developer : P.A.G.N. Gunathunga (Gimhana) - 244070J
 * Sprint Stories : FE-M2-1, FE-M2-2, FE-M2-3 (13 Story Points)
 * Design Reference: docs/figma_prototypes/fig_6_2_mobile_field_survey.png (Figure 6.2)
 */

import React, { useEffect, useState } from 'react';
import {
  Smartphone,
  RefreshCw,
  Navigation,
  MapPin,
  AlertTriangle,
  X,
  CheckCircle2
} from 'lucide-react';

import { api } from '../../../services/api';
import { SpatialConflict } from '../../../types';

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

const CONFLICT_TOLERANCE_METERS = 3.0;

export const FieldSurveyHub: React.FC = () => {
  const [queue, setQueue] = useState<SurveyQueueItem[]>(DEFAULT_QUEUE);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Part 7: Spatial conflict state
  const [conflicts, setConflicts] = useState<SpatialConflict[]>([]);
  const [isLoadingConflicts, setIsLoadingConflicts] = useState(true);
  const [conflictLoadError, setConflictLoadError] = useState<string | null>(null);
  const [selectedConflict, setSelectedConflict] =
    useState<SpatialConflict | null>(null);
  const [resolutionMessage, setResolutionMessage] =
    useState<string | null>(null);

  // Load spatial conflicts from the backend API.
  useEffect(() => {
    let isMounted = true;

    const loadConflicts = async () => {
      setIsLoadingConflicts(true);
      setConflictLoadError(null);

      try {
        const data = await api.getConflicts();

        if (isMounted) {
          setConflicts(data);
        }
      } catch (error) {
        if (isMounted) {
          setConflictLoadError(
            error instanceof Error
              ? error.message
              : 'Unable to load spatial conflicts.'
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingConflicts(false);
        }
      }
    };

    loadConflicts();

    return () => {
      isMounted = false;
    };
  }, []);

  const pendingCount = queue.filter(
    item => item.sync_status === 'PENDING'
  ).length;

  const pendingConflicts = conflicts.filter(
    conflict =>
      conflict.status === 'PENDING_RESOLUTION' &&
      conflict.discrepancy_meters > CONFLICT_TOLERANCE_METERS
  );

  const conflictCount = pendingConflicts.length;

  // Part 6: Real batch synchronization.
  const handleSyncNow = async () => {
    if (isSyncing || pendingCount === 0) return;

    setIsSyncing(true);
    setSyncError(null);
    setSyncMessage(null);

    try {
      const pendingRecords = queue.filter(
        item => item.sync_status === 'PENDING'
      );

      // Frontend uses lat/lng.
      // Backend API expects latitude/longitude.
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

      // Do not mark records as synced when using mock fallback.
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
      setSyncError(
        error instanceof Error
          ? error.message
          : 'An unexpected synchronization error occurred.'
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Part 7: Resolve a spatial conflict locally.
  const handleConflictResolution = (
    decision: 'ACCEPTED_FIELD' | 'KEPT_LEGACY'
  ) => {
    if (!selectedConflict) return;

    const resolvedConflictId = selectedConflict.conflict_id;

    setConflicts(previous =>
      previous.map(conflict =>
        conflict.conflict_id === resolvedConflictId
          ? { ...conflict, status: decision }
          : conflict
      )
    );

    const decisionText =
      decision === 'ACCEPTED_FIELD'
        ? 'Field survey coordinates accepted'
        : 'Existing legacy GIS coordinates retained';

    setResolutionMessage(
      `${selectedConflict.asset_code}: ${decisionText}.`
    );

    setSelectedConflict(null);
  };

  const getConflictStatusLabel = (conflict: SpatialConflict | undefined) => {
    if (!conflict) return 'CONFLICT';

    switch (conflict.status) {
      case 'ACCEPTED_FIELD':
        return 'ACCEPTED FIELD';

      case 'KEPT_LEGACY':
        return 'KEPT EXISTING';

      default:
        return 'PENDING RESOLUTION';
    }
  };

  const getConflictStatusClass = (conflict: SpatialConflict | undefined) => {
    if (!conflict || conflict.status === 'PENDING_RESOLUTION') {
      return 'bg-red-500/20 text-red-400';
    }

    return 'bg-emerald-500/20 text-emerald-400';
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

        {/* Conflict Resolution Message */}
        {resolutionMessage && (
          <div className="mb-4 p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
            <p className="text-sm text-emerald-400 font-semibold">
              Conflict Decision Recorded Locally
            </p>

            <p className="text-xs text-emerald-300 mt-1">
              {resolutionMessage}
            </p>

            <p className="text-[11px] text-slate-400 mt-2">
              This decision is held in the current screen state and is not saved to the backend.
            </p>
          </div>
        )}

        {/* Conflict Loading Error */}
        {conflictLoadError && (
          <div className="mb-4 p-3 rounded border border-red-500/30 bg-red-500/10 text-xs text-red-300">
            Unable to load conflicts: {conflictLoadError}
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
                queue.map(item => {
                  const conflict = conflicts.find(
                    entry => entry.asset_code === item.payload.code
                  );

                  const isUnresolvedConflict =
                    conflict?.status === 'PENDING_RESOLUTION' &&
                    conflict.discrepancy_meters > CONFLICT_TOLERANCE_METERS;

                  return (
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
                        {item.sync_status === 'CONFLICT' ? (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${getConflictStatusClass(conflict)}`}
                          >
                            {getConflictStatusLabel(conflict)}
                          </span>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              item.sync_status === 'SYNCED'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : 'bg-amber-500/20 text-amber-400'
                            }`}
                          >
                            {item.sync_status}
                          </span>
                        )}
                      </td>

                      <td className="p-3 text-right">
                        {item.sync_status === 'CONFLICT' ? (
                          <button
                            onClick={() => {
                              if (conflict && isUnresolvedConflict) {
                                setSelectedConflict(conflict);
                              }
                            }}
                            disabled={
                              isLoadingConflicts ||
                              !isUnresolvedConflict
                            }
                            className="px-2 py-1 bg-red-600/30 text-red-300 hover:bg-red-600/50 disabled:opacity-40 disabled:cursor-not-allowed rounded font-semibold text-[10px]"
                          >
                            {isLoadingConflicts
                              ? 'Loading...'
                              : isUnresolvedConflict
                                ? `Resolve Offset (> ${CONFLICT_TOLERANCE_METERS}m)`
                                : 'View Decision'}
                          </button>
                        ) : (
                          <span className="text-slate-500 text-[10px]">
                            Ready
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}

            </tbody>
          </table>
        </div>

        {/* Spatial Conflict Summary */}
        <div className="mt-5 bg-[#0d1522] border border-[#1e293b] rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Spatial Conflict Summary
            </h2>

            <span className="text-[10px] text-slate-400">
              Tolerance: {CONFLICT_TOLERANCE_METERS.toFixed(1)} m
            </span>
          </div>

          {isLoadingConflicts ? (
            <p className="text-xs text-slate-400">
              Loading spatial conflicts...
            </p>
          ) : conflicts.length === 0 ? (
            <p className="text-xs text-slate-400">
              No spatial conflicts were returned by the API.
            </p>
          ) : (
            <div className="space-y-2">
              {conflicts.map(conflict => (
                <div
                  key={conflict.conflict_id}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <span className="text-white font-semibold">
                      {conflict.asset_code}
                    </span>

                    <span className="text-slate-400 ml-2">
                      {conflict.discrepancy_meters.toFixed(2)} m discrepancy
                    </span>
                  </div>

                  <span
                    className={`px-2 py-1 rounded text-[10px] font-semibold ${
                      conflict.status === 'PENDING_RESOLUTION'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {getConflictStatusLabel(conflict)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Part 7: Spatial Conflict Resolution Modal */}
      {selectedConflict && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setSelectedConflict(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="conflict-modal-title"
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-[#334155] bg-[#0d1522] shadow-2xl"
            onClick={event => event.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#1e293b] p-5">
              <div>
                <div className="flex items-center gap-2 text-red-400 text-xs font-semibold uppercase">
                  <AlertTriangle className="w-4 h-4" />
                  Spatial Conflict Detected
                </div>

                <h2
                  id="conflict-modal-title"
                  className="text-lg font-bold text-white mt-2"
                >
                  Resolve {selectedConflict.asset_code}
                </h2>

                <p className="text-xs text-slate-400 mt-1">
                  {selectedConflict.asset_type} · {selectedConflict.feeder_code}
                </p>
              </div>

              <button
                onClick={() => setSelectedConflict(null)}
                className="p-2 rounded hover:bg-[#1e293b] text-slate-400 hover:text-white"
                aria-label="Close conflict modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">

              {/* Discrepancy */}
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4">
                <p className="text-xs text-red-300 font-semibold uppercase">
                  Spatial Discrepancy
                </p>

                <div className="flex items-end gap-2 mt-1">
                  <span className="text-3xl font-bold text-red-400">
                    {selectedConflict.discrepancy_meters.toFixed(2)}
                  </span>

                  <span className="text-sm text-red-300 mb-1">
                    metres
                  </span>
                </div>

                <p className="text-xs text-slate-300 mt-2">
                  Allowed tolerance: {CONFLICT_TOLERANCE_METERS.toFixed(1)} m.
                  This discrepancy exceeds the permitted threshold.
                </p>

                <p className="text-xs text-slate-400 mt-2">
                  {selectedConflict.conflict_reason}
                </p>
              </div>

              {/* Coordinate Comparison */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">

                {/* Legacy GIS */}
                <div className="rounded-lg border border-[#334155] bg-[#131d2e] p-4">
                  <h3 className="text-sm font-semibold text-white">
                    Existing Legacy GIS
                  </h3>

                  <p className="text-[11px] text-slate-400 mt-1">
                    {selectedConflict.legacy_gis.source}
                  </p>

                  <div className="mt-4 space-y-2 text-xs">
                    <p className="text-slate-400">
                      Longitude
                    </p>

                    <p className="font-mono text-white">
                      {selectedConflict.legacy_gis.coordinates[0].toFixed(6)}
                    </p>

                    <p className="text-slate-400">
                      Latitude
                    </p>

                    <p className="font-mono text-white">
                      {selectedConflict.legacy_gis.coordinates[1].toFixed(6)}
                    </p>

                    <p className="text-slate-400 pt-2">
                      Recorded height
                    </p>

                    <p className="text-white">
                      {selectedConflict.legacy_gis.recorded_height_m.toFixed(2)} m
                    </p>
                  </div>
                </div>

                {/* Field Submission */}
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <h3 className="text-sm font-semibold text-emerald-300">
                    Field Survey Submission
                  </h3>

                  <p className="text-[11px] text-slate-400 mt-1">
                    Captured field evidence
                  </p>

                  <div className="mt-4 space-y-2 text-xs">
                    <p className="text-slate-400">
                      Longitude
                    </p>

                    <p className="font-mono text-white">
                      {selectedConflict.field_submission.coordinates[0].toFixed(6)}
                    </p>

                    <p className="text-slate-400">
                      Latitude
                    </p>

                    <p className="font-mono text-white">
                      {selectedConflict.field_submission.coordinates[1].toFixed(6)}
                    </p>

                    <p className="text-slate-400 pt-2">
                      Measured height
                    </p>

                    <p className="text-white">
                      {selectedConflict.field_submission.measured_height_m.toFixed(2)} m
                    </p>
                  </div>
                </div>
              </div>

              {/* Survey Evidence */}
              <div className="rounded-lg border border-[#1e293b] p-4">
                <h3 className="text-sm font-semibold text-white mb-3">
                  Field Survey Evidence
                </h3>

                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="text-slate-400">Surveyor</p>
                    <p className="text-white mt-1">
                      {selectedConflict.field_submission.surveyor}
                    </p>
                  </div>

                  <div>
                    <p className="text-slate-400">GNSS Device</p>
                    <p className="text-white mt-1">
                      {selectedConflict.field_submission.device}
                    </p>
                  </div>

                  <div>
                    <p className="text-slate-400">GNSS Accuracy</p>
                    <p className="text-emerald-300 mt-1">
                      ±{selectedConflict.field_submission.accuracy_m.toFixed(2)} m
                    </p>
                  </div>

                  <div>
                    <p className="text-slate-400">Photo Verification</p>
                    <p className={`mt-1 font-semibold ${
                      selectedConflict.field_submission.photo_verified
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}>
                      {selectedConflict.field_submission.photo_verified
                        ? 'Verified'
                        : 'Not Verified'}
                    </p>
                  </div>

                  <div className="col-span-2">
                    <p className="text-slate-400">Submission Timestamp</p>
                    <p className="text-white mt-1">
                      {new Date(
                        selectedConflict.field_submission.timestamp
                      ).toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>

              {/* Decision Explanation */}
              <div className="rounded-lg bg-[#131d2e] p-3">
                <p className="text-xs text-slate-300">
                  Choose which coordinate record should be retained for this
                  asset. Accept Field uses the field survey submission;
                  Keep Existing retains the legacy GIS record.
                </p>
              </div>

              {/* Resolution Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() =>
                    handleConflictResolution('ACCEPTED_FIELD')
                  }
                  className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-3 text-sm font-semibold text-white transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Accept Field
                </button>

                <button
                  onClick={() =>
                    handleConflictResolution('KEPT_LEGACY')
                  }
                  className="flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-700/50 hover:bg-slate-700 px-4 py-3 text-sm font-semibold text-white transition"
                >
                  <MapPin className="w-4 h-4" />
                  Keep Existing
                </button>
              </div>

              <p className="text-[11px] text-slate-500 text-center">
                This decision updates the current frontend session only.
                It is not persisted by the backend.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FieldSurveyHub;
