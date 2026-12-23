import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';

const ref = 'wooighmdckuoebsuegzz';
const url = 'https://' + ref + '.supabase.co';
const source = readFileSync('.env', 'utf8');
if (parseEnv(source).VITE_SUPABASE_URL !== url) throw Error('Wrong project directory');

const cli = spawnSync('npx', ['supabase', 'projects', 'api-keys', '--remote=' + ref, '--reveal', '--output-format', 'json'], {
  shell: process.platform === 'win32', encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
});
if (cli.status !== 0) throw Error('Supabase CLI could not read the OJT project keys. Check CLI sign-in and project access.');
let keys;
try { keys = JSON.parse(cli.stdout); } catch { throw Error('Expected JSON from the Supabase CLI'); }
const entries = Array.isArray(keys) ? keys : keys.data || keys.api_keys || keys.keys;
if (!Array.isArray(entries)) throw Error('Unrecognized CLI output');
function selectKey(type) {
  const matches = entries.filter(row => row.type === type && !row.revoked_at);
  const row = matches.find(r => r.name === 'ojt-production') || matches.find(r => r.name === 'default') || (matches.length === 1 && matches[0]);
  const value = row?.api_key || row?.key;
  if (!value?.startsWith('sb_' + type + '_') || !/^sb_[a-zA-Z0-9_-]+$/.test(value)) {
    throw Error('No usable ' + type + ' key. Create a key named ojt-production in Supabase API Keys.');
  }
  return value;
}
const secret = selectKey('secret');
const publishable = selectKey('publishable');
const client = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const check = await client.auth.admin.listUsers({ perPage: 1 });
const response = await fetch(url + '/auth/v1/settings', { headers: { apikey: publishable } });
if (check.error || !check.data.users.length || !response.ok) throw Error('Replacement key verification failed');
const updated = source.replace(/^SUPABASE_SERVICE_ROLE_KEY=[^\r\n]*/m, 'SUPABASE_SERVICE_ROLE_KEY=' + secret)
  .replace(/^VITE_SUPABASE_ANON_KEY=[^\r\n]*/m, 'VITE_SUPABASE_ANON_KEY=' + publishable);
const parsed = parseEnv(updated);
if (parsed.SUPABASE_SERVICE_ROLE_KEY !== secret || parsed.VITE_SUPABASE_ANON_KEY !== publishable) throw Error('Unexpected .env format');
writeFileSync('.env', updated);
console.log('Verified and saved the replacement pair locally. No keys revoked.');
