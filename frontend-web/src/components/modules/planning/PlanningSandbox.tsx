/**
 * ============================================================================
 * MODULE 1: SIMULATION ENGINE & ISOLATED PLANNING CANVAS
 * ============================================================================
 * Lead Developer : T.S.R.P. Abeywardhana (Sasmi) - 244003J
 * Sprint Stories : FE-M1-1, FE-M1-2, FE-M1-3 (13 Story Points)
 * Design Reference: docs/figma_prototypes/fig_6_1_planning_sandbox_canvas.png (Figure 6.1)
 */

import React, { useState } from 'react';
import { Compass, PlusCircle, CheckCircle, GitBranch } from 'lucide-react';
import { INITIAL_FEEDERS, INITIAL_TRANSFORMERS } from '../../../services/mockData';

interface PlanningSandboxProps {
  isDraftMode?: boolean;
  onToggleDraftMode?: (active: boolean) => void;
}

export const PlanningSandbox: React.FC<PlanningSandboxProps> = ({ isDraftMode = true, onToggleDraftMode }) => {
  const [poleCode, setPoleCode] = useState('P-106-PROP');
  const [spanLength, setSpanLength] = useState('38.5');

  // Statutory checks
  const maxSpanAllowed = 45.0; // CEB standard 45m
  const isSpanValid = parseFloat(spanLength) <= maxSpanAllowed;

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      {/* Left Planning Tools Drawer (Figma Figure 6.1 Left Sidebar) */}
      <div className="w-80 border-r border-[#1e293b] bg-[#0d1522] p-4 flex flex-col justify-between">
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#1e293b]">
            <Compass className="w-5 h-5 text-amber-400" />
            <h2 className="font-semibold text-white tracking-wide">CAD Planning Tools</h2>
          </div>

          <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded text-xs text-amber-300">
            <span className="font-bold block mb-1">STAGING ENVIRONMENT ACTIVE</span>
            Proposed assets are isolated with <code className="bg-black/30 px-1 py-0.5 rounded">is_draft = TRUE</code>.
          </div>

          {/* TODO [FE-M1-2]: Proposed Asset Placement Toolbar */}
          <div className="space-y-3">
            <label className="text-xs uppercase font-bold text-slate-400 tracking-wider block">
              Propose New Asset
            </label>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Pole Code</label>
              <input
                type="text"
                value={poleCode}
                onChange={(e) => setPoleCode(e.target.value)}
                className="w-full bg-[#131d2e] border border-slate-700 rounded p-2 text-xs text-white focus:outline-none focus:border-amber-400 font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Span Length (Meters)</label>
              <input
                type="number"
                value={spanLength}
                onChange={(e) => setSpanLength(e.target.value)}
                className="w-full bg-[#131d2e] border border-slate-700 rounded p-2 text-xs text-white focus:outline-none focus:border-amber-400 font-mono"
              />
              <span className={`text-[10px] block mt-1 ${isSpanValid ? 'text-emerald-400' : 'text-red-400'}`}>
                {isSpanValid ? `✓ Valid (≤ ${maxSpanAllowed} m)` : `⚠ Exceeds CEB maximum span limit of ${maxSpanAllowed} m`}
              </span>
            </div>
          </div>

          <button
            disabled={!isSpanValid}
            className="w-full py-2.5 px-4 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 font-semibold text-xs text-white flex items-center justify-center gap-2 transition"
          >
            <PlusCircle className="w-4 h-4" />
            Add Proposed Span to Sandbox
          </button>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Assigned to: <span className="text-slate-300">Sasmi (244003J)</span>
        </div>
      </div>

      {/* Center Sandbox Canvas Viewport (Figma Figure 6.1 Main Canvas) */}
      <div className="flex-1 flex flex-col p-6 overflow-hidden">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <GitBranch className="w-6 h-6 text-amber-400" />
              Proposed Extension Canvas & Sandbox Sandbox
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Solid lines represent operational assets; dashed amber lines represent draft proposals.
            </p>
          </div>
          <span className="px-3 py-1 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-full text-xs font-mono">
            PROJECT: PRJ-KATUBEDDA-EXT-01
          </span>
        </div>

        {/* Canvas placeholder */}
        <div className="flex-1 border border-dashed border-slate-800 rounded-lg bg-[#0c131f]/50 flex flex-col items-center justify-center text-center p-8">
          <div className="w-16 h-16 rounded-full bg-amber-500/10 flex items-center justify-center mb-4 border border-amber-500/30">
            <Compass className="w-8 h-8 text-amber-400" />
          </div>
          <h3 className="text-lg font-semibold text-white mb-2">Planning Sandbox Canvas Placeholder</h3>
          <p className="text-sm text-slate-400 max-w-lg mb-6">
            Implement the CAD drawing area displaying operational feeder 11kV-F04 alongside dashed amber proposed poles
            matching Figma Figure 6.1.
          </p>
        </div>
      </div>

      {/* Right Headroom Delta & Promotion Workflow (Figma Figure 6.1 Right Sidebar) */}
      <div className="w-80 border-l border-[#1e293b] bg-[#0d1522] p-4 flex flex-col justify-between">
        <div className="space-y-4">
          <h2 className="font-semibold text-white tracking-wide pb-3 border-b border-[#1e293b]">
            Capacity Delta Impact
          </h2>

          <div className="bg-[#131d2e] p-3 rounded border border-slate-800 text-xs space-y-2">
            <div className="flex justify-between">
              <span className="text-slate-400">Current Transformer Load:</span>
              <span className="font-mono text-white">52.0 kVA (32.5%)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Proposed Added Load:</span>
              <span className="font-mono text-amber-400">+12.0 kVA (ADMD)</span>
            </div>
            <div className="flex justify-between border-t border-slate-800 pt-2 font-bold">
              <span className="text-slate-300">Projected Headroom:</span>
              <span className="font-mono text-emerald-400">40.0% (Safe)</span>
            </div>
          </div>

          {/* TODO [FE-M1-3]: Submit Plan for Review Workflow */}
          <button className="w-full py-2.5 px-4 rounded bg-emerald-600 hover:bg-emerald-500 font-semibold text-xs text-white flex items-center justify-center gap-2 transition">
            <CheckCircle className="w-4 h-4" />
            Submit Plan for Review
          </button>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Reference: <span className="text-slate-400">Figma Figure 6.1</span>
        </div>
      </div>
    </div>
  );
};
export default PlanningSandbox;
