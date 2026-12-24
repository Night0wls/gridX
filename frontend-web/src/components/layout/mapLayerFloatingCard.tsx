import React from 'react';
import './mapLayerFloatingCard.css';
import { PlanningLayerCounts, PlanningLayerToggles } from '../modules/planning/planning';
import { useDraggablePanel } from '../../hooks/useDraggablePanel';

export interface MapLayerProps {
  draftCode?: string;
  layers: PlanningLayerToggles;
  counts?: PlanningLayerCounts;
  isOpen?: boolean;
  isMinimized: boolean;
  onToggleLayer: (key: keyof PlanningLayerToggles) => void;
  onChangeLayers?: (nextLayers: PlanningLayerToggles) => void;
  onToggleMinimize: () => void;
  onClose: () => void;
  onReopen?: () => void;
}

interface LayerItemConfig {
  key: 'transformers' | 'poles' | 'meters' | 'switches';
  label: string;
  defaultCount: number;
  symbolClass: string;
}

const LAYER_ITEMS: LayerItemConfig[] = [
  {
    key: 'transformers',
    label: 'Transformers',
    defaultCount: 329,
    symbolClass: 'is-transformer',
  },
  {
    key: 'poles',
    label: 'Poles',
    defaultCount: 3742,
    symbolClass: 'is-pole',
  },
  {
    key: 'meters',
    label: 'Meters',
    defaultCount: 8421,
    symbolClass: 'is-meter',
  },
  {
    key: 'switches',
    label: 'Switches',
    defaultCount: 354,
    symbolClass: 'is-switch',
  },
];

export const MapLayer: React.FC<MapLayerProps> = ({
  draftCode = 'Draft PL-024',
  layers,
  counts,
  isOpen = true,
  isMinimized,
  onToggleLayer,
  onChangeLayers,
  onToggleMinimize,
  onClose,
  onReopen,
}) => {
  const { bindPanel, panelStyle, handleProps } = useDraggablePanel();

  const handleLayerSwitch = (key: keyof PlanningLayerToggles) => {
    onToggleLayer(key);
    onChangeLayers?.({
      ...layers,
      [key]: !layers[key],
    });
  };

  if (!isOpen) {
    return onReopen ? (
      <button
        type="button"
        onClick={onReopen}
        className="gx-maplayer-reopen-btn"
      >
        Map layers
      </button>
    ) : null;
  }

  return (
    <div
      ref={bindPanel}
      style={panelStyle}
      className="gx-maplayer-card"
      aria-label="Map layers"
    >
      <div className="gx-maplayer-header" {...handleProps}>
        <div>
          <div className="gx-maplayer-title">Map layers</div>
          <div className="gx-maplayer-sub">
            Sandbox Preview • {draftCode}
          </div>
        </div>

        <div className="gx-maplayer-actions">
          <button
            type="button"
            onClick={onToggleMinimize}
            aria-label={isMinimized ? 'Expand map layers' : 'Minimize map layers'}
            className="gx-maplayer-icon-btn"
          >
            {isMinimized ? '+' : '−'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map layers"
            className="gx-maplayer-icon-btn"
          >
            ×
          </button>
        </div>
      </div>

      {!isMinimized && (
        <>
          <div className="gx-maplayer-body">
            {LAYER_ITEMS.map((item) => {
              const isOn = Boolean(layers[item.key]);
              const rawCount = counts?.[item.key] ?? item.defaultCount;
              const safeCount = Math.max(0, rawCount);
              const countText = `${safeCount.toLocaleString()} ${
                safeCount === 1 ? 'asset' : 'assets'
              }`;

              return (
                <div key={item.key} className="gx-maplayer-item">
                  <span
                    className={`gx-maplayer-symbol ${item.symbolClass}`}
                    aria-hidden="true"
                  >
                    <span className="gx-maplayer-symbol-core" />
                  </span>

                  <div className="gx-maplayer-label">{item.label}</div>
                  <div className="gx-maplayer-count">{countText}</div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    aria-label={`Toggle ${item.label}`}
                    onClick={() => handleLayerSwitch(item.key)}
                    className={`gx-maplayer-switch ${isOn ? 'is-on' : ''}`}
                  >
                    <span className="gx-maplayer-switch-thumb" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="gx-maplayer-legend">
            <button
              type="button"
              onClick={() => handleLayerSwitch('feeders')}
              aria-pressed={Boolean(layers.feeders)}
              className={`gx-maplayer-legend-btn ${
                layers.feeders ? '' : 'is-off'
              }`}
            >
              <span className="gx-maplayer-line is-mv" aria-hidden="true" />
              <span>33kV MV feeder</span>
            </button>

            <button
              type="button"
              onClick={() => handleLayerSwitch('conductors')}
              aria-pressed={Boolean(layers.conductors)}
              className={`gx-maplayer-legend-btn ${
                layers.conductors ? '' : 'is-off'
              }`}
            >
              <span className="gx-maplayer-line is-lv" aria-hidden="true" />
              <span>400V LV drop</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default MapLayer;