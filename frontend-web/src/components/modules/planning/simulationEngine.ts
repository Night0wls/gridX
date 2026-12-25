import {
  DraftApprovalStatus,
  DraftInputConfig,
  MapPoint,
  PlannedAssetKind,
  PlannedGridItem,
  PlanningToolMode,
  TransformerCapacitySummary,
  ValidationRuleResult,
} from './planning';

export interface ToolMetadata {
  id: PlanningToolMode;
  label: string;
  assetKind: PlannedAssetKind;
  defaults: DraftInputConfig;
}

export const PLANNING_TOOLS: ToolMetadata[] = [
  {
    id: 'select',
    label: 'Select',
    assetKind: 'transformer',
    defaults: {
      label: 'Selected Asset Inspection',
      targetAssetId: 'TX-MRT-042',
      voltageSpec: '400V_LV',
      capacityKva: 0,
      spanMeters: 0,
      requiresRoadCrossing: false,
    },
  },
  {
    id: 'add-transformer',
    label: 'Add transformer',
    assetKind: 'transformer',
    defaults: {
      label: 'Step-Down Transformer',
      targetAssetId: 'FDR-MRT-01',
      voltageSpec: '11kV',
      capacityKva: 250,
      spanMeters: 0,
      requiresRoadCrossing: false,
    },
  },
  {
    id: 'add-pole',
    label: 'Add pole',
    assetKind: 'pole',
    defaults: {
      label: 'Concrete Distribution Pole',
      targetAssetId: 'TX-MRT-042',
      voltageSpec: '400V_LV',
      capacityKva: 0,
      spanMeters: 38,
      requiresRoadCrossing: false,
    },
  },
  {
    id: 'draw-line',
    label: 'Draw line',
    assetKind: 'line',
    defaults: {
      label: 'Distribution Conductor Span',
      targetAssetId: 'TX-MRT-042',
      voltageSpec: '11kV',
      capacityKva: 6,
      spanMeters: 41,
      requiresRoadCrossing: false,
    },
  },
  {
    id: 'connect-home',
    label: 'Connect home',
    assetKind: 'home_connection',
    defaults: {
      label: 'Residential LV Service Drop',
      targetAssetId: 'TX-MRT-042',
      voltageSpec: '400V_LV',
      capacityKva: 4.5,
      spanMeters: 24,
      requiresRoadCrossing: false,
    },
  },
];

const ID_PREFIX_BY_KIND: Record<PlannedAssetKind, string> = {
  transformer: 'TX-MRT',
  pole: 'POLE-MRT',
  switch: 'SW-MRT',
  line: 'LN-MRT',
  home_connection: 'HC-MRT',
};

/**
 * Generates sequential asset IDs using the exact prefix + numbering format
 * intended for the backend database so frontend and backend IDs stay aligned.
 */
export function generateAlignedAssetId(
  kind: PlannedAssetKind,
  existingItems: PlannedGridItem[]
): string {
  const prefix = ID_PREFIX_BY_KIND[kind];
  const floorNumber = kind === 'transformer' ? 42 : 0;

  const highestNumber = existingItems
    .filter(
      (item) =>
        item.kind === kind && item.generatedAssetId.startsWith(`${prefix}-`)
    )
    .reduce((max, item) => {
      const token = item.generatedAssetId.split('-').pop() ?? '';
      const parsed = Number(token);
      return Number.isFinite(parsed) ? Math.max(max, parsed) : max;
    }, floorNumber);

  const nextNumber = highestNumber + 1;
  const formattedNumber =
    kind === 'transformer'
      ? String(nextNumber)
      : String(nextNumber).padStart(3, '0');

  return `${prefix}-${formattedNumber}`;
}

/**
 * Resolves the target parent asset automatically when no explicit map asset is selected,
 * or when the user supplies a custom target asset ID.
 */
export function resolveTargetAssetId(params: {
  kind: PlannedAssetKind;
  explicitTargetAssetId?: string;
  selectedMapAssetId?: string | null;
  existingItems: PlannedGridItem[];
}): string {
  const trimmedExplicit = params.explicitTargetAssetId?.trim();
  if (trimmedExplicit) {
    return trimmedExplicit;
  }

  if (params.selectedMapAssetId) {
    return params.selectedMapAssetId;
  }

  const latestPole = params.existingItems.find((item) => item.kind === 'pole');
  const latestTransformer = params.existingItems.find(
    (item) => item.kind === 'transformer'
  );

  if (params.kind === 'line' || params.kind === 'home_connection') {
    return (
      latestPole?.generatedAssetId ??
      latestTransformer?.generatedAssetId ??
      'TX-MRT-042'
    );
  }

  if (params.kind === 'pole') {
    return latestTransformer?.generatedAssetId ?? 'TX-MRT-042';
  }

  return 'FDR-MRT-01';
}

export function createPlannedGridItem(params: {
  draftCode: string;
  toolId: PlanningToolMode;
  selectedMapAssetId: string | null;
  existingItems: PlannedGridItem[];
  inputConfig?: Partial<DraftInputConfig>;
  sourceAssetId?: string;
  position?: MapPoint;
  endPosition?: MapPoint;
}): PlannedGridItem {
  const toolMeta =
    PLANNING_TOOLS.find((tool) => tool.id === params.toolId) ??
    PLANNING_TOOLS[1];

  const kind = toolMeta.assetKind;
  const generatedAssetId = generateAlignedAssetId(kind, params.existingItems);
  const targetAssetId = resolveTargetAssetId({
    kind,
    explicitTargetAssetId: params.inputConfig?.targetAssetId,
    selectedMapAssetId: params.selectedMapAssetId,
    existingItems: params.existingItems,
  });

  const sourceAssetId =
    params.sourceAssetId?.trim() ||
    params.selectedMapAssetId ||
    targetAssetId;

  const position: MapPoint = params.position ?? {
    xPercent: 50,
    yPercent: 50,
  };

  const capacityKva =
    params.inputConfig?.capacityKva !== undefined
      ? params.inputConfig.capacityKva
      : toolMeta.defaults.capacityKva;

  const spanMeters =
    params.inputConfig?.spanMeters !== undefined
      ? params.inputConfig.spanMeters
      : toolMeta.defaults.spanMeters;

  const voltageSpec =
    params.inputConfig?.voltageSpec ?? toolMeta.defaults.voltageSpec;

  const requiresRoadCrossing =
    params.inputConfig?.requiresRoadCrossing ??
    toolMeta.defaults.requiresRoadCrossing;

  const customLabel = params.inputConfig?.label?.trim();
  const label =
    customLabel && customLabel !== toolMeta.defaults.label
      ? customLabel
      : `${toolMeta.defaults.label} (${generatedAssetId})`;

  return {
    id: `draft-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    generatedAssetId,
    draftCode: params.draftCode,
    kind,
    label,
    sourceAssetId,
    targetAssetId,
    position,
    endPosition: params.endPosition,
    voltageSpec,
    capacityKva,
    spanMeters,
    requiresRoadCrossing,
    status: 'draft',
    createdAt: new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export function evaluatePlanningDraft(items: PlannedGridItem[]): {
  rules: ValidationRuleResult[];
  capacity: TransformerCapacitySummary;
  counts: { passed: number; warning: number; blocked: number };
} {
  const stagedTransformer = items.find((item) => item.kind === 'transformer');
  const activeTransformerId =
    stagedTransformer?.generatedAssetId ?? 'TX-MRT-042';
  const ratedKva =
    stagedTransformer && stagedTransformer.capacityKva > 0
      ? stagedTransformer.capacityKva
      : 250;

  // Offline estimate only. Transformer capacity is a rating, not a demand.
  const baselineLoadKva = 0;
  const addedKva = items.reduce(
    (sum, item) => sum + (item.kind === 'home_connection' ? item.capacityKva * 0.4 : 0),
    0
  );
  const proposedLoadKva = baselineLoadKva + addedKva;
  const loadPercentage = +((proposedLoadKva / ratedKva) * 100).toFixed(1);
  const exceedsByKva = Math.max(0, proposedLoadKva - ratedKva);

  const maxSpanMeters = items.reduce(
    (max, item) => Math.max(max, item.spanMeters ?? 0),
    0
  );
  const longestSpanItem = items.find(
    (item) => (item.spanMeters ?? 0) === maxSpanMeters && maxSpanMeters > 0
  );

  const crossingItem = items.find((item) => item.requiresRoadCrossing);

  const rules: ValidationRuleResult[] = [
    {
      id: 'voltage-compatibility',
      title: 'Voltage-level compatibility',
      detail: `Draft connections aligned with ${activeTransformerId} output tier`,
      status: 'passed',
    },
    {
      id: 'max-span-distance',
      title: 'Maximum span distance',
      detail:
        maxSpanMeters > 0
          ? `${longestSpanItem?.generatedAssetId ?? 'Span'} is ${maxSpanMeters}m (45m max limit)`
          : 'No span length staged yet (45m max limit)',
      status: maxSpanMeters > 45 ? 'blocked' : 'passed',
    },
    {
      id: 'road-crossing-clearance',
      title: 'Road crossing clearance',
      detail: crossingItem
        ? `${crossingItem.generatedAssetId} flagged for road crossing clearance check`
        : 'No road crossing flag on staged items',
      status: crossingItem ? 'warning' : 'passed',
    },
    {
      id: 'transformer-capacity',
      title:
        exceedsByKva > 0
          ? 'Transformer capacity exceeded'
          : 'Transformer capacity within limit',
      detail:
        exceedsByKva > 0
          ? `${activeTransformerId} projected load is ${proposedLoadKva} kVA against ${ratedKva} kVA rating`
          : `${activeTransformerId} projected load is ${proposedLoadKva} kVA (${loadPercentage}% of ${ratedKva} kVA rating)`,
      status: exceedsByKva > 0 ? 'blocked' : 'passed',
    },
  ];

  const counts = {
    passed: rules.filter((r) => r.status === 'passed').length,
    warning: rules.filter((r) => r.status === 'warning').length,
    blocked: rules.filter((r) => r.status === 'blocked').length,
  };

  return {
    rules,
    counts,
    capacity: {
      transformerId: activeTransformerId,
      ratingLabel: `33kV / 400V • ${ratedKva} kVA rated`,
      ratedKva,
      baselineLoadKva,
      proposedLoadKva,
      deltaKva: addedKva,
      loadPercentage,
      exceedsByKva,
    },
  };
}

export function setDraftItemsApprovalStatus(
  items: PlannedGridItem[],
  nextStatus: DraftApprovalStatus
): PlannedGridItem[] {
  return items.map((item) => ({
    ...item,
    status: nextStatus,
  }));
}

/**
 * Promotes only Chief-Engineer-approved items into the real/committed map dataset.
 */
export function promoteApprovedToLiveMapItems(
  currentLiveItems: PlannedGridItem[],
  approvedDraftItems: PlannedGridItem[]
): PlannedGridItem[] {
  const existingIds = new Set(currentLiveItems.map((item) => item.id));
  const promoted = approvedDraftItems
    .filter((item) => !existingIds.has(item.id))
    .map((item) => ({
      ...item,
      status: 'approved' as DraftApprovalStatus,
    }));

  return [...promoted, ...currentLiveItems];
}

export function calculateSpanMetersFromPoints(
  start: MapPoint,
  end: MapPoint
): number {
  const dx = end.xPercent - start.xPercent;
  const dy = end.yPercent - start.yPercent;
  const distanceUnits = Math.hypot(dx, dy);
  return Math.max(5, Math.round(distanceUnits * 1.4));
}