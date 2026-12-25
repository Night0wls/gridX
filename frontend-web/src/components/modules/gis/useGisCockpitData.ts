
import { useEffect, useMemo, useState } from 'react';

import { api } from '../../../services/api';

import {
  getLayerKey,
  getFeatureAssetId,
  getTransformerAdmdLoadKva,
  getApiDetails,
} from './gisHelpers';

import type {
  TransformerData,
  LayerKey,
} from './gisHelpers';

import type {
  LayerOption,
  LayerVisibility,
} from './gisCockpitTypes';

import type { LiveGisLayers } from './useLiveGisLayers';

export function useGisCockpitData(
  gis: LiveGisLayers,
  searchQuery: string | undefined,
  selectedAssetId: string | null,
  layers: LayerVisibility
) {
  const {
    geoJsonData,
    allAssets,
    layersLoading,
    refreshing,
    apiError,
    setApiError,
    loadGisLayers,
  } = gis;

  const [assetDetail, setAssetDetail] = useState<unknown>(null);
  const [assetDetailLoading, setAssetDetailLoading] = useState(false);
  const [assetDetailError, setAssetDetailError] = useState<string | null>(null);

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

    return null;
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
            'Live asset details are unavailable. Showing the map data.'
          );
        }
      } catch (error) {
        console.error('Asset detail loading failed:', error);

        if (!cancelled) {
          setAssetDetailError(
            'Could not load live asset details. Showing the map data.'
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

  const getLayerCount = (layer: LayerKey) => {
    return backendFeatures.filter(feature => {
      const properties = feature.properties ?? {};

      const featureLayer =
        getLayerKey(properties.layer) ??
        getLayerKey(properties.asset_type) ??
        getLayerKey(properties.type);

      return featureLayer === layer;
    }).length;
  };

  const totalVisibleAssets = backendFeatures.filter(feature => {
    const properties = feature.properties ?? {};

    const layer =
      getLayerKey(properties.layer) ??
      getLayerKey(properties.asset_type) ??
      getLayerKey(properties.type);

    return layer ? layers[layer] : false;
  }).length;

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
    : [];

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
    : [];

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
      count: getLayerCount('transformers'),
      color: '#3875FF',
      shape: 'square',
    },
    {
      key: 'poles',
      label: 'Poles',
      count: getLayerCount('poles'),
      color: '#FF7518',
      shape: 'circle',
    },
    {
      key: 'meters',
      label: 'Meters',
      count: getLayerCount('meters'),
      color: '#FF3048',
      shape: 'circle',
    },
    {
      key: 'switches',
      label: 'Switches',
      count: getLayerCount('switches'),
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
      ? (selectedTransformerLoad / selectedTransformerRated) * 100
      : 0;

  return {
    geoJsonData,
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
