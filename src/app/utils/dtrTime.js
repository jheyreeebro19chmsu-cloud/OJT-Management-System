export function parseTimeToMinutes(t) {
  const exact = parseTimeToExactMinutes(t);
  return exact === null ? null : Math.floor(exact);
}

function parseTimeToExactMinutes(t) {
  if (!t || typeof t !== 'string') return null;
  const trimmed = t.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (match) {
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const s = match[3] ? parseInt(match[3], 10) : 0;
    const ampm = (match[4] || '').toUpperCase();
    if (m > 59 || s > 59 || (ampm ? h < 1 || h > 12 : h > 23)) return null;
    if (ampm === 'PM' && h !== 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    return h * 60 + m + (Number.isFinite(s) ? s / 60 : 0);
  }
  return null;
}

const MINIMUM_TEST_MINUTES = 0.6; // Preserve the existing 0.01 hour verification credit.
export const MAX_DAILY_OJT_HOURS = 8;
export const OFFICIAL_AM_START_MINS = 8 * 60; // 8:00 AM
export const OFFICIAL_AM_END_MINS = 12 * 60; // 12:00 PM (4 hrs max)
export const OFFICIAL_PM_START_MINS = 13 * 60; // 1:00 PM
export const OFFICIAL_PM_END_MINS = 17 * 60; // 5:00 PM (4 hrs max)

/**
 * Calculates daily rendered OJT minutes from AM & PM Time In / Time Out slots:
 * - Official AM schedule: 8:00 AM – 12:00 PM (max 4 hrs). Arriving after 8:00 AM automatically deducts late minutes/hours;
 *   clocking out after 12:00 PM does not add extra AM time or erase AM lateness.
 * - Official PM schedule: 1:00 PM – 5:00 PM (max 4 hrs). Arriving after 1:00 PM automatically deducts PM late minutes/hours;
 *   clocking out after 5:00 PM does not add overtime or erase AM/PM lateness.
 * - Uses official DTR HH:MM whole-minute precision (so 08:00:45 -> 8:00 AM gives full 4.00h, never 3.99h),
 *   while preserving 0.01h for sub-minute verification test punches.
 * - Strict daily maximum: 8.00 rendered hours per day.
 */
export function calculate4SlotMinutes(
  amIn,
  amOut,
  pmIn,
  pmOut,
  legacyIn,
  legacyOut,
  workStartTime = '08:00',
  workEndTime = '17:00'
) {
  const amStart = parseTimeToMinutes(workStartTime) ?? OFFICIAL_AM_START_MINS;
  const amEnd = OFFICIAL_AM_END_MINS;
  const pmStart = OFFICIAL_PM_START_MINS;
  const pmEnd = parseTimeToMinutes(workEndTime) ?? OFFICIAL_PM_END_MINS;

  const amInMin = parseTimeToMinutes(amIn);
  const amOutMin = parseTimeToMinutes(amOut);
  const pmInMin = parseTimeToMinutes(pmIn);
  const pmOutMin = parseTimeToMinutes(pmOut);

  const amInExact = parseTimeToExactMinutes(amIn);
  const amOutExact = parseTimeToExactMinutes(amOut);
  const pmInExact = parseTimeToExactMinutes(pmIn);
  const pmOutExact = parseTimeToExactMinutes(pmOut);

  // Older imports inserted a noon break even for evening-only punches.
  if (amInMin !== null && amInMin >= pmStart && amOutMin === amEnd && pmInMin === pmStart) {
    return pmOutMin === null ? 0 : calculateSpanMinutes(amIn, pmOut, workStartTime, workEndTime);
  }

  let minutes = 0;
  let subMinuteTest = false;

  if (amInExact !== null && amOutExact !== null && amOutExact > amInExact && amOutExact - amInExact < 0.6) {
    subMinuteTest = true;
  }
  if (pmInExact !== null && pmOutExact !== null && pmOutExact > pmInExact && pmOutExact - pmInExact < 0.6) {
    subMinuteTest = true;
  }

  // 1. Morning schedule (AM Time In -> AM Time Out)
  if (amInMin !== null && amOutMin !== null && amOutMin > amInMin) {
    const rawElapsed = amOutMin - amInMin;
    if (pmInMin === null && pmOutMin === null && amInMin < amEnd && amOutMin > pmStart) {
      // Single continuous span stored in amIn -> amOut across morning & afternoon
      const morningPart = Math.max(0, Math.min(amOutMin, amEnd) - Math.max(amInMin, amStart));
      const afternoonPart = Math.max(0, Math.min(amOutMin, pmEnd) - Math.max(amInMin, pmStart));
      minutes += morningPart + afternoonPart;
    } else if (amOutMin > amStart && amInMin < amEnd) {
      // Overlaps official AM shift [8:00 AM, 12:00 PM] -> automatically deducts late arrival & early out
      const effIn = Math.max(amInMin, amStart);
      const effOut = Math.min(amOutMin, amEnd);
      minutes += Math.max(0, effOut - effIn);
    } else if (amOutMin <= amStart) {
      // Pre-8:00 AM / dawn shift fallback (caps at 4h)
      minutes += Math.min(240, rawElapsed);
    }
  }

  // 2. Afternoon schedule (PM Time In -> PM Time Out)
  if (pmInMin !== null && pmOutMin !== null && pmOutMin > pmInMin) {
    const rawElapsed = pmOutMin - pmInMin;
    if (pmOutMin > pmStart && pmInMin < pmEnd) {
      // Overlaps official PM shift [1:00 PM, 5:00 PM] -> automatically deducts PM late arrival & caps at 5:00 PM
      const effIn = Math.max(pmInMin, pmStart);
      const effOut = Math.min(pmOutMin, pmEnd);
      minutes += Math.max(0, effOut - effIn);
    } else if (pmInMin >= pmEnd && minutes === 0 && amInMin === null) {
      // Pure evening HTE shift when no daytime shift existed (caps at 4h)
      minutes += Math.min(240, rawElapsed);
    }
  }

  // 3. Cross-noon 2-punch fallback (AM Time In -> PM Time Out without separate lunch punches)
  if (amInMin !== null && pmOutMin !== null && amOutMin === null && pmInMin === null && pmOutMin > amInMin) {
    const morningPart =
      amInMin < amEnd && pmOutMin > amStart
        ? Math.max(0, Math.min(pmOutMin, amEnd) - Math.max(amInMin, amStart))
        : 0;
    const afternoonPart =
      pmOutMin > pmStart && amInMin < pmEnd
        ? Math.max(0, Math.min(pmOutMin, pmEnd) - Math.max(amInMin, pmStart))
        : 0;
    minutes += morningPart + afternoonPart;
  }

  if (!amIn && !amOut && !pmIn && !pmOut && legacyIn && legacyOut) {
    return calculateSpanMinutes(legacyIn, legacyOut, workStartTime, workEndTime);
  }

  if (minutes === 0 && subMinuteTest) {
    return MINIMUM_TEST_MINUTES;
  }
  return Math.min(MAX_DAILY_OJT_HOURS * 60, minutes);
}

function calculateSpanMinutes(
  timeIn,
  timeOut,
  workStartTime = '08:00',
  workEndTime = '17:00'
) {
  if (!timeIn || !timeOut || timeIn.trim() === timeOut.trim()) return 0;
  const inExact = parseTimeToExactMinutes(timeIn);
  const outExact = parseTimeToExactMinutes(timeOut);
  if (inExact === null || outExact === null) return 0;
  const exactDiff = outExact - inExact;
  if (exactDiff <= 0) return 0;
  if (exactDiff < 0.6) return MINIMUM_TEST_MINUTES;

  const inTotal = parseTimeToMinutes(timeIn);
  const outTotal = parseTimeToMinutes(timeOut);
  if (inTotal === null || outTotal === null || outTotal <= inTotal) return MINIMUM_TEST_MINUTES;

  const amStart = parseTimeToMinutes(workStartTime) ?? OFFICIAL_AM_START_MINS;
  const amEnd = OFFICIAL_AM_END_MINS;
  const pmStart = OFFICIAL_PM_START_MINS;
  const pmEnd = parseTimeToMinutes(workEndTime) ?? OFFICIAL_PM_END_MINS;

  // Clip daytime attendance against official AM [8:00, 12:00] + PM [13:00, 17:00] windows so late minutes are deducted
  if (outTotal > amStart && inTotal < pmEnd) {
    const morningPart = Math.max(0, Math.min(outTotal, amEnd) - Math.max(inTotal, amStart));
    const afternoonPart = Math.max(0, Math.min(outTotal, pmEnd) - Math.max(inTotal, pmStart));
    const totalSchedMins = morningPart + afternoonPart;
    return Math.min(MAX_DAILY_OJT_HOURS * 60, totalSchedMins);
  }

  return Math.min(MAX_DAILY_OJT_HOURS * 60, outTotal - inTotal);
}

export function minutesToHours(minutes) {
  return Math.round(minutes * 100 / 60) / 100;
}

export function calculate4SlotHours(...args) {
  return minutesToHours(calculate4SlotMinutes(...args));
}

export function calculateTotalHours(...args) {
  return minutesToHours(calculateSpanMinutes(...args));
}
