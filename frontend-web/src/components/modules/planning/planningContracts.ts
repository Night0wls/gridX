import type {
  MapPoint,
  PlannedAssetKind,
  PlannedGridItem,
  PlanningLayerCounts,
  PlanningWireConnection,
  VoltageSpec,
} from './planning';

export interface CreatePlannedAssetInput {
  draftCode: string;
  kind: PlannedAssetKind;
  position: MapPoint;
  sourceAssetId?: string;
  targetAssetId?: string;
  label?: string;
  voltageSpec?: VoltageSpec;
  capacityKva?: number;
  spanMeters?: number;
}

export interface PlanningFeasibility {
  overall: 'PASS' | 'WARNING' | 'BLOCKED';
  max_span_meters?: number | null;
  voltage_drop_pct?: number | null;
  supplying_transformer_code?: string | null;
  transformer_headroom_remaining_kva?: number | null;
  admd_added_load_kva: number;
  affected_transformers: Array<{
    code: string;
    rated_kva: number;
    dynamic_admd_load_kva: number;
    utilization_pct: number;
    thermal_headroom_kva: number;
    load_status: 'NORMAL' | 'HIGH_LOAD' | 'OVERLOADED';
  }>;
  violations: Array<{
    rule_code: string;
    severity: 'BLOCK_ERROR' | 'WARNING_NOTICE';
    element_code?: string | null;
    message: string;
    element_type?: string | null;
  }>;
}

export interface InitialPlanningDraftData {
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
  baseCounts: PlanningLayerCounts;
  feasibility: PlanningFeasibility | null;
}

export interface PlanningDraftRecord {
  draftCode: string;
  title?: string;
  updatedAt?: string;
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
  itemCount?: number;
  feasibility?: PlanningFeasibility | null;
}

export interface GeoJsonFeature {
  id?: string;
  geometry?: {
    type?: string;
    coordinates?: number[] | number[][];
  } | null;
  properties?: Record<string, unknown>;
}

export interface GeoJsonCollection {
  features?: GeoJsonFeature[];
}

export interface DraftAccess {
  code: string;
  authorId?: string | null;
  status: string;
}

export interface BackendDraft {
  author_id?: string | null;
  id: string;
  draft_code: string;
  draft_name: string;
  description?: string | null;
  status: string;
  updated_at?: string;
  elements?: GeoJsonCollection;
  staged_counts?: {
    poles?: number;
    transformers?: number;
    switches?: number;
    meters?: number;
    conductors?: number;
  };
  feasibility?: PlanningFeasibility | null;
}

export interface StagedElement {
  element_type: 'POLE' | 'CONDUCTOR' | 'TRANSFORMER' | 'SWITCH' | 'METER';
  code: string;
  geometry?: {
    type: 'Point' | 'LineString';
    coordinates: number[] | number[][];
  };
  properties: Record<string, unknown>;
}
