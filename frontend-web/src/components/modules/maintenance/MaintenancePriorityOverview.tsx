import React, { useMemo } from 'react';

import {
  ShieldAlert,
  AlertTriangle,
  AlertCircle,
  CheckCircle,
  ClipboardList,
} from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';

import {
  assessAllAssets,
  summarizePriorities,
  PRIORITY_LABELS,
  PRIORITY_COLORS,
  PRIORITY_ORDER,
} from '../../../services/maintenancePriorityEngine';

import type {
  MaintenancePriority,
} from '../../../services/maintenancePriorityEngine';

interface Props {
  assets: MaintenanceAsset[];
}

const PRIORITY_ICONS = {
  CRITICAL: ShieldAlert,
  HIGH: AlertTriangle,
  MEDIUM: AlertCircle,
  LOW: CheckCircle,
  NOT_ASSESSED: ClipboardList,
};

export const MaintenancePriorityOverview: React.FC<Props> = ({
  assets,
}) => {

  const assessments = useMemo(
    () => assessAllAssets(assets),
    [assets]
  );

  const summary = useMemo(
    () => summarizePriorities(assessments),
    [assessments]
  );

  const assessedCount =
    assets.length - summary.NOT_ASSESSED;

  const assessmentCoverage =
    assets.length > 0
      ? (assessedCount / assets.length) * 100
      : 0;

  const priorityAssets = assessments
    .filter(
      (assessment) =>
        assessment.priority !== 'LOW' &&
        assessment.priority !== 'NOT_ASSESSED'
    )
    .sort(
      (a, b) =>
        PRIORITY_ORDER.indexOf(a.priority) -
        PRIORITY_ORDER.indexOf(b.priority)
    );

  function getPercentage(
    priority: MaintenancePriority
  ) {
    return assets.length > 0
      ? (summary[priority] / assets.length) * 100
      : 0;
  }

  return (
    <article className="maintenance-panel">

      <div className="maintenance-panel-heading">

        <div className="maintenance-panel-icon">
          <ShieldAlert size={20} />
        </div>

        <div>
          <h2>Maintenance Priority Overview</h2>

          <p>
            Rule-based assessment of available
            electrical asset condition information.
          </p>
        </div>

      </div>

      <div className="maintenance-priority-grid">

        {PRIORITY_ORDER.map((priority) => {

          const Icon = PRIORITY_ICONS[priority];

          return (
            <div
              key={priority}
              className="maintenance-priority-card"
              style={{
                borderTopColor:
                  PRIORITY_COLORS[priority],
              }}
            >

              <div className="maintenance-priority-top">

                <span>
                  {PRIORITY_LABELS[priority]}
                </span>

                <Icon
                  size={20}
                  color={PRIORITY_COLORS[priority]}
                />

              </div>

              <strong
                style={{
                  color: PRIORITY_COLORS[priority],
                }}
              >
                {summary[priority]}
              </strong>

              <small>
                {getPercentage(priority).toFixed(1)}%
                of total assets
              </small>

            </div>
          );
        })}

      </div>

      {/* Priority distribution */}
      <div className="maintenance-priority-distribution">

        <h3>Maintenance Priority Distribution</h3>

        <div
          className="maintenance-priority-track"
          aria-label="Maintenance priority distribution"
        >

          {PRIORITY_ORDER.map((priority) => (
            <div
              key={priority}
              title={
                `${PRIORITY_LABELS[priority]}: ` +
                summary[priority]
              }
              style={{
                width: `${getPercentage(priority)}%`,
                backgroundColor:
                  PRIORITY_COLORS[priority],
              }}
            />
          ))}

        </div>

        <div className="maintenance-priority-legend">

          {PRIORITY_ORDER.map((priority) => (
            <div key={priority}>

              <span
                style={{
                  backgroundColor:
                    PRIORITY_COLORS[priority],
                }}
              />

              {PRIORITY_LABELS[priority]}:
              {' '}{summary[priority]}

            </div>
          ))}

        </div>

      </div>

      {/* Assessment coverage */}
      <div className="maintenance-coverage">

        <div>
          <h3>Assessment Coverage</h3>

          <p>
            {assessedCount} of {assets.length}
            {' '}assets classified using available data.
          </p>
        </div>

        <strong>
          {assessmentCoverage.toFixed(1)}%
        </strong>

      </div>

      {/* Maintenance recommendations */}
      <div className="maintenance-recommendations">

        <h3>Priority Maintenance Recommendations</h3>

        {priorityAssets.length === 0 ? (

          <p className="maintenance-no-priority">
            No critical, high or medium priority
            indicators were identified in the available
            data. Unassessed assets still require review.
          </p>

        ) : (

          priorityAssets.map((assessment) => {

            const asset = assets.find(
              (item) =>
                item.id === assessment.assetId
            );

            return (
              <div
                key={assessment.assetId}
                className="maintenance-recommendation-row"
              >

                <div>
                  <strong>
                    {asset?.code ?? assessment.assetId}
                  </strong>

                  <p>{assessment.reason}</p>

                  <p>
                    {assessment.recommendation}
                  </p>
                </div>

                <span
                  className="maintenance-priority-badge"
                  style={{
                    color:
                      PRIORITY_COLORS[
                        assessment.priority
                      ],
                  }}
                >
                  {
                    PRIORITY_LABELS[
                      assessment.priority
                    ]
                  }
                </span>

              </div>
            );
          })

        )}

      </div>

      <div className="maintenance-data-notice">
        Preliminary rule-based assessment.
        Missing condition information does not
        indicate that an asset is safe or healthy.
      </div>

    </article>
  );
};

export default MaintenancePriorityOverview;