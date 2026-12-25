import type { MaintenanceAsset } from './maintenanceService';

export function nonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function transformerLoading(rating: unknown, demandLoad: unknown, utilization?: unknown) {
  const rated = nonNegative(rating);
  const load = nonNegative(demandLoad);
  const reported = nonNegative(utilization);
  const calculated =
    rated !== null && rated > 0 && load !== null ? nonNegative((load / rated) * 100) : null;

  return {
    dynamic_admd_load_kva: load,
    utilization_pct: reported ?? calculated,
    estimated_load_kva: load,
    loading_pct: reported ?? calculated,
    headroom_kva: rated !== null && rated > 0 && load !== null ? rated - load : null,
    load_source: load === null && reported === null ? 'UNAVAILABLE' : 'ADMD_ESTIMATE',
  };
}

type Fields = Record<string, unknown>;
const record = (v: unknown): v is Fields =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or incomplete live GIS inventory.');
}

function position(v: unknown) {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    v.every(Number.isFinite) &&
    Math.abs(v[0]) <= 180 &&
    Math.abs(v[1]) <= 90
  );
}

function geometry(type: string, value: unknown) {
  if (type === 'FEEDER' && value === null) return null;
  requireValid(record(value));
  const coordinates = value.coordinates;
  if (type === 'FEEDER' || type === 'CONDUCTOR') {
    requireValid(
      value.type === 'LineString' &&
        Array.isArray(coordinates) &&
        coordinates.length >= 2 &&
        coordinates.every(position)
    );
  } else {
    requireValid(value.type === 'Point' && position(coordinates));
  }
  return { type: value.type, coordinates };
}

// Only copy fields emitted for this equipment type. In particular, meter
// properties on the wire also contain customer names and account numbers.
const fields: Record<string, { strings: string[]; numbers: string[]; flags?: string[] }> = {
  SUBSTATION: {
    strings: ['name'],
    numbers: ['capacity_mva', 'primary_voltage_kv', 'secondary_voltage_kv'],
  },
  FEEDER: {
    strings: ['substation_code', 'status'],
    numbers: ['voltage_kv', 'max_capacity_amps'],
  },
  POLE: {
    strings: ['feeder_code', 'pole_type', 'status'],
    numbers: ['height_meters'],
    flags: ['has_switch', 'has_transformer'],
  },
  TRANSFORMER: {
    strings: ['pole_code', 'feeder_code', 'status'],
    numbers: ['rated_kva', 'primary_voltage_v', 'secondary_voltage_v'],
  },
  CONDUCTOR: {
    strings: [
      'feeder_code',
      'start_pole_id',
      'end_pole_id',
      'start_pole_code',
      'end_pole_code',
      'conductor_type',
      'voltage_level',
    ],
    numbers: ['length_meters'],
  },
  SWITCH: {
    strings: ['pole_code', 'switch_type', 'normal_state', 'current_state'],
    numbers: ['rated_current_amps'],
  },
  METER: {
    strings: [
      'meter_no',
      'transformer_id',
      'transformer_code',
      'tariff_category',
      'priority_level',
    ],
    numbers: ['contract_demand_kva'],
    flags: ['is_critical', 'is_energized'],
  },
};

function properties(type: string, p: Fields): Fields {
  const spec = fields[type];
  const out: Fields = { asset_type: type, code: p.code, is_draft: false };
  if (p.draft_id != null) {
    requireValid(text(p.draft_id));
    out.draft_id = p.draft_id;
  }
  for (const key of spec.strings) {
    requireValid(text(p[key]));
    out[key] = p[key];
  }
  for (const key of spec.numbers) {
    requireValid(nonNegative(p[key]) !== null);
    out[key] = p[key];
  }
  for (const key of spec.flags ?? []) {
    requireValid(typeof p[key] === 'boolean');
    out[key] = p[key];
  }
  if (type === 'CONDUCTOR') requireValid(p.start_pole_id !== p.end_pole_id);
  if (type === 'METER') requireValid(p.code === p.meter_no);
  if (type === 'POLE') {
    for (const key of ['switch_code', 'transformer_code']) {
      if (text(p[key])) out[key] = p[key];
    }
  }
  if (type === 'TRANSFORMER') {
    Object.assign(out, transformerLoading(p.rated_kva, p.dynamic_admd_load_kva, p.utilization_pct));
    const count = nonNegative(p.connected_customers);
    out.connected_customers = Number.isSafeInteger(count) ? count : null;
    out.load_status =
      text(p.load_status) && ['NORMAL', 'HIGH_LOAD', 'OVERLOADED'].includes(p.load_status)
        ? p.load_status
        : null;
  }
  return out;
}

function voltage(type: string, p: Fields) {
  switch (type) {
    case 'SUBSTATION':
      return `${p.primary_voltage_kv}/${p.secondary_voltage_kv} kV`;
    case 'TRANSFORMER':
      return `${p.primary_voltage_v}/${p.secondary_voltage_v} V`;
    case 'FEEDER':
      return `${p.voltage_kv} kV`;
    default:
      return String(p.voltage_level ?? 'N/A');
  }
}

export function mapLiveInventory(data: unknown) {
  requireValid(record(data) && data.type === 'FeatureCollection' && Array.isArray(data.features));
  const m = data.metadata;
  requireValid(
    record(m) &&
      m.feature_count === data.features.length &&
      m.bbox_applied === false &&
      m.voltage_filter === null &&
      m.draft_id === null &&
      text(m.generated_at) &&
      /^\d{4}-\d\d-\d\dT/.test(m.generated_at) &&
      Number.isFinite(Date.parse(m.generated_at))
  );

  const ids = new Set<string>();
  const codes = new Set<string>();
  const assets: MaintenanceAsset[] = [];
  for (const f of data.features) {
    requireValid(record(f) && f.type === 'Feature' && text(f.id) && record(f.properties));
    const p = f.properties;
    const type = p.asset_type;
    requireValid(text(type) && Object.prototype.hasOwnProperty.call(fields, type) && text(p.code));
    const codeKey = type + ':' + p.code;
    requireValid(!ids.has(f.id) && !codes.has(codeKey));
    ids.add(f.id);
    codes.add(codeKey);
    // A promoted asset can retain its historical draft_id.
    requireValid(p.is_draft === false);
    const safe = properties(type, p);
    assets.push({
      id: f.id,
      code: p.code,
      type,
      properties: safe,
      status: String(safe.status ?? safe.current_state ?? 'UNKNOWN'),
      voltage: voltage(type, safe),
      geometry: geometry(type, f.geometry),
    });
  }
  return { assets, source: 'API' as const, generatedAt: m.generated_at };
}

export function canMapAsset(asset: MaintenanceAsset) {
  return (
    asset.geometry !== null &&
    asset.type !== 'FEEDER' &&
    (asset.type !== 'TRANSFORMER' || !!asset.properties.load_status)
  );
}
