import { createClient } from '@supabase/supabase-js';
import { readDtrStore, readPrivateJson } from '../utils/dtrAccess.js';

const project = 'https://wooighmdckuoebsuegzz.supabase.co';

// Fail before promotion. A syntactically valid key can still be revoked,
// belong to a different project, or lack access to the production objects.
export async function verifyProductionStorage(env, create = createClient) {
  const url = env.VITE_SUPABASE_URL?.trim().replace(/\/$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url !== project) throw new Error('Unexpected production Supabase project');
  if (!secret?.startsWith('sb_secret_')) throw new Error('Install a new Supabase secret key in Production');

  const options = {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) }),
    },
  };
  const server = create(url, secret, options);
  const client = create(url, env.VITE_SUPABASE_ANON_KEY.trim(), options);
  const { data: bucket, error } = await server.storage.getBucket('dtr-private');
  if (error || bucket?.public !== false) throw new Error('Production storage must be private and accessible');

  const headers = { apikey: env.VITE_SUPABASE_ANON_KEY.trim() };
  const settings = await options.global.fetch(url + '/auth/v1/settings', { headers });
  if (!settings.ok) throw new Error('Production public key rejected by Supabase Auth');
  const anonymous = await client.storage.from('dtr-private').download('settings/dttr_store.json');
  const denial = Number(anonymous.error?.statusCode ?? anonymous.error?.status);
  if (![401, 403, 404].includes(denial)) throw new Error('Anonymous DTR denial could not be verified');
  await Promise.all([
    readDtrStore(server),
    readPrivateJson(server, 'trainee_documents_store.json'),
  ]);
}
