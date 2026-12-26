import React from 'react';
import { X, Minus, Plus } from 'lucide-react';

import { useDraggablePanel } from '../../../hooks/useDraggablePanel';
import { VOLTAGE_LEVEL_COLORS } from './voltageColors';

import type {
  LayerOption,
  LayerVisibility,
} from './gisCockpitTypes';

import type { LayerKey } from './gisHelpers';

interface GisLayersPanelProps {
  layers: LayerVisibility;
  layerOptions: LayerOption[];
  layersOpen: boolean;
  layersMinimized: boolean;
  onToggleLayer: (key: LayerKey) => void;
  onToggleMinimized: () => void;
  onClose: () => void;
  onOpen: () => void;
}

const GisLayersPanel: React.FC<GisLayersPanelProps> = ({
  layers,
  layerOptions,
  layersOpen,
  layersMinimized,
  onToggleLayer,
  onToggleMinimized,
  onClose,
  onOpen,
}) => {
  const { bindPanel, panelStyle, handleProps } =
    useDraggablePanel<HTMLElement>();

  if (!layersOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="absolute left-4 top-[158px] z-30 rounded-lg border border-[#dee6f0] bg-white px-3 py-2 text-xs font-semibold text-[#0d172a] shadow-md hover:bg-[#f7f9fc]"
      >
        Map layers
      </button>
    );
  }

  return (
    <aside
      ref={bindPanel}
      style={panelStyle}
      className={`absolute left-4 top-[158px] z-30 flex max-h-[calc(100vh-174px)] w-[284px] flex-col overflow-hidden rounded-xl border border-[#dee6f0] bg-white shadow-[0_12px_28px_rgba(32,56,88,0.14)] ${
        layersMinimized ? 'h-auto' : ''
      }`}
    >
      <div
        {...handleProps}
        className="flex h-[52px] items-center gap-2 border-b border-[#eef2f7] px-4"
      >
        <div className="flex-1">
          <h2 className="text-xs font-bold text-[#0d172a]">
            Map layers
          </h2>
          <p className="text-[10px] text-[#00b388]">
            Live asset visibility
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleMinimized}
          className="flex h-7 w-7 items-center justify-center rounded-md bg-[#f7f9fc] text-[#60779a] hover:bg-[#eaf0f7]"
          aria-label={layersMinimized ? 'Expand layers' : 'Minimize layers'}
        >
          {layersMinimized ? <Plus size={15} /> : <Minus size={15} />}
        </button>

        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-md bg-[#f7f9fc] text-[#60779a] hover:bg-[#eaf0f7]"
          aria-label="Close map layers"
        >
          <X size={15} />
        </button>
      </div>

      {!layersMinimized && (
        <>
          <div className="min-h-0 overflow-y-auto">
            <div className="flex flex-col px-4">
            {layerOptions.map(option => (
              <div
                key={option.key}
                className="flex items-center gap-3 border-b border-[#eef2f7] py-2.5"
              >
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center"
                  style={{
                    border: `1px solid ${option.color}`,
                    borderRadius:
                      option.shape === 'circle' ? '50%' : '3px',
                  }}
                >
                  <span
                    className="h-[8px] w-[8px]"
                    style={{
                      backgroundColor: option.color,
                      borderRadius:
                        option.shape === 'circle' ? '50%' : '2px',
                      transform:
                        option.shape === 'diamond'
                          ? 'rotate(45deg)'
                          : undefined,
                    }}
                  />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-[#0d172a]">
                    {option.label}
                  </div>

                  <div className="mt-0.5 text-[11px] text-[#60779a]">
                    {option.count.toLocaleString()} assets
                  </div>
                  {option.hint && (
                    <div className="mt-0.5 text-[10px] text-[#94a3b8]">
                      {option.hint}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={layers[option.key]}
                  aria-label={`Toggle ${option.label}`}
                  aria-disabled={option.disabled ?? false}
                  disabled={option.disabled}
                  title={option.hint}
                  onClick={() => onToggleLayer(option.key)}
                  className={`relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    layers[option.key]
                      ? 'bg-[#0755df]'
                      : 'bg-[#cbd5e1]'
                  }`}
                >
                  <span
                    className={`absolute left-0 top-[3px] h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                      layers[option.key]
                        ? 'translate-x-[17px]'
                        : 'translate-x-[3px]'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          {/* NETWORK LEGEND */}
          <div className="flex flex-col gap-2 px-[13px] py-[11px]">
            <div className="flex items-center gap-[7px]">
              <span
                className="h-[3px] w-[22px] rounded"
                style={{
                  backgroundColor: VOLTAGE_LEVEL_COLORS['33kV'],
                }}
              />
              <span className="text-[11px] text-[#60779a]">
                33kV Primary
              </span>
            </div>

            <div className="flex items-center gap-[7px]">
              <span
                className="h-[3px] w-[22px] rounded"
                style={{
                  backgroundColor: VOLTAGE_LEVEL_COLORS['11kV'],
                }}
              />
              <span className="text-[11px] text-[#60779a]">
                11kV Feeder
              </span>
            </div>

            <div className="flex items-center gap-[7px]">
              <span
                className="h-[3px] w-[22px] rounded"
                style={{
                  backgroundColor: VOLTAGE_LEVEL_COLORS['400V_LV'],
                }}
              />
              <span className="text-[11px] text-[#60779a]">
                400V LV drop
              </span>
            </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
};

export default GisLayersPanel;