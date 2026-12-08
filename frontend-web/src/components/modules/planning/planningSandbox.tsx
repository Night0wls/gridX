import React, { useState } from 'react';
import './planningSandbox.css';
import {
  MapPoint,
  PlannedGridItem,
  PlanningLayerCounts,
  PlanningLayerToggles,
} from './planning';
import { MapLayer } from './mapLayerFloatingCard';

export const DEFAULT_PLANNING_LAYERS: PlanningLayerToggles = {
  substations: true,
  feeders: true,
  poles: true,
  conductors: true,
  transformers: true,
  switches: true,
  meters: true,
};

export const DEFAULT_PLANNING_LAYER_COUNTS: PlanningLayerCounts = {
  transformers: 329,
  poles: 3742,
  meters: 8421,
  switches: 354,
};

export interface PlanningSandboxProps {
  selectedAssetId?: string | null;
  layers?: PlanningLayerToggles;
  onLayersChange?: (nextLayers: PlanningLayerToggles) => void;
  onPromoteToLiveMapData?: (approvedItems: PlannedGridItem[]) => void;
  isCollapsed?: boolean;
  children?: React.ReactNode;
}

function isLayerItemVisible(
  kind: PlannedGridItem['kind'],
  layers: PlanningLayerToggles
): boolean {
  if (kind === 'transformer') return layers.transformers;
  if (kind === 'pole') return layers.poles;
  if (kind === 'home_connection') return layers.meters;
  if (kind === 'line') return layers.conductors;
  return true;
}

export const PlanningSandbox: React.FC<PlanningSandboxProps> = ({
  selectedAssetId = null,
  layers,
  onLayersChange,
  onPromoteToLiveMapData,
  isCollapsed = false,
  children,
}) => {
  const draftCode = 'Draft PL-024';

  const [isLayerCardOpen, setIsLayerCardOpen] = useState(true);
  const [isLayerCardMinimized, setIsLayerCardMinimized] = useState(false);
  const [layerCounts] = useState<PlanningLayerCounts>(
    DEFAULT_PLANNING_LAYER_COUNTS
  );

  const [localLayers, setLocalLayers] = useState<PlanningLayerToggles>(
    DEFAULT_PLANNING_LAYERS
  );

  const [sampleMarkers] = useState<PlannedGridItem[]>([
    {
      id: 'sample-tx-1',
      generatedAssetId: 'TX-MRT-042',
      draftCode,
      kind: 'transformer',
      label: 'Step-Down Transformer',
      sourceAssetId: 'FDR-MRT-01',
      targetAssetId: 'FDR-MRT-01',
      position: { xPercent: 45, yPercent: 44 },
      voltageSpec: '11kV',
      capacityKva: 250,
      status: 'draft',
      createdAt: 'Now',
    },
    {
      id: 'sample-pole-1',
      generatedAssetId: 'POLE-MRT-001',
      draftCode,
      kind: 'pole',
      label: 'Concrete Distribution Pole',
      sourceAssetId: 'TX-MRT-042',
      targetAssetId: 'TX-MRT-042',
      position: { xPercent: 54, yPercent: 48 },
      voltageSpec: '400V_LV',
      capacityKva: 0,
      spanMeters: 38,
      status: 'draft',
      createdAt: 'Now',
    },
    {
      id: 'sample-home-1',
      generatedAssetId: 'HC-MRT-001',
      draftCode,
      kind: 'home_connection',
      label: 'Residential LV Service Drop',
      sourceAssetId: 'POLE-MRT-001',
      targetAssetId: 'POLE-MRT-001',
      position: { xPercent: 61, yPercent: 55 },
      endPosition: { xPercent: 54, yPercent: 48 } as MapPoint,
      voltageSpec: '400V_LV',
      capacityKva: 4.5,
      spanMeters: 24,
      status: 'draft',
      createdAt: 'Now',
    },
  ]);

  const activeLayers = layers ?? localLayers;

  const handleToggleLayer = (key: keyof PlanningLayerToggles) => {
    const nextLayers: PlanningLayerToggles = {
      ...activeLayers,
      [key]: !activeLayers[key],
    };

    if (!layers) {
      setLocalLayers(nextLayers);
    }
    onLayersChange?.(nextLayers);
  };

  const handlePromoteSampleItems = () => {
    onPromoteToLiveMapData?.(sampleMarkers);
  };

  const visibleMarkers = sampleMarkers.filter((item) =>
    isLayerItemVisible(item.kind, activeLayers)
  );

  return (
    <div
      className={`gx-sandbox-shell is-full-width ${
        isCollapsed ? 'is-sidebar-collapsed' : ''
      }`}
    >
      <div className="gx-sandbox-canvas">
        {children}

        {/* Top Isolated Planning Mode Banner */}
        <div className="gx-sandbox-banner">
          <div className="gx-sandbox-banner-left">
            <span className="gx-sandbox-banner-icon" aria-hidden="true">
              ☍
            </span>
            <div>
              <div className="gx-sandbox-banner-title">
                Isolated Planning Mode
              </div>
              <div className="gx-sandbox-banner-sub">
                Testing MapLayer toggles, counts, minimize, and close over the planning canvas.
              </div>
            </div>
          </div>

          <div className="gx-sandbox-banner-right">
            <span className="gx-sandbox-unsaved-badge">
              <span className="gx-sandbox-amber-dot" aria-hidden="true" />
              {draftCode} • Selected: {selectedAssetId ?? 'None'}
            </span>
            {onPromoteToLiveMapData && (
              <button
                type="button"
                onClick={handlePromoteSampleItems}
                className="gx-sandbox-review-btn"
              >
                Promote sample items
              </button>
            )}
          </div>
        </div>

        {/* Floating Map Layers Card with Minimize & Close */}
        {isLayerCardOpen ? (
          <MapLayer
            draftCode={draftCode}
            layers={activeLayers}
            counts={layerCounts}
            isOpen={isLayerCardOpen}
            isMinimized={isLayerCardMinimized}
            onToggleLayer={handleToggleLayer}
            onToggleMinimize={() => setIsLayerCardMinimized((prev) => !prev)}
            onClose={() => setIsLayerCardOpen(false)}
            onReopen={() => {
              setIsLayerCardOpen(true);
              setIsLayerCardMinimized(false);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setIsLayerCardOpen(true);
              setIsLayerCardMinimized(false);
            }}
            className="gx-layers-reopen-btn"
          >
            Map layers
          </button>
        )}

        {/* Visible Markers Filtered by Active Layer Toggles */}
        <div className="gx-sandbox-pins-layer" aria-label="Visible map layers">
          {visibleMarkers.map((item) => (
            <div
              key={item.id}
              style={{
                top: `${item.position.yPercent}%`,
                left: `${item.position.xPercent}%`,
              }}
              className="gx-sandbox-pin is-draft"
            >
              <span className="gx-sandbox-pin-badge">
                {item.kind === 'transformer'
                  ? 'TX'
                  : item.kind === 'pole'
                  ? 'POLE'
                  : item.kind === 'line'
                  ? 'LINE'
                  : 'METER'}
              </span>
              <span>{item.generatedAssetId}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default PlanningSandbox;