export type PlanningToolId =
  | 'select'
  | 'add-transformer'
  | 'add-pole'
  | 'draw-line'
  | 'connect-home';

export type PlannedAssetKind =
  | 'transformer'
  | 'pole'
  | 'line'
  | 'home_connection';

export type VoltageSpec = '33kV' | '11kV' | '400V_LV';

export type DraftApprovalStatus =
  | 'draft'
  | 'pending_chief_engineer'
  | 'approved'
  | 'rejected';

export type RuleSeverity = 'passed' | 'warning' | 'blocked';

export interface PlanningLayerToggles {
  substations: boolean;
  feeders: boolean;
  poles: boolean;
  conductors: boolean;
  transformers: boolean;
  switches: boolean;
  meters: boolean;
}

export interface DraftInputConfig {
  label: string;
  targetAssetId: string;
  voltageSpec: VoltageSpec;
  capacityKva: number;
  spanMeters: number;
  requiresRoadCrossing: boolean;
}

export interface PlannedGridItem {
  id: string;
  generatedAssetId: string;
  draftCode: string;
  kind: PlannedAssetKind;
  label: string;
  targetAssetId: string;
  voltageSpec: VoltageSpec;
  capacityKva: number;
  spanMeters?: number;
  requiresRoadCrossing?: boolean;
  status: DraftApprovalStatus;
  createdAt: string;
}

export interface ValidationRuleResult {
  id: string;
  title: string;
  detail: string;
  status: RuleSeverity;
}

export interface TransformerCapacitySummary {
  transformerId: string;
  ratingLabel: string;
  ratedKva: number;
  baselineLoadKva: number;
  proposedLoadKva: number;
  deltaKva: number;
  loadPercentage: number;
  exceedsByKva: number;
}


export interface MapPoint {
  xPercent: number;
  yPercent: number;
}

export interface PlannedGridItem {
  id: string;
  generatedAssetId: string;
  draftCode: string;
  kind: PlannedAssetKind;
  label: string;
  sourceAssetId: string;
  targetAssetId: string;
  position: MapPoint;
  endPosition?: MapPoint;
  voltageSpec: VoltageSpec;
  capacityKva: number;
  spanMeters?: number;
  requiresRoadCrossing?: boolean;
  status: DraftApprovalStatus;
  createdAt: string;
}

export interface PlanningLayerCounts {
  transformers: number;
  poles: number;
  meters: number;
  switches: number;
}