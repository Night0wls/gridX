import React from 'react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';

import type { SearchAsset } from './gisHelpers';

interface GisCockpitOverlaysProps {
  layersLoading: boolean;
  usingFallback: boolean;
  refreshing: boolean;
  apiError: string | null;
  mapError: string | null;
  normalizedSearch: string;
  searchMatches: SearchAsset[];
  totalVisibleAssets: number;
  transformersAtRisk: number;
  openSwitches: number;
  onRefresh: () => void;
  onDismissApiError: () => void;
  onDismissMapError: () => void;
  onSelectAsset: (assetId: string) => void;
}

const GisCockpitOverlays: React.FC<GisCockpitOverlaysProps> = ({
  layersLoading,
  usingFallback,
  refreshing,
  apiError,
  mapError,
  normalizedSearch,
  searchMatches,
  totalVisibleAssets,
  transformersAtRisk,
  openSwitches,
  onRefresh,
  onDismissApiError,
  onDismissMapError,
  onSelectAsset,
}) => {
  return (
    <>
      {/* DATA STATUS AND REFRESH */}
      <div className="absolute right-4 top-4 z-20 flex items-center gap-2">
        <span
          className={`rounded-lg border px-3 py-2 text-[11px] font-medium shadow-sm ${
            usingFallback
              ? 'border-[#ffcd97] bg-[#fff8ef] text-[#d66a00]'
              : 'border-[#b8ead8] bg-white text-[#008d66]'
          }`}
        >
          {layersLoading
            ? 'Loading GIS data...'
            : usingFallback
              ? 'Local sample data'
              : 'Backend GIS data'}
        </span>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing || layersLoading}
          className="flex h-9 items-center gap-2 rounded-lg border border-[#dee6f0] bg-white px-3 text-xs font-semibold text-[#0d172a] shadow-md hover:bg-[#f7f9fc] disabled:cursor-not-allowed disabled:opacity-60"
          aria-label="Refresh GIS data"
        >
          <RefreshCw
            size={14}
            className={refreshing ? 'animate-spin' : ''}
          />

          {refreshing ? 'Refreshing' : 'Refresh'}
        </button>
      </div>

      {/* API STATUS MESSAGE */}
      {apiError && (
        <div className="absolute right-4 top-[60px] z-30 flex max-w-[360px] items-start gap-2 rounded-lg border border-[#ffcd97] bg-[#fff8ef] p-3 shadow-lg">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff7900]" />

          <p className="text-[11px] leading-5 text-[#a95700]">
            {apiError}
          </p>

          <button
            type="button"
            onClick={onDismissApiError}
            className="ml-1 text-[#a95700]"
            aria-label="Dismiss API message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* MAP ERROR MESSAGE */}
      {mapError && (
        <div className="absolute bottom-24 left-1/2 z-40 flex max-w-[min(560px,calc(100%-2rem))] -translate-x-1/2 items-start gap-2 rounded-lg border border-[#ffcaca] bg-white px-4 py-3 shadow-xl">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e33445]" />

          <p className="text-xs leading-5 text-[#a51f2d]">
            {mapError}
          </p>

          <button
            type="button"
            onClick={onDismissMapError}
            className="ml-2 text-[#a51f2d]"
            aria-label="Dismiss map error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* SERVICE TERRITORY */}
      <div className="absolute left-4 top-4 z-20 w-[284px] rounded-xl border border-[#dee6f0] bg-white p-4 shadow-lg">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#60779a]">
          Network
        </p>

        <h2 className="mt-1 text-lg font-semibold text-[#0d172a]">
          Moratuwa South
        </h2>

        <p className="mt-1 text-xs text-[#60779a]">
          Electrical distribution network
        </p>
      </div>

      {/* SEARCH RESULTS */}
      {normalizedSearch && (
        <div className="absolute left-[312px] top-4 z-30 w-[280px] rounded-xl border border-[#dee6f0] bg-white p-2 shadow-lg">
          {searchMatches.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-[#60779a]">
              No matching assets
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {searchMatches.map(asset => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onSelectAsset(asset.id)}
                  className="flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[#f4f7fb]"
                >
                  <span className="font-semibold text-[#0d172a]">
                    {asset.code}
                  </span>

                  <span className="text-[11px] text-[#60779a]">
                    {asset.type}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* NETWORK STATISTICS */}
      <div className="absolute bottom-4 left-1/2 z-20 grid w-[min(919px,calc(100%-2rem))] -translate-x-1/2 grid-cols-4 overflow-hidden rounded-xl border border-[#dee6f0] bg-white/95 shadow-lg">
        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">
            Visible assets
          </p>

          <p className="mt-1 text-[17px] font-semibold text-[#0d172a]">
            {totalVisibleAssets.toLocaleString()}
          </p>
        </div>

        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">
            Transformers at risk
          </p>

          <p className="mt-1 text-[17px] font-semibold text-[#ff202a]">
            {transformersAtRisk}
          </p>
        </div>

        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">
            Open switches
          </p>

          <p className="mt-1 text-[17px] font-semibold text-[#0d172a]">
            {openSwitches}
          </p>
        </div>

        <div className="border-l border-[#dee6f0] p-3">
          <p className="text-[10px] text-[#60779a]">
            Active field teams
          </p>

          <p className="mt-1 text-[17px] font-semibold text-[#00a575]">
            —
          </p>
        </div>
      </div>
    </>
  );
};

export default GisCockpitOverlays;
