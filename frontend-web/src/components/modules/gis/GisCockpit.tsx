
import React, { useCallback, useEffect, useState } from 'react';

import GisMap, { type GisMapViewport } from './GisMap';
import { ApprovedAssets } from '../planning/ApprovedAssets';
import GisLayersPanel from './GisLayersPanel';
import GisAssetInspector from './GisAssetInspector';
import GisCockpitOverlays from './GisCockpitOverlays';

import type { BasemapId } from '../../common/mapBasemaps';
import type { GisGeoJSON } from './gisMapTypes';

import { useGisCockpitData } from './useGisCockpitData';

import type {
  GisCockpitProps,
  LayerVisibility,
} from './gisCockpitTypes';

import type { LayerKey } from './gisHelpers';

export const GisCockpit: React.FC<GisCockpitProps> = ({
  gis,
  onTriggerOutage,
  onSelectAsset,
  searchQuery,
  resizeKey,
  isDraftMode = false,
  selectedExternalAssetId,
  focusTarget,
  globalFilters,
}) => {
  const [viewport, setViewport] = useState<GisMapViewport | null>(null);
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
  const [basemap, setBasemap] = useState<BasemapId>('muted');
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);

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
    gis,
    searchQuery,
    selectedAssetId,
    layers,
    selectedDraftId
  );

  const effectiveDraftMode = Boolean(selectedDraftId) || isDraftMode;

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
    <div className="flex h-[calc(100vh-4rem)] min-h-[550px] flex-col overflow-hidden bg-[#f4f7fb] text-[#0d172a]">
      <div className="relative isolate min-h-0 flex-1 overflow-hidden">
        {/* GIS MAP */}
        <main className="absolute inset-0">
          <GisMap
            onViewportChange={setViewport}
            layers={layers}
            onSelectAsset={handleSelectAsset}
            focusAssetId={focusAssetId}
            focusTarget={focusTarget}
            globalFilters={globalFilters}
            resizeKey={resizeKey}
            geoJsonData={
              data.geoJsonData as unknown as GisGeoJSON | null
            }
            onMapError={handleMapError}
            basemap={basemap}
          />
          <ApprovedAssets viewport={viewport} layers={layers} />
        </main>

        {/* STATUS, SEARCH, ERRORS AND BASEMAP */}
        <GisCockpitOverlays
          layersLoading={data.layersLoading}
          dataAvailable={data.geoJsonData !== null}
          refreshing={data.refreshing}
          apiError={data.apiError}
          mapError={mapError}
          normalizedSearch={normalizedSearch}
          searchMatches={data.searchMatches}
          basemap={basemap}
          onBasemapChange={setBasemap}
          isDraftMode={effectiveDraftMode}
          drafts={data.drafts}
          selectedDraftId={selectedDraftId}
          onSelectDraft={setSelectedDraftId}
          onRefresh={data.refreshActiveLayers}
          onDismissApiError={data.dismissActiveError}
          onDismissMapError={() => setMapError(null)}
          onSelectAsset={handleSelectAsset}
        />

        {/* MODULAR MAP LAYERS PANEL */}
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

        {/* MODULAR ASSET INSPECTOR */}
        <GisAssetInspector
          isOpen={inspectorOpen}
          selectedAsset={data.selectedAsset}
          selectedTransformer={data.selectedTransformer}
          selectedTransformerStatus={data.selectedTransformerStatus}
          selectedTransformerLoadStatus={data.selectedTransformerLoadStatus}
          selectedTransformerRated={data.selectedTransformerRated}
          selectedTransformerLoad={data.selectedTransformerLoad}
          selectedTransformerPercentage={data.selectedTransformerPercentage}
          assetDetailLoading={data.assetDetailLoading}
          assetDetailError={data.assetDetailError}
          assetLoading={data.assetLoading}
          assetWarnings={data.assetWarnings}
          displayedDetails={data.displayedDetails}
          isDraftMode={effectiveDraftMode}
          onTriggerOutage={onTriggerOutage}
          selectedAssetId={selectedAssetId}
          onClose={() => setInspectorOpen(false)}
        />
      </div>

      {/* DOCKED NETWORK STATISTICS FOOTER */}
      <footer
        aria-label="GIS network KPI status strip"
        className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-[#dee6f0] bg-white px-4 text-xs"
      >
        <div className="flex min-w-0 items-center divide-x divide-[#eef2f7]">
          <div className="flex items-center gap-2 pr-4">
            <span className="text-[11px] text-[#60779a]">
              Visible assets
            </span>
            <span className="font-mono text-xs font-semibold text-[#0d172a]">
              {data.totalVisibleAssets.toLocaleString()}
            </span>
          </div>

          <div className="flex items-center gap-2 px-4">
            <span className="text-[11px] text-[#60779a]">
              Transformers at risk
            </span>
            <span className="font-mono text-xs font-semibold text-[#ff202a]">
              {data.transformersAtRisk}
            </span>
          </div>

          <div className="flex items-center gap-2 px-4">
            <span className="text-[11px] text-[#60779a]">
              Open switches
            </span>
            <span className="font-mono text-xs font-semibold text-[#0d172a]">
              {data.openSwitches}
            </span>
          </div>

          <div className="flex items-center gap-2 pl-4">
            <span className="text-[11px] text-[#60779a]">
              Active field teams
            </span>
            <span className="font-mono text-xs font-semibold text-[#00a575]">
              —
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default GisCockpit;
