import React, { useState } from 'react';

import {
  Zap,
  MapPin,
} from 'lucide-react';

import {
  TransformerHeadroomPanel,
} from '../analytics/TransformerHeadroomPanel';

import {
  GisMap,
} from '../gis/GisMap';

import {
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';

const MAP_LAYERS = {
  substations: true,
  feeders: true,
  poles: true,
  conductors: true,
  transformers: true,
  switches: true,
  meters: true,
};

export const MaintenanceNetworkAnalysis: React.FC = () => {

  const [focusAssetId, setFocusAssetId] =
    useState<string | null>(null);

  const [selectedAssetId, setSelectedAssetId] =
    useState<string | null>(null);

  // Connect transformer analysis to the GIS map
  function handleFocusCoordinates(
    coordinates: [number, number]
  ) {
    const transformer = INITIAL_TRANSFORMERS.find(
      (asset) =>
        asset.coordinates[0] === coordinates[0] &&
        asset.coordinates[1] === coordinates[1]
    );

    if (transformer) {
      setFocusAssetId(transformer.id);
      setSelectedAssetId(transformer.id);
    }
  }

  // Handle an asset selected from the map
  function handleSelectAsset(assetId: string) {
    setSelectedAssetId(assetId);
    setFocusAssetId(assetId);
  }

  return (
    <div className="maintenance-network-grid">

      {/* Transformer analysis */}
      <article className="maintenance-panel">

        <div className="maintenance-panel-heading">

          <div className="maintenance-panel-icon">
            <Zap size={20} />
          </div>

          <div>
            <h2>Transformer Capacity Analysis</h2>

            <p>
              Monitor transformer utilization,
              loading and available headroom.
            </p>
          </div>

        </div>

        <div className="maintenance-data-notice">
          Simulation data — not live telemetry.
        </div>

        <TransformerHeadroomPanel
          isolatedTransformers={[]}
          onFocusCoordinates={handleFocusCoordinates}
        />

      </article>

      {/* GIS asset map */}
      <article className="maintenance-panel">

        <div className="maintenance-panel-heading">

          <div className="maintenance-panel-icon">
            <MapPin size={20} />
          </div>

          <div>
            <h2>Asset Location Map</h2>

            <p>
              Explore electrical network
              asset locations.
            </p>
          </div>

        </div>

        <div className="maintenance-data-notice">
          Shared GIS simulation dataset.
        </div>

        <div className="maintenance-map-container">

          <GisMap
            layers={MAP_LAYERS}
            onSelectAsset={handleSelectAsset}
            focusAssetId={focusAssetId}
          />

        </div>

        <div className="maintenance-map-footer">

          <span>
            {selectedAssetId
              ? `Selected asset: ${selectedAssetId}`
              : 'Select an asset on the map to inspect its ID.'}
          </span>

          {selectedAssetId && (
            <button
              type="button"
              className="maintenance-details-button"
              onClick={() => {
                setSelectedAssetId(null);
                setFocusAssetId(null);
              }}
            >
              Clear Selection
            </button>
          )}

        </div>

      </article>

    </div>
  );
};

export default MaintenanceNetworkAnalysis;