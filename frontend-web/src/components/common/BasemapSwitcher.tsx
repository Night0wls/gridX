import React from 'react';
import { BASEMAP_OPTIONS, type BasemapId } from './mapBasemaps';

interface BasemapSwitcherProps {
  value: BasemapId;
  onChange: (basemap: BasemapId) => void;
  className?: string;
}

export const BasemapSwitcher: React.FC<BasemapSwitcherProps> = ({
  value,
  onChange,
  className = '',
}) => {
  return (
    <div
      role="radiogroup"
      aria-label="Basemap style"
      className={`grid grid-cols-4 gap-0.5 rounded-xl border border-[#dee6f0] bg-white/95 p-1 shadow-[0_6px_18px_rgba(32,56,88,0.1)] backdrop-blur-sm ${className}`}
    >
      {BASEMAP_OPTIONS.map(option => {
        const active = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.id)}
            className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
              active
                ? 'bg-[#0F172A] text-white shadow-sm'
                : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
};

export default BasemapSwitcher;
