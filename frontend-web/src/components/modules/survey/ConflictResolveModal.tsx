import React, { useState } from 'react';
import { X, CheckCircle2, ShieldCheck, AlertTriangle } from 'lucide-react';
import {
  SpatialConflictItem,
  formatCoordPair,
  formatTimestamp,
} from './surveyTypes';

export type ConflictResolution = 'ACCEPTED_FIELD' | 'KEPT_LEGACY';

interface ConflictResolveModalProps {
  conflict: SpatialConflictItem;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onResolve: (resolution: ConflictResolution, notes: string | null) => void;
}

export const ConflictResolveModal: React.FC<ConflictResolveModalProps> = ({
  conflict,
  submitting,
  error,
  onClose,
  onResolve,
}) => {
  const [notes, setNotes] = useState('');

  const handleAction = (resolution: ConflictResolution) => {
    const trimmed = notes.trim();
    onResolve(resolution, trimmed.length > 0 ? trimmed : null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-2xl rounded-xl border border-[#1e293b] bg-[#0d1522] text-slate-200 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1e293b] px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Resolve {conflict.conflict_code} · {conflict.asset_code}
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {conflict.asset_type}
              {conflict.feeder_code ? ` · ${conflict.feeder_code}` : ''} · Offset{' '}
              <span className="font-mono text-red-300 font-semibold">
                {conflict.discrepancy_meters.toFixed(2)} m
              </span>{' '}
              (tolerance {conflict.tolerance_meters.toFixed(1)} m)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded p-1 text-slate-400 hover:bg-[#1e293b] hover:text-white disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-sky-500/30 bg-[#131d2e] p-3.5 space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider font-semibold text-sky-300">
                Legacy GIS Record
              </p>
              <p className="font-mono text-white">
                {formatCoordPair(conflict.legacy_gis.coordinates)}
              </p>
              <p className="text-slate-400">
                Source: {conflict.legacy_gis.source}
              </p>
              {conflict.legacy_gis.recorded_height_m != null && (
                <p className="text-slate-400">
                  Height: {conflict.legacy_gis.recorded_height_m} m
                </p>
              )}
            </div>

            <div className="rounded-lg border border-emerald-500/30 bg-[#131d2e] p-3.5 space-y-1.5">
              <p className="text-[10px] uppercase tracking-wider font-semibold text-emerald-300">
                Field Submission
              </p>
              <p className="font-mono text-white">
                {formatCoordPair(conflict.field_submission.coordinates)}
              </p>
              <p className="text-slate-400">
                Surveyor: {conflict.field_submission.surveyor}
                {conflict.field_submission.device
                  ? ` · ${conflict.field_submission.device}`
                  : ''}
              </p>
              {conflict.field_submission.accuracy_m != null && (
                <p className="text-slate-400">
                  Accuracy: ±{conflict.field_submission.accuracy_m.toFixed(2)} m
                </p>
              )}
              {conflict.field_submission.measured_height_m != null && (
                <p className="text-slate-400">
                  Height: {conflict.field_submission.measured_height_m} m
                </p>
              )}
              <p className="text-slate-500 text-[11px]">
                Captured: {formatTimestamp(conflict.field_submission.timestamp)}
              </p>
            </div>
          </div>

          {conflict.asset_type === 'POLE' && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              Accepting the field position for a pole also moves mounted switches
              and transformers and recomputes lengths of touching conductors.
            </div>
          )}

          <div>
            <label
              htmlFor="resolution-notes"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Resolution notes (optional · {notes.length}/1000)
            </label>
            <textarea
              id="resolution-notes"
              rows={3}
              maxLength={1000}
              value={notes}
              disabled={submitting}
              onChange={(e) => setNotes(e.target.value.slice(0, 1000))}
              placeholder="e.g. RTK fix confirmed against the base-plate photograph."
              className="w-full rounded-lg border border-[#1e293b] bg-[#090e15] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#1e293b] px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-3 py-2 rounded-lg border border-[#1e293b] bg-[#131d2e] hover:bg-[#1e293b] text-xs font-medium text-slate-200 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleAction('KEPT_LEGACY')}
            disabled={submitting}
            className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {submitting ? 'Saving...' : 'Keep Legacy'}
          </button>
          <button
            type="button"
            onClick={() => handleAction('ACCEPTED_FIELD')}
            disabled={submitting}
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {submitting ? 'Saving...' : 'Accept Field'}
          </button>
        </div>
      </div>
    </div>
  );
};