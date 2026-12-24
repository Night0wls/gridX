import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());

const {
  apiFetch,
  ApiHttpError,
  SESSION_STORAGE_KEY,
  UNAUTHORIZED_EVENT,
} = await vite.ssrLoadModule('/src/services/http.ts');
const { login, saveSession, loadSession } = await vite.ssrLoadModule(
  '/src/services/authService.ts'
);
const { api } = await vite.ssrLoadModule('/src/services/api.ts');

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: createMemoryStorage(),
    configurable: true,
    writable: true,
  });
});

test('apiFetch attaches Bearer token from active session and parses JSON', async (t) => {
  saveSession({
    access_token: 'jwt-abc-123',
    token_type: 'bearer',
    role: 'AREA_ENGINEER',
    username: 'kavindu_engineer',
    user_id: 'u-2',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });

  let capturedUrl = '';
  let capturedAuth = '';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    capturedUrl = String(url);
    capturedAuth = new Headers(init?.headers).get('Authorization') ?? '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  const data = await apiFetch('/rules');
  assert.equal(capturedUrl, '/api/v1/rules');
  assert.equal(capturedAuth, 'Bearer jwt-abc-123');
  assert.deepEqual(data, { ok: true });
});

test('apiFetch sends requests to VITE_API_BASE_URL when it is set', async (t) => {
  process.env.VITE_API_BASE_URL = 'https://api.example.test/api/v1/';
  const remote = await createServer({
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
  t.after(async () => {
    delete process.env.VITE_API_BASE_URL;
    await remote.close();
  });
  const { apiFetch: remoteFetch } = await remote.ssrLoadModule(
    '/src/services/http.ts'
  );
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url));
    return new Response('{}', { status: 200 });
  });

  await remoteFetch('/rules');
  await remoteFetch('/api/v1/rules');
  assert.deepEqual(urls, [
    'https://api.example.test/api/v1/rules',
    'https://api.example.test/api/v1/rules',
  ]);
});

test('apiFetch shows field errors from a 422 validation response', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        detail: [{ loc: ['body', 'code'], msg: 'String should match pattern' }],
      }),
      { status: 422 }
    )
  );
  await assert.rejects(apiFetch('/auth/areas', { method: 'POST', body: {} }), {
    message: 'body.code: String should match pattern',
  });
});

test('apiFetch parses { detail, error_code, violations } into ApiHttpError', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        detail: 'Draft DRF-0002 violates 1 blocking rule.',
        error_code: 'STATUTORY_RULE_VIOLATION',
        violations: [{ rule_code: 'R-MAX-SPAN-45M', severity: 'BLOCK_ERROR' }],
      }),
      { status: 422, headers: { 'Content-Type': 'application/json' } }
    )
  );

  await assert.rejects(
    () => apiFetch('/planning/drafts/DRF-0002/submit', { method: 'POST' }),
    (err) => {
      assert.ok(err instanceof ApiHttpError);
      assert.equal(err.status, 422);
      assert.equal(err.error_code, 'STATUTORY_RULE_VIOLATION');
      assert.equal(err.detail, 'Draft DRF-0002 violates 1 blocking rule.');
      assert.equal(err.violations?.length, 1);
      return true;
    }
  );
});

test('apiFetch clears session and dispatches unauthorized event on 401', async (t) => {
  saveSession({
    access_token: 'expired-token',
    token_type: 'bearer',
    role: 'AREA_ENGINEER',
    username: 'kavindu_engineer',
    user_id: 'u-2',
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  });

  const target = new EventTarget();
  const prevDispatch = globalThis.dispatchEvent;
  globalThis.dispatchEvent = target.dispatchEvent.bind(target);

  let unauthorizedFired = 0;
  const listener = () => {
    unauthorizedFired += 1;
  };
  target.addEventListener(UNAUTHORIZED_EVENT, listener);
  t.after(() => {
    target.removeEventListener(UNAUTHORIZED_EVENT, listener);
    globalThis.dispatchEvent = prevDispatch;
  });

  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        detail: 'Token has expired.',
        error_code: 'AUTH_TOKEN_EXPIRED',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    )
  );

  await assert.rejects(
    () => apiFetch('/auth/me'),
    (err) => err instanceof ApiHttpError && err.status === 401 && err.error_code === 'AUTH_TOKEN_EXPIRED'
  );

  assert.equal(unauthorizedFired, 1);
  assert.equal(globalThis.sessionStorage.getItem(SESSION_STORAGE_KEY), null);
  assert.equal(loadSession(), null);
});

test('authService.login does not fall back to mock session on network failure or 401', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });

  await assert.rejects(
    () => login('engineer@gridx.ceb.lk', 'password123'),
    /Unable to reach the GridX backend server/
  );

  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        detail: 'Invalid email or password.',
        error_code: 'AUTH_INVALID_CREDENTIALS',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    )
  );

  await assert.rejects(
    () => login('engineer@gridx.ceb.lk', 'wrong'),
    /Invalid email or password/
  );
});

test('api.getRules propagates backend errors without falling back to mock data', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response(
      JSON.stringify({
        detail: 'Database offline',
        error_code: 'INTERNAL_ENGINE_ERROR',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  );

  await assert.rejects(
    () => api.getRules(),
    (err) => err instanceof ApiHttpError && err.status === 500 && err.error_code === 'INTERNAL_ENGINE_ERROR'
  );
});
