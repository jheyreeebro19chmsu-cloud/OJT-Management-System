import { createClient } from '@supabase/supabase-js';

export async function attendanceAccess(req) {
  const token = /^Bearer (\S+)$/i.exec(req.headers?.authorization || '')?.[1];
  if (!token) return null;
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // PostgREST verifies the caller's JWT and resolves grants from a server-owned table.
  const { data, error } = await client.rpc('dtr_scope');
  if (error || !data?.length) return null;
  const readable = new Set(), writable = new Set();
  for (const row of data) {
    for (const id of [row.profile_id, row.staff_code].filter(Boolean)) {
      readable.add(id);
      if (row.writable) writable.add(id);
    }
  }
  return { client, readable, writable, profiles: data };
}

export function inScope(record, ids) {
  const keys = [record?.employeeId, record?.employee_id, record?.employeeID].filter(Boolean);
  return keys.length > 0 && keys.every(id => ids.has(id));
}

// Storage's download endpoint may serve an older object immediately after a save.
export async function readPrivateJson(admin, name) {
  const { data, error } = await admin.storage.from('dtr-private')
    .createSignedUrl('settings/' + name, 60);
  if (error || !data?.signedUrl) throw new Error('Private storage unavailable');
  const url = new URL(data.signedUrl);
  url.searchParams.set('v', String(Date.now()));
  const result = await fetch(url, { cache: 'no-store', redirect: 'error' });
  if (!result.ok) throw new Error('Private read failed');
  const parsed = await result.json();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid private index');
  return parsed;
}

export async function readDtrStore(admin) {
  const store = await readPrivateJson(admin, 'dttr_store.json');
  if (!Array.isArray(store.timeRecords) || !Array.isArray(store.monthlyDttrs)) throw new Error('Invalid DTR snapshot');
  return store;
}

export function scopedDocuments(index, access) {
  if (!access) return {};
  return Object.fromEntries(Object.entries(index).filter(([id, value]) =>
    access.readable.has(id) && (!value?.id || access.readable.has(value.id))
  ));
}

export function scopedDtr(store, access) {
  const visible = r => inScope(r, access.readable);
  return {
    monthlyDttrs: (store.monthlyDttrs || []).filter(visible),
    timeRecords: (store.timeRecords || []).filter(visible),
  };
}
