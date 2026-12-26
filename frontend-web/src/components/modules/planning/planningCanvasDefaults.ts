import type {
  PlannedAssetKind, PlanningLayerCounts, PlanningLayerToggles, PlanningToolMode,
} from './planning';

export const DEFAULT_PLANNING_LAYERS: PlanningLayerToggles = {
  substations: true,
  feeders: true,
  poles: true,
  conductors: true,
  transformers: true,
  switches: true,
  meters: true,
};
export const INITIAL_BASE_COUNTS: PlanningLayerCounts = {
  transformers: 0, poles: 0, meters: 0, switches: 0,
};

export const TOOL_TO_KIND_MAP: Partial<Record<PlanningToolMode, PlannedAssetKind>> = {
  'add-transformer': 'transformer',
  'add-pole': 'pole',
  'add-switch': 'switch',
  'connect-home': 'home_connection',
};
