export function attendanceRows<T extends { approvalStatus?: string }>(records: T[], status: string) {
  const countedRecords = records.filter(r => r.approvalStatus !== 'disapproved');
  const displayedDetailedRecords = status === 'all' ? records :
    records.filter(r => (r.approvalStatus || 'pending') === status);
  return { countedRecords, displayedDetailedRecords };
}
