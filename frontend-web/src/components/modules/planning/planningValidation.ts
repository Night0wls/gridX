import {
  TransformerCapacitySummary,
  ValidationRuleResult,
} from './planning';
import type { PlanningFeasibility } from './planningService';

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

function ruleStatus(
  feasibility: PlanningFeasibility,
  codes: string[]
): ValidationRuleResult['status'] {
  const matching = feasibility.violations.filter((item) =>
    codes.includes(item.rule_code)
  );
  if (matching.some((item) => item.severity === 'BLOCK_ERROR')) return 'blocked';
  if (matching.some((item) => item.severity === 'WARNING_NOTICE')) return 'warning';
  return 'passed';
}

export function evaluateDraftValidation(
  feasibility: PlanningFeasibility | null
): DraftValidationReport {
  const rules: ValidationRuleResult[] = feasibility
    ? [
        {
          id: 'rule-span',
          title: 'Maximum span distance',
          detail:
            feasibility.violations.find((item) =>
              ['R-MAX-SPAN-45M', 'max_span_distance_meters'].includes(
                item.rule_code
              )
            )?.message ??
            (feasibility.max_span_meters == null
              ? 'No new conductor span needs to be checked.'
              : `Maximum proposed span is ${feasibility.max_span_meters.toFixed(1)} m.`),
          status: ruleStatus(feasibility, [
            'R-MAX-SPAN-45M',
            'max_span_distance_meters',
          ]),
        },
        {
          id: 'rule-voltage',
          title: 'Voltage matching',
          detail:
            feasibility.violations.find((item) =>
              ['R-VOLT-MATCH', 'allow_cross_voltage_step'].includes(
                item.rule_code
              )
            )?.message ?? 'Connected conductor voltage levels are compatible.',
          status: ruleStatus(feasibility, [
            'R-VOLT-MATCH',
            'allow_cross_voltage_step',
          ]),
        },
        {
          id: 'rule-capacity',
          title: 'Transformer capacity',
          detail:
            feasibility.violations.find((item) =>
              ['TRANSFORMER_OVERLOAD', 'TRANSFORMER_HEADROOM'].includes(
                item.rule_code
              )
            )?.message ??
            (feasibility.affected_transformers.length
              ? 'Affected transformer loading is within the configured limits.'
              : 'No affected transformer was found for this draft.'),
          status: ruleStatus(feasibility, [
            'TRANSFORMER_OVERLOAD',
            'TRANSFORMER_HEADROOM',
          ]),
        },
        {
          id: 'rule-voltage-drop',
          title: 'LV voltage drop',
          detail:
            feasibility.violations.find((item) =>
              [
                'R-MAX-VDROP-6PCT',
                'max_voltage_drop_pct',
                'LV_TRANSFORMER_SUPPLY',
              ].includes(item.rule_code)
            )?.message ??
            (feasibility.voltage_drop_pct == null
              ? 'No 400V LV voltage-drop calculation is applicable.'
              : `Calculated voltage drop is ${feasibility.voltage_drop_pct.toFixed(1)}%.`),
          status: ruleStatus(feasibility, [
            'R-MAX-VDROP-6PCT',
            'max_voltage_drop_pct',
            'LV_TRANSFORMER_SUPPLY',
          ]),
        },
      ]
    : [
        {
          id: 'rule-span',
          title: 'Maximum span distance',
          detail: 'Waiting for backend feasibility results.',
          status: 'warning',
        },
        {
          id: 'rule-voltage',
          title: 'Voltage matching',
          detail: 'Waiting for backend feasibility results.',
          status: 'warning',
        },
        {
          id: 'rule-capacity',
          title: 'Transformer capacity',
          detail: 'Waiting for backend feasibility results.',
          status: 'warning',
        },
        {
          id: 'rule-voltage-drop',
          title: 'LV voltage drop',
          detail: 'Waiting for backend feasibility results.',
          status: 'warning',
        },
      ];

  const transformer = feasibility?.affected_transformers[0];
  const ratedKva = transformer?.rated_kva ?? 0;
  const proposedLoadKva = transformer?.dynamic_admd_load_kva ?? 0;
  const deltaKva = feasibility?.admd_added_load_kva ?? 0;
  const baselineLoadKva = Math.max(0, proposedLoadKva - deltaKva);
  const exceedsByKva = Math.max(0, proposedLoadKva - ratedKva);

  const capacity: TransformerCapacitySummary = {
    transformerId: transformer?.code ?? 'Awaiting backend data',
    ratingLabel: transformer
      ? `${ratedKva.toFixed(1)} kVA rated`
      : 'No capacity result available',
    ratedKva,
    baselineLoadKva,
    proposedLoadKva,
    deltaKva,
    loadPercentage: transformer?.utilization_pct ?? 0,
    exceedsByKva,
  };

  const counts = rules.reduce(
    (acc, rule) => {
      acc[rule.status] += 1;
      return acc;
    },
    { passed: 0, warning: 0, blocked: 0 }
  );

  return {
    rules,
    capacity,
    counts,
    isBlocked: feasibility?.overall === 'BLOCKED',
  };
}
