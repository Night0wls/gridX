import React from 'react';
import { Zap, Radio, ShieldCheck, UserCheck } from 'lucide-react';
import { UserRole } from '../../types';

interface HeaderProps {
  currentUser: {
    username: string;
    role: UserRole;
  };
  onRoleChange: (role: UserRole) => void;
  isBackendConnected: boolean;
}

export const Header: React.FC<HeaderProps> = ({ 
  currentUser, 
  onRoleChange, 
  isBackendConnected 
}) => {
  return (
    <header className="h-14 border-b border-[#1e293b] bg-[#0f1722]/90 backdrop-blur px-4 flex items-center justify-between sticky top-0 z-50">
      {/* Brand & Feeder Context */}
      <div className="flex items-center space-x-3">
        <div className="flex items-center justify-center w-8 h-8 rounded bg-[#00e5ff]/10 border border-[#00e5ff]/40 text-[#00e5ff]">
          <Zap className="w-5 h-5 fill-current" />
        </div>
        <div>
          <div className="flex items-center space-x-2">
            <span className="font-bold tracking-wider text-white text-base">GridX</span>
            <span className="text-[10px] font-semibold tracking-widest uppercase bg-[#00e5ff]/20 text-[#00e5ff] px-1.5 py-0.5 rounded border border-[#00e5ff]/30">
              CEB / LECO
            </span>
          </div>
          <div className="text-[11px] text-[#94a3b8] flex items-center space-x-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00e5ff] inline-block animate-pulse"></span>
            <span className="mono">Katubedda Grid (GSS-KATUBEDDA) &bull; 11kV-F04</span>
          </div>
        </div>
      </div>

      {/* Backend & Environment Status */}
      <div className="flex items-center space-x-4">
        <div className="flex items-center space-x-2 px-2.5 py-1 rounded bg-[#090e15] border border-[#1e293b] text-xs">
          <Radio className={`w-3.5 h-3.5 ${isBackendConnected ? 'text-[#34d399] animate-pulse' : 'text-[#f59e0b]'}`} />
          <span className="text-[#94a3b8] text-[11px]">Mock Engine:</span>
          <span className={`font-semibold mono text-[11px] ${isBackendConnected ? 'text-[#34d399]' : 'text-[#f59e0b]'}`}>
            {isBackendConnected ? 'FastAPI LIVE (8000)' : 'Client In-Memory'}
          </span>
        </div>

        {/* Role Switcher */}
        <div className="flex items-center space-x-2 bg-[#090e15] border border-[#1e293b] rounded p-1">
          <UserCheck className="w-3.5 h-3.5 text-[#00e5ff] ml-1.5" />
          <select 
            value={currentUser.role}
            onChange={(e) => onRoleChange(e.target.value as UserRole)}
            className="bg-transparent text-xs text-[#e2e8f0] focus:outline-none cursor-pointer pr-1"
          >
            <option value="SUPER_ADMIN" className="bg-[#0f1722] text-[#e2e8f0]">Super Admin (Hasindu)</option>
            <option value="AREA_ENGINEER" className="bg-[#0f1722] text-[#e2e8f0]">Area Engineer (Kavindu/Sasmi/Wathsalya)</option>
            <option value="FIELD_SURVEYOR" className="bg-[#0f1722] text-[#e2e8f0]">Field Surveyor (Gimhana)</option>
          </select>
        </div>

        <div className="flex items-center space-x-2 text-xs border-l border-[#1e293b] pl-3">
          <div className="w-7 h-7 rounded-full bg-[#1e293b] flex items-center justify-center text-[11px] font-bold text-[#00e5ff] border border-[#00e5ff]/30">
            {currentUser.username.substring(0, 2).toUpperCase()}
          </div>
          <div className="hidden sm:block text-left">
            <div className="text-[12px] font-medium text-white leading-tight">{currentUser.username}</div>
            <div className="text-[10px] text-[#94a3b8] leading-tight mono">{currentUser.role}</div>
          </div>
        </div>
      </div>
    </header>
  );
};
