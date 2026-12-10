import React, {
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';

import type {
  MaintenanceAsset,
} from '../../../services/maintenanceService';

import {
  electricalRuleService,
} from '../../../services/electricalRuleService';

import type {
  ElectricalRule,
} from '../../../services/electricalRuleService';

import {
  evaluateElectricalCompliance,
  summarizeCompliance,
} from '../../../services/electricalComplianceEngine';

interface Props {
  assets: MaintenanceAsset[];
}

export const ElectricalCompliancePanel:
  React.FC<Props> = ({ assets }) => {

  const [rules, setRules] =
    useState<ElectricalRule[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const [refreshKey, setRefreshKey] =
    useState(0);

  useEffect(() => {

    const controller =
      new AbortController();

    async function loadRules() {

      setLoading(true);
      setError('');

      try {

        const data =
          await electricalRuleService.getRules(
            controller.signal
          );

        if (!controller.signal.aborted) {
          setRules(data);
        }

      } catch (err) {

        if (!controller.signal.aborted) {

          setRules([]);

          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load electrical rules.'
          );

        }

      } finally {

        if (!controller.signal.aborted) {
          setLoading(false);
        }

      }

    }

    void loadRules();

    return () => controller.abort();

  }, [refreshKey]);

  const results = useMemo(
    () =>
      evaluateElectricalCompliance(
        assets,
        rules
      ),
    [assets, rules]
  );

  const summary = useMemo(
    () => summarizeCompliance(results),
    [results]
  );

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

        <button
          type="button"
          className="maintenance-refresh-button"
          disabled={loading}
          onClick={() =>
            setRefreshKey((value) => value + 1)
          }
        >
          <RefreshCw size={15} />
          Refresh Rules
        </button>

      </div>

      {loading ? (

        <div className="compliance-notice">
          Loading electrical rules...
        </div>

      ) : error ? (

        <div className="compliance-error">
          <AlertTriangle size={18} />
          {error}
        </div>

      ) : (

        <>

          <div className="compliance-summary-grid">

            {cards.map((card) => (

              <div
                key={card.label}
                className="compliance-summary-card"
                style={{
                  borderTopColor: card.color,
                }}
              >

                <span>{card.label}</span>

                <strong
                  style={{ color: card.color }}
                >
                  {card.value}
                </strong>

              </div>

            ))}

          </div>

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

                <div className="compliance-threshold">

                  {
                    rule.unit === 'boolean_flag'
                      ? rule.threshold_value === 0
                        ? 'Cross-voltage prohibited'
                        : 'Cross-voltage allowed'
                      : `${rule.threshold_value} ${rule.unit}`
                  }

                </div>

                <p>
                  {rule.severity.replace(/_/g, ' ')}
                </p>

              </div>

            ))}

          </div>

          <h3 className="compliance-subheading">
            Asset Compliance Register
          </h3>

          <div className="maintenance-table-wrapper">

            <table className="maintenance-table">

              <thead>
                <tr>
                  <th>Asset Code</th>
                  <th>Electrical Rule</th>
                  <th>Measured Value</th>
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

                    <td className="maintenance-asset-code">
                      {result.assetCode}
                    </td>

                    <td>{result.ruleName}</td>

                    <td>
                      {
                        result.measuredValue === null
                          ? 'Unavailable'
                          : `${result.measuredValue.toFixed(1)} ${result.unit}`
                      }
                    </td>

                    <td>
                      {result.threshold}
                      {' '}
                      {result.unit}
                    </td>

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

                    <td>{result.reason}</td>

                  </tr>

                ))}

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

          <div className="compliance-notice">

            Electrical rules are retrieved from
            the backend. Voltage step matching
            requires network connectivity analysis.
            Compliance does not establish physical
            asset condition.

          </div>

        </>

      )}

    </article>

  );

};

export default ElectricalCompliancePanel;