import type {
  MaintenanceAsset,
} from './maintenanceService';

export type MaintenancePriority =
  | 'CRITICAL'
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | 'NOT_ASSESSED';

export interface MaintenanceAssessment {
  assetId: string;
  priority: MaintenancePriority;
  reason: string;
  recommendation: string;
}

export const PRIORITY_LABELS: Record<
  MaintenancePriority,
  string
> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  NOT_ASSESSED: 'Not Assessed',
};

export const PRIORITY_COLORS: Record<
  MaintenancePriority,
  string
> = {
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

// Prototype transformer loading threshold.
// Requires engineering validation.
const TRANSFORMER_WARNING_LOADING = 80;

// Normalize backend property values
function normalize(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

// Safely read numeric properties
function readNumber(value: unknown): number | null {

  if (
    typeof value !== 'number' &&
    typeof value !== 'string'
  ) {
    return null;
  }

  if (
    typeof value === 'string' &&
    value.trim() === ''
  ) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? number
    : null;
}

// Assess an individual electrical asset
export function assessAsset(
  asset: MaintenanceAsset
): MaintenanceAssessment {

  const properties = asset.properties;

  const type = normalize(asset.type);

  const status = normalize(asset.status);

  const condition = normalize(
    properties.condition ??
    properties.physical_condition
  );

  const indicators = [status, condition];

  function result(
    priority: MaintenancePriority,
    reason: string,
    recommendation: string
  ): MaintenanceAssessment {
    return {
      assetId: asset.id,
      priority,
      reason,
      recommendation,
    };
  }

  // Read transformer loading information
  const ratedCapacity = readNumber(
    properties.rated_kva
  );

  const currentLoad = readNumber(
    properties.current_load_kva
  );

  const reportedLoading = readNumber(
    properties.loading_pct
  );

  let loading: number | null = null;

  if (
    ratedCapacity !== null &&
    ratedCapacity > 0 &&
    currentLoad !== null &&
    currentLoad >= 0
  ) {
    loading =
      (currentLoad / ratedCapacity) * 100;

  } else if (
    reportedLoading !== null &&
    reportedLoading >= 0
  ) {
    loading = reportedLoading;
  }

  // -----------------------------------
  // 1. CRITICAL PRIORITY
  // -----------------------------------

  if (
    indicators.some((value) =>
      [
        'CRITICAL',
        'FAILED',
        'FAILURE',
      ].includes(value)
    )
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
    indicators.some((value) =>
      [
        'DAMAGED',
        'OVERLOADED',
        'POOR',
      ].includes(value)
    )
  ) {
    return result(
      'HIGH',
      'Damage or overload condition reported.',
      'Prioritize engineering inspection and maintenance review.'
    );
  }

  if (
    type === 'TRANSFORMER' &&
    loading !== null &&
    loading > 100
  ) {
    return result(
      'HIGH',
      `Transformer loading is ${loading.toFixed(1)}%, exceeding its rated capacity.`,
      'Request engineering review of transformer loading and capacity.'
    );
  }

  // -----------------------------------
  // 3. MEDIUM PRIORITY
  // -----------------------------------

  if (
    indicators.some((value) =>
      [
        'WARNING',
        'FAIR',
        'DEGRADED',
      ].includes(value)
    )
  ) {
    return result(
      'MEDIUM',
      'Warning or degraded condition reported.',
      'Schedule an inspection to investigate the reported condition.'
    );
  }

  if (
    type === 'TRANSFORMER' &&
    loading !== null &&
    loading >= TRANSFORMER_WARNING_LOADING
  ) {
    return result(
      'MEDIUM',
      `Transformer loading is ${loading.toFixed(1)}%, meeting or exceeding the prototype warning threshold.`,
      'Review demand trends and available transformer capacity.'
    );
  }

  // -----------------------------------
  // 4. LOW PRIORITY
  // -----------------------------------

  // Explicit physical condition
  if (
    [
      'GOOD',
      'HEALTHY',
      'NORMAL',
      'EXCELLENT',
    ].includes(condition)
  ) {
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
    ['', 'UNKNOWN', 'GOOD', 'HEALTHY', 'NORMAL',
      'EXCELLENT'].includes(condition)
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
    loading < TRANSFORMER_WARNING_LOADING &&
    ['', 'UNKNOWN', 'GOOD', 'HEALTHY', 'NORMAL',
      'EXCELLENT'].includes(condition)
  ) {
    return result(
      'LOW',
      `Transformer status is NORMAL and loading is ${loading.toFixed(1)}%.`,
      'Continue routine loading and temperature monitoring. Verify physical condition during inspection.'
    );
  }

  // -----------------------------------
  // 5. NOT ASSESSED
  // -----------------------------------

  switch (type) {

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
  assets: MaintenanceAsset[]
): MaintenanceAssessment[] {

  return assets.map(assessAsset);
}

// Summarize maintenance priorities
export function summarizePriorities(
  assessments: MaintenanceAssessment[]
): Record<MaintenancePriority, number> {

  const summary: Record<
    MaintenancePriority,
    number
  > = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    NOT_ASSESSED: 0,
  };

  assessments.forEach((assessment) => {
    summary[assessment.priority] += 1;
  });

  return summary;
}