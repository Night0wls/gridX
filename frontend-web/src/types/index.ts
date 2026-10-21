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

export interface Transformer {
  id: string;
  code: string;
  pole_code: string;
  feeder_code: string;
  rated_kva: number;
  current_load_kva?: number;
  dynamic_admd_load_kva?: number;
  primary_voltage_v: number;
  secondary_voltage_v: number;
  oil_temp_celsius: number;
  phase_a_amps: number;
  phase_b_amps: number;
  phase_c_amps: number;
  status: 'NORMAL' | 'WARNING_OVERLOAD' | 'CRITICAL_FAULT';
  coordinates: [number, number];
  is_draft: boolean;
}

export interface Switchgear {
  id: string;
  code: string;
  pole_code: string;
  switch_type: 'AIR_BREAK_SWITCH' | 'DDLO_FUSE' | 'AUTO_RECLOSER' | 'LOAD_BREAK_SWITCH';
  rated_current_amps: number;
  normal_state: 'NORMALLY_OPEN' | 'NORMALLY_CLOSED';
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
  status: string;
  fault_origin: string;
  fault_type: string;
  isolated_switches: string[];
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
    coordinates: [number, number];
  }>;
  isolation_polygon: Array<[number, number]>;
}

export interface PlanningDraft {
  id: string;
  draft_name: string;
  description: string;
  author: string;
  created_at: string;
  status: 'STAGED_DRAFT' | 'PROMOTED_LIVE';
  staged_counts: {
    poles: number;
    conductors: number;
    transformers: number;
    meters: number;
  };
  feasibility: {
    voltage_drop_pct: number;
    voltage_drop_status: string;
    transformer_headroom_remaining_kva: number;
    span_distance_check: string;
    admd_added_load_kva: number;
  };
}

export interface SpatialConflict {
  conflict_id: string;
  asset_code: string;
  asset_type: string;
  feeder_code: string;
  legacy_gis: {
    source: string;
    coordinates: [number, number];
    recorded_height_m: number;
  };
  field_submission: {
    surveyor: string;
    device: string;
    coordinates: [number, number];
    accuracy_m: number;
    measured_height_m: number;
    timestamp: string;
    photo_verified: boolean;
  };
  discrepancy_meters: number;
  conflict_reason: string;
  status: 'PENDING_RESOLUTION' | 'ACCEPTED_FIELD' | 'KEPT_LEGACY';
}
