import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';

const { AbortController, Response } = globalThis;

test('System Health uses the configured API origin and preserves probe options', async t => {
  const vite = await createServer({
    configFile: false,
    envFile: false,
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('https://api.example.test/api/v1/') },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const { requestSystemHealth } = await vite.ssrLoadModule(
    '/src/components/modules/admin/SystemHealthWidget.tsx'
  );
  const { signal } = new AbortController();
  const health = {
    status: 'operational',
    mode: 'DATABASE',
    database: { status: 'CONNECTED', message: 'Ready' },
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(health));
  assert.deepEqual(await requestSystemHealth(signal), health);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://api.example.test/api/v1/status');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.signal, signal);

  fetch.mock.mockImplementation(async () => Response.json({ ...health, database: null }));
  await assert.rejects(requestSystemHealth(signal), /unexpected status response/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  await assert.rejects(requestSystemHealth(signal), { status: 404 });
});
