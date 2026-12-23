
import { useCallback, useEffect, useMemo, useState } from 'react';

import { api } from '../../../services/api';

import {
  INITIAL_TRANSFORMERS,
  INITIAL_SWITCHES,
  INITIAL_POLES,
  INITIAL_METERS,
} from '../../../services/mockData';

import {
  getLayerKey,
  getFeatureCollection,
  getFeatureAssetId,
  normalizeGeoJson,
  featureToSearchAsset,
  getTransformerAdmdLoadKva,
  getApiDetails,
} from './gisHelpers';

import type {
  GisFeatureCollection,
  SearchAsset,
  TransformerData,
  LayerKey,
} from './gisHelpers';

import type {
  LayerOption,
  LayerVisibility,
} from './gisCockpitTypes';

import { getMockGisAssets } from './gisMockAssets';

export function useGisCockpitData(
  searchQuery: string | undefined,
  selectedAssetId: string | null,
  layers: LayerVisibility
) {
  const [geoJsonData, setGeoJsonData] =
    useState<GisFeatureCollection | null>(null);

  const [usingFallback, setUsingFallback] = useState(false);
  const [layersLoading, setLayersLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [assetDetail, setAssetDetail] = useState<unknown>(null);
  const [assetDetailLoading, setAssetDetailLoading] = useState(false);
  const [assetDetailError, setAssetDetailError] = useState<string | null>(null);

  // Load GIS data from the authenticated backend.
  const loadGisLayers = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLayersLoading(true);
    }

    setApiError(null);

    try {
      const response = await api.getGisLayers();

      if (!response) {
        setGeoJsonData(null);
        setUsingFallback(true);
        setApiError(
          'Unable to load GIS data from the server. Showing local sample data.'
        );
        return;
      }

      const collection = getFeatureCollection(response);

      if (!collection) {
        setGeoJsonData(null);
        setUsingFallback(true);
        setApiError(
          'The GIS server returned an unexpected data format. Showing local sample data.'
        );
        return;
      }

      setGeoJsonData(normalizeGeoJson(collection));
      setUsingFallback(false);
    } catch (error) {
      console.error('GIS layer loading failed:', error);

      setGeoJsonData(null);
      setUsingFallback(true);

      setApiError(
        'Could not connect to the GIS service. Showing local sample data.'
      );
    } finally {
      setLayersLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadGisLayers();
  }, [loadGisLayers]);

  // Backend assets are preferred; mock assets are fallback only.
  const allAssets = useMemo<SearchAsset[]>(() => {
    if (geoJsonData) {
      return geoJsonData.features
        .map(featureToSearchAsset)
        .filter((asset): asset is SearchAsset => asset !== null);
    }

    return getMockGisAssets();
  }, [geoJsonData]);

  const normalizedSearch = (searchQuery ?? '').trim().toLowerCase();

  const searchMatches = useMemo(() => {
    if (!normalizedSearch) return [];

    return allAssets
      .filter(
        asset =>
          asset.code.toLowerCase().includes(normalizedSearch) ||
          asset.name.toLowerCase().includes(normalizedSearch) ||
          asset.type.toLowerCase().includes(normalizedSearch)
      )
      .slice(0, 6);
  }, [allAssets, normalizedSearch]);

  const selectedAsset = allAssets.find(
    asset => asset.id === selectedAssetId
  );

  // Find the selected transformer in backend GeoJSON.
  const selectedTransformer = useMemo<TransformerData | null>(() => {
    if (!selectedAssetId) return null;

    if (geoJsonData) {
      const feature = geoJsonData.features.find(feature => {
        const properties = feature.properties ?? {};

        const layer =
          getLayerKey(properties.layer) ??
          getLayerKey(properties.asset_type) ??
          getLayerKey(properties.type);

        return (
          layer === 'transformers' &&
          getFeatureAssetId(feature) === selectedAssetId
        );
      });

      return feature?.properties ?? null;
    }

    const mockTransformer = INITIAL_TRANSFORMERS.find(
      asset => asset.id === selectedAssetId
    );

    return mockTransformer
      ? { ...mockTransformer } as unknown as TransformerData
      : null;
  }, [geoJsonData, selectedAssetId]);

  // Load additional live details for the selected asset.
  useEffect(() => {
    if (!selectedAssetId) {
      setAssetDetail(null);
      setAssetDetailError(null);
      return;
    }

    let cancelled = false;

    const loadAssetDetail = async () => {
      setAssetDetailLoading(true);
      setAssetDetailError(null);
      setAssetDetail(null);

      try {
        const response = await api.getAssetDetail(selectedAssetId);

        if (cancelled) return;

        if (response) {
          setAssetDetail(response);
        } else {
          setAssetDetailError(
            'Live asset details are unavailable. Showing available local details.'
          );
        }
      } catch (error) {
        console.error('Asset detail loading failed:', error);

        if (!cancelled) {
          setAssetDetailError(
            'Could not load live asset details. Showing available local details.'
          );
        }
      } finally {
        if (!cancelled) {
          setAssetDetailLoading(false);
        }
      }
    };

    void loadAssetDetail();

    return () => {
      cancelled = true;
    };
  }, [selectedAssetId]);

  const backendFeatures = geoJsonData?.features ?? [];

  const getLayerCount = (layer: LayerKey, fallbackCount: number) => {
    if (!geoJsonData) return fallbackCount;

    return backendFeatures.filter(feature => {
      const properties = feature.properties ?? {};

      const featureLayer =
        getLayerKey(properties.layer) ??
        getLayerKey(properties.asset_type) ??
        getLayerKey(properties.type);

      return featureLayer === layer;
    }).length;
  };

  const totalVisibleAssets = geoJsonData
    ? backendFeatures.filter(feature => {
        const properties = feature.properties ?? {};

        const layer =
          getLayerKey(properties.layer) ??
          getLayerKey(properties.asset_type) ??
          getLayerKey(properties.type);

        return layer ? layers[layer] : false;
      }).length
    : (
        (layers.transformers ? INITIAL_TRANSFORMERS.length : 0) +
        (layers.poles ? INITIAL_POLES.length : 0) +
        (layers.meters ? INITIAL_METERS.length : 0) +
        (layers.switches ? INITIAL_SWITCHES.length : 0)
      );

  const transformerData: TransformerData[] = geoJsonData
    ? backendFeatures
        .filter(feature => {
          const properties = feature.properties ?? {};

          const layer =
            getLayerKey(properties.layer) ??
            getLayerKey(properties.asset_type) ??
            getLayerKey(properties.type);

          return layer === 'transformers';
        })
        .map(feature => feature.properties ?? {})
    : INITIAL_TRANSFORMERS.map(
        asset => ({ ...asset }) as unknown as TransformerData
      );

  const switchData: TransformerData[] = geoJsonData
    ? backendFeatures
        .filter(feature => {
          const properties = feature.properties ?? {};

          const layer =
            getLayerKey(properties.layer) ??
            getLayerKey(properties.asset_type) ??
            getLayerKey(properties.type);

          return layer === 'switches';
        })
        .map(feature => feature.properties ?? {})
    : INITIAL_SWITCHES.map(
        asset => ({ ...asset }) as unknown as TransformerData
      );

  const transformersAtRisk = transformerData.filter(asset => {
    const rated = Number(asset.rated_kva);
    const load = getTransformerAdmdLoadKva(asset);

    return rated > 0 && load / rated >= 0.9;
  }).length;

  const openSwitches = switchData.filter(
    asset => String(asset.current_state).toLowerCase() === 'open'
  ).length;

  const layerOptions: LayerOption[] = [
    {
      key: 'transformers',
      label: 'Transformers',
      count: getLayerCount('transformers', INITIAL_TRANSFORMERS.length),
      color: '#3875FF',
      shape: 'square',
    },
    {
      key: 'poles',
      label: 'Poles',
      count: getLayerCount('poles', INITIAL_POLES.length),
      color: '#FF7518',
      shape: 'circle',
    },
    {
      key: 'meters',
      label: 'Meters',
      count: getLayerCount('meters', INITIAL_METERS.length),
      color: '#FF3048',
      shape: 'circle',
    },
    {
      key: 'switches',
      label: 'Switches',
      count: getLayerCount('switches', INITIAL_SWITCHES.length),
      color: '#43546B',
      shape: 'diamond',
    },
  ];

  const apiAssetDetails = getApiDetails(assetDetail);

  const displayedDetails =
    apiAssetDetails.length > 0
      ? apiAssetDetails
      : selectedAsset?.details ?? [];

  const selectedTransformerStatus = selectedTransformer?.status;

  const selectedTransformerRated = Number(
    selectedTransformer?.rated_kva
  );

  const selectedTransformerLoad = selectedTransformer
    ? getTransformerAdmdLoadKva(selectedTransformer)
    : 0;

  const selectedTransformerPercentage =
    selectedTransformerRated > 0
      ? Math.min(
          (selectedTransformerLoad / selectedTransformerRated) * 100,
          100
        )
      : 0;

  return {
    geoJsonData,
    usingFallback,
    layersLoading,
    refreshing,
    apiError,
    setApiError,
    loadGisLayers,
    allAssets,
    searchMatches,
    selectedAsset,
    selectedTransformer,
    assetDetailLoading,
    assetDetailError,
    displayedDetails,
    selectedTransformerStatus,
    selectedTransformerRated,
    selectedTransformerLoad,
    selectedTransformerPercentage,
    totalVisibleAssets,
    transformersAtRisk,
    openSwitches,
    layerOptions,
  };
}
