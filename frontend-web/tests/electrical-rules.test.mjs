import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  esbuild: { jsx: 'automatic' },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
const api = await vite.ssrLoadModule('/src/services/electricalRuleService.ts');
const admin = name =>
  vite.ssrLoadModule('/src/components/modules/admin/' + name);
const { ElectricalRuleCard, draftChanges } = await admin(
  'ElectricalRuleCard.tsx'
);
const { insertRule } = await admin('ElectricalRuleConfigurator.tsx');
const { CreateElectricalRuleDialog } = await admin(
  'CreateElectricalRuleDialog.tsx'
);
const { createRuleSubmission } = await admin('useRuleSubmission.ts');
const token = 'test-only';
const { Response, AbortController } = globalThis;
const json = (data, status = 200) => Response.json(data, { status });
const seeds = [
  ['R-MAX-SPAN-45M', 'max_span_distance_meters', 45],
  ['R-MAX-VDROP-6PCT', 'max_voltage_drop_pct', 6],
  ['R-VOLT-MATCH', 'allow_cross_voltage_step', 0],
  ['R-TRANS-HEADROOM-80', 'transformer_headroom_pct', 80],
  ['R-PHASE-UNBALANCE-15', 'max_phase_unbalance_pct', 15],
  ['R-SYNC-OFFSET-3M', 'spatial_conflict_tolerance_meters', 3],
].map(([rule_code, parameter_key, threshold_value], i) => ({
  id: '00000000-0000-4000-8000-00000000000' + i,
  rule_code,
  parameter_key,
  threshold_value,
  rule_name: 'Rule ' + i,
  description: '',
  unit: '',
  severity: i < 3 ? 'BLOCK_ERROR' : 'WARNING_NOTICE',
  is_active: true,
  updated_at: '2026-12-24T08:00:00Z',
}));
const rule = seeds[0];
const body = {
  rule_code: 'R-EXAMPLE',
  parameter_key: 'example',
  rule_name: 'Example',
  threshold_value: 0.25,
};
const created = {
  ...rule,
  ...body,
  id: '10000000-0000-4000-8000-000000000001',
};
const render = (component, props) =>
  renderToStaticMarkup(createElement(component, props));
function store(value) {
  globalThis.sessionStorage.setItem(
    'gridx.session',
    JSON.stringify({
      access_token: value,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    })
  );
}
beforeEach(() => {
  const values = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
  });
  store(token);
});

test('authenticated catalog and detail lookups by UUID and rule code', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async path =>
    json(path.endsWith('/rules') ? seeds : rule)
  );
  assert.deepEqual(await api.listRules(token), seeds);
  for (const id of [rule.id, rule.rule_code])
    assert.deepEqual(await api.getRule(token, id), rule);
  assert.deepEqual(
    fetch.mock.calls.map(c => c.arguments[0]),
    [
      '/api/v1/rules',
      '/api/v1/rules/' + rule.id,
      '/api/v1/rules/' + rule.rule_code,
    ]
  );
  for (const call of fetch.mock.calls)
    assert.equal(
      call.arguments[1].headers.get('Authorization'),
      'Bearer ' + token
    );
});

test('empty catalog is valid for administration but insufficient for maintenance', async t => {
  t.mock.method(globalThis, 'fetch', async () => json([]));
  assert.deepEqual(await api.listRules(token), []);
  await assert.rejects(
    api.electricalRuleService.getRuleSnapshot(),
    /Missing maintenance rules/
  );
});

test('maintenance uses authenticated snapshots and preserves disabled rules', async t => {
  const data = seeds.map(r => ({ ...r, is_active: false }));
  const request = t.mock.method(globalThis, 'fetch', async () => json(data));
  assert.deepEqual(await api.electricalRuleService.getRuleSnapshot(), {
    source: 'API',
    rules: data,
  });
  assert.deepEqual(await api.electricalRuleService.getRules(), data);
  assert.equal(
    request.mock.calls[0].arguments[1].headers.get('Authorization'),
    'Bearer ' + token
  );
});

test('missing authentication, transport failures and invalid data never substitute fixtures', async t => {
  let failure = () => {
    throw new TypeError('offline');
  };
  const request = t.mock.method(globalThis, 'fetch', async () => failure());
  await assert.rejects(
    api.electricalRuleService.getRuleSnapshot(),
    /connection/
  );
  failure = () => json([{ ...rule, id: 'r-001' }]);
  await assert.rejects(api.electricalRuleService.getRules(), /Invalid/);
  globalThis.sessionStorage.removeItem('gridx.session');
  await assert.rejects(api.electricalRuleService.getRules(), /Sign in/);
  assert.equal(request.mock.callCount(), 2);
});

test('response validation rejects malformed and duplicate identities', async t => {
  let result;
  t.mock.method(globalThis, 'fetch', async () => json(result));
  for (const bad of [
    { updated_at: undefined },
    { updated_at: 'yesterday' },
    { id: 'bad' },
    { rule_code: 'bad' },
    { threshold_value: -1 },
    { severity: 'bad' },
    { description: null },
    { unit: undefined },
    { is_active: 'yes' },
    { threshold_value: '1' },
  ]) {
    result = [{ ...rule, ...bad }];
    await assert.rejects(api.listRules(token), /Invalid/);
  }
  for (const field of ['id', 'rule_code', 'parameter_key']) {
    result = [rule, { ...seeds[1], [field]: rule[field] }];
    await assert.rejects(api.listRules(token), /Duplicate/);
  }
  result = created;
  await assert.rejects(api.getRule(token, rule.id), /identity/);
});

test('creation validates the 201 record and inserts it in code order', async t => {
  const post = t.mock.method(globalThis, 'fetch', async () =>
    json(created, 201)
  );
  const result = await api.createRule(token, body);
  assert.deepEqual(result, created);
  const [url, opts] = post.mock.calls[0].arguments;
  assert.equal(url, '/api/v1/rules');
  assert.equal(opts.method, 'POST');
  assert.deepEqual(JSON.parse(opts.body), body);
  const sorted = insertRule(seeds, result);
  assert.deepEqual(
    sorted.map(r => r.rule_code),
    [...seeds, result].map(r => r.rule_code).sort()
  );
  assert.throws(() => insertRule(sorted, result), /duplicate/);
});

test('creation rejects invalid fields before transport', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => json(created));
  for (const bad of [
    { rule_code: 'R-lower' },
    { rule_code: 'R-' + 'A'.repeat(29) },
    { parameter_key: '' },
    { parameter_key: 'k'.repeat(51) },
    { rule_name: 'n'.repeat(101) },
    { threshold_value: NaN },
    { threshold_value: Infinity },
    { threshold_value: -1 },
    { unit: 'x'.repeat(31) },
    { severity: 'WARN' },
    { description: null },
    { is_active: 1 },
    { id: created.id },
  ]) {
    await assert.rejects(api.createRule(token, { ...body, ...bad }));
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('partial update preserves false, zero and empty description and excludes unchanged values', async t => {
  const original = { ...rule, description: 'before' };
  const edits = {
    rule_name: rule.rule_name,
    description: '',
    is_active: false,
    threshold_value: '0',
  };
  const changes = draftChanges(original, edits);
  assert.deepEqual(changes, {
    description: '',
    is_active: false,
    threshold_value: 0,
  });
  const result = {
    ...original,
    ...changes,
    updated_at: '2026-12-24T09:00:00Z',
  };
  const put = t.mock.method(globalThis, 'fetch', async () => json(result));
  assert.deepEqual(await api.updateRule(token, original, changes), result);
  const [url, opts] = put.mock.calls[0].arguments;
  assert.equal(url, '/api/v1/rules/' + rule.id);
  assert.equal(opts.method, 'PUT');
  assert.deepEqual(JSON.parse(opts.body), changes);
});

test('immutable fields, null, blank threshold and no-op drafts cannot be submitted', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => json(rule));
  for (const key of ['id', 'rule_code', 'parameter_key', 'unit', 'updated_at'])
    await assert.rejects(api.updateRule(token, rule, { [key]: rule[key] }));
  for (const draft of [
    { threshold_value: '' },
    { rule_name: rule.rule_name },
    { description: null },
    { rule_name: ' ' },
  ]) {
    await assert.rejects(
      api.updateRule(token, rule, draftChanges(rule, draft))
    );
  }
  assert.equal(request.mock.callCount(), 0);
});

test('uncertain writes never fabricate success or automatically retry', async t => {
  const responses = [
    () => json(rule, 201),
    () => json({ ...created, description: 'new' }),
    () => json({}, 500),
    () => new Response('{'),
    () => {
      throw new TypeError('offline');
    },
  ];
  const request = t.mock.method(globalThis, 'fetch', async () =>
    responses.shift()()
  );
  await assert.rejects(api.createRule(token, body), /confirm/);
  for (let i = 0; i < 4; i++)
    await assert.rejects(
      api.updateRule(token, rule, { description: 'new' }),
      /confirm/
    );
  assert.equal(request.mock.callCount(), 5);
});

for (const [status, error_code, clears, detail] of [
  [401, 'AUTH_TOKEN_EXPIRED', true, /denied/],
  [403, 'AUTH_ACCOUNT_DISABLED', true, /denied/],
  [403, 'RBAC_PERMISSION_DENIED', false, /denied/],
  [404, 'ENTITY_NOT_FOUND', false, /no longer/],
  [409, 'ENTITY_CONFLICT', false, /already/],
  [422, 'VALIDATION_ERROR', false, /invalid threshold/],
]) {
  test('rules handle ' + error_code, async t => {
    t.mock.method(globalThis, 'fetch', async () =>
      json(
        {
          error_code,
          detail:
            status === 422
              ? [{ loc: ['body', 'threshold_value'], msg: 'invalid threshold' }]
              : 'denied',
        },
        status
      )
    );
    const operation =
      status === 409
        ? api.createRule(token, body)
        : api.updateRule(token, rule, { threshold_value: 5 });
    await assert.rejects(operation, err => {
      assert.equal(err.status, status);
      assert.match(api.ruleError(err), detail);
      return true;
    });
    assert.equal(
      globalThis.sessionStorage.getItem('gridx.session') === null,
      clears
    );
  });
}

test('late 401 and cancelled refresh cannot invalidate a replacement or overwrite current results', async t => {
  let resolve;
  t.mock.method(
    globalThis,
    'fetch',
    () => new Promise(done => (resolve = done))
  );
  const signal = new AbortController();
  const first = api.listRules(token, signal.signal);
  signal.abort();
  resolve(json([rule]));
  await assert.rejects(first, { name: 'AbortError' });
  const second = api.listRules(token);
  store('new');
  resolve(json({}, 401));
  await assert.rejects(second);
  assert.equal(
    JSON.parse(globalThis.sessionStorage.getItem('gridx.session')).access_token,
    'new'
  );
});

test('a repeated submit is ignored and cancellation prevents late UI changes', async () => {
  const gate = createRuleSubmission();
  let calls = 0,
    success = 0,
    finish;
  const send = () => {
    calls++;
    return new Promise(done => (finish = done));
  };
  const run = () =>
    gate.run(
      send,
      () => success++,
      assert.fail,
      () => {}
    );
  const first = run();
  await run();
  assert.equal(calls, 1);
  finish(rule);
  await first;
  assert.equal(success, 1);
  const second = run();
  gate.cancel();
  finish(rule);
  await second;
  assert.equal(success, 1);
});

for (const record of [...seeds, created]) {
  test('threshold editor for ' + record.parameter_key, () => {
    const html = render(ElectricalRuleCard, { rule: record, edits: {} });
    assert.match(html, /datetime="2026-12-24/i);
    assert.ok(
      html.includes(record.rule_code) && html.includes(record.parameter_key)
    );
    if (record.parameter_key === 'allow_cross_voltage_step') {
      assert.match(html, /Require voltage matching" aria-checked="true"/);
      const changed = render(ElectricalRuleCard, {
        rule: record,
        edits: { threshold_value: '1' },
      });
      assert.match(changed, /Require voltage matching" aria-checked="false"/);
      assert.deepEqual(draftChanges(record, { threshold_value: '1' }), {
        threshold_value: 1,
      });
    } else {
      assert.match(html, /type="number" step="any" min="0"/);
      assert.deepEqual(draftChanges(record, { threshold_value: '1.35' }), {
        threshold_value: 1.35,
      });
    }
  });
}

test('draft remains visible across saved-record rerenders and cancel restores saved values', () => {
  const edits = {
    rule_name: 'Draft',
    description: 'pending',
    threshold_value: '8.25',
  };
  const saved = { ...rule, rule_name: 'Other', is_active: false };
  const html = render(ElectricalRuleCard, { rule: saved, edits });
  assert.match(html, /value="Draft"/);
  assert.match(html, /Unsaved changes/);
  assert.match(html, /value="8.25"/);
  assert.doesNotMatch(
    render(ElectricalRuleCard, { rule: saved, edits: {} }),
    /Unsaved changes/
  );
});

test('active blocking count excludes disabled and warning rules', () => {
  assert.equal(
    api.activeBlockingCount([...seeds, { ...rule, is_active: false }]),
    3
  );
});

test('creation dialog includes all fields, accessible name and enforcement notice', () => {
  const html = render(CreateElectricalRuleDialog, { accessToken: token });
  assert.match(html, /aria-labelledby="create-rule"/);
  for (const field of [
    ...Object.keys(body),
    'description',
    'is_active',
    'severity',
    'unit',
  ])
    assert.ok(html.includes('name="' + field + '"'));
  assert.match(html, /only when a service reads/);
});
