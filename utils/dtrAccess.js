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
  return { client, readable, writable };
}

export function inScope(record, ids) {
  const keys = [record?.employeeId, record?.employee_id, record?.employeeID].filter(Boolean);
  return keys.length > 0 && keys.every(id => ids.has(id));
}

export async function readDtrStore(admin) {
  const { data, error } = await admin.storage.from('dtr-private').download('settings/dttr_store.json');
  if (error || !data) throw new Error('Cannot load private DTR history');
  return JSON.parse(await data.text());
}

export function scopedDtr(store, access) {
  const visible = r => inScope(r, access.readable);
  return {
    monthlyDttrs: (store.monthlyDttrs || []).filter(visible),
    timeRecords: (store.timeRecords || []).filter(visible),
  };
}
