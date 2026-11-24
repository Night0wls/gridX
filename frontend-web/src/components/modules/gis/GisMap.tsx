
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
}

interface PointLayerDefinition {
  id: string;
  category: string;
  image: string;
}

// ============================================================================
// MARKER DESIGN - MATCHING THE SPATIAL LAYERS LEGEND
// ============================================================================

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
      // Red square
      context.fillStyle = color;
      context.fillRect(12, 12, 24, 24);
      break;

    case 'poles':
    case 'meters':
      // Amber and red circles
      context.beginPath();
      context.arc(center, center, 11, 0, Math.PI * 2);
      context.fillStyle = color;
      context.fill();
      break;

    case 'transformers':
      // Solid blue square - no icon, border or rounded background
      context.fillStyle = color;
      context.fillRect(12, 12, 24, 24);
      break;

    case 'switches':
      // Slate diamond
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

// ============================================================================
// GIS MAP COMPONENT
// ============================================================================

export const GisMap: React.FC<GisMapProps> = ({
  layers,
  onSelectAsset,
  focusAssetId,
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onSelectAssetRef = useRef(onSelectAsset);

  const [mapReady, setMapReady] = useState(false);

  // Keep the latest selection callback available.
  useEffect(() => {
    onSelectAssetRef.current = onSelectAsset;
  }, [onSelectAsset]);

  // ==========================================================================
  // INITIALISE MAP
  // ==========================================================================

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      center: [79.8997, 6.7969],
      zoom: 16,
      style: {
        version: 8,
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

    map.addControl(
      new maplibregl.NavigationControl(),
      'top-right'
    );

    map.on('load', () => {

      // ======================================================================
      // MARKER COLOURS - MATCHING GIS COCKPIT
      // ======================================================================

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
            createMarkerImage(marker.category, marker.color),
            { pixelRatio: 2 }
          );
        }
      });

      // ======================================================================
      // POINT ASSETS
      // ======================================================================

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

      // ======================================================================
      // CONDUCTOR ASSETS
      // ======================================================================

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

      // ======================================================================
      // GEOJSON SOURCES
      // ======================================================================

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

      // ======================================================================
      // CONDUCTOR LINES - COLOURED BY VOLTAGE LEVEL
      // ======================================================================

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

      // ======================================================================
      // POINT LAYERS
      // ======================================================================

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

        // Asset selection.
        map.on('click', item.id, event => {
          const feature = event.features?.[0];
          const assetId = feature?.properties?.asset_id;

          if (assetId) {
            onSelectAssetRef.current(String(assetId));
          }
        });

        // Hover pointer.
        map.on('mouseenter', item.id, () => {
          map.getCanvas().style.cursor = 'pointer';
        });

        map.on('mouseleave', item.id, () => {
          map.getCanvas().style.cursor = '';
        });
      });

      // ======================================================================
      // ASSET LABELS
      // ======================================================================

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

      // ======================================================================
      // CONDUCTOR SELECTION
      // ======================================================================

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
    });

    // ========================================================================
    // CLEANUP
    // ========================================================================

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // ==========================================================================
  // LAYER VISIBILITY
  // ==========================================================================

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

  // ==========================================================================
  // FOCUS ON SELECTED OR SEARCHED ASSET
  // ==========================================================================

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !focusAssetId) return;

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
  }, [focusAssetId, mapReady]);

  return (
    <div
      ref={mapContainer}
      className="w-full h-full rounded-lg overflow-hidden"
    />
  );
};

export default GisMap;
