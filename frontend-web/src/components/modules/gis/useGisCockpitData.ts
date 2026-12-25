
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '../../../services/api';
import type { PlanningDraft } from '../../../types';

import {
  featureToSearchAsset,
  getFeatureCollection,
  getLayerKey,
  getFeatureAssetId,
  getTransformerAdmdLoadKva,
  getApiDetails,
  getAssetDetailLoading,
  getAssetDetailWarnings,
  isTransformerAtRiskStatus,
  normalizeGeoJson,
  normalizeTransformerLoadStatus,
} from './gisHelpers';

import type {
  GisFeatureCollection,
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
  layers: LayerVisibility,
  selectedDraftId: string | null = null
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

  const [drafts, setDrafts] = useState<PlanningDraft[]>([]);
  const [draftGeoJsonData, setDraftGeoJsonData] =
    useState<GisFeatureCollection | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftRefreshing, setDraftRefreshing] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const draftRequestIdRef = useRef(0);

  const [assetDetail, setAssetDetail] = useState<unknown>(null);
  const [assetDetailLoading, setAssetDetailLoading] = useState(false);
  const [assetDetailError, setAssetDetailError] = useState<string | null>(null);

  // Load available planning drafts for draft-mode preview (ignored if user lacks permission).
  useEffect(() => {
    let cancelled = false;

    const loadDrafts = async () => {
      try {
        const result = await api.getDrafts();
        if (cancelled || !Array.isArray(result)) return;
        setDrafts(
          result.filter(
            draft =>
              draft.status !== 'PROMOTED_LIVE' && draft.status !== 'REJECTED'
          )
        );
      } catch {
        if (!cancelled) {
          setDrafts([]);
        }
      }
    };

    void loadDrafts();

    return () => {
      cancelled = true;
    };
  }, []);

  const loadDraftLayers = useCallback(
    async (draftId: string, isRefresh = false) => {
      const requestId = ++draftRequestIdRef.current;

      if (isRefresh) setDraftRefreshing(true);
      else setDraftLoading(true);
      setDraftError(null);

      try {
        const collection = getFeatureCollection(
          await api.getGisLayers(undefined, draftId)
        );
        if (requestId !== draftRequestIdRef.current) return;

        if (collection) {
          setDraftGeoJsonData(normalizeGeoJson(collection));
        } else {
          setDraftError('The GIS server returned an unexpected data format.');
        }
      } catch (error) {
        if (requestId !== draftRequestIdRef.current) return;
        console.error('Draft GIS layer loading failed:', error);
        setDraftError(
          'Could not load draft GIS data from the server. Try Retry.'
        );
      } finally {
        if (requestId === draftRequestIdRef.current) {
          setDraftLoading(false);
          setDraftRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!selectedDraftId) {
      draftRequestIdRef.current += 1;
      setDraftGeoJsonData(null);
      setDraftLoading(false);
      setDraftRefreshing(false);
      setDraftError(null);
      return;
    }

    void loadDraftLayers(selectedDraftId);
  }, [selectedDraftId, loadDraftLayers]);

  const activeGeoJsonData = selectedDraftId ? draftGeoJsonData : geoJsonData;
  const activeLayersLoading = selectedDraftId ? draftLoading : layersLoading;
  const activeRefreshing = selectedDraftId ? draftRefreshing : refreshing;
  const activeApiError = selectedDraftId ? draftError : apiError;

  const activeAllAssets = useMemo(() => {
    if (!selectedDraftId) return allAssets;

    return (draftGeoJsonData?.features ?? [])
      .map(featureToSearchAsset)
      .filter((asset): asset is NonNullable<typeof asset> => asset !== null);
  }, [selectedDraftId, draftGeoJsonData, allAssets]);

  const refreshActiveLayers = useCallback(() => {
    if (selectedDraftId) {
      void loadDraftLayers(selectedDraftId, true);
    } else {
      void loadGisLayers(true);
    }
  }, [selectedDraftId, loadDraftLayers, loadGisLayers]);

  const dismissActiveError = useCallback(() => {
    if (selectedDraftId) {
      setDraftError(null);
    } else {
      setApiError(null);
    }
  }, [selectedDraftId, setApiError]);

  const normalizedSearch = (searchQuery ?? '').trim().toLowerCase();

  const searchMatches = useMemo(() => {
    if (!normalizedSearch) return [];

    return activeAllAssets
      .filter(
        asset =>
          asset.code.toLowerCase().includes(normalizedSearch) ||
          asset.name.toLowerCase().includes(normalizedSearch) ||
          asset.type.toLowerCase().includes(normalizedSearch)
      )
      .slice(0, 6);
  }, [activeAllAssets, normalizedSearch]);

  const selectedAsset = activeAllAssets.find(
    asset => asset.id === selectedAssetId
  );

  // Find the selected transformer in backend GeoJSON.
  const selectedTransformer = useMemo<TransformerData | null>(() => {
    if (!selectedAssetId) return null;

    if (activeGeoJsonData) {
      const feature = activeGeoJsonData.features.find(feature => {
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
  }, [activeGeoJsonData, selectedAssetId]);

  // Load additional live details for the selected asset.
  useEffect(() => {
    if (
      !selectedAssetId ||
      selectedDraftId ||
      import.meta.env.VITE_MOCK_MODE === 'true'
    ) {
      setAssetDetail(null);
      setAssetDetailError(null);
      setAssetDetailLoading(false);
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
  }, [selectedAssetId, selectedDraftId]);

  const backendFeatures = activeGeoJsonData?.features ?? [];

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

  const transformerData: TransformerData[] = activeGeoJsonData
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

  const switchData: TransformerData[] = activeGeoJsonData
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

  const transformersAtRisk = transformerData.filter(asset =>
    isTransformerAtRiskStatus(asset.load_status)
  ).length;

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
  const assetLoading = useMemo(
    () => getAssetDetailLoading(assetDetail),
    [assetDetail]
  );
  const assetWarnings = useMemo(
    () => getAssetDetailWarnings(assetDetail),
    [assetDetail]
  );

  const displayedDetails =
    apiAssetDetails.length > 0
      ? apiAssetDetails
      : selectedAsset?.details ?? [];

  const selectedTransformerStatus = selectedTransformer?.status;

  const selectedTransformerRated = Number(
    selectedTransformer?.rated_kva
  );

  const detailLoad = Number(assetLoading?.dynamic_admd_load_kva);
  const selectedTransformerLoad = Number.isFinite(detailLoad)
    ? detailLoad
    : selectedTransformer
      ? getTransformerAdmdLoadKva(selectedTransformer)
      : 0;

  const selectedTransformerLoadStatus =
    normalizeTransformerLoadStatus(assetLoading?.load_status) ??
    normalizeTransformerLoadStatus(selectedTransformer?.load_status);

  const detailUtilization = Number(assetLoading?.utilization_pct);
  const featureUtilization = Number(selectedTransformer?.utilization_pct);
  const selectedTransformerPercentage = Number.isFinite(detailUtilization)
    ? detailUtilization
    : Number.isFinite(featureUtilization)
      ? featureUtilization
      : selectedTransformerRated > 0
        ? (selectedTransformerLoad / selectedTransformerRated) * 100
        : 0;

  return {
    geoJsonData: activeGeoJsonData,
    layersLoading: activeLayersLoading,
    refreshing: activeRefreshing,
    apiError: activeApiError,
    setApiError,
    loadGisLayers,
    refreshActiveLayers,
    dismissActiveError,
    drafts,
    allAssets: activeAllAssets,
    searchMatches,
    selectedAsset,
    selectedTransformer,
    assetDetailLoading,
    assetDetailError,
    assetLoading,
    assetWarnings,
    displayedDetails,
    selectedTransformerStatus,
    selectedTransformerLoadStatus,
    selectedTransformerRated,
    selectedTransformerLoad,
    selectedTransformerPercentage,
    totalVisibleAssets,
    transformersAtRisk,
    openSwitches,
    layerOptions,
  };
}
