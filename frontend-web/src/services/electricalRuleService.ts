
import { INITIAL_RULES } from './mockData';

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

export interface ElectricalRuleResponse {
  rules: ElectricalRule[];
  source: 'API' | 'MOCK';
  message?: string;
}

const REQUIRED_RULE_KEYS = [
  'max_span_distance_meters',
  'allow_cross_voltage_step',
  'transformer_headroom_pct',
  'max_phase_unbalance_pct',
];

export function getMockElectricalRules(): ElectricalRule[] {
  return INITIAL_RULES.map(rule => ({
    ...rule,
  }));
}

export const electricalRuleService = {
  async getRuleSnapshot(
    signal?: AbortSignal
  ): Promise<ElectricalRuleResponse> {
    try {
      const response = await fetch('/api/v1/rules', {
        signal,
        cache: 'no-store',
      });

      if (!response.ok) {
        throw new Error(
          `Failed to load electrical rules (${response.status})`
        );
      }

      const data: unknown = await response.json();

      if (!Array.isArray(data)) {
        throw new Error('Invalid electrical rule response');
      }

      const valid = data.every(
        rule =>
          rule !== null &&
          typeof rule === 'object' &&
          typeof rule.id === 'string' &&
          typeof rule.rule_code === 'string' &&
          typeof rule.rule_name === 'string' &&
          typeof rule.parameter_key === 'string' &&
          typeof rule.threshold_value === 'number' &&
          Number.isFinite(rule.threshold_value) &&
          rule.threshold_value >= 0 &&
          typeof rule.unit === 'string' &&
          typeof rule.severity === 'string' &&
          typeof rule.is_active === 'boolean'
      );

      if (!valid) {
        throw new Error(
          'Invalid electrical rule configuration'
        );
      }

      const rules = data as ElectricalRule[];

      const hasRequiredRules = REQUIRED_RULE_KEYS.every(
        key =>
          rules.some(rule => rule.parameter_key === key)
      );

      if (!hasRequiredRules) {
        throw new Error(
          'Required electrical rules are missing'
        );
      }

      return {
        rules,
        source: 'API',
      };

    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }

      console.warn(
        'Electrical rule API unavailable. Using mock rules.',
        error
      );

      return {
        rules: getMockElectricalRules(),
        source: 'MOCK',
        message:
          'Rule API unavailable. Using local demonstration rules.',
      };
    }
  },

  // Preserve compatibility with existing components.
  async getRules(
    signal?: AbortSignal
  ): Promise<ElectricalRule[]> {
    const snapshot = await this.getRuleSnapshot(signal);
    return snapshot.rules;
  },
};
