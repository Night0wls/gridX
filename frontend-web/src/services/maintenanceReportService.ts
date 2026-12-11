
import type {
    MaintenanceAsset,
} from './maintenanceService';

import type {
    ElectricalRule,
} from './electricalRuleService';

import {
    assessAsset,
    assessAllAssets,
    summarizePriorities,
} from './maintenancePriorityEngine';

import {
    evaluateElectricalCompliance,
    summarizeCompliance,
} from './electricalComplianceEngine';

export interface MaintenanceReportMetadata {
    assetSource: 'API' | 'MOCK' | null;
    ruleSource: 'API' | 'MOCK' | null;
    scope: string;
}

export function getReportSourceLabel(
    metadata: MaintenanceReportMetadata
): string {
    if (
        metadata.assetSource === null ||
        metadata.ruleSource === null
    ) {
        return 'Unknown Data Source';
    }

    if (
        metadata.assetSource === 'API' &&
        metadata.ruleSource === 'API'
    ) {
        return 'GridX Backend API';
    }

    if (
        metadata.assetSource === 'MOCK' &&
        metadata.ruleSource === 'MOCK'
    ) {
        return 'Local Mock Dataset - Demonstration Only';
    }

    return 'Mixed API and Mock Data - Demonstration Only';
}

export function formatDataSource(
    source: 'API' | 'MOCK' | null
): string {
    if (source === 'API') {
        return 'GridX Backend API';
    }

    if (source === 'MOCK') {
        return 'Local Demonstration Data';
    }

    return 'Unknown';
}

type CsvCell =
    | string
    | number
    | boolean
    | null
    | undefined;

type CsvRow = CsvCell[];


function escapeCsv(value: CsvCell): string {

    let text = String(value ?? '');

    // Prevent spreadsheet formula injection.
    if (
        typeof value === 'string' &&
        /^[\s]*[=+\-@]/.test(text)
    ) {
        text = "'" + text;
    }

    return `"${text.replace(/"/g, '""')}"`;
}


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


function formatNumber(value: unknown): CsvCell {

    const number = readNumber(value);

    return number === null
        ? 'Unavailable'
        : Number(number.toFixed(2));
}


export function buildMaintenanceReport(
    assets: MaintenanceAsset[],
    rules: ElectricalRule[]
) {

    const generatedAt = new Date();

    const assessments = assessAllAssets(assets);

    const priorities = summarizePriorities(
        assessments
    );

    const complianceResults =
        evaluateElectricalCompliance(
            assets,
            rules
        );

    const compliance =
        summarizeCompliance(complianceResults);

    const transformers = assets.filter(
        asset =>
            asset.type.toUpperCase() === 'TRANSFORMER'
    );

    const poles = assets.filter(
        asset =>
            asset.type.toUpperCase() === 'POLE'
    );

    const assessedCount =
        assets.length - priorities.NOT_ASSESSED;

    const coverage =
        assets.length > 0
            ? (assessedCount / assets.length) * 100
            : 0;

    return {
        generatedAt,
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


export function generateMaintenanceCsv(
    assets: MaintenanceAsset[],
    rules: ElectricalRule[],
    metadata: MaintenanceReportMetadata
): string {

    const report = buildMaintenanceReport(
        assets,
        rules
    );

    const rows: CsvRow[] = [];

    // SECTION 1: Report information

    rows.push(
        ['GRIDX MAINTENANCE REPORT'],
        ['Maintenance Reports & Asset Analysis'],
        ['Generated At', report.generatedAt.toISOString()],
        ['Data Source', getReportSourceLabel(metadata)],

        ['Asset Source', formatDataSource(metadata.assetSource)],

        ['Electrical Rule Source', formatDataSource(metadata.ruleSource)],

        ['Report Scope', metadata.scope],

        [
            'Data Verification',
            metadata.assetSource === 'API' &&
                metadata.ruleSource === 'API'
                ? 'Backend data - operational accuracy not independently verified'
                : 'Demonstration or unverified data - not for operational decisions'
        ],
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

    rows.push(
        ['ASSET DISTRIBUTION'],
        ['Asset Type', 'Count', 'Percentage (%)']
    );

    const assetTypes = [
        ...new Set(assets.map(asset => asset.type)),
    ].sort();

    for (const type of assetTypes) {

        const count = assets.filter(
            asset => asset.type === type
        ).length;

        rows.push([
            type,
            count,
            Number(
                ((count / assets.length) * 100).toFixed(2)
            ),
        ]);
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
            'Estimated Headroom (kVA)',
            'Estimated Utilization (%)',
            'Oil Temperature (C)',
            'Phase Unbalance (%)',
            'Load Source',
        ]
    );

    for (const transformer of report.transformers) {

        const properties = transformer.properties;

        rows.push([
            transformer.code,
            formatNumber(properties.rated_kva),
            formatNumber(properties.connected_customers),
            formatNumber(properties.estimated_load_kva),
            formatNumber(properties.headroom_kva),
            formatNumber(properties.loading_pct),
            formatNumber(properties.oil_temp_celsius),
            formatNumber(properties.phase_unbalance_pct),
            String(properties.load_source ?? 'Unavailable'),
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

        const assessment = assessAsset(asset);

        rows.push([
            asset.id,
            asset.code,
            asset.type,
            asset.voltage,
            asset.status,
            assessment.priority,
            assessment.reason,
            assessment.recommendation,
            String(
                asset.properties.location_source ??
                'Unavailable'
            ),
        ]);
    }

    rows.push([]);


    // SECTION 10: Report limitations

    rows.push(
        ['REPORT LIMITATIONS'],

        [
            'Transformer loading is an ADMD estimate, not live telemetry.',
        ],

        [
            'Missing condition information does not indicate that an asset is safe or healthy.',
        ],

        [
            'Voltage step matching requires network connectivity analysis and is not currently evaluated or included in the compliance totals.',
        ],

        [
            'Maintenance priorities use prototype assessment thresholds.',
        ],

        [
            'Some asset locations are inherited from associated poles or transformers.',
        ],

        [
            'Zero detected violations does not establish overall network safety.',
        ],

        [
            'Engineering verification is required before maintenance decisions.',
        ]
    );


    // UTF-8 BOM improves compatibility with Excel.

    return '\uFEFF' + rows
        .map(row => row.map(escapeCsv).join(','))
        .join('\r\n');
}


export function downloadMaintenanceCsv(
    assets: MaintenanceAsset[],
    rules: ElectricalRule[],
    metadata: MaintenanceReportMetadata
): void {

    const csv = generateMaintenanceCsv(
        assets,
        rules,
        metadata
    );

    const date = new Date()
        .toISOString()
        .slice(0, 10);

    const filename =
        `GridX_Maintenance_Report_${date}.csv`;

    const blob = new Blob(
        [csv],
        {
            type: 'text/csv;charset=utf-8;',
        }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);

    link.click();

    link.remove();

    window.setTimeout(
        () => URL.revokeObjectURL(url),
        1000
    );
}
