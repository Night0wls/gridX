import type { ValidationRuleResult } from './planning';
import type { PlanningFeasibility } from './planningService';

export interface DraftValidationReport {
  rules: ValidationRuleResult[];
  counts: Record<ValidationRuleResult['status'], number>;
  isBlocked: boolean;
}

export function evaluateDraftValidation(
  feasibility: PlanningFeasibility | null
): DraftValidationReport {
  const rules: ValidationRuleResult[] = [];
  const counts = { passed: 0, warning: 0, blocked: 0 };
  if (!feasibility) return { rules, counts, isBlocked: false };

  const { max_span_meters, voltage_drop_pct, affected_transformers, violations } = feasibility;
  const known = new Set<string>();

  // Count each rule group once and retain all of its backend messages.
  function group(id: string, title: string, codes: string[], detail?: string) {
    codes.forEach(code => known.add(code));
    const matches = violations.filter(v => codes.includes(v.rule_code));
    if (!matches.length && detail === undefined) return;

    const status = matches.some(v => v.severity === 'BLOCK_ERROR')
      ? 'blocked' : matches.length ? 'warning' : 'passed';
    const messages = matches.map(v =>
      [v.rule_code, v.element_code, v.message].filter(Boolean).join(' · ')
    );
    rules.push({ id, title, status, detail: [detail, ...messages].filter(Boolean).join(' • ') });
    counts[status]++;
  }

  group('rule-span', 'Maximum span distance',
    ['R-MAX-SPAN-45M', 'max_span_distance_meters'],
    max_span_meters == null ? undefined : `Longest span ${max_span_meters.toFixed(1)} m`);
  group('rule-voltage', 'Voltage matching',
    ['R-VOLT-MATCH', 'allow_cross_voltage_step'],
    max_span_meters != null && !violations.some(v =>
      ['R-VOLT-MATCH', 'allow_cross_voltage_step'].includes(v.rule_code))
      ? 'No voltage mismatch reported.' : undefined);
  const capacityCodes = [
    'RULE-5-ADMD-OVERLOAD', 'R-TRANS-HEADROOM-80',
    'TRANSFORMER_OVERLOAD', 'TRANSFORMER_HEADROOM',
  ];
  group('rule-capacity', 'Transformer capacity', capacityCodes,
    affected_transformers.length ? `Transformers assessed · ${affected_transformers.length}` : undefined);
  group('rule-voltage-drop', 'LV voltage drop',
    ['R-MAX-VDROP-6PCT', 'max_voltage_drop_pct', 'LV_TRANSFORMER_SUPPLY'],
    voltage_drop_pct == null ? undefined : `Calculated drop ${voltage_drop_pct.toFixed(2)}%`);

  // A new or locally configured database rule must remain visible.
  for (const { rule_code } of violations) {
    if (!known.has(rule_code)) group('extra-' + rule_code, 'Additional check', [rule_code]);
  }
  return { rules, counts, isBlocked: feasibility.overall === 'BLOCKED' };
}
