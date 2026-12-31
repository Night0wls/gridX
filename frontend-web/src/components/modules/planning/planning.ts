export type PlanningToolMode =
  | 'select'
  | 'add-transformer'
  | 'add-pole'
  | 'add-switch'
  | 'draw-line'
  | 'connect-home';

export type PlannedAssetKind =
  | 'transformer'
  | 'pole'
  | 'switch'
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

export interface MapPoint {
  xPercent: number;
  yPercent: number;
  lat?: number;
  lng?: number;
}

export interface PlannedGridItem {
  id: string;
  generatedAssetId: string;
  // Read-only endpoints retained in workspace snapshots, never staged as new assets.
  liveReference?: boolean;
  feederCode?: string;
  mountingPole?: string;
  hasTransformer?: boolean;
  hasSwitch?: boolean;
  poleType?: string;
  switchType?: string;
  switchState?: 'OPEN' | 'CLOSED';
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

export interface PlanningWireConnection {
  id: string;
  draftCode: string;
  fromAssetId: string;
  voltage?: VoltageSpec;
  conductorType?: string;
  toAssetId: string;
  kind: 'lv_line' | 'mv_line' | 'service_drop';
  status: 'draft' | 'approved';
}

export interface PlanningHistorySnapshot {
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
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

export interface PlanningLayerCounts {
  transformers: number;
  poles: number;
  meters: number;
  switches: number;
}
import type { GisMapViewport } from '../gis/GisMap';
export interface PlanningSandboxProps {
  accessToken: string;
  draftCode?: string;
  selectedAssetId?: string | null;
  layers?: PlanningLayerToggles;
  onLayersChange?: (nextLayers: PlanningLayerToggles) => void;
  isCollapsed?: boolean;
  mapViewport?: GisMapViewport | null;
  onPromoteToLiveMapData?: (approvedItems: PlannedGridItem[]) => void;
  children?: React.ReactNode;
}
