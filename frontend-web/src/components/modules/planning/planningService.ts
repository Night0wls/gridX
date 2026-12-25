
import { loadSession } from '../../../services/authService';
import {
  MapPoint,
  PlannedAssetKind,
  PlannedGridItem,
  PlanningHistorySnapshot,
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

interface GeoJsonFeature {
  id?: string;
  geometry?: {
    type?: string;
    coordinates?: number[] | number[][];
  } | null;
  properties?: Record<string, unknown>;
}

interface GeoJsonCollection {
  features?: GeoJsonFeature[];
}

interface BackendDraft {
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

interface StagedElement {
  element_type: 'POLE' | 'CONDUCTOR' | 'TRANSFORMER' | 'SWITCH' | 'METER';
  code: string;
  geometry?: {
    type: 'Point' | 'LineString';
    coordinates: number[] | number[][];
  };
  properties: Record<string, unknown>;
}

const API_BASE = '/api/v1';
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

function authHeaders(accessToken: string): HeadersInit {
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

  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function request<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(authHeaders(accessToken));
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    const authenticationFailure = response.status === 401 || response.status === 403;
    let message = `Planning request failed (${response.status}).`;
    if (response.status === 401) message = 'Your session is invalid or expired.';
    if (response.status === 403) message = 'You do not have permission for this planning action.';

    try {
      const payload = (await response.json()) as {
        detail?: unknown;
        error_code?: string;
      };

      if (typeof payload.detail === 'string') {
        message = payload.detail;
      } else if (Array.isArray(payload.detail)) {
        message = payload.detail
          .map((item) =>
            typeof item?.msg === 'string' ? item.msg : String(item)
          )
          .join('; ');
      }
      if (typeof payload.error_code === 'string' && payload.error_code) {
        message = `${payload.error_code} · ${message}`;
      }
    } catch {
      // Keep the HTTP status message when the response is not JSON.
    }

    if (authenticationFailure) {
      if (response.status === 401) message += ' Please sign in again.';
      throw new PlanningAuthenticationError(message);
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function featureProperties(feature: GeoJsonFeature): Record<string, unknown> {
  return feature.properties ?? {};
}

function featureCode(feature: GeoJsonFeature): string {
  const props = featureProperties(feature);
  return String(props.code ?? props.meter_no ?? '');
}

function featureId(feature: GeoJsonFeature): string {
  const props = featureProperties(feature);
  return String(feature.id ?? props.id ?? featureCode(feature));
}

function featureType(feature: GeoJsonFeature): string {
  const props = featureProperties(feature);
  return String(props.asset_type ?? props.element_type ?? '');
}

function pointCoordinates(feature: GeoJsonFeature): [number, number] | null {
  const coordinates = feature.geometry?.coordinates;

  if (
    feature.geometry?.type !== 'Point' ||
    !Array.isArray(coordinates) ||
    typeof coordinates[0] !== 'number' ||
    typeof coordinates[1] !== 'number'
  ) {
    return null;
  }

  return [coordinates[0], coordinates[1]];
}

function itemPosition(feature: GeoJsonFeature): MapPoint {
  const coordinates = pointCoordinates(feature);

  if (!coordinates) {
    return { xPercent: 50, yPercent: 50 };
  }

  return {
    xPercent: 50,
    yPercent: 50,
    lng: coordinates[0],
    lat: coordinates[1],
  };
}

function countsFromFeatures(features: GeoJsonFeature[]): PlanningLayerCounts {
  const live = features.filter(
    (feature) => featureProperties(feature).is_draft !== true
  );

  return {
    transformers: live.filter((f) => featureType(f) === 'TRANSFORMER').length,
    poles: live.filter((f) => featureType(f) === 'POLE').length,
    meters: live.filter((f) => featureType(f) === 'METER').length,
    switches: live.filter((f) => featureType(f) === 'SWITCH').length,
  };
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
    return (selected ?? drafts[0]).draft_code;
  }

  // Create an initial draft only when opening an empty list.
  const created = await request<BackendDraft>('/planning/drafts', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      draft_name: 'Initial Planning Draft',
      description: 'Initial planning workspace.',
      staged_elements: [],
    }),
  });

  return created.draft_code;
}

function toDraftStatus(status: string): PlannedGridItem['status'] {
  if (status === 'PROMOTED_LIVE') return 'approved';
  if (status === 'PENDING_APPROVAL') return 'pending_chief_engineer';
  if (status === 'REJECTED') return 'rejected';
  return 'draft';
}
function mapDraftFeatures(
  features: GeoJsonFeature[],
  draftCode: string,
  status: string,
  updatedAt?: string
): { items: PlannedGridItem[]; wires: PlanningWireConnection[] } {
  const staged = features.filter(
    (feature) => featureProperties(feature).is_draft === true
  );

  const items: PlannedGridItem[] = [];
  const wires: PlanningWireConnection[] = [];
  const itemByCode = new Map<string, PlannedGridItem>();

  // First, map all staged assets.
  for (const feature of staged) {
    const type = featureType(feature);

    if (type === 'CONDUCTOR') continue;

    let kind: PlannedAssetKind | null = null;

    if (type === 'POLE') kind = 'pole';
    else if (type === 'TRANSFORMER') kind = 'transformer';
    else if (type === 'SWITCH') kind = 'switch';
    else if (type === 'METER') kind = 'home_connection';

    if (!kind) continue;

    const props = featureProperties(feature);
    const code = featureCode(feature);

    const item: PlannedGridItem = {
      id: featureId(feature),
      generatedAssetId: code,
      draftCode,
      kind,
      label:
        kind === 'transformer'
          ? 'Step-Down Transformer'
          : kind === 'pole'
            ? 'Concrete Distribution Pole'
            : kind === 'switch'
              ? 'Sectionalizer Switch'
              : String(
                  props.customer_name ??
                    'Residential LV Service Drop'
                ),
      sourceAssetId: String(
        props.pole_code ??
          props.feeder_code ??
          props.transformer_code ??
          ''
      ),
      targetAssetId: String(
        props.pole_code ??
          props.feeder_code ??
          props.transformer_code ??
          ''
      ),
      position: itemPosition(feature),
      voltageSpec: String(
        props.voltage_level ?? '400V_LV'
      ) as VoltageSpec,
      capacityKva: Number(
        props.rated_kva ??
          props.contract_demand_kva ??
          0
      ),
      status: toDraftStatus(status),
      createdAt: updatedAt ?? '',
    };

    items.push(item);
    itemByCode.set(code, item);
  }

  // Restore conductor connections, including connections to live poles.
  for (const feature of staged) {
    const type = featureType(feature);
    const props = featureProperties(feature);

    if (type === 'CONDUCTOR') {
      const startId = String(props.start_pole_id ?? '');
      const endId = String(props.end_pole_id ?? '');
      const startCode = String(props.start_pole_code ?? '');
      const endCode = String(props.end_pole_code ?? '');

      let from = itemByCode.get(startCode);
      let to = itemByCode.get(endCode);

      // A conductor can connect a staged pole to an existing live pole.
      // Live poles are not in the staged list, so look them up in all features.
      const findOrCreatePole = (
        code: string,
        id: string
      ): PlannedGridItem | undefined => {
        const existing = itemByCode.get(code);

        if (existing) return existing;

        const liveFeature = features.find(
          (candidate) =>
            featureType(candidate) === 'POLE' &&
            (
              featureCode(candidate) === code ||
              featureId(candidate) === id
            )
        );

        if (!liveFeature) return undefined;

        const liveCode = featureCode(liveFeature);

        const livePole: PlannedGridItem = {
          id: featureId(liveFeature),
          generatedAssetId: liveCode,
          draftCode,
          kind: 'pole',
          label: 'Existing Network Pole',
          sourceAssetId: '',
          targetAssetId: '',
          position: itemPosition(liveFeature),
          voltageSpec: '400V_LV',
          capacityKva: 0,
          status: 'approved',
          createdAt: '',
        };

        itemByCode.set(liveCode, livePole);
        items.push(livePole);

        return livePole;
      };

      from =
        from ??
        findOrCreatePole(startCode, startId);

      to =
        to ??
        findOrCreatePole(endCode, endId);

      if (!from || !to) {
        console.warn(
          'Could not restore conductor connection:',
          {
            code: featureCode(feature),
            startCode,
            endCode,
            startId,
            endId,
          }
        );

        continue;
      }

      wires.push({
        id: featureId(feature),
        draftCode,
        fromAssetId: from.id,
        toAssetId: to.id,
        kind:
          String(props.voltage_level ?? '').includes('11') ||
          String(props.voltage_level ?? '').includes('33')
            ? 'mv_line'
            : 'lv_line',
        status:
          toDraftStatus(status) === 'approved'
            ? 'approved'
            : 'draft',
      });
    } else if (type === 'METER') {
      const transformer = itemByCode.get(
        String(props.transformer_code ?? '')
      );

      const meter = itemByCode.get(featureCode(feature));

      if (transformer && meter) {
        wires.push({
          id: `service-${featureId(feature)}`,
          draftCode,
          fromAssetId: transformer.id,
          toAssetId: meter.id,
          kind: 'service_drop',
          status:
            toDraftStatus(status) === 'approved'
              ? 'approved'
              : 'draft',
        });
      }
    }
  }

  return { items, wires };
}

export function getSeedPlanningDraft(
  draftCode: string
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
): Promise<InitialPlanningDraftData & { resolvedCode: string }> {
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
    body: JSON.stringify({
      draft_name: requestedName,
      description: '',
      staged_elements: [],
    }),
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

function requirePoint(item: PlannedGridItem): [number, number] {
  const longitude = item.position.lng;
  const latitude = item.position.lat;

  if (
    typeof longitude !== 'number' ||
    typeof latitude !== 'number' ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude)
  ) {
    throw new Error(
      `Cannot save ${item.generatedAssetId}: the map did not provide valid coordinates.`
    );
  }

  return [longitude, latitude];
}

function distanceMeters(
  a: [number, number],
  b: [number, number]
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b[1] - a[1]);
  const dLon = radians(b[0] - a[0]);
  const lat1 = radians(a[1]);
  const lat2 = radians(b[1]);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function featurePoint(feature: GeoJsonFeature): [number, number] | null {
  return pointCoordinates(feature);
}

function nearestFeature(
  candidates: GeoJsonFeature[],
  point: [number, number],
  predicate: (feature: GeoJsonFeature) => boolean = () => true
): GeoJsonFeature | undefined {
  let nearest: GeoJsonFeature | undefined;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const feature of candidates) {
    if (!predicate(feature)) continue;

    const coordinates = featurePoint(feature);
    if (!coordinates) continue;

    const distance = distanceMeters(point, coordinates);

    if (distance < nearestDistance) {
      nearest = feature;
      nearestDistance = distance;
    }
  }

  return nearest;
}

function nearestFeederCode(
  features: GeoJsonFeature[],
  point: [number, number],
  reference: string
): string {
  const feeders = features.filter(
    (feature) => featureType(feature) === 'FEEDER'
  );

  const referenced = feeders.find(
    (feature) =>
      featureId(feature) === reference || featureCode(feature) === reference
  );

  if (referenced) return featureCode(referenced);

  let nearest: GeoJsonFeature | undefined;
  let best = Number.POSITIVE_INFINITY;

  for (const feeder of feeders) {
    const coordinates = feeder.geometry?.coordinates;

    if (
      feeder.geometry?.type !== 'LineString' ||
      !Array.isArray(coordinates)
    ) {
      continue;
    }

    for (const coordinate of coordinates) {
      if (
        !Array.isArray(coordinate) ||
        typeof coordinate[0] !== 'number' ||
        typeof coordinate[1] !== 'number'
      ) {
        continue;
      }

      const distance = distanceMeters(point, [
        coordinate[0],
        coordinate[1],
      ]);

      if (distance < best) {
        best = distance;
        nearest = feeder;
      }
    }
  }

  if (!nearest) {
    throw new Error('No real feeder was found for the new planning pole.');
  }

  return featureCode(nearest);
}

function nearestPoleCode(
  features: GeoJsonFeature[],
  point: [number, number],
  preferredReference: string,
  excludeOccupied: boolean
): string {
  const poles = features.filter(
    (feature) => featureType(feature) === 'POLE'
  );

  const referenced = poles.find(
    (feature) =>
      featureId(feature) === preferredReference ||
      featureCode(feature) === preferredReference
  );

  if (referenced) return featureCode(referenced);

  const nearest = nearestFeature(
    poles,
    point,
    (feature) =>
      !excludeOccupied ||
      featureProperties(feature).has_transformer !== true
  );

  if (!nearest) {
    throw new Error(
      'A real network pole is required before this transformer or switch can be saved.'
    );
  }

  return featureCode(nearest);
}

function nearestTransformerCode(
  features: GeoJsonFeature[],
  point: [number, number],
  preferredReference: string
): string {
  const transformers = features.filter(
    (feature) => featureType(feature) === 'TRANSFORMER'
  );

  const referenced = transformers.find(
    (feature) =>
      featureId(feature) === preferredReference ||
      featureCode(feature) === preferredReference
  );

  if (referenced) return featureCode(referenced);

  const nearest = nearestFeature(transformers, point);

  if (!nearest) {
    throw new Error(
      'A real transformer is required before a meter can be added.'
    );
  }

  return featureCode(nearest);
}

function buildStagedElements(
  snapshot: PlanningHistorySnapshot,
  networkFeatures: GeoJsonFeature[]
): StagedElement[] {
  const stagedElements: StagedElement[] = [];
  const liveAndDraft = [...networkFeatures];
  const poleCodeByItemId = new Map<string, string>();
  const transformerCodeByItemId = new Map<string, string>();

  const stagedPoles = snapshot.items.filter(
    (item) => item.kind === 'pole' && item.status !== 'approved'
  );

  for (const item of stagedPoles) {
    const point = requirePoint(item);

    const feederCode = nearestFeederCode(
      liveAndDraft,
      point,
      item.sourceAssetId
    );

    poleCodeByItemId.set(item.id, item.generatedAssetId);

    liveAndDraft.push({
      id: item.id,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        asset_type: 'POLE',
        code: item.generatedAssetId,
        feeder_code: feederCode,
        is_draft: true,
      },
    });

    stagedElements.push({
      element_type: 'POLE',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        feeder_code: feederCode,
        pole_type: 'SPUN_CONCRETE',
        height_meters: 10,
        status: 'GOOD',
      },
    });
  }

  const stagedTransformers = snapshot.items.filter(
    (item) => item.kind === 'transformer'
  );

  for (const item of stagedTransformers) {
    const point = requirePoint(item);

    const poleCode = nearestPoleCode(
      liveAndDraft,
      point,
      item.sourceAssetId,
      true
    );

    const primaryVoltage = item.voltageSpec === '33kV' ? 33000 : 11000;

    transformerCodeByItemId.set(item.id, item.generatedAssetId);

    liveAndDraft.push({
      id: item.id,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        asset_type: 'TRANSFORMER',
        code: item.generatedAssetId,
        pole_code: poleCode,
        rated_kva: item.capacityKva || 250,
        has_transformer: true,
        is_draft: true,
      },
    });

    stagedElements.push({
      element_type: 'TRANSFORMER',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        pole_code: poleCode,
        rated_kva: item.capacityKva || 250,
        primary_voltage_v: primaryVoltage,
        secondary_voltage_v: 415,
        status: 'NORMAL',
      },
    });
  }

  const stagedSwitches = snapshot.items.filter(
    (item) => item.kind === 'switch'
  );

  for (const item of stagedSwitches) {
    const point = requirePoint(item);

    const poleCode = nearestPoleCode(
      liveAndDraft,
      point,
      item.sourceAssetId,
      false
    );

    stagedElements.push({
      element_type: 'SWITCH',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        pole_code: poleCode,
        switch_type: 'AIR_BREAK_SWITCH',
        normal_state: 'CLOSED',
        current_state: 'CLOSED',
        rated_current_amps: 400,
      },
    });
  }

  // Save distribution wires as GeoJSON LineString conductors.
  for (const wire of snapshot.wires) {
    if (wire.kind === 'service_drop') continue;

    const fromItem = snapshot.items.find(
      (item) => item.id === wire.fromAssetId
    );

    const toItem = snapshot.items.find(
      (item) => item.id === wire.toAssetId
    );

    if (!fromItem || !toItem) {
      throw new Error(
        'A planned conductor references an asset that no longer exists.'
      );
    }

    const getPoleCode = (item: PlannedGridItem): string => {
      if (item.kind === 'pole') {
        return item.generatedAssetId;
      }

      if (item.kind === 'transformer') {
        const staged = stagedElements.find(
          (element) =>
            element.element_type === 'TRANSFORMER' &&
            element.code === item.generatedAssetId
        );

        return String(staged?.properties.pole_code ?? '');
      }

      if (item.kind === 'switch') {
        const staged = stagedElements.find(
          (element) =>
            element.element_type === 'SWITCH' &&
            element.code === item.generatedAssetId
        );

        return String(staged?.properties.pole_code ?? '');
      }

      throw new Error(
        'Distribution conductors must connect poles or pole-mounted equipment.'
      );
    };

    const startPoleCode = getPoleCode(fromItem);
    const endPoleCode = getPoleCode(toItem);

    if (
      !startPoleCode ||
      !endPoleCode ||
      startPoleCode === endPoleCode
    ) {
      throw new Error(
        'A conductor must connect two different network poles.'
      );
    }

    // Find the actual pole geometries for the conductor endpoints.
    const startPole = liveAndDraft.find(
      (feature) =>
        featureType(feature) === 'POLE' &&
        featureCode(feature) === startPoleCode
    );

    const endPole = liveAndDraft.find(
      (feature) =>
        featureType(feature) === 'POLE' &&
        featureCode(feature) === endPoleCode
    );

    const startCoordinates = startPole
      ? pointCoordinates(startPole)
      : null;

    const endCoordinates = endPole
      ? pointCoordinates(endPole)
      : null;

    if (!startCoordinates || !endCoordinates) {
      throw new Error(
        `Cannot save conductor SPAN-${startPoleCode}-${endPoleCode}: connected pole coordinates were not found.`
      );
    }

    const code = `SPAN-${startPoleCode}-${endPoleCode}`.slice(0, 50);

    stagedElements.push({
      element_type: 'CONDUCTOR',
      code,
      geometry: {
        type: 'LineString',
        coordinates: [
          startCoordinates,
          endCoordinates,
        ],
      },
      properties: {
        start_pole_code: startPoleCode,
        end_pole_code: endPoleCode,
        voltage_level:
          wire.kind === 'mv_line' ? '11kV' : '400V_LV',
        conductor_type: 'ABC_70MM',
      },
    });
  }

  const stagedMeters = snapshot.items.filter(
    (item) => item.kind === 'home_connection'
  );

  for (const item of stagedMeters) {
    const point = requirePoint(item);

    const transformerCode = nearestTransformerCode(
      liveAndDraft,
      point,
      item.sourceAssetId
    );

    stagedElements.push({
      element_type: 'METER',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        transformer_code: transformerCode,
        customer_name: item.label || 'New Planning Connection',
        account_no: `${item.generatedAssetId}-ACC`,
        contract_demand_kva: item.capacityKva || 4.5,
        tariff_category: 'DOMESTIC',
        priority_level: 'STANDARD',
        is_critical: false,
      },
    });
  }

  return stagedElements;
}

export async function saveDraftWithFallback(
  draftCode: string,
  snapshot: PlanningHistorySnapshot,
  accessToken: string
): Promise<{
  saved: boolean;
  usedFallback: boolean;
  feasibility: PlanningFeasibility | null;
}> {
  const resolvedCode = await resolveDraftCode(draftCode, accessToken);

  const [draft, networkFeatures] = await Promise.all([
    fetchDraft(resolvedCode, accessToken),
    fetchLayers(accessToken, resolvedCode),
  ]);

  const stagedElements = buildStagedElements(snapshot, networkFeatures);

  const updated = await request<BackendDraft>(
    `/planning/drafts/${encodeURIComponent(resolvedCode)}`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        draft_name: draft.draft_name,
        description: draft.description ?? '',
        staged_elements: stagedElements,
      }),
    }
  );

  return {
    saved: true,
    usedFallback: false,
    feasibility: updated.feasibility ?? null,
  };
}

export async function promoteDraftWithFallback(
  draftCode: string,
  items: PlannedGridItem[],
  _wires: PlanningWireConnection[],
  accessToken: string
): Promise<{ approvedItems: PlannedGridItem[]; usedFallback: boolean }> {
  const resolvedCode = await resolveDraftCode(draftCode, accessToken);

  let draft = await fetchDraft(resolvedCode, accessToken);

  if (draft.status === 'REJECTED') {
    throw new Error(
      `Draft ${resolvedCode} was rejected. Edit and save it before submitting again.`
    );
  }

  if (draft.status === 'STAGED_DRAFT') {
    draft = await request<BackendDraft>(
      `/planning/drafts/${encodeURIComponent(resolvedCode)}/submit`,
      accessToken,
      { method: 'POST' }
    );
  }

  if (draft.status === 'PROMOTED_LIVE') {
    throw new Error(`Draft ${resolvedCode} has already been promoted.`);
  }

  const currentUser = await request<{ role?: string }>(
    '/auth/me',
    accessToken
  );

  if (currentUser.role !== 'SUPER_ADMIN') {
    throw new Error(
      `Draft ${resolvedCode} was submitted for approval. A SUPER_ADMIN must promote it to the live network.`
    );
  }

  await request<unknown>(
    `/planning/drafts/${encodeURIComponent(resolvedCode)}/promote`,
    accessToken,
    { method: 'POST' }
  );

  return {
    approvedItems: items.map((item) => ({
      ...item,
      status: 'approved',
    })),
    usedFallback: false,
  };
}
