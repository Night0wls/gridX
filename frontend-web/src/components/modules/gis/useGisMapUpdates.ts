
import { useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';

import type { MaintenanceAsset } from '../../../services/maintenanceService';
import type { GisGeoJSON } from './gisMapTypes';

type MapRef = React.MutableRefObject<maplibregl.Map | null>;

interface UseGisMapUpdatesProps {
  mapRef: MapRef;
  mapReady: boolean;
  assets?: MaintenanceAsset[];
  geoJsonData?: GisGeoJSON | null;
  resizeKey?: string | number;
  layers: {
    substations: boolean;
    feeders: boolean;
    poles: boolean;
    conductors: boolean;
    transformers: boolean;
    switches: boolean;
    meters: boolean;
  };
}

export function useGisMapUpdates({
  mapRef,
  mapReady,
  assets,
  geoJsonData,
  resizeKey,
  layers,
}: UseGisMapUpdatesProps) {
  // Update map when database assets arrive.
  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || assets === undefined) return;

    const features = assets.flatMap(asset => {
      const layerByType: Record<string, string> = {
        SUBSTATION: 'substations',
        POLE: 'poles',
        TRANSFORMER: 'transformers',
        SWITCH: 'switches',
        METER: 'meters',
        CONDUCTOR: 'conductors',
      };

      const layer = layerByType[asset.type.toUpperCase()];
      const geometry = asset.geometry;

      if (
        !layer ||
        !geometry ||
        !['Point', 'LineString', 'MultiLineString'].includes(
          geometry.type
        ) ||
        !Array.isArray(geometry.coordinates)
      ) {
        return [];
      }

      return [{
        type: 'Feature' as const,
        geometry: geometry as any,
        properties: {
          asset_id: asset.id,
          code: asset.code,
          name: asset.code,
          layer,
          voltage_level: asset.voltage,
          location_source:
            asset.properties.location_source ?? 'UNAVAILABLE',
        },
      }];
    });

    const pointFeatures = features.filter(
      feature => feature.geometry.type === 'Point'
    );

    const conductorFeatures = features.filter(
      feature =>
        feature.properties.layer === 'conductors' &&
        (
          feature.geometry.type === 'LineString' ||
          feature.geometry.type === 'MultiLineString'
        )
    );

    const pointSource = map.getSource(
      'grid-assets'
    ) as maplibregl.GeoJSONSource | undefined;

    const conductorSource = map.getSource(
      'grid-conductors'
    ) as maplibregl.GeoJSONSource | undefined;

    pointSource?.setData({
      type: 'FeatureCollection',
      features: pointFeatures,
    } as any);

    conductorSource?.setData({
      type: 'FeatureCollection',
      features: conductorFeatures,
    } as any);
  }, [assets, mapReady, mapRef]);

  // Update map when API GeoJSON arrives.
  // Database assets take priority when available.
  useEffect(() => {
    const map = mapRef.current;

    if (
      !map ||
      !mapReady ||
      !geoJsonData ||
      assets !== undefined
    ) {
      return;
    }

    const assetSource = map.getSource(
      'grid-assets'
    ) as maplibregl.GeoJSONSource | undefined;

    const conductorSource = map.getSource(
      'grid-conductors'
    ) as maplibregl.GeoJSONSource | undefined;

    if (!assetSource || !conductorSource) return;

    const pointFeatures = geoJsonData.features.filter(
      feature => feature.geometry.type === 'Point'
    );

    const conductorFeatures = geoJsonData.features.filter(
      feature => feature.geometry.type === 'LineString'
    );

    assetSource.setData({
      type: 'FeatureCollection',
      features: pointFeatures,
    } as any);

    conductorSource.setData({
      type: 'FeatureCollection',
      features: conductorFeatures,
    } as any);

    console.info(
      '[GisMap] Updated map with API GeoJSON:',
      geoJsonData.features.length,
      'features'
    );
  }, [geoJsonData, mapReady, assets, mapRef]);

  // Resize map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.resize();

    const timer = window.setTimeout(() => {
      map.resize();
    }, 200);

    return () => window.clearTimeout(timer);
  }, [resizeKey, mapRef]);

  // Update layer visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const feederVisibility = layers.feeders;

    const visibility: Record<string, boolean> = {
      'asset-substations': layers.substations,
      'asset-poles': feederVisibility && layers.poles,
      'asset-transformers': feederVisibility && layers.transformers,
      'asset-switches': feederVisibility && layers.switches,
      'asset-meters': feederVisibility && layers.meters,
      'asset-conductors': feederVisibility && layers.conductors,
      'asset-labels':
        layers.substations ||
        (
          feederVisibility &&
          (
            layers.poles ||
            layers.transformers ||
            layers.switches ||
            layers.meters
          )
        ),
    };

    Object.entries(visibility).forEach(([layerId, visible]) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(
          layerId,
          'visibility',
          visible ? 'visible' : 'none'
        );
      }
    });
  }, [layers, mapReady, mapRef]);
}
