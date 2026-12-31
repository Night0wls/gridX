import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const { AbortController, Response } = globalThis;
const vite = await createServer({
  // Forward hooks through React so Node can spy on them during handler tests.
  plugins: [
    {
      name: 'admin-test-hooks',
      enforce: 'pre',
      transform(code, id) {
        if (id.includes('/modules/admin/'))
          return code.replace("from 'react'", "from 'test-hooks'");
      },
      resolveId(id) {
        if (id === 'test-hooks') return '\0hooks';
      },
      load(id) {
        if (id === '\0hooks')
          return `
        import React from 'react';
        export { useCallback, useMemo } from 'react';
        export const useState = (...args) => React.useState(...args);
        export const useEffect = (...args) => React.useEffect(...args);
        export const useRef = (...args) => React.useRef(...args);
      `;
      },
    },
  ],
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  esbuild: { jsx: 'automatic' },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
const admin = name =>
  vite.ssrLoadModule('/src/components/modules/admin/' + name);
const { loadAreas, declareArea, validAssignment } = await admin(
  'operationalAreas.ts'
);
const { updateUserProfile, createUser } = await admin('adminUsersApi.ts');
const { AssignedAreaSelect } = await admin('AssignedAreaSelect.tsx');
const { CreateUserDialog } = await admin('CreateUserDialog.tsx');
const { EditUserDialog } = await admin('EditUserDialog.tsx');
const token = 'test-session';
const area = {
  id: '00000000-0000-4000-8000-000000000010',
  code: 'AREA-A',
  name: 'North & West',
};
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'operator',
  email: 'operator@example.test',
  role: 'FIELD_SURVEYOR',
  assigned_area: null,
  is_active: true,
  presence: 'UNKNOWN',
  last_login: null,
  last_seen: null,
  created_at: '2026-01-01T00:00:00Z',
};
const actor = '00000000-0000-4000-8000-000000000002';
const signal = () => new AbortController().signal;
function store(value) {
  globalThis.sessionStorage.setItem(
    'gridx.session',
    JSON.stringify({ access_token: value })
  );
}
beforeEach(() => {
  const values = new Map();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, val) => values.set(key, val),
      removeItem: key => values.delete(key),
    },
  });
  store(token);
});
test('authenticated area declaration and fresh list preserve exact backend name', async t => {
  const replies = [[], area, [area]];
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(replies.shift())
  );
  assert.deepEqual(await loadAreas(token, signal()), []);
  const body = {
    code: area.code,
    name: area.name,
    province: 'Province',
    description: null,
  };
  assert.deepEqual(await declareArea(token, body, signal()), area);
  assert.deepEqual(await loadAreas(token, signal()), [area]);
  const calls = fetch.mock.calls.map(c => c.arguments);
  assert.deepEqual(
    calls.map(([, init]) => init.method ?? 'GET'),
    ['GET', 'POST', 'GET']
  );
  assert.deepEqual(JSON.parse(calls[1][1].body), body);
  for (const [url, init] of calls) {
    assert.equal(url, '/api/v1/auth/areas');
    assert.equal(init.headers.get('Authorization'), 'Bearer ' + token);
    assert.equal(init.cache, 'no-store');
  }
});
test('only actual names are valid, with optional clearing for non-engineers', () => {
  for (const role of ['AREA_ENGINEER', 'SUPER_ADMIN', 'FIELD_SURVEYOR']) {
    assert.equal(validAssignment(role, '', [area]), role !== 'AREA_ENGINEER');
    assert.equal(validAssignment(role, area.name, [area]), true);
    for (const value of [area.code, area.id, 'Other', area.name.toUpperCase()])
      assert.equal(validAssignment(role, value, [area]), false);
  }
});
test('both creation and editing render assigned-area controls with retry and required state', () => {
  const render = (component, props) =>
    renderToStaticMarkup(createElement(component, props));
  for (const component of [CreateUserDialog, EditUserDialog]) {
    const html = render(component, { token, user, currentUserId: actor });
    assert.match(html, /<select name="area"/);
    assert.match(html, /Loading operational areas/);
    assert.match(html, /No area/);
  }
  const options = { areas: [area], loading: false, failed: false };
  const html = render(AssignedAreaSelect, {
    options,
    role: 'AREA_ENGINEER',
    value: area.name,
  });
  assert.match(html, /required=""/);
  assert.match(html, /value="North &amp; West"/);
  assert.match(
    render(AssignedAreaSelect, { options: { ...options, failed: true } }),
    /Retry/
  );
});
test('reject malformed and duplicate areas', async t => {
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const value of [
    null,
    [area, area],
    [{ ...area, name: '' }],
    [{ ...area, code: null }],
  ]) {
    fetch.mock.mockImplementation(async () => Response.json(value));
    await assert.rejects(loadAreas(token, signal()), /Invalid/);
  }
});
test('cancelled area reads cannot publish results', async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    return Response.json([area]);
  });
  await assert.rejects(loadAreas(token, controller.signal), {
    name: 'AbortError',
  });
});
test('creation submits exact name or explicit null', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { assigned_area, role } = JSON.parse(init.body);
    return Response.json({ ...user, assigned_area, role });
  });
  for (const assigned_area of [area.name, null]) {
    const result = await createUser(token, {
      username: user.username,
      email: user.email,
      password: 'x'.repeat(8),
      role: assigned_area ? 'AREA_ENGINEER' : user.role,
      assigned_area,
    });
    assert.equal(result.assigned_area, assigned_area);
  }
  assert.equal(fetch.mock.callCount(), 2);
});
test('profile updates send only requested fields and distinguish null and false from omission', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_, init) =>
    Response.json({ ...user, ...JSON.parse(init.body) })
  );
  for (const change of [
    { role: 'AREA_ENGINEER', assigned_area: area.name },
    { assigned_area: null },
    { is_active: false },
  ]) {
    assert.deepEqual(await updateUserProfile(token, actor, user.id, change), {
      ...user,
      ...change,
    });
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, '/api/v1/auth/users/' + user.id);
    assert.equal(init.method, 'PUT');
    assert.equal(init.headers.get('Authorization'), 'Bearer ' + token);
    assert.deepEqual(JSON.parse(init.body), change);
  }
});
test('self edits and invalid profile fields never reach HTTP', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail());
  await assert.rejects(
    updateUserProfile(token, user.id, user.id, { is_active: false }),
    /own/
  );
  for (const change of [
    {},
    { role: 'UNKNOWN' },
    { username: 'other' },
    { assigned_area: ' ' },
    { is_active: 1 },
    { role: 'AREA_ENGINEER', assigned_area: null },
  ]) {
    await assert.rejects(
      updateUserProfile(token, actor, user.id, change),
      /Invalid/
    );
  }
  assert.equal(fetch.mock.callCount(), 0);
});
test('profile responses must match the account and saved changes', async t => {
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const value of [user, { ...user, id: actor, is_active: false }, null]) {
    fetch.mock.mockImplementation(async () => Response.json(value));
    await assert.rejects(
      updateUserProfile(token, actor, user.id, { is_active: false }),
      /Unexpected/
    );
  }
});
test('a late unauthorized profile response preserves the replacement session', async t => {
  t.mock.method(globalThis, 'fetch', async () => {
    store('replacement');
    return Response.json({}, { status: 401 });
  });
  await assert.rejects(
    updateUserProfile(token, actor, user.id, { is_active: false }),
    {
      status: 401,
    }
  );
  assert.equal(
    JSON.parse(globalThis.sessionStorage.getItem('gridx.session')).access_token,
    'replacement'
  );
});

// Replay component handlers with retained state and manually run their read effects.
function componentState(t) {
  let index;
  let state;
  const effects = [];
  t.mock.method(React, 'useState', initial => {
    const values = state;
    const slot = index++;
    if (!(slot in values)) values[slot] = initial;
    return [
      values[slot],
      next => {
        values[slot] = typeof next === 'function' ? next(values[slot]) : next;
      },
    ];
  });
  t.mock.method(React, 'useEffect', effect => effects.push(effect));
  t.mock.method(React, 'useRef', current => React.useState({ current })[0]);
  return (component, props) => {
    const values = [];
    return () => {
      state = values;
      index = 0;
      effects.length = 0;
      const tree = component(props);
      return { tree, read: effects[0] };
    };
  };
}

const tick = () => new Promise(resolve => globalThis.setImmediate(resolve));

test('deactivation requires confirmation, blocks repeat saves and reloads the directory immediately', async t => {
  const { UserDirectory } = await admin('UserDirectory.tsx');
  const mount = componentState(t);
  const confirm = t.mock.fn(() => false);
  const updated = { ...user, is_active: false };
  const refreshed = { ...updated, presence: 'OFFLINE' };
  const replies = [[user], [], updated, [refreshed]];
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(replies.shift())
  );
  globalThis.window = {
    confirm,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    clearInterval: globalThis.clearInterval,
    setInterval: t.mock.fn(),
  };
  t.after(() => {
    delete globalThis.window;
  });
  const session = UserDirectory({ accessToken: token, currentUserId: actor });
  const directory = mount(session.type, session.props);
  function findTable(node) {
    if (node?.props?.startEditing) return node;
    return React.Children.toArray(node?.props?.children)
      .map(findTable)
      .find(Boolean);
  }
  const table = () => findTable(directory().tree);
  const stop = directory().read();
  await tick();
  stop();
  table().props.startEditing(user);
  const editing = directory();
  assert.equal(editing.read(), undefined);
  assert.equal(globalThis.window.setInterval.mock.callCount(), 0);
  const dialog = mount(
    EditUserDialog,
    editing.tree.props.children.find(child => child?.type === EditUserDialog)
      .props
  );
  const cancelAreas = dialog().read();
  await tick();
  const form = () =>
    dialog().tree.props.children.find(child => child.type === 'form').props;
  const controls = form().children.props.children;
  controls
    .find(child => child?.props?.children?.[0]?.type === 'input')
    .props.children[0].props.onChange({ target: { checked: false } });
  const submit = () => form().onSubmit({ preventDefault() {} });
  await submit();
  assert.match(confirm.mock.calls[0].arguments[0], /operator/);
  assert.equal(fetch.mock.callCount(), 2);
  confirm.mock.mockImplementation(() => true);
  await Promise.all([submit(), submit()]);
  assert.equal(confirm.mock.callCount(), 2);
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(JSON.parse(fetch.mock.calls[2].arguments[1].body), {
    is_active: false,
  });
  cancelAreas();
  const cleanup = directory().read();
  await tick();
  cleanup();
  assert.match(fetch.mock.calls[3].arguments[0], /\/auth\/users$/);
  assert.deepEqual(table().props.filteredUsers, [refreshed]);
});

function controlsOf(node, type) {
  if (!node?.props) return [];
  if (node.type === type) return [node.props];
  return React.Children.toArray(node.props.children).flatMap(child =>
    controlsOf(child, type)
  );
}

const submitEvent = { preventDefault() {} };

for (const [scenario, assigned_area, is_active, failed] of [
  ['legacy assignment', 'Historical zone', true, false],
  ['missing assignment', null, false, false],
  ['area request failure', area.name, true, true],
]) {
  test('status-only edit preserves ' + scenario, async t => {
    const account = {
      ...user,
      role: 'AREA_ENGINEER',
      assigned_area,
      is_active,
    };
    const updated = { ...account, is_active: !is_active };
    const onSaved = t.mock.fn();
    const fetch = t.mock.method(globalThis, 'fetch', async (_, init) =>
      init.method === 'PUT'
        ? Response.json(updated)
        : Response.json([], { status: failed ? 503 : 200 })
    );
    globalThis.window = { confirm: () => true };
    t.after(() => {
      delete globalThis.window;
    });
    const render = componentState(t)(EditUserDialog, {
      user: account,
      token,
      currentUserId: actor,
      onSaved,
    });
    const cancel = render().read();
    await tick();
    controlsOf(render().tree, 'input')[0].onChange({
      target: { checked: !is_active },
    });
    const form = controlsOf(render().tree, 'form')[0];
    assert.equal(form.noValidate, true);
    await form.onSubmit(submitEvent);
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body), {
      is_active: !is_active,
    });
    assert.deepEqual(onSaved.mock.calls[0].arguments, [updated]);
    cancel();
  });
}

test('an activation cannot bypass validation for promotion or changed areas', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json([area])
  );
  const render = componentState(t)(EditUserDialog, {
    user: { ...user, is_active: false },
    token,
    currentUserId: actor,
  });
  const cancel = render().read();
  await tick();
  const control = type => controlsOf(render().tree, type)[0];
  control('input').onChange({ target: { checked: true } });
  control(AssignedAreaSelect).onChange('Unregistered');
  await control('form').onSubmit(submitEvent);
  control(AssignedAreaSelect).onChange('');
  control('select').onChange({ target: { value: 'AREA_ENGINEER' } });
  assert.equal(control('form').noValidate, false);
  await control('form').onSubmit(submitEvent);
  assert.equal(fetch.mock.callCount(), 1);
  cancel();
});

for (const path of ['users', 'areas']) {
  for (const replaced of [false, true]) {
    test(
      'combined modal ' +
        path +
        (replaced ? ' ignores stale denial' : ' propagates denial'),
      async t => {
        const { CreateUserAndAreaModal } = await admin(
          'CreateUserAndAreaModal.tsx'
        );
        const onDenied = t.mock.fn();
        const fetch = t.mock.method(globalThis, 'fetch', async (_, init) => {
          if (init.method !== 'POST') return Response.json([area]);
          if (replaced) store('replacement');
          return Response.json({ detail: 'Forbidden' }, { status: 403 });
        });
        const render = componentState(t)(CreateUserAndAreaModal, {
          accessToken: token,
          isOpen: true,
          onDenied,
        });
        const cancel = render().read();
        await tick();
        const controls = type => controlsOf(render().tree, type);
        if (path === 'users') {
          controls('button')
            .find(button => button.children === '1. Add User Account')
            .onClick();
          controls(AssignedAreaSelect)[0].onChange(area.name);
        }
        const values =
          path === 'users'
            ? [user.username, user.email, 'test-only-password']
            : [area.code, 'Province', area.name];
        controls('input').forEach((input, i) =>
          input.onChange({ target: { value: values[i] } })
        );
        await controls('form')[0].onSubmit(submitEvent);
        assert.equal(fetch.mock.callCount(), 2);
        const [url, init] = fetch.mock.calls[1].arguments;
        assert.ok(url.endsWith('/auth/' + path));
        assert.equal(init.method, 'POST');
        assert.equal(onDenied.mock.callCount(), replaced ? 0 : 1);
        assert.equal(
          JSON.parse(globalThis.sessionStorage.getItem('gridx.session'))
            .access_token,
          replaced ? 'replacement' : token
        );
        cancel();
      }
    );
  }
}

test('area creation trims fields and omits empty provinces from the HTTP body', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(area)
  );
  const expected = { code: area.code, name: area.name, description: null };
  for (const province of [undefined, '', ' ', '   ', '  North Province  ']) {
    await declareArea(
      token,
      {
        ...expected,
        code: ' area-a ',
        name: '  North & West  ',
        province,
      },
      signal()
    );
    assert.deepEqual(
      JSON.parse(fetch.mock.calls.at(-1).arguments[1].body),
      province?.trim() ? { ...expected, province: 'North Province' } : expected
    );
  }
});

test('invalid trimmed area fields fail before any request', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(area)
  );
  const body = { code: area.code, name: area.name, description: null };
  for (const [field, invalid, message] of [
    ['code', ['   ', ' ab ', 'A B', 'A_1', 'A'.repeat(31)], /area code/],
    ['name', ['   ', ' ab ', 'N'.repeat(101)], /area name/],
    ['province', [' a ', 'P'.repeat(101)], /province/],
  ]) {
    for (const value of invalid)
      await assert.rejects(
        declareArea(token, { ...body, [field]: value }, signal()),
        message
      );
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('area form allows a blank or whitespace-only province', async () => {
  const { CreateUserAndAreaModal } = await admin('CreateUserAndAreaModal.tsx');
  const html = renderToStaticMarkup(
    createElement(CreateUserAndAreaModal, { accessToken: token, isOpen: true })
  );
  assert.match(html, /Distribution Province \(optional\)/);
  const province = html.match(
    /<input[^>]*placeholder="Leave blank for default"[^>]*>/
  )?.[0];
  assert.ok(province);
  assert.doesNotMatch(province, /required|minlength/i);
});
