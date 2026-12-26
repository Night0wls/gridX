import { useCallback, useEffect, useMemo, useState } from 'react';

import { api } from '../../../services/api';
import {
  buildMockGisFeatureCollection,
  featureToSearchAsset,
  getFeatureCollection,
  normalizeGeoJson,
} from './gisHelpers';
import type { GisFeatureCollection, SearchAsset } from './gisHelpers';

/**
 * Live network layers from GET /gis/layers, shared by the GIS cockpit, the
 * planning map and the topbar search. Failures are reported, never replaced
 * with sample data; a failed refresh keeps the last data that loaded.
 */
export function useLiveGisLayers() {
  const [geoJsonData, setGeoJsonData] =
    useState<GisFeatureCollection | null>(null);
  const [layersLoading, setLayersLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const loadGisLayers = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLayersLoading(true);
    setApiError(null);

    try {
      if (import.meta.env.VITE_MOCK_MODE === 'true') {
        const mockModule = await import('../../../services/mockData');
        setGeoJsonData(
          buildMockGisFeatureCollection({
            substations: mockModule.INITIAL_SUBSTATIONS as unknown as Array<Record<string, unknown>>,
            feeders: mockModule.INITIAL_FEEDERS as unknown as Array<Record<string, unknown>>,
            poles: mockModule.INITIAL_POLES as unknown as Array<Record<string, unknown>>,
            switches: mockModule.INITIAL_SWITCHES as unknown as Array<Record<string, unknown>>,
            conductors: mockModule.INITIAL_CONDUCTORS as unknown as Array<Record<string, unknown>>,
            transformers: mockModule.INITIAL_TRANSFORMERS as unknown as Array<Record<string, unknown>>,
            meters: mockModule.INITIAL_METERS as unknown as Array<Record<string, unknown>>,
          })
        );
        return;
      }

      const collection = getFeatureCollection(await api.getGisLayers());
      if (collection) {
        setGeoJsonData(normalizeGeoJson(collection));
      } else {
        setApiError('The GIS server returned an unexpected data format.');
      }
    } catch (error) {
      console.error('GIS layer loading failed:', error);
      setApiError('Could not load GIS data from the server. Try Refresh.');
    } finally {
      setLayersLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadGisLayers();
  }, [loadGisLayers]);

  const allAssets = useMemo<SearchAsset[]>(
    () =>
      (geoJsonData?.features ?? [])
        .map(featureToSearchAsset)
        .filter((asset): asset is SearchAsset => asset !== null),
    [geoJsonData]
  );

  return {
    geoJsonData,
    allAssets,
    layersLoading,
    refreshing,
    apiError,
    setApiError,
    loadGisLayers,
  };
}

export type LiveGisLayers = ReturnType<typeof useLiveGisLayers>;
