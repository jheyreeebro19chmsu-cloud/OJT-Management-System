import type { MonthlyDttrRecord, TimeRecord } from '../types';
import {
  MAX_DAILY_OJT_HOURS,
  OFFICIAL_AM_START_MINS,
  OFFICIAL_PM_START_MINS,
  calculate4SlotMinutes,
  minutesToHours,
  calculateLateMinutes,
  formatRenderedHours,
  getDTRSessionDate,
  parseTimeToMinutes,
} from './geo';

export interface ConsolidatedAttendanceRecord extends TimeRecord {
  renderedMinutes: number;
  punctuality: 'present' | 'late';
  lateMinutes: number;
  isOffsite: boolean;
  monthKey: string; // YYYY-MM
}

export function sumRenderedHours(rows: Pick<ConsolidatedAttendanceRecord, 'renderedMinutes'>[]): number {
  return minutesToHours(rows.reduce((total, row) => total + row.renderedMinutes, 0));
}

export interface MonthlyOjtSummary {
  monthKey: string; // YYYY-MM
  year: number;
  month: number; // 1-12
  label: string; // e.g. "November 2026"
  shortLabel: string; // e.g. "Nov 2026"
  totalHours: number;
  totalLateMinutes: number;
  renderedDays: number;
  presentCount: number;
  lateCount: number;
  offsiteCount: number;
  records: ConsolidatedAttendanceRecord[];
}

export interface ActiveTodayShiftInfo {
  isClockedIn: boolean;
  activePeriod: 'AM' | 'PM' | null;
  clockedInAt: string | null;
  renderedTodayHours: number;
  remainingTodayHours: number;
}

export interface ConsolidatedTraineeAttendance {
  records: ConsolidatedAttendanceRecord[];
  cumulativeHours: number;
  totalLateMinutes: number;
  totalRenderedDays: number;
  presentCount: number;
  lateCount: number;
  offsiteCount: number;
  monthlySummaries: MonthlyOjtSummary[];
  activeTodayShift: ActiveTodayShiftInfo;
}

const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function extractSlotsFromNotes(notes?: string): Record<string, any> {
  if (!notes || typeof notes !== 'string') return {};
  const match = notes.match(/\[slots:(.*?)\]/);
  if (match) {
    try {
      return JSON.parse(match[1]);
    } catch {}
  }
  return {};
}

function cleanSlotNotes(notes?: string): string {
  if (!notes || typeof notes !== 'string') return '';
  return notes.replace(/\s*\[slots:.*?\]/g, '').trim();
}

function cleanTimeVal(val?: string | null): string | undefined {
  if (!val || typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed || trimmed === '—' || trimmed === '— —' || trimmed === 'null' || trimmed === 'undefined') {
    return undefined;
  }
  return trimmed;
}

/**
 * Returns true ONLY if the record represents a real attendance day (at least one Time In / Time Out punch
 * or positive rendered hours) — never true for task-only placeholder rows.
 */
export function hasRealAttendanceActivity(rec?: Partial<TimeRecord> | null): boolean {
  if (!rec) return false;
  if (rec.approvalStatus === 'disapproved') return false;
  const slotMeta = extractSlotsFromNotes(rec.notes);
  const hasPunch = Boolean(
    cleanTimeVal(rec.amArrival) ||
      cleanTimeVal(rec.amDeparture) ||
      cleanTimeVal(rec.pmArrival) ||
      cleanTimeVal(rec.pmDeparture) ||
      cleanTimeVal(slotMeta.amArrival) ||
      cleanTimeVal(slotMeta.amDeparture) ||
      cleanTimeVal(slotMeta.pmArrival) ||
      cleanTimeVal(slotMeta.pmDeparture) ||
      cleanTimeVal(rec.timeIn) ||
      cleanTimeVal(rec.timeOut)
  );
  const hasPositiveHours = Number(rec.totalHours) > 0;
  return hasPunch || hasPositiveHours;
}

export function readLocalPunchBackupsForEmployee(validIds: Iterable<string>): TimeRecord[] {
  const out: TimeRecord[] = [];
  if (typeof window === 'undefined') return out;
  const validLower = new Set<string>();
  let primaryId = '';
  for (const id of validIds) {
    if (id && typeof id === 'string') {
      const trimmed = id.trim();
      if (trimmed) {
        if (!primaryId) primaryId = trimmed;
        validLower.add(trimmed.toLowerCase());
      }
    }
  }
  if (validLower.size === 0) return out;

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('ojt_today_punch_')) continue;
      const rest = k.slice('ojt_today_punch_'.length);
      const dateIdx = rest.lastIndexOf('_');
      if (dateIdx <= 0) continue;
      const kEmpId = rest.slice(0, dateIdx).trim();
      const kDate = rest.slice(dateIdx + 1).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(kDate)) continue;
      if (!validLower.has(kEmpId.toLowerCase())) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') continue;
      out.push({
        id: `local-backup-${kDate}`,
        employeeId: primaryId || kEmpId,
        date: kDate,
        amArrival: cleanTimeVal(parsed.amArrival),
        amDeparture: cleanTimeVal(parsed.amDeparture),
        pmArrival: cleanTimeVal(parsed.pmArrival),
        pmDeparture: cleanTimeVal(parsed.pmDeparture),
        timeIn: cleanTimeVal(parsed.timeIn),
        timeOut: cleanTimeVal(parsed.timeOut),
        totalHours: Math.min(MAX_DAILY_OJT_HOURS, Math.max(0, Number(parsed.totalHours) || 0)),
        status: parsed.status || 'present',
        timeInGeofenced:
          parsed.amArrivalGeofenced !== undefined || parsed.pmArrivalGeofenced !== undefined
            ? Boolean(parsed.amArrivalGeofenced ?? parsed.pmArrivalGeofenced)
            : undefined,
        timeOutGeofenced:
          parsed.pmDepartureGeofenced !== undefined || parsed.amDepartureGeofenced !== undefined
            ? Boolean(parsed.pmDepartureGeofenced ?? parsed.amDepartureGeofenced)
            : undefined,
        timeInFaceVerified: Boolean(parsed.amArrivalFaceVerified || parsed.pmArrivalFaceVerified),
        timeOutFaceVerified: Boolean(parsed.pmDepartureFaceVerified || parsed.amDepartureFaceVerified),
        amArrivalFaceVerified: parsed.amArrivalFaceVerified,
        amArrivalGeofenced: parsed.amArrivalGeofenced,
        amDepartureFaceVerified: parsed.amDepartureFaceVerified,
        amDepartureGeofenced: parsed.amDepartureGeofenced,
        pmArrivalFaceVerified: parsed.pmArrivalFaceVerified,
        pmArrivalGeofenced: parsed.pmArrivalGeofenced,
        pmDepartureFaceVerified: parsed.pmDepartureFaceVerified,
        pmDepartureGeofenced: parsed.pmDepartureGeofenced,
      });
    }
  } catch {}
  return out;
}

/**
 * Consolidates all attendance & Monthly DTTR records for a trainee across the ENTIRE YEAR / OJT duration:
 * - Deduplicates to strictly 1 authoritative record per calendar date (YYYY-MM-DD)
 * - Calculates hours from AM (8:00 AM–12:00 PM) and PM (1:00 PM–5:00 PM) Time In / Time Out slots
 * - Automatically deducts late hours/minutes from total rendered hours and caps every day at 8.00 hours max
 * - Computes whole-year Number of Presents, Number of Lates, and Off-site counts
 * - Preserves separate MonthlyOjtSummary records per month while consolidating the grand total
 */
export function consolidateTraineeAttendance(params: {
  timeRecords?: TimeRecord[];
  monthlyDttrs?: MonthlyDttrRecord[];
  employeeIds: (string | undefined | null)[];
  workStartTime?: string;
  workEndTime?: string;
  lateThresholdMinutes?: number;
  includeLocalBackups?: boolean;
}): ConsolidatedTraineeAttendance {
  const {
    timeRecords = [],
    monthlyDttrs = [],
    employeeIds,
    workStartTime = '08:00',
    workEndTime = '17:00',
    includeLocalBackups = true,
  } = params;

  const validLower = new Set<string>();
  let canonicalEmpId = '';
  for (const raw of employeeIds) {
    if (raw && typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed) {
        if (!canonicalEmpId) canonicalEmpId = trimmed;
        validLower.add(trimmed.toLowerCase());
      }
    }
  }

  const byDate = new Map<string, TimeRecord & { _fromDttrOnly?: boolean }>();

  const rejectedDates = new Set(timeRecords
    .filter(r => r?.approvalStatus === 'disapproved' &&
      (!validLower.size || validLower.has(String(r.employeeId).trim().toLowerCase())))
    .map(r => String(r.date).slice(0, 10)));

  const mergeIntoDate = (rec: TimeRecord, fromDttrOnly = false) => {
    const cleanDate = String(rec.date || '').split('T')[0].split(' ')[0].trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return;
    if (rec.approvalStatus === 'disapproved' || rejectedDates.has(cleanDate)) return;
    const [year, month, day] = cleanDate.split('-').map(Number);
    if (month < 1 || month > 12 || day < 1 || day > new Date(year, month, 0).getDate()) return;

    if (fromDttrOnly && byDate.has(cleanDate)) return;
    const slotNotes = extractSlotsFromNotes(rec.notes);
    const cleanedNotes = cleanSlotNotes(rec.notes);

    let amIn = cleanTimeVal(rec.amArrival || slotNotes.amArrival);
    let amOut = cleanTimeVal(rec.amDeparture || slotNotes.amDeparture);
    let pmIn = cleanTimeVal(rec.pmArrival || slotNotes.pmArrival);
    let pmOut = cleanTimeVal(rec.pmDeparture || slotNotes.pmDeparture);
    // Some devices label the first punch AM even when the shift starts
    // in the evening. Normalize before combining an open and a closed copy.
    if ((parseTimeToMinutes(amIn) ?? 0) >= OFFICIAL_PM_START_MINS) {
      const syntheticLunch = parseTimeToMinutes(amOut) === 720 &&
        parseTimeToMinutes(pmIn) === OFFICIAL_PM_START_MINS;
      if (syntheticLunch || !pmIn) {
        pmIn = amIn;
        if (!syntheticLunch) pmOut = pmOut || amOut;
        amIn = amOut = undefined;
      }
    }
    // Some legacy devices placed an afternoon checkout in the AM column.
    if (amIn && amOut && !pmIn && !pmOut && (parseTimeToMinutes(amOut) ?? 0) >= OFFICIAL_PM_START_MINS) {
      pmOut = amOut;
      amOut = undefined;
    }
    const rawIn = cleanTimeVal(rec.timeIn);
    const rawOut = cleanTimeVal(rec.timeOut);
    const safeOut = rawOut && rawOut !== rawIn ? rawOut : undefined;

    const inMins = rawIn ? parseTimeToMinutes(rawIn) : null;
    const outMins = safeOut ? parseTimeToMinutes(safeOut) : null;

    if (!amIn && !pmIn && inMins !== null) {
      if (inMins < 12 * 60) amIn = rawIn;
      else pmIn = rawIn;
    }
    if (!amOut && !pmOut && outMins !== null) {
      if (outMins < 13 * 60 && amIn && !pmIn) {
        amOut = safeOut;
      } else if (outMins >= 13 * 60 || (outMins >= 12 * 60 && pmIn)) {
        pmOut = safeOut;
      }
    }

    // Continuous full-day bridge (AM In < 12:00 PM & PM Out >= 1:00 PM)
    const amInM = amIn ? parseTimeToMinutes(amIn) : null;
    const pmOutM = pmOut ? parseTimeToMinutes(pmOut) : null;
    if (!amOut && !pmIn && amInM !== null && pmOutM !== null && amInM < 12 * 60 && pmOutM >= 13 * 60) {
      if (!amOut) amOut = '12:00:00';
      if (!pmIn) pmIn = '13:00:00';
    }

    const normalized: TimeRecord & { _fromDttrOnly?: boolean } = {
      ...rec,
      employeeId: canonicalEmpId || rec.employeeId,
      date: cleanDate,
      amArrival: amIn,
      amDeparture: amOut,
      pmArrival: pmIn,
      pmDeparture: pmOut,
      timeIn: amIn || pmIn || rawIn,
      timeOut: pmOut || amOut || safeOut,
      notes: cleanedNotes || undefined,
      _fromDttrOnly: fromDttrOnly,
    };

    const existing = byDate.get(cleanDate);
    if (!existing) {
      byDate.set(cleanDate, normalized);
      return;
    }

    const preferRealId =
      existing.id && !existing.id.startsWith('local-') && !existing.id.startsWith('dttr-') && !existing.id.startsWith('rec-')
        ? existing.id
        : normalized.id && !normalized.id.startsWith('local-') && !normalized.id.startsWith('dttr-')
          ? normalized.id
          : existing.id || normalized.id;

    const pickSlot = (a?: string, b?: string, bridge?: string) => {
      if (a && a !== bridge && (!b || b === bridge)) return a;
      if (b && b !== bridge && (!a || a === bridge)) return b;
      return a || b;
    };

    const latestOut = (a?: string, b?: string) =>
      (parseTimeToMinutes(a) ?? -1) > (parseTimeToMinutes(b) ?? -1) ? a : b || a;
    const mergedAmIn = fromDttrOnly
      ? existing.amArrival || normalized.amArrival
      : pickSlot(normalized.amArrival, existing.amArrival);
    const mergedAmOut = fromDttrOnly
      ? existing.amDeparture || normalized.amDeparture
      : pickSlot(normalized.amDeparture, existing.amDeparture, '12:00:00');
    const mergedPmIn = fromDttrOnly
      ? existing.pmArrival || normalized.pmArrival
      : pickSlot(normalized.pmArrival, existing.pmArrival, '13:00:00');
    const mergedPmOut = fromDttrOnly
      ? existing.pmDeparture || normalized.pmDeparture
      : latestOut(normalized.pmDeparture, existing.pmDeparture);

    const mergedTimeIn = mergedAmIn || mergedPmIn || existing.timeIn || normalized.timeIn;
    const mergedTimeOut = mergedPmOut || mergedAmOut || normalized.timeOut || existing.timeOut;

    const mergedInGeo =
      existing.timeInGeofenced === true || normalized.timeInGeofenced === true
        ? true
        : existing.timeInGeofenced === false || normalized.timeInGeofenced === false
          ? false
          : undefined;
    const mergedOutGeo =
      existing.timeOutGeofenced === true || normalized.timeOutGeofenced === true
        ? true
        : existing.timeOutGeofenced === false || normalized.timeOutGeofenced === false
          ? false
          : undefined;

    byDate.set(cleanDate, {
      ...existing,
      ...(fromDttrOnly ? {} : normalized),
      id: preferRealId,
      employeeId: canonicalEmpId || existing.employeeId || normalized.employeeId,
      date: cleanDate,
      amArrival: mergedAmIn,
      amDeparture: mergedAmOut,
      pmArrival: mergedPmIn,
      pmDeparture: mergedPmOut,
      timeIn: mergedTimeIn,
      timeOut: mergedTimeOut && mergedTimeOut !== mergedTimeIn ? mergedTimeOut : undefined,
      totalHours: Math.min(
        MAX_DAILY_OJT_HOURS,
        Math.max(Number(existing.totalHours) || 0, Number(normalized.totalHours) || 0)
      ),
      status:
        existing._fromDttrOnly && !fromDttrOnly
          ? normalized.status
          : normalized.status === 'late' || existing.status === 'late'
            ? 'late'
            : existing.status || normalized.status,
      timeInGeofenced: mergedInGeo as any,
      timeOutGeofenced: mergedOutGeo as any,
      timeInFaceVerified: Boolean(existing.timeInFaceVerified || normalized.timeInFaceVerified),
      timeOutFaceVerified: Boolean(existing.timeOutFaceVerified || normalized.timeOutFaceVerified),
      amArrivalFaceVerified: Boolean(existing.amArrivalFaceVerified || normalized.amArrivalFaceVerified),
      amDepartureFaceVerified: Boolean(existing.amDepartureFaceVerified || normalized.amDepartureFaceVerified),
      pmArrivalFaceVerified: Boolean(existing.pmArrivalFaceVerified || normalized.pmArrivalFaceVerified),
      pmDepartureFaceVerified: Boolean(existing.pmDepartureFaceVerified || normalized.pmDepartureFaceVerified),
      amArrivalGeofenced: Boolean(existing.amArrivalGeofenced || normalized.amArrivalGeofenced),
      amDepartureGeofenced: Boolean(existing.amDepartureGeofenced || normalized.amDepartureGeofenced),
      pmArrivalGeofenced: Boolean(existing.pmArrivalGeofenced || normalized.pmArrivalGeofenced),
      pmDepartureGeofenced: Boolean(existing.pmDepartureGeofenced || normalized.pmDepartureGeofenced),
      timeInPhoto: existing.timeInPhoto || normalized.timeInPhoto,
      timeOutPhoto: existing.timeOutPhoto || normalized.timeOutPhoto,
      notes: normalized.notes || existing.notes,
      _fromDttrOnly: Boolean(existing._fromDttrOnly && fromDttrOnly),
    });
  };

  // 1. Merge official TimeRecord entries across the entire year
  for (const r of timeRecords) {
    if (!r) continue;
    const rEmp = String(r.employeeId || '').trim().toLowerCase();
    if (validLower.size > 0 && !validLower.has(rEmp)) continue;
    if (!hasRealAttendanceActivity(r)) continue;
    mergeIntoDate(r, false);
  }

  // 2. Merge instant same-browser localStorage backups (0ms punch latency)
  if (includeLocalBackups && validLower.size > 0) {
    const localBackups = readLocalPunchBackupsForEmployee(validLower);
    for (const lb of localBackups) {
      if (hasRealAttendanceActivity(lb)) {
        mergeIntoDate(lb, false);
      }
    }
  }

  // 3. Merge MonthlyDttrRecord sheets across ALL months of the year (e.g. November + December)
  for (const sheet of monthlyDttrs) {
    if (!sheet || !sheet.customEntries) continue;
    const sEmp = String(sheet.employeeId || '').trim().toLowerCase();
    if (validLower.size > 0 && !validLower.has(sEmp)) continue;
    const yr = Number(sheet.year);
    const mo = Number(sheet.month);
    if (!Number.isInteger(yr) || !Number.isInteger(mo) || mo < 1 || mo > 12) continue;

    for (const [dayKey, entry] of Object.entries(sheet.customEntries)) {
      if (!entry) continue;
      const dayNum = Number(entry.day || dayKey);
      if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > new Date(yr, mo, 0).getDate()) continue;
      const hasEntryAttendance = Boolean(
        cleanTimeVal(entry.amArrival) ||
          cleanTimeVal(entry.amDeparture) ||
          cleanTimeVal(entry.pmArrival) ||
          cleanTimeVal(entry.pmDeparture) ||
          Number(entry.hours) > 0
      );
      if (!hasEntryAttendance) continue;

      const dateStr = `${yr}-${String(mo).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      mergeIntoDate(
        {
          id: `dttr-${yr}-${mo}-${dayNum}`,
          employeeId: canonicalEmpId || sheet.employeeId,
          date: dateStr,
          amArrival: cleanTimeVal(entry.amArrival),
          amDeparture: cleanTimeVal(entry.amDeparture),
          pmArrival: cleanTimeVal(entry.pmArrival),
          pmDeparture: cleanTimeVal(entry.pmDeparture),
          timeIn: cleanTimeVal(entry.amArrival) || cleanTimeVal(entry.pmArrival),
          timeOut: cleanTimeVal(entry.pmDeparture) || cleanTimeVal(entry.amDeparture),
          totalHours: Math.min(MAX_DAILY_OJT_HOURS, Math.max(0, Number(entry.hours) || 0)),
          status: 'present',
          notes: entry.tasks || undefined,
        } as TimeRecord,
        true
      );
    }
  }

  // 4. Finalize per-day 8-hour cap, automatic late deduction, Present/Late punctuality, and Off-site evaluation
  const amStartMins = parseTimeToMinutes(workStartTime || '08:00') ?? OFFICIAL_AM_START_MINS;
  const pmStartMins = OFFICIAL_PM_START_MINS;

  const finalizedRecords: ConsolidatedAttendanceRecord[] = [];

  for (const [, rawRec] of byDate.entries()) {
    if (!hasRealAttendanceActivity(rawRec)) continue;

    const safeTimeOut =
      rawRec.timeOut && rawRec.timeOut !== rawRec.timeIn ? rawRec.timeOut : undefined;
    const isBridgePmIn =
      (rawRec.pmArrival === '13:00:00' || rawRec.pmArrival === '1:00 PM') &&
      !rawRec.pmArrivalFaceVerified;

    const slotMinutes = calculate4SlotMinutes(
      rawRec.amArrival,
      rawRec.amDeparture,
      rawRec.pmArrival,
      rawRec.pmDeparture,
      rawRec.timeIn,
      safeTimeOut,
      workStartTime,
      workEndTime
    );

    const lateMinutes = calculateLateMinutes(
      rawRec.amArrival || (rawRec.timeIn && !rawRec.pmArrival ? rawRec.timeIn : undefined),
      rawRec.pmArrival,
      workStartTime,
      isBridgePmIn
    );

    // Stored totals are only authoritative when legacy rows have no timestamps.
    const hasPunch = Boolean(rawRec.amArrival || rawRec.amDeparture || rawRec.pmArrival ||
      rawRec.pmDeparture || rawRec.timeIn || rawRec.timeOut);
    const renderedMinutes = hasPunch
      ? slotMinutes
      : Math.min(MAX_DAILY_OJT_HOURS, Math.max(0, Number(rawRec.totalHours) || 0)) * 60;

    const amInMins = rawRec.amArrival ? parseTimeToMinutes(rawRec.amArrival) : null;
    const pmInMins = !isBridgePmIn && rawRec.pmArrival ? parseTimeToMinutes(rawRec.pmArrival) : null;
    const fallbackInMins = !rawRec.amArrival && !rawRec.pmArrival && rawRec.timeIn ? parseTimeToMinutes(rawRec.timeIn) : null;

    // A day is Late if morning arrival > 8:00 AM, afternoon arrival > 1:00 PM, only PM shift attended (> 8:00 AM), or status === 'late'
    const isAmLate = amInMins !== null && amInMins > amStartMins;
    const isPmLate = pmInMins !== null && (amInMins !== null ? pmInMins > pmStartMins : pmInMins > amStartMins);
    const isFallbackLate = fallbackInMins !== null && fallbackInMins > amStartMins;
    const isLate =
      isAmLate ||
      isPmLate ||
      isFallbackLate ||
      (amInMins === null && pmInMins === null && fallbackInMins === null && rawRec.status === 'late');

    const punctuality: 'present' | 'late' = isLate ? 'late' : 'present';

    const hasInPunch = Boolean(rawRec.amArrival || rawRec.pmArrival || rawRec.timeIn);
    const hasOutPunch = Boolean(rawRec.pmDeparture || rawRec.amDeparture || safeTimeOut);
    const inExplicitlyOutside =
      !rawRec._fromDttrOnly &&
      hasInPunch &&
      rawRec.timeInGeofenced === false &&
      rawRec.amArrivalGeofenced !== true &&
      rawRec.pmArrivalGeofenced !== true;
    const outExplicitlyOutside =
      !rawRec._fromDttrOnly &&
      hasOutPunch &&
      rawRec.timeOutGeofenced === false &&
      rawRec.pmDepartureGeofenced !== true &&
      rawRec.amDepartureGeofenced !== true;
    const isOffsite = rawRec.status === 'offsite' || inExplicitlyOutside || outExplicitlyOutside;

    const normalizedStatus: TimeRecord['status'] =
      rawRec.status === 'offsite'
        ? 'offsite'
        : isLate
          ? 'late'
          : 'present';

    const { _fromDttrOnly: _, ...cleanBase } = rawRec;
    const monthKey = rawRec.date.slice(0, 7);

    finalizedRecords.push({
      ...cleanBase,
      timeInGeofenced: rawRec.timeInGeofenced ?? true,
      timeOutGeofenced: hasOutPunch ? (rawRec.timeOutGeofenced ?? true) : true,
      totalHours: minutesToHours(renderedMinutes),
      renderedMinutes,
      status: normalizedStatus,
      punctuality,
      lateMinutes,
      isOffsite,
      monthKey,
    });
  }

  finalizedRecords.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // 5. Aggregate whole-year cumulative totals & separate monthly records
  let cumulativeMinutes = 0;
  let totalLateMinutes = 0;
  let presentCount = 0;
  let lateCount = 0;
  let offsiteCount = 0;

  const monthBuckets = new Map<string, ConsolidatedAttendanceRecord[]>();

  for (const rec of finalizedRecords) {
    cumulativeMinutes += rec.renderedMinutes;
    totalLateMinutes += rec.lateMinutes || 0;
    if (rec.punctuality === 'late') lateCount++;
    else presentCount++;
    if (rec.isOffsite) offsiteCount++;

    const list = monthBuckets.get(rec.monthKey) || [];
    list.push(rec);
    monthBuckets.set(rec.monthKey, list);
  }

  const monthlySummaries: MonthlyOjtSummary[] = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, monthRecs]) => {
      const [yrStr, moStr] = monthKey.split('-');
      const year = parseInt(yrStr, 10);
      const month = parseInt(moStr, 10);
      const monthHrs = sumRenderedHours(monthRecs);
      const monthLateMins = monthRecs.reduce((s, r) => s + (r.lateMinutes || 0), 0);
      const mPresent = monthRecs.filter((r) => r.punctuality === 'present').length;
      const mLate = monthRecs.filter((r) => r.punctuality === 'late').length;
      const mOffsite = monthRecs.filter((r) => r.isOffsite).length;

      return {
        monthKey,
        year,
        month,
        label: `${MONTH_FULL_NAMES[month - 1] || monthKey} ${year}`,
        shortLabel: `${MONTH_SHORT_NAMES[month - 1] || monthKey} ${year}`,
        totalHours: monthHrs,
        totalLateMinutes: monthLateMins,
        renderedDays: monthRecs.length,
        presentCount: mPresent,
        lateCount: mLate,
        offsiteCount: mOffsite,
        records: monthRecs,
      };
    });

  // 6. Active today shift status for real-time banner display
  const todayStr = getDTRSessionDate(new Date());
  const todayRec = finalizedRecords.find((r) => r.date === todayStr);
  let activeTodayShift: ActiveTodayShiftInfo = {
    isClockedIn: false,
    activePeriod: null,
    clockedInAt: null,
    renderedTodayHours: todayRec?.totalHours || 0,
    remainingTodayHours: Math.max(
      0,
      Math.round((MAX_DAILY_OJT_HOURS - (todayRec?.totalHours || 0)) * 100) / 100
    ),
  };

  if (todayRec) {
    const isBridgeAmOut = todayRec.amDeparture === '12:00:00' && !todayRec.amDepartureFaceVerified;
    const isBridgePmIn = todayRec.pmArrival === '13:00:00' && !todayRec.pmArrivalFaceVerified;
    const hasRealAmOut = Boolean(todayRec.amDeparture && !isBridgeAmOut);
    const hasRealPmIn = Boolean(todayRec.pmArrival && !isBridgePmIn);
    const hasRealPmOut = Boolean(todayRec.pmDeparture);

    if (hasRealPmIn && !hasRealPmOut) {
      activeTodayShift = {
        isClockedIn: true,
        activePeriod: 'PM',
        clockedInAt: todayRec.pmArrival || null,
        renderedTodayHours: todayRec.totalHours || 0,
        remainingTodayHours: Math.max(
          0,
          Math.round((MAX_DAILY_OJT_HOURS - (todayRec.totalHours || 0)) * 100) / 100
        ),
      };
    } else if (todayRec.amArrival && !hasRealAmOut && !hasRealPmOut) {
      activeTodayShift = {
        isClockedIn: true,
        activePeriod: 'AM',
        clockedInAt: todayRec.amArrival,
        renderedTodayHours: todayRec.totalHours || 0,
        remainingTodayHours: Math.max(
          0,
          Math.round((MAX_DAILY_OJT_HOURS - (todayRec.totalHours || 0)) * 100) / 100
        ),
      };
    }
  }

  return {
    records: finalizedRecords,
    cumulativeHours: minutesToHours(cumulativeMinutes),
    totalLateMinutes,
    totalRenderedDays: finalizedRecords.length,
    presentCount,
    lateCount,
    offsiteCount,
    monthlySummaries,
    activeTodayShift,
  };
}

export function formatLateDuration(lateMinutes?: number | null): string {
  const mins = Math.round(Number(lateMinutes) || 0);
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export { formatRenderedHours, MAX_DAILY_OJT_HOURS };
