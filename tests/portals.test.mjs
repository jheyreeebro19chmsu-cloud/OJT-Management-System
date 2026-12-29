import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { buildSync, transformSync } from 'esbuild';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter, matchRoutes } from 'react-router-dom';
import { authPath, portals, accountRole, canonicalPath, portalHome, sessionPortal } from '../src/app/utils/portals.ts';

const require = createRequire(import.meta.url);
let currentUser = null;
// Exercise the real route tree and guards with no database or browser session.
const build = buildSync({
  stdin: { contents: "export { router } from './src/app/routes'; export * from './src/app/components/Portals';", resolveDir: process.cwd() },
  external: ['*/store/AppContext', './pages/*', './components/*Layout'],
  platform: 'node', format: 'cjs', jsx: 'automatic', packages: 'external', bundle: true, write: false,
});
const mod = { exports: {} };
new Function('module', 'require', build.outputFiles[0].text)(mod, id => {
  if (id.endsWith('/store/AppContext')) return { useApp: () => ({ currentUser }) };
  if (id === 'react-router-dom') return { ...require(id), createBrowserRouter: routes => routes };
  if (id.startsWith('./')) return new Proxy({}, { get: () => () => null });
  return require(id);
});
const { router, PortalGuard, LegacyPortal } = mod.exports;
const accounts = { instructor: 'admin', hte: 'host', trainee: 'employee' };

test('each portal has a login, registration, guarded dashboard and matching navigation', () => {
  currentUser = null;

  for (const portal of Object.keys(accounts)) {
    for (const page of ['login', 'register']) {
      const path = '/' + portal + '/' + page;
      assert.equal(matchRoutes(router, path).at(-1).route.path, path);
    }
    const [root, dashboard] = matchRoutes(router, '/' + portal);
    assert.equal(dashboard.route.index, true);
    assert.equal(root.route.element.type, PortalGuard);
    assert.equal(root.route.element.props.portal, portal);
  }
});

test('guards block signed-out, unknown and other roles before layout rendering', () => {
  for (const [portal, role] of Object.entries(accounts)) {
    for (const active of [null, 'unknown', ...Object.values(accounts)]) {
      currentUser = active ? { role: active } : null;
      const result = PortalGuard({ portal, children: 'private' });
      if (active === role) assert.equal(result.props.children, 'private');
      else assert.equal(result.props.to, sessionPortal(active) ? '/' + sessionPortal(active) : authPath(portal, 'login'));
    }
  }
  currentUser = null;
});

test('saved roles take precedence over conflicting hints and legacy positions still work', () => {
  assert.equal(accountRole({ role: 'trainee', position: 'Instructor', pendingRole: 'admin' }), 'employee');
  assert.equal(accountRole({ role: 'host', pendingRole: 'admin' }), 'hte');
  assert.equal(accountRole({ role: 'instructor' }), 'admin');
  assert.equal(accountRole({ position: 'OJT Instructor' }), 'admin');
  assert.equal(accountRole({ position: 'Training Supervisor' }), 'hte');
});

test('legacy links retain filters, and session restore stays inside the signed-in portal', () => {
  for (const path of ['/app/documents', '/admin/reports']) {
    assert.equal(matchRoutes(router, path).at(-1).route.element.type, LegacyPortal);
  }
  assert.equal(canonicalPath('/app/records?view=monthly_dttr#day'), '/trainee/records?view=monthly_dttr#day');
  assert.equal(canonicalPath('/application'), '/application');
  assert.equal(portalHome('instructor', '/admin/employees?tab=pending'), '/instructor/employees?tab=pending');
  for (const path of ['/admin/reports', '/trainee/login', '/trainee/../hte', '/trainee/register', '//other.org']) {
    assert.equal(portalHome('trainee', path), '/trainee');
  }
});

function renderLogin(path) {
  const { code } = transformSync(readFileSync('src/app/pages/Login.tsx', 'utf8'), {
    loader: 'tsx', format: 'cjs', jsx: 'automatic',
  });
  const page = { exports: {} };
  new Function('module', 'require', code)(page, id => {
    if (id.endsWith('/store/AppContext')) return { useApp: () => ({ currentUser: null, employees: [] }) };
    if (id.endsWith('/utils/portals')) return { portals, authPath, portalHome, sessionPortal };
    if (id.startsWith('.')) return {};
    return require(id);
  });
  const route = matchRoutes(router, path).at(-1).route;
  return renderToStaticMarkup(h(StaticRouter, { location: path }, h(page.exports.Login, route.element.props)));
}

test('main domain offers only trainee login and registration, including old trainee URLs', () => {
  for (const path of ['/', '/login', '/trainee/login', '/instructor/login', '/hte/login']) {
    const portal = path.startsWith('/instructor') ? 'instructor' : path.startsWith('/hte') ? 'hte' : 'trainee';
    const html = renderLogin(path);
    assert.deepEqual(html.match(/Continue as (Trainee|Instructor|HTE)/g), ['Continue as ' + portals[portal].title]);
    assert.ok(html.includes('href="' + authPath(portal, 'register') + '"'));
    assert.ok(!html.includes('Choose another portal'));
  }
  for (const [path, portal] of [['/register', 'trainee'], ['/trainee/register', 'trainee'], ['/instructor/register', 'instructor'], ['/hte/register', 'hte']]) {
    const wrapper = matchRoutes(router, path).at(-1).route.element.props.children;
    assert.equal(wrapper.type().props.portal, portal);
  }
});
