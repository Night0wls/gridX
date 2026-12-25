import type { MaintenanceAsset } from './maintenanceService';

import type { ElectricalRule } from './electricalRuleService';

import {
  createMaintenanceAssessment,
  summarizePriorities,
  type AssessmentContext,
} from './maintenancePriorityEngine';
import { summarizeCompliance } from './electricalComplianceEngine';

export interface MaintenanceReportMetadata {
  assetSource: 'API' | 'MOCK' | null;
  ruleSource: 'API' | 'MOCK' | null;
  scope: string;
  gisGeneratedAt?: string;
  rulesReceivedAt?: string;
  databaseVerified?: boolean;
}

export function getReportSourceLabel(metadata: MaintenanceReportMetadata): string {
  if (metadata.assetSource === null || metadata.ruleSource === null) {
    return 'Unknown Data Source';
  }

  if (metadata.assetSource === 'API' && metadata.ruleSource === 'API') {
    return 'GridX Backend API';
  }

  if (metadata.assetSource === 'MOCK' && metadata.ruleSource === 'MOCK') {
    return 'Local Mock Dataset - Demonstration Only';
  }

  return 'Mixed API and Mock Data - Demonstration Only';
}

export function formatDataSource(source: 'API' | 'MOCK' | null): string {
  if (source === 'API') {
    return 'GridX Backend API';
  }

  if (source === 'MOCK') {
    return 'Local Demonstration Data';
  }

  return 'Unknown';
}

type CsvCell = string | number | boolean | null | undefined;

type CsvRow = CsvCell[];

function escapeCsv(value: CsvCell): string {
  let text = String(value ?? '');

  // Prevent spreadsheet formula injection.
  if (typeof value === 'string' && /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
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

export function formatNumber(value: unknown): number | string {
  const number = readNumber(value);

  return number === null ? 'Unavailable' : Number(number.toFixed(2));
}

export const limitations = [
  'Preliminary assessment. Engineering verification is required before maintenance decisions.',
  'GIS and electrical rules were retrieved separately. Changes between requests are possible.',
  'Transformer demand is an ADMD estimate. Missing telemetry is unavailable and cannot establish compliance.',
  'Missing condition information and zero detected violations do not establish safety.',
  'Voltage step matching requires network connectivity analysis and is excluded from compliance totals.',
  'The active headroom rule controls loading warnings. Overload protection applies above 100%.',
  'Some locations are inherited from associated poles or transformers.',
];

export function buildMaintenanceReport(
  assets: MaintenanceAsset[],
  rules: ElectricalRule[],
  metadata: MaintenanceReportMetadata = {
    assetSource: null,
    ruleSource: null,
    scope: 'Unspecified',
  },
  context: AssessmentContext = createMaintenanceAssessment(assets, rules)
) {
  const generatedAt = new Date();
  // Keep only selected rows. Reuse the exact findings used for priority filtering.
  const assessments = assets.map(asset => context.byId.get(asset.id)!);
  const byId = new Map(assessments.map(item => [item.assetId, item]));
  const priorities = summarizePriorities(assessments);
  const complianceResults = assessments.flatMap(item => item.checks);
  const distribution = [...new Set(assets.map(asset => asset.type))].sort().map(type => {
    const count = assets.filter(asset => asset.type === type).length;
    return { type, count, percentage: (count / assets.length) * 100 };
  });
  const information = [
    [
      'Generated At',
      metadata.rulesReceivedAt
        ? generatedAt.toISOString()
        : generatedAt.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ],
    [
      'Data Source',
      metadata.databaseVerified
        ? 'GridX database via authenticated API'
        : getReportSourceLabel(metadata),
    ],
    ['Asset Source', formatDataSource(metadata.assetSource)],
    ['GIS Generated At', metadata.gisGeneratedAt ?? 'Unavailable'],
    ['Electrical Rule Source', formatDataSource(metadata.ruleSource)],
    ['Rules Received At', metadata.rulesReceivedAt ?? 'Unavailable'],
    ['Report Scope', metadata.scope],
  ];
  const compliance = summarizeCompliance(complianceResults);

  const transformers = assets.filter(asset => asset.type.toUpperCase() === 'TRANSFORMER');

  const poles = assets.filter(asset => asset.type.toUpperCase() === 'POLE');

  const assessedCount = assets.length - priorities.NOT_ASSESSED;

  const coverage = assets.length > 0 ? (assessedCount / assets.length) * 100 : 0;

  return {
    generatedAt,
    information,
    distribution,
    metadata,
    byId,
    assets,
    rules,
    assessments,
    priorities,
    complianceResults,
    compliance,
    transformers,
    poles,
    assessedCount,
    coverage,
  };
}

export type MaintenanceReport = ReturnType<typeof buildMaintenanceReport>;

// Pure formatter for callers that have independent, already selected inputs.
export function generateMaintenanceCsv(
  assets: MaintenanceAsset[],
  rules: ElectricalRule[],
  metadata: MaintenanceReportMetadata
) {
  return renderMaintenanceCsv(buildMaintenanceReport(assets, rules, metadata));
}

export function renderMaintenanceCsv(report: MaintenanceReport): string {
  const { assets, rules } = report;
  const rows: CsvRow[] = [];

  // SECTION 1: Report information

  rows.push(
    ['GRIDX MAINTENANCE REPORT'],
    ['Maintenance Reports & Asset Analysis'],
    ...report.information,
    ['Assessment Method', 'Preliminary rule-based assessment'],
    []
  );

  // SECTION 2: Asset summary

  rows.push(
    ['ASSET SUMMARY'],
    ['Metric', 'Value'],
    ['Total Assets', assets.length],
    ['Transformers', report.transformers.length],
    ['Distribution Poles', report.poles.length],
    ['Assessed Assets', report.assessedCount],
    ['Unassessed Assets', report.priorities.NOT_ASSESSED],
    ['Assessment Coverage (%)', Number(report.coverage.toFixed(2))],
    []
  );

  // SECTION 3: Asset distribution

  rows.push(['ASSET DISTRIBUTION'], ['Asset Type', 'Count', 'Percentage (%)']);

  for (const { type, count, percentage } of report.distribution) {
    rows.push([type, count, Number(percentage.toFixed(2))]);
  }

  rows.push([]);

  // SECTION 4: Maintenance priorities

  rows.push(
    ['MAINTENANCE PRIORITY SUMMARY'],
    ['Priority', 'Asset Count'],
    ['Critical', report.priorities.CRITICAL],
    ['High', report.priorities.HIGH],
    ['Medium', report.priorities.MEDIUM],
    ['Low', report.priorities.LOW],
    ['Not Assessed', report.priorities.NOT_ASSESSED],
    []
  );

  // SECTION 5: Transformer analysis

  rows.push(
    ['TRANSFORMER CAPACITY ANALYSIS'],
    [
      'Asset Code',
      'Rated Capacity (kVA)',
      'Connected Customers',
      'Estimated ADMD Load (kVA)',
      'Remaining Capacity (kVA)',
      'Estimated Utilization (%)',
      'Oil Temperature (C)',
      'Phase Unbalance (%)',
      'Load Source',
      'Equipment Status',
      'Calculated Loading Status',
      'Independent Overload',
    ]
  );

  for (const transformer of report.transformers) {
    const properties = transformer.properties;
    const capacity = report.byId.get(transformer.id)!.capacity!;

    rows.push([
      transformer.code,
      formatNumber(capacity.rated),
      formatNumber(properties.connected_customers),
      formatNumber(capacity.demand),
      formatNumber(capacity.headroom),
      formatNumber(capacity.loading),
      formatNumber(properties.oil_temp_celsius),
      formatNumber(capacity.phase),
      String(properties.load_source ?? 'Unavailable'),
      transformer.status,
      report.byId.get(transformer.id)!.loadingStatus,
      report.byId.get(transformer.id)!.safetyFinding ??
        (capacity.loading === null ? 'Unavailable' : 'No'),
    ]);
  }

  rows.push([]);

  // SECTION 6: Electrical rules

  rows.push(
    ['CONFIGURED ELECTRICAL RULES'],
    [
      'Rule Code',
      'Rule Name',
      'Parameter',
      'Threshold',
      'Unit',
      'Severity',
      'Active',
      'Rule Updated At',
    ]
  );

  for (const rule of rules) {
    rows.push([
      rule.rule_code,
      rule.rule_name,
      rule.parameter_key,
      rule.threshold_value,
      rule.unit,
      rule.severity,
      rule.is_active ? 'Yes' : 'No',
      'updated_at' in rule ? String(rule.updated_at) : 'Unavailable',
    ]);
  }

  rows.push([]);

  // SECTION 7: Compliance summary

  rows.push(
    ['ELECTRICAL COMPLIANCE SUMMARY'],
    ['Metric', 'Value'],
    ['Total Generated Checks', report.compliance.total],
    ['Evaluated Checks', report.compliance.evaluated],
    ['Compliant Checks', report.compliance.compliant],
    ['Rule Violations', report.compliance.violations],
    ['Not Evaluated', report.compliance.notEvaluated],
    []
  );

  // SECTION 8: Compliance register

  rows.push(
    ['ASSET COMPLIANCE REGISTER'],
    [
      'Asset Code',
      'Asset Type',
      'Electrical Rule',
      'Assessment Value',
      'Value Source',
      'Threshold',
      'Unit',
      'Severity',
      'Compliance Status',
      'Assessment Reason',
      'Asset ID',
      'Rule ID',
    ]
  );

  for (const result of report.complianceResults) {
    rows.push([
      result.assetCode,
      result.assetType,
      result.ruleName,
      formatNumber(result.measuredValue),

      result.measuredValue === null
        ? 'Unavailable'
        : result.valueSource === 'ESTIMATED'
          ? 'ADMD Estimate'
          : 'Recorded Value',

      result.threshold,
      result.unit,
      result.severity,
      result.status,
      result.reason,
      result.assetId,
      result.ruleId,
    ]);
  }

  rows.push([]);

  // SECTION 9: Electrical asset register

  rows.push(
    ['ELECTRICAL ASSET REGISTER'],
    [
      'Asset ID',
      'Asset Code',
      'Asset Type',
      'Voltage Level',
      'Operational Status',
      'Maintenance Priority',
      'Assessment Reason',
      'Recommended Action',
      'Location Source',
    ]
  );

  for (const asset of assets) {
    const assessment = report.byId.get(asset.id)!;

    rows.push([
      asset.id,
      asset.code,
      asset.type,
      asset.voltage,
      asset.status,
      assessment.priority,
      assessment.reason,
      assessment.recommendation,
      String(asset.properties.location_source ?? 'Unavailable'),
    ]);
  }

  rows.push([]);

  rows.push(['REPORT LIMITATIONS'], ...limitations.map(text => [text]));

  // Keep a rectangular worksheet while retaining the existing section headers.
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return (
    '\uFEFF' +
    rows
      .map(row => Array.from({ length: width }, (_, i) => escapeCsv(row[i])).join(','))
      .join('\r\n')
  );
}
