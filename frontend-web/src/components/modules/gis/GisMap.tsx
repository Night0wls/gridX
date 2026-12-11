
import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import {
  INITIAL_SUBSTATIONS,
  INITIAL_POLES,
  INITIAL_CONDUCTORS,
  INITIAL_TRANSFORMERS,
  INITIAL_SWITCHES,
  INITIAL_METERS,
} from '../../../services/mockData';

import { VOLTAGE_LEVEL_COLORS } from './voltageColors';

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

type GisGeoJSONFeature = {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: 'Point' | 'LineString';
    coordinates: number[] | number[][];
  };
  properties: {
    asset_id: string;
    code: string;
    name?: string;
    layer: string;
    voltage_level?: string;
    [key: string]: unknown;
  };
};

type GisGeoJSON = {
  type: 'FeatureCollection';
  features: GisGeoJSONFeature[];
};

export interface GisMapViewport {
  zoom: number;
  projectLngLat: (
    lng: number,
    lat: number
  ) => { xPercent: number; yPercent: number } | null;
  unprojectClientPoint: (
    clientX: number,
    clientY: number
  ) => { lng: number; lat: number } | null;
}

interface GisMapProps {
  layers: {
    substations: boolean;
    feeders: boolean;
    poles: boolean;
    conductors: boolean;
    transformers: boolean;
    switches: boolean;
    meters: boolean;
  };

  onSelectAsset: (assetId: string) => void;
  focusAssetId: string | null;

  resizeKey?: string | number;

  onViewportChange?: (viewport: GisMapViewport) => void;

  geoJsonData?: GisGeoJSON | null;

  onMapError?: (message: string | null) => void;
}

interface PointLayerDefinition {
  id: string;
  category: string;
  image: string;
}

const createMarkerImage = (
  category: string,
  color: string
): ImageData => {
  const canvas = document.createElement('canvas');

  canvas.width = 48;
  canvas.height = 48;

  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Unable to create marker canvas');
  }

  const center = 24;

  switch (category) {
    case 'substations':
      context.fillStyle = color;
      context.fillRect(12, 12, 24, 24);
      break;

    case 'poles':
    case 'meters':
      context.beginPath();
      context.arc(center, center, 11, 0, Math.PI * 2);
      context.fillStyle = color;
      context.fill();
      break;

    case 'transformers':
      context.fillStyle = color;
      context.fillRect(12, 12, 24, 24);
      break;

    case 'switches':
      context.beginPath();
      context.moveTo(center, 8);
      context.lineTo(40, center);
      context.lineTo(center, 40);
      context.lineTo(8, center);
      context.closePath();
      context.fillStyle = color;
      context.fill();
      break;
  }

  return context.getImageData(0, 0, 48, 48);
};

export const GisMap: React.FC<GisMapProps> = ({
  layers,
  onSelectAsset,
  focusAssetId,
  resizeKey,
  onViewportChange,
  geoJsonData,
  onMapError,
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);

  const onSelectAssetRef = useRef(onSelectAsset);
  const onViewportChangeRef = useRef(onViewportChange);
  const onMapErrorRef = useRef(onMapError);

  const geoJsonDataRef = useRef(geoJsonData);

  const [mapReady, setMapReady] = useState(false);

  // Keep the latest callbacks and API data available.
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
    geoJsonDataRef.current = geoJsonData;
  }, [geoJsonData]);

  // ============================================================
  // INITIALISE MAP
  // ============================================================

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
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

    // ==========================================================
    // VIEWPORT INFORMATION
    // ==========================================================

    const emitViewport = () => {
      const container = mapContainer.current;

      if (!container) return;

      const rect = container.getBoundingClientRect();

      if (rect.width <= 0 || rect.height <= 0) return;

      onViewportChangeRef.current?.({
        zoom: map.getZoom(),

        projectLngLat: (lng: number, lat: number) => {
          const pt = map.project([lng, lat]);

          return {
            xPercent: (pt.x / rect.width) * 100,
            yPercent: (pt.y / rect.height) * 100,
          };
        },

        unprojectClientPoint: (
          clientX: number,
          clientY: number
        ) => {
          const lngLat = map.unproject([
            clientX - rect.left,
            clientY - rect.top,
          ]);

          return {
            lng: lngLat.lng,
            lat: lngLat.lat,
          };
        },
      });
    };

    map.addControl(
      new maplibregl.NavigationControl(),
      'top-right'
    );

    // ==========================================================
    // MAP TILE / OFFLINE ERROR HANDLING
    // ==========================================================

    map.on('error', event => {
      const message =
        event.error?.message ??
        'Unable to load map tiles. Check your internet connection.';

      console.error('[GisMap] MapLibre error:', {
        message,
        error: event.error,
      });

      onMapErrorRef.current?.(
        'Map tiles could not be loaded. Check your internet connection.'
      );
    });

    map.on('idle', () => {
      // Clear the banner after the map successfully becomes idle.
      if (map.isStyleLoaded()) {
        onMapErrorRef.current?.(null);
      }
    });

    map.on('move', emitViewport);
    map.on('zoom', emitViewport);

    // ==========================================================
    // MAP LOAD
    // ==========================================================

    map.on('load', () => {
      console.info('[GisMap] Map style and sources loaded.');

      onMapErrorRef.current?.(null);

      // --------------------------------------------------------
      // 1. CREATE MARKER IMAGES
      // --------------------------------------------------------

      const markerDefinitions = [
        {
          name: 'substation-marker',
          category: 'substations',
          color: '#EF4444',
        },
        {
          name: 'pole-marker',
          category: 'poles',
          color: '#F59E0B',
        },
        {
          name: 'transformer-marker',
          category: 'transformers',
          color: '#3B82F6',
        },
        {
          name: 'switch-marker',
          category: 'switches',
          color: '#475569',
        },
        {
          name: 'meter-marker',
          category: 'meters',
          color: '#EF4444',
        },
      ];

      markerDefinitions.forEach(marker => {
        if (!map.hasImage(marker.name)) {
          map.addImage(
            marker.name,
            createMarkerImage(
              marker.category,
              marker.color
            ),
            { pixelRatio: 2 }
          );
        }
      });

      // --------------------------------------------------------
      // 2. CREATE MOCK FALLBACK POINT FEATURES
      // --------------------------------------------------------

      const assetFeatures = [
        ...INITIAL_SUBSTATIONS.map(asset => ({
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: asset.coordinates,
          },
          properties: {
            asset_id: asset.id,
            code: asset.code,
            name: asset.name,
            layer: 'substations',
          },
        })),

        ...INITIAL_POLES.map(asset => ({
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: asset.coordinates,
          },
          properties: {
            asset_id: asset.id,
            code: asset.code,
            name: asset.code,
            layer: 'poles',
          },
        })),

        ...INITIAL_TRANSFORMERS.map(asset => ({
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: asset.coordinates,
          },
          properties: {
            asset_id: asset.id,
            code: asset.code,
            name: asset.code,
            layer: 'transformers',
          },
        })),

        ...INITIAL_SWITCHES.map(asset => ({
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: asset.coordinates,
          },
          properties: {
            asset_id: asset.id,
            code: asset.code,
            name: asset.code,
            layer: 'switches',
          },
        })),

        ...INITIAL_METERS.map(asset => ({
          type: 'Feature' as const,
          geometry: {
            type: 'Point' as const,
            coordinates: asset.coordinates,
          },
          properties: {
            asset_id: asset.id,
            code: asset.meter_no,
            name: asset.customer_name,
            layer: 'meters',
          },
        })),
      ];

      // --------------------------------------------------------
      // 3. CREATE MOCK FALLBACK CONDUCTOR FEATURES
      // --------------------------------------------------------

      const conductorFeatures = INITIAL_CONDUCTORS.map(asset => ({
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: asset.coordinates,
        },
        properties: {
          asset_id: asset.id,
          code: asset.code,
          name: asset.code,
          layer: 'conductors',
          voltage_level: asset.voltage_level,
        },
      }));

      // --------------------------------------------------------
      // 4. ADD GEOJSON SOURCES
      // --------------------------------------------------------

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

      // --------------------------------------------------------
      // 5. ADD CONDUCTOR LAYER
      // --------------------------------------------------------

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

      // --------------------------------------------------------
      // 6. ADD POINT LAYERS
      // --------------------------------------------------------

      const pointLayers: PointLayerDefinition[] = [
        {
          id: 'asset-substations',
          category: 'substations',
          image: 'substation-marker',
        },
        {
          id: 'asset-poles',
          category: 'poles',
          image: 'pole-marker',
        },
        {
          id: 'asset-transformers',
          category: 'transformers',
          image: 'transformer-marker',
        },
        {
          id: 'asset-switches',
          category: 'switches',
          image: 'switch-marker',
        },
        {
          id: 'asset-meters',
          category: 'meters',
          image: 'meter-marker',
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
            'icon-size': 1,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-anchor': 'center',
          },
        });

        map.on('click', item.id, event => {
          const feature = event.features?.[0];

          const assetId =
            feature?.properties?.asset_id;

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

      // --------------------------------------------------------
      // 7. ADD ASSET LABELS
      // --------------------------------------------------------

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

      // --------------------------------------------------------
      // 8. CONDUCTOR CLICK HANDLING
      // --------------------------------------------------------

      map.on('click', 'asset-conductors', event => {
        const feature = event.features?.[0];

        const assetId =
          feature?.properties?.asset_id;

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

      // --------------------------------------------------------
      // 9. MARK MAP AS READY
      // --------------------------------------------------------

      setMapReady(true);

      emitViewport();

      requestAnimationFrame(() => {
        map.resize();
        emitViewport();
      });
    });

    // ==========================================================
    // MAP RESIZE OBSERVER
    // ==========================================================

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
      emitViewport();
    });

    resizeObserver.observe(mapContainer.current);

    return () => {
      resizeObserver.disconnect();

      map.remove();

      mapRef.current = null;

      setMapReady(false);
    };
  }, []);

  // ============================================================
  // UPDATE MAP WHEN API GEOJSON ARRIVES
  // ============================================================

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !geoJsonData) return;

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
  }, [geoJsonData, mapReady]);

  // ============================================================
  // RESIZE MAP
  // ============================================================

  useEffect(() => {
    const map = mapRef.current;

    if (!map) return;

    map.resize();

    const timer = window.setTimeout(() => {
      map.resize();
    }, 200);

    return () => window.clearTimeout(timer);
  }, [resizeKey]);

  // ============================================================
  // UPDATE LAYER VISIBILITY
  // ============================================================

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady) return;

    const feederVisibility = layers.feeders;

    const visibility: Record<string, boolean> = {
      'asset-substations': layers.substations,

      'asset-poles':
        feederVisibility && layers.poles,

      'asset-transformers':
        feederVisibility && layers.transformers,

      'asset-switches':
        feederVisibility && layers.switches,

      'asset-meters':
        feederVisibility && layers.meters,

      'asset-conductors':
        feederVisibility && layers.conductors,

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

    Object.entries(visibility).forEach(
      ([layerId, visible]) => {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(
            layerId,
            'visibility',
            visible ? 'visible' : 'none'
          );
        }
      }
    );
  }, [layers, mapReady]);

  // ============================================================
  // FOCUS SELECTED ASSET
  // ============================================================

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !focusAssetId) return;

    // First search the API GeoJSON data.
    const apiFeature = geoJsonDataRef.current?.features.find(
      feature =>
        String(feature.properties.asset_id) === focusAssetId ||
        String(feature.id) === focusAssetId ||
        String(feature.properties.code) === focusAssetId
    );

    let coordinates:
      | [number, number]
      | undefined;

    if (apiFeature) {
      const geometry = apiFeature.geometry;

      if (geometry.type === 'Point') {
        coordinates = [
          Number(geometry.coordinates[0]),
          Number(geometry.coordinates[1]),
        ];
      } else if (
        geometry.type === 'LineString' &&
        geometry.coordinates.length > 0
      ) {
        const firstCoordinate = geometry.coordinates[0];

        if (Array.isArray(firstCoordinate)) {
          coordinates = [
            Number(firstCoordinate[0]),
            Number(firstCoordinate[1]),
          ];
        }
      }
    }

    // If API data doesn't contain the asset, use mock data.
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

    if (coordinates) {
      map.flyTo({
        center: coordinates,
        zoom: 18,
        duration: 1000,
      });
    }
  }, [focusAssetId, mapReady]);

  // ============================================================
  // MAP CONTAINER
  // ============================================================

  return (
    <div
      ref={mapContainer}
      style={{
        width: '100%',
        height: '100%',
        minHeight: '420px',
      }}
    />
  );
};

export default GisMap;
