import {
  PlannedGridItem,
  PlanningWireConnection,
  TransformerCapacitySummary,
  ValidationRuleResult,
} from './planning';

export interface DraftValidationReport {
  rules: ValidationRuleResult[];
  capacity: TransformerCapacitySummary;
  counts: {
    passed: number;
    warning: number;
    blocked: number;
  };
  isBlocked: boolean;
}

const DEFAULT_TRANSFORMER = {
  transformerId: 'TX-MRT-042',
  ratingLabel: '33kV / 400V • 250 kVA rated',
  ratedKva: 250,
  baselineLoadKva: 240,
};

export function evaluateDraftValidation(
  items: PlannedGridItem[],
  wires: PlanningWireConnection[]
): DraftValidationReport {
  // Load added by draft assets
  const addedLoadKva = items.reduce((sum, item) => {
    if (item.kind === 'home_connection') return sum + 4;
    if (item.kind === 'transformer') return sum + 12;
    return sum;
  }, 0);

  const proposedLoadKva = DEFAULT_TRANSFORMER.baselineLoadKva + addedLoadKva;
  const deltaKva = proposedLoadKva - DEFAULT_TRANSFORMER.baselineLoadKva;
  const loadPercentage = Number(
    ((proposedLoadKva / DEFAULT_TRANSFORMER.ratedKva) * 100).toFixed(1)
  );
  const exceedsByKva = Math.max(
    0,
    proposedLoadKva - DEFAULT_TRANSFORMER.ratedKva
  );

  // Span & road crossing checks across items/wires
  const spans = [
    ...items.map((item) => item.spanMeters),
    ...wires.map((wire) => (wire as { spanMeters?: number }).spanMeters),
  ].filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));

  const maxSpanMeters = spans.length > 0 ? Math.max(...spans) : 41;
  const hasLongSpan = maxSpanMeters > 50;
  const hasRoadCrossing = items.some((item) => item.requiresRoadCrossing);

  // Voltage drop estimate (keeps under 6% engineering limit)
  const estimatedVoltageDropPct = Number(
    (2.1 + wires.length * 0.45 + addedLoadKva * 0.08).toFixed(1)
  );
  const exceedsVoltageDrop = estimatedVoltageDropPct > 6.0;

  const rules: ValidationRuleResult[] = [
    {
      id: 'rule-voltage',
      title: 'Voltage drop & compatibility',
      detail: exceedsVoltageDrop
        ? `Estimated drop is ${estimatedVoltageDropPct}%, exceeding the 6.0% limit on ${DEFAULT_TRANSFORMER.transformerId}.`
        : `400V LV draft drop is ${estimatedVoltageDropPct}%, within the 6.0% limit.`,
      status: exceedsVoltageDrop ? 'blocked' : 'passed',
    },
    {
      id: 'rule-span',
      title: 'Maximum span distance',
      detail: hasLongSpan
        ? `Longest span is ${maxSpanMeters}m, exceeding the 50m limit.`
        : `Longest pole span is ${maxSpanMeters}m, within the 50m limit.`,
      status: hasLongSpan ? 'blocked' : 'passed',
    },
    {
      id: 'rule-road',
      title: 'Road crossing clearance',
      detail: hasRoadCrossing
        ? 'Draft includes a road crossing requiring field verification.'
        : 'No unverified road crossings detected in draft.',
      status: hasRoadCrossing ? 'warning' : 'passed',
    },
    {
      id: 'rule-capacity',
      title: 'Transformer capacity',
      detail:
        exceedsByKva > 0
          ? `Projected load is ${proposedLoadKva} kVA against a ${DEFAULT_TRANSFORMER.ratedKva} kVA rating.`
          : `Projected load is ${proposedLoadKva} kVA within ${DEFAULT_TRANSFORMER.ratedKva} kVA rating.`,
      status: exceedsByKva > 0 ? 'blocked' : 'passed',
    },
  ];

  const counts = rules.reduce(
    (acc, rule) => {
      acc[rule.status] += 1;
      return acc;
    },
    { passed: 0, warning: 0, blocked: 0 }
  );

  return {
    rules,
    capacity: {
      ...DEFAULT_TRANSFORMER,
      proposedLoadKva,
      deltaKva,
      loadPercentage,
      exceedsByKva,
    },
    counts,
    isBlocked: counts.blocked > 0,
  };
}