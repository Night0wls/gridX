import React from 'react';
import {
  Layers,
  Zap,
  Activity,
  ClipboardList,
} from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';
import { AssetDistributionChart } from './AssetDistributionChart';

import { AssetMaintenanceTable } from './AssetMaintenanceTable';
interface Props {
  assets: MaintenanceAsset[];
}

export const MaintenanceSummaryCards: React.FC<Props> = ({
  assets,
}) => {
  const transformers = assets.filter(
    (asset) => asset.type.toUpperCase() === 'TRANSFORMER'
  ).length;

  const poles = assets.filter(
    (asset) => asset.type.toUpperCase() === 'POLE'
  ).length;

  const cards = [
    {
      title: 'Total Assets',
      value: assets.length,
      description: 'Electrical network inventory',
      icon: Layers,
    },
    {
      title: 'Transformers',
      value: transformers,
      description: 'Distribution transformers',
      icon: Zap,
    },
    {
      title: 'Distribution Poles',
      value: poles,
      description: 'Registered network poles',
      icon: Activity,
    },
    {
      title: 'Assets to Assess',
      value: assets.length,
      description: 'Pending maintenance analysis',
      icon: ClipboardList,
    },
  ];

  return (
    <div className="maintenance-summary-grid">
      {cards.map((card) => {
        const Icon = card.icon;

        return (
          <article
            className="maintenance-summary-card"
            key={card.title}
          >
            <div className="maintenance-card-top">
              <span>{card.title}</span>

              <div className="maintenance-card-icon">
                <Icon size={20} />
              </div>
            </div>

            <strong className="maintenance-card-value">
              {card.value.toLocaleString()}
            </strong>

            <p>{card.description}</p>
          </article>
        );
      })}
    </div>
  );
};