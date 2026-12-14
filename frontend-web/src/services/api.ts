
import {
  User, ElectricalRule, OutageTraceResult, PlanningDraft,
  SpatialConflict, Pole, Transformer, CustomerMeter
} from '../types';

import {
  INITIAL_POLES, INITIAL_TRANSFORMERS, INITIAL_METERS,
  INITIAL_RULES, INITIAL_DRAFTS, INITIAL_CONFLICTS
} from './mockData';

const BASE_URL = '/api/v1';

export const api = {
  // 1. Auth (Hasindu)
  async login(email: string, password: string): Promise<User> {
    try {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      if (res.ok) {
        const data = await res.json();
        return {
          id: data.user_id,
          username: data.username,
          email,
          role: data.role,
          is_active: true,
          token: data.access_token
        };
      }
    } catch (e) {
      console.warn('Backend unavailable, using fallback mock auth', e);
    }

    // Fallback mock
    const role = email.includes('admin')
      ? 'SUPER_ADMIN'
      : email.includes('survey')
        ? 'FIELD_SURVEYOR'
        : 'AREA_ENGINEER';

    return {
      id: 'mock-user-1',
      username: email.split('@')[0],
      email,
      role,
      is_active: true,
      token: 'mock-jwt-client-token'
    };
  },

  // 2. Rules (Hasindu)
  async getRules(): Promise<ElectricalRule[]> {
    try {
      const res = await fetch(`${BASE_URL}/rules`);
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to local rules', e);
    }

    return INITIAL_RULES;
  },

  async updateRule(
    ruleId: string,
    updates: Partial<ElectricalRule>
  ): Promise<ElectricalRule> {
    try {
      const res = await fetch(`${BASE_URL}/rules/${ruleId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });

      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback rule update', e);
    }

    const rule = INITIAL_RULES.find(
      r => r.id === ruleId || r.rule_code === ruleId
    );

    if (rule) {
      Object.assign(rule, updates);
      return rule;
    }

    throw new Error('Rule not found');
  },

  // 3. GIS Layers (Wathsalya)
  async getGisLayers(bbox?: string) {
    try {
      const url = bbox
        ? `${BASE_URL}/gis/layers?bbox=${bbox}`
        : `${BASE_URL}/gis/layers`;

      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to local GIS layers', e);
    }

    return null; // Signals component to use local mock fixtures
  },

  async getAssetDetail(assetId: string) {
    try {
      const res = await fetch(`${BASE_URL}/gis/assets/${assetId}`);
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to local asset telemetry', e);
    }

    return null;
  },

  // 4. Analytics & Outage Traversal (Kavindu)
  async runOutageTrace(
    faultOriginId: string,
    faultType: string = 'MANUAL_ISOLATION'
  ): Promise<OutageTraceResult> {
    try {
      const res = await fetch(`${BASE_URL}/analytics/outage-trace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fault_origin_id: faultOriginId,
          fault_type: faultType
        })
      });

      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to client-side outage trace simulation', e);
    }

    // Client fallback simulation
    const affected = INITIAL_METERS.map(m => ({
      meter_no: m.meter_no,
      account_no: m.account_no,
      customer_name: m.customer_name,
      priority_level: m.priority_level,
      is_critical: m.is_critical,
      contract_demand_kva: m.contract_demand_kva,
      connected_transformer: m.transformer_code,
      coordinates: m.coordinates
    }));

    const totalKva = affected.reduce(
      (acc, curr) => acc + curr.contract_demand_kva,
      0
    );

    return {
      status: 'SUCCESS',
      fault_origin: faultOriginId,
      fault_type: faultType,
      isolated_switches: ['ABS-03'],
      downstream_poles: ['P-103', 'P-104', 'P-105'],
      downstream_conductors: ['SPAN-103-104', 'SPAN-104-105'],
      isolated_transformers: ['DT-0482'],
      total_affected_customers: affected.length,
      critical_facilities_count: 2,
      aggregate_contract_demand_kva: totalKva,
      admd_interrupted_load_kva: totalKva * 0.4,
      estimated_unserved_energy_kwh_per_hour: totalKva * 0.4 * 0.9,
      affected_meters: affected,
      isolation_polygon: [
        [79.9003, 6.7973],
        [79.9013, 6.7973],
        [79.9013, 6.7985],
        [79.9003, 6.7985],
        [79.9003, 6.7973]
      ]
    };
  },

  async getTransformerOverload() {
    try {
      const res = await fetch(`${BASE_URL}/analytics/transformers/overload`);

      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to local transformer overload', e);
    }

    return {
      transformers: INITIAL_TRANSFORMERS.map(t => ({
        code: t.code,
        pole_code: t.pole_code,
        rated_kva: t.rated_kva,
        connected_customers: t.code === 'DT-0482' ? 3 : 42,
        total_contract_kva: t.code === 'DT-0482' ? 130.0 : 265.0,
        dynamic_admd_load_kva:
          t.dynamic_admd_load_kva ||
          (t.code === 'DT-0482' ? 52.0 : 106.0),
        utilization_pct: t.code === 'DT-0482' ? 32.5 : 106.0,
        oil_temperature_celsius: t.oil_temp_celsius,
        status: t.status,
        thermal_headroom_kva:
          t.rated_kva - (t.dynamic_admd_load_kva || 52.0),
        critical_loads:
          t.code === 'DT-0482'
            ? ['Rawatawatta Water Pumping', 'Katubedda Medical Clinic']
            : []
      })),

      summary: {
        total_monitored: 2,
        normal_count: 1,
        overloaded_count: 1
      }
    };
  },

  // 5. Planning Sandbox (Sasmi)
  async getDrafts(): Promise<PlanningDraft[]> {
    try {
      const res = await fetch(`${BASE_URL}/planning/drafts`);
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to local drafts', e);
    }

    return INITIAL_DRAFTS;
  },

  async promoteDraft(
    draftId: string,
    approvedBy: string = 'Chief Electrical Engineer'
  ) {
    try {
      const res = await fetch(
        `${BASE_URL}/planning/drafts/${draftId}/promote?approved_by=${encodeURIComponent(approvedBy)}`,
        { method: 'POST' }
      );

      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('Fallback to local draft promote', e);
    }

    const draft = INITIAL_DRAFTS.find(d => d.id === draftId);

    if (draft) {
      draft.status = 'PROMOTED_LIVE';
      return {
        status: 'PROMOTED_LIVE',
        message: 'Promoted locally'
      };
    }

    throw new Error('Draft not found');
  },

  // 6. Sync (Gimhana)
  async submitBatchSync(records: any[]) {
    try {
      const res = await fetch(`${BASE_URL}/sync/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records })
      });

      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}`);
      }

      const data = await res.json();

      return {
        source: 'server' as const,
        data
      };
    } catch (e) {
      console.warn('Backend unavailable. Using mock fallback:', e);

      return {
        source: 'mock' as const,
        data: {
          status: 'FALLBACK',
          processed_records: 0,
          successful_inserts: 0,
          conflicts_detected: INITIAL_CONFLICTS.length,
          conflicts: INITIAL_CONFLICTS,
          message: 'Backend unavailable. Records remain in the local survey queue.'
        }
      };
    }
  },

  async getConflicts(): Promise<SpatialConflict[]> {
    try {
      const res = await fetch(`${BASE_URL}/sync/conflicts`);

      if (res.ok) {
        const data = await res.json();
        return data.conflicts;
      }
    } catch (e) {
      console.warn('Fallback to local conflicts', e);
    }

    return INITIAL_CONFLICTS;
  }
};
