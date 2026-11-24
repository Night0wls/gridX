/**
 * ============================================================================
 * MODULE 3: NETWORK ANALYTICS, OUTAGE TRAVERSAL & TRANSFORMER LOADING
 * ============================================================================
 * Lead Developer : J.M.K.A. Jayasundara (Kavindu) - 244088V
 * Sprint Stories : FE-M3-1, FE-M3-2, FE-M3-3 (13 Story Points)
 * Design References:
 *   - docs/figma_prototypes/fig_6_3_outage_analysis_console.png (Figure 6.3)
 *   - docs/figma_prototypes/fig_6_4_transformer_headroom_dashboard.png (Figure 6.4)
 */

import React, { useState } from 'react';
import { AlertTriangle, Zap, Activity, ShieldAlert } from 'lucide-react';
import { INITIAL_FEEDERS, INITIAL_SWITCHES, INITIAL_TRANSFORMERS } from '../../../services/mockData';
import { OutageTraceResult, Transformer } from '../../../types';

export const OutageAnalyticsConsole: React.FC = () => {
  const [selectedSwitchId, setSelectedSwitchId] = useState<string>(INITIAL_SWITCHES[0].id);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [traceResult, setTraceResult] = useState<OutageTraceResult | null>({
    status: "ISOLATED",
    fault_origin: "pole-103",
    fault_type: "AIR_BREAK_SWITCH_OPEN",
    isolated_switches: ["sw-01"],
    downstream_poles: ["pole-103", "pole-104", "pole-105"],
    downstream_conductors: ["cond-03", "cond-04"],
    isolated_transformers: ["tr-01"],
    total_affected_customers: 3,
    critical_facilities_count: 2,
    aggregate_contract_demand_kva: 130.0,
    admd_interrupted_load_kva: 52.0,
    estimated_unserved_energy_kwh_per_hour: 44.2,
    affected_meters: [
      {
        meter_no: "MTR-901",
        account_no: "ACC-1001",
        customer_name: "Rawatawatta Water Pumping",
        priority_level: "HIGH_PRIORITY_WATER_PUMP",
        is_critical: true,
        contract_demand_kva: 80.0,
        connected_transformer: "tr-01",
        coordinates: [79.9007, 6.7978]
      },
      {
        meter_no: "MTR-902",
        account_no: "ACC-1002",
        customer_name: "Katubedda Medical Clinic",
        priority_level: "HIGH_PRIORITY_HOSPITAL",
        is_critical: true,
        contract_demand_kva: 45.0,
        connected_transformer: "tr-01",
        coordinates: [79.9007, 6.7978]
      }
    ],
    isolation_polygon: [
      [79.9004, 6.7975],
      [79.9007, 6.7978],
      [79.9010, 6.7981],
      [79.9004, 6.7975]
    ]
  });

  const feeder = INITIAL_FEEDERS[0];

  const handleSimulateOutage = () => {
    // TODO [FE-M3-1]: Call api.traceOutage(rootPoleId) or calculate downstream graph traversal
    setIsSimulating(true);
    setTimeout(() => {
      setIsSimulating(false);
    }, 400);
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] bg-[#090e15] text-slate-200">
      {/* Left Control Panel: Root Cause & Switchgear (Figma Figure 6.3 Left Panel) */}
      <div className="w-80 border-r border-[#1e293b] bg-[#0d1522] p-4 flex flex-col justify-between">
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#1e293b]">
            <Zap className="w-5 h-5 text-amber-400" />
            <h2 className="font-semibold text-white tracking-wide">Outage Simulator</h2>
          </div>

          <div>
            <label className="text-xs uppercase font-bold text-slate-400 tracking-wider block mb-1">
              Target Feeder
            </label>
            <div className="text-sm font-mono text-white bg-[#131d2e] p-2 rounded border border-slate-700">
              {feeder.code} (11 kV Medium Voltage)
            </div>
          </div>

          {/* TODO [FE-M3-1]: Switch Selector & Breaker Trip Trigger */}
          <div>
            <label className="text-xs uppercase font-bold text-slate-400 tracking-wider block mb-1">
              Select Switchgear / Breaker
            </label>
            <select
              value={selectedSwitchId}
              onChange={(e) => setSelectedSwitchId(e.target.value)}
              className="w-full bg-[#131d2e] border border-slate-700 rounded p-2 text-xs text-white focus:outline-none focus:border-[#00e5ff]"
            >
              {INITIAL_SWITCHES.map((sw) => (
                <option key={sw.id} value={sw.id}>
                  {sw.code} — {sw.switch_type} ({sw.current_state})
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={handleSimulateOutage}
            disabled={isSimulating}
            className="w-full py-2.5 px-4 rounded bg-red-600 hover:bg-red-500 font-semibold text-xs text-white flex items-center justify-center gap-2 transition shadow-lg shadow-red-900/40"
          >
            <AlertTriangle className="w-4 h-4" />
            {isSimulating ? 'Tracing Downstream Network...' : 'Simulate Fault Trip'}
          </button>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Assigned to: <span className="text-slate-300">Kavindu (244088V)</span>
        </div>
      </div>

      {/* Center Viewport: Outage Trace Canvas (Figma Figure 6.3 Center Canvas) */}
      <div className="flex-1 flex flex-col p-6 overflow-y-auto">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-white flex items-center gap-2">
              <Activity className="w-6 h-6 text-[#00e5ff]" />
              Downstream Outage Boundary Analysis
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Graph traversal isolates de-energized branches downstream of tripped switchgear.
            </p>
          </div>
          <span className="px-3 py-1 bg-red-500/20 text-red-400 border border-red-500/30 rounded-full text-xs font-mono">
            LIVE TRACE ACTIVE
          </span>
        </div>

        {/* Telemetry Metric Cards */}
        <div className="grid grid-cols-4 gap-4 mb-6">
          <div className="bg-[#0d1522] border border-[#1e293b] p-4 rounded-lg">
            <span className="text-xs text-slate-400 block mb-1">De-Energized Poles</span>
            <span className="text-2xl font-bold font-mono text-amber-400">
              {traceResult?.downstream_poles.length ?? 0}
            </span>
          </div>
          <div className="bg-[#0d1522] border border-[#1e293b] p-4 rounded-lg">
            <span className="text-xs text-slate-400 block mb-1">Affected Transformers</span>
            <span className="text-2xl font-bold font-mono text-cyan-400">
              {traceResult?.isolated_transformers.length ?? 0}
            </span>
          </div>
          <div className="bg-[#0d1522] border border-[#1e293b] p-4 rounded-lg">
            <span className="text-xs text-slate-400 block mb-1">De-Energized Customer Meters</span>
            <span className="text-2xl font-bold font-mono text-red-400">
              {traceResult?.total_affected_customers ?? 0}
            </span>
          </div>
          <div className="bg-[#0d1522] border border-[#1e293b] p-4 rounded-lg">
            <span className="text-xs text-slate-400 block mb-1">Critical Facilities Affected</span>
            <span className="text-2xl font-bold font-mono text-purple-400">
              {traceResult?.critical_facilities_count ?? 0}
            </span>
          </div>
        </div>

        {/* TODO [FE-M3-2]: Transformer Thermal Loading Gauges (Figma Figure 6.4) */}
        <div className="bg-[#0d1522] border border-[#1e293b] rounded-lg p-6 mb-6">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#1e293b]">
            <h3 className="font-semibold text-white text-sm flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#00e5ff]" />
              Transformer Thermal Capacity & Headroom Breakdown (Figma Figure 6.4)
            </h3>
            <span className="text-xs font-mono text-slate-400">ADMD Diversity Factor = 0.4</span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {INITIAL_TRANSFORMERS.map((tr: Transformer) => {
              const admdKva = Number(
                tr.dynamic_admd_load_kva ?? tr.current_load_kva ?? 0
              );
              const utilization = tr.rated_kva > 0
                ? (admdKva / tr.rated_kva) * 100
                : 0;
              const pct = Math.round(utilization);
              const gaugeStyle = utilization < 80
                ? {
                    ring: 'border-emerald-500/60',
                    text: 'text-emerald-400',
                    status: 'NORMAL',
                  }
                : utilization <= 100
                  ? {
                      ring: 'border-amber-500/60',
                      text: 'text-amber-400',
                      status: 'HIGH LOAD',
                    }
                  : {
                      ring: 'border-red-500/60',
                      text: 'text-red-400',
                      status: 'OVERLOADED',
                    };

              return (
                <div key={tr.id} className="bg-[#131d2e] border border-slate-800 p-4 rounded flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-white text-sm">{tr.code}</h4>
                    <p className="text-xs text-slate-400">Nameplate: {tr.rated_kva} kVA</p>
                    <p className={`text-xs ${gaugeStyle.text}`}>Calculated ADMD Load: {admdKva} kVA</p>
                  </div>
                  <div className="text-center">
                    <div className={`w-16 h-16 rounded-full border-4 ${gaugeStyle.ring} flex items-center justify-center font-mono font-bold text-sm ${gaugeStyle.text}`}>
                      {pct}%
                    </div>
                    <span className={`text-[10px] ${gaugeStyle.text} font-semibold block mt-1`}>
                      {gaugeStyle.status}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Sidebar: Critical Facilities Alerts (Figma Figure 6.3 Right Drawer) */}
      <div className="w-80 border-l border-[#1e293b] bg-[#0d1522] p-4 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2 pb-3 border-b border-[#1e293b] mb-4">
            <ShieldAlert className="w-5 h-5 text-red-400" />
            <h2 className="font-semibold text-white tracking-wide">Critical Facilities</h2>
          </div>

          <div className="space-y-3">
            <div className="bg-[#131d2e] border border-red-500/30 p-3 rounded text-xs">
              <span className="px-1.5 py-0.5 bg-red-500/20 text-red-400 rounded text-[10px] font-bold uppercase">
                High Priority
              </span>
              <h4 className="font-bold text-white mt-1">Katubedda Medical Clinic</h4>
              <p className="text-slate-400">Commercial / Healthcare • 45 kVA</p>
            </div>
            <div className="bg-[#131d2e] border border-amber-500/30 p-3 rounded text-xs">
              <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-400 rounded text-[10px] font-bold uppercase">
                Water Utility
              </span>
              <h4 className="font-bold text-white mt-1">Rawatawatta Water Pumping</h4>
              <p className="text-slate-400">Industrial / Municipal • 80 kVA</p>
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-[#1e293b] pt-3">
          Design References: <span className="text-slate-400">Figma Figures 6.3 & 6.4</span>
        </div>
      </div>
    </div>
  );
};
export default OutageAnalyticsConsole;
