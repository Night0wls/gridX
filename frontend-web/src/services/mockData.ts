import { 
  Substation, Feeder, Pole, Switchgear, ConductorSegment, 
  Transformer, CustomerMeter, ElectricalRule, PlanningDraft, 
  SpatialConflict, OutageTraceResult 
} from '../types';

export const INITIAL_SUBSTATIONS: Substation[] = [
  {
    id: "sub-01",
    code: "GSS-KATUBEDDA",
    name: "Katubedda Grid Substation",
    primary_voltage_kv: 33.0,
    secondary_voltage_kv: 11.0,
    capacity_mva: 63.0,
    coordinates: [79.8997, 6.7969],
    is_draft: false
  }
];

export const INITIAL_FEEDERS: Feeder[] = [
  {
    id: "fdr-01",
    substation_id: "sub-01",
    code: "11kV-F04",
    voltage_kv: 11.0,
    max_capacity_amps: 400.0,
    status: "ENERGIZED",
    is_draft: false
  }
];

export const INITIAL_POLES: Pole[] = [
  {
    id: "pole-101",
    code: "P-101",
    feeder_code: "11kV-F04",
    pole_type: "SPUN_CONCRETE",
    height_meters: 11.0,
    status: "GOOD",
    coordinates: [79.8998, 6.7970],
    is_draft: false
  },
  {
    id: "pole-102",
    code: "P-102",
    feeder_code: "11kV-F04",
    pole_type: "SPUN_CONCRETE",
    height_meters: 10.0,
    status: "GOOD",
    coordinates: [79.9001, 6.7972],
    is_draft: false
  },
  {
    id: "pole-103",
    code: "P-103",
    feeder_code: "11kV-F04",
    pole_type: "SPUN_CONCRETE",
    height_meters: 10.0,
    status: "GOOD",
    has_switch: true,
    switch_code: "ABS-03",
    coordinates: [79.9004, 6.7975],
    is_draft: false
  },
  {
    id: "pole-104",
    code: "P-104",
    feeder_code: "11kV-F04",
    pole_type: "SPUN_CONCRETE",
    height_meters: 10.0,
    status: "GOOD",
    has_transformer: true,
    transformer_code: "DT-0482",
    coordinates: [79.9007, 6.7978],
    is_draft: false
  },
  {
    id: "pole-105",
    code: "P-105",
    feeder_code: "11kV-F04",
    pole_type: "SPUN_CONCRETE",
    height_meters: 10.0,
    status: "GOOD",
    coordinates: [79.9010, 6.7981],
    is_draft: false
  }
];

export const INITIAL_SWITCHES: Switchgear[] = [
  {
    id: "sw-01",
    code: "ABS-03",
    pole_code: "P-103",
    switch_type: "AIR_BREAK_SWITCH",
    rated_current_amps: 400.0,
    normal_state: "CLOSED",
    current_state: "CLOSED",
    coordinates: [79.9004, 6.7975],
    is_draft: false
  }
];

export const INITIAL_CONDUCTORS: ConductorSegment[] = [
  {
    id: "cond-01",
    code: "SPAN-101-102",
    feeder_code: "11kV-F04",
    start_pole_code: "P-101",
    end_pole_code: "P-102",
    voltage_level: "11kV",
    conductor_type: "ABC_70MM",
    length_meters: 38.5,
    coordinates: [[79.8998, 6.7970], [79.9001, 6.7972]],
    is_draft: false
  },
  {
    id: "cond-02",
    code: "SPAN-102-103",
    feeder_code: "11kV-F04",
    start_pole_code: "P-102",
    end_pole_code: "P-103",
    voltage_level: "11kV",
    conductor_type: "ABC_70MM",
    length_meters: 41.2,
    coordinates: [[79.9001, 6.7972], [79.9004, 6.7975]],
    is_draft: false
  },
  {
    id: "cond-03",
    code: "SPAN-103-104",
    feeder_code: "11kV-F04",
    start_pole_code: "P-103",
    end_pole_code: "P-104",
    voltage_level: "11kV",
    conductor_type: "ABC_70MM",
    length_meters: 39.0,
    coordinates: [[79.9004, 6.7975], [79.9007, 6.7978]],
    is_draft: false
  },
  {
    id: "cond-04",
    code: "SPAN-104-105",
    feeder_code: "11kV-F04",
    start_pole_code: "P-104",
    end_pole_code: "P-105",
    voltage_level: "11kV",
    conductor_type: "ABC_70MM",
    length_meters: 40.1,
    coordinates: [[79.9007, 6.7978], [79.9010, 6.7981]],
    is_draft: false
  }
];

export const INITIAL_TRANSFORMERS: Transformer[] = [
  {
    id: "tx-01",
    code: "DT-0482",
    pole_code: "P-104",
    feeder_code: "11kV-F04",
    rated_kva: 160.0,
    dynamic_admd_load_kva: 52.0,
    utilization_pct: 32.5,
    load_status: "NORMAL",
    primary_voltage_v: 11000.0,
    secondary_voltage_v: 415.0,
    oil_temp_celsius: 54.2,
    phase_a_amps: 68.4,
    phase_b_amps: 71.2,
    phase_c_amps: 66.8,
    status: "NORMAL",
    coordinates: [79.9007, 6.7978],
    is_draft: false
  },
  {
    id: "tx-02",
    code: "DT-0119",
    pole_code: "P-088",
    feeder_code: "11kV-F04",
    rated_kva: 100.0,
    dynamic_admd_load_kva: 106.0,
    utilization_pct: 106.0,
    load_status: "OVERLOADED",
    primary_voltage_v: 11000.0,
    secondary_voltage_v: 415.0,
    oil_temp_celsius: 78.6,
    phase_a_amps: 142.1,
    phase_b_amps: 155.4,
    phase_c_amps: 139.8,
    status: "NORMAL",
    coordinates: [79.8985, 6.7955],
    is_draft: false
  }
];

export const INITIAL_METERS: CustomerMeter[] = [
  {
    id: "mtr-01",
    meter_no: "MTR-901",
    account_no: "ACC-1001",
    customer_name: "Rawatawatta Water Pumping Station",
    transformer_code: "DT-0482",
    tariff_category: "INDUSTRIAL",
    priority_level: "HIGH_PRIORITY_WATER_PUMP",
    contract_demand_kva: 80.0,
    is_critical: true,
    is_energized: true,
    coordinates: [79.9009, 6.7979],
    is_draft: false
  },
  {
    id: "mtr-02",
    meter_no: "MTR-902",
    account_no: "ACC-1002",
    customer_name: "Katubedda Medical Clinic",
    transformer_code: "DT-0482",
    tariff_category: "COMMERCIAL",
    priority_level: "HIGH_PRIORITY_HOSPITAL",
    contract_demand_kva: 45.0,
    is_critical: true,
    is_energized: true,
    coordinates: [79.9008, 6.7976],
    is_draft: false
  },
  {
    id: "mtr-03",
    meter_no: "MTR-903",
    account_no: "ACC-1003",
    customer_name: "Perera Domestic",
    transformer_code: "DT-0482",
    tariff_category: "DOMESTIC",
    priority_level: "STANDARD",
    contract_demand_kva: 5.0,
    is_critical: false,
    is_energized: true,
    coordinates: [79.9011, 6.7983],
    is_draft: false
  }
];

export const INITIAL_RULES: ElectricalRule[] = [
  {
    id: "r-001",
    rule_code: "R-MAX-SPAN-45M",
    rule_name: "Maximum Conductor Span Length",
    description: "Rejects conductor spans exceeding statutory tensile load limits between low-voltage / 11kV spun concrete poles.",
    parameter_key: "max_span_distance_meters",
    threshold_value: 45.0,
    unit: "meters",
    severity: "BLOCK_ERROR",
    is_active: true
  },
  {
    id: "r-002",
    rule_code: "R-VOLT-MATCH",
    rule_name: "Voltage Step Matching Enforcement",
    description: "Prohibits illegal cross-voltage connections (e.g., 33kV directly to 400V) without a transformer intermediary.",
    parameter_key: "allow_cross_voltage_step",
    threshold_value: 0.0,
    unit: "boolean_flag",
    severity: "BLOCK_ERROR",
    is_active: true
  },
  {
    id: "r-003",
    rule_code: "R-TRANS-HEADROOM-80",
    rule_name: "Transformer Thermal Headroom Ceiling",
    description: "Flags warning notice when dynamic ADMD 0.4 aggregated loading exceeds 80% of rated nameplate kVA.",
    parameter_key: "transformer_headroom_pct",
    threshold_value: 80.0,
    unit: "%",
    severity: "WARNING_NOTICE",
    is_active: true
  },
  {
    id: "r-004",
    rule_code: "R-PHASE-UNBALANCE-15",
    rule_name: "Three-Phase Current Unbalance Limit",
    description: "Alerts operations engineers when phase current unbalance percentage between Phase A, B, and C exceeds standard threshold.",
    parameter_key: "max_phase_unbalance_pct",
    threshold_value: 15.0,
    unit: "%",
    severity: "WARNING_NOTICE",
    is_active: true
  }
];

export const INITIAL_DRAFTS: PlanningDraft[] = [
  {
    id: "draft-104",
    draft_code: "DRF-0004",
    draft_name: "Katubedda Scheme Extension — Scheme #4",
    description: "Proposed 3-pole LV ABC extension to electrify 12 new residential units at Katubedda North.",
    author: "Sasmi (Area Planning Officer)",
    created_at: "2026-10-21T10:30:00Z",
    status: "STAGED_DRAFT",
    staged_counts: {
      poles: 3,
      conductors: 3,
      transformers: 0,
      switches: 0,
      meters: 12
    },
    feasibility: {
      overall: "PASS",
      max_span_meters: 42.0,
      voltage_drop_pct: 3.82,
      voltage_drop_status: "COMPLIANT",
      transformer_headroom_remaining_kva: 48.2,
      span_distance_check: "PASS (All spans <= 42.0m)",
      admd_added_load_kva: 24.0,
      violations: []
    }
  }
];

export const INITIAL_CONFLICTS: SpatialConflict[] = [
  {
    conflict_id: "conf-01",
    conflict_code: "CONF-001",
    asset_code: "P-102",
    asset_type: "POLE",
    feeder_code: "11kV-F04",
    legacy_gis: {
      source: "Legacy 2018 Paper Digitization",
      coordinates: [79.90010, 6.79720],
      recorded_height_m: 10.0
    },
    field_submission: {
      surveyor: "Gimhana (Field Surveyor)",
      device: "Trimble RTK GNSS Receiver",
      coordinates: [79.90014, 6.79724],
      accuracy_m: 0.45,
      measured_height_m: 10.0,
      timestamp: "2026-10-21T15:32:10Z",
      photo_verified: true
    },
    discrepancy_meters: 4.82,
    tolerance_meters: 3.0,
    conflict_reason: "Spatial distance offset exceeds 3.0m tolerance threshold",
    status: "PENDING_RESOLUTION"
  }
];
