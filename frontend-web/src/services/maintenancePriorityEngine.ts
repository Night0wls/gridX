import type { ElectricalRule } from './electricalRuleService';
import { evaluateAssetRules, type ComplianceResult } from './electricalComplianceEngine';
import type { MaintenanceAsset } from './maintenanceService';

export type MaintenancePriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'NOT_ASSESSED';

export interface MaintenanceAssessment {
  assetId: string;
  checks: ComplianceResult[];
  capacity: ReturnType<typeof evaluateAssetRules>['capacity'];
  loadingStatus: 'OVERLOADED' | 'HIGH_LOAD' | 'NORMAL' | 'UNAVAILABLE';
  safetyFinding: string | null;
  priority: MaintenancePriority;
  reason: string;
  recommendation: string;
}

export const PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  NOT_ASSESSED: 'Not Assessed',
};

export const PRIORITY_COLORS: Record<MaintenancePriority, string> = {
  CRITICAL: '#DC2626',
  HIGH: '#EA580C',
  MEDIUM: '#CA8A04',
  LOW: '#168264',
  NOT_ASSESSED: '#64748B',
};

export const PRIORITY_ORDER: MaintenancePriority[] = [
  'CRITICAL',
  'HIGH',
  'MEDIUM',
  'LOW',
  'NOT_ASSESSED',
];

// Normalize backend property values
function normalize(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

// Assess an individual electrical asset
export function assessAsset(
  asset: MaintenanceAsset,
  rules: ElectricalRule[]
): MaintenanceAssessment {
  const properties = asset.properties;

  const type = normalize(asset.type);

  const status = normalize(asset.status);

  const condition = normalize(properties.condition ?? properties.physical_condition);

  const indicators = [status, condition];

  const { capacity, checks } = evaluateAssetRules(asset, rules);
  const headroom = checks.find(c => c.parameterKey === 'transformer_headroom_pct');
  const phase = checks.find(c => c.parameterKey === 'max_phase_unbalance_pct');
  const transformer = type === 'TRANSFORMER';
  const loading = capacity?.loading ?? null;
  // The backend classifies raw utilization before rounding its response.
  const overloaded =
    transformer && (properties.load_status === 'OVERLOADED' || (loading !== null && loading > 100));
  const safetyFinding = overloaded
    ? 'Transformer exceeds rated capacity (over 100% utilization).'
    : null;
  const loadingStatus = overloaded
    ? 'OVERLOADED'
    : loading === null || !headroom
      ? 'UNAVAILABLE'
      : headroom.status === 'VIOLATION'
        ? 'HIGH_LOAD'
        : headroom.status === 'COMPLIANT' || headroom.active === false
          ? 'NORMAL'
          : 'UNAVAILABLE';

  function result(
    priority: MaintenancePriority,
    reason: string,
    recommendation: string
  ): MaintenanceAssessment {
    if (safetyFinding && reason !== safetyFinding) reason += ' ' + safetyFinding;
    return {
      assetId: asset.id,
      checks,
      capacity,
      loadingStatus,
      safetyFinding,
      priority,
      reason,
      recommendation:
        phase?.status === 'VIOLATION'
          ? recommendation + ' Review the phase unbalance finding.'
          : recommendation,
    };
  }

  // -----------------------------------
  // 1. CRITICAL PRIORITY
  // -----------------------------------

  if (
    indicators.some(value => ['CRITICAL', 'CRITICAL_FAULT', 'FAILED', 'FAILURE'].includes(value))
  ) {
    return result(
      'CRITICAL',
      'Critical condition or failure reported.',
      'Escalate to the responsible engineer for urgent assessment.'
    );
  }

  // -----------------------------------
  // 2. HIGH PRIORITY
  // -----------------------------------

  if (
    indicators.some(value => ['DAMAGED', 'NEEDS_REPLACEMENT', 'OVERLOADED', 'POOR'].includes(value))
  ) {
    return result(
      'HIGH',
      status === 'NEEDS_REPLACEMENT'
        ? 'Pole replacement is required.'
        : 'Damage or overload condition reported.',
      'Prioritize engineering inspection and maintenance review.'
    );
  }

  if (safetyFinding) {
    return result(
      'HIGH',
      safetyFinding,
      'Request engineering review of transformer loading and capacity.'
    );
  }

  // -----------------------------------
  // 3. MEDIUM PRIORITY
  // -----------------------------------

  if (indicators.some(value => ['WARNING', 'FAIR', 'DEGRADED'].includes(value))) {
    return result(
      'MEDIUM',
      'Warning or degraded condition reported.',
      'Schedule an inspection to investigate the reported condition.'
    );
  }

  if (headroom?.status === 'VIOLATION') {
    return result(
      'MEDIUM',
      `Transformer loading is ${loading}%. ${headroom.reason} (${headroom.severity.replace(/_/g, ' ')})`,
      'Review demand trends and available transformer capacity.'
    );
  }

  // -----------------------------------
  // 4. LOW PRIORITY
  // -----------------------------------

  if (transformer && loadingStatus === 'UNAVAILABLE') {
    return result(
      'NOT_ASSESSED',
      'Loading or the configured headroom rule is unavailable.',
      'Verify transformer loading and the headroom rule.'
    );
  }

  // Electrical severity does not define a maintenance tier. Do not give a
  // routine recommendation for a phase violation awaiting engineering review.
  if (phase?.status === 'VIOLATION') {
    return result(
      'NOT_ASSESSED',
      'Phase unbalance requires review. ' + phase.reason,
      'Request engineering assessment.'
    );
  }

  // Explicit physical condition
  if (['GOOD', 'HEALTHY', 'NORMAL', 'EXCELLENT'].includes(condition)) {
    return result(
      'LOW',
      'Reported physical condition is satisfactory.',
      'Continue routine inspections and monitoring.'
    );
  }

  // Pole-specific condition assessment
  if (
    type === 'POLE' &&
    status === 'GOOD' &&
    ['', 'UNKNOWN', 'GOOD', 'HEALTHY', 'NORMAL', 'EXCELLENT'].includes(condition)
  ) {
    return result(
      'LOW',
      'The pole is reported in GOOD condition in the GIS dataset.',
      'Continue routine pole inspections and structural condition monitoring.'
    );
  }

  // Transformer-specific loading assessment
  if (
    type === 'TRANSFORMER' &&
    status === 'NORMAL' &&
    loading !== null &&
    loadingStatus === 'NORMAL' &&
    ['', 'UNKNOWN', 'GOOD', 'HEALTHY', 'NORMAL', 'EXCELLENT'].includes(condition)
  ) {
    return result(
      'LOW',
      `Transformer status is NORMAL and loading is ${loading}%.`,
      'Continue routine loading and temperature monitoring. Verify physical condition during inspection.'
    );
  }

  // -----------------------------------
  // 5. NOT ASSESSED
  // -----------------------------------

  switch (type) {
    case 'FEEDER':
      return result(
        'NOT_ASSESSED',
        status === 'FAULT_TRIPPED'
          ? 'Feeder fault trip reported. Physical condition requires verification.'
          : 'Feeder energization does not establish physical condition.',
        'Verify feeder operating history and inspection results.'
      );

    case 'CONDUCTOR':
      return result(
        'NOT_ASSESSED',
        'Conductor span information is available, but physical condition information is missing.',
        'Collect conductor inspection data and verify span compliance with configured electrical rules.'
      );

    case 'SWITCH':
      return result(
        'NOT_ASSESSED',
        'Switch operating state does not establish its physical condition.',
        'Collect switch inspection and operational test results.'
      );

    case 'METER':
      return result(
        'NOT_ASSESSED',
        'Meter energization and customer priority do not establish meter condition.',
        properties.is_critical === true
          ? 'Arrange condition verification with consideration for critical customer service continuity.'
          : 'Collect meter inspection and diagnostic information.'
      );

    case 'SUBSTATION':
      return result(
        'NOT_ASSESSED',
        'Substation energization does not establish equipment condition.',
        'Collect substation inspection and equipment condition information.'
      );

    case 'TRANSFORMER':
      if (status === 'WARNING_OVERLOAD') {
        return result(
          'NOT_ASSESSED',
          'Legacy equipment warning. Loading is assessed separately.',
          'Verify equipment condition with the responsible engineer.'
        );
      }
      return result(
        'NOT_ASSESSED',
        'Insufficient transformer loading or condition information.',
        'Collect updated loading measurements and inspection information.'
      );

    default:
      return result(
        'NOT_ASSESSED',
        'Insufficient physical condition or inspection information.',
        'Collect updated condition and inspection data.'
      );
  }
}

// Assess the complete asset inventory
export function assessAllAssets(
  assets: MaintenanceAsset[],
  rules: ElectricalRule[]
): MaintenanceAssessment[] {
  return assets.map(asset => assessAsset(asset, rules));
}

// Summarize maintenance priorities
export function summarizePriorities(
  assessments: MaintenanceAssessment[]
): Record<MaintenancePriority, number> {
  const summary: Record<MaintenancePriority, number> = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    NOT_ASSESSED: 0,
  };

  assessments.forEach(assessment => {
    summary[assessment.priority] += 1;
  });

  return summary;
}

// The dashboard and filtered reports use the same assessment pipeline.
export function createMaintenanceAssessment(assets: MaintenanceAsset[], rules: ElectricalRule[]) {
  const assessments = assessAllAssets(assets, rules);
  return {
    assessments,
    byId: new Map(assessments.map(item => [item.assetId, item])),
    priorities: summarizePriorities(assessments),
    complianceResults: assessments.flatMap(item => item.checks),
  };
}

export type AssessmentContext = ReturnType<typeof createMaintenanceAssessment>;
