// Keep the current deployment serving traffic if a production credential is missing.
if (process.env.VERCEL_ENV === 'production') {
  const required = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  for (const name of required) {
    if (!process.env[name]?.trim()) throw new Error('Missing production variable ' + name);
  }
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const publicKey = process.env.VITE_SUPABASE_ANON_KEY.trim();
  if (secret === publicKey || publicKey.startsWith('sb_secret_') || secret.startsWith('sb_publishable_')) {
    throw new Error('Check the Supabase public and server key assignments');
  }
  for (const [name, value] of Object.entries(process.env)) {
    if (name.startsWith('VITE_') && (value?.trim() === secret || value?.trim().startsWith('sb_secret_'))) {
      throw new Error('Remove server credentials from ' + name);
    }
  }
}
