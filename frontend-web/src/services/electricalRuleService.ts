import type { ElectricalRule } from '../types';
import { sessionRequest } from '../components/auth/sessionValidation';
import { ApiHttpError, readStoredAccessToken } from './http';

export type { ElectricalRule };
export interface RuleResponse extends ElectricalRule {
  updated_at: string;
}

type OptionalFields = 'description' | 'unit' | 'severity' | 'is_active';
export type CreateRule = Omit<ElectricalRule, 'id' | OptionalFields> &
  Partial<Pick<ElectricalRule, OptionalFields>>;

const mutable = [
  'threshold_value',
  'severity',
  'is_active',
  'rule_name',
  'description',
] as const;
export type RuleUpdate = Partial<
  Pick<ElectricalRule, (typeof mutable)[number]>
>;

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const code = /^R-[A-Z0-9-]+$/;
const text = (value: unknown, max: number, min = 1) =>
  typeof value === 'string' &&
  Array.from(value).length <= max &&
  (!min || value.trim().length > 0);

export function validateRuleInput(
  input: CreateRule | RuleUpdate,
  mode: 'create' | 'update'
) {
  const data: Record<string, unknown> = input;
  const keys = Object.keys(input);
  const creating = mode === 'create';
  const allowed: readonly string[] = creating
    ? [...mutable, 'rule_code', 'parameter_key', 'unit']
    : mutable;
  if (!keys.length || keys.some(key => !allowed.includes(key)))
    throw new Error('Send only editable rule fields.');
  if (creating) {
    if (!text(data.rule_code, 30) || !code.test(String(data.rule_code)))
      throw new Error(
        'Use R- followed by uppercase letters, numbers or hyphens (30 characters maximum).'
      );
    if (!text(data.parameter_key, 50))
      throw new Error('Enter a parameter key of 1–50 characters.');
    if ('unit' in data && !text(data.unit, 30, 0))
      throw new Error('Unit must be at most 30 characters.');
  }
  if ((creating || 'rule_name' in data) && !text(data.rule_name, 100))
    throw new Error('Enter a rule name of 1–100 characters.');
  if (
    (creating || 'threshold_value' in data) &&
    (typeof data.threshold_value !== 'number' ||
      !Number.isFinite(data.threshold_value) ||
      data.threshold_value < 0)
  )
    throw new Error('Enter a finite threshold of zero or greater.');
  if (
    'severity' in data &&
    data.severity !== 'BLOCK_ERROR' &&
    data.severity !== 'WARNING_NOTICE'
  )
    throw new Error('Invalid rule severity.');
  if ('description' in data && typeof data.description !== 'string')
    throw new Error('Invalid description.');
  if ('is_active' in data && typeof data.is_active !== 'boolean')
    throw new Error('Invalid activation status.');
}

function parseRule(value: unknown): RuleResponse {
  const invalid = new Error('Invalid electrical rule response.');
  if (!value || typeof value !== 'object') throw invalid;
  const { id, updated_at, ...fields } = value as RuleResponse;
  if (
    typeof id !== 'string' ||
    !uuid.test(id) ||
    typeof updated_at !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(updated_at) ||
    !Number.isFinite(Date.parse(updated_at)) ||
    !['unit', 'description', 'severity', 'is_active'].every(key =>
      Object.prototype.hasOwnProperty.call(fields, key)
    )
  )
    throw invalid;
  try {
    validateRuleInput(fields, 'create');
  } catch {
    throw invalid;
  }
  return { id, updated_at, ...fields };
}

function path(id: string) {
  if (!uuid.test(id) && !(code.test(id) && id.length <= 30))
    throw new Error('Invalid rule identifier.');
  return '/rules/' + encodeURIComponent(id);
}

async function request(
  token: string,
  url: string,
  signal?: AbortSignal,
  method = 'GET',
  body?: CreateRule | RuleUpdate
) {
  const timeout = AbortSignal.timeout(10000);
  return sessionRequest<unknown>(token, url, {
    method,
    body,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

export async function listRules(token: string, signal?: AbortSignal) {
  const data = await request(token, '/rules', signal);
  if (!Array.isArray(data)) throw new Error('Invalid electrical rules list.');
  const rules = data.map(parseRule);
  for (const key of ['id', 'rule_code', 'parameter_key'] as const) {
    if (new Set(rules.map(r => r[key])).size !== rules.length)
      throw new Error('Duplicate electrical rule identity.');
  }
  return rules;
}

export async function getRule(token: string, id: string, signal?: AbortSignal) {
  const rule = parseRule(await request(token, path(id), signal));
  if (rule.id.toLowerCase() !== id.toLowerCase() && rule.rule_code !== id)
    throw new Error('Unexpected rule identity.');
  return rule;
}

export function ruleChanges(rule: RuleResponse, draft: RuleUpdate): RuleUpdate {
  return Object.fromEntries(
    mutable
      .filter(key => key in draft && rule[key] !== draft[key])
      .map(key => [key, draft[key]])
  );
}

const uncertain =
  'Could not confirm the save. Refresh rules and check the stored value before retrying.';

async function mutate(
  token: string,
  body: CreateRule | RuleUpdate,
  signal?: AbortSignal,
  original?: RuleResponse
) {
  validateRuleInput(body, original ? 'update' : 'create');
  try {
    const result = parseRule(
      await request(
        token,
        original ? path(original.id) : '/rules',
        signal,
        original ? 'PUT' : 'POST',
        body
      )
    );
    if (
      (original &&
        (result.id !== original.id ||
          result.rule_code !== original.rule_code ||
          result.parameter_key !== original.parameter_key ||
          result.unit !== original.unit)) ||
      Object.entries(body).some(
        ([field, value]) => result[field as keyof RuleResponse] !== value
      )
    )
      throw new Error(uncertain);
    return result;
  } catch (error) {
    if (
      signal?.aborted ||
      (error instanceof ApiHttpError && error.status < 500)
    )
      throw error;
    throw Object.assign(new Error(uncertain), { cause: error });
  }
}

export function createRule(
  token: string,
  data: CreateRule,
  signal?: AbortSignal
) {
  return mutate(token, data, signal);
}
export function updateRule(
  token: string,
  rule: RuleResponse,
  changes: RuleUpdate,
  signal?: AbortSignal
) {
  return mutate(token, changes, signal, rule);
}

export function ruleError(error: unknown) {
  if (error instanceof ApiHttpError) {
    if (error.status === 404)
      return 'Rule no longer exists. Refresh the rules.';
    if (error.status === 409)
      return 'The rule code or parameter key is already in use.';
    return error.detail;
  }
  if (error instanceof TypeError || error instanceof DOMException)
    return 'Cannot load electrical rules. Check your connection and retry.';
  return error instanceof Error
    ? error.message
    : 'Unable to load electrical rules.';
}

export function activeBlockingCount(rules: ElectricalRule[]) {
  return rules.filter(r => r.is_active && r.severity === 'BLOCK_ERROR').length;
}

// Maintenance requires a subset of the catalog. Admin must still see incomplete catalogs.
const requiredKeys = [
  'max_span_distance_meters',
  'allow_cross_voltage_step',
  'transformer_headroom_pct',
  'max_phase_unbalance_pct',
];
export interface ElectricalRuleResponse {
  rules: RuleResponse[];
  source: 'API';
}
async function getRuleSnapshot(
  signal?: AbortSignal
): Promise<ElectricalRuleResponse> {
  const token = readStoredAccessToken();
  if (!token) throw new Error('Sign in to retrieve electrical rules.');
  try {
    const rules = await listRules(token, signal);
    const missing = requiredKeys.filter(
      key => !rules.some(rule => rule.parameter_key === key)
    );
    if (missing.length)
      throw new Error('Missing maintenance rules: ' + missing.join(', '));
    return { rules, source: 'API' };
  } catch (error) {
    if (signal?.aborted || error instanceof ApiHttpError) throw error;
    throw Object.assign(new Error(ruleError(error)), { cause: error });
  }
}
export const electricalRuleService = {
  getRuleSnapshot,
  async getRules(signal?: AbortSignal) {
    return (await getRuleSnapshot(signal)).rules;
  },
};
