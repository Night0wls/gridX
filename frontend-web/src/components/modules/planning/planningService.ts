import { loadSession } from '../../../services/authService';
import { ApiHttpError, apiFetch, type ApiFetchOptions } from '../../../services/http';
import type {
  PlannedAssetKind, PlannedGridItem, PlanningHistorySnapshot,
  PlanningLayerCounts, PlanningWireConnection, VoltageSpec,
} from './planning';
import type {
  CreatePlannedAssetInput, PlanningFeasibility, InitialPlanningDraftData, PlanningDraftRecord,
  GeoJsonFeature, GeoJsonCollection, DraftAccess, BackendDraft,
} from './planningContracts';
import { normalizeCode, countsFromFeatures, mapDraftFeatures } from './planningFeatures';
import { buildStagedElements } from './planningElements';

// Preserve the public imports used by existing Planning consumers.
export type {
  CreatePlannedAssetInput, PlanningFeasibility, InitialPlanningDraftData, PlanningDraftRecord, DraftAccess,
} from './planningContracts';

const DEFAULT_DRAFT_CODE = 'DRAFT-MRT-2026-01';

function selectionKey(accessToken: string): string | null {
  const session = loadSession();
  if (!session || session.access_token !== accessToken) return null;
  return 'gridx.planning.selected.' + session.user_id;
}

export function rememberPlanningDraft(accessToken: string, code: string) {
  try {
    const key = selectionKey(accessToken);
    if (key) sessionStorage.setItem(key, code);
  } catch {
    // Storage is optional. The backend remains the source of draft content.
  }
}

function rememberedDraft(accessToken: string) {
  try {
    const key = selectionKey(accessToken);
    return key ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

let lastKnownLiveCounts: PlanningLayerCounts = {
  transformers: 0,
  poles: 0,
  meters: 0,
  switches: 0,
};

class PlanningAuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlanningAuthenticationError';
  }
}

function requireToken(accessToken: string): string {
  const token = accessToken?.trim();
  if (!token) {
    throw new PlanningAuthenticationError(
      'AUTH_TOKEN_MISSING · Please sign in again.'
    );
  }

  if (token.startsWith('mock-jwt-token-')) {
    throw new PlanningAuthenticationError(
      'Offline session. Start the backend and sign in again to use planning.'
    );
  }

  return token;
}

async function request<T>(
  path: string,
  accessToken: string,
  options: Pick<ApiFetchOptions, 'method' | 'body'> = {}
): Promise<T> {
  const token = requireToken(accessToken);

  try {
    return await apiFetch<T>(path, { ...options, token });
  } catch (err) {
    if (!(err instanceof ApiHttpError)) throw err;

    let message = err.error_code
      ? `${err.error_code} · ${err.detail}`
      : err.detail;

    if (err.status === 401 || err.status === 403) {
      if (err.status === 401) message += ' Please sign in again.';
      throw new PlanningAuthenticationError(message);
    }
    throw new Error(message, { cause: err });
  }
}

async function fetchLayers(
  accessToken: string,
  draftCode?: string
): Promise<GeoJsonFeature[]> {
  const query = draftCode
    ? `?draft_id=${encodeURIComponent(draftCode)}`
    : '';

  const result = await request<GeoJsonCollection>(
    `/gis/layers${query}`,
    accessToken
  );

  return Array.isArray(result.features) ? result.features : [];
}

async function fetchDraft(
  draftCode: string,
  accessToken: string
): Promise<BackendDraft> {
  return request<BackendDraft>(
    `/planning/drafts/${encodeURIComponent(draftCode)}`,
    accessToken
  );
}

async function resolveDraftCode(
  requestedCode: string,
  accessToken: string,
  opening = false
): Promise<string> {
  const requested = normalizeCode(requestedCode);

  const drafts = await request<BackendDraft[]>('/planning/drafts', accessToken);

  const exact = drafts.find(
    (draft) => normalizeCode(draft.draft_code) === requested
  );

  if (exact) return exact.draft_code;

  if (!opening || requested !== DEFAULT_DRAFT_CODE) {
    throw new Error(`Planning draft ${requested} was not found.`);
  }

  if (drafts.length > 0) {
    const last = rememberedDraft(accessToken);
    const selected = drafts.find(draft => draft.draft_code === last);
    const session = loadSession();
    const own = session?.access_token === accessToken
      ? drafts.find(d => d.author_id === session.user_id &&
          (d.status === 'STAGED_DRAFT' || d.status === 'REJECTED'))
      : undefined;
    return (selected ?? own ?? drafts[0]).draft_code;
  }

  // Create an initial draft only when opening an empty list.
  const created = await request<BackendDraft>('/planning/drafts', accessToken, {
    method: 'POST',
    body: {
      draft_name: 'Initial Planning Draft',
      description: 'Initial planning workspace.',
      staged_elements: [],
    },
  });

  return created.draft_code;
}

export function getSeedPlanningDraft(
  _draftCode: string
): InitialPlanningDraftData {
  return {
    items: [],
    wires: [],
    baseCounts: { ...lastKnownLiveCounts },
    feasibility: null,
  };
}

export async function loadInitialPlanningDraft(
  draftCode: string,
  accessToken: string
): Promise<InitialPlanningDraftData & { resolvedCode: string; access: DraftAccess }> {
  const resolvedCode = await resolveDraftCode(draftCode, accessToken, true);

  const [draft, liveFeatures, visibleFeatures] = await Promise.all([
    fetchDraft(resolvedCode, accessToken),
    fetchLayers(accessToken),
    fetchLayers(accessToken, resolvedCode),
  ]);

  lastKnownLiveCounts = countsFromFeatures(liveFeatures);

  const mapped = mapDraftFeatures(
    visibleFeatures,
    resolvedCode,
    draft.status,
    draft.updated_at
  );

  return {
    ...mapped,
    resolvedCode,
    access: { code: resolvedCode, authorId: draft.author_id, status: draft.status },
    baseCounts: { ...lastKnownLiveCounts },
    feasibility: draft.feasibility ?? null,
  };
}

export async function listDraftsWithFallback(
  _currentDraftCode: string,
  accessToken: string
): Promise<PlanningDraftRecord[]> {
  const drafts = await request<BackendDraft[]>('/planning/drafts', accessToken);

  return drafts.map((draft) => ({
    draftCode: draft.draft_code,
    title: draft.draft_name,
    updatedAt: draft.updated_at,
    items: [],
    wires: [],
    itemCount:
      (draft.staged_counts?.poles ?? 0) +
      (draft.staged_counts?.transformers ?? 0) +
      (draft.staged_counts?.switches ?? 0) +
      (draft.staged_counts?.meters ?? 0),
  }));
}

export async function createDraftWithFallback(
  draftCode: string,
  title: string | undefined,
  accessToken: string
): Promise<PlanningDraftRecord> {
  const requestedName = title?.trim() || normalizeCode(draftCode);

  const created = await request<BackendDraft>('/planning/drafts', accessToken, {
    method: 'POST',
    body: {
      draft_name: requestedName,
      description: '',
      staged_elements: [],
    },
  });

  return {
    draftCode: created.draft_code,
    title: created.draft_name,
    updatedAt: created.updated_at,
    items: [],
    wires: [],
    itemCount: 0,
    feasibility: created.feasibility ?? null,
  };
}

function generateAssetCode(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();

  return `${prefix}-${stamp}-${rand}`;
}

export function createPlannedAsset(
  input: CreatePlannedAssetInput
): PlannedGridItem {
  const prefixMap: Record<PlannedAssetKind, string> = {
    transformer: 'TX',
    pole: 'POLE',
    switch: 'SW',
    line: 'LINE',
    home_connection: 'HC',
  };

  const defaultLabelMap: Record<PlannedAssetKind, string> = {
    transformer: 'Step-Down Transformer',
    pole: 'Concrete Distribution Pole',
    switch: 'Sectionalizer Switch',
    line: 'Distribution Conductor',
    home_connection: 'Residential LV Service Drop',
  };

  const defaultVoltageMap: Record<PlannedAssetKind, VoltageSpec> = {
    transformer: '11kV',
    pole: '400V_LV',
    switch: '400V_LV',
    line: '400V_LV',
    home_connection: '400V_LV',
  };

  const defaultCapacityMap: Record<PlannedAssetKind, number> = {
    transformer: 250,
    pole: 0,
    switch: 0,
    line: 0,
    home_connection: 4.5,
  };

  const prefix = prefixMap[input.kind];
  const generatedAssetId = generateAssetCode(prefix);
  const anchorId = input.targetAssetId ?? input.sourceAssetId ?? '';

  const clampedX = Math.max(0, Math.min(100, input.position.xPercent));
  const clampedY = Math.max(0, Math.min(100, input.position.yPercent));

  return {
    id: `${prefix.toLowerCase()}-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`,
    generatedAssetId,
    draftCode: input.draftCode,
    kind: input.kind,
    label: input.label ?? defaultLabelMap[input.kind],
    sourceAssetId: anchorId,
    targetAssetId: anchorId,
    position: {
      xPercent: Number(clampedX.toFixed(2)),
      yPercent: Number(clampedY.toFixed(2)),
      lat: input.position.lat,
      lng: input.position.lng,
    },
    voltageSpec: input.voltageSpec ?? defaultVoltageMap[input.kind],
    capacityKva: input.capacityKva ?? defaultCapacityMap[input.kind],
    spanMeters: input.spanMeters,
    status: 'draft',
    createdAt: new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export function createWireConnection(
  draftCode: string,
  fromAssetId: string,
  toAssetId: string,
  existingWires: PlanningWireConnection[] = [],
  kind: PlanningWireConnection['kind'] = 'lv_line'
): PlanningWireConnection | null {
  if (!fromAssetId || !toAssetId || fromAssetId === toAssetId) return null;

  const alreadyExists = existingWires.some(
    (wire) =>
      (wire.fromAssetId === fromAssetId && wire.toAssetId === toAssetId) ||
      (wire.fromAssetId === toAssetId && wire.toAssetId === fromAssetId)
  );

  if (alreadyExists) return null;

  return {
    id: `wire-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`,
    draftCode,
    fromAssetId,
    toAssetId,
    kind,
    status: 'draft',
  };
}

export function calculateLayerCounts(
  baseCounts: PlanningLayerCounts,
  items: PlannedGridItem[]
): PlanningLayerCounts {
  let stagedTransformers = 0;
  let stagedPoles = 0;
  let stagedMeters = 0;
  let stagedSwitches = 0;

  for (const item of items) {
    // Existing live network assets are included only to restore connections.
    if (item.status === 'approved') continue;

    if (item.kind === 'transformer') stagedTransformers += 1;
    else if (item.kind === 'pole') stagedPoles += 1;
    else if (item.kind === 'home_connection') stagedMeters += 1;
    else if (item.kind === 'switch') stagedSwitches += 1;
  }

  return {
    transformers: baseCounts.transformers + stagedTransformers,
    poles: baseCounts.poles + stagedPoles,
    meters: baseCounts.meters + stagedMeters,
    switches: baseCounts.switches + stagedSwitches,
  };
}

export async function saveDraftWithFallback(
  draftCode: string,
  snapshot: PlanningHistorySnapshot,
  accessToken: string
): Promise<{
  status: string;
  saved: boolean;
  usedFallback: boolean;
  feasibility: PlanningFeasibility | null;
}> {
  const resolvedCode = await resolveDraftCode(draftCode, accessToken);

  // Match against the live network only. The backend replaces every staged
  // element on save, so the previously saved copy may contain removed assets.
  const [draft, liveFeatures] = await Promise.all([
    fetchDraft(resolvedCode, accessToken),
    fetchLayers(accessToken),
  ]);

  const stagedElements = buildStagedElements(snapshot, liveFeatures);

  const updated = await request<BackendDraft>(
    `/planning/drafts/${encodeURIComponent(resolvedCode)}`,
    accessToken,
    {
      method: 'PUT',
      body: {
        draft_name: draft.draft_name,
        description: draft.description ?? '',
        staged_elements: stagedElements,
      },
    }
  );

  return {
    status: updated.status,
    saved: true,
    usedFallback: false,
    feasibility: updated.feasibility ?? null,
  };
}

export async function advancePlanningDraft(
  code: string,
  action: 'submit' | 'promote',
  accessToken: string
): Promise<string> {
  const result = await request<{ status: string }>(
    `/planning/drafts/${encodeURIComponent(code)}/${action}`,
    accessToken,
    { method: 'POST' }
  );
  return result.status;
}
