
import React, { useCallback, useEffect, useState } from 'react';

import GisMap from './GisMap';
import GisLayersPanel from './GisLayersPanel';
import GisAssetInspector from './GisAssetInspector';
import GisCockpitOverlays from './GisCockpitOverlays';

import { useGisCockpitData } from './useGisCockpitData';

import type {
  GisCockpitProps,
  LayerVisibility,
} from './gisCockpitTypes';

import type { LayerKey } from './gisHelpers';

export const GisCockpit: React.FC<GisCockpitProps> = ({
  onTriggerOutage,
  onSelectAsset,
  searchQuery,
  resizeKey,
  isDraftMode = false,
  selectedExternalAssetId,
  focusTarget,
  globalFilters,
}) => {
  
  const [layers, setLayers] = useState<LayerVisibility>({
    substations: true,
    feeders: true,
    poles: true,
    conductors: true,
    transformers: true,
    switches: true,
    meters: true,
  });

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [focusAssetId, setFocusAssetId] = useState<string | null>(null);

  const [layersOpen, setLayersOpen] = useState(true);
  const [layersMinimized, setLayersMinimized] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [mapError, setMapError] = useState<string | null>(null);

  // Handle asset selection coming from outside the GIS cockpit.
  useEffect(() => {
    if (!selectedExternalAssetId) return;

    setSelectedAssetId(selectedExternalAssetId);
    setFocusAssetId(selectedExternalAssetId);
    setInspectorOpen(true);
  }, [selectedExternalAssetId]);

  const data = useGisCockpitData(
    searchQuery,
    selectedAssetId,
    layers
  );

  const normalizedSearch = (searchQuery ?? '').trim().toLowerCase();

  const toggleLayer = (key: LayerKey) => {
    setLayers(previous => ({
      ...previous,
      [key]: !previous[key],
    }));
  };

  const handleSelectAsset = (assetId: string) => {
    setSelectedAssetId(assetId);
    setFocusAssetId(assetId);
    setInspectorOpen(true);
    onSelectAsset?.(assetId);
  };

  const handleMapError = useCallback((message: string | null) => {
    setMapError(message);
  }, []);

  return (
    <div className="relative isolate h-[calc(100vh-4rem)] min-h-[550px] overflow-hidden bg-[#f4f7fb] text-[#0d172a]">
      {/* GIS MAP */}
      <main className="absolute inset-0">
        <GisMap
          layers={layers}
          onSelectAsset={handleSelectAsset}
          focusAssetId={focusAssetId}
          focusTarget={focusTarget}
          globalFilters={globalFilters}
          resizeKey={resizeKey}
          geoJsonData={data.geoJsonData as any}
          onMapError={handleMapError}
        />
      </main>

      {/* STATUS, SEARCH, ERRORS AND STATISTICS */}
      <GisCockpitOverlays
        layersLoading={data.layersLoading}
        usingFallback={data.usingFallback}
        refreshing={data.refreshing}
        apiError={data.apiError}
        mapError={mapError}
        normalizedSearch={normalizedSearch}
        searchMatches={data.searchMatches}
        totalVisibleAssets={data.totalVisibleAssets}
        transformersAtRisk={data.transformersAtRisk}
        openSwitches={data.openSwitches}
        onRefresh={() => void data.loadGisLayers(true)}
        onDismissApiError={() => data.setApiError(null)}
        onDismissMapError={() => setMapError(null)}
        onSelectAsset={handleSelectAsset}
      />

      {/* MAP LAYERS */}
      <GisLayersPanel
        layers={layers}
        layerOptions={data.layerOptions}
        layersOpen={layersOpen}
        layersMinimized={layersMinimized}
        onToggleLayer={toggleLayer}
        onToggleMinimized={() =>
          setLayersMinimized(previous => !previous)
        }
        onClose={() => setLayersOpen(false)}
        onOpen={() => setLayersOpen(true)}
      />

      {/* ASSET INSPECTOR */}
      <GisAssetInspector
        isOpen={inspectorOpen}
        selectedAsset={data.selectedAsset}
        selectedTransformer={data.selectedTransformer}
        selectedTransformerStatus={data.selectedTransformerStatus}
        selectedTransformerRated={data.selectedTransformerRated}
        selectedTransformerLoad={data.selectedTransformerLoad}
        selectedTransformerPercentage={
          data.selectedTransformerPercentage
        }
        assetDetailLoading={data.assetDetailLoading}
        assetDetailError={data.assetDetailError}
        displayedDetails={data.displayedDetails}
        isDraftMode={isDraftMode}
        onTriggerOutage={onTriggerOutage}
        selectedAssetId={selectedAssetId}
        onClose={() => setInspectorOpen(false)}
      />
    </div>
  );
};

export default GisCockpit;
