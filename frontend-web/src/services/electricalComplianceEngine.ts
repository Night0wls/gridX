import type { MaintenanceAsset } from './maintenanceService';

import type { ElectricalRule } from './electricalRuleService';

export type ComplianceStatus = 'COMPLIANT' | 'VIOLATION' | 'NOT_EVALUATED';

export interface ComplianceResult {
  assetId: string;
  assetCode: string;
  assetType: string;
  parameterKey: string;
  active: boolean;
  ruleId: string;
  ruleName: string;
  measuredValue: number | null;
  valueSource: 'ESTIMATED' | 'RECORDED';
  threshold: number;
  unit: string;
  severity: string;
  status: ComplianceStatus;
  reason: string;
}

function readNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return null;
  }

  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

export function getTransformerLoading(asset: MaintenanceAsset): number | null {
  const properties = asset.properties;
  for (const value of [properties.utilization_pct, properties.loading_pct]) {
    const percentage = readNumber(value);
    if (percentage !== null && percentage >= 0) {
      return percentage;
    }
  }

  const rated = readNumber(properties.rated_kva);
  const load = readNumber(properties.dynamic_admd_load_kva);
  if (rated === null || rated <= 0 || load === null || load < 0) {
    return null;
  }

  return readNumber((load / rated) * 100);
}

function transformerMeasurements(asset: MaintenanceAsset) {
  function measurement(value: unknown) {
    const number = readNumber(value);
    return number !== null && number >= 0 ? number : null;
  }
  const rated = measurement(asset.properties.rated_kva);
  const demand = measurement(asset.properties.dynamic_admd_load_kva);
  const phase = measurement(asset.properties.phase_unbalance_pct);
  return {
    rated,
    demand,
    phase,
    headroom: rated !== null && rated > 0 && demand !== null ? rated - demand : null,
    loading: getTransformerLoading(asset),
  };
}

function evaluateRule(
  asset: MaintenanceAsset,
  rule: ElectricalRule,
  measuredValue: number | null,
  unit: string
): ComplianceResult {
  const valueSource: ComplianceResult['valueSource'] =
    rule.parameter_key === 'transformer_headroom_pct' &&
    asset.properties.load_source === 'ADMD_ESTIMATE'
      ? 'ESTIMATED'
      : 'RECORDED';

  const valueLabel = valueSource === 'ESTIMATED' ? 'Estimated ADMD loading' : 'Recorded value';

  const base = {
    assetId: asset.id,
    assetCode: asset.code,
    assetType: asset.type,
    parameterKey: rule.parameter_key,
    active: rule.is_active,
    ruleId: rule.id,
    ruleName: rule.rule_name,
    measuredValue: measuredValue !== null && measuredValue >= 0 ? measuredValue : null,
    valueSource,
    threshold: rule.threshold_value,
    unit,
    severity: rule.severity,
  };

  if (rule.is_active === false) {
    return {
      ...base,
      status: 'NOT_EVALUATED',
      reason: 'This electrical rule is disabled.',
    };
  }

  if (
    rule.is_active !== true ||
    !['BLOCK_ERROR', 'WARNING_NOTICE'].includes(rule.severity) ||
    measuredValue === null ||
    measuredValue < 0 ||
    !Number.isFinite(rule.threshold_value) ||
    rule.threshold_value < 0
  ) {
    return {
      ...base,
      status: 'NOT_EVALUATED',
      reason: 'Required assessment data or valid rule thresholds are unavailable.',
    };
  }

  // Rule 5 includes equality. Span and phase limits are inclusive maxima.
  const headroom = rule.parameter_key === 'transformer_headroom_pct';
  const violation = headroom
    ? measuredValue >= rule.threshold_value
    : measuredValue > rule.threshold_value;
  const limit = rule.threshold_value + unit;
  return {
    ...base,
    status: violation ? 'VIOLATION' : 'COMPLIANT',
    reason: violation
      ? `${valueLabel} ${measuredValue === rule.threshold_value ? 'reaches' : 'exceeds'} the configured threshold of ${limit}.`
      : `${valueLabel} is ${headroom ? 'below' : 'within'} the configured limit of ${limit}.`,
  };
}

export function evaluateAssetRules(asset: MaintenanceAsset, rules: ElectricalRule[]) {
  const checks: ComplianceResult[] = [];
  const type = asset.type.toUpperCase();
  const capacity = type === 'TRANSFORMER' ? transformerMeasurements(asset) : null;
  for (const rule of rules) {
    if (type === 'CONDUCTOR' && rule.parameter_key === 'max_span_distance_meters') {
      checks.push(evaluateRule(asset, rule, readNumber(asset.properties.length_meters), 'm'));
    }
    if (capacity && rule.parameter_key === 'transformer_headroom_pct') {
      checks.push(evaluateRule(asset, rule, capacity.loading, '%'));
    }
    if (capacity && rule.parameter_key === 'max_phase_unbalance_pct') {
      checks.push(evaluateRule(asset, rule, capacity.phase, '%'));
    }
  }
  return { capacity, checks };
}

export function evaluateElectricalCompliance(
  assets: MaintenanceAsset[],
  rules: ElectricalRule[]
): ComplianceResult[] {
  return assets.flatMap(asset => evaluateAssetRules(asset, rules).checks);
}

export function summarizeCompliance(results: ComplianceResult[]) {
  return {
    total: results.length,

    evaluated: results.filter(result => result.status !== 'NOT_EVALUATED').length,

    compliant: results.filter(result => result.status === 'COMPLIANT').length,

    violations: results.filter(result => result.status === 'VIOLATION').length,

    notEvaluated: results.filter(result => result.status === 'NOT_EVALUATED').length,
  };
}
