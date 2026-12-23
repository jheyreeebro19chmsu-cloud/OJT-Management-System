import test from 'node:test';
import assert from 'node:assert/strict';

process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
process.env.VITE_SUPABASE_ANON_KEY = 'sb_publishable_test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test';
const { default: login } = await import('../api/auth-login.js');

async function lookup(token) {
  const req = {
    method: 'GET',
    query: { action: 'lookup-oauth-user', id: 'other', email: 'other@example.com' },
    headers: token ? { authorization: 'Bearer ' + token } : {},
  };
  const res = {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; },
  };
  await login(req, res);
  return res;
}

test('profile lookup cannot use an email or ID without a session', async () => {
  assert.equal((await lookup()).code, 401);
});

test('profile lookup only uses the verified session identity', async t => {
  const user = { id: '00000000-0000-4000-8000-000000000001', email: 'own@example.com' };
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input.url || input);
    if (url.pathname === '/auth/v1/user') return Response.json(user);
    assert.equal(url.pathname, '/rest/v1/employees');
    assert.equal(url.searchParams.get('id'), 'eq.' + user.id);
    return Response.json([user]);
  });
  const result = await lookup('test-session');
  assert.equal(result.code, 200);
  assert.equal(result.body.employee.id, user.id);
});
