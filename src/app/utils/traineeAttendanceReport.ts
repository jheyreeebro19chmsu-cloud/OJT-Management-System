import type { Employee, MonthlyDttrRecord, TimeRecord } from '../types';
import { consolidateTraineeAttendance } from './ojtAttendanceSummary';

export function traineeAttendanceReport(
  trainees: Employee[], timeRecords: TimeRecord[], sheets: MonthlyDttrRecord[],
  year: string, month: string, workStartTime?: string, workEndTime?: string,
) {
  const key = (value?: string) => value?.trim().toLowerCase() || '';
  function index<T extends { employeeId: string; academicYear?: string }>(entries: T[]) {
    const byEmployee = new Map<string, T[]>();
    for (const row of entries) {
      if (year !== 'all' && row.academicYear && row.academicYear !== year) continue;
      const id = key(row.employeeId);
      if (!id) continue;
      const list = byEmployee.get(id);
      if (list) list.push(row);
      else byEmployee.set(id, [row]);
    }
    return byEmployee;
  }
  const logs = index(timeRecords);
  const snapshots = index(sheets);
  return trainees.map(emp => {
    const employeeIds = [...new Set([emp.id, emp.employeeId, emp.userId, emp.email].map(key).filter(Boolean))];
    const records = employeeIds.flatMap(id => logs.get(id) || []);
    const summary = consolidateTraineeAttendance({
      employeeIds: [emp.id, ...employeeIds], timeRecords: records,
      monthlyDttrs: employeeIds.flatMap(id => snapshots.get(id) || []),
      workStartTime, workEndTime, includeLocalBackups: false,
    });
    const selected = summary.monthlySummaries.find(m => m.monthKey === month);
    const monthRecs = month === 'all' ? summary.records : selected?.records ?? [];
    // Keep disapproved rows available for inspection without counting them as attendance.
    const disapproved = records.filter(r => r.approvalStatus === 'disapproved' &&
      (month === 'all' || r.date.startsWith(month)))
      .map(r => ({ ...r, employeeId: emp.id, totalHours: 0, renderedMinutes: 0 }));
    return { emp, summary, selected, monthRecs, disapproved };
  });
}
