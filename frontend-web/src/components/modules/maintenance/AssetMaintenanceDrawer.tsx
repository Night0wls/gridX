import { canMapAsset } from '../../../services/maintenanceAssetMapper';
import React, { useEffect, useRef } from 'react';
import { X, MapPin } from 'lucide-react';
import type { MaintenanceAsset } from '../../../services/maintenanceService';

import {
  type MaintenanceAssessment,
  PRIORITY_LABELS,
  PRIORITY_COLORS,
} from '../../../services/maintenancePriorityEngine';

export type ActionStatus = 'Pending' | 'In Progress' | 'Completed';
interface Props {
  asset: MaintenanceAsset;
  assessment: MaintenanceAssessment;
  sourceLabel: string;
  status: ActionStatus;
  onStatusChange: (status: ActionStatus) => void;
  onClose: () => void;
  onLocate: () => void;
}
export const AssetMaintenanceDrawer: React.FC<Props> = ({
  asset,
  assessment,
  sourceLabel,
  status,
  onStatusChange,
  onClose,
  onLocate,
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => {
      node?.close();
    };
  }, []);
  const { checks, capacity } = assessment;
  const fmt = (n: number | null, unit: string) =>
    n === null ? 'Unavailable' : `${Number(n.toFixed(2))} ${unit}`;
  const canLocate = canMapAsset(asset);
  return (
    <dialog
      ref={dialog}
      className="maintenance-drawer"
      aria-labelledby="maintenance-drawer-title"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="maintenance-details-heading">
        <div>
          <p>ASSET MAINTENANCE DETAILS</p>
          <h3 id="maintenance-drawer-title">{asset.code}</h3>
        </div>
        <button
          type="button"
          className="maintenance-details-button"
          aria-label="Close drawer"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      <p className="maintenance-data-notice">{sourceLabel}.</p>
      <div className="maintenance-details-grid">
        {Object.entries({
          'Asset ID': asset.id,
          'Asset type': asset.type,
          Voltage: asset.voltage,
          Status: asset.status,
        }).map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section>
        <h3>Maintenance priority</h3>
        <strong style={{ color: PRIORITY_COLORS[assessment.priority] }}>
          {PRIORITY_LABELS[assessment.priority]}
        </strong>
        <p>{assessment.reason}</p>
      </section>
      {capacity && (
        <section>
          <h3>Transformer capacity</h3>
          <p>{assessment.loadingStatus.replace(/_/g, ' ')}</p>

          <div className="maintenance-details-grid">
            {Object.entries({
              'Rated capacity': fmt(capacity.rated, 'kVA'),
              'Estimated ADMD Load': fmt(capacity.demand, 'kVA'),
              Loading: fmt(capacity.loading, '%'),
              'Calculated headroom': fmt(capacity.headroom, 'kVA'),
            }).map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      <section>
        <h3>Electrical compliance</h3>
        {checks.length === 0 && (
          <p>No applicable checks generated. This does not establish compliance.</p>
        )}
        {checks.map(check => (
          <div className="maintenance-drawer-check" key={check.ruleId}>
            <strong>{check.ruleName}</strong>
            <p>
              {check.active ? 'Active' : 'Disabled'} · {check.severity.replace(/_/g, ' ')}
            </p>
            <p
              style={{
                color:
                  check.status === 'VIOLATION'
                    ? '#DC2626'
                    : check.status === 'COMPLIANT'
                      ? '#168264'
                      : '#64748B',
              }}
            >
              {check.status.replace(/_/g, ' ')}
            </p>
            <p>
              Value: {fmt(check.measuredValue, check.unit)} · Limit: {check.threshold} {check.unit}
            </p>
            <p>{check.reason}</p>
          </div>
        ))}
        <p>Voltage-step matching is not evaluated by this engine.</p>
      </section>
      <section>
        <h3>Recommended action</h3>
        <p>{assessment.recommendation}</p>
        <label htmlFor="maintenance-action-status">Maintenance action status</label>
        <select
          id="maintenance-action-status"
          value={status}
          onChange={e => onStatusChange(e.target.value as ActionStatus)}
        >
          {(['Pending', 'In Progress', 'Completed'] as const).map(s => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <p>Session-only demonstration status. Not a saved work order or safety clearance.</p>
      </section>
      <button
        type="button"
        className="maintenance-refresh-button"
        disabled={!canLocate}
        onClick={onLocate}
      >
        <MapPin size={16} /> Locate on Map
      </button>
      {!canLocate && <p>Map display unavailable for this asset.</p>}
      <p className="maintenance-data-notice">
        Preliminary assessment only. Engineering verification required.
      </p>
    </dialog>
  );
};
