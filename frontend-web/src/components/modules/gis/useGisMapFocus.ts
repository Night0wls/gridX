
import { useEffect, useRef } from 'react';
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
import type { MapFocusTarget } from '../../../App';

interface UseGisMapFocusProps {
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  mapReady: boolean;
  focusAssetId: string | null;
  focusTarget?: MapFocusTarget | null;
  assets?: MaintenanceAsset[];
  geoJsonData?: GisGeoJSON | null;
}

export function useGisMapFocus({
  mapRef,
  mapReady,
  focusAssetId,
  focusTarget,
  assets,
  geoJsonData,
}: UseGisMapFocusProps): void {
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);

  // Handle coordinate-based focus and user-location marker.
  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !focusTarget) return;

    map.flyTo({
      center: focusTarget.coordinates,
      zoom: focusTarget.zoom ?? 16.5,
      duration: 900,
    });

    if (focusTarget.isUserLocation) {
      userMarkerRef.current?.remove();

      const element = document.createElement('div');

      element.style.width = '16px';
      element.style.height = '16px';
      element.style.borderRadius = '9999px';
      element.style.backgroundColor = '#0B57D0';
      element.style.border = '3px solid #FFFFFF';
      element.style.boxShadow =
        '0 0 0 6px rgba(11, 87, 208, 0.25)';

      userMarkerRef.current = new maplibregl.Marker({
        element,
      })
        .setLngLat(focusTarget.coordinates)
        .addTo(map);
    } else {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
    }
  }, [focusTarget, mapReady, mapRef]);

  // Handle selected asset focus.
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
        const rawCoordinates: unknown =
          apiFeature.geometry.coordinates;

        if (
          Array.isArray(rawCoordinates) &&
          typeof rawCoordinates[0] === 'number' &&
          typeof rawCoordinates[1] === 'number'
        ) {
          coordinates = [
            rawCoordinates[0],
            rawCoordinates[1],
          ];
        }
      } else if (
        apiFeature?.geometry.type === 'LineString'
      ) {
        const rawCoordinates: unknown =
          apiFeature.geometry.coordinates;

        if (Array.isArray(rawCoordinates)) {
          const point: unknown = rawCoordinates[0];

          if (
            Array.isArray(point) &&
            typeof point[0] === 'number' &&
            typeof point[1] === 'number'
          ) {
            coordinates = [point[0], point[1]];
          }
        }
      } else if (
        apiFeature?.geometry.type === 'MultiLineString'
      ) {
        const rawCoordinates: unknown =
          apiFeature.geometry.coordinates;

        if (
          Array.isArray(rawCoordinates) &&
          Array.isArray(rawCoordinates[0])
        ) {
          const point: unknown = rawCoordinates[0][0];

          if (
            Array.isArray(point) &&
            typeof point[0] === 'number' &&
            typeof point[1] === 'number'
          ) {
            coordinates = [point[0], point[1]];
          }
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

  // Remove the user marker when the hook is unmounted.
  useEffect(() => {
    return () => {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
    };
  }, []);
}
