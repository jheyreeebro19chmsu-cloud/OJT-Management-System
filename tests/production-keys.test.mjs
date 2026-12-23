import test from 'node:test';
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
  ['separate server and client keys', {}, true],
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
