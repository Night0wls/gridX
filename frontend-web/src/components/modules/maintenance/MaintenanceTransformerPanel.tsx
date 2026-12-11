
import React from 'react';

import {
  Zap,
  LocateFixed,
  Thermometer,
  Activity,
} from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';


interface MaintenanceTransformerPanelProps {
  assets: MaintenanceAsset[];
  onLocateAsset: (assetId: string) => void;
}


function numeric(value: unknown): number | null {
  if (
    typeof value === 'number' &&
    Number.isFinite(value)
  ) {
    return value;
  }

  return null;
}


function formatValue(
  value: number | null,
  unit: string
): string {

  return value === null
    ? 'Unavailable'
    : `${Number(value.toFixed(2))} ${unit}`;
}


export const MaintenanceTransformerPanel:
  React.FC<MaintenanceTransformerPanelProps> = ({
    assets,
    onLocateAsset,
  }) => {

    const transformers = assets.filter(
      asset =>
        asset.type.toUpperCase() === 'TRANSFORMER'
    );


    if (transformers.length === 0) {

      return (
        <div className="maintenance-placeholder">

          <Zap size={30} />

          <h3>No transformers available</h3>

          <p>
            No transformer records were returned
            by the GridX backend.
          </p>

        </div>
      );
    }


    return (

      <div className="space-y-4">

        {transformers.map(transformer => {

          const properties = transformer.properties;

          const ratedCapacity = numeric(
            properties.rated_kva
          );

          const estimatedLoad = numeric(
            properties.estimated_load_kva
          );

          const headroom = numeric(
            properties.headroom_kva
          );

          const utilization = numeric(
            properties.loading_pct
          );

          const customers = numeric(
            properties.connected_customers
          );

          const temperature = numeric(
            properties.oil_temp_celsius
          );

          const phaseUnbalance = numeric(
            properties.phase_unbalance_pct
          );


          const progress = utilization === null
            ? 0
            : Math.max(
                0,
                Math.min(utilization, 100)
              );


          const progressColor =
            utilization === null
              ? '#94A3B8'
              : utilization > 100
                ? '#DC2626'
                : utilization > 80
                  ? '#D97706'
                  : '#2563EB';


          const canLocate =
            transformer.geometry?.type === 'Point';


          return (

            <article
              key={transformer.id}
              className="rounded-xl border border-slate-200 bg-white p-5"
            >

              <div className="flex items-start justify-between gap-3">

                <div className="flex items-center gap-3">

                  <div className="rounded-lg bg-blue-50 p-3 text-blue-600">
                    <Zap size={22} />
                  </div>

                  <div>

                    <h3 className="font-semibold text-slate-800">
                      {transformer.code}
                    </h3>

                    <p className="text-xs text-slate-500">
                      Distribution Transformer
                    </p>

                  </div>

                </div>

                <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
                  Database record
                </span>

              </div>


              <div className="mt-5 grid grid-cols-2 gap-3">

                {[
                  {
                    label: 'Rated Capacity',
                    value: formatValue(
                      ratedCapacity,
                      'kVA'
                    ),
                  },
                  {
                    label: 'Connected Customers',
                    value: customers === null
                      ? 'Unavailable'
                      : String(customers),
                  },
                  {
                    label: 'Estimated ADMD Load',
                    value: formatValue(
                      estimatedLoad,
                      'kVA'
                    ),
                  },
                  {
                    label: 'Estimated Headroom',
                    value: formatValue(
                      headroom,
                      'kVA'
                    ),
                  },
                ].map(metric => (

                  <div
                    key={metric.label}
                    className="rounded-lg bg-slate-50 p-3"
                  >

                    <p className="text-xs text-slate-500">
                      {metric.label}
                    </p>

                    <p className="mt-1 text-lg font-semibold text-slate-800">
                      {metric.value}
                    </p>

                  </div>

                ))}

              </div>


              <div className="mt-5">

                <div className="mb-2 flex justify-between text-sm">

                  <span className="font-medium text-slate-700">
                    Estimated Capacity Utilization
                  </span>

                  <span
                    className="font-semibold"
                    style={{ color: progressColor }}
                  >
                    {formatValue(utilization, '%')}
                  </span>

                </div>

                <div
                  className="h-3 overflow-hidden rounded-full bg-slate-100"
                  role="progressbar"
                  aria-label="Estimated transformer capacity utilization"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    utilization === null
                      ? undefined
                      : progress
                  }
                >

                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${progress}%`,
                      backgroundColor: progressColor,
                    }}
                  />

                </div>

                <p className="mt-2 text-xs text-slate-500">
                  ADMD estimate — not live telemetry.
                </p>

              </div>


              <div className="mt-5 grid grid-cols-2 gap-3">

                <div className="rounded-lg border border-slate-100 p-3">

                  <div className="flex items-center gap-2 text-slate-500">
                    <Thermometer size={16} />
                    <span className="text-xs">
                      Oil Temperature
                    </span>
                  </div>

                  <p className="mt-2 text-sm font-medium">
                    {formatValue(temperature, '°C')}
                  </p>

                </div>


                <div className="rounded-lg border border-slate-100 p-3">

                  <div className="flex items-center gap-2 text-slate-500">
                    <Activity size={16} />
                    <span className="text-xs">
                      Phase Unbalance
                    </span>
                  </div>

                  <p className="mt-2 text-sm font-medium">
                    {formatValue(phaseUnbalance, '%')}
                  </p>

                </div>

              </div>


              <button
                type="button"
                disabled={!canLocate}
                onClick={() =>
                  onLocateAsset(transformer.id)
                }
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 px-4 py-2.5 text-sm font-medium text-blue-600 hover:bg-blue-50 disabled:opacity-50"
              >

                <LocateFixed size={16} />

                Locate on Map

              </button>

            </article>

          );

        })}

      </div>

    );

  };


export default MaintenanceTransformerPanel;
