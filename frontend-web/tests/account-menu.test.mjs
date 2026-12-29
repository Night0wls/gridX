import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false, watch: null },
});
after(() => vite.close());

const { SidebarNav } = await vite.ssrLoadModule('/src/components/layout/Sidebar.tsx');
const renderSidebar = props =>
  renderToStaticMarkup(
    createElement(SidebarNav, { activeModule: 'gis', onSelectModule: () => {}, ...props })
  );

test('the account menu starts closed, so Sign out needs a second click', () => {
  const html = renderSidebar({ onSignOut: () => assert.fail('must not sign out on render') });

  assert.match(html, /aria-label="Account options" aria-expanded="false"/);
  assert.doesNotMatch(html, /Sign out/);
});

test('the account menu is hidden when signing out is not available', () => {
  assert.doesNotMatch(renderSidebar({}), /Account options/);
});
