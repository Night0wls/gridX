
import React, { useMemo } from 'react';

import {
    ShieldCheck,
    RefreshCw,
} from 'lucide-react';

import type {
    MaintenanceAsset,
} from '../../../services/maintenanceService';

import type {
    ElectricalRule,
} from '../../../services/electricalRuleService';

import {
    evaluateElectricalCompliance,
    summarizeCompliance,
} from '../../../services/electricalComplianceEngine';


interface Props {
    assets: MaintenanceAsset[];
    rules: ElectricalRule[];
    ruleSource: 'API' | 'MOCK' | null;
    onRefresh: () => void;
}


export const ElectricalCompliancePanel:
    React.FC<Props> = ({
        assets,
        rules,
        ruleSource,
        onRefresh,
    }) => {

        // Calculate compliance using the shared
        // asset and electrical rule snapshot.

        const results = useMemo(
            () =>
                evaluateElectricalCompliance(
                    assets,
                    rules
                ),
            [assets, rules]
        );


        // Generate compliance summary.

        const summary = useMemo(
            () => summarizeCompliance(results),
            [results]
        );


        // Compliance summary cards.

        const cards = [
            {
                label: 'Evaluated Checks',
                value: summary.evaluated,
                color: '#1155cc',
            },
            {
                label: 'Compliant',
                value: summary.compliant,
                color: '#168264',
            },
            {
                label: 'Rule Violations',
                value: summary.violations,
                color: '#dc2626',
            },
            {
                label: 'Not Evaluated',
                value: summary.notEvaluated,
                color: '#64748b',
            },
        ];


        return (

            <article className="maintenance-panel">

                {/* Panel heading */}

                <div className="compliance-heading">

                    <div className="maintenance-panel-heading">

                        <div className="maintenance-panel-icon">

                            <ShieldCheck size={20} />

                        </div>

                        <div>

                            <h2>
                                Electrical Rule Compliance Analysis
                            </h2>

                            <p>
                                Evaluate electrical assets against
                                configured network constraints.
                            </p>

                        </div>

                    </div>


                    {/* Refresh shared data snapshot */}

                    <button
                        type="button"
                        className="maintenance-refresh-button"
                        onClick={onRefresh}
                    >

                        <RefreshCw size={15} />

                        Refresh Rules

                    </button>

                </div>


                {/* Electrical rule data source */}

                <div
                    role="status"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 14px',
                        marginBottom: '16px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontWeight: 500,

                        backgroundColor:
                            ruleSource === 'API'
                                ? '#EFF6FF'
                                : ruleSource === 'MOCK'
                                    ? '#FFFBEB'
                                    : '#F8FAFC',

                        color:
                            ruleSource === 'API'
                                ? '#1D4ED8'
                                : ruleSource === 'MOCK'
                                    ? '#92400E'
                                    : '#64748B',

                        border: `1px solid ${
                            ruleSource === 'API'
                                ? '#BFDBFE'
                                : ruleSource === 'MOCK'
                                    ? '#FDE68A'
                                    : '#E2E8F0'
                        }`,
                    }}
                >

                    <ShieldCheck size={16} />

                    {
                        ruleSource === 'API'
                            ? 'Rule Source: GridX Backend API'
                            : ruleSource === 'MOCK'
                                ? 'Rule Source: Local Demonstration Rules'
                                : 'Rule Source: Unavailable'
                    }

                </div>


                {/* Compliance summary cards */}

                <div className="compliance-summary-grid">

                    {cards.map((card) => (

                        <div
                            key={card.label}
                            className="compliance-summary-card"
                            style={{
                                borderTopColor: card.color,
                            }}
                        >

                            <span>
                                {card.label}
                            </span>

                            <strong
                                style={{
                                    color: card.color,
                                }}
                            >
                                {card.value}
                            </strong>

                        </div>

                    ))}

                </div>


                {/* Configured electrical rules */}

                <h3 className="compliance-subheading">

                    Configured Electrical Rules

                </h3>


                <div className="compliance-rule-grid">

                    {rules.map((rule) => (

                        <div
                            key={rule.id}
                            className="compliance-rule-card"
                        >

                            <div className="compliance-rule-title">

                                <strong>

                                    {rule.rule_name}

                                </strong>


                                <span
                                    className={
                                        rule.is_active
                                            ? 'compliance-pass'
                                            : 'compliance-unknown'
                                    }
                                >

                                    {
                                        rule.is_active
                                            ? 'Active'
                                            : 'Disabled'
                                    }

                                </span>

                            </div>


                            {/* Configured rule threshold */}

                            <div className="compliance-threshold">

                                {
                                    rule.unit === 'boolean_flag'

                                        ? rule.threshold_value === 0

                                            ? 'Cross-voltage prohibited'

                                            : 'Cross-voltage allowed'

                                        : `${rule.threshold_value} ${rule.unit}`
                                }

                            </div>


                            {/* Rule severity */}

                            <p>

                                {
                                    rule.severity.replace(
                                        /_/g,
                                        ' '
                                    )
                                }

                            </p>

                        </div>

                    ))}

                </div>


                {/* Empty electrical rule state */}

                {rules.length === 0 && (

                    <div className="compliance-notice">

                        No electrical rules are currently available.

                    </div>

                )}


                {/* Asset compliance register */}

                <h3 className="compliance-subheading">

                    Asset Compliance Register

                </h3>


                <div className="maintenance-table-wrapper">

                    <table className="maintenance-table">

                        <thead>

                            <tr>

                                <th>Asset Code</th>

                                <th>Electrical Rule</th>

                                <th>Assessment Value</th>

                                <th>Threshold</th>

                                <th>Compliance</th>

                                <th>Assessment Reason</th>

                            </tr>

                        </thead>


                        <tbody>

                            {results.map((result) => (

                                <tr
                                    key={
                                        `${result.assetId}-${result.ruleId}`
                                    }
                                >

                                    {/* Asset code */}

                                    <td className="maintenance-asset-code">

                                        {result.assetCode}

                                    </td>


                                    {/* Electrical rule */}

                                    <td>

                                        {result.ruleName}

                                    </td>


                                    {/* Assessment value */}

                                    <td>

                                        {result.measuredValue === null ? (

                                            <span>

                                                Unavailable

                                            </span>

                                        ) : (

                                            <div>

                                                <div>

                                                    {
                                                        result.measuredValue
                                                            .toFixed(1)
                                                    }

                                                    {' '}

                                                    {result.unit}

                                                </div>


                                                <div
                                                    className="mt-1 text-xs text-slate-500"
                                                >

                                                    {
                                                        result.valueSource === 'ESTIMATED'

                                                            ? 'ADMD estimate'

                                                            : 'Recorded value'
                                                    }

                                                </div>

                                            </div>

                                        )}

                                    </td>


                                    {/* Configured threshold */}

                                    <td>

                                        {result.threshold}

                                        {' '}

                                        {result.unit}

                                    </td>


                                    {/* Compliance status */}

                                    <td>

                                        <span
                                            className={

                                                result.status === 'COMPLIANT'

                                                    ? 'compliance-pass'

                                                    : result.status === 'VIOLATION'

                                                        ? 'compliance-fail'

                                                        : 'compliance-unknown'
                                            }
                                        >

                                            {
                                                result.status.replace(
                                                    /_/g,
                                                    ' '
                                                )
                                            }

                                        </span>

                                    </td>


                                    {/* Assessment reason */}

                                    <td>

                                        {result.reason}

                                    </td>

                                </tr>

                            ))}


                            {/* Empty compliance register */}

                            {results.length === 0 && (

                                <tr>

                                    <td colSpan={6}>

                                        No applicable electrical
                                        compliance checks available.

                                    </td>

                                </tr>

                            )}

                        </tbody>

                    </table>

                </div>


                {/* Assessment limitations */}

                <div className="compliance-notice">

                    {
                        ruleSource === 'MOCK'

                            ? 'Electrical rules use local demonstration values.'

                            : ruleSource === 'API'

                                ? 'Electrical rules are retrieved from the GridX backend.'

                                : 'Electrical rule data source is unavailable.'
                    }

                    {' '}

                    Transformer loading is calculated using ADMD
                    estimates, not live telemetry.

                    {' '}

                    Voltage step matching requires network
                    connectivity analysis and is not currently evaluated.

                    {' '}

                    Compliance does not establish physical asset condition.

                    {' '}

                    Engineering verification is required before
                    operational maintenance decisions.

                </div>

            </article>

        );

    };


export default ElectricalCompliancePanel;
