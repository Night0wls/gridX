import type { GisFeature } from './gisHelpers';
import { getLayerKey } from './gisHelpers';
import type { LayerOption, LayerVisibility } from './gisCockpitTypes';

const LAYER_OPTION_DEFINITIONS: Omit<LayerOption, 'count' | 'disabled' | 'hint'>[] = [
  { key: 'substations', label: 'Substations', color: '#DC2626', shape: 'square' },
  { key: 'feeders', label: 'Feeders', color: '#D97706', shape: 'square' },
  { key: 'poles', label: 'Poles', color: '#FF7518', shape: 'circle' },
  { key: 'conductors', label: 'Conductors', color: '#0D9488', shape: 'square' },
  { key: 'transformers', label: 'Transformers', color: '#3875FF', shape: 'square' },
  { key: 'switches', label: 'Switches', color: '#43546B', shape: 'diamond' },
  { key: 'meters', label: 'Meters', color: '#FF3048', shape: 'circle' },
];

function getFeatureLayer(feature: GisFeature) {
  const properties = feature.properties ?? {};
  return (
    getLayerKey(properties.layer) ??
    getLayerKey(properties.asset_type) ??
    getLayerKey(properties.type)
  );
}

export function getNetworkTitle(features: GisFeature[]): string {
  const substations = features.filter(feature => getFeatureLayer(feature) === 'substations');

  if (substations.length === 0) return 'No network data';
  if (substations.length > 1) return 'All areas';

  const properties = substations[0].properties ?? {};
  return String(
    properties.name ||
    properties.asset_name ||
    properties.code ||
    properties.asset_code ||
    'No network data'
  );
}

export function buildGisLayerOptions(
  features: GisFeature[],
  layers: LayerVisibility
): LayerOption[] {
  return LAYER_OPTION_DEFINITIONS.map(option => {
    const count = features.filter(feature => getFeatureLayer(feature) === option.key).length;
    const conductorsUnavailable = option.key === 'conductors' && !layers.feeders;

    return {
      ...option,
      count,
      ...(conductorsUnavailable
        ? {
            disabled: true,
            hint: 'Turn on Feeders to show conductors',
          }
        : {}),
    };
  });
}
