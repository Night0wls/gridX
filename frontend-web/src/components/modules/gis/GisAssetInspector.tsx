import React from 'react';
import { X, AlertTriangle } from 'lucide-react';

import type { TransformerLoadStatus } from '../../../types';
import type {
  AssetLoadingDetail,
  AssetWarningBanner,
  SearchAsset,
} from './gisHelpers';

interface GisAssetInspectorProps {
  isOpen: boolean;
  selectedAsset: SearchAsset | undefined;
  selectedTransformer: Record<string, unknown> | null;
  selectedTransformerStatus: unknown;
  selectedTransformerLoadStatus?: TransformerLoadStatus | null;
  selectedTransformerRated: number;
  selectedTransformerLoad: number;
  selectedTransformerPercentage: number;
  assetDetailLoading: boolean;
  assetDetailError: string | null;
  assetLoading?: AssetLoadingDetail | null;
  assetWarnings?: AssetWarningBanner[];
  displayedDetails: Array<[string, string]>;
  isDraftMode: boolean;
  onTriggerOutage?: (originId: string) => void;
  selectedAssetId: string | null;
  onClose: () => void;
}

function getLoadStatusVisuals(status: TransformerLoadStatus | null) {
  if (status === 'OVERLOADED') {
    return {
      label: 'Overloaded',
      textColor: 'text-[#ff202a]',
      badgeClass: 'bg-[#ffe8ea] text-[#c92536]',
      trackClass: 'bg-[#ffe0e0]',
      barClass: 'bg-[#f21c2a]',
    };
  }

  if (status === 'HIGH_LOAD') {
    return {
      label: 'High load',
      textColor: 'text-[#d66a00]',
      badgeClass: 'bg-[#fff3e2] text-[#a95700]',
      trackClass: 'bg-[#fff0db]',
      barClass: 'bg-[#ff7900]',
    };
  }

  if (status === 'NORMAL') {
    return {
      label: 'Normal',
      textColor: 'text-[#008d66]',
      badgeClass: 'bg-[#e3f7f1] text-[#008d66]',
      trackClass: 'bg-[#e3f7f1]',
      barClass: 'bg-[#00b388]',
    };
  }

  return {
    label: 'Status unavailable',
    textColor: 'text-[#60779a]',
    badgeClass: 'bg-[#eef2f7] text-[#60779a]',
    trackClass: 'bg-[#eef2f7]',
    barClass: 'bg-[#60779a]',
  };
}

const GisAssetInspector: React.FC<GisAssetInspectorProps> = ({
  isOpen,
  selectedAsset,
  selectedTransformer,
  selectedTransformerStatus,
  selectedTransformerLoadStatus = null,
  selectedTransformerRated,
  selectedTransformerLoad,
  selectedTransformerPercentage,
  assetDetailLoading,
  assetDetailError,
  assetLoading = null,
  assetWarnings = [],
  displayedDetails,
  isDraftMode,
  onTriggerOutage,
  selectedAssetId,
  onClose,
}) => {
  if (!isOpen || !selectedAsset) return null;

  const loadVisuals = getLoadStatusVisuals(selectedTransformerLoadStatus);
  const safePercentage = Number.isFinite(selectedTransformerPercentage)
    ? Math.max(0, selectedTransformerPercentage)
    : 0;
  const isOver100 = safePercentage > 100;
  const ratedBoundaryPct = isOver100 ? (100 / safePercentage) * 100 : 100;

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

        {/* BACKEND WARNING BANNERS */}
        {assetWarnings.length > 0 && (
          <div className="space-y-2 border-b border-[#dee6f0] p-3">
            {assetWarnings.map(warning => (
              <div
                key={warning.key}
                role="alert"
                className="flex gap-3 rounded-lg border border-[#ffcd97] bg-[#fff8ef] p-3"
              >
                <AlertTriangle className="h-[17px] w-[17px] shrink-0 text-[#ff7900]" />

                <div>
                  <p className="text-xs font-medium text-[#ff7900]">
                    {warning.title}
                  </p>

                  <p className="mt-1 text-[11px] text-[#a95700]">
                    {warning.message}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* OVERLOAD / HIGH-LOAD ALERT FROM BACKEND LOAD STATUS */}
        {selectedTransformer &&
          (selectedTransformerLoadStatus === 'OVERLOADED' ||
            selectedTransformerLoadStatus === 'HIGH_LOAD') && (
            <div className="border-b border-[#dee6f0] p-3">
              <div
                role="alert"
                className={`flex gap-3 rounded-lg border p-3 ${
                  selectedTransformerLoadStatus === 'OVERLOADED'
                    ? 'border-[#ffcaca] bg-[#fff5f5]'
                    : 'border-[#ffcd97] bg-[#fff8ef]'
                }`}
              >
                <AlertTriangle
                  className={`h-[17px] w-[17px] shrink-0 ${
                    selectedTransformerLoadStatus === 'OVERLOADED'
                      ? 'text-[#e33445]'
                      : 'text-[#ff7900]'
                  }`}
                />

                <div>
                  <p
                    className={`text-xs font-medium ${
                      selectedTransformerLoadStatus === 'OVERLOADED'
                        ? 'text-[#e33445]'
                        : 'text-[#ff7900]'
                    }`}
                  >
                    {selectedTransformerLoadStatus === 'OVERLOADED'
                      ? 'Transformer overloaded'
                      : 'High load detected'}
                  </p>

                  <p
                    className={`mt-1 text-[11px] ${
                      selectedTransformerLoadStatus === 'OVERLOADED'
                        ? 'text-[#a51f2d]'
                        : 'text-[#a95700]'
                    }`}
                  >
                    {selectedTransformerLoadStatus === 'OVERLOADED'
                      ? 'Current demand exceeds rated capacity.'
                      : 'Current demand is approaching rated capacity.'}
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
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-[13px] font-bold text-[#080f1a]">
                  Capacity loading
                </h3>

                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${loadVisuals.badgeClass}`}
                >
                  {loadVisuals.label}
                </span>
              </div>

              <span className={`text-[13px] font-bold ${loadVisuals.textColor}`}>
                {safePercentage.toFixed(0)}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Transformer capacity utilization"
              aria-valuemin={0}
              aria-valuemax={Math.max(100, Math.round(safePercentage))}
              aria-valuenow={Math.round(safePercentage)}
              className={`relative mt-4 h-[7px] overflow-hidden rounded-full ${loadVisuals.trackClass}`}
            >
              {isOver100 ? (
                <>
                  <div
                    className={`h-full ${loadVisuals.barClass}`}
                    style={{ width: `${ratedBoundaryPct}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 right-0 bg-[#991b1b]"
                    style={{ width: `${100 - ratedBoundaryPct}%` }}
                  />
                  <div
                    title="100% rated capacity"
                    className="absolute top-0 bottom-0 w-[2px] bg-white"
                    style={{ left: `${ratedBoundaryPct}%` }}
                  />
                </>
              ) : (
                <div
                  className={`h-full rounded-full ${loadVisuals.barClass}`}
                  style={{ width: `${safePercentage}%` }}
                />
              )}
            </div>

            {isOver100 && (
              <p className="mt-1.5 text-[10px] font-medium text-[#c92536]">
                Exceeds 100% rated capacity (+{(safePercentage - 100).toFixed(0)}%)
              </p>
            )}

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

            {assetLoading && (
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#eef2f7] pt-3 text-[11px]">
                {typeof assetLoading.connected_customers === 'number' && (
                  <div>
                    <span className="text-[#60779a]">Connected meters: </span>
                    <span className="font-medium text-[#08254e]">
                      {assetLoading.connected_customers}
                    </span>
                  </div>
                )}

                {typeof assetLoading.total_contract_kva === 'number' && (
                  <div className="text-right">
                    <span className="text-[#60779a]">Contract demand: </span>
                    <span className="font-medium text-[#08254e]">
                      {Number(assetLoading.total_contract_kva.toFixed(1))} kVA
                    </span>
                  </div>
                )}

                {typeof assetLoading.thermal_headroom_kva === 'number' && (
                  <div>
                    <span className="text-[#60779a]">Headroom: </span>
                    <span className="font-medium text-[#08254e]">
                      {Number(assetLoading.thermal_headroom_kva.toFixed(1))} kVA
                    </span>
                  </div>
                )}

                {Array.isArray(assetLoading.critical_loads) &&
                  assetLoading.critical_loads.length > 0 && (
                    <div className="col-span-2">
                      <span className="text-[#60779a]">Critical loads: </span>
                      <span className="font-medium text-[#08254e]">
                        {assetLoading.critical_loads.join(', ')}
                      </span>
                    </div>
                  )}
              </div>
            )}
          </section>
        )}
      </div>
    </aside>
  );
};

export default GisAssetInspector;