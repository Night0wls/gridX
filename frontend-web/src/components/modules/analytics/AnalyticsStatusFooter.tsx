import React from 'react';

interface AnalyticsStatusFooterProps {
  transformersAtRisk: number;
  phaseUnbalanceAlerts: number;
  onOpenHeadroom: () => void;
}

/** Network-wide transformer warnings. These are separate from the outage check. */
export const AnalyticsStatusFooter: React.FC<AnalyticsStatusFooterProps> = ({
  transformersAtRisk,
  phaseUnbalanceAlerts,
  onOpenHeadroom,
}) => {
  return (
    <footer
      aria-label="Transformer warnings"
      className="flex h-10 shrink-0 items-center gap-4 border-t border-[#dee6f0] bg-white px-4 text-xs text-[#475569]"
    >
      <span>
        <strong className="text-[#0F172A]">{transformersAtRisk}</strong>{' '}
        {transformersAtRisk === 1 ? 'transformer' : 'transformers'} near or over
        capacity
      </span>
      <span>
        <strong className="text-[#0F172A]">{phaseUnbalanceAlerts}</strong> with
        uneven load
      </span>
      <button
        type="button"
        onClick={onOpenHeadroom}
        className="font-semibold text-[#1D63ED] hover:underline"
      >
        View transformers
      </button>
    </footer>
  );
};
