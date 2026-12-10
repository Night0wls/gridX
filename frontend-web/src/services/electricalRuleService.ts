export interface ElectricalRule {
  id: string;
  rule_code: string;
  rule_name: string;
  description: string;
  parameter_key: string;
  threshold_value: number;
  unit: string;
  severity: string;
  is_active: boolean;
}

export const electricalRuleService = {

  async getRules(
    signal?: AbortSignal
  ): Promise<ElectricalRule[]> {

    const response = await fetch(
      '/api/v1/rules',
      { signal }
    );

    if (!response.ok) {
      throw new Error(
        `Failed to load electrical rules (${response.status})`
      );
    }

    const data: unknown = await response.json();

    if (!Array.isArray(data)) {
      throw new Error(
        'Invalid electrical rule response'
      );
    }

    const valid = data.every(
      (rule) =>
        rule !== null &&
        typeof rule === 'object' &&
        typeof rule.id === 'string' &&
        typeof rule.rule_name === 'string' &&
        typeof rule.parameter_key === 'string' &&
        typeof rule.threshold_value === 'number' &&
        Number.isFinite(rule.threshold_value) &&
        typeof rule.severity === 'string' &&
        typeof rule.is_active === 'boolean'
    );

    if (!valid) {
      throw new Error(
        'Invalid electrical rule configuration'
      );
    }

    return data as ElectricalRule[];
  },

};