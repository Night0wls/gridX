
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

import type {
    MaintenanceAsset,
} from './maintenanceService';

import type {
    ElectricalRule,
} from './electricalRuleService';

import {
    buildMaintenanceReport,
    getReportSourceLabel,
    formatDataSource,
} from './maintenanceReportService';

import type {
    MaintenanceReportMetadata,
} from './maintenanceReportService';

import {
    assessAsset,
} from './maintenancePriorityEngine';


type RGB = [number, number, number];

const COLORS = {
    blue: [37, 99, 235] as RGB,
    dark: [23, 36, 59] as RGB,
    muted: [105, 120, 142] as RGB,
    light: [247, 250, 255] as RGB,
    border: [228, 233, 241] as RGB,
    green: [22, 130, 100] as RGB,
    red: [220, 38, 38] as RGB,
    orange: [234, 88, 12] as RGB,
    yellow: [202, 138, 4] as RGB,
    grey: [100, 116, 139] as RGB,
};

type TableCell = string | number;


function formatNumber(value: unknown): string {

    if (
        typeof value !== 'number' &&
        typeof value !== 'string'
    ) {
        return 'Unavailable';
    }

    if (
        typeof value === 'string' &&
        value.trim() === ''
    ) {
        return 'Unavailable';
    }

    const number = Number(value);

    return Number.isFinite(number)
        ? Number(number.toFixed(2)).toString()
        : 'Unavailable';
}


export function downloadMaintenancePdf(
    assets: MaintenanceAsset[],
    rules: ElectricalRule[],
    metadata: MaintenanceReportMetadata
): void {

    const report = buildMaintenanceReport(
        assets,
        rules
    );

    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
    });

    const pageWidth =
        doc.internal.pageSize.getWidth();

    const pageHeight =
        doc.internal.pageSize.getHeight();

    const margin = 14;

    const contentWidth =
        pageWidth - margin * 2;

    let y = 24;


    // PDF document metadata

    doc.setProperties({
        title: 'GridX Maintenance Report',
        subject: 'Maintenance Reports and Asset Analysis',
        author: 'GridX Platform',
        creator: 'GridX Maintenance Module',
        keywords: 'GridX, maintenance, electrical assets',
    });


    // Reusable layout functions

    function ensureSpace(height: number) {

        if (y + height > pageHeight - 20) {

            doc.addPage();

            y = 24;

        }

    }


    function sectionTitle(title: string) {

        ensureSpace(50);

        doc.setFont('helvetica', 'bold');

        doc.setFontSize(12);

        doc.setTextColor(...COLORS.blue);

        doc.text(title, margin, y);

        y += 4;

        doc.setDrawColor(...COLORS.border);

        doc.line(
            margin,
            y,
            pageWidth - margin,
            y
        );

        y += 6;

    }


    function paragraph(
        text: string,
        fontSize = 9
    ) {

        doc.setFont('helvetica', 'normal');

        doc.setFontSize(fontSize);

        doc.setTextColor(...COLORS.muted);

        const lines: string[] =
            doc.splitTextToSize(
                text,
                contentWidth
            );

        const lineHeight = fontSize * 0.42;

        ensureSpace(
            lines.length * lineHeight + 5
        );

        doc.text(lines, margin, y);

        y += lines.length * lineHeight + 4;

    }


    function drawTable(
        headers: string[],
        rows: TableCell[][],
        fontSize = 8
    ) {

        ensureSpace(22);

        autoTable(doc, {

            startY: y,

            head: [headers],

            body: rows,

            theme: 'grid',

            margin: {
                top: 24,
                bottom: 20,
                left: margin,
                right: margin,
            },

            styles: {
                font: 'helvetica',
                fontSize,
                cellPadding: 2.5,
                textColor: COLORS.dark,
                lineColor: COLORS.border,
                lineWidth: 0.1,
                overflow: 'linebreak',
                valign: 'middle',
            },

            headStyles: {
                fillColor: COLORS.blue,
                textColor: [255, 255, 255],
                fontStyle: 'bold',
            },

            alternateRowStyles: {
                fillColor: COLORS.light,
            },

            showHead: 'everyPage',

            rowPageBreak: 'avoid',

        });

        const tableDoc = doc as jsPDF & {
            lastAutoTable?: {
                finalY: number;
            };
        };

        y = (
            tableDoc.lastAutoTable?.finalY ?? y
        ) + 8;

    }


    function metricCard(
        x: number,
        top: number,
        width: number,
        label: string,
        value: string,
        color: RGB = COLORS.blue
    ) {

        doc.setFillColor(...COLORS.light);

        doc.setDrawColor(...COLORS.border);

        doc.roundedRect(
            x,
            top,
            width,
            25,
            2,
            2,
            'FD'
        );

        doc.setFont('helvetica', 'normal');

        doc.setFontSize(9);

        doc.setTextColor(...COLORS.muted);

        doc.text(
            label,
            x + 4,
            top + 7
        );

        doc.setFont('helvetica', 'bold');

        doc.setFontSize(19);

        doc.setTextColor(...color);

        doc.text(
            value,
            x + 4,
            top + 19
        );

    }


    // =========================================
    // REPORT TITLE
    // =========================================

    doc.setFont('helvetica', 'bold');

    doc.setFontSize(25);

    doc.setTextColor(...COLORS.blue);

    doc.text('GridX', margin, y);

    y += 10;

    doc.setFontSize(19);

    doc.setTextColor(...COLORS.dark);

    doc.text(
        'Maintenance Report',
        margin,
        y
    );

    y += 7;

    paragraph(
        'Smart Electrical Distribution Management Platform',
        10
    );

    paragraph(
        `Generated: ${report.generatedAt.toLocaleString()}`
    );

    paragraph(
        `Data source: ${getReportSourceLabel(metadata)}`
    );

    paragraph(
        `Asset source: ${formatDataSource(metadata.assetSource)}`
    );

    paragraph(
        `Electrical rule source: ${formatDataSource(metadata.ruleSource)}`
    );

    paragraph(
        `Scope: ${metadata.scope}`
    );

    if (
        metadata.assetSource !== 'API' ||
        metadata.ruleSource !== 'API'
    ) {
        paragraph(
            'WARNING: This report contains demonstration ' +
            'or unverified data. It must not be used for ' +
            'operational maintenance decisions.'
        );
    } else {
        paragraph(
            'Backend data has not been independently ' +
            'verified as live operational data.'
        );
    }

    y += 2;


    // =========================================
    // SECTION 1: EXECUTIVE SUMMARY
    // =========================================
ensureSpace(85);

sectionTitle('01. Executive Summary');


    const cardWidth =
        (contentWidth - 4) / 2;

    metricCard(
        margin,
        y,
        cardWidth,
        'Total Assets',
        String(assets.length)
    );

    metricCard(
        margin + cardWidth + 4,
        y,
        cardWidth,
        'Assessment Coverage',
        `${report.coverage.toFixed(1)}%`
    );

    y += 29;

    metricCard(
        margin,
        y,
        cardWidth,
        'Unassessed Assets',
        String(report.priorities.NOT_ASSESSED),
        COLORS.grey
    );

    metricCard(
        margin + cardWidth + 4,
        y,
        cardWidth,
        'Detected Rule Violations',
        String(report.compliance.violations),
        report.compliance.violations > 0
            ? COLORS.red
            : COLORS.green
    );

    y += 34;

   paragraph(
    'This report provides a preliminary assessment ' +
    'of electrical assets using the loaded asset ' +
    'dataset and configured electrical rules.'
);

    // =========================================
    // SECTION 2: ASSET DISTRIBUTION
    // =========================================

    sectionTitle('02. Asset Distribution');

    const assetTypes = [
        ...new Set(
            assets.map(asset => asset.type)
        ),
    ];

    const distribution = assetTypes
        .map(type => ({
            type,
            count: assets.filter(
                asset => asset.type === type
            ).length,
        }))
        .sort((a, b) => b.count - a.count);

    for (const item of distribution) {

        ensureSpace(12);

        const percentage =
            assets.length > 0
                ? item.count / assets.length * 100
                : 0;

        const barX = margin + 40;

        const barWidth = contentWidth - 65;

        doc.setFont('helvetica', 'normal');

        doc.setFontSize(8);

        doc.setTextColor(...COLORS.dark);

        doc.text(item.type, margin, y + 3);

        doc.setFillColor(...COLORS.border);

        doc.roundedRect(
            barX,
            y,
            barWidth,
            4,
            1,
            1,
            'F'
        );

        doc.setFillColor(...COLORS.blue);

        if (percentage > 0) {

            doc.roundedRect(
                barX,
                y,
                barWidth * percentage / 100,
                4,
                1,
                1,
                'F'
            );

        }

        doc.text(
            `${item.count} (${percentage.toFixed(1)}%)`,
            pageWidth - margin,
            y + 3,
            { align: 'right' }
        );

        y += 10;

    }

    y += 5;


    // =========================================
    // SECTION 3: MAINTENANCE PRIORITIES
    // =========================================

    sectionTitle('03. Maintenance Priority Summary');

    drawTable(
        ['Priority', 'Asset Count'],
        [
            ['Critical', report.priorities.CRITICAL],
            ['High', report.priorities.HIGH],
            ['Medium', report.priorities.MEDIUM],
            ['Low', report.priorities.LOW],
            ['Not Assessed', report.priorities.NOT_ASSESSED],
            ['Total', assets.length],
        ]
    );

    paragraph(
        `Assessment coverage: ${report.assessedCount} ` +
        `of ${assets.length} assets classified ` +
        `(${report.coverage.toFixed(1)}%).`
    );


    // =========================================
    // SECTION 4: TRANSFORMER ANALYSIS
    // =========================================

    sectionTitle('04. Transformer Capacity Analysis');

    for (const transformer of report.transformers) {

        const properties = transformer.properties;

        drawTable(
            ['Parameter', 'Value'],
            [
                ['Transformer Code', transformer.code],

                [
                    'Rated Capacity (kVA)',
                    formatNumber(properties.rated_kva),
                ],

                [
                    'Connected Customers',
                    formatNumber(properties.connected_customers),
                ],

                [
                    'Estimated ADMD Load (kVA)',
                    formatNumber(properties.estimated_load_kva),
                ],

                [
                    'Estimated Headroom (kVA)',
                    formatNumber(properties.headroom_kva),
                ],

                [
                    'Estimated Utilization (%)',
                    formatNumber(properties.loading_pct),
                ],

                [
                    'Oil Temperature (C)',
                    formatNumber(properties.oil_temp_celsius),
                ],

                [
                    'Phase Unbalance (%)',
                    formatNumber(properties.phase_unbalance_pct),
                ],

                [
                    'Load Source',
                    String(
                        properties.load_source ?? 'Unavailable'
                    ),
                ],
            ]
        );

    }

    if (report.transformers.length === 0) {

        paragraph(
            'No transformer records are available.'
        );

    }

    paragraph(
        'ADMD loading is an estimate derived from ' +
        'connected customer demand. It is not live telemetry.'
    );


    // =========================================
    // SECTION 5: ELECTRICAL RULES
    // =========================================

    sectionTitle('05. Configured Electrical Rules');

    drawTable(
        [
            'Electrical Rule',
            'Threshold',
            'Severity',
            'Active',
        ],

        rules.map(rule => [

            rule.rule_name,

            rule.parameter_key === 'allow_cross_voltage_step'
                ? (
                    rule.threshold_value === 0
                        ? 'Cross-voltage prohibited'
                        : 'Cross-voltage allowed'
                )
                : `${rule.threshold_value} ${rule.unit}`,

            rule.severity,

            rule.is_active ? 'Yes' : 'No',

        ]),

        8
    );


    // =========================================
    // SECTION 6: COMPLIANCE SUMMARY
    // =========================================

    sectionTitle('06. Electrical Compliance Summary');

    drawTable(
        ['Metric', 'Count'],
        [
            [
                'Total Generated Checks',
                report.compliance.total,
            ],
            [
                'Evaluated Checks',
                report.compliance.evaluated,
            ],
            [
                'Compliant Checks',
                report.compliance.compliant,
            ],
            [
                'Rule Violations',
                report.compliance.violations,
            ],
            [
                'Not Evaluated',
                report.compliance.notEvaluated,
            ],
        ]
    );


    // =========================================
    // SECTION 7: COMPLIANCE REGISTER
    // =========================================

    sectionTitle('07. Asset Compliance Register');

    drawTable(
        [
            'Asset',
            'Electrical Rule',
            'Assessment Value',
            'Threshold',
            'Result',
        ],

        report.complianceResults.map(result => [

            result.assetCode,

            result.ruleName,

            result.measuredValue === null
                ? 'Unavailable'
                : (
                    `${formatNumber(result.measuredValue)} ` +
                    `${result.unit}\n` +
                    (
                        result.valueSource === 'ESTIMATED'
                            ? 'ADMD estimate'
                            : 'Recorded value'
                    )
                ),

            `${result.threshold} ${result.unit}`,

            result.status.replace(/_/g, ' '),

        ]),

        7
    );


    // Compliance assessment reasons

    sectionTitle('08. Compliance Assessment Details');

    drawTable(
        [
            'Asset',
            'Electrical Rule',
            'Assessment Reason',
        ],

        report.complianceResults.map(result => [

            result.assetCode,

            result.ruleName,

            result.reason,

        ]),

        8
    );


    // =========================================
    // SECTION 9: ASSET REGISTER
    // =========================================

    sectionTitle('09. Electrical Asset Register');

    drawTable(
        [
            'Asset Code',
            'Type',
            'Voltage',
            'Status',
            'Priority',
        ],

        assets.map(asset => {

            const assessment = assessAsset(asset);

            return [

                asset.code,

                asset.type,

                asset.voltage,

                asset.status,

                assessment.priority.replace(/_/g, ' '),

            ];

        }),

        8
    );


    // =========================================
    // SECTION 10: RECOMMENDATIONS
    // =========================================

    sectionTitle('10. Maintenance Recommendations');

    drawTable(
        [
            'Asset Code',
            'Priority',
            'Recommended Action',
        ],

        assets.map(asset => {

            const assessment = assessAsset(asset);

            return [

                asset.code,

                assessment.priority.replace(/_/g, ' '),

                assessment.recommendation,

            ];

        }),

        8
    );


    // =========================================
    // SECTION 11: REPORT LIMITATIONS
    // =========================================

    sectionTitle('11. Report Limitations');

    const limitations = [

        'Transformer loading is an ADMD estimate, not live telemetry.',

        'Missing condition information does not indicate that an asset is safe or healthy.',

        'Voltage step matching requires network connectivity analysis and is not currently evaluated or included in compliance totals.',

        'Maintenance priorities use prototype assessment thresholds.',

        'Some asset locations are inherited from associated poles or transformers.',

        'Zero detected violations does not establish overall network safety.',

        'Engineering verification is required before maintenance decisions.',

    ];

    limitations.forEach((text, index) => {

        paragraph(`${index + 1}. ${text}`);

    });


    // =========================================
    // PAGE HEADERS AND FOOTERS
    // =========================================

    const totalPages = doc.getNumberOfPages();

    for (
        let page = 1;
        page <= totalPages;
        page++
    ) {

        doc.setPage(page);

        // Header

        doc.setFont('helvetica', 'bold');

        doc.setFontSize(9);

        doc.setTextColor(...COLORS.blue);

        doc.text(
            'GRIDX | ASSET MANAGEMENT',
            margin,
            10
        );

        doc.setFont('helvetica', 'normal');

        doc.setFontSize(8);

        doc.setTextColor(...COLORS.muted);

        doc.text(
            'MAINTENANCE REPORT',
            pageWidth - margin,
            10,
            { align: 'right' }
        );

        doc.setDrawColor(...COLORS.blue);

        doc.setLineWidth(0.5);

        doc.line(
            margin,
            14,
            pageWidth - margin,
            14
        );


        // Footer

        doc.setDrawColor(...COLORS.border);

        doc.setLineWidth(0.2);

        doc.line(
            margin,
            pageHeight - 14,
            pageWidth - margin,
            pageHeight - 14
        );

        doc.setFontSize(7);

        doc.setTextColor(...COLORS.muted);

        doc.text(
            'GridX | Preliminary engineering assessment',
            margin,
            pageHeight - 9
        );

        doc.text(
            `Page ${page} of ${totalPages}`,
            pageWidth - margin,
            pageHeight - 9,
            { align: 'right' }
        );

    }


    // =========================================
    // DOWNLOAD PDF
    // =========================================

    const date = report.generatedAt
        .toISOString()
        .slice(0, 10);

    doc.save(
        `GridX_Maintenance_Report_${date}.pdf`
    );

}
