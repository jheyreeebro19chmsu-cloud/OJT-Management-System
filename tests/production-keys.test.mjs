import test from 'node:test';
import { verifyProductionStorage } from '../scripts/verify-production-storage.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const config = {
  VERCEL_ENV: 'production',
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'sb_publishable_example',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_example',
};

for (const [name, changes, success] of [
  ['session-only release is restricted to a specific commit', {
    SUPABASE_SERVICE_ROLE_KEY: '', VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40), OJT_SESSION_ONLY_COMMIT: 'a'.repeat(40),
  }, true],
  ['other releases still require a server credential', {
    SUPABASE_SERVICE_ROLE_KEY: '', VERCEL_GIT_COMMIT_SHA: 'b'.repeat(40), OJT_SESSION_ONLY_COMMIT: 'a'.repeat(40),
  }, false],
  ['do not send production credentials to a different project', {}, false],
  ['missing production server credential', { SUPABASE_SERVICE_ROLE_KEY: '' }, false],
  ['server credential exposed to Vite', { VITE_EXPOSED: config.SUPABASE_SERVICE_ROLE_KEY }, false],
  ['public key in the server slot', { SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_wrong' }, false],
  ['preview without production credentials', { VERCEL_ENV: 'preview', SUPABASE_SERVICE_ROLE_KEY: '' }, true],
]) {
  test(name, () => {
    const result = spawnSync(process.execPath, ['scripts/check-production-keys.mjs'], {
      env: { ...config, ...changes }, encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, success ? 0 : 1);
    assert.ok(!result.stderr.includes(config.SUPABASE_SERVICE_ROLE_KEY));
  });
}


const production = { ...config, VITE_SUPABASE_URL: 'https://wooighmdckuoebsuegzz.supabase.co' };

function mockStorage({ isPublic = false, anonymous = false, deniedStatus = 404 } = {}) {
  return (_, key) => ({
    storage: {
      getBucket: async name => {
        assert.equal(key, config.SUPABASE_SERVICE_ROLE_KEY);
        assert.equal(name, 'dtr-private');
        return { data: { public: isPublic } };
      },
      from: () => ({
        download: async () => {
          assert.equal(key, config.VITE_SUPABASE_ANON_KEY);
          return { error: anonymous ? null : { statusCode: deniedStatus } };
        },
        createSignedUrl: async path => {
          assert.equal(key, config.SUPABASE_SERVICE_ROLE_KEY);
          return { data: { signedUrl: 'https://example.invalid/' + path } };
        },
      }),
    },
  });
}

test('production verification reads both private indexes with the server key', async t => {
  const paths = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const path = new URL(input).pathname;
    paths.push(path);
    if (path === '/auth/v1/settings') assert.equal(init.headers.apikey, config.VITE_SUPABASE_ANON_KEY);
    return Response.json({ timeRecords: [], monthlyDttrs: [] });
  });
  await verifyProductionStorage(production, mockStorage());
  assert.deepEqual(paths.sort(), ['/auth/v1/settings', '/settings/dttr_store.json', '/settings/trainee_documents_store.json']);
});

test('rejects exposed storage, legacy keys, bad public keys and missing snapshots', async t => {
  const check = (env = production, opts) => verifyProductionStorage(env, mockStorage(opts));
  const net = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  await assert.rejects(check({ ...production, SUPABASE_SERVICE_ROLE_KEY: 'legacy' }), /new Supabase secret/);
  await assert.rejects(check(production, { isPublic: true }), /private and accessible/);
  await assert.rejects(check(), /public key rejected/);
  net.mock.mockImplementation(async () => Response.json({}));
  await assert.rejects(check(production, { deniedStatus: 503 }), /Anonymous/);
  await assert.rejects(check(production, { anonymous: true }), /Anonymous/);
  await assert.rejects(check(), /Invalid DTR snapshot/);
});
