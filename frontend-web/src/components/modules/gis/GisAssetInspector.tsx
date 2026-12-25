import React from 'react';
import { X, AlertTriangle } from 'lucide-react';

import type { SearchAsset } from './gisHelpers';

interface GisAssetInspectorProps {
  isOpen: boolean;
  selectedAsset: SearchAsset | undefined;
  selectedTransformer: Record<string, unknown> | null;
  selectedTransformerStatus: unknown;
  selectedTransformerRated: number;
  selectedTransformerLoad: number;
  selectedTransformerPercentage: number;
  assetDetailLoading: boolean;
  assetDetailError: string | null;
  displayedDetails: Array<[string, string]>;
  isDraftMode: boolean;
  onTriggerOutage?: (originId: string) => void;
  selectedAssetId: string | null;
  onClose: () => void;
}

const GisAssetInspector: React.FC<GisAssetInspectorProps> = ({
  isOpen,
  selectedAsset,
  selectedTransformer,
  selectedTransformerStatus,
  selectedTransformerRated,
  selectedTransformerLoad,
  selectedTransformerPercentage,
  assetDetailLoading,
  assetDetailError,
  displayedDetails,
  isDraftMode,
  onTriggerOutage,
  selectedAssetId,
  onClose,
}) => {
  if (!isOpen || !selectedAsset) return null;

  const handleSimulateOutage = () => {
    if (!selectedAssetId || !onTriggerOutage) return;
    onTriggerOutage(selectedAssetId);
  };

  return (
    <aside className="absolute right-4 top-16 bottom-4 z-30 flex w-[390px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-xl border border-[#dee6f0] bg-white shadow-xl">
      {/* ASSET HEADING */}
      <div className="relative border-b border-[#dee6f0] px-[18px] pb-4 pt-6">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-md bg-[#f7f9fc] text-[#60779a] hover:bg-[#eaf0f7]"
          aria-label="Close asset details"
        >
          <X size={16} />
        </button>

        <p className="text-[10px] font-medium uppercase text-[#005bff]">
          {selectedAsset.type}
        </p>

        <h2 className="mt-2 text-[21px] font-semibold text-[#080f1a]">
          {selectedAsset.code}
        </h2>

        <div className="mt-2 flex items-center gap-2">
          <span className="h-[6px] w-[6px] rounded-full bg-[#00b388]" />
          <span className="text-[11px] text-[#00b388]">
            {String(selectedTransformerStatus ?? 'Asset selected')}
          </span>
        </div>

        {isDraftMode && (
          <span className="mt-3 inline-flex rounded-md border border-[#ffcd97] bg-[#fff8ef] px-2 py-1 text-[10px] font-semibold text-[#d66a00]">
            Draft mode
          </span>
        )}

        {onTriggerOutage && (
          <button
            type="button"
            onClick={handleSimulateOutage}
            disabled={!selectedAssetId}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#e33445] px-3 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#c92536] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <AlertTriangle size={14} />
            Simulate Outage
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {assetDetailLoading && (
          <div className="border-b border-[#dee6f0] px-[18px] py-3 text-[11px] text-[#60779a]">
            Loading live asset details...
          </div>
        )}

        {assetDetailError && (
          <div className="border-b border-[#dee6f0] bg-[#fff8ef] px-[18px] py-3 text-[11px] text-[#a95700]">
            {assetDetailError}
          </div>
        )}

        {/* OVERLOAD ALERT */}
        {selectedTransformer && selectedTransformerPercentage >= 90 && (
          <div className="border-b border-[#dee6f0] p-3">
            <div className="flex gap-3 rounded-lg border border-[#ffcd97] bg-[#fff8ef] p-3">
              <AlertTriangle className="h-[17px] w-[17px] shrink-0 text-[#ff7900]" />

              <div>
                <p className="text-xs text-[#ff7900]">
                  Overload risk detected
                </p>

                <p className="mt-1 text-[11px] text-[#f74f00]">
                  Current demand is approaching rated capacity.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ASSET DETAILS */}
        <section className="border-b border-[#dee6f0] px-[18px] py-[18px]">
          <h3 className="mb-4 text-[13px] font-bold text-[#080f1a]">
            Asset details
          </h3>

          <div className="space-y-3">
            {displayedDetails.map(([label, value]) => (
              <div
                key={label}
                className="flex items-start justify-between gap-3 text-[11px]"
              >
                <span className="text-[#60779a]">{label}</span>

                <span className="max-w-[60%] break-words text-right text-[#08254e]">
                  {value}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* TRANSFORMER CAPACITY */}
        {selectedTransformer && (
          <section className="border-b border-[#dee6f0] px-[18px] py-[18px]">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-bold text-[#080f1a]">
                Capacity loading
              </h3>

              <span className="text-[13px] font-bold text-[#ff202a]">
                {selectedTransformerPercentage.toFixed(0)}%
              </span>
            </div>

            <div className="mt-4 h-[7px] overflow-hidden rounded-full bg-[#ffe0e0]">
              <div
                className="h-full rounded-full bg-[#f21c2a]"
                style={{
                  width: `${Math.min(selectedTransformerPercentage, 100)}%`,
                }}
              />
            </div>

            <div className="mt-3 flex justify-between">
              <div>
                <p className="text-xs text-[#08254e]">
                  {Number(selectedTransformerLoad.toFixed(1))} kVA
                </p>

                <p className="mt-1 text-[10px] text-[#60779a]">
                  Dynamic ADMD load (0.4)
                </p>
              </div>

              <div className="text-right">
                <p className="text-xs text-[#08254e]">
                  {Number.isFinite(selectedTransformerRated)
                    ? selectedTransformerRated
                    : 0}{' '}
                  kVA
                </p>

                <p className="mt-1 text-[10px] text-[#60779a]">
                  Rated capacity
                </p>
              </div>
            </div>
          </section>
        )}
      </div>
    </aside>
  );
};

export default GisAssetInspector;