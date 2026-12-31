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

export interface InitialPlanningDraftData {
  id?: string;
  draftCode?: string;
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
  baseCounts: PlanningLayerCounts;
}

export interface PlanningDraftRecord {
  id?: string;
  draftCode: string;
  title?: string;
  author_id?: string;
  updatedAt?: string;
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
}

import { apiFetch, mockMode, root } from './planningApi';
import { getSeedPlanningDraft } from './planningFixtures';
import { loadSession } from '../../../services/authService';
const STORAGE_KEY_PREFIX = 'gridx_planning_draft_';
const DRAFT_INDEX_STORAGE_KEY = 'gridx_planning_drafts_index';
const DEFAULT_DRAFT_CODE = 'DRAFT-MRT-2026-01';

function getDraftStorageKey(draftCode: string): string {
  return `${STORAGE_KEY_PREFIX}${draftCode.trim().toUpperCase()}`;
}

function generateAssetCode(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

function readLocalDraftCodes(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DRAFT_INDEX_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((code): code is string => typeof code === 'string')
      : [];
  } catch {
    return [];
  }
}

function rememberLocalDraftCode(draftCode: string): void {
  if (typeof window === 'undefined') return;
  const normalized = draftCode.trim().toUpperCase();
  if (!normalized) return;
  try {
    const existing = readLocalDraftCodes();
    const next = Array.from(
      new Set([normalized, DEFAULT_DRAFT_CODE, ...existing])
    );
    window.localStorage.setItem(DRAFT_INDEX_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadInitialPlanningDraft(code: string): Promise<InitialPlanningDraftData> {
  if (mockMode) {
    const seed = getSeedPlanningDraft(code);
    return { ...seed, ...JSON.parse(localStorage.getItem(getDraftStorageKey(code)) || '{}') };
  }
  const baseCounts = { poles: 0, switches: 0, transformers: 0, meters: 0 };
  const user = loadSession();
  const list = await apiFetch<PlanningDraftRecord[]>(root + '?workspace=true');
  const allowed = list.filter(d => user?.role === 'SUPER_ADMIN' || user?.user_id === d.author_id);
  const target = allowed.find(d => d.draftCode === code) ?? allowed[0];
  if (target) return { ...target, baseCounts };
  // A different engineer may already own the legacy default code.
  const personal = 'DRAFT-' + user?.user_id.replace(/-/g,'').slice(0,16).toUpperCase();
  const draftCode = list.some(d => d.draftCode === DEFAULT_DRAFT_CODE) ? personal : DEFAULT_DRAFT_CODE;
  return { draftCode, items: [], wires: [], baseCounts };
}

export async function deleteWorkspace(id:string, code:string) {
  if (!mockMode) return apiFetch<void>(root + '/' + encodeURIComponent(id),'DELETE');
  localStorage.removeItem(getDraftStorageKey(code));
  localStorage.setItem(DRAFT_INDEX_STORAGE_KEY, JSON.stringify(readLocalDraftCodes().filter(c=>c!==code)));
}

export async function listDraftsWithFallback(code: string): Promise<PlanningDraftRecord[]> {
  if (!mockMode) {
    const list = await apiFetch<PlanningDraftRecord[]>(root + '?workspace=true');
    const user = loadSession();
    return list.filter(d => user?.role === 'SUPER_ADMIN' || user?.user_id === d.author_id);
  }
  const codes = Array.from(new Set([code, ...readLocalDraftCodes()]));
  return Promise.all(codes.map(async draftCode => ({
    ...await loadInitialPlanningDraft(draftCode), draftCode,
  })));
}

export async function createDraftWithFallback(draftCode: string, title?: string): Promise<PlanningDraftRecord> {
  const record: PlanningDraftRecord = { draftCode, title, items: [], wires: [] };
  if (!mockMode) return apiFetch(root, 'POST', record);
  if (readLocalDraftCodes().includes(draftCode)) throw new Error('Draft code already exists.');
  await saveDraftWithFallback(draftCode, record);
  return record;
}

export async function saveDraftWithFallback(code: string, snapshot: PlanningHistorySnapshot) {
  if (mockMode) {
    if (!await saveDraftToLocalMock(code, snapshot)) throw new Error('Browser storage unavailable.');
    return code;
  } else return (await apiFetch<PlanningDraftRecord>(root + '/' + encodeURIComponent(code), 'PUT', snapshot)).id;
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
  const anchorId = input.targetAssetId ?? input.sourceAssetId ?? 'FDR-MRT-01';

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
    sourceAssetId: input.sourceAssetId ?? anchorId,
    targetAssetId: input.targetAssetId ?? anchorId,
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
  if (!fromAssetId || !toAssetId || fromAssetId === toAssetId) {
    return null;
  }

  const alreadyExists = existingWires.some(
    (wire) =>
      (wire.fromAssetId === fromAssetId && wire.toAssetId === toAssetId) ||
      (wire.fromAssetId === toAssetId && wire.toAssetId === fromAssetId)
  );

  if (alreadyExists) {
    return null;
  }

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

export async function saveDraftToLocalMock(
  draftCode: string,
  snapshot: PlanningHistorySnapshot
): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false;
  }

  rememberLocalDraftCode(draftCode);

  try {
    window.localStorage.setItem(
      getDraftStorageKey(draftCode),
      JSON.stringify(snapshot)
    );
    return true;
  } catch {
    return false;
  }
}

export async function promotePlanningDraftMock(
  _draftCode: string,
  items: PlannedGridItem[],
  _wires: PlanningWireConnection[]
): Promise<PlannedGridItem[]> {
  return items.map((item) => ({
    ...item,
    status: 'approved',
  }));
}


export async function promoteDraftWithFallback(code: string, items: PlannedGridItem[], wires: PlanningWireConnection[]) {
  if (!mockMode) throw new Error('Submit the network draft for review first.');
  return { approvedItems: await promotePlanningDraftMock(code, items, wires) };
}
