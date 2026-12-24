
import {
  INITIAL_SUBSTATIONS,
  INITIAL_POLES,
  INITIAL_CONDUCTORS,
  INITIAL_TRANSFORMERS,
  INITIAL_SWITCHES,
  INITIAL_METERS,
} from '../../../services/mockData';

import type { MaintenanceAsset } from '../../../services/maintenanceService';
import type { GisGeoJSONFeature } from './gisMapTypes';

export function buildDatabaseFeatures(
  assets: MaintenanceAsset[]
): GisGeoJSONFeature[] {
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
      geometry: geometry as GisGeoJSONFeature['geometry'],
      properties: {
        ...asset.properties,
        asset_id: asset.id,
        code: asset.code,
        name: asset.code,
        layer,
        voltage_level: asset.voltage,
        load_status: String(asset.properties.load_status ?? 'NORMAL'),
        current_state: String(asset.properties.current_state ?? ''),
        location_source:
          asset.properties.location_source ?? 'UNAVAILABLE',
      },
    }];
  });
}

export function buildMockAssetFeatures(): GisGeoJSONFeature[] {
  return [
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
}

export function buildMockConductorFeatures(): GisGeoJSONFeature[] {
  return INITIAL_CONDUCTORS.map(asset => ({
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
}
