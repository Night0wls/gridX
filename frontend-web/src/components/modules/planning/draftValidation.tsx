import React, { useMemo } from 'react';
import { PlannedGridItem, PlanningWireConnection } from './planning';
import type { PlanningFeasibility } from './planningService';
import { evaluateDraftValidation } from './planningValidation';
import './draftValidation.css';

export interface DraftValidationCardProps {
  draftCode?: string;
  checkedLabel?: string;
  items?: PlannedGridItem[];
  wires?: PlanningWireConnection[];
  feasibility?: PlanningFeasibility | null;
  isOpen?: boolean;
  onClose?: () => void;
  onChangeSource?: () => void;
}

export const DraftValidationCard: React.FC<DraftValidationCardProps> = ({
  draftCode = 'PL-024',
  checkedLabel,
  feasibility = null,
  isOpen = true,
  onClose,
  onChangeSource,
}) => {
  const { rules, counts } = useMemo(
    () => evaluateDraftValidation(feasibility),
    [feasibility]
  );

  if (!isOpen) return null;

  return (
    <aside
      className="gx-validation-card"
      aria-label="Draft validation"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="gx-validation-header">
        <div>
          <div className="gx-validation-kicker">ENGINEERING RULE ENGINE</div>
          <h2 className="gx-validation-title">Draft validation</h2>
          <div className="gx-validation-meta">
            {draftCode} • <strong role="status">{feasibility?.overall ?? 'Awaiting results'}</strong>
            {checkedLabel && <> • {checkedLabel}</>}
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close draft validation"
            className="gx-validation-close"
          >
            ×
          </button>
        )}
      </div>

      {!feasibility ? (
        <div className="gx-validation-section gx-rule-detail">
          No feasibility report available. Load or save the draft to check it.
        </div>
      ) : (
        <>
          <div className="gx-validation-summary">
            <div className="gx-summary-tile is-passed">
              <div className="gx-summary-num">{counts.passed}</div>
              <div className="gx-summary-label">Passed</div>
            </div>
            <div className="gx-summary-tile is-warning">
              <div className="gx-summary-num">{counts.warning}</div>
              <div className="gx-summary-label">Warning</div>
            </div>
            <div className="gx-summary-tile is-blocked">
              <div className="gx-summary-num">{counts.blocked}</div>
              <div className="gx-summary-label">Blocked</div>
            </div>
          </div>

          <div className="gx-validation-section">
            <div className="gx-section-heading">Connection rules</div>
            <div className="gx-rule-list">
              {rules.length === 0 && (
                <div className="gx-rule-detail">No applicable checks reported.</div>
              )}
              {rules.map((rule) => (
                <div key={rule.id} className="gx-rule-item">
                  <span
                    className={`gx-rule-icon is-${rule.status}`}
                    aria-hidden="true"
                  >
                    {rule.status === 'passed' && '✓'}
                    {rule.status === 'warning' && '!'}
                    {rule.status === 'blocked' && '×'}
                  </span>
                  <div className="gx-rule-content">
                    <div className="gx-rule-title">{rule.title}</div>
                    <div className="gx-rule-detail">{rule.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="gx-validation-section is-last">
            <div className="gx-capacity-top">
              <span className="gx-section-heading">Capacity impact</span>
              {onChangeSource && (
                <button
                  type="button"
                  onClick={onChangeSource}
                  className="gx-change-source-btn"
                >
                  Change source
                </button>
              )}
            </div>

            <div className="gx-load-figures">
              <span>Added ADMD across draft</span>
              <strong>{feasibility.admd_added_load_kva.toFixed(2)} kVA</strong>
            </div>
            {!feasibility.affected_transformers.length && (
              <div className="gx-rule-detail">No affected transformer reported.</div>
            )}
            {feasibility.affected_transformers.map(tx => (
              <div key={tx.code}>
                <div className="gx-tx-card">
                  <div className="gx-tx-icon" aria-hidden="true">⚡</div>
                  <div className="gx-tx-info">
                    <div className="gx-tx-id">{tx.code}</div>
                    <div className="gx-tx-rating">{tx.rated_kva.toFixed(1)} kVA rated</div>
                  </div>
                  <div className={`gx-tx-delta ${tx.load_status === 'OVERLOADED' ? 'is-overloaded' : ''}`}>
                    {tx.utilization_pct.toFixed(1)}%
                  </div>
                </div>
                <div className="gx-load-figures">
                  <span>ADMD {tx.dynamic_admd_load_kva.toFixed(2)} kVA</span>
                  <strong>Headroom {tx.thermal_headroom_kva.toFixed(2)} kVA</strong>
                </div>
                <div className="gx-load-bar-track" aria-hidden="true">
                  <div className="gx-load-bar-current" style={{ width: Math.min(100, tx.utilization_pct) + '%' }} />
                </div>
                {tx.load_status === 'OVERLOADED' && (
                  <div className="gx-overload-banner">
                    {tx.code} exceeds rated capacity by {Math.max(0, tx.dynamic_admd_load_kva - tx.rated_kva).toFixed(2)} kVA
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </aside>
  );
};

export default DraftValidationCard;
