
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';

import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

import { registerGridAssetMapIcons } from '../../common/gridAssetSvg';
import {
  applyBasemapMode,
  createBaseMapStyle,
  isDarkBasemap,
  type BasemapId,
} from '../../common/mapBasemaps';
import { VOLTAGE_LEVEL_COLORS } from './voltageColors';

import {
  buildDatabaseFeatures,
  buildMockAssetFeatures,
  buildMockConductorFeatures,
} from './gisMapData';

import type {
  GisMapProps,
  GisMapViewport,
  PointLayerDefinition,
  GisGeoJSON,
} from './gisMapTypes';

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

export function useGisMap(
  containerRef: React.RefObject<HTMLDivElement>,
  props: GisMapProps
) {
  const {
    assets,
    geoJsonData,
    basemap = 'muted',
    onSelectAsset,
    onViewportChange,
    onMapError,
  } = props;

  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const onSelectAssetRef = useRef(onSelectAsset);
  const onViewportChangeRef = useRef(onViewportChange);
  const onMapErrorRef = useRef(onMapError);
  const assetsRef = useRef(assets);
  const geoJsonDataRef = useRef(geoJsonData);
  const initialBasemapRef = useRef<BasemapId>(basemap);

  useEffect(() => {
    onSelectAssetRef.current = onSelectAsset;
  }, [onSelectAsset]);

  useEffect(() => {
    onViewportChangeRef.current = onViewportChange;
  }, [onViewportChange]);

  useEffect(() => {
    onMapErrorRef.current = onMapError;
  }, [onMapError]);

  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);

  useEffect(() => {
    geoJsonDataRef.current = geoJsonData;
  }, [geoJsonData]);

  useEffect(() => {
    const container = containerRef.current;

    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      center: [79.8997, 6.7969],
      zoom: 16,
      style: createBaseMapStyle(initialBasemapRef.current),
    });

    mapRef.current = map;

    let isCancelled = false;

    const emitViewport = () => {
      const currentContainer = containerRef.current;
      if (!currentContainer) return;

      const rect = currentContainer.getBoundingClientRect();

      if (rect.width <= 0 || rect.height <= 0) return;

      const viewport: GisMapViewport = {
        zoom: map.getZoom(),

        projectLngLat: (lng, lat) => {
          const point = map.project([lng, lat]);

          return {
            xPercent: (point.x / rect.width) * 100,
            yPercent: (point.y / rect.height) * 100,
          };
        },

        unprojectClientPoint: (clientX, clientY) => {
          const lngLat = map.unproject([
            clientX - rect.left,
            clientY - rect.top,
          ]);

          return {
            lng: lngLat.lng,
            lat: lngLat.lat,
          };
        },
      };

      onViewportChangeRef.current?.(viewport);
    };

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true }),
      'bottom-left'
    );
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }),
      'bottom-left'
    );

    // Map tile error handling (ignore aborted tile requests).
    map.on('error', event => {
      const errEvent = event as maplibregl.ErrorEvent & {
        sourceId?: string;
        tile?: { tileID?: unknown };
      };
      const errorObj = errEvent.error as Error | undefined;
      const errorMessage = errorObj?.message ?? '';

      if (
        errorObj?.name === 'AbortError' ||
        errorMessage.toLowerCase().includes('abort')
      ) {
        return;
      }

      console.error('[GisMap] MapLibre error:', {
        message: errorMessage || 'Unknown map/tile error',
        sourceId: errEvent.sourceId,
        tile: errEvent.tile?.tileID,
        error: errEvent.error,
      });

      onMapErrorRef.current?.(
        'Unable to load map tiles. Please check your internet connection.'
      );
    });

    map.on('sourcedata', event => {
      if (
        ['osm', 'satellite', 'dark'].includes(event.sourceId) &&
        event.sourceDataType === 'content' &&
        event.isSourceLoaded
      ) {
        onMapErrorRef.current?.(null);
      }
    });

    map.on('move', emitViewport);
    map.on('zoom', emitViewport);

    map.on('load', async () => {
      console.info('[GisMap] Map style and sources loaded.');

      try {
        await registerGridAssetMapIcons(map, [
          { id: 'substation-marker', kind: 'substation' },
          { id: 'pole-marker', kind: 'pole' },
          { id: 'transformer-marker', kind: 'transformer' },
          { id: 'switch-marker', kind: 'switch' },
          { id: 'meter-marker', kind: 'meter' },
        ]);

        if (isCancelled || mapRef.current !== map) return;

        // Use database assets when supplied; otherwise API GeoJSON or mock data.
        const currentAssets = assetsRef.current;
        const currentGeoJson = geoJsonDataRef.current;
        const databaseFeatures =
          currentAssets !== undefined
            ? buildDatabaseFeatures(currentAssets)
            : undefined;

        const assetFeatures =
          databaseFeatures !== undefined
            ? databaseFeatures.filter(
                feature =>
                  feature.geometry?.type === 'Point' &&
                  feature.properties.layer !== 'conductors' &&
                  feature.properties.layer !== 'feeders'
              )
            : currentGeoJson
              ? currentGeoJson.features.filter(
                  feature =>
                    feature.geometry?.type === 'Point' &&
                    feature.properties?.layer !== 'conductors' &&
                    feature.properties?.layer !== 'feeders'
                )
              : buildMockAssetFeatures();

        const conductorFeatures =
          databaseFeatures !== undefined
            ? databaseFeatures.filter(
                feature =>
                  feature.properties.layer === 'conductors' &&
                  (
                    feature.geometry?.type === 'LineString' ||
                    feature.geometry?.type === 'MultiLineString'
                  )
              )
            : currentGeoJson
              ? currentGeoJson.features.filter(
                  feature =>
                    (
                      feature.properties?.layer === 'conductors' ||
                      feature.properties?.layer === 'feeders' ||
                      !feature.properties?.layer
                    ) &&
                    (
                      feature.geometry?.type === 'LineString' ||
                      feature.geometry?.type === 'MultiLineString'
                    )
                )
              : buildMockConductorFeatures();

        // GeoJSON sources.
        map.addSource('grid-assets', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: assetFeatures,
          } as unknown as GeoJSON.FeatureCollection,
        });

        map.addSource('grid-conductors', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: conductorFeatures,
          } as unknown as GeoJSON.FeatureCollection,
        });

        // Conductor layer.
        map.addLayer({
          id: 'asset-conductors',
          type: 'line',
          source: 'grid-conductors',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': [
              'match',
              ['get', 'voltage_level'],
              '33kV',
              VOLTAGE_LEVEL_COLORS['33kV'],
              '11kV',
              VOLTAGE_LEVEL_COLORS['11kV'],
              '400V_LV',
              VOLTAGE_LEVEL_COLORS['400V_LV'],
              '#64748B',
            ],
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              12, 2,
              16, 3,
              19, 5,
            ],
            'line-opacity': 0.9,
          },
        });

        // Point layers.
        const pointLayers: PointLayerDefinition[] = [
          {
            id: 'asset-substations',
            category: 'substations',
            image: 'substation-marker',
            iconSize: 1.12,
            lowZoomSize: 0.52,
          },
          {
            id: 'asset-poles',
            category: 'poles',
            image: 'pole-marker',
            iconSize: 0.74,
            minzoom: 14.5,
            lowZoomSize: 0.48,
          },
          {
            id: 'asset-transformers',
            category: 'transformers',
            image: 'transformer-marker',
            iconSize: 1.02,
            minzoom: 13.5,
            lowZoomSize: 0.55,
          },
          {
            id: 'asset-switches',
            category: 'switches',
            image: 'switch-marker',
            iconSize: 0.94,
            minzoom: 13.5,
            lowZoomSize: 0.52,
          },
          {
            id: 'asset-meters',
            category: 'meters',
            image: 'meter-marker',
            iconSize: 0.72,
            minzoom: 14.5,
            lowZoomSize: 0.45,
          },
        ];

        pointLayers.forEach(item => {
          const startZoom = item.minzoom ?? 10;
          map.addLayer({
            id: item.id,
            type: 'symbol',
            source: 'grid-assets',
            minzoom: item.minzoom,
            filter: [
              '==',
              ['get', 'layer'],
              item.category,
            ],
            layout: {
              'icon-image': item.image,
              'icon-size': [
                'interpolate',
                ['linear'],
                ['zoom'],
                startZoom,
                item.lowZoomSize ?? item.iconSize * 0.6,
                16.5,
                item.iconSize,
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'icon-anchor': 'center',
            },
          });

          map.on('click', item.id, event => {
            const feature = event.features?.[0];
            const assetId = feature?.properties?.asset_id;

            if (assetId) {
              onSelectAssetRef.current(String(assetId));
            }
          });

          map.on('mouseenter', item.id, () => {
            map.getCanvas().style.cursor = 'pointer';
          });

          map.on('mouseleave', item.id, () => {
            map.getCanvas().style.cursor = '';
          });
        });

        // Asset labels.
        map.addLayer({
          id: 'asset-labels',
          type: 'symbol',
          source: 'grid-assets',
          layout: {
            'text-field': ['get', 'code'],
            'text-font': ['Open Sans Regular'],
            'text-size': 10,
            'text-offset': [0, 1.5],
            'text-anchor': 'top',
            'text-allow-overlap': false,
            'symbol-placement': 'point',
          },
          paint: {
            'text-color': isDarkBasemap(initialBasemapRef.current)
              ? '#F8FAFC'
              : '#334155',
            'text-halo-color': isDarkBasemap(initialBasemapRef.current)
              ? '#0F172A'
              : '#FFFFFF',
            'text-halo-width': 2,
          },
          minzoom: 17,
        });

        // Conductor click handling.
        map.on('click', 'asset-conductors', event => {
          const feature = event.features?.[0];
          const assetId = feature?.properties?.asset_id;

          if (assetId) {
            onSelectAssetRef.current(String(assetId));
          }
        });

        map.on('mouseenter', 'asset-conductors', () => {
          map.getCanvas().style.cursor = 'pointer';
        });

        map.on('mouseleave', 'asset-conductors', () => {
          map.getCanvas().style.cursor = '';
        });

        if (isCancelled || mapRef.current !== map) return;

        setMapReady(true);
        emitViewport();

        requestAnimationFrame(() => {
          if (isCancelled || mapRef.current !== map) return;

          map.resize();
          emitViewport();
        });
      } catch (error) {
        console.error('[GisMap] Failed to initialise map layers:', error);

        onMapErrorRef.current?.(
          'Unable to initialise GIS map layers.'
        );
      }
    });

    // Resize observer.
    const resizeObserver = new ResizeObserver(() => {
      map.resize();
      emitViewport();
    });

    resizeObserver.observe(container);

    return () => {
      isCancelled = true;
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [containerRef]);

  // Apply basemap mode in-place without recreating sources or icons.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    applyBasemapMode(map, basemap);

    if (map.getLayer('asset-labels')) {
      const dark = isDarkBasemap(basemap);
      map.setPaintProperty(
        'asset-labels',
        'text-color',
        dark ? '#F8FAFC' : '#334155'
      );
      map.setPaintProperty(
        'asset-labels',
        'text-halo-color',
        dark ? '#0F172A' : '#FFFFFF'
      );
    }
  }, [basemap, mapReady]);

  return {
    mapRef,
    mapReady,
  };
}
