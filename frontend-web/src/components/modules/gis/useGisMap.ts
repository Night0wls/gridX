
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';

import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

import { registerGridAssetMapIcons } from '../../common/gridAssetSvg';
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
} from './gisMapTypes';

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

export function useGisMap(
  containerRef: React.RefObject<HTMLDivElement>,
  props: GisMapProps
) {
  const {
    assets,
    onSelectAsset,
    onViewportChange,
    onMapError,
  } = props;

  const mapRef = useRef<MapLibreMap | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const onSelectAssetRef = useRef(onSelectAsset);
  const onViewportChangeRef = useRef(onViewportChange);
  const onMapErrorRef = useRef(onMapError);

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
    const container = containerRef.current;

    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      center: [79.8997, 6.7969],
      zoom: 16,
      style: {
        version: 8,
        glyphs:
          'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
        sources: {
          osm: {
            type: 'raster',
            tiles: [
              'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            attribution: '© OpenStreetMap contributors',
          },
        },
        layers: [
          {
            id: 'osm-basemap',
            type: 'raster',
            source: 'osm',
          },
        ],
      },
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
      new maplibregl.NavigationControl(),
      'top-right'
    );

    // Map tile error handling.
    map.on('error', event => {
      console.error('[GisMap] MapLibre error:', {
        message: event.error?.message,
        error: event.error,
      });

      onMapErrorRef.current?.(
        'Unable to load map tiles. Please check your internet connection.'
      );
    });

    map.on('sourcedata', event => {
      if (
        event.sourceId === 'osm' &&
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

        // Use database assets when supplied; otherwise use mock data.
        const databaseFeatures =
          assets !== undefined
            ? buildDatabaseFeatures(assets)
            : undefined;

        const assetFeatures =
          databaseFeatures !== undefined
            ? databaseFeatures.filter(
                feature => feature.geometry.type === 'Point'
              )
            : buildMockAssetFeatures();

        const conductorFeatures =
          databaseFeatures !== undefined
            ? databaseFeatures.filter(
                feature =>
                  feature.properties.layer === 'conductors' &&
                  (
                    feature.geometry.type === 'LineString' ||
                    feature.geometry.type === 'MultiLineString'
                  )
              )
            : buildMockConductorFeatures();

        // GeoJSON sources.
        map.addSource('grid-assets', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: assetFeatures,
          } as any,
        });

        map.addSource('grid-conductors', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: conductorFeatures,
          } as any,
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
            iconSize: 1.2,
          },
          {
            id: 'asset-poles',
            category: 'poles',
            image: 'pole-marker',
            iconSize: 0.85,
          },
          {
            id: 'asset-transformers',
            category: 'transformers',
            image: 'transformer-marker',
            iconSize: 1.1,
          },
          {
            id: 'asset-switches',
            category: 'switches',
            image: 'switch-marker',
            iconSize: 0.95,
          },
          {
            id: 'asset-meters',
            category: 'meters',
            image: 'meter-marker',
            iconSize: 0.8,
          },
        ];

        pointLayers.forEach(item => {
          map.addLayer({
            id: item.id,
            type: 'symbol',
            source: 'grid-assets',
            filter: [
              '==',
              ['get', 'layer'],
              item.category,
            ],
            layout: {
              'icon-image': item.image,
              'icon-size': item.iconSize,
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
            'text-color': '#334155',
            'text-halo-color': '#FFFFFF',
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
  }, []);

  return {
    mapRef,
    mapReady,
  };
}
