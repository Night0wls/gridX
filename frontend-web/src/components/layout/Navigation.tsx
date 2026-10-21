import React from 'react';
import { Map, Activity, Layers, Compass, Sliders } from 'lucide-react';

export type ActiveTab = 'gis' | 'analytics' | 'planning' | 'survey' | 'admin';

interface NavigationProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  isDraftMode: boolean;
}

export const Navigation: React.FC<NavigationProps> = ({ 
  activeTab, 
  onTabChange,
  isDraftMode 
}) => {
  const tabs = [
    {
      id: 'gis' as ActiveTab,
      label: 'GIS Web Mapping',
      icon: Map,
      member: 'Wathsalya (M5)',
      badge: 'Live Map'
    },
    {
      id: 'analytics' as ActiveTab,
      label: 'Outage & Thermal Analytics',
      icon: Activity,
      member: 'Kavindu (M3)',
      badge: 'CTE Trace'
    },
    {
      id: 'planning' as ActiveTab,
      label: 'Planning Sandbox',
      icon: Layers,
      member: 'Sasmi (M1)',
      badge: isDraftMode ? 'STAGING ON' : 'Sandbox',
      isViolet: isDraftMode
    },
    {
      id: 'survey' as ActiveTab,
      label: 'Field Survey & Sync',
      icon: Compass,
      member: 'Gimhana (M2)',
      badge: 'RTK Queue'
    },
    {
      id: 'admin' as ActiveTab,
      label: 'Admin & Rule Engine',
      icon: Sliders,
      member: 'Hasindu (M4)',
      badge: 'Governance'
    }
  ];

  return (
    <div className="bg-[#0f1722] border-b border-[#1e293b] px-4 flex space-x-1 overflow-x-auto">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`flex items-center space-x-2.5 py-3 px-3.5 border-b-2 text-xs font-medium transition-all whitespace-nowrap ${
              isActive
                ? tab.isViolet 
                  ? 'border-[#a855f7] text-[#a855f7] bg-[#a855f7]/5'
                  : 'border-[#00e5ff] text-[#00e5ff] bg-[#00e5ff]/5'
                : 'border-transparent text-[#94a3b8] hover:text-[#e2e8f0] hover:bg-white/[0.02]'
            }`}
          >
            <Icon className="w-4 h-4" />
            <div className="text-left">
              <div className="font-semibold">{tab.label}</div>
              <div className="text-[10px] text-[#64748b] mono">{tab.member}</div>
            </div>
            {tab.badge && (
              <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${
                isActive 
                  ? tab.isViolet
                    ? 'bg-[#a855f7]/20 text-[#a855f7] border border-[#a855f7]/40'
                    : 'bg-[#00e5ff]/20 text-[#00e5ff] border border-[#00e5ff]/40'
                  : 'bg-[#1e293b] text-[#94a3b8]'
              }`}>
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
