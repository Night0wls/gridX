
import type { MaintenanceAsset } from '../../../services/maintenanceService';

export type GisGeoJSONFeature = {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: 'Point' | 'LineString' | 'MultiLineString';
    coordinates: number[] | number[][] | number[][][];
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
  resizeKey?: string | number;
  onViewportChange?: (viewport: GisMapViewport) => void;
  geoJsonData?: GisGeoJSON | null;
  onMapError?: (message: string | null) => void;
}

export interface PointLayerDefinition {
  id: string;
  category: string;
  image: string;
  iconSize: number;
}
