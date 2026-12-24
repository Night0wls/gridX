import type * as maplibregl from 'maplibre-gl';

export type BasemapId = 'muted' | 'streets' | 'satellite' | 'dark';

export interface BasemapOption {
  id: BasemapId;
  label: string;
  layerId: string;
}

export const BASEMAP_OPTIONS: readonly BasemapOption[] = [
  { id: 'muted', label: 'Muted', layerId: 'basemap-muted' },
  { id: 'streets', label: 'Streets', layerId: 'basemap-streets' },
  { id: 'satellite', label: 'Satellite', layerId: 'basemap-satellite' },
  { id: 'dark', label: 'Dark', layerId: 'basemap-dark' },
] as const;

export const BASEMAP_BG_LAYER_ID = 'basemap-bg';

export function isDarkBasemap(basemap: BasemapId): boolean {
  return basemap === 'dark' || basemap === 'satellite';
}

export function getBasemapBackgroundColor(basemap: BasemapId): string {
  return isDarkBasemap(basemap) ? '#0F172A' : '#F1F5F9';
}

/**
 * Builds a MapLibre GL style specification containing all 4 raster basemaps
 * (Muted OSM, Streets OSM, Esri World Imagery Satellite, CARTO Dark Matter).
 * Only the active layer is visible so MapLibre fetches tiles on demand and
 * switching basemaps never destroys GeoJSON sources or registered SVG icons.
 */
export function createBaseMapStyle(
  initialBasemap: BasemapId = 'muted'
): maplibregl.StyleSpecification {
  const vis = (id: BasemapId): 'visible' | 'none' =>
    id === initialBasemap ? 'visible' : 'none';

  return {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© OpenStreetMap contributors',
      },
      satellite: {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 19,
        attribution: 'Tiles © Esri — Esri, Maxar, Earthstar Geographics',
      },
      dark: {
        type: 'raster',
        tiles: [
          'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
          'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
          'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
        ],
        tileSize: 256,
        maxzoom: 20,
        attribution: '© OpenStreetMap contributors © CARTO',
      },
    },
    layers: [
      {
        id: BASEMAP_BG_LAYER_ID,
        type: 'background',
        paint: {
          'background-color': getBasemapBackgroundColor(initialBasemap),
        },
      },
      {
        id: 'basemap-muted',
        type: 'raster',
        source: 'osm',
        layout: { visibility: vis('muted') },
        paint: {
          'raster-saturation': -0.8,
          'raster-contrast': -0.1,
          'raster-brightness-min': 0.08,
          'raster-opacity': 0.85,
        },
      },
      {
        id: 'basemap-streets',
        type: 'raster',
        source: 'osm',
        layout: { visibility: vis('streets') },
        paint: {
          'raster-saturation': 0,
          'raster-contrast': 0,
          'raster-opacity': 1,
        },
      },
      {
        id: 'basemap-satellite',
        type: 'raster',
        source: 'satellite',
        layout: { visibility: vis('satellite') },
        paint: {
          'raster-opacity': 0.95,
        },
      },
      {
        id: 'basemap-dark',
        type: 'raster',
        source: 'dark',
        layout: { visibility: vis('dark') },
        paint: {
          'raster-opacity': 1,
        },
      },
    ],
  };
}

/**
 * Toggles raster basemap visibility in-place without calling `map.setStyle`,
 * preserving all vector layers, GeoJSON sources, and custom asset icons.
 */
export function applyBasemapMode(
  map: maplibregl.Map,
  basemap: BasemapId
): void {
  if (map.getLayer(BASEMAP_BG_LAYER_ID)) {
    map.setPaintProperty(
      BASEMAP_BG_LAYER_ID,
      'background-color',
      getBasemapBackgroundColor(basemap)
    );
  }

  for (const opt of BASEMAP_OPTIONS) {
    if (map.getLayer(opt.layerId)) {
      map.setLayoutProperty(
        opt.layerId,
        'visibility',
        opt.id === basemap ? 'visible' : 'none'
      );
    }
  }
}
