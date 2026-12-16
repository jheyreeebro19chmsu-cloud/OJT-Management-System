import type { SupabaseClient } from '@supabase/supabase-js';
import type { TimeRecord } from '../types';

// The dashboard feed is limited to recent punches. Read historical punches
// separately, in stable pages without biometric photos or location data.
export async function fetchDtrHistory(
  client: SupabaseClient, before: string, employeeId: string | undefined,
  transform: (row: any) => TimeRecord, signal: AbortSignal
): Promise<TimeRecord[]> {
  const result: TimeRecord[] = [];
  let after: string | undefined;
  for (;;) {
    let query = client.from('time_records')
      .select('id,employee_id,date,time_in,time_out,total_hours,status,notes,time_in_geofenced,time_out_geofenced')
      .lt('date', before).order('id').limit(500);
    if (employeeId) query = query.eq('employee_id', employeeId);
    if (after) query = query.gt('id', after);
    const { data, error } = await query.abortSignal(signal);
    if (error) throw error;
    if (!data.length) return result;
    for (const row of data) result.push(transform(row));
    after = data[data.length - 1].id;
  }
}

// Preserve all punches on a date, including split shifts. Snapshots are a
// fallback for missing dates, never a source of extra punches on a recorded day.
export function withDtrHistory(recent: TimeRecord[], history: TimeRecord[]): TimeRecord[] {
  if (!history.length) return recent;
  const key = (r: TimeRecord) => r.employeeId + '/' + r.date.slice(0, 10);
  const recorded = new Set(history.map(key));
  const details = new Map(recent.map(r => [r.id, r]));
  return [
    ...recent.filter(r => !recorded.has(key(r))),
    ...history.map(r => {
      const detail = details.get(r.id);
      return detail ? { ...detail, ...r, timeInPhoto: detail.timeInPhoto, timeOutPhoto: detail.timeOutPhoto } : r;
    }),
  ];
}
