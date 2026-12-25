import type { ComplianceResult } from '../../../services/electricalComplianceEngine';

export function ComplianceFindingsTable({ results }: { results: ComplianceResult[] }) {
  return (
    <>
      {/* Asset compliance register */}
      <h3 className="compliance-subheading">Asset Compliance Register</h3>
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
            {results.map(result => (
              <tr key={`${result.assetId}-${result.ruleId}`}>
                {/* Asset code */}

                <td className="maintenance-asset-code">{result.assetCode}</td>

                {/* Electrical rule */}

                <td>
                  {result.ruleName}
                  <div className="text-xs">
                    {result.severity.replace(/_/g, ' ')} · {result.active ? 'Active' : 'Disabled'}
                  </div>
                </td>

                {/* Assessment value */}

                <td>
                  {result.measuredValue === null ? (
                    <span>Unavailable</span>
                  ) : (
                    <div>
                      <div>
                        {result.measuredValue} {result.unit}
                      </div>

                      <div className="mt-1 text-xs text-slate-500">
                        {result.valueSource === 'ESTIMATED' ? 'ADMD estimate' : 'Recorded value'}
                      </div>
                    </div>
                  )}
                </td>

                {/* Configured threshold */}

                <td>
                  {result.threshold} {result.unit}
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
                    {result.status.replace(/_/g, ' ')}
                  </span>
                </td>

                {/* Assessment reason */}

                <td>{result.reason}</td>
              </tr>
            ))}

            {/* Empty compliance register */}

            {results.length === 0 && (
              <tr>
                <td colSpan={6}>No applicable electrical compliance checks available.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
