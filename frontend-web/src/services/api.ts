import type {
  User,
  ElectricalRule,
  GisLayersResponse,
  OutageTraceResult,
  OverloadReportResponse,
  PlanningDraft,
  SpatialConflict,
  TransformerLoadStatus,
} from '../types';
import { apiFetch } from './http';

interface LoginResponse {
  access_token: string;
  token_type: string;
  role: User['role'];
  username: string;
  user_id: string;
  expires_at: string;
}

interface ConflictsListResponse {
  total_conflicts: number;
  conflicts: SpatialConflict[];
}

export const api = {
  // 1. Auth (Hasindu)
  async login(email: string, password: string): Promise<User> {
    const data = await apiFetch<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email: email.trim(), password },
      token: null,
      skipUnauthorizedRedirect: true,
    });

    return {
      id: data.user_id,
      username: data.username,
      email: email.trim(),
      role: data.role,
      is_active: true,
      token: data.access_token,
    };
  },

  // 2. Rules (Hasindu)
  async getRules(): Promise<ElectricalRule[]> {
    return apiFetch<ElectricalRule[]>('/rules');
  },

  async updateRule(
    ruleId: string,
    updates: Partial<ElectricalRule>
  ): Promise<ElectricalRule> {
    return apiFetch<ElectricalRule>(`/rules/${encodeURIComponent(ruleId)}`, {
      method: 'PUT',
      body: updates,
    });
  },

  // 3. GIS Layers (Wathsalya)
  async getGisLayers(bbox?: string, draftId?: string): Promise<GisLayersResponse> {
    const params = new URLSearchParams();
    if (bbox) params.set('bbox', bbox);
    if (draftId) params.set('draft_id', draftId);
    const query = params.toString();
    return apiFetch<GisLayersResponse>(
      query ? `/gis/layers?${query}` : '/gis/layers'
    );
  },

  async getAssetDetail(assetId: string) {
    return apiFetch<unknown>(`/gis/assets/${encodeURIComponent(assetId)}`);
  },

  // 4. Analytics & Outage Traversal (Kavindu)
  async runOutageTrace(
    faultOriginId: string,
    faultType: string = 'AIR_BREAK_SWITCH_OPEN',
    options?: {
      draftId?: string | null;
      switchOverrides?: Record<string, 'OPEN' | 'CLOSED'>;
    }
  ): Promise<OutageTraceResult> {
    return apiFetch<OutageTraceResult>('/analytics/outage-trace', {
      method: 'POST',
      body: {
        fault_origin_id: faultOriginId,
        fault_type: faultType,
        draft_id: options?.draftId ?? null,
        switch_overrides: options?.switchOverrides ?? {},
      },
    });
  },

  async getTransformerOverload(options?: {
    draftId?: string;
    loadStatus?: TransformerLoadStatus;
  }): Promise<OverloadReportResponse> {
    const params = new URLSearchParams();
    if (options?.draftId) params.set('draft_id', options.draftId);
    if (options?.loadStatus) params.set('load_status', options.loadStatus);
    const query = params.toString();
    return apiFetch<OverloadReportResponse>(
      query
        ? `/analytics/transformers/overload?${query}`
        : '/analytics/transformers/overload'
    );
  },

  // 5. Planning Sandbox (Sasmi)
  async getDrafts(status?: PlanningDraft['status']): Promise<PlanningDraft[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiFetch<PlanningDraft[]>(`/planning/drafts${query}`);
  },

  async promoteDraft(draftId: string) {
    return apiFetch<unknown>(
      `/planning/drafts/${encodeURIComponent(draftId)}/promote`,
      { method: 'POST' }
    );
  },

  // 6. Sync (Gimhana / Kavindu)
  async submitBatchSync(payload: Record<string, unknown> | unknown[]) {
    const body = Array.isArray(payload) ? { records: payload } : payload;
    return apiFetch<unknown>('/sync/batch', {
      method: 'POST',
      body,
    });
  },

  async getConflicts(status?: string): Promise<SpatialConflict[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const data = await apiFetch<ConflictsListResponse>(`/sync/conflicts${query}`);
    return data.conflicts;
  },

  async resolveConflict(
    conflictId: string,
    resolution: 'ACCEPTED_FIELD' | 'KEPT_LEGACY',
    notes?: string
  ): Promise<SpatialConflict> {
    return apiFetch<SpatialConflict>(
      `/sync/conflicts/${encodeURIComponent(conflictId)}/resolve`,
      {
        method: 'POST',
        body: { resolution, notes: notes ?? null },
      }
    );
  },

  async getSyncQueue() {
    return apiFetch<unknown>('/sync/queue');
  },
};
