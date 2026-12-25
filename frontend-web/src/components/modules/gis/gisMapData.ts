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
