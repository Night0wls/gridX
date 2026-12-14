import React from 'react';
import { BarChart3 } from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';

interface Props {
  assets: MaintenanceAsset[];
}

export const AssetDistributionChart: React.FC<Props> = ({
  assets,
}) => {
  const counts = assets.reduce<Record<string, number>>(
    (result, asset) => {
      const type = asset.type.toUpperCase();

      result[type] = (result[type] ?? 0) + 1;

      return result;
    },
    {}
  );

  const distribution = Object.entries(counts).sort(
    (a, b) => b[1] - a[1]
  );

  const maxCount = Math.max(
    1,
    ...distribution.map(([, count]) => count)
  );

  return (
    <article className="maintenance-panel">
      <div className="maintenance-panel-heading">
        <div className="maintenance-panel-icon">
          <BarChart3 size={20} />
        </div>

        <div>
          <h2>Asset Distribution</h2>
          <p>Electrical network inventory by asset type</p>
        </div>
      </div>

      <div className="maintenance-chart">
        {distribution.length === 0 && (
          <p>No electrical assets available.</p>
        )}

        {distribution.map(([type, count]) => {
          const percentage =
            (count / assets.length) * 100;

          return (
            <div
              className="maintenance-chart-row"
              key={type}
            >
              <div className="maintenance-chart-label">
                {type.replace(/_/g, ' ')}
              </div>

              <div className="maintenance-chart-track">
                <div
                  className="maintenance-chart-bar"
                  style={{
                    width: `${(count / maxCount) * 100}%`,
                  }}
                />
              </div>

              <strong>{count}</strong>

              <span className="maintenance-chart-percent">
                {percentage.toFixed(1)}%
              </span>
            </div>
          );
        })}
      </div>

      <div className="maintenance-chart-footer">
        Total registered assets:
        <strong>{assets.length}</strong>
      </div>
    </article>
  );
};