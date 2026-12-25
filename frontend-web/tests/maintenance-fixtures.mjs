export function installSession(token = 'test-only') {
  const values = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      removeItem: key => values.delete(key),
      setItem: (key, value) => values.set(key, value),
    },
  });
  if (token)
    values.set(
      'gridx.session',
      JSON.stringify({
        access_token: token,
        expires_at: new Date(Date.now() + 60000).toISOString(),
      })
    );
}

const props = {
  SUBSTATION: {
    name: 'Station',
    capacity_mva: 10,
    primary_voltage_kv: 33,
    secondary_voltage_kv: 11,
  },
  FEEDER: {
    substation_code: 'SUBSTATION',
    voltage_kv: 11,
    max_capacity_amps: 100,
    status: 'ENERGIZED',
  },
  POLE: {
    feeder_code: 'FEEDER',
    height_meters: 10,
    pole_type: 'CONCRETE',
    status: 'GOOD',
    has_switch: false,
    has_transformer: true,
  },
  SWITCH: {
    pole_code: 'POLE',
    switch_type: 'FUSE',
    normal_state: 'CLOSED',
    current_state: 'OPEN',
    rated_current_amps: 10,
  },
  CONDUCTOR: {
    feeder_code: 'FEEDER',
    start_pole_id: 'p1',
    end_pole_id: 'p2',
    start_pole_code: 'P1',
    end_pole_code: 'P2',
    voltage_level: '11kV',
    conductor_type: 'ACSR',
    length_meters: 40,
  },
  TRANSFORMER: {
    code: 'T',
    pole_code: 'POLE',
    feeder_code: 'FEEDER',
    rated_kva: 100,
    primary_voltage_v: 11000,
    secondary_voltage_v: 400,
    status: 'NORMAL',
  },
  METER: {
    meter_no: 'METER',
    transformer_id: 'TRANSFORMER',
    transformer_code: 'T',
    contract_demand_kva: 5,
    tariff_category: 'DOMESTIC',
    priority_level: 'NORMAL',
    is_critical: false,
    is_energized: true,
  },
};
export function feature(type, overrides = {}) {
  return {
    type: 'Feature',
    id: type,
    geometry:
      type === 'FEEDER'
        ? null
        : type === 'CONDUCTOR'
          ? {
              type: 'LineString',
              coordinates: [
                [79, 6],
                [80, 7],
              ],
            }
          : { type: 'Point', coordinates: [79, 6] },
    properties: { asset_type: type, code: type, is_draft: false, ...props[type], ...overrides },
  };
}
export function collection(features = Object.keys(props).map(type => feature(type))) {
  return {
    type: 'FeatureCollection',
    features,
    metadata: {
      feature_count: features.length,
      bbox_applied: false,
      voltage_filter: null,
      draft_id: null,
      generated_at: '2026-12-25T10:00:00Z',
    },
  };
}
