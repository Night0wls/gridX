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

const STORAGE_KEY_PREFIX = 'gridx_planning_draft_';

function getDraftStorageKey(draftCode: string): string {
  return `${STORAGE_KEY_PREFIX}${draftCode.trim().toUpperCase()}`;
}

function generateAssetCode(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

export function getSeedPlanningDraft(draftCode: string): InitialPlanningDraftData {
  const items: PlannedGridItem[] = [
    {
      id: 'seed-tx-1',
      generatedAssetId: 'TX-MRT-042',
      draftCode,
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
      draftCode,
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
      draftCode,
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
      draftCode,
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
  ];

  const wires: PlanningWireConnection[] = [
    {
      id: 'seed-wire-1',
      draftCode,
      fromAssetId: 'seed-tx-1',
      toAssetId: 'seed-pole-1',
      kind: 'lv_line',
      status: 'draft',
    },
    {
      id: 'seed-wire-2',
      draftCode,
      fromAssetId: 'seed-pole-1',
      toAssetId: 'seed-sw-1',
      kind: 'lv_line',
      status: 'draft',
    },
    {
      id: 'seed-wire-3',
      draftCode,
      fromAssetId: 'seed-pole-1',
      toAssetId: 'seed-home-1',
      kind: 'service_drop',
      status: 'draft',
    },
  ];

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
  const seed = getSeedPlanningDraft(draftCode);

  if (typeof window === 'undefined') {
    return seed;
  }

  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(draftCode));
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
  // Replace this mock return with a backend POST call when API endpoints are ready.
  return items.map((item) => ({
    ...item,
    status: 'approved',
  }));
}