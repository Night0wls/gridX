// GridX Unified Domain TypeScript Definitions (Matching agent.md SSOT)

export type UserRole = 'SUPER_ADMIN' | 'AREA_ENGINEER' | 'FIELD_SURVEYOR';

export interface User {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  token?: string;
}

export type AssetType = 'SUBSTATION' | 'FEEDER' | 'POLE' | 'TRANSFORMER' | 'SWITCH' | 'CONDUCTOR' | 'METER';

export interface Substation {
  id: string;
  code: string;
  name: string;
  primary_voltage_kv: number;
  secondary_voltage_kv: number;
  capacity_mva: number;
  coordinates: [number, number];
  is_draft: boolean;
}

export interface Feeder {
  id: string;
  substation_id: string;
  code: string;
  voltage_kv: number;
  max_capacity_amps: number;
  status: 'ENERGIZED' | 'DE_ENERGIZED' | 'FAULT_TRIPPED';
  is_draft: boolean;
}

export type PoleType = 'SPUN_CONCRETE' | 'WOODEN' | 'TUBULAR_STEEL' | 'LATTICE';

export interface Pole {
  id: string;
  code: string;
  feeder_code: string;
  pole_type: PoleType;
  height_meters: number;
  status: 'GOOD' | 'DAMAGED' | 'NEEDS_REPLACEMENT';
  coordinates: [number, number];
  has_switch?: boolean;
  has_transformer?: boolean;
  switch_code?: string;
  transformer_code?: string;
  is_draft: boolean;
}

export type TransformerLoadStatus = 'NORMAL' | 'HIGH_LOAD' | 'OVERLOADED';

export interface Transformer {
  id: string;
  code: string;
  pole_code: string;
  feeder_code: string;
  rated_kva: number;
  dynamic_admd_load_kva?: number;
  utilization_pct?: number;
  load_status?: TransformerLoadStatus;
  primary_voltage_v: number;
  secondary_voltage_v: number;
  oil_temp_celsius: number;
  phase_a_amps: number;
  phase_b_amps: number;
  phase_c_amps: number;
  status: 'NORMAL' | 'CRITICAL_FAULT';
  coordinates: [number, number];
  is_draft: boolean;
}

export interface Switchgear {
  id: string;
  code: string;
  pole_code: string;
  switch_type: 'AIR_BREAK_SWITCH' | 'DDLO_FUSE' | 'AUTO_RECLOSER' | 'LOAD_BREAK_SWITCH';
  rated_current_amps: number;
  normal_state: 'OPEN' | 'CLOSED';
  current_state: 'OPEN' | 'CLOSED';
  coordinates: [number, number];
  is_draft: boolean;
}

export interface ConductorSegment {
  id: string;
  code: string;
  feeder_code: string;
  start_pole_code: string;
  end_pole_code: string;
  voltage_level: '33kV' | '11kV' | '400V_LV';
  conductor_type: 'ABC_70MM' | 'ABC_50MM' | 'BARE_ALL_ALUMINIUM' | 'COPPER';
  length_meters: number;
  coordinates: [[number, number], [number, number]];
  is_draft: boolean;
}

export interface CustomerMeter {
  id: string;
  meter_no: string;
  account_no: string;
  customer_name: string;
  transformer_code: string;
  tariff_category: 'DOMESTIC' | 'COMMERCIAL' | 'INDUSTRIAL' | 'RELIGIOUS';
  priority_level: 'STANDARD' | 'HIGH_PRIORITY_HOSPITAL' | 'HIGH_PRIORITY_WATER_PUMP';
  contract_demand_kva: number;
  is_critical: boolean;
  is_energized: boolean;
  coordinates: [number, number];
  is_draft: boolean;
}

export interface ElectricalRule {
  id: string;
  rule_code: string;
  rule_name: string;
  description: string;
  parameter_key: string;
  threshold_value: number;
  unit: string;
  severity: 'BLOCK_ERROR' | 'WARNING_NOTICE';
  is_active: boolean;
}

export interface OutageTraceResult {
  status: 'ISOLATED' | 'NO_CUSTOMER_IMPACT' | string;
  fault_origin: string;
  fault_origin_kind?: 'SWITCH' | 'POLE' | 'TRANSFORMER';
  fault_type: string;
  fault_origin_coordinates?: [number, number] | null;
  draft_id?: string | null;
  root_pole?: string;
  isolated_switches: string[];
  pruned_switches?: string[];
  downstream_poles: string[];
  downstream_conductors: string[];
  isolated_transformers: string[];
  total_affected_customers: number;
  critical_facilities_count: number;
  aggregate_contract_demand_kva: number;
  admd_interrupted_load_kva: number;
  estimated_unserved_energy_kwh_per_hour: number;
  affected_meters: Array<{
    meter_no: string;
    account_no: string;
    customer_name: string;
    priority_level: string;
    is_critical: boolean;
    contract_demand_kva: number;
    connected_transformer: string;
    coordinates: [number, number] | null;
  }>;
  isolation_polygon: Array<[number, number]>;
}

export interface OverloadTransformerItem {
  id: string;
  code: string;
  pole_code: string;
  feeder_code: string;
  rated_kva: number;
  connected_customers: number;
  total_contract_kva: number;
  dynamic_admd_load_kva: number;
  utilization_pct: number;
  thermal_headroom_kva: number;
  load_status: TransformerLoadStatus;
  phase_unbalance_pct: number | null;
  oil_temp_celsius: number | null;
  critical_loads: string[];
}

export interface OverloadReportSummary {
  total_monitored: number;
  normal_count: number;
  high_load_count: number;
  overloaded_count: number;
  headroom_threshold_pct: number | null;
  generated_at: string;
}

export interface OverloadReportResponse {
  transformers: OverloadTransformerItem[];
  summary: OverloadReportSummary;
}

export interface GisGeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: Array<[number, number]> }
    | null;
  properties: Record<string, unknown> & {
    asset_type: AssetType;
    code: string;
    is_draft?: boolean;
    draft_id?: string | null;
  };
}

export interface GisLayersResponse {
  type: 'FeatureCollection';
  features: GisGeoJsonFeature[];
  metadata?: {
    feature_count: number;
    bbox_applied: boolean;
    voltage_filter: '33kV' | '11kV' | '400V_LV' | null;
    draft_id: string | null;
    generated_at: string;
  };
}

export type PlanningDraftStatus =
  | 'STAGED_DRAFT'
  | 'PENDING_APPROVAL'
  | 'PROMOTED_LIVE'
  | 'REJECTED';

export interface PlanningDraftViolation {
  rule_code: string;
  severity: 'BLOCK_ERROR' | 'WARNING_NOTICE';
  element_code?: string;
  message: string;
}

export interface PlanningDraftAffectedTransformer {
  code: string;
  rated_kva: number;
  dynamic_admd_load_kva: number;
  utilization_pct: number;
  thermal_headroom_kva: number;
  load_status: TransformerLoadStatus;
}

export interface PlanningDraft {
  id: string;
  draft_code?: string;
  draft_name: string;
  description: string;
  author_id?: string;
  author: string;
  created_at: string;
  updated_at?: string;
  submitted_at?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  promoted_at?: string | null;
  status: PlanningDraftStatus;
  staged_counts: {
    poles: number;
    conductors: number;
    transformers: number;
    switches?: number;
    meters: number;
  };
  feasibility: {
    overall?: 'PASS' | 'WARNING' | 'BLOCKED';
    max_span_meters?: number | null;
    voltage_drop_pct: number | null;
    voltage_drop_status?: string;
    supplying_transformer_code?: string | null;
    transformer_headroom_remaining_kva: number | null;
    span_distance_check?: string;
    admd_added_load_kva: number;
    affected_transformers?: PlanningDraftAffectedTransformer[];
    violations?: PlanningDraftViolation[];
  };
}

export interface SpatialConflict {
  conflict_id: string;
  conflict_code?: string;
  asset_id?: string;
  asset_code: string;
  asset_type: 'POLE' | 'TRANSFORMER' | 'METER' | string;
  feeder_code: string | null;
  legacy_gis: {
    source: string;
    coordinates: [number, number];
    recorded_height_m: number | null;
  };
  field_submission: {
    surveyor: string;
    device: string | null;
    coordinates: [number, number];
    accuracy_m: number | null;
    measured_height_m: number | null;
    timestamp: string | null;
    photo_verified: boolean;
    notes?: string | null;
  };
  discrepancy_meters: number;
  tolerance_meters?: number;
  conflict_reason: string;
  status: 'PENDING_RESOLUTION' | 'ACCEPTED_FIELD' | 'KEPT_LEGACY';
  created_at?: string;
  resolved_by?: string | null;
  resolved_at?: string | null;
  resolution_notes?: string | null;
}
