
import React, { useMemo } from 'react';

import {
  Layers,
  Zap,
  Activity,
  ClipboardList,
} from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';

import {
  assessAllAssets,
  summarizePriorities,
} from '../../../services/maintenancePriorityEngine';


interface Props {
  assets: MaintenanceAsset[];
}


export const MaintenanceSummaryCards: React.FC<Props> = ({
  assets,
}) => {

  const transformers = assets.filter(
    asset =>
      asset.type.toUpperCase() === 'TRANSFORMER'
  ).length;


  const poles = assets.filter(
    asset =>
      asset.type.toUpperCase() === 'POLE'
  ).length;


  const prioritySummary = useMemo(
    () => summarizePriorities(
      assessAllAssets(assets)
    ),
    [assets]
  );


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
      title: 'Unassessed Assets',
      value: prioritySummary.NOT_ASSESSED,
      description: 'Insufficient assessment data',
      icon: ClipboardList,
    },
  ];


  return (

    <div className="maintenance-summary-grid">

      {cards.map(card => {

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
