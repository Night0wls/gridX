import type {
    MaintenanceAsset,
} from './maintenanceService';

import type {
    ElectricalRule,
} from './electricalRuleService';

export type ComplianceStatus =
    | 'COMPLIANT'
    | 'VIOLATION'
    | 'NOT_EVALUATED';

export interface ComplianceResult {
    assetId: string;
    assetCode: string;
    assetType: string;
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

function readNumber(
    value: unknown
): number | null {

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

    const valueLabel =
        valueSource === 'ESTIMATED'
            ? 'Estimated ADMD loading'
            : 'Recorded value';

    const base = {
        assetId: asset.id,
        assetCode: asset.code,
        assetType: asset.type,
        ruleId: rule.id,
        ruleName: rule.rule_name,
        measuredValue,
        valueSource,
        threshold: rule.threshold_value,
        unit,
        severity: rule.severity,
    };

    if (!rule.is_active) {
        return {
            ...base,
            status: 'NOT_EVALUATED',
            reason: 'This electrical rule is disabled.',
        };
    }

    if (
        measuredValue === null ||
        measuredValue < 0 ||
        !Number.isFinite(rule.threshold_value) ||
        rule.threshold_value < 0
    ) {
        return {
            ...base,
            status: 'NOT_EVALUATED',
            reason:
                'Required assessment data or valid rule thresholds are unavailable.',
        };
    }

    const violation =
        measuredValue > rule.threshold_value;

    const differenceUnit =
        unit === '%' ? 'percentage points' : unit;

    return {
        ...base,

        status: violation
            ? 'VIOLATION'
            : 'COMPLIANT',

        reason: violation
            ? `${valueLabel} exceeds the configured limit by ${(
                measuredValue -
                rule.threshold_value
            ).toFixed(1)
            } ${differenceUnit}.`

            : `${valueLabel} is within the configured limit.`,
    };
}


export function evaluateElectricalCompliance(
    assets: MaintenanceAsset[],
    rules: ElectricalRule[]
): ComplianceResult[] {

    const results: ComplianceResult[] = [];

    for (const asset of assets) {

        const type = asset.type.toUpperCase();

        for (const rule of rules) {

            // Conductor span length rule

            if (
                type === 'CONDUCTOR' &&
                rule.parameter_key ===
                'max_span_distance_meters'
            ) {

                results.push(
                    evaluateRule(
                        asset,
                        rule,
                        readNumber(
                            asset.properties.length_meters
                        ),
                        'm'
                    )
                );

            }

            // Transformer loading rule

            if (
                type === 'TRANSFORMER' &&
                rule.parameter_key ===
                'transformer_headroom_pct'
            ) {

                results.push(
                    evaluateRule(
                        asset,
                        rule,
                        getTransformerLoading(asset),
                        '%'
                    )
                );

            }

            // Transformer phase unbalance rule

            if (
                type === 'TRANSFORMER' &&
                rule.parameter_key ===
                'max_phase_unbalance_pct'
            ) {

                results.push(
                    evaluateRule(
                        asset,
                        rule,
                        readNumber(
                            asset.properties.phase_unbalance_pct
                        ),
                        '%'
                    )
                );

            }

        }

    }

    return results;
}

export function summarizeCompliance(
    results: ComplianceResult[]
) {

    return {
        total: results.length,

        evaluated: results.filter(
            (result) =>
                result.status !== 'NOT_EVALUATED'
        ).length,

        compliant: results.filter(
            (result) =>
                result.status === 'COMPLIANT'
        ).length,

        violations: results.filter(
            (result) =>
                result.status === 'VIOLATION'
        ).length,

        notEvaluated: results.filter(
            (result) =>
                result.status === 'NOT_EVALUATED'
        ).length,
    };

}