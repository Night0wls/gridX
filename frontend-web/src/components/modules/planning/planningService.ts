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
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
  baseCounts: PlanningLayerCounts;
}

export interface PlanningDraftRecord {
  draftCode: string;
  title?: string;
  updatedAt?: string;
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
}

const STORAGE_KEY_PREFIX = 'gridx_planning_draft_';
const DRAFT_INDEX_STORAGE_KEY = 'gridx_planning_drafts_index';
const DEFAULT_DRAFT_CODE = 'DRAFT-MRT-2026-01';
const API_BASE = '/api/v1/planning';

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

function createDraftLayerTopology(draftCode: string): {
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
} {
  const normalized = draftCode.trim().toUpperCase();
  const suffix = normalized.replace(/[^A-Z0-9]/g, '').slice(-4) || 'NEW';
  const offsetSeed =
    normalized.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 9;
  const xShift = (offsetSeed - 4) * 2.2;
  const yShift = ((offsetSeed % 5) - 2) * 2.0;

  const txId = `tx-${suffix.toLowerCase()}-${Date.now().toString(36)}`;
  const poleId = `pole-${suffix.toLowerCase()}-${(Date.now() + 1).toString(36)}`;
  const hcId = `hc-${suffix.toLowerCase()}-${(Date.now() + 2).toString(36)}`;

  const items: PlannedGridItem[] = [
    {
      id: txId,
      generatedAssetId: `TX-${suffix}-01`,
      draftCode: normalized,
      kind: 'transformer',
      label: `Step-Down Transformer (${normalized})`,
      sourceAssetId: 'FDR-MRT-01',
      targetAssetId: 'FDR-MRT-01',
      position: {
        xPercent: Math.max(12, Math.min(85, 46 + xShift)),
        yPercent: Math.max(15, Math.min(82, 45 + yShift)),
        lat: 6.7969 + yShift * 0.0002,
        lng: 79.9008 + xShift * 0.0002,
      },
      voltageSpec: '11kV',
      capacityKva: 250,
      status: 'draft',
      createdAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
    {
      id: poleId,
      generatedAssetId: `POLE-${suffix}-01`,
      draftCode: normalized,
      kind: 'pole',
      label: 'Concrete Distribution Pole',
      sourceAssetId: txId,
      targetAssetId: txId,
      position: {
        xPercent: Math.max(12, Math.min(85, 55 + xShift)),
        yPercent: Math.max(15, Math.min(82, 49 + yShift)),
        lat: 6.7964 + yShift * 0.0002,
        lng: 79.9016 + xShift * 0.0002,
      },
      voltageSpec: '400V_LV',
      capacityKva: 0,
      spanMeters: 36,
      status: 'draft',
      createdAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
    {
      id: hcId,
      generatedAssetId: `HC-${suffix}-01`,
      draftCode: normalized,
      kind: 'home_connection',
      label: 'Residential LV Service Drop',
      sourceAssetId: poleId,
      targetAssetId: poleId,
      position: {
        xPercent: Math.max(12, Math.min(85, 62 + xShift)),
        yPercent: Math.max(15, Math.min(82, 54 + yShift)),
        lat: 6.7957 + yShift * 0.0002,
        lng: 79.9022 + xShift * 0.0002,
      },
      voltageSpec: '400V_LV',
      capacityKva: 4.5,
      spanMeters: 22,
      status: 'draft',
      createdAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
  ];

  const wires: PlanningWireConnection[] = [
    {
      id: `wire-${suffix.toLowerCase()}-1`,
      draftCode: normalized,
      fromAssetId: txId,
      toAssetId: poleId,
      kind: 'lv_line',
      status: 'draft',
    },
    {
      id: `wire-${suffix.toLowerCase()}-2`,
      draftCode: normalized,
      fromAssetId: poleId,
      toAssetId: hcId,
      kind: 'service_drop',
      status: 'draft',
    },
  ];

  return { items, wires };
}

export function getSeedPlanningDraft(draftCode: string): InitialPlanningDraftData {
  const normalized = draftCode.trim().toUpperCase() || DEFAULT_DRAFT_CODE;

  const items: PlannedGridItem[] =
    normalized === DEFAULT_DRAFT_CODE
      ? [
          {
            id: 'seed-tx-1',
            generatedAssetId: 'TX-MRT-042',
            draftCode: normalized,
            kind: 'transformer',
            label: 'Step-Down Transformer',
            sourceAssetId: 'FDR-MRT-01',
            targetAssetId: 'FDR-MRT-01',
            position: { xPercent: 45, yPercent: 44, lat: 6.7969, lng: 79.9008 },
            voltageSpec: '11kV',
            capacityKva: 250,
            status: 'draft',
            createdAt: '08:15',
          },
          {
            id: 'seed-pole-1',
            generatedAssetId: 'POLE-MRT-001',
            draftCode: normalized,
            kind: 'pole',
            label: 'Concrete Distribution Pole',
            sourceAssetId: 'TX-MRT-042',
            targetAssetId: 'TX-MRT-042',
            position: { xPercent: 54, yPercent: 48, lat: 6.7964, lng: 79.9016 },
            voltageSpec: '400V_LV',
            capacityKva: 0,
            spanMeters: 38,
            status: 'draft',
            createdAt: '08:18',
          },
          {
            id: 'seed-sw-1',
            generatedAssetId: 'SW-MRT-009',
            draftCode: normalized,
            kind: 'switch',
            label: 'Sectionalizer Switch',
            sourceAssetId: 'POLE-MRT-001',
            targetAssetId: 'POLE-MRT-001',
            position: { xPercent: 49, yPercent: 53, lat: 6.7959, lng: 79.9012 },
            voltageSpec: '400V_LV',
            capacityKva: 0,
            status: 'draft',
            createdAt: '08:20',
          },
          {
            id: 'seed-home-1',
            generatedAssetId: 'HC-MRT-001',
            draftCode: normalized,
            kind: 'home_connection',
            label: 'Residential LV Service Drop',
            sourceAssetId: 'POLE-MRT-001',
            targetAssetId: 'POLE-MRT-001',
            position: { xPercent: 61, yPercent: 55, lat: 6.7956, lng: 79.9023 },
            endPosition: { xPercent: 54, yPercent: 48, lat: 6.7964, lng: 79.9016 },
            voltageSpec: '400V_LV',
            capacityKva: 4.5,
            spanMeters: 24,
            status: 'draft',
            createdAt: '08:24',
          },
        ]
      : createDraftLayerTopology(normalized).items;

  const wires: PlanningWireConnection[] =
    normalized === DEFAULT_DRAFT_CODE
      ? [
          {
            id: 'seed-wire-1',
            draftCode: normalized,
            fromAssetId: 'seed-tx-1',
            toAssetId: 'seed-pole-1',
            kind: 'lv_line',
            status: 'draft',
          },
          {
            id: 'seed-wire-2',
            draftCode: normalized,
            fromAssetId: 'seed-pole-1',
            toAssetId: 'seed-sw-1',
            kind: 'lv_line',
            status: 'draft',
          },
          {
            id: 'seed-wire-3',
            draftCode: normalized,
            fromAssetId: 'seed-pole-1',
            toAssetId: 'seed-home-1',
            kind: 'service_drop',
            status: 'draft',
          },
        ]
      : createDraftLayerTopology(normalized).wires;

  const baseCounts: PlanningLayerCounts = {
    transformers: 329,
    poles: 3742,
    meters: 8421,
    switches: 354,
  };

  return { items, wires, baseCounts };
}

export async function loadInitialPlanningDraft(
  draftCode: string
): Promise<InitialPlanningDraftData> {
  const normalizedCode = draftCode.trim().toUpperCase() || DEFAULT_DRAFT_CODE;
  const seed = getSeedPlanningDraft(normalizedCode);
  rememberLocalDraftCode(normalizedCode);

  try {
    const res = await fetch(
      `${API_BASE}/drafts/${encodeURIComponent(normalizedCode)}`,
      {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      }
    );

    if (res.ok) {
      const payload = (await res.json()) as Partial<PlanningDraftRecord> & {
        baseCounts?: PlanningLayerCounts;
      };
      const items = Array.isArray(payload.items) ? payload.items : seed.items;
      const wires = Array.isArray(payload.wires) ? payload.wires : seed.wires;
      const baseCounts = payload.baseCounts ?? seed.baseCounts;

      await saveDraftToLocalMock(normalizedCode, { items, wires });
      return { items, wires, baseCounts };
    }
  } catch {
    // Fall back to localStorage / seed when backend is unreachable
  }

  if (typeof window === 'undefined') {
    return seed;
  }

  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(normalizedCode));
    if (!raw) {
      return seed;
    }

    const parsed = JSON.parse(raw) as Partial<PlanningHistorySnapshot>;
    return {
      items: Array.isArray(parsed.items) ? parsed.items : seed.items,
      wires: Array.isArray(parsed.wires) ? parsed.wires : seed.wires,
      baseCounts: seed.baseCounts,
    };
  } catch {
    return seed;
  }
}

export async function listDraftsWithFallback(
  currentDraftCode: string
): Promise<PlanningDraftRecord[]> {
  const normalizedCurrent =
    currentDraftCode.trim().toUpperCase() || DEFAULT_DRAFT_CODE;
  rememberLocalDraftCode(normalizedCurrent);

  try {
    const res = await fetch(`${API_BASE}/drafts`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });

    if (res.ok) {
      const data = await res.json();
      const list: PlanningDraftRecord[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.drafts)
          ? data.drafts
          : [];

      if (list.length > 0) {
        list.forEach((d) => rememberLocalDraftCode(d.draftCode));
        return list;
      }
    }
  } catch {
    // Fall back to localStorage index
  }

  const codes = Array.from(
    new Set([normalizedCurrent, DEFAULT_DRAFT_CODE, ...readLocalDraftCodes()])
  );

  return codes.map((code) => {
    if (typeof window === 'undefined') {
      return { draftCode: code, items: [], wires: [] };
    }
    try {
      const raw = window.localStorage.getItem(getDraftStorageKey(code));
      const parsed = raw
        ? (JSON.parse(raw) as Partial<PlanningHistorySnapshot>)
        : null;
      return {
        draftCode: code,
        items: Array.isArray(parsed?.items) ? parsed.items : [],
        wires: Array.isArray(parsed?.wires) ? parsed.wires : [],
      };
    } catch {
      return { draftCode: code, items: [], wires: [] };
    }
  });
}

export async function createDraftWithFallback(
  draftCode: string,
  title?: string
): Promise<PlanningDraftRecord> {
  const normalizedCode = draftCode.trim().toUpperCase();
  rememberLocalDraftCode(normalizedCode);

  const starter = createDraftLayerTopology(normalizedCode);
  await saveDraftToLocalMock(normalizedCode, starter);

  try {
    const res = await fetch(`${API_BASE}/drafts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        draftCode: normalizedCode,
        title,
        items: starter.items,
        wires: starter.wires,
      }),
    });

    if (res.ok) {
      const created = (await res.json()) as Partial<PlanningDraftRecord>;
      const resolvedItems =
        Array.isArray(created.items) && created.items.length > 0
          ? created.items
          : starter.items;
      const resolvedWires =
        Array.isArray(created.wires) && created.wires.length > 0
          ? created.wires
          : starter.wires;
      const resolvedCode = (created.draftCode ?? normalizedCode).toUpperCase();

      await saveDraftToLocalMock(resolvedCode, {
        items: resolvedItems,
        wires: resolvedWires,
      });

      return {
        draftCode: resolvedCode,
        title: created.title ?? title ?? `Draft Layer ${resolvedCode}`,
        updatedAt: created.updatedAt ?? new Date().toISOString(),
        items: resolvedItems,
        wires: resolvedWires,
      };
    }
  } catch {
    // Keep local draft record on offline/API error
  }

  return {
    draftCode: normalizedCode,
    title: title ?? `Draft Layer ${normalizedCode}`,
    updatedAt: new Date().toISOString(),
    items: starter.items,
    wires: starter.wires,
  };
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

export async function saveDraftWithFallback(
  draftCode: string,
  snapshot: PlanningHistorySnapshot
): Promise<{ saved: boolean; usedFallback: boolean }> {
  const normalizedCode = draftCode.trim().toUpperCase();
  const savedLocally = await saveDraftToLocalMock(normalizedCode, snapshot);

  try {
    const res = await fetch(
      `${API_BASE}/drafts/${encodeURIComponent(normalizedCode)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshot),
      }
    );

    if (!res.ok) {
      return { saved: savedLocally, usedFallback: true };
    }

    return { saved: true, usedFallback: false };
  } catch {
    return { saved: savedLocally, usedFallback: true };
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

export async function promoteDraftWithFallback(
  draftCode: string,
  items: PlannedGridItem[],
  wires: PlanningWireConnection[]
): Promise<{ approvedItems: PlannedGridItem[]; usedFallback: boolean }> {
  const normalizedCode = draftCode.trim().toUpperCase();

  try {
    const res = await fetch(
      `${API_BASE}/drafts/${encodeURIComponent(normalizedCode)}/promote`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, wires }),
      }
    );

    if (res.ok) {
      const data = await res.json();
      const approved = Array.isArray(data)
        ? data
        : Array.isArray(data?.approvedItems)
          ? data.approvedItems
          : items.map((item) => ({ ...item, status: 'approved' as const }));

      await saveDraftToLocalMock(normalizedCode, { items: approved, wires });
      return { approvedItems: approved, usedFallback: false };
    }
  } catch {
    // Fall back to local mock promotion when API is unavailable
  }

  const fallbackApproved = await promotePlanningDraftMock(
    normalizedCode,
    items,
    wires
  );
  await saveDraftToLocalMock(normalizedCode, {
    items: fallbackApproved,
    wires,
  });
  return { approvedItems: fallbackApproved, usedFallback: true };
}