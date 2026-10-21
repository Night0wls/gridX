/**
 * ============================================================================
 * MODULE 5: GIS WEB MAPPING & SPATIAL ENGINE COCKPIT
 * ============================================================================
 * Lead Developer : R.M.W.S. Rathnayaka (Wathsalya) - 244180V
 * Sprint Stories : FE-M5-1, FE-M5-2, FE-M5-3 (13 Story Points)
 * Design Reference: docs/figma_prototypes/fig_6_6_web_gis_mapping_console.png (Figure 6.6)
 */

import React, { useState } from 'react';
import { Layers, Search, Info, MapPin } from 'lucide-react';
import { INITIAL_SUBSTATIONS, INITIAL_FEEDERS, INITIAL_POLES, INITIAL_CONDUCTORS } from '../../../services/mockData';

interface GisCockpitProps {
  onTriggerOutage?: (originId: string) => void;
  isDraftMode?: boolean;
}

export const GisCockpit: React.FC<GisCockpitProps> = ({ onTriggerOutage, isDraftMode }) => {
  const [layers, setLayers] = useState({
    substations: true,
    feeders: true,
    poles: true,
    conductors: true,
    transformers: true,
    meters: false,
  });

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  const toggleLayer = (layerKey: keyof typeof layers) => {
    setLayers(prev => ({ ...prev, [layerKey]: !prev[layerKey] }));
  };

  const substation = INITIAL_SUBSTATIONS[0];
  const feeder = INITIAL_FEEDERS[0];

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      {/* Left Layer Controls Drawer (Figma Figure 6.6 Left Sidebar) */}
      <div className="w-80 border-r border-[#1e293b] bg-[#0d1522] p-4 flex flex-col">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[#1e293b]">
          <Layers className="w-5 h-5 text-[#00e5ff]" />
          <h2 className="font-semibold text-white tracking-wide">Spatial Layers</h2>
        </div>

        {/* TODO [FE-M5-2]: Implement Voltage Tier Filters & Checkboxes */}
        <div className="space-y-3 flex-1">
          <label className="text-xs uppercase font-bold text-slate-400 tracking-wider">Voltage Tiers</label>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2 cursor-pointer hover:text-white">
              <input
                type="checkbox"
                checked={layers.substations}
                onChange={() => toggleLayer('substations')}
                className="rounded border-slate-700 text-[#00e5ff] focus:ring-0"
              />
              <span className="w-3 h-3 rounded-full bg-red-500 inline-block"></span>
              <span>33 kV Primary Grid</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer hover:text-white">
              <input
                type="checkbox"
                checked={layers.feeders}
                onChange={() => toggleLayer('feeders')}
                className="rounded border-slate-700 text-[#00e5ff] focus:ring-0"
              />
              <span className="w-3 h-3 rounded-full bg-amber-400 inline-block"></span>
              <span>11 kV Distribution Feeders</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer hover:text-white">
              <input
                type="checkbox"
                checked={layers.poles}
                onChange={() => toggleLayer('poles')}
                className="rounded border-slate-700 text-[#00e5ff] focus:ring-0"
              />
              <span className="w-3 h-3 rounded-full bg-cyan-400 inline-block"></span>
              <span>Distribution Poles ({INITIAL_POLES.length})</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer hover:text-white">
              <input
                type="checkbox"
                checked={layers.conductors}
                onChange={() => toggleLayer('conductors')}
                className="rounded border-slate-700 text-[#00e5ff] focus:ring-0"
              />
              <span className="w-3 h-3 rounded-full bg-teal-400 inline-block"></span>
              <span>400 V / 230 V Conductors</span>
            </label>
          </div>

          <div className="pt-4 border-t border-[#1e293b]">
            <label className="text-xs uppercase font-bold text-slate-400 tracking-wider">Quick Search</label>
            <div className="relative mt-2">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
              <input
                type="text"
                placeholder="Search pole code (e.g. P-103)..."
                className="w-full bg-[#131d2e] border border-slate-700 rounded pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#00e5ff]"
              />
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Assigned to: <span className="text-slate-300">Wathsalya (244180V)</span>
        </div>
      </div>

      {/* Center Map Viewport Canvas (Figma Figure 6.6 Main View) */}
      <div className="flex-1 flex flex-col relative bg-[#090e15]">
        <div className="h-12 border-b border-[#1e293b] bg-[#0d1522]/80 backdrop-blur px-4 flex items-center justify-between z-10">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">Target Grid Substation:</span>
            <span className="font-semibold text-white">{substation.name} ({substation.code})</span>
            <span className="text-slate-600">•</span>
            <span className="text-slate-400">Active Feeder:</span>
            <span className="text-[#00e5ff] font-mono">{feeder.code}</span>
          </div>
          <div className="text-xs text-slate-400">
            Coordinates: <span className="font-mono text-slate-200">6.7969° N, 79.8997° E</span>
          </div>
        </div>

        {/* Map Canvas Placeholder / Starter Area */}
        <div className="flex-1 relative flex items-center justify-center p-8 overflow-hidden">
          {/* TODO [FE-M5-1]: Connect MapLibre GL JS or SVG vector map renderer here */}
          <div className="w-full h-full border border-dashed border-slate-800 rounded-lg flex flex-col items-center justify-center text-center p-6 bg-[#0c131f]/50">
            <div className="w-16 h-16 rounded-full bg-[#131d2e] flex items-center justify-center mb-4 border border-[#1e293b]">
              <MapPin className="w-8 h-8 text-[#00e5ff]" />
            </div>
            <h3 className="text-lg font-semibold text-white mb-2">Web GIS Map Canvas Placeholder</h3>
            <p className="text-sm text-slate-400 max-w-lg mb-6">
              Implement the full-screen interactive MapLibre GL canvas or SVG electrical schematic representing
              Katubedda Feeder 11kV-F04 matching Figma Figure 6.6.
            </p>
            <div className="grid grid-cols-2 gap-4 text-left max-w-md w-full bg-[#131d2e] p-4 rounded border border-slate-800 text-xs">
              <div>
                <span className="text-slate-500 block">Available Feeders:</span>
                <span className="font-mono text-white">{feeder.code} (11 kV)</span>
              </div>
              <div>
                <span className="text-slate-500 block">Available Poles:</span>
                <span className="font-mono text-white">{INITIAL_POLES.length} Concrete Spans</span>
              </div>
              <div>
                <span className="text-slate-500 block">Conductor Spans:</span>
                <span className="font-mono text-white">{INITIAL_CONDUCTORS.length} ABC 70mm² Spans</span>
              </div>
              <div>
                <span className="text-slate-500 block">Selected Asset:</span>
                <span className="font-mono text-[#00e5ff]">{selectedAssetId || 'None (Click asset to inspect)'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Asset Details Inspector Drawer (Figma Figure 6.6 Right Drawer) */}
      <div className="w-80 border-l border-[#1e293b] bg-[#0d1522] p-4 flex flex-col">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[#1e293b]">
          <Info className="w-5 h-5 text-[#00e5ff]" />
          <h2 className="font-semibold text-white tracking-wide">Asset Telemetry</h2>
        </div>

        {/* TODO [FE-M5-3]: Bind selected asset metadata drawer */}
        <div className="flex-1 flex flex-col items-center justify-center text-center p-4 text-slate-500 text-xs">
          <p>Select any pole, switch, transformer, or conductor on the canvas to inspect technical telemetry.</p>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Reference: <span className="text-slate-400">Figma Figure 6.6</span>
        </div>
      </div>
    </div>
  );
};
export default GisCockpit;
