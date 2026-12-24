import type { MaintenanceAsset } from '../../../services/maintenanceService';
import type { GlobalFiltersState } from '../../layout';
import type { MapFocusTarget } from '../../../App';
import type { BasemapId } from '../../common/mapBasemaps';

export type GisGeoJSONFeature = {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: 'Point' | 'LineString' | 'MultiLineString';
    coordinates: number[] | number[][] | number[][][];
  } | null;
  properties: {
    asset_id: string;
    code: string;
    name?: string;
    layer: string;
    voltage_level?: string;
    [key: string]: unknown;
  };
};

export type GisGeoJSON = {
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

export interface GisMapProps {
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
  onViewportChange?: (viewport: GisMapViewport) => void;
  geoJsonData?: GisGeoJSON | null;
  onMapError?: (message: string | null) => void;
  basemap?: BasemapId;
  onBasemapChange?: (basemap: BasemapId) => void;
  showBasemapSwitcher?: boolean;
}

export interface PointLayerDefinition {
  id: string;
  category: string;
  image: string;
  iconSize: number;
  minzoom?: number;
  lowZoomSize?: number;
}