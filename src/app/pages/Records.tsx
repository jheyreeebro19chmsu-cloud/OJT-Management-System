import {
  Calendar,
  Clock,
  MapPin,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  FileText,
  AlertTriangle,
  CheckCircle,
  ShieldOff,
  RefreshCw,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useApp } from '../store/AppContext';
import * as supabaseService from '../services/supabaseService';
import type { MonthlyDttrRecord, TimeRecord } from '../types';
import { formatTime, formatRenderedHours, MAX_DAILY_OJT_HOURS } from '../utils/geo';
import { consolidateTraineeAttendance, formatLateDuration } from '../utils/ojtAttendanceSummary';
import { MonthlyDTTRView } from '../components/MonthlyDTTRView';
import { getPaginationWindow } from '../utils/pagination';

const STATUS_COLORS: Record<string, string> = {
  present: 'bg-green-100 text-green-700',
  late: 'bg-orange-100 text-orange-700',
  absent: 'bg-red-100 text-red-700',
  overtime: 'bg-blue-100 text-blue-700',
  'half-day': 'bg-yellow-100 text-yellow-700',
  offsite: 'bg-purple-100 text-purple-700 border border-purple-200',
};

interface RecordPhotoThumbnailProps {
  src?: string | null;
  label: string;
  borderClass: string;
  onClick: (src: string, label: string) => void;
  onFailed?: () => void;
}

function RecordPhotoThumbnail({
  src,
  label,
  borderClass,
  onClick,
  onFailed,
}: RecordPhotoThumbnailProps) {
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  // If no source or failed to load, completely remove unseen picture
  if (!src || hasError) return null;
  const trimmed = src.trim();
  if (
    !trimmed ||
    trimmed === 'null' ||
    trimmed === 'undefined' ||
    trimmed.includes('/face-photos/') ||
    (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('data:image/'))
  ) {
    return null;
  }

  return (
    <div className={`mt-2 w-full ${!isLoaded ? 'hidden' : 'block'}`}>
      <button
        type="button"
        onClick={() => onClick(trimmed, label)}
        className="w-full group cursor-pointer focus:outline-hidden text-left"
      >
        <img
          src={trimmed}
          alt=""
          onLoad={() => setIsLoaded(true)}
          onError={() => {
            setHasError(true);
            onFailed?.();
          }}
          className={`w-full h-16 object-cover rounded-lg border ${borderClass} transition-opacity duration-200`}
        />
        {isLoaded && (
          <p className="text-xs text-center text-gray-400 mt-1 group-hover:text-gray-600 transition-colors">
            Tap to enlarge
          </p>
        )}
      </button>
    </div>
  );
}

export function Records() {
  const {
    currentUser,
    getCurrentEmployee,
    timeRecords: contextTimeRecords,
    monthlyDttrs: contextMonthlyDttrs,
    settings,
    updateTimeRecord,
    refreshData,
  } = useApp();
  const employee = getCurrentEmployee();
  const currentEmp = employee || getCurrentEmployee();
  const empLookupId = currentEmp?.id || currentEmp?.employeeId || currentUser?.id || currentUser?.employeeId || '';

  const [searchParams, setSearchParams] = useSearchParams();
  const [viewMode, setViewModeState] = useState<'timeline' | 'monthly_dttr'>(() => {
    const fromUrl = searchParams.get('view');
    if (fromUrl === 'monthly_dttr' || fromUrl === 'dttr') return 'monthly_dttr';
    if (fromUrl === 'timeline') return 'timeline';
    const saved = typeof window !== 'undefined' ? sessionStorage.getItem('app_records_view') : null;
    if (saved === 'monthly_dttr' || saved === 'timeline') return saved;
    return 'monthly_dttr';
  });

  const nowInit = new Date();
  const [dttrMonth, setDttrMonth] = useState<number>(nowInit.getMonth() + 1);
  const [dttrYear, setDttrYear] = useState<number>(nowInit.getFullYear());

  // Live cloud records & monthly DTTR store for real-time cross-device updates
  const [cloudTimeRecords, setCloudTimeRecords] = useState<TimeRecord[]>([]);
  const [cloudMonthlyDttrs, setCloudMonthlyDttrs] = useState<MonthlyDttrRecord[]>([]);
  const [liveSyncVersion, setLiveSyncVersion] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(() => new Date());
  const [isSyncingLive, setIsSyncingLive] = useState(false);

  const validEmpIds = useMemo(
    () =>
      Array.from(
        new Set(
          [
            currentEmp?.id,
            currentEmp?.employeeId,
            currentEmp?.email,
            currentUser?.id,
            currentUser?.employeeId,
            currentUser?.email,
          ].filter(Boolean) as string[]
        )
      ),
    [
      currentEmp?.id,
      currentEmp?.employeeId,
      currentEmp?.email,
      currentUser?.id,
      currentUser?.employeeId,
      currentUser?.email,
    ]
  );

  const syncLiveAttendance = useCallback(
    async (force = true) => {
      if (!empLookupId) return;
      setIsSyncingLive(true);
      try {
        await Promise.allSettled([
          supabaseService
            .fetchTimeRecordsForEmployee(empLookupId, validEmpIds, { force })
            .then((records) => {
              if (Array.isArray(records) && records.length > 0) {
                setCloudTimeRecords((prev) => {
                  const map = new Map<string, TimeRecord>();
                  prev.forEach((r) =>
                    map.set(`${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`, r)
                  );
                  records.forEach((r) => {
                    const k = `${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`;
                    map.set(k, { ...(map.get(k) || {}), ...r });
                  });
                  return Array.from(map.values());
                });
              }
            }),
          supabaseService.fetchDttrStoreFromStorage(force).then((dttrStore) => {
            if (!dttrStore) return;
            if (Array.isArray(dttrStore.monthlyDttrs) && dttrStore.monthlyDttrs.length > 0) {
              setCloudMonthlyDttrs((prev) => supabaseService.mergeMonthlyDttrsList(dttrStore.monthlyDttrs, prev));
            }
            if (Array.isArray(dttrStore.timeRecords) && dttrStore.timeRecords.length > 0) {
              const validLower = new Set(validEmpIds.map((id) => id.toLowerCase()));
              const matched = dttrStore.timeRecords.filter(
                (r) => r?.employeeId && validLower.has(String(r.employeeId).toLowerCase())
              );
              if (matched.length > 0) {
                setCloudTimeRecords((prev) => {
                  const map = new Map<string, TimeRecord>();
                  prev.forEach((r) =>
                    map.set(`${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`, r)
                  );
                  matched.forEach((r) => {
                    const k = `${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`;
                    map.set(k, { ...(map.get(k) || {}), ...r });
                  });
                  return Array.from(map.values());
                });
              }
            }
          }),
          refreshData?.(force ? ({ force: true } as any) : undefined),
        ]);
        setLastSyncedAt(new Date());
      } finally {
        setIsSyncingLive(false);
      }
    },
    [empLookupId, validEmpIds, refreshData]
  );

  useEffect(() => {
    const fromUrl = searchParams.get('view');
    if (fromUrl === 'monthly_dttr' || fromUrl === 'dttr') {
      setViewModeState('monthly_dttr');
      try {
        sessionStorage.setItem('app_records_view', 'monthly_dttr');
      } catch {}
    } else if (fromUrl === 'timeline') {
      setViewModeState('timeline');
      try {
        sessionStorage.setItem('app_records_view', 'timeline');
      } catch {}
    }
  }, [searchParams]);

  // Real-time listeners: local punch events, cross-tab storage, focus/visibility, Supabase Realtime, and 12s live poll
  useEffect(() => {
    if (!empLookupId) return;
    void syncLiveAttendance(true);

    const validLower = new Set(validEmpIds.map((v) => v.toLowerCase()));

    const handleLiveDttrEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const incomingTime: TimeRecord[] = Array.isArray(detail?.timeRecords) ? detail.timeRecords : [];
      if (incomingTime.length > 0) {
        const relevant = incomingTime.filter(
          (r) => r?.employeeId && validLower.has(String(r.employeeId).toLowerCase())
        );
        if (relevant.length > 0) {
          setCloudTimeRecords((prev) => {
            const map = new Map<string, TimeRecord>();
            prev.forEach((r) =>
              map.set(`${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`, r)
            );
            relevant.forEach((r) => {
              const k = `${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`;
              map.set(k, { ...(map.get(k) || {}), ...r });
            });
            return Array.from(map.values());
          });
        }
      }
      const incomingMonthly: MonthlyDttrRecord[] = Array.isArray(detail?.monthlyDttrs) ? detail.monthlyDttrs : [];
      if (incomingMonthly.length > 0) {
        setCloudMonthlyDttrs((prev) => supabaseService.mergeMonthlyDttrsList(incomingMonthly, prev));
      }
      setLiveSyncVersion((v) => v + 1);
      setLastSyncedAt(new Date());
    };

    const handleStorageOrFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setLiveSyncVersion((v) => v + 1);
      void syncLiveAttendance(true);
    };

    window.addEventListener('ojt_live_dttr_updated', handleLiveDttrEvent as EventListener);
    window.addEventListener('storage', handleStorageOrFocus);
    window.addEventListener('focus', handleStorageOrFocus);
    document.addEventListener('visibilitychange', handleStorageOrFocus);

    const pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void syncLiveAttendance(true);
      }
    }, 12000);

    let realtimeChannel: any = null;
    if (isSupabaseConfigured()) {
      try {
        realtimeChannel = supabase
          .channel(`records-live-${empLookupId}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'time_records' },
            (payload: any) => {
              const row = payload?.new || payload?.old;
              const rowEmp = String(row?.employee_id || row?.employeeId || '').toLowerCase();
              if (!rowEmp || validLower.has(rowEmp)) {
                void syncLiveAttendance(true);
              }
            }
          )
          .subscribe();
      } catch {}
    }

    return () => {
      window.removeEventListener('ojt_live_dttr_updated', handleLiveDttrEvent as EventListener);
      window.removeEventListener('storage', handleStorageOrFocus);
      window.removeEventListener('focus', handleStorageOrFocus);
      document.removeEventListener('visibilitychange', handleStorageOrFocus);
      clearInterval(pollTimer);
      if (realtimeChannel) {
        try {
          supabase.removeChannel(realtimeChannel);
        } catch {}
      }
    };
  }, [empLookupId, validEmpIds, syncLiveAttendance]);

  const setViewMode = (mode: 'timeline' | 'monthly_dttr') => {
    setViewModeState(mode);
    try {
      sessionStorage.setItem('app_records_view', mode);
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.set('view', mode);
      setSearchParams(nextParams, { replace: true });
    } catch {}
  };

  const [filterMonth, setFilterMonth] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [photoModal, setPhotoModal] = useState<{ src: string; label: string } | null>(null);

  // Authoritative consolidated OJT attendance across the ENTIRE YEAR (e.g. November + December + all months)
  const consolidated = useMemo(() => {
    const mergedMonthly = supabaseService.mergeMonthlyDttrsList(
      cloudMonthlyDttrs,
      contextMonthlyDttrs || []
    );
    return consolidateTraineeAttendance({
      timeRecords: [...(contextTimeRecords || []), ...cloudTimeRecords],
      monthlyDttrs: mergedMonthly,
      employeeIds: validEmpIds,
      workStartTime: settings.workStartTime,
      workEndTime: settings.workEndTime,
      lateThresholdMinutes: settings.lateThresholdMinutes,
      includeLocalBackups: true,
    });
  }, [
    contextTimeRecords,
    cloudTimeRecords,
    contextMonthlyDttrs,
    cloudMonthlyDttrs,
    validEmpIds,
    settings.workStartTime,
    settings.workEndTime,
    settings.lateThresholdMinutes,
    liveSyncVersion,
  ]);

  const allRecords = consolidated.records;

  const filteredRecords = useMemo(() => {
    if (viewMode === 'monthly_dttr' || filterMonth === 'all') {
      return allRecords;
    }
    return allRecords.filter((r) => r.date.startsWith(filterMonth));
  }, [allRecords, filterMonth, viewMode]);

  const [currentPage, setCurrentPage] = useState(1);
  const RECORDS_PER_PAGE = 10;
  const totalPages = Math.ceil(filteredRecords.length / RECORDS_PER_PAGE) || 1;
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * RECORDS_PER_PAGE;
    return filteredRecords.slice(start, start + RECORDS_PER_PAGE);
  }, [filteredRecords, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterMonth]);

  // Whole-year figures displayed in the blue DTR header (always accumulated across the entire year)
  const allTotalHours = consolidated.cumulativeHours;
  const yearPresentCount = consolidated.presentCount;
  const yearLateCount = consolidated.lateCount;
  const yearOutsideCount = consolidated.offsiteCount;
  const yearLateMinutes = consolidated.totalLateMinutes;

  // Filtered period subtotal (used only for the Log History period filter bar below)
  const filteredPeriodHours = useMemo(
    () => Math.round(filteredRecords.reduce((s, r) => s + (r.totalHours || 0), 0) * 100) / 100,
    [filteredRecords]
  );

  const requiredHours = Number(currentEmp?.requiredHours) > 0 ? Number(currentEmp?.requiredHours) : 600;
  const remainingHours = Math.max(0, Math.round((requiredHours - allTotalHours) * 100) / 100);
  const progressPercent = Math.min(
    100,
    allTotalHours > 0 ? Math.max(1, Math.round((allTotalHours / requiredHours) * 100)) : 0
  );

  // Generate month options (All Months + every month with records + last 6 months)
  const monthOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (let i = 0; i < 6; i++) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      map.set(value, label);
    }
    consolidated.monthlySummaries.forEach((m) => {
      if (!map.has(m.monthKey)) {
        map.set(m.monthKey, m.label);
      }
    });
    const sortedEntries = Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));

    return [
      {
        value: 'all',
        label: `All Months (Consolidated OJT • ${allRecords.length} day${allRecords.length === 1 ? '' : 's'} • ${formatRenderedHours(allTotalHours)} hrs)`,
      },
      ...sortedEntries.map(([value, baseLabel]) => {
        const summaryForMonth = consolidated.monthlySummaries.find((m) => m.monthKey === value);
        const countInMonth = summaryForMonth?.renderedDays || 0;
        const hrsInMonth = summaryForMonth?.totalHours || 0;
        return {
          value,
          label: `${baseLabel} (${countInMonth} day${countInMonth === 1 ? '' : 's'} • ${formatRenderedHours(hrsInMonth)} hrs)`,
        };
      }),
    ];
  }, [consolidated.monthlySummaries, allRecords.length, allTotalHours]);

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr + 'T00:00:00');
    return {
      day: d.toLocaleDateString('en-US', { weekday: 'short' }),
      date: d.getDate(),
      month: d.toLocaleDateString('en-US', { month: 'short' }),
    };
  };

  const activeSelectedMonthKey = `${dttrYear}-${String(dttrMonth).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className={`bg-gradient-to-br from-blue-800 to-blue-900 rounded-3xl p-5 text-white shadow-lg ${
          viewMode === 'monthly_dttr' ? 'no-print' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-2">
              <FileText size={18} />
              <h2 className="font-bold text-lg">Daily Time Records</h2>
            </div>
            <button
              type="button"
              onClick={() => void syncLiveAttendance(true)}
              title={`Last synced at ${lastSyncedAt.toLocaleTimeString()} — click to refresh`}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-300/30 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-400/25 transition-colors cursor-pointer"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>Live Sync • {MAX_DAILY_OJT_HOURS} hrs/day max</span>
              <RefreshCw size={10} className={isSyncingLive ? 'animate-spin' : ''} />
            </button>
          </div>

          <div className="flex bg-white/10 p-1 rounded-2xl border border-white/20">
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'timeline'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-blue-200 hover:text-white'
              }`}
            >
              Log History
            </button>
            <button
              type="button"
              onClick={() => setViewMode('monthly_dttr')}
              className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'monthly_dttr'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-blue-200 hover:text-white'
              }`}
            >
              Official Monthly DTTR
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <p className="text-blue-200 text-xs">
            {currentEmp?.name} • {currentEmp?.employeeId || 'OJT Trainee'}
          </p>
          {consolidated.activeTodayShift.isClockedIn && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/30 text-[11px] font-semibold text-amber-100">
              <Clock size={11} className="text-amber-300" />
              <span>
                Active {consolidated.activeTodayShift.activePeriod} Shift (In:{' '}
                {consolidated.activeTodayShift.clockedInAt
                  ? formatTime(consolidated.activeTodayShift.clockedInAt)
                  : 'Today'}
                ) • Rendered Today: {formatRenderedHours(consolidated.activeTodayShift.renderedTodayHours)} /{' '}
                {MAX_DAILY_OJT_HOURS} hrs
              </span>
            </span>
          )}
        </div>

        {/* Whole-Year Consolidated OJT Progress Indicator */}
        <div className="bg-white/10 rounded-2xl p-3 mb-3 border border-white/15">
          <div className="flex justify-between items-center text-xs mb-1.5 font-medium gap-2 flex-wrap">
            <span className="text-blue-200">Cumulative OJT Progress (Whole Year)</span>
            <span className="text-white font-bold">
              {formatRenderedHours(allTotalHours)} / {requiredHours} hrs ({progressPercent}%)
            </span>
          </div>
          <div className="w-full bg-black/20 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-linear-to-r from-emerald-400 to-teal-300 h-2.5 rounded-full transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="flex justify-between items-center text-[10px] text-blue-200 mt-1 gap-2 flex-wrap">
            <span>
              {consolidated.totalRenderedDays} Total Verified Attendance Day
              {consolidated.totalRenderedDays === 1 ? '' : 's'} • AM &amp; PM Schedule (Max {MAX_DAILY_OJT_HOURS} hrs/day)
              {yearLateMinutes > 0 ? ` • Late Deducted: -${formatLateDuration(yearLateMinutes)}` : ''}
            </span>
            <span>{formatRenderedHours(remainingHours)} hrs remaining</span>
          </div>

          {/* Separate Monthly Breakdown Pills (e.g. November + December -> Consolidated Total) */}
          {consolidated.monthlySummaries.length > 0 && (
            <div className="mt-2.5 pt-2 border-t border-white/15 flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] uppercase tracking-wider text-blue-200 font-bold mr-1">
                Monthly Records:
              </span>
              {consolidated.monthlySummaries.map((m) => {
                const isSelectedMonth =
                  viewMode === 'monthly_dttr'
                    ? m.monthKey === activeSelectedMonthKey
                    : filterMonth === m.monthKey;
                return (
                  <button
                    key={m.monthKey}
                    type="button"
                    onClick={() => {
                      if (viewMode === 'monthly_dttr') {
                        setDttrYear(m.year);
                        setDttrMonth(m.month);
                      } else {
                        setFilterMonth(filterMonth === m.monthKey ? 'all' : m.monthKey);
                      }
                    }}
                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border ${
                      isSelectedMonth
                        ? 'bg-white text-blue-900 border-white shadow-xs'
                        : 'bg-white/10 text-blue-100 border-white/15 hover:bg-white/20'
                    }`}
                    title={`View ${m.label} (${m.renderedDays} day${m.renderedDays === 1 ? '' : 's'}, ${m.presentCount} Present, ${m.lateCount} Late)`}
                  >
                    {m.shortLabel}: {formatRenderedHours(m.totalHours)} hrs ({m.renderedDays}d)
                  </button>
                );
              })}
              {consolidated.monthlySummaries.length > 1 && (
                <span className="ml-auto text-[10px] font-bold text-emerald-300">
                  Whole-Year Consolidated: {formatRenderedHours(allTotalHours)} hrs
                </span>
              )}
            </div>
          )}
        </div>

        {/* Whole-Year Summary Cards (Always Calculated Across the Entire Year) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="bg-white/15 rounded-2xl p-2.5 text-center">
            <p className="text-xl font-bold">{formatRenderedHours(allTotalHours)}</p>
            <p className="text-blue-200 text-xs">Total Rendered Hours</p>
          </div>
          <div className="bg-white/15 rounded-2xl p-2.5 text-center">
            <p className="text-xl font-bold">{yearPresentCount}</p>
            <p className="text-blue-200 text-xs">Number of Presents</p>
          </div>
          <div className="bg-white/15 rounded-2xl p-2.5 text-center">
            <p className="text-xl font-bold">{yearLateCount}</p>
            <p className="text-blue-200 text-xs">
              Number of Lates{yearLateMinutes > 0 ? ` (-${formatLateDuration(yearLateMinutes)})` : ''}
            </p>
          </div>
          <div className={`rounded-2xl p-2.5 text-center ${yearOutsideCount > 0 ? 'bg-red-500/40' : 'bg-white/15'}`}>
            <p className="text-xl font-bold">{yearOutsideCount}</p>
            <p className="text-blue-200 text-xs">Off-site</p>
          </div>
        </div>

        {viewMode === 'timeline' && filterMonth !== 'all' && (
          <div className="mt-2.5 flex items-center justify-between text-xs bg-white/10 px-3 py-1.5 rounded-xl border border-white/10">
            <span className="text-blue-200">
              Showing filtered logs below ({filteredRecords.length} day{filteredRecords.length === 1 ? '' : 's'} • {formatRenderedHours(filteredPeriodHours)} hrs) — blue totals above reflect the entire year
            </span>
            <button
              type="button"
              onClick={() => setFilterMonth('all')}
              className="text-white font-semibold underline hover:text-emerald-300 transition-colors cursor-pointer"
            >
              Show all {allRecords.length} days
            </button>
          </div>
        )}
      </motion.div>

      {viewMode === 'monthly_dttr' ? (
        <MonthlyDTTRView
          defaultEmployeeId={currentEmp?.id}
          externalMonth={dttrMonth}
          externalYear={dttrYear}
          onMonthYearChange={(m, y) => {
            setDttrMonth(m);
            setDttrYear(y);
          }}
          viewerRole={
            currentEmp?.role === 'admin' ||
            currentEmp?.role === 'instructor' ||
            currentEmp?.position?.toLowerCase().includes('instructor') ||
            currentEmp?.position?.toLowerCase().includes('coordinator') ||
            currentEmp?.position?.toLowerCase().includes('admin')
              ? 'admin'
              : 'employee'
          }
          readOnlyTrainee={
            !(
              currentEmp?.role === 'admin' ||
              currentEmp?.role === 'instructor' ||
              currentEmp?.position?.toLowerCase().includes('instructor')
            )
          }
        />
      ) : (
        <>
          {/* Month Filter */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="bg-white rounded-2xl p-3 shadow-sm border border-gray-100"
          >
            <div className="flex items-center gap-2">
              <Filter size={14} className="text-gray-400" />
              <span className="text-xs text-gray-500 font-medium">Filter by period:</span>
              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="flex-1 text-sm text-gray-700 bg-transparent focus:outline-none cursor-pointer font-medium"
              >
                {monthOptions.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </motion.div>

          {/* Records List */}
          {filteredRecords.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.15 }}
              className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 text-center"
            >
              <Calendar size={40} className="text-gray-300 mx-auto mb-3" />
              <p className="text-gray-500 font-medium">No records for this period</p>
              <p className="text-gray-400 text-sm mt-1">Clock in to start recording your attendance</p>
            </motion.div>
          ) : (
            <div className="space-y-2">
              {paginatedRecords.map((record, idx) => {
                const { day, date, month } = formatDate(record.date);
                const isExpanded = expandedId === record.id;
                const inPremises = !record.isOffsite && record.timeInGeofenced !== false;
                const outPremises = !record.timeOut || record.timeOutGeofenced !== false;
                const allPremises = !record.isOffsite;

                return (
                  <motion.div
                    key={`${record.date}-${record.id}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.03 }}
                    className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
                  >
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : record.id)}
                      className="w-full flex items-center gap-3 p-4 hover:bg-gray-50 transition-colors text-left"
                    >
                      {/* Date badge */}
                      <div className="w-12 h-12 bg-blue-50 rounded-xl flex flex-col items-center justify-center shrink-0">
                        <span className="text-xs text-blue-500">{day}</span>
                        <span className="text-lg font-bold text-blue-800 leading-tight">{date}</span>
                        <span className="text-xs text-blue-500">{month}</span>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                              STATUS_COLORS[record.punctuality] || STATUS_COLORS[record.status] || 'bg-gray-100 text-gray-600'
                            }`}
                          >
                            {record.punctuality === 'late' ? 'Late' : 'Present'}
                          </span>
                          {record.timeInFaceVerified && (
                            <span className="text-xs text-purple-500 flex items-center gap-0.5">
                              <Camera size={10} />
                              Face
                            </span>
                          )}
                          {allPremises ? (
                            <span className="text-xs text-green-500 flex items-center gap-0.5">
                              <MapPin size={10} />
                              In Premises
                            </span>
                          ) : (
                            <span className="text-xs text-red-500 flex items-center gap-0.5">
                              <ShieldOff size={10} />
                              Off-premises
                            </span>
                          )}
                        </div>
                        <div className="flex gap-3 mt-1 flex-wrap">
                          <div className="flex items-center gap-1 text-xs text-gray-600">
                            <Clock size={10} />
                            {record.amArrival || record.pmArrival ? (
                              <span>
                                {record.amArrival ? `AM: ${formatTime(record.amArrival)} → ${record.amDeparture ? formatTime(record.amDeparture) : '—'}` : ''}
                                {record.amArrival && (record.pmArrival || record.pmDeparture) ? ' • ' : ''}
                                {record.pmArrival || record.pmDeparture ? `PM: ${record.pmArrival ? formatTime(record.pmArrival) : '—'} → ${record.pmDeparture ? formatTime(record.pmDeparture) : '—'}` : ''}
                              </span>
                            ) : (
                              <span>
                                {record.timeIn ? formatTime(record.timeIn) : '—'}
                                {' → '}
                                {record.timeOut ? formatTime(record.timeOut) : '—'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="text-sm font-bold text-gray-700">
                          {formatRenderedHours(record.totalHours)}h
                        </span>
                        <ChevronDown
                          size={14}
                          className={`text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        />
                      </div>
                    </button>

                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="border-t border-gray-100 px-4 pb-4"
                      >
                        <div className="pt-3 grid grid-cols-2 gap-3">
                          {/* Clock In */}
                          <div className={`rounded-xl p-3 ${inPremises ? 'bg-green-50' : 'bg-red-50'}`}>
                            <p className="text-xs text-gray-500 mb-1 font-medium">Clock In</p>
                            <p className={`font-bold ${inPremises ? 'text-green-700' : 'text-red-700'}`}>
                              {record.timeIn ? formatTime(record.timeIn) : 'N/A'}
                            </p>
                            <div className="mt-1.5 space-y-0.5">
                              {record.timeInFaceVerified && (
                                <p className="text-xs text-purple-600 flex items-center gap-1">
                                  <Camera size={10} /> Face verified
                                </p>
                              )}
                              {inPremises ? (
                                <p className="text-xs text-green-600 flex items-center gap-1">
                                  <CheckCircle size={10} /> In premises
                                </p>
                              ) : (
                                <p className="text-xs text-red-600 flex items-center gap-1">
                                  <ShieldOff size={10} /> Outside premises
                                </p>
                              )}
                            </div>
                            <RecordPhotoThumbnail
                              src={record.timeInPhoto}
                              label="Clock-In Face Capture"
                              borderClass="border-green-200"
                              onClick={(src, label) => setPhotoModal({ src, label })}
                              onFailed={() => updateTimeRecord(record.id, { timeInPhoto: undefined })}
                            />
                          </div>

                          {/* Clock Out */}
                          <div className={`rounded-xl p-3 ${outPremises ? 'bg-orange-50' : 'bg-red-50'}`}>
                            <p className="text-xs text-gray-500 mb-1 font-medium">Clock Out</p>
                            <p className={`font-bold ${outPremises ? 'text-orange-700' : 'text-red-700'}`}>
                              {record.timeOut ? formatTime(record.timeOut) : 'N/A'}
                            </p>
                            <div className="mt-1.5 space-y-0.5">
                              {record.timeOutFaceVerified && (
                                <p className="text-xs text-purple-600 flex items-center gap-1">
                                  <Camera size={10} /> Face verified
                                </p>
                              )}
                              {record.timeOut &&
                                (outPremises ? (
                                  <p className="text-xs text-green-600 flex items-center gap-1">
                                    <CheckCircle size={10} /> In premises
                                  </p>
                                ) : (
                                  <p className="text-xs text-red-600 flex items-center gap-1">
                                    <ShieldOff size={10} /> Outside premises
                                  </p>
                                ))}
                            </div>
                            <RecordPhotoThumbnail
                              src={record.timeOutPhoto}
                              label="Clock-Out Face Capture"
                              borderClass="border-orange-200"
                              onClick={(src, label) => setPhotoModal({ src, label })}
                              onFailed={() => updateTimeRecord(record.id, { timeOutPhoto: undefined })}
                            />
                          </div>
                        </div>

                        <div className="mt-3 bg-blue-50 rounded-xl p-3 flex justify-between items-center gap-2 flex-wrap">
                          <span className="text-xs text-gray-500">
                            Total Hours Rendered (Max {MAX_DAILY_OJT_HOURS} hrs/day
                            {record.lateMinutes > 0 ? ` • Late Deducted: -${formatLateDuration(record.lateMinutes)}` : ''})
                          </span>
                          <span className="text-sm font-bold text-blue-700">
                            {formatRenderedHours(record.totalHours)} hours
                          </span>
                        </div>

                        {!allPremises && (
                          <div className="mt-3 bg-red-50 rounded-xl p-3 flex items-start gap-2">
                            <AlertTriangle size={14} className="text-red-500 shrink-0 mt-0.5" />
                            <p className="text-xs text-red-700">
                              <span className="font-semibold">Outside premises warning: </span>
                              This record indicates the trainee was not within the designated geofence zone during this
                              attendance entry.
                            </p>
                          </div>
                        )}

                        {(() => {
                          const cleanNoteText = String(record.notes || '').replace(/\s*\[slots:.*?\]/g, '').trim();
                          return cleanNoteText ? (
                            <div className="mt-3 bg-gray-50 rounded-xl p-3">
                              <p className="text-xs text-gray-500 font-medium">Daily Task / Notes</p>
                              <p className="text-xs text-gray-700 mt-0.5">{cleanNoteText}</p>
                            </div>
                          ) : null;
                        })()}
                      </motion.div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm mt-4">
              <p className="text-xs text-gray-500 font-medium order-2 sm:order-1">
                Showing <span className="font-semibold text-gray-800">{(currentPage - 1) * RECORDS_PER_PAGE + 1}</span> to{' '}
                <span className="font-semibold text-gray-800">
                  {Math.min(currentPage * RECORDS_PER_PAGE, filteredRecords.length)}
                </span>{' '}
                of <span className="font-semibold text-gray-800">{filteredRecords.length}</span> records
              </p>
              <div className="flex items-center gap-1.5 flex-wrap justify-center order-1 sm:order-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  title="Previous Page"
                >
                  <ChevronLeft size={16} />
                </button>

                {(() => {
                  const pages = getPaginationWindow(currentPage, totalPages, 10);
                  return (
                    <>
                      {pages[0] > 1 && (
                        <>
                          <button
                            onClick={() => setCurrentPage(1)}
                            className="w-8 h-8 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100 transition-colors"
                          >
                            1
                          </button>
                          {pages[0] > 2 && <span className="text-gray-400 text-xs px-1">...</span>}
                        </>
                      )}
                      {pages.map((p) => (
                        <button
                          key={p}
                          onClick={() => setCurrentPage(p)}
                          className={`w-8 h-8 rounded-lg text-xs font-semibold transition-all ${
                            currentPage === p
                              ? 'bg-blue-600 text-white shadow-sm shadow-blue-200 font-bold'
                              : 'text-gray-600 hover:bg-gray-100'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                      {pages[pages.length - 1] < totalPages && (
                        <>
                          {pages[pages.length - 1] < totalPages - 1 && (
                            <span className="text-gray-400 text-xs px-1">...</span>
                          )}
                          <button
                            onClick={() => setCurrentPage(totalPages)}
                            className="w-8 h-8 rounded-lg text-xs font-semibold text-gray-600 hover:bg-gray-100 transition-colors"
                          >
                            {totalPages}
                          </button>
                        </>
                      )}
                    </>
                  );
                })()}

                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="p-1.5 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  title="Next Page"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Photo Modal */}
      <AnimatePresence>
        {photoModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
            onClick={() => setPhotoModal(null)}
          >
            <motion.div
              initial={{ scale: 0.8 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.8 }}
              className="bg-white rounded-2xl overflow-hidden max-w-xs w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 border-b border-gray-100 flex items-center justify-between">
                <p className="text-sm font-semibold text-gray-800">{photoModal.label}</p>
                <button onClick={() => setPhotoModal(null)} className="text-gray-400 text-xs">
                  Close
                </button>
              </div>
              <img
                src={photoModal.src}
                alt={photoModal.label}
                onError={() => setPhotoModal(null)}
                className="w-full"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
