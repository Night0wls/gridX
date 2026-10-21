/**
 * ============================================================================
 * MODULE 2: MOBILE FIELD SURVEY CLIENT & OFFLINE SYNC PROTOCOL
 * ============================================================================
 * Lead Developer : P.A.G.N. Gunathunga (Gimhana) - 244070J
 * Sprint Stories : FE-M2-1, FE-M2-2, FE-M2-3 (13 Story Points)
 * Design Reference: docs/figma_prototypes/fig_6_2_mobile_field_survey.png (Figure 6.2)
 */

import React, { useState } from 'react';
import { Smartphone, RefreshCw, Navigation, MapPin } from 'lucide-react';
import { INITIAL_CONFLICTS } from '../../../services/mockData';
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
    client_id: "sq-101",
    entity_type: "POLE",
    payload: { code: "P-106", lat: 6.7984, lng: 79.9013 },
    sync_status: "PENDING"
  },
  {
    client_id: "sq-102",
    entity_type: "METER",
    payload: { code: "MTR-904", lat: 6.7978, lng: 79.9007 },
    sync_status: "PENDING"
  },
  {
    client_id: "sq-103",
    entity_type: "POLE",
    payload: { code: "P-102", lat: 6.79724, lng: 79.90013 },
    sync_status: "CONFLICT"
  }
];

export const FieldSurveyHub: React.FC = () => {
  const [queue, setQueue] = useState<SurveyQueueItem[]>(DEFAULT_QUEUE);
  const [isSyncing, setIsSyncing] = useState(false);

  const pendingCount = queue.filter((item: SurveyQueueItem) => item.sync_status === 'PENDING').length;
  const conflictCount = queue.filter((item: SurveyQueueItem) => item.sync_status === 'CONFLICT').length;

  const handleSyncNow = () => {
    // TODO [FE-M2-3]: Connect api.batchSync()
    setIsSyncing(true);
    setTimeout(() => {
      setQueue((prev: SurveyQueueItem[]) =>
        prev.map((item: SurveyQueueItem) => ({ ...item, sync_status: 'SYNCED' }))
      );
      setIsSyncing(false);
    }, 800);
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      {/* Left Mobile Device Emulation / Telemetry (Figma Figure 6.2 Mobile Frame) */}
      <div className="w-96 border-r border-[#1e293b] bg-[#0d1522] p-6 flex flex-col items-center justify-between">
        <div className="w-full">
          <div className="flex items-center gap-2 pb-3 border-b border-[#1e293b] mb-4">
            <Smartphone className="w-5 h-5 text-emerald-400" />
            <h2 className="font-semibold text-white tracking-wide">Mobile Survey Client</h2>
          </div>

          {/* GNSS Accuracy Badge */}
          <div className="bg-[#131d2e] border border-emerald-500/30 p-3 rounded mb-4 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Navigation className="w-4 h-4 text-emerald-400" />
              <span className="text-white font-medium">GNSS Hardware Lock</span>
            </div>
            <span className="font-mono text-emerald-400 font-bold">±2.4 m</span>
          </div>

          {/* Mobile Frame Simulation Container */}
          <div className="w-full border-2 border-slate-700 rounded-2xl p-4 bg-[#090e15] text-center shadow-xl">
            <span className="text-[10px] text-slate-500 uppercase tracking-widest block mb-2">
              Field Collector UI Shell
            </span>
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto mb-3 border border-emerald-500/30">
              <MapPin className="w-6 h-6 text-emerald-400" />
            </div>
            <h4 className="font-bold text-white text-sm mb-1">Digitize New Asset</h4>
            <p className="text-xs text-slate-400 mb-4">
              Touch-optimized form for recording spun concrete poles and consumer meters.
            </p>

            <button
              onClick={handleSyncNow}
              disabled={isSyncing || pendingCount === 0}
              className="w-full py-2 px-3 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 font-semibold text-xs text-white flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Synchronizing...' : `Sync Queue (${pendingCount})`}
            </button>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3 w-full text-center">
          Assigned to: <span className="text-slate-300">Gimhana (244070J)</span>
        </div>
      </div>

      {/* Main Queue & Conflict Resolution Ledger (Figma Figure 6.2 Right Sync Queue) */}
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

        {/* TODO [FE-M2-2]: Conflict Resolution Modal / Table */}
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
              {queue.map((item: SurveyQueueItem) => (
                <tr key={item.client_id} className="hover:bg-[#131d2e]/50">
                  <td className="p-3 font-mono text-slate-400">{item.client_id}</td>
                  <td className="p-3 font-semibold text-white">{item.entity_type}</td>
                  <td className="p-3 font-mono text-emerald-400">{item.payload.code}</td>
                  <td className="p-3 font-mono text-slate-400">
                    {item.payload.lat.toFixed(4)}° N, {item.payload.lng.toFixed(4)}° E
                  </td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      item.sync_status === 'SYNCED' ? 'bg-emerald-500/20 text-emerald-400' :
                      item.sync_status === 'CONFLICT' ? 'bg-red-500/20 text-red-400' :
                      'bg-amber-500/20 text-amber-400'
                    }`}>
                      {item.sync_status}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    {item.sync_status === 'CONFLICT' ? (
                      <button className="px-2 py-1 bg-red-600/30 text-red-300 hover:bg-red-600/50 rounded font-semibold text-[10px]">
                        Resolve Offset (&gt;3.0m)
                      </button>
                    ) : (
                      <span className="text-slate-500 text-[10px]">Ready</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
export default FieldSurveyHub;
