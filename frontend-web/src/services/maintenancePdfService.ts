import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatNumber, limitations, type MaintenanceReport } from './maintenanceReportService';
import { PRIORITY_LABELS, PRIORITY_ORDER } from './maintenancePriorityEngine';

type Cell = string | number;
type RGB = [number, number, number];
const ink: RGB = [23, 42, 67];
const blue: RGB = [29, 81, 165];
const muted: RGB = [72, 93, 119];
const light: RGB = [240, 246, 253];
const border: RGB = [215, 225, 238];

export function renderMaintenancePdf(report: MaintenanceReport) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setProperties({
    title: 'GridX Maintenance Report',
    subject: 'Electrical asset inventory and preliminary maintenance assessment',
    author: 'GridX Platform',
  });
  doc.setCreationDate(report.generatedAt);
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 14;
  const content = width - margin * 2;
  let y = 25;

  function ensureSpace(mm: number) {
    if (y + mm <= height - 20) return;
    doc.addPage();
    y = 23;
  }

  function paragraph(text: string) {
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(9)
      .setTextColor(...muted);
    const lines: string[] = doc.splitTextToSize(text, content);
    ensureSpace(lines.length * 4 + 3);
    doc.text(lines, margin, y);
    y += lines.length * 4 + 3;
  }

  // A repeating title row keeps the section and units attached to continuation pages.
  function table(title: string, headers: string[], weights: number[], rows: Cell[][]) {
    ensureSpace(45);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    autoTable(doc, {
      startY: y,
      head: [
        [
          {
            content: title,
            colSpan: headers.length,
            styles: {
              fillColor: ink,
              fontSize: 10,
              cellPadding: 2.8,
            },
          },
        ],
        headers,
      ],
      body: rows.length
        ? rows
        : [[{ content: 'No applicable records in this scope.', colSpan: headers.length }]],
      theme: 'grid',
      margin: { top: 23, bottom: 20, left: margin, right: margin },
      columnStyles: Object.fromEntries(
        weights.map((weight, index) => [index, { cellWidth: (content * weight) / total }])
      ),
      styles: {
        font: 'helvetica',
        fontSize: 8.5,
        cellPadding: 2.1,
        textColor: ink,
        lineColor: border,
        lineWidth: 0.12,
        overflow: 'linebreak',
        valign: 'middle',
      },
      headStyles: { fillColor: blue, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: light },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
    });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  }

  const { assets, rules, priorities, compliance, complianceResults, byId } = report;
  doc
    .setFont('helvetica', 'bold')
    .setFontSize(23)
    .setTextColor(...ink);
  doc.text('Maintenance Report', margin, y + 4);
  y += 12;
  paragraph('Electrical distribution assets   /   Preliminary engineering assessment');
  const metrics = [
    ['Assets in scope', String(assets.length)],
    ['Coverage', report.coverage.toFixed(1) + '%'],
    ['Not assessed', String(priorities.NOT_ASSESSED)],
    ['Rule violations', String(compliance.violations)],
  ];
  const cardWidth = (content - 9) / 4;
  metrics.forEach(([label, value], index) => {
    const x = margin + index * (cardWidth + 3);
    doc.setFillColor(...light).setDrawColor(...border);
    doc.roundedRect(x, y, cardWidth, 21, 1.5, 1.5, 'FD');
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(8)
      .setTextColor(...muted);
    doc.text(label, x + 3, y + 6);
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(16)
      .setTextColor(...blue);
    doc.text(value, x + 3, y + 16);
  });
  y += 27;
  table(
    '01   /   Report scope and sources',
    ['Source or event', 'Details'],
    [32, 68],
    report.information
  );
  paragraph(limitations[1]);
  table(
    '02   /   Asset distribution',
    ['Asset type', 'Count', 'Share of scope'],
    [52, 20, 28],
    report.distribution.map(item => [item.type, item.count, item.percentage.toFixed(1) + '%'])
  );
  table(
    '03   /   Maintenance priorities',
    ['Priority', 'Asset count'],
    [65, 35],
    PRIORITY_ORDER.map(key => [PRIORITY_LABELS[key], priorities[key]])
  );
  paragraph(`${report.assessedCount} of ${assets.length} assets assessed in this scope.`);

  const capacityRows: Cell[][] = [];
  for (const asset of report.transformers) {
    const assessment = byId.get(asset.id)!;
    const capacity = assessment.capacity!;
    const readings: [string, Cell][] = [
      ['Rated capacity (kVA)', formatNumber(capacity.rated)],
      ['Connected customers', formatNumber(asset.properties.connected_customers)],
      ['Dynamic ADMD demand (kVA)', formatNumber(capacity.demand)],
      ['Remaining capacity (kVA)', formatNumber(capacity.headroom)],
      ['Utilization (%)', formatNumber(capacity.loading)],
      ['Equipment status', asset.status],
      ['Calculated loading', assessment.loadingStatus.replace(/_/g, ' ')],
      [
        'Independent overload',
        assessment.safetyFinding ?? (capacity.loading === null ? 'Unavailable' : 'No'),
      ],
      ['Oil temperature (°C)', formatNumber(asset.properties.oil_temp_celsius)],
      ['Phase unbalance (%)', formatNumber(capacity.phase)],
    ];
    for (const [name, value] of readings) capacityRows.push([asset.code, name, value]);
  }
  table(
    '04   /   Transformer capacity',
    ['Transformer', 'Measurement', 'Value'],
    [23, 40, 37],
    capacityRows
  );
  paragraph(limitations[2]);
  table(
    '05   /   Configured electrical rules',
    ['Rule and parameter', 'Threshold', 'Severity', 'Active', 'Updated at'],
    [37, 16, 18, 10, 19],
    rules.map(rule => [
      [rule.rule_code, rule.rule_name, rule.parameter_key].join('\n'),
      `${rule.threshold_value} ${rule.unit ?? ''}`.trim(),
      rule.severity.replace(/_/g, ' '),
      rule.is_active ? 'Yes' : 'No',
      'updated_at' in rule ? String(rule.updated_at).replace('T', '\n') : 'Unavailable',
    ])
  );
  table(
    '06   /   Electrical compliance',
    ['Checks', 'Evaluated', 'Compliant', 'Violations', 'Not evaluated'],
    [16, 20, 20, 20, 24],
    [
      [
        compliance.total,
        compliance.evaluated,
        compliance.compliant,
        compliance.violations,
        compliance.notEvaluated,
      ],
    ]
  );
  table(
    '07   /   Compliance register',
    ['Asset', 'Rule and severity', 'Measured', 'Threshold', 'Result'],
    [18, 31, 17, 15, 19],
    complianceResults.map(check => [
      check.assetCode,
      check.ruleName + '\n' + check.severity.replace(/_/g, ' '),
      check.measuredValue === null
        ? 'Unavailable'
        : `${formatNumber(check.measuredValue)} ${check.unit}\n${check.valueSource === 'ESTIMATED' ? 'ADMD estimate' : 'Recorded'}`,
      `${check.threshold} ${check.unit}`,
      check.status.replace(/_/g, ' '),
    ])
  );
  table(
    '08   /   Compliance findings',
    ['Asset', 'Rule', 'Assessment reason'],
    [20, 28, 52],
    complianceResults.map(check => [check.assetCode, check.ruleName, check.reason])
  );
  table(
    '09   /   Electrical asset register',
    ['Code and identifier', 'Type', 'Voltage', 'Status', 'Priority'],
    [33, 19, 14, 17, 17],
    assets.map(asset => [
      asset.code + '\n' + asset.id,
      asset.type,
      asset.voltage,
      asset.status.replace(/_/g, ' '),
      PRIORITY_LABELS[byId.get(asset.id)!.priority],
    ])
  );
  table(
    '10   /   Maintenance recommendations',
    ['Asset', 'Priority', 'Assessment reason', 'Recommended action'],
    [17, 15, 33, 35],
    assets.map(asset => {
      const item = byId.get(asset.id)!;
      return [asset.code, PRIORITY_LABELS[item.priority], item.reason, item.recommendation];
    })
  );
  // Source timing and telemetry caveats already accompany their tables.
  // Keep the remaining notes together, including the verification disclaimer.
  const notes = limitations.filter((_, index) => index !== 1 && index !== 2);
  doc.setFont('helvetica', 'normal').setFontSize(9);
  const lines = notes.map(text => doc.splitTextToSize(text, content - 6) as string[]);
  ensureSpace(12 + lines.reduce((sum, row) => sum + row.length * 4 + 2, 0));
  doc.setFillColor(...ink).rect(margin, y, content, 9, 'F');
  doc.setFont('helvetica', 'bold').setTextColor(255, 255, 255).setFontSize(10);
  doc.text('11   /   Report limitations', margin + 3, y + 6);
  y += 14;
  doc
    .setFont('helvetica', 'normal')
    .setTextColor(...ink)
    .setFontSize(9);
  for (const row of lines) {
    doc.text(row, margin + 3, y);
    y += row.length * 4 + 2;
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(13)
      .setTextColor(...blue);
    doc.text('GridX', margin, 11);
    doc.setFontSize(8).setTextColor(...muted);
    doc.text('ASSET MANAGEMENT    /    MAINTENANCE REPORT', width - margin, 10.5, {
      align: 'right',
    });
    doc
      .setDrawColor(...blue)
      .setLineWidth(0.45)
      .line(margin, 14, width - margin, 14);
    doc
      .setDrawColor(...border)
      .setLineWidth(0.2)
      .line(margin, height - 14, width - margin, height - 14);
    doc.setFont('helvetica', 'normal').setFontSize(8);
    doc.text(
      'GridX   /   Preliminary assessment   /   Engineering verification required',
      margin,
      height - 9
    );
    doc.text(`Page ${page} of ${pages}`, width - margin, height - 9, { align: 'right' });
  }
  return doc;
}
