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

type RuleStatus = 'passed' | 'warning' | 'blocked';

function statusFor(
  feasibility: PlanningFeasibility,
  codes: string[]
): RuleStatus {
  const matches = feasibility.violations.filter((violation) =>
    codes.includes(violation.rule_code)
  );
  if (matches.some((violation) => violation.severity === 'BLOCK_ERROR')) {
    return 'blocked';
  }
  if (matches.some((violation) => violation.severity === 'WARNING_NOTICE')) {
    return 'warning';
  }
  return 'passed';
}

export const DraftValidationCard: React.FC<DraftValidationCardProps> = ({
  draftCode = 'PL-024',
  checkedLabel = 'Checked just now',
  items = [],
  wires = [],
  feasibility = null,
  isOpen = true,
  onClose,
  onChangeSource,
}) => {
  const { rules, capacity, counts } = useMemo(
    () => evaluateDraftValidation(feasibility),
    [feasibility]
  );

  if (!isOpen) return null;

  const currentBarWidth =
    capacity.ratedKva > 0
      ? Math.min(100, (capacity.baselineLoadKva / capacity.ratedKva) * 100)
      : 0;
  const rawDeltaWidth =
    capacity.ratedKva > 0 && capacity.deltaKva > 0
      ? Math.max(4, (capacity.deltaKva / capacity.ratedKva) * 100)
      : 0;
  const deltaBarWidth = Math.min(
    Math.max(0, 100 - currentBarWidth),
    rawDeltaWidth
  );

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
            {draftCode} • {checkedLabel}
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

        <div className="gx-tx-card">
          <div className="gx-tx-icon" aria-hidden="true">
            ⚡
          </div>
          <div className="gx-tx-info">
            <div className="gx-tx-id">{capacity.transformerId}</div>
            <div className="gx-tx-rating">{capacity.ratingLabel}</div>
          </div>
          <div
            className={`gx-tx-delta ${
              capacity.exceedsByKva > 0 ? 'is-overloaded' : ''
            }`}
          >
            +{capacity.deltaKva.toFixed(1)} kVA
          </div>
        </div>

        <div className="gx-load-figures">
          <span>Current load {capacity.baselineLoadKva.toFixed(1)} kVA</span>
          <strong>With proposal {capacity.proposedLoadKva.toFixed(1)} kVA</strong>
        </div>

        <div className="gx-load-bar-track" aria-hidden="true">
          <div
            className="gx-load-bar-current"
            style={{ width: `${currentBarWidth}%` }}
          />
          <div
            className="gx-load-bar-delta"
            style={{ width: `${deltaBarWidth}%` }}
          />
        </div>

        {capacity.exceedsByKva > 0 && (
          <div className="gx-overload-banner">
            Projected loading: {capacity.loadPercentage.toFixed(1)}% • Exceeds safe
            operating capacity by {capacity.exceedsByKva.toFixed(1)} kVA
          </div>
        )}
      </div>
    </aside>
  );
};

export default DraftValidationCard;
