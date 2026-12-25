import type { AssessmentContext } from '../../../services/maintenancePriorityEngine';
import { canMapAsset } from '../../../services/maintenanceAssetMapper';

import React, { useState, useEffect, useRef } from 'react';

import {
  Zap,
  MapPin,
} from 'lucide-react';

import {
  MaintenanceTransformerPanel,
} from './MaintenanceTransformerPanel';

import {
  GisMap,
} from '../gis/GisMap';

import type {
  MaintenanceAsset, MaintenanceDataSource,
} from '../../../services/maintenanceService';


interface MaintenanceNetworkAnalysisProps {
  context: AssessmentContext;
  assets: MaintenanceAsset[];
  assetSource: MaintenanceDataSource | null;
  focusRequest: { id: string } | null;
  onViewAsset: (id: string) => void;
}


const MAP_LAYERS = {
  substations: true,
  feeders: true,
  poles: true,
  conductors: true,
  transformers: true,
  switches: true,
  meters: true,
};


export const MaintenanceNetworkAnalysis:
  React.FC<MaintenanceNetworkAnalysisProps> = ({
    context, assets, assetSource, focusRequest, onViewAsset,
  }) => {

    const [focusAssetId, setFocusAssetId] =
      useState<string | null>(null);

    const [selectedAssetId, setSelectedAssetId] =
      useState<string | null>(null);


    const mapContainer = useRef<HTMLDivElement>(null);
    useEffect(() => {
      if (!focusRequest) return;
      // Clear focus for one frame so a repeat request for the same asset is visible.
      let frame = requestAnimationFrame(() => {
        setSelectedAssetId(focusRequest.id);
        setFocusAssetId(null);
        frame = requestAnimationFrame(() => {
          setFocusAssetId(focusRequest.id);
          mapContainer.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });
      return () => cancelAnimationFrame(frame);
    }, [focusRequest]);
    const selectedAsset = assets.find(
      asset => asset.id === selectedAssetId
    );


    const mapAssets = React.useMemo(() => assets.filter(canMapAsset).map(asset => {
      if (asset.type !== 'TRANSFORMER') return asset;
      const { loadingStatus } = context.byId.get(asset.id)!;
      return { ...asset, properties: { ...asset.properties, load_status: loadingStatus } };
    }), [assets, context]);
    const mappedAssetCount = mapAssets.length;

    function handleSelectAsset(assetId: string) {

      setSelectedAssetId(assetId);

      setFocusAssetId(assetId);

    }


    function handleClearSelection() {

      setSelectedAssetId(null);

      setFocusAssetId(null);

    }


    return (

      <div className="maintenance-network-grid">

        {/* Transformer Capacity Analysis */}

        <article className="maintenance-panel">

          <div className="flex items-center gap-2">

            <Zap
              size={20}
              className="text-blue-600"
            />

            <h2 className="text-lg font-semibold text-slate-800">

              Transformer Capacity Analysis

            </h2>

          </div>


          <p className="mb-4 mt-2 text-sm text-slate-500">

            Transformer capacity and available loading information.

          </p>


          <MaintenanceTransformerPanel
            context={context}
            assets={assets}
            onLocateAsset={handleSelectAsset}
          />

        </article>


        {/* Electrical Asset Location Map */}

        <article className="maintenance-panel">

          <div className="flex items-center gap-2">

            <MapPin
              size={20}
              className="text-blue-600"
            />

            <h2 className="text-lg font-semibold text-slate-800">

              Asset Location Map

            </h2>

          </div>


          <p className="mb-4 mt-2 text-sm text-slate-500">

            Electrical asset locations from the loaded dataset.

          </p>


          <div className="mb-3 flex flex-wrap items-center gap-2">

            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">

              {assetSource === 'API' ? 'Backend API GIS' : 'Demonstration GIS'}

            </span>


            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">

              {mappedAssetCount} / {assets.length} assets mapped
              {mappedAssetCount < assets.length && " · Feeders and transformers without a loading classification are omitted."}

            </span>

          </div>


          <div
            ref={mapContainer}
            className="overflow-hidden rounded-xl border border-slate-200"
            style={{
              height: '420px',
            }}
          >

            <GisMap
              assets={mapAssets}
              layers={MAP_LAYERS}
              onSelectAsset={handleSelectAsset}
              focusAssetId={focusAssetId}
            />

          </div>


          {/* Selected Asset Information */}

          {selectedAsset ? (

            <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4">

              <div className="flex items-start justify-between gap-3">

                <div>

                  <p className="text-xs font-medium text-blue-600">

                    SELECTED ASSET

                  </p>

                  <h3 className="mt-1 font-semibold text-slate-800">

                    {selectedAsset.code}

                  </h3>

                </div>


                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-100"
                >

                  Clear Selection

                </button>

              </div>


              <button type="button" className="maintenance-details-button" onClick={() => onViewAsset(selectedAsset.id)}>View maintenance details</button>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">

                <div>

                  <p className="text-xs text-slate-500">

                    Asset Type

                  </p>

                  <p className="font-medium text-slate-800">

                    {selectedAsset.type}

                  </p>

                </div>


                <div>

                  <p className="text-xs text-slate-500">

                    Status

                  </p>

                  <p className="font-medium text-slate-800">

                    {selectedAsset.status}

                  </p>

                </div>


                <div>

                  <p className="text-xs text-slate-500">

                    Voltage Level

                  </p>

                  <p className="font-medium text-slate-800">

                    {selectedAsset.voltage}

                  </p>

                </div>


                <div>

                  <p className="text-xs text-slate-500">

                    Location Source

                  </p>

                  <p className="font-medium text-slate-800">

                    {String(
                      selectedAsset.properties.location_source ??
                      'UNAVAILABLE'
                    ).replace(/_/g, ' ')}

                  </p>

                </div>

              </div>

            </div>

          ) : (

            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">

              Select an electrical asset on the map
              or use the Locate on Map button
              to view its details.

            </div>

          )}


          <p className="mt-3 text-xs text-slate-500">

            Assets without direct coordinates may
            be displayed at their associated
            pole or transformer location.

          </p>

        </article>

      </div>

    );

  };


export default MaintenanceNetworkAnalysis;
