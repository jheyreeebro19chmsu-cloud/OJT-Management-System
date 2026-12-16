export const MAX_DAILY_OJT_HOURS: number;
export const OFFICIAL_AM_START_MINS: number;
export const OFFICIAL_AM_END_MINS: number;
export const OFFICIAL_PM_START_MINS: number;
export const OFFICIAL_PM_END_MINS: number;
export function parseTimeToMinutes(t?: string): number | null;
export function minutesToHours(minutes: number): number;
export function calculate4SlotMinutes(
  amIn?: string, amOut?: string, pmIn?: string, pmOut?: string,
  legacyIn?: string, legacyOut?: string, workStartTime?: string, workEndTime?: string
): number;
export function calculate4SlotHours(...args: Parameters<typeof calculate4SlotMinutes>): number;
export function calculateTotalHours(timeIn: string, timeOut: string, workStartTime?: string, workEndTime?: string): number;
