/**
 * ============================================================================
 * MODULE 4: ADMINISTRATIVE GOVERNANCE, RBAC & ELECTRICAL RULE ENGINE
 * ============================================================================
 * Lead Developer : H.D. Amarasekara (Hasindu) - 244013N
 * Sprint Stories : FE-M4-1, FE-M4-2, FE-M4-3 (13 Story Points)
 * Design Reference: docs/figma_prototypes/fig_6_5_admin_governance_portal.png (Figure 6.5)
 */

import React, { useState } from 'react';
import { Shield, Users, Sliders, History } from 'lucide-react';
import { INITIAL_RULES } from '../../../services/mockData';
import { ElectricalRule } from '../../../types';

export const AdminGovernancePortal: React.FC = () => {
  const [rules, setRules] = useState<ElectricalRule[]>(INITIAL_RULES);

  const handleUpdateThreshold = (ruleId: string, val: number) => {
    // TODO [FE-M4-3]: Connect api.updateRuleThreshold(ruleId, val)
    setRules((prev: ElectricalRule[]) =>
      prev.map((r: ElectricalRule) => (r.id === ruleId ? { ...r, threshold_value: val } : r))
    );
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      {/* Left Navigation: Admin Sections (Figma Figure 6.5 Left Menu) */}
      <div className="w-72 border-r border-[#1e293b] bg-[#0d1522] p-4 flex flex-col justify-between">
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#1e293b]">
            <Shield className="w-5 h-5 text-indigo-400" />
            <h2 className="font-semibold text-white tracking-wide">Governance Portal</h2>
          </div>

          <div className="space-y-1">
            <button className="w-full flex items-center gap-2 px-3 py-2 rounded bg-indigo-600/20 text-indigo-300 font-semibold text-xs border border-indigo-500/30">
              <Sliders className="w-4 h-4" />
              Electrical Rule Constraints
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-2 rounded text-slate-400 hover:text-white hover:bg-[#131d2e] text-xs">
              <Users className="w-4 h-4" />
              User Provisioning & RBAC
            </button>
            <button className="w-full flex items-center gap-2 px-3 py-2 rounded text-slate-400 hover:text-white hover:bg-[#131d2e] text-xs">
              <History className="w-4 h-4" />
              Audit Trail Explorer
            </button>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Assigned to: <span className="text-slate-300">Hasindu (244013N)</span>
        </div>
      </div>

      {/* Main Admin Content Canvas (Figma Figure 6.5 Center Content) */}
      <div className="flex-1 p-6 overflow-y-auto">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <Sliders className="w-6 h-6 text-indigo-400" />
              Dynamic Electrical Rule Configurator
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Configure engineering parameters dynamically enforced across all GIS insertions.
            </p>
          </div>
          <span className="px-3 py-1 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-full text-xs font-mono">
            ROLE: SUPER_ADMIN
          </span>
        </div>

        {/* TODO [FE-M4-3]: Interactive Rule Sliders */}
        <div className="space-y-4 max-w-3xl">
          {rules.map((rule: ElectricalRule) => (
            <div key={rule.id} className="bg-[#0d1522] border border-[#1e293b] p-4 rounded-lg">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <span className="text-xs font-mono text-indigo-400">{rule.rule_code}</span>
                  <h3 className="font-bold text-white text-sm">{rule.rule_name}</h3>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${rule.severity === 'BLOCK_ERROR' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'}`}>
                  {rule.severity}
                </span>
              </div>
              <p className="text-xs text-slate-400 mb-4">{rule.description}</p>
              
              <div className="flex items-center gap-4">
                <input
                  type="range"
                  min="20"
                  max="100"
                  value={rule.threshold_value}
                  onChange={(e) => handleUpdateThreshold(rule.id, parseFloat(e.target.value))}
                  className="flex-1 accent-indigo-500 cursor-pointer"
                />
                <span className="font-mono font-bold text-white text-sm min-w-16 text-right">
                  {rule.threshold_value} m
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
export default AdminGovernancePortal;
