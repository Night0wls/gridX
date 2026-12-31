import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const { Response, Event, EventTarget, AbortController, setImmediate } =
  globalThis;

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  envFile: false,
  esbuild: { jsx: 'automatic' },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());
const load = path => vite.ssrLoadModule('/src/' + path);
const { saveSession, loadSession } = await load('services/authService.ts');
const { verifySession, InvalidSession } = await load(
  'components/auth/sessionValidation.ts'
);
const { createSessionLifecycle } = await load(
  'components/auth/useSessionLifecycle.ts'
);
const { startHeartbeat } = await load('hooks/useHeartbeat.ts');
const admin = 'components/modules/admin/';
const { getUsers, createUser, updateUserRole, adminError, validateCreation } =
  await load(admin + 'adminUsersApi.ts');
const { AdminPermissionMatrix } = await load(
  admin + 'AdminPermissionMatrix.tsx'
);
const { UserDirectoryTable } = await load(admin + 'UserDirectoryTable.tsx');
const { CreateUserDialog } = await load(admin + 'CreateUserDialog.tsx');
const user = {
  id: '00000000-0000-0000-0000-000000000001',
  username: 'engineer',
  email: 'engineer@example.test',
  role: 'AREA_ENGINEER',
  is_active: true,
  assigned_area: null,
  created_at: '2026-01-01T00:00:00Z',
  last_login: null,
  last_seen: null,
  presence: 'UNKNOWN',
};
const otherId = '00000000-0000-0000-0000-000000000002';
const session = {
  user_id: user.id,
  username: 'old',
  role: 'SUPER_ADMIN',
  access_token: 'test-session',
  token_type: 'bearer',
  expires_at: new Date(Date.now() + 3600000).toISOString(),
};
const token = session.access_token;
const body = {
  assigned_area: 'Test area',
  username: user.username,
  email: user.email,
  role: user.role,
  password: 'x'.repeat(8),
};
const json = (value, status = 200) => Response.json(value, { status });
const wait = () => new Promise(resolve => setImmediate(resolve));
beforeEach(() => {
  const storage = new Map();
  globalThis.sessionStorage = {
    getItem: k => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: k => storage.delete(k),
  };
  saveSession(session);
});

for (const role of ['SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR']) {
  test(
    'me reconciles server identity and preserves credentials for ' + role,
    async t => {
      const request = t.mock.method(globalThis, 'fetch', async () =>
        json({ ...user, role })
      );
      const states = [];
      const lifecycle = createSessionLifecycle(state => states.push(state));
      t.after(lifecycle.cancel);
      await lifecycle.validate(loadSession());
      const [url, options] = request.mock.calls[0].arguments;
      assert.equal(url, '/api/v1/auth/me');
      assert.equal(options.headers.get('Authorization'), 'Bearer ' + token);
      assert.deepEqual(
        states.map(s => s.status),
        ['checking', 'authenticated']
      );
      assert.deepEqual(loadSession(), {
        ...session,
        username: user.username,
        role,
      });
      assert.deepEqual(states.at(-1).session, loadSession());
    }
  );
}

test('rejects inactive, mismatched and malformed current users and expired candidates', async t => {
  let result;
  const requests = t.mock.method(globalThis, 'fetch', async () => json(result));
  for (const change of [
    { is_active: false },
    { id: otherId },
    { role: 'ROOT' },
    { presence: 'MAYBE' },
    { created_at: null },
    { last_seen: 42 },
    { assigned_area: undefined },
    { username: '' },
    { email: 'invalid' },
  ]) {
    result = { ...user, ...change };
    await assert.rejects(verifySession(session), InvalidSession);
  }
  await assert.rejects(
    verifySession({ ...session, expires_at: '2000-01-01T00:00:00Z' }),
    InvalidSession
  );
  assert.equal(requests.mock.callCount(), 9);
});

for (const status of [401, 403]) {
  test('me denial signs out on ' + status, async t => {
    t.mock.method(globalThis, 'fetch', async () => json({}, status));
    let state;
    const lifecycle = createSessionLifecycle(s => (state = s));
    t.after(lifecycle.cancel);
    await lifecycle.validate(session);
    assert.equal(state.status, 'signedOut');
    assert.equal(loadSession(), null);
  });
}

test('unavailable verification blocks protected state and supports retry', async t => {
  let online = false;
  t.mock.method(globalThis, 'fetch', async () =>
    online ? json(user) : json({}, 503)
  );
  let state;
  const lifecycle = createSessionLifecycle(s => (state = s));
  t.after(lifecycle.cancel);
  await lifecycle.validate(session);
  assert.deepEqual(state, { status: 'unavailable', session: null });
  online = true;
  await lifecycle.retry();
  assert.equal(state.status, 'authenticated');
});

test('late verification cannot restore logout or clear a replacement login', async t => {
  let respond;
  t.mock.method(
    globalThis,
    'fetch',
    () => new Promise(resolve => (respond = resolve))
  );
  let state;
  const lifecycle = createSessionLifecycle(s => (state = s));
  t.after(lifecycle.cancel);
  const first = lifecycle.validate(session);
  lifecycle.logout();
  respond(json(user));
  await first;
  assert.equal(loadSession(), null);
  assert.equal(state.status, 'signedOut');
  const second = lifecycle.validate(session);
  saveSession({ ...session, access_token: 'replacement' });
  respond(json({}, 401));
  await second;
  assert.equal(loadSession().access_token, 'replacement');
});

test('malformed storage and expired storage are discarded', () => {
  globalThis.sessionStorage.setItem('gridx.session', '{');
  assert.equal(loadSession(), null);
  saveSession({ ...session, expires_at: 'invalid' });
  assert.equal(loadSession(), null);
  assert.equal(globalThis.sessionStorage.getItem('gridx.session'), null);
});

function heartbeat(t, fetch) {
  const listeners = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    visibilityState: 'hidden',
  });
  let tick, timeout;
  globalThis.window = Object.assign(listeners, {
    setInterval(fn, ms) {
      assert.equal(ms, 30000);
      tick = fn;
      return 1;
    },
    clearInterval() {
      tick = null;
    },
    setTimeout(fn, ms) {
      assert.equal(ms, 8000);
      timeout = fn;
      return 2;
    },
    clearTimeout() {
      timeout = null;
    },
  });
  const calls = t.mock.method(globalThis, 'fetch', fetch);
  const stop = startHeartbeat(token);
  t.after(() => {
    stop();
    delete globalThis.window;
    delete globalThis.document;
  });
  return {
    calls,
    stop,
    tick: () => tick?.(),
    timeout: () => timeout?.(),
    stopped: () => !tick,
  };
}

test('heartbeat sends immediately, on interval, visibility and online, handles 204 and cleanup', async t => {
  const h = heartbeat(t, async () => new Response(null, { status: 204 }));
  await wait();
  const [url, options] = h.calls.mock.calls[0].arguments;
  assert.equal(url, '/api/v1/auth/heartbeat');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.get('Authorization'), 'Bearer ' + token);
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(h.calls.mock.callCount(), 1);
  h.tick();
  await wait();
  globalThis.document.visibilityState = 'visible';
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  await wait();
  globalThis.window.dispatchEvent(new Event('online'));
  await wait();
  h.stop();
  h.tick();
  globalThis.window.dispatchEvent(new Event('online'));
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(h.calls.mock.callCount(), 4);
});

test('heartbeat prevents overlap, aborts on timeout, retries and cancels on cleanup', async t => {
  const h = heartbeat(
    t,
    (_, options) =>
      new Promise((_, reject) =>
        options.signal.addEventListener('abort', () =>
          reject(options.signal.reason)
        )
      )
  );
  h.tick();
  assert.equal(h.calls.mock.callCount(), 1);
  h.timeout();
  await wait();
  assert.equal(h.calls.mock.calls[0].arguments[1].signal.aborted, true);
  h.tick();
  h.stop();
  await wait();
  assert.equal(h.calls.mock.calls[1].arguments[1].signal.aborted, true);
});

for (const [status, error_code, cleared] of [
  [401, 'AUTH_TOKEN_EXPIRED', true],
  [403, 'AUTH_ACCOUNT_DISABLED', true],
  [403, 'RBAC_PERMISSION_DENIED', false],
]) {
  test('heartbeat stops on ' + error_code, async t => {
    const h = heartbeat(t, async () => json({ error_code }, status));
    await wait();
    assert.ok(h.stopped());
    assert.equal(loadSession() === null, cleared);
  });
}
test('late heartbeat 401 leaves a newer session intact', async t => {
  let respond;
  heartbeat(t, () => new Promise(resolve => (respond = resolve)));
  saveSession({ ...session, access_token: 'replacement' });
  respond(json({}, 401));
  await wait();
  assert.equal(loadSession().access_token, 'replacement');
});

test('directory list, creation and role update use the correct paths, payloads and returned accounts', async t => {
  const promoted = { ...user, role: 'SUPER_ADMIN' };
  const created = { ...user, assigned_area: body.assigned_area };
  const replies = [json([user]), json(created, 201), json(promoted)];
  const requests = t.mock.method(globalThis, 'fetch', async () =>
    replies.shift()
  );
  assert.deepEqual(await getUsers(token), [user]);
  assert.deepEqual(await createUser(token, body), created);
  assert.deepEqual(
    await updateUserRole(token, otherId, user.id, promoted.role),
    promoted
  );
  const calls = requests.mock.calls.map(call => call.arguments);
  assert.deepEqual(
    calls.map(([url, opt]) => [url, opt.method ?? 'GET']),
    [
      ['/api/v1/auth/users', 'GET'],
      ['/api/v1/auth/users', 'POST'],
      ['/api/v1/auth/users/' + user.id + '/role', 'PUT'],
    ]
  );
  for (const [, opt] of calls)
    assert.equal(opt.headers.get('Authorization'), 'Bearer ' + token);
  assert.deepEqual(JSON.parse(calls[1][1].body), body);
  assert.deepEqual(JSON.parse(calls[2][1].body), { role: promoted.role });
});

test('reject self-edit, malformed directory and mismatched mutation responses', async t => {
  const results = [
    json([user, user]),
    json([{ ...user, last_login: 42 }]),
    json({ ...user, id: otherId }),
    json({ ...user, username: 'wrong' }),
  ];
  const requests = t.mock.method(globalThis, 'fetch', async () =>
    results.shift()
  );
  await assert.rejects(
    updateUserRole(token, user.id, user.id, 'SUPER_ADMIN'),
    /own role/
  );
  await assert.rejects(getUsers(token), /Invalid/);
  await assert.rejects(getUsers(token), /Invalid/);
  await assert.rejects(
    updateUserRole(token, otherId, user.id, user.role),
    /Unexpected/
  );
  await assert.rejects(createUser(token, body), /Unexpected/);
  assert.equal(requests.mock.callCount(), 4);
});

test('create validation matches username, area, email and password byte limits', () => {
  assert.equal(validateCreation(body), undefined);
  for (const change of [
    { username: 'ab' },
    { username: 'Bad' },
    { email: 'x' },
    { role: 'ROOT' },
    { assigned_area: null },
    { assigned_area: undefined },
    { assigned_area: '  ' },
    { assigned_area: 'a'.repeat(101) },
    { password: 'a'.repeat(7) },
    { password: '😀'.repeat(19) },
  ])
    assert.ok(validateCreation({ ...body, ...change }));
  assert.equal(
    validateCreation({ ...body, password: '😀'.repeat(18) }),
    undefined
  );
});

for (const [status, error_code, message] of [
  [401, 'AUTH_TOKEN_INVALID', /session/],
  [403, 'RBAC_PERMISSION_DENIED', /permission/],
  [403, 'AUTH_ACCOUNT_DISABLED', /permission/],
  [404, 'ENTITY_NOT_FOUND', /no longer/],
  [409, 'INVALID_STATE_TRANSITION', /last active/],
  [409, 'ENTITY_CONFLICT', /already/],
  [422, 'VALIDATION_ERROR', /field required/],
]) {
  test('admin handles ' + error_code, async t => {
    t.mock.method(globalThis, 'fetch', async () =>
      json(
        {
          error_code,
          detail: [{ msg: 'field required', loc: ['body', 'username'] }],
        },
        status
      )
    );
    const request =
      error_code === 'ENTITY_CONFLICT' || status === 422
        ? createUser(token, body)
        : updateUserRole(token, otherId, user.id, user.role);
    await assert.rejects(request, err => {
      assert.equal(err.status, status);
      assert.match(adminError(err), message);
      return true;
    });
    assert.equal(
      loadSession() === null,
      status === 401 || error_code === 'AUTH_ACCOUNT_DISABLED'
    );
  });
}

test('rendered permission rows, self-edit protection and dialog labels', () => {
  const matrix = renderToStaticMarkup(createElement(AdminPermissionMatrix));
  for (const name of ['Analytics', 'Planning', 'Maintenance Reports']) {
    const row = matrix.split('<tr').find(line => line.includes(name));
    assert.equal(row.match(/aria-label="Allowed"/g).length, 2);
  }
  const table = renderToStaticMarkup(
    createElement(UserDirectoryTable, {
      filteredUsers: [user],
      currentUserId: user.id,
    })
  );
  assert.match(table, /disabled=""/);
  const dialog = renderToStaticMarkup(
    createElement(CreateUserDialog, { token })
  );
  assert.match(dialog, /aria-labelledby="new-user-title"/);
  assert.match(dialog, /autoComplete="new-password"/i);
});

test('late user list result cannot replace records after cancellation', async t => {
  let respond;
  t.mock.method(
    globalThis,
    'fetch',
    () => new Promise(resolve => (respond = resolve))
  );
  const controller = new AbortController();
  const list = getUsers(token, controller.signal);
  controller.abort();
  respond(json([user]));
  await assert.rejects(list, { name: 'AbortError' });
});

test('retry after a different login verifies the replacement instead of reviving stale credentials', async t => {
  const requests = t.mock.method(globalThis, 'fetch', async (_, options) =>
    options.headers.get('Authorization') === 'Bearer replacement'
      ? json(user)
      : json({}, 503)
  );
  let state;
  const lifecycle = createSessionLifecycle(s => (state = s));
  t.after(lifecycle.cancel);
  await lifecycle.validate(session);
  assert.equal(state.status, 'unavailable');
  saveSession({ ...session, access_token: 'replacement' });
  await lifecycle.retry();
  assert.equal(requests.mock.callCount(), 2);
  assert.equal(state.session.access_token, 'replacement');
  assert.equal(loadSession().access_token, 'replacement');
});

test('a fresh login stays out of storage until verified and expires while open', async t => {
  globalThis.sessionStorage.removeItem('gridx.session');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  let checkExpiry;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    if (ms === 60000) checkExpiry = fn;
  });
  const candidate = {
    ...session,
    expires_at: new Date(now + 60000).toISOString(),
  };
  t.mock.method(globalThis, 'fetch', async () => json(user));
  let state;
  const lifecycle = createSessionLifecycle(s => (state = s));
  t.after(lifecycle.cancel);
  const validation = lifecycle.validate(candidate);
  assert.equal(loadSession(), null);
  await validation;
  assert.equal(state.status, 'authenticated');
  now += 60001;
  checkExpiry();
  assert.equal(state.status, 'signedOut');
  assert.equal(loadSession(), null);
});

const { default: App, SessionView } = await load('App.tsx');

function appHarness(t) {
  let state;
  const lifecycle = createSessionLifecycle(next => (state = next));
  t.after(lifecycle.cancel);
  const render = () =>
    renderToStaticMarkup(
      createElement(SessionView, {
        auth: {
          ...state,
          login: lifecycle.validate,
          retry: lifecycle.retry,
          logout: lifecycle.logout,
        },
      })
    );
  return { ...lifecycle, render };
}

test('App begins behind the verification screen without mounting protected UI', () => {
  const html = renderToStaticMarkup(createElement(App));
  assert.match(html, /Verifying your session/);
  assert.doesNotMatch(
    html,
    /Live GIS Dashboard|Super Admin Panel|login-password/
  );
});

for (const role of ['SUPER_ADMIN', 'AREA_ENGINEER', 'FIELD_SURVEYOR']) {
  test(
    'App restores authorized workspace for ' +
      role +
      ' and clears it on logout',
    async t => {
      const app = appHarness(t);
      t.mock.method(globalThis, 'fetch', async () => json({ ...user, role }));
      const checking = app.validate(loadSession());
      assert.match(app.render(), /Verifying your session/);
      await checking;
      const html = app.render();
      assert.equal(
        html.includes('Super Admin Dashboard'),
        role === 'SUPER_ADMIN'
      );
      assert.equal(html.includes('Super Admin Panel'), role === 'SUPER_ADMIN');
      assert.equal(
        html.includes('Maintenance Reports'),
        role !== 'FIELD_SURVEYOR'
      );
      assert.equal(html.includes('Planning Mode'), role !== 'FIELD_SURVEYOR');
      assert.match(html, /Live GIS Dashboard/);
      app.logout();
      assert.equal(loadSession(), null);
      assert.match(app.render(), /login-password/);
      assert.doesNotMatch(app.render(), /Super Admin Panel|Live GIS Dashboard/);
    }
  );
}

test('App fresh verification failure is visible and does not start a session', async t => {
  globalThis.sessionStorage.removeItem('gridx.session');
  const app = appHarness(t);
  t.mock.method(globalThis, 'fetch', async () =>
    json({ ...user, is_active: false })
  );
  await app.validate(session);
  assert.match(app.render(), /Could not verify an active account/);
  assert.match(app.render(), /login-email/);
  assert.equal(loadSession(), null);
});

test('App fails closed on rejected storage write, retries and saves corrected role', async t => {
  const app = appHarness(t);
  t.mock.method(globalThis, 'fetch', async () => json(user));
  const original = globalThis.sessionStorage.setItem;
  globalThis.sessionStorage.setItem = () => {
    throw new Error('storage unavailable');
  };
  await app.validate(session);
  assert.match(app.render(), /Retry/);
  assert.match(app.render(), /Sign out/);
  assert.doesNotMatch(app.render(), /Super Admin Panel/);
  globalThis.sessionStorage.setItem = original;
  await app.retry();
  assert.equal(loadSession().role, user.role);
  assert.match(app.render(), /Live GIS Dashboard/);
});

test('explicit RBAC denial on verification blocks rendering without discarding the token', async t => {
  const app = appHarness(t);
  t.mock.method(globalThis, 'fetch', async () =>
    json({ error_code: 'RBAC_PERMISSION_DENIED' }, 403)
  );
  await app.validate(session);
  assert.match(app.render(), /Retry/);
  assert.equal(loadSession().access_token, token);
});

test('StrictMode cleanup cancels the first check even if its response ignores abort', async t => {
  const app = appHarness(t);
  let resolveFirst;
  const pending = new Promise(resolve => (resolveFirst = resolve));
  let first = true;
  t.mock.method(globalThis, 'fetch', async () => {
    if (first) {
      first = false;
      return pending;
    }
    return json(user);
  });
  const check = app.validate(session);
  app.cancel();
  await app.validate(session);
  resolveFirst(json({}, 401));
  await check;
  assert.equal(loadSession().role, user.role);
  assert.match(app.render(), /Live GIS Dashboard/);
});

test('independent logout during verification exits the checking screen', async t => {
  const app = appHarness(t);
  t.mock.method(globalThis, 'fetch', async () => json(user));
  const check = app.validate(session);
  globalThis.sessionStorage.removeItem('gridx.session');
  await check;
  assert.match(app.render(), /login-password/);
  assert.equal(loadSession(), null);
});

test('login keeps credential controls without recovery or registration prompts', async () => {
  const { LoginPage } = await load('components/auth/LoginPage.tsx');
  const html = renderToStaticMarkup(createElement(LoginPage, { onLogin() {} }));
  assert.match(html, /type="email"/);
  assert.match(html, /type="password"/);
  assert.match(html, /type="submit"/);
  assert.doesNotMatch(html, /forgot\s+password/i);
  assert.doesNotMatch(html, /have an account\?|sign\s+up/i);
  assert.doesNotMatch(html, /development\s+demo|use your assigned test account/i);
});
