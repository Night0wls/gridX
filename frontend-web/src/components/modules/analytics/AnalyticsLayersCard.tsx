import React, { useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { GridAssetIcon } from '../../common/GridAssetIcon';
import { useDraggablePanel } from '../../../hooks/useDraggablePanel';
import type { OutageMapLayers } from './OutageMap';
import type { AnalyticsNetworkSnapshot } from './outageTraversal';

interface AnalyticsLayersCardProps {
  network: AnalyticsNetworkSnapshot;
  layers: OutageMapLayers;
  onToggleLayer: (key: keyof OutageMapLayers) => void;
}

export const AnalyticsLayersCard: React.FC<AnalyticsLayersCardProps> = ({
  network,
  layers,
  onToggleLayer,
}) => {
  const [layersOpen, setLayersOpen] = useState(true);
  const [layersMinimized, setLayersMinimized] = useState(false);
  const { bindPanel, panelStyle, handleProps } =
    useDraggablePanel<HTMLElement>();

  const layerItems = [
    {
      key: 'transformers' as const,
      kind: 'transformer' as const,
      label: 'Transformers',
      count: network.transformers.length,
    },
    {
      key: 'poles' as const,
      kind: 'pole' as const,
      label: 'Poles',
      count: network.poles.length,
    },
    {
      key: 'meters' as const,
      kind: 'meter' as const,
      label: 'Meters',
      count: network.meters.length,
    },
    {
      key: 'switches' as const,
      kind: 'switch' as const,
      label: 'Switches',
      count: network.switches.length,
    },
  ];

  if (!layersOpen) {
    return (
      <button
        type="button"
        onClick={() => setLayersOpen(true)}
        className="self-start rounded-xl border border-[#dee6f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] shadow-md hover:bg-[#F8FAFC]"
      >
        Map layers
      </button>
    );
  }

  return (
    <aside
      ref={bindPanel}
      style={panelStyle}
      className="flex flex-col overflow-hidden rounded-2xl border border-[#dee6f0] bg-white shadow-[0_12px_28px_rgba(32,56,88,0.14)]"
    >
      <div
        {...handleProps}
        className="flex items-center justify-between border-b border-[#eef2f7] px-3.5 py-2.5"
      >
        <div>
          <h3 className="text-xs font-bold text-[#0F172A]">Map layers</h3>
          <p className="text-[10px] font-medium text-[#10B981]">
            Live asset visibility
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLayersMinimized(prev => !prev)}
            aria-label={
              layersMinimized ? 'Expand map layers' : 'Minimize map layers'
            }
            className="flex h-6 w-6 items-center justify-center rounded-md bg-[#F8FAFC] text-[#64748B] hover:bg-[#EFF6FF]"
          >
            {layersMinimized ? (
              <Plus className="h-3.5 w-3.5" />
            ) : (
              <Minus className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setLayersOpen(false)}
            aria-label="Close map layers"
            className="flex h-6 w-6 items-center justify-center rounded-md bg-[#F8FAFC] text-[#64748B] hover:bg-[#EFF6FF]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!layersMinimized && (
        <>
          <div className="divide-y divide-[#eef2f7] px-3.5">
            {layerItems.map(item => {
              const isOn = layers[item.key];
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <GridAssetIcon kind={item.kind} size={20} />
                    <div>
                      <span className="block text-xs font-semibold text-[#0F172A]">
                        {item.label}
                      </span>
                      <span className="text-[10px] text-[#64748B]">
                        {item.count.toLocaleString()} assets
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    aria-label={`Toggle ${item.label}`}
                    onClick={() => onToggleLayer(item.key)}
                    className={`relative h-[18px] w-[34px] rounded-full transition-colors ${
                      isOn ? 'bg-[#1D63ED]' : 'bg-[#CBD5E1]'
                    }`}
                  >
                    <span
                      className={`absolute left-0 top-[3px] h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                        isOn ? 'translate-x-[19px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="space-y-1.5 border-t border-[#eef2f7] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => onToggleLayer('feeders')}
              className={`flex w-full items-center gap-2 text-left text-[11px] font-medium transition ${
                layers.feeders
                  ? 'text-[#0F172A]'
                  : 'text-[#94A3B8] line-through'
              }`}
            >
              <span className="h-[2.5px] w-5 rounded bg-[#D97706]" />
              <span>33kV / 11kV MV feeder</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleLayer('conductors')}
              className={`flex w-full items-center gap-2 text-left text-[11px] font-medium transition ${
                layers.conductors
                  ? 'text-[#0F172A]'
                  : 'text-[#94A3B8] line-through'
              }`}
            >
              <span className="h-[2.5px] w-5 rounded bg-[#0D9488]" />
              <span>400V LV drop</span>
            </button>
          </div>
        </>
      )}
    </aside>
  );
};

export default AnalyticsLayersCard;
