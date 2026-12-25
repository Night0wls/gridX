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
import { BasemapSwitcher } from '../../common/BasemapSwitcher';
import {
  applyBasemapMode,
  createBaseMapStyle,
  isDarkBasemap,
  type BasemapId,
} from '../../common/mapBasemaps';
import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';
import type { GlobalFiltersState } from '../../layout';
import type { MapFocusTarget } from '../../../App';

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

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
  focusTarget?: MapFocusTarget | null;
  globalFilters?: GlobalFiltersState;
  resizeKey?: string | number;
  basemap?: BasemapId;
  onBasemapChange?: (basemap: BasemapId) => void;
  showBasemapSwitcher?: boolean;
  onViewportChange?: (viewport: GisMapViewport) => void;
}

function buildDatabaseFeatures(
  assets: MaintenanceAsset[]
) {

  const layerByType: Record<string, string> = {
    SUBSTATION: 'substations',
    POLE: 'poles',
    TRANSFORMER: 'transformers',
    SWITCH: 'switches',
    METER: 'meters',
    CONDUCTOR: 'conductors',
  };

  return assets.flatMap(asset => {

    const layer = layerByType[
      asset.type.toUpperCase()
    ];

    const geometry = asset.geometry;

    if (!layer || !geometry) {
      return [];
    }

    if (
      geometry.type !== 'Point' &&
      geometry.type !== 'LineString' &&
      geometry.type !== 'MultiLineString'
    ) {
      return [];
    }

    if (!Array.isArray(geometry.coordinates)) {
      return [];
    }

    return [{
      type: 'Feature' as const,

      geometry,

      properties: {
        asset_id: asset.id,
        code: asset.code,
        name: asset.code,
        layer,
        voltage_level: asset.voltage,
        load_status: String(asset.properties.load_status ?? 'NORMAL'),
        current_state: String(asset.properties.current_state ?? ''),
        location_source:
          asset.properties.location_source ??
          'UNAVAILABLE',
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
  focusTarget,
  globalFilters,
  resizeKey,
  basemap,
  onBasemapChange,
  showBasemapSwitcher = false,
  onViewportChange,
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectAssetRef = useRef(onSelectAsset);
  const onViewportChangeRef = useRef(onViewportChange);

  const [mapReady, setMapReady] = useState(false);
  const [internalBasemap, setInternalBasemap] = useState<BasemapId>(
    basemap ?? 'muted'
  );
  const activeBasemap: BasemapId = basemap ?? internalBasemap;
  const initialBasemapRef = useRef<BasemapId>(activeBasemap);

  const handleBasemapChange = (next: BasemapId) => {
    if (basemap === undefined) {
      setInternalBasemap(next);
    }
    onBasemapChange?.(next);
  };

  useEffect(() => {
    onSelectAssetRef.current = onSelectAsset;
  }, [onSelectAsset]);

  useEffect(() => {
    onViewportChangeRef.current = onViewportChange;
  }, [onViewportChange]);

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      center: [79.8997, 6.7969],
      zoom: 16,
      style: createBaseMapStyle(initialBasemapRef.current),
    });

    mapRef.current = map;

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
        unprojectClientPoint: (clientX: number, clientY: number) => {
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
      new maplibregl.NavigationControl({ showCompass: true }),
      'bottom-left'
    );
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }),
      'bottom-left'
    );

    map.on('error', (event) => {
      const errEvent = event as maplibregl.ErrorEvent & {
        sourceId?: string;
        tile?: { tileID?: unknown };
      };

      console.error('[GisMap] MapLibre error:', {
        message: errEvent.error?.message ?? 'Unknown map/tile error',
        sourceId: errEvent.sourceId,
        tile: errEvent.tile?.tileID,
        error: errEvent.error,
      });
    });

    map.on('move', emitViewport);
    map.on('zoom', emitViewport);

    let isCancelled = false;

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
            load_status: asset.load_status ?? 'NORMAL',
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
            current_state: asset.current_state,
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

      const databaseFeatures =
        assets !== undefined
          ? buildDatabaseFeatures(assets)
          : undefined;


      const assetFeatures =
        databaseFeatures !== undefined
          ? databaseFeatures.filter(
            feature =>
              feature.geometry.type === 'Point' &&
              feature.properties.layer !== 'conductors'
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

      const pointLayers: Array<
        PointLayerDefinition & { minzoom?: number; lowZoomSize?: number }
      > = [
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

      setMapReady(true);
      emitViewport();
      requestAnimationFrame(() => {
        map.resize();
        emitViewport();
      });
    });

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

  useEffect(() => {

    const map = mapRef.current;

    if (
      !map ||
      !mapReady ||
      assets === undefined
    ) {
      return;
    }

    const features = buildDatabaseFeatures(assets);

    const pointFeatures = features.filter(
      feature =>
        feature.geometry.type === 'Point' &&
        feature.properties.layer !== 'conductors'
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.resize();
    const timer = window.setTimeout(() => {
      map.resize();
    }, 200);

    return () => window.clearTimeout(timer);
  }, [resizeKey]);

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

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !focusAssetId) return;

    if (assets !== undefined) {

      const selectedAsset = assets.find(
        asset => asset.id === focusAssetId
      );

      const geometry = selectedAsset?.geometry;

      if (!geometry) return;

      let coordinates: unknown;

      if (geometry.type === 'Point') {

        coordinates = geometry.coordinates;

      } else if (
        geometry.type === 'LineString' &&
        Array.isArray(geometry.coordinates)
      ) {

        coordinates = geometry.coordinates[0];

      } else if (
        geometry.type === 'MultiLineString' &&
        Array.isArray(geometry.coordinates) &&
        Array.isArray(geometry.coordinates[0])
      ) {

        coordinates = geometry.coordinates[0][0];

      }

      if (
        Array.isArray(coordinates) &&
        coordinates.length >= 2 &&
        typeof coordinates[0] === 'number' &&
        typeof coordinates[1] === 'number' &&
        Number.isFinite(coordinates[0]) &&
        Number.isFinite(coordinates[1])
      ) {

        map.flyTo({
          center: [
            coordinates[0],
            coordinates[1],
          ],
          zoom: 18,
          duration: 1000,
        });

      }

      return;
    }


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

    const coordinates =
      asset?.coordinates ??
      meter?.coordinates ??
      conductor?.coordinates[0];

    if (coordinates) {
      map.flyTo({
        center: coordinates,
        zoom: 18,
        duration: 1000,
      });
    }
  }, [focusAssetId, mapReady, assets]);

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
      const el = document.createElement('div');
      el.style.width = '16px';
      el.style.height = '16px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = '#0B57D0';
      el.style.border = '3px solid #FFFFFF';
      el.style.boxShadow = '0 0 0 6px rgba(11, 87, 208, 0.25)';
      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat(focusTarget.coordinates)
        .addTo(map);
    }
  }, [focusTarget, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !globalFilters) return;

    const allowedVoltages = (
      Object.entries(globalFilters.voltages) as Array<[string, boolean]>
    )
      .filter(([, enabled]) => enabled)
      .map(([v]) => v);

    if (map.getLayer('asset-conductors')) {
      map.setFilter(
        'asset-conductors',
        allowedVoltages.length === 3
          ? null
          : ['in', ['get', 'voltage_level'], ['literal', allowedVoltages]]
      );
    }

    if (map.getLayer('asset-transformers')) {
      map.setFilter(
        'asset-transformers',
        globalFilters.onlyOverloadedTransformers
          ? [
              'all',
              ['==', ['get', 'layer'], 'transformers'],
              [
                'in',
                ['get', 'load_status'],
                ['literal', ['OVERLOADED', 'HIGH_LOAD']],
              ],
            ]
          : ['==', ['get', 'layer'], 'transformers']
      );
    }

    if (map.getLayer('asset-switches')) {
      map.setFilter(
        'asset-switches',
        globalFilters.onlyOpenSwitches
          ? [
              'all',
              ['==', ['get', 'layer'], 'switches'],
              ['==', ['get', 'current_state'], 'OPEN'],
            ]
          : ['==', ['get', 'layer'], 'switches']
      );
    }
  }, [globalFilters, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    applyBasemapMode(map, activeBasemap);
    if (map.getLayer('asset-labels')) {
      const dark = isDarkBasemap(activeBasemap);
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
  }, [activeBasemap, mapReady]);

  useEffect(() => {
    return () => {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
    };
  }, []);

  return (
    <div
      className="relative"
      style={{ width: '100%', height: '100%', minHeight: '420px' }}
    >
      <div ref={mapContainer} className="h-full w-full" />
      {showBasemapSwitcher && (
        <div className="absolute left-1/2 top-4 z-20 -translate-x-1/2">
          <BasemapSwitcher
            value={activeBasemap}
            onChange={handleBasemapChange}
          />
        </div>
      )}
    </div>
  );
};

export default GisMap;