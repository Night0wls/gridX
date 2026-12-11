import React, { useEffect, useRef } from 'react';
import { X, MapPin } from 'lucide-react';
import type { MaintenanceAsset } from '../../../services/maintenanceService';
import type { ElectricalRule } from '../../../services/electricalRuleService';
import { assessAsset, PRIORITY_LABELS, PRIORITY_COLORS } from '../../../services/maintenancePriorityEngine';
import { evaluateElectricalCompliance } from '../../../services/electricalComplianceEngine';
export type ActionStatus = 'Pending' | 'In Progress' | 'Completed';
interface Props {
  asset: MaintenanceAsset; rules: ElectricalRule[]; sourceLabel: string;
  status: ActionStatus; onStatusChange: (status: ActionStatus) => void;
  onClose: () => void; onLocate: () => void;
}
function number(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : null;
}
export const AssetMaintenanceDrawer: React.FC<Props> = ({asset, rules, sourceLabel, status, onStatusChange, onClose, onLocate}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); };
  }, []);
  const assessment = assessAsset(asset);
  const checks = evaluateElectricalCompliance([asset], rules);
  const rated = number(asset.properties.rated_kva);
  const load = number(asset.properties.current_load_kva);
  const loading = rated !== null && rated > 0 && load !== null ? load / rated * 100 : number(asset.properties.loading_pct);
  const headroom = rated !== null && rated > 0 && load !== null ? rated - load : null;
  const fmt = (n: number | null, unit: string) => n === null ? 'Unavailable' : `${Number(n.toFixed(2))} ${unit}`;
  const coords = asset.geometry.coordinates;
  const canLocate = ['Point','LineString','MultiLineString'].includes(asset.geometry.type) && Array.isArray(coords) && coords.length > 0;
  return <dialog ref={dialog} className="maintenance-drawer" aria-labelledby="maintenance-drawer-title" onCancel={e => {e.preventDefault(); onClose();}}>
    <div className="maintenance-details-heading"><div><p>ASSET MAINTENANCE DETAILS</p><h3 id="maintenance-drawer-title">{asset.code}</h3></div><button type="button" className="maintenance-details-button" aria-label="Close drawer" onClick={onClose}><X size={20}/></button></div>
    <p className="maintenance-data-notice">{sourceLabel}. API data may also be demonstration data.</p>
    <div className="maintenance-details-grid">
      {Object.entries({'Asset ID':asset.id,'Asset type':asset.type,'Voltage':asset.voltage,'Status':asset.status}).map(([label,value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <section><h3>Maintenance priority</h3><strong style={{color:PRIORITY_COLORS[assessment.priority]}}>{PRIORITY_LABELS[assessment.priority]}</strong><p>{assessment.reason}</p></section>
    {asset.type === 'TRANSFORMER' && <section><h3>Transformer capacity</h3><div className="maintenance-details-grid">{Object.entries({'Rated capacity':fmt(rated,'kVA'),[asset.properties.load_source === 'ADMD_ESTIMATE' ? 'Estimated load' : 'Reported load']:fmt(load,'kVA'),'Loading':fmt(loading,'%'),'Calculated headroom':fmt(headroom,'kVA')}).map(([label,value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></section>}
    <section><h3>Electrical compliance</h3>{checks.length === 0 && <p>No applicable checks generated. This does not establish compliance.</p>}{checks.map(check => <div className="maintenance-drawer-check" key={check.ruleId}><strong>{check.ruleName}</strong><p style={{color:check.status === 'VIOLATION' ? '#DC2626' : check.status === 'COMPLIANT' ? '#168264' : '#64748B'}}>{check.status.replace(/_/g,' ')}</p><p>Value: {fmt(check.measuredValue,check.unit)} · Limit: {check.threshold} {check.unit}</p><p>{check.reason}</p></div>)}<p>Voltage-step matching is not evaluated by this engine.</p></section>
    <section><h3>Recommended action</h3><p>{assessment.recommendation}</p><label htmlFor="maintenance-action-status">Maintenance action status</label><select id="maintenance-action-status" value={status} onChange={e => onStatusChange(e.target.value as ActionStatus)}>{(['Pending','In Progress','Completed'] as const).map(s => <option key={s}>{s}</option>)}</select><p>Session-only demonstration status. Not a saved work order or safety clearance.</p></section>
    <button type="button" className="maintenance-refresh-button" disabled={!canLocate} onClick={onLocate}><MapPin size={16}/> Locate on Map</button>
    {!canLocate && <p>Location unavailable.</p>}
    <p className="maintenance-data-notice">Preliminary assessment only. Engineering verification required.</p>
  </dialog>;
};
