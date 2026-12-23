
import { useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';

import {
  INITIAL_SUBSTATIONS,
  INITIAL_POLES,
  INITIAL_CONDUCTORS,
  INITIAL_TRANSFORMERS,
  INITIAL_SWITCHES,
  INITIAL_METERS,
} from '../../../services/mockData';

import type { MaintenanceAsset } from '../../../services/maintenanceService';
import type { GisGeoJSON } from './gisMapTypes';

interface UseGisMapFocusProps {
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  mapReady: boolean;
  focusAssetId: string | null;
  assets?: MaintenanceAsset[];
  geoJsonData?: GisGeoJSON | null;
}

export function useGisMapFocus({
  mapRef,
  mapReady,
  focusAssetId,
  assets,
  geoJsonData,
}: UseGisMapFocusProps) {
  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !focusAssetId) return;

    let coordinates: [number, number] | undefined;

    // First: database asset geometry.
    const selectedAsset = assets?.find(
      asset => asset.id === focusAssetId
    );

    const geometry = selectedAsset?.geometry;

    if (geometry) {
      const rawCoordinates: unknown = geometry.coordinates;
      let point: unknown;

      if (geometry.type === 'Point') {
        point = rawCoordinates;
      } else if (geometry.type === 'LineString') {
        if (Array.isArray(rawCoordinates)) {
          point = rawCoordinates[0];
        }
      } else if (geometry.type === 'MultiLineString') {
        if (
          Array.isArray(rawCoordinates) &&
          Array.isArray(rawCoordinates[0])
        ) {
          point = rawCoordinates[0][0];
        }
      }

      if (
        Array.isArray(point) &&
        typeof point[0] === 'number' &&
        typeof point[1] === 'number' &&
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1])
      ) {
        coordinates = [point[0], point[1]];
      }
    }

    // Second: API GeoJSON.
    if (!coordinates) {
      const apiFeature = geoJsonData?.features.find(
        feature =>
          String(feature.properties.asset_id) === focusAssetId ||
          String(feature.id) === focusAssetId ||
          String(feature.properties.code) === focusAssetId
      );

      if (apiFeature?.geometry.type === 'Point') {
        coordinates = [
          Number(apiFeature.geometry.coordinates[0]),
          Number(apiFeature.geometry.coordinates[1]),
        ];
      } else if (
        apiFeature?.geometry.type === 'LineString'
      ) {
        const point = apiFeature.geometry.coordinates[0];

        if (Array.isArray(point)) {
          coordinates = [
            Number(point[0]),
            Number(point[1]),
          ];
        }
      }
    }

    // Third: mock fallback.
    if (!coordinates) {
      const asset = [
        ...INITIAL_SUBSTATIONS,
        ...INITIAL_POLES,
        ...INITIAL_TRANSFORMERS,
        ...INITIAL_SWITCHES,
      ].find(item => item.id === focusAssetId);

      const meter = INITIAL_METERS.find(
        item => item.id === focusAssetId
      );

      const conductor = INITIAL_CONDUCTORS.find(
        item => item.id === focusAssetId
      );

      coordinates =
        asset?.coordinates ??
        meter?.coordinates ??
        conductor?.coordinates[0];
    }

    // Move map to selected asset.
    if (coordinates) {
      map.flyTo({
        center: coordinates,
        zoom: 18,
        duration: 1000,
      });
    }
  }, [focusAssetId, mapReady, assets, geoJsonData, mapRef]);
}
