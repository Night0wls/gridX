import React from 'react';

interface AnalyticsStatusFooterProps {
  totalAssets: number;
  transformersAtRisk: number;
  phaseUnbalanceAlerts: number;
  openSwitchesCount: number;
  overrideCount: number;
  isDraftActive: boolean;
  onOpenHeadroom: () => void;
}

export const AnalyticsStatusFooter: React.FC<AnalyticsStatusFooterProps> = ({
  totalAssets,
  transformersAtRisk,
  phaseUnbalanceAlerts,
  openSwitchesCount,
  overrideCount,
  isDraftActive,
  onOpenHeadroom,
}) => {
  return (
    <footer
      aria-label="Live network KPI status strip"
      className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-[#dee6f0] bg-white px-4 text-xs"
    >
      <div className="flex min-w-0 items-center divide-x divide-[#eef2f7]">
        <div className="flex items-center gap-2 pr-4">
          <span className="text-[11px] font-medium text-[#64748B]">
            Live GIS assets
          </span>
          <span className="font-mono text-xs font-bold text-[#0F172A]">
            {totalAssets.toLocaleString()}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenHeadroom}
          className="flex items-center gap-2 px-4 py-1 text-left transition hover:bg-[#F8FAFC]"
        >
          <span className="text-[11px] font-medium text-[#64748B]">
            Transformers at risk
          </span>
          <span
            className={`font-mono text-xs font-bold ${
              transformersAtRisk > 0 ? 'text-[#EF4444]' : 'text-[#10B981]'
            }`}
          >
            {transformersAtRisk}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenHeadroom}
          className="flex items-center gap-2 px-4 py-1 text-left transition hover:bg-[#F8FAFC]"
        >
          <span className="text-[11px] font-medium text-[#64748B]">
            Phase unbalance alerts
          </span>
          <span
            className={`font-mono text-xs font-bold ${
              phaseUnbalanceAlerts > 0 ? 'text-[#F59E0B]' : 'text-[#10B981]'
            }`}
          >
            {phaseUnbalanceAlerts}
          </span>
        </button>

        <div className="flex items-center gap-2 pl-4">
          <span className="text-[11px] font-medium text-[#64748B]">
            Open switches
          </span>
          <span className="font-mono text-xs font-bold text-[#0F172A]">
            {openSwitchesCount}
          </span>
          {overrideCount > 0 && (
            <span className="rounded-full bg-[#FEF3C7] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#B45309]">
              {overrideCount} {overrideCount === 1 ? 'override' : 'overrides'}
            </span>
          )}
        </div>
      </div>

      <div className="hidden items-center gap-2 text-[11px] text-[#64748B] sm:flex">
        <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
        <span className="font-mono text-[10px]">
          {isDraftActive ? 'DRAFT + LIVE' : 'LIVE POSTGIS'}
        </span>
      </div>
    </footer>
  );
};
