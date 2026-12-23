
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
import { registerGridAssetMapIcons } from '../../common/gridAssetSvg';
import type { MaintenanceAsset } from '../../../services/maintenanceService';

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
  assets?: MaintenanceAsset[];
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

function buildDatabaseFeatures(assets: MaintenanceAsset[]) {
  const layerByType: Record<string, string> = {
    SUBSTATION: 'substations',
    POLE: 'poles',
    TRANSFORMER: 'transformers',
    SWITCH: 'switches',
    METER: 'meters',
    CONDUCTOR: 'conductors',
  };

  return assets.flatMap(asset => {
    const layer = layerByType[asset.type.toUpperCase()];
    const geometry = asset.geometry;

    if (!layer || !geometry) return [];

    if (
      geometry.type !== 'Point' &&
      geometry.type !== 'LineString' &&
      geometry.type !== 'MultiLineString'
    ) {
      return [];
    }

    if (!Array.isArray(geometry.coordinates)) return [];

    return [{
      type: 'Feature' as const,
      geometry,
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
}

interface PointLayerDefinition {
  id: string;
  category: string;
  image: string;
  iconSize: number;
}

export const GisMap: React.FC<GisMapProps> = ({
  assets,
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

    const emitViewport = () => {
      const container = mapContainer.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      onViewportChangeRef.current?.({
        zoom: map.getZoom(),
        projectLngLat: (lng, lat) => {
          const pt = map.project([lng, lat]);

          return {
            xPercent: (pt.x / rect.width) * 100,
            yPercent: (pt.y / rect.height) * 100,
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

    let isCancelled = false;

    // ==========================================================
    // MAP LOAD
    // ==========================================================

    map.on('load', async () => {
      console.info('[GisMap] Map style and sources loaded.');

      await registerGridAssetMapIcons(map, [
        { id: 'substation-marker', kind: 'substation' },
        { id: 'pole-marker', kind: 'pole' },
        { id: 'transformer-marker', kind: 'transformer' },
        { id: 'switch-marker', kind: 'switch' },
        { id: 'meter-marker', kind: 'meter' },
      ]);

      if (isCancelled || mapRef.current !== map) return;

      // --------------------------------------------------------
      // MOCK FALLBACK POINT FEATURES
      // --------------------------------------------------------

      const mockAssetFeatures = [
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
      // MOCK FALLBACK CONDUCTOR FEATURES
      // --------------------------------------------------------

      const mockConductorFeatures = INITIAL_CONDUCTORS.map(asset => ({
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
      // SELECT DATABASE OR FALLBACK FEATURES
      // --------------------------------------------------------

      const databaseFeatures =
        assets !== undefined
          ? buildDatabaseFeatures(assets)
          : undefined;

      const assetFeatures =
        databaseFeatures !== undefined
          ? databaseFeatures.filter(
              feature => feature.geometry.type === 'Point'
            )
          : mockAssetFeatures;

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
          : mockConductorFeatures;

      // --------------------------------------------------------
      // ADD GEOJSON SOURCES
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
      // ADD CONDUCTOR LAYER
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
      // ADD POINT LAYERS
      // --------------------------------------------------------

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

      // --------------------------------------------------------
      // ADD ASSET LABELS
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
      // CONDUCTOR CLICK HANDLING
      // --------------------------------------------------------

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

      // --------------------------------------------------------
      // MARK MAP AS READY
      // --------------------------------------------------------

      if (isCancelled || mapRef.current !== map) return;

      setMapReady(true);
      emitViewport();

      requestAnimationFrame(() => {
        if (isCancelled || mapRef.current !== map) return;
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
      isCancelled = true;
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // ============================================================
  // UPDATE MAP WHEN DATABASE ASSETS ARRIVE
  // ============================================================

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || assets === undefined) return;

    const features = buildDatabaseFeatures(assets);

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
  }, [assets, mapReady]);

  // ============================================================
  // UPDATE MAP WHEN API GEOJSON ARRIVES
  // DATABASE ASSETS TAKE PRIORITY WHEN AVAILABLE
  // ============================================================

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
  }, [geoJsonData, mapReady, assets]);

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
  }, [layers, mapReady]);

  // ============================================================
  // FOCUS SELECTED ASSET
  // ============================================================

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
      const apiFeature = geoJsonDataRef.current?.features.find(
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
      } else if (apiFeature?.geometry.type === 'LineString') {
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

    if (coordinates) {
      map.flyTo({
        center: coordinates,
        zoom: 18,
        duration: 1000,
      });
    }
  }, [focusAssetId, mapReady, assets]);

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
