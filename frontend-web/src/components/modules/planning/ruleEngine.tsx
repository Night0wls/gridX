import React from 'react';
import './ruleEngine.css';
import {
  DraftApprovalStatus,
  TransformerCapacitySummary,
  ValidationRuleResult,
} from './planning';

export interface RuleEnginePanelProps {
  draftCode: string;
  draftStatus: DraftApprovalStatus;
  draftItemCount: number;
  counts: { passed: number; warning: number; blocked: number };
  rules: ValidationRuleResult[];
  capacity: TransformerCapacitySummary;
  onSubmitToChiefEngineer: () => void;
  onChiefEngineerApprove: () => void;
  onClosePanel?: () => void;
}

export const RuleEnginePanel: React.FC<RuleEnginePanelProps> = ({
  draftCode,
  draftStatus,
  draftItemCount,
  counts,
  rules,
  capacity,
  onSubmitToChiefEngineer,
  onChiefEngineerApprove,
  onClosePanel,
}) => {
  const meterWidth = Math.min(100, capacity.loadPercentage);
  const hasOverload = capacity.exceedsByKva > 0;
  const canSubmit = counts.blocked === 0 && draftItemCount > 0;

  return (
    <aside
      className="gx-rules-panel"
      aria-label="Engineering Rule Engine Draft Validation"
    >
      <div className="gx-rules-header">
        <div>
          <div className="gx-rules-kicker">ENGINEERING RULE ENGINE</div>
          <h2 className="gx-rules-title">Draft validation</h2>
          <div className="gx-rules-meta">
            {draftCode} • Status:{' '}
            <strong>{draftStatus.replace(/_/g, ' ')}</strong>
          </div>
        </div>

        {onClosePanel && (
          <button
            type="button"
            onClick={onClosePanel}
            className="gx-rules-close-btn"
            aria-label="Close draft validation panel"
          >
            ×
          </button>
        )}
      </div>

      {/* Passed / Warning / Blocked Summary */}
      <div className="gx-rules-counts">
        <div className="gx-rules-count-card is-passed">
          <div className="gx-rules-count-num">{counts.passed}</div>
          <div className="gx-rules-count-label">Passed</div>
        </div>

        <div className="gx-rules-count-card is-warning">
          <div className="gx-rules-count-num">{counts.warning}</div>
          <div className="gx-rules-count-label">Warning</div>
        </div>

        <div className="gx-rules-count-card is-blocked">
          <div className="gx-rules-count-num">{counts.blocked}</div>
          <div className="gx-rules-count-label">Blocked</div>
        </div>
      </div>

      {/* Connection Rules Checklist */}
      <div className="gx-rules-section">
        <div className="gx-rules-section-title">Connection rules</div>

        <div className="gx-rules-list">
          {rules.map((rule) => (
            <div key={rule.id} className={`gx-rules-item is-${rule.status}`}>
              <span
                className={`gx-rules-icon is-${rule.status}`}
                aria-hidden="true"
              >
                {rule.status === 'passed'
                  ? '✓'
                  : rule.status === 'warning'
                  ? '!'
                  : '×'}
              </span>

              <div className="gx-rules-item-body">
                <div className="gx-rules-item-title">{rule.title}</div>
                <div className="gx-rules-item-detail">{rule.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Capacity Impact */}
      <div className="gx-rules-section">
        <div className="gx-rules-section-row">
          <span className="gx-rules-section-title">Capacity impact</span>
          <span className="gx-rules-change-source">
            {draftItemCount} staged item(s)
          </span>
        </div>

        <div className="gx-rules-capacity-card">
          <div className="gx-rules-capacity-top">
            <span className="gx-rules-tx-badge" aria-hidden="true">
              ⚡
            </span>

            <div className="gx-rules-tx-info">
              <div className="gx-rules-tx-id">{capacity.transformerId}</div>
              <div className="gx-rules-tx-rating">{capacity.ratingLabel}</div>
            </div>

            <span
              className={`gx-rules-delta-tag ${
                hasOverload ? 'is-danger' : 'is-safe'
              }`}
            >
              +{capacity.deltaKva} kVA
            </span>
          </div>

          <div className="gx-rules-load-row">
            <span>
              Current load <strong>{capacity.baselineLoadKva} kVA</strong>
            </span>
            <span>
              With proposal <strong>{capacity.proposedLoadKva} kVA</strong>
            </span>
          </div>

          <div className="gx-rules-bar-track">
            <div
              className={`gx-rules-bar-fill ${
                hasOverload ? 'is-danger' : 'is-safe'
              }`}
              style={{ width: `${meterWidth}%` }}
            />
          </div>

          <div
            className={`gx-rules-load-note ${
              hasOverload ? 'is-danger' : 'is-safe'
            }`}
          >
            {hasOverload
              ? `Projected loading: ${capacity.loadPercentage}% • Exceeds safe operating capacity by ${capacity.exceedsByKva} kVA`
              : `Projected loading: ${capacity.loadPercentage}% • Within safe operating capacity`}
          </div>
        </div>
      </div>

      {/* Chief Engineer Review & Map Promotion */}
      <div className="gx-rules-approval-box">
        <button
          type="button"
          onClick={onSubmitToChiefEngineer}
          disabled={!canSubmit || draftStatus === 'pending_chief_engineer'}
          className="gx-rules-submit-btn"
        >
          {draftStatus === 'pending_chief_engineer'
            ? 'Submitted to Chief Engineer'
            : 'Submit to Chief Engineer'}
        </button>

        {draftStatus === 'pending_chief_engineer' && (
          <button
            type="button"
            onClick={onChiefEngineerApprove}
            className="gx-rules-approve-btn"
          >
            Chief Engineer: Accept &amp; Render on Live Map
          </button>
        )}
      </div>
    </aside>
  );
};

export default RuleEnginePanel;