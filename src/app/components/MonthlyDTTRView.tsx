import React, { useState, useMemo, useEffect } from 'react';
import {
  Printer,
  Download,
  Calendar,
  User as UserIcon,
  Building,
  CheckCircle2,
  Clock,
  Edit3,
  Save,
  FileSpreadsheet,
  AlertCircle,
  PenTool,
  X,
  Send,
  ShieldCheck,
  Lock,
  ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useApp } from '../store/AppContext';
import { Employee, TimeRecord, MonthlyDttrRecord, MonthlyDttrDayEntry } from '../types';
import * as supabaseService from '../services/supabaseService';
import { formatTime, formatRenderedHours as formatHoursDisplay, MAX_DAILY_OJT_HOURS } from '../utils/geo';
import { withDtrHistory } from '../utils/dtrHistory';
import { consolidateTraineeAttendance } from '../utils/ojtAttendanceSummary';
import { TraineeSearchDropdown } from './TraineeSearchDropdown';

interface MonthlyDTTRViewProps {
  /** Optional pre-selected trainee ID. If not supplied, selector is provided. */
  defaultEmployeeId?: string;
  /** Role context: 'admin' (Instructor), 'hte' (HTE Supervisor), or 'employee' (Trainee) */
  viewerRole?: 'admin' | 'hte' | 'employee';
  /** If true, locks trainee selection to defaultEmployeeId */
  readOnlyTrainee?: boolean;
  /** Optional controlled month (1-12) synced with parent Records page */
  externalMonth?: number;
  /** Optional controlled year synced with parent Records page */
  externalYear?: number;
  /** Optional callback when user changes month/year inside DTTR */
  onMonthYearChange?: (month: number, year: number) => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const MonthlyDTTRView: React.FC<MonthlyDTTRViewProps> = ({
  defaultEmployeeId,
  viewerRole = 'admin',
  readOnlyTrainee = false,
  externalMonth,
  externalYear,
  onMonthYearChange,
}) => {
  const {
    employees,
    timeRecords,
    monthlyDttrs,
    settings,
    currentUser,
    hostSupervisors,
    getMonthlyDttr,
    saveMonthlyDttr,
    signMonthlyDttr,
    updateTimeRecord,
    refreshData,
  } = useApp();

  const now = new Date();
  const [selectedYear, setSelectedYearState] = useState<number>(externalYear || now.getFullYear());
  const [selectedMonth, setSelectedMonthState] = useState<number>(externalMonth || now.getMonth() + 1); // 1-12

  useEffect(() => {
    if (typeof externalYear === 'number' && externalYear !== selectedYear) {
      setSelectedYearState(externalYear);
    }
  }, [externalYear]);

  useEffect(() => {
    if (typeof externalMonth === 'number' && externalMonth >= 1 && externalMonth <= 12 && externalMonth !== selectedMonth) {
      setSelectedMonthState(externalMonth);
    }
  }, [externalMonth]);

  const setSelectedMonth = (nextMonth: number) => {
    setSelectedMonthState(nextMonth);
    onMonthYearChange?.(nextMonth, selectedYear);
  };

  const setSelectedYear = (nextYear: number) => {
    setSelectedYearState(nextYear);
    onMonthYearChange?.(selectedMonth, nextYear);
  };

  // Available trainees
  const traineeList = useMemo(() => {
    return employees.filter(
      (e) =>
        !e.position?.toLowerCase().includes('instructor') &&
        !e.position?.toLowerCase().includes('admin') &&
        !e.position?.toLowerCase().includes('representative') &&
        e.role !== 'admin' &&
        e.role !== 'instructor' &&
        e.role !== 'hte'
    );
  }, [employees]);

  const [traineeSearchQuery, setTraineeSearchQuery] = useState('');

  const filteredTraineeList = useMemo(() => {
    const trimmed = traineeSearchQuery.trim().toLowerCase();
    if (!trimmed) return traineeList;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return traineeList.filter((t) => {
      const haystack = [
        t.name,
        t.employeeId,
        t.email,
        t.course,
        t.companyName,
        (t as any).company,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [traineeList, traineeSearchQuery]);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(() => {
    if (defaultEmployeeId) return defaultEmployeeId;
    if (viewerRole === 'employee' && currentUser?.id) return currentUser.id;
    return traineeList[0]?.id || '';
  });

  const selectedEmployee = useMemo(() => {
    const direct = employees.find(
      (e) =>
        (selectedEmployeeId && (e.id === selectedEmployeeId || e.employeeId === selectedEmployeeId)) ||
        (viewerRole === 'employee' &&
          currentUser &&
          ((currentUser.id && e.id === currentUser.id) ||
            (currentUser.employeeId && e.employeeId === currentUser.employeeId) ||
            (currentUser.email && e.email && e.email.toLowerCase() === currentUser.email.toLowerCase())))
    );
    if (direct) return direct;
    if (viewerRole === 'employee' && currentUser) {
      return {
        id: currentUser.id,
        employeeId: currentUser.employeeId || currentUser.id,
        name: currentUser.name,
        email: currentUser.email,
        department: (currentUser as any).department || 'College of Computer Studies',
        position: currentUser.position || 'OJT Trainee',
        companyName: currentUser.companyName,
        course: (currentUser as any).course,
        campus: (currentUser as any).campus,
      } as Employee;
    }
    return traineeList[0] || null;
  }, [employees, selectedEmployeeId, traineeList, viewerRole, currentUser]);

  // Target-specific time records & cloud DTTR entries for the selected trainee intern across all connected databases
  const [extraEmployeeRecords, setExtraEmployeeRecords] = useState<TimeRecord[]>([]);
  const [cloudMonthlyDttrs, setCloudMonthlyDttrs] = useState<MonthlyDttrRecord[]>([]);
  const [hasSyncedCloudDttr, setHasSyncedCloudDttr] = useState(false);

  useEffect(() => {
    if (defaultEmployeeId) {
      setSelectedEmployeeId(defaultEmployeeId);
    } else if (viewerRole === 'employee' && selectedEmployee?.id && selectedEmployee.id !== selectedEmployeeId) {
      setSelectedEmployeeId(selectedEmployee.id);
    }
  }, [defaultEmployeeId, viewerRole, selectedEmployee?.id]);

  useEffect(() => {
    const emp =
      employees.find((e) => e.id === selectedEmployeeId || e.employeeId === selectedEmployeeId) ||
      selectedEmployee;
    const lookupId = emp?.id || selectedEmployeeId || currentUser?.id || currentUser?.employeeId || '';
    if (!lookupId) return;

    const altIds = [
      emp?.id,
      emp?.employeeId,
      emp?.email,
      ...(viewerRole === 'employee' ? [currentUser?.id, currentUser?.employeeId, currentUser?.email] : []),
    ].filter(Boolean) as string[];
    let mounted = true;

    const syncFromCloud = (isInitial = false) => {
      Promise.allSettled([
        supabaseService.fetchTimeRecordsForEmployee(lookupId, altIds, { force: true }).then((records) => {
          if (mounted && Array.isArray(records) && records.length > 0) {
            setExtraEmployeeRecords(records);
          }
        }),
        supabaseService.fetchDttrStoreFromStorage(true).then((dttrStore) => {
          if (!mounted || !dttrStore) return;
          if (Array.isArray(dttrStore.monthlyDttrs) && dttrStore.monthlyDttrs.length > 0) {
            setCloudMonthlyDttrs(dttrStore.monthlyDttrs);
          }
        }),
        refreshData?.(isInitial ? ({ force: true } as any) : undefined),
      ]).finally(() => {
        if (mounted) setHasSyncedCloudDttr(true);
      });
    };

    syncFromCloud(true);

    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      syncFromCloud(false);
    };

    const onLiveDttrUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const validLower = new Set([lookupId, ...altIds].filter(Boolean).map((s) => s.toLowerCase()));
      const incomingTimeRecords: TimeRecord[] = Array.isArray(detail?.timeRecords) ? detail.timeRecords : [];
      if (incomingTimeRecords.length > 0 && mounted) {
        const relevant = incomingTimeRecords.filter(
          (r) => r?.employeeId && validLower.has(String(r.employeeId).toLowerCase())
        );
        if (relevant.length > 0) {
          setExtraEmployeeRecords((prev) => {
            const byKey = new Map<string, TimeRecord>();
            prev.forEach((r) => byKey.set(`${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`, r));
            relevant.forEach((r) => {
              const k = `${String(r.employeeId || '').toLowerCase()}_${String(r.date || '').split('T')[0]}`;
              byKey.set(k, { ...(byKey.get(k) || {}), ...r });
            });
            return Array.from(byKey.values());
          });
        }
      }
      const incomingMonthly: MonthlyDttrRecord[] = Array.isArray(detail?.monthlyDttrs) ? detail.monthlyDttrs : [];
      if (incomingMonthly.length > 0 && mounted) {
        setCloudMonthlyDttrs((prev) => supabaseService.mergeMonthlyDttrsList(incomingMonthly, prev));
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    window.addEventListener('storage', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('ojt_live_dttr_updated', onLiveDttrUpdated as EventListener);
    const interval = setInterval(onFocusOrVisible, 12000);

    let realtimeChannel: any = null;
    if (isSupabaseConfigured()) {
      try {
        const validLower = new Set([lookupId, ...altIds].filter(Boolean).map((s) => s.toLowerCase()));
        realtimeChannel = supabase
          .channel(`dttr-live-${lookupId}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'time_records' },
            (payload: any) => {
              const row = payload?.new || payload?.old;
              const rowEmp = String(row?.employee_id || row?.employeeId || '').toLowerCase();
              if (!rowEmp || validLower.has(rowEmp)) {
                syncFromCloud(false);
              }
            }
          )
          .subscribe();
      } catch {}
    }

    return () => {
      mounted = false;
      window.removeEventListener('focus', onFocusOrVisible);
      window.removeEventListener('storage', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('ojt_live_dttr_updated', onLiveDttrUpdated as EventListener);
      clearInterval(interval);
      if (realtimeChannel) {
        try {
          supabase.removeChannel(realtimeChannel);
        } catch {}
      }
    };
  }, [selectedEmployeeId, selectedEmployee?.id]);

  const instructorName = useMemo(() => {
    if (selectedEmployee?.instructorId) {
      const linked = employees.find(
        (e) => e.id === selectedEmployee.instructorId || e.employeeId === selectedEmployee.instructorId
      );
      if (linked?.name) return linked.name;
    }
    const anyInst = employees.find(
      (e) =>
        e.position === 'OJT Instructor' ||
        (e.position && e.position.toLowerCase().includes('instructor'))
    );
    if (anyInst?.name) return anyInst.name;
    return 'CHMSU OJT Coordinator';
  }, [selectedEmployee, employees]);

  // Number of days in selected month/year
  const daysInMonth = useMemo(() => {
    return new Date(selectedYear, selectedMonth, 0).getDate();
  }, [selectedYear, selectedMonth]);

  // Existing saved DTTR for this month (merged with live cloud DTTR store)
  const savedDttr = useMemo(() => {
    if (!selectedEmployee) return null;
    const contextDttr = getMonthlyDttr(selectedEmployee.id, selectedYear, selectedMonth);
    const validIds = new Set(
      [
        selectedEmployee.id,
        selectedEmployee.employeeId,
        ...(viewerRole === 'employee' ? [currentUser?.id, currentUser?.employeeId] : []),
      ]
        .filter(Boolean)
        .map((v) => String(v).toLowerCase())
    );
    const cloudHit = cloudMonthlyDttrs.find(
      (m) =>
        m &&
        validIds.has(String(m.employeeId || '').toLowerCase()) &&
        Number(m.year) === Number(selectedYear) &&
        Number(m.month) === Number(selectedMonth)
    );
    if (!cloudHit) return contextDttr;
    if (!contextDttr) return cloudHit;
    const mergedList = supabaseService.mergeMonthlyDttrsList([cloudHit], [contextDttr]);
    return mergedList[0] || contextDttr;
  }, [getMonthlyDttr, selectedEmployee, selectedYear, selectedMonth, cloudMonthlyDttrs, viewerRole, currentUser]);

  // Trainee self-ownership verification: ONLY the trainee intern themselves can edit their DTTR tasks.
  // Instructors, Coordinators, Admins, and HTE Supervisors CANNOT edit trainee DTTR records.
  const canEditTasks = useMemo(() => {
    if (!currentUser || !selectedEmployee) return false;

    // Check if current user is an instructor, admin, or host
    const userRole = (currentUser.role || '').toLowerCase();
    const userPos = (currentUser.position || '').toLowerCase();
    const isInstructorOrAdmin =
      userRole === 'admin' ||
      userRole === 'instructor' ||
      userRole === 'host' ||
      userRole === 'hte' ||
      userPos.includes('instructor') ||
      userPos.includes('coordinator') ||
      userPos.includes('supervisor') ||
      userPos.includes('admin') ||
      userPos.includes('faculty');

    if (isInstructorOrAdmin) return false;

    // If explicit viewerRole is admin or hte, editing is strictly prohibited
    if (viewerRole === 'admin' || viewerRole === 'hte') return false;

    // Must be the trainee themselves matching the selected employee
    const isSelf =
      (currentUser.id && (currentUser.id === selectedEmployee.id || currentUser.id.toLowerCase() === selectedEmployee.id.toLowerCase())) ||
      (currentUser.employeeId && (currentUser.employeeId === selectedEmployee.employeeId || currentUser.employeeId.toLowerCase() === selectedEmployee.employeeId.toLowerCase())) ||
      (currentUser.email && selectedEmployee.email && currentUser.email.toLowerCase() === selectedEmployee.email.toLowerCase());

    return Boolean(isSelf);
  }, [currentUser, selectedEmployee, viewerRole]);

  // Modal / Editing states
  const [isEditingTasks, setIsEditingTasks] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSignModalOpen, setIsSignModalOpen] = useState(false);
  const [editDayEntries, setEditDayEntries] = useState<Record<number, MonthlyDttrDayEntry>>({});
  const [signerName, setSignerName] = useState('');
  const [signerTitle, setSignerTitle] = useState('HTE Supervisor');
  const [signNotes, setSignNotes] = useState('');

  // Inline table task editing & sending states
  const [taskEdits, setTaskEdits] = useState<Record<number, string>>({});
  const [sendingDays, setSendingDays] = useState<Record<number, boolean>>({});
  const [justSentDays, setJustSentDays] = useState<Set<number>>(new Set());
  const [isSavingAll, setIsSavingAll] = useState(false);

  // Reset drafts on employee or month/year change
  useEffect(() => {
    setTaskEdits({});
    setJustSentDays(new Set());
  }, [selectedEmployeeId, selectedMonth, selectedYear]);

  // Consolidated multi-month OJT progress across ALL months (e.g. November + December) while preserving separate monthly DTTR records
  const consolidatedAllMonths = useMemo(() => {
    if (!selectedEmployee) {
      return {
        records: [],
        cumulativeHours: 0,
        totalRenderedDays: 0,
        presentCount: 0,
        lateCount: 0,
        offsiteCount: 0,
        monthlySummaries: [],
      };
    }
    const mergedMonthly = supabaseService.mergeMonthlyDttrsList(
      cloudMonthlyDttrs,
      monthlyDttrs || []
    );
    const ids = [
      selectedEmployee.id,
      selectedEmployee.employeeId,
      selectedEmployee.email,
      ...(viewerRole === 'employee'
        ? [currentUser?.id, currentUser?.employeeId, currentUser?.email]
        : []),
    ];
    return consolidateTraineeAttendance({
      timeRecords: withDtrHistory(timeRecords || [], extraEmployeeRecords),
      monthlyDttrs: mergedMonthly,
      employeeIds: ids,
      workStartTime: settings?.workStartTime,
      workEndTime: settings?.workEndTime,
      lateThresholdMinutes: settings?.lateThresholdMinutes,
      includeLocalBackups: viewerRole === 'employee',
    });
  }, [
    selectedEmployee,
    cloudMonthlyDttrs,
    monthlyDttrs,
    timeRecords,
    extraEmployeeRecords,
    viewerRole,
    currentUser,
    settings?.workStartTime,
    settings?.workEndTime,
    settings?.lateThresholdMinutes,
  ]);

  const currentMonthSummary = useMemo(() => {
    const key = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
    return consolidatedAllMonths.monthlySummaries.find((m) => m.monthKey === key);
  }, [consolidatedAllMonths.monthlySummaries, selectedYear, selectedMonth]);

  // Use the same per-date records for the sheet, export, and progress totals.
  const totalMonthlyHours = currentMonthSummary?.totalHours ?? 0;
  const totalRenderedDays = currentMonthSummary?.renderedDays ?? 0;
  const monthTimeRecordsMap = useMemo(() => {
    const byDay = new Map<number, TimeRecord>();
    for (const record of currentMonthSummary?.records ?? []) {
      byDay.set(Number(record.date.slice(-2)), record);
    }
    return byDay;
  }, [currentMonthSummary]);

  const dailyRows = useMemo(() => Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const record = monthTimeRecordsMap.get(day);
    const saved = savedDttr?.customEntries?.[day];
    return {
      day,
      amArrival: record?.amArrival ? formatTime(record.amArrival) : '',
      amDeparture: record?.amDeparture ? formatTime(record.amDeparture) : '',
      pmArrival: record?.pmArrival ? formatTime(record.pmArrival) : '',
      pmDeparture: record?.pmDeparture ? formatTime(record.pmDeparture) : '',
      hours: record?.totalHours ?? 0,
      tasks: saved?.tasks?.trim() || record?.notes?.trim() || '',
    };
  }), [daysInMonth, monthTimeRecordsMap, savedDttr]);

  // Auto-snapshot trainee attendance punches, computed hours, and tasks into MonthlyDttrRecord
  // This guarantees that Instructor, Coordinator, and HTE accounts always see identical calculated hours, AM/PM punches, and tasks
  useEffect(() => {
    if (!hasSyncedCloudDttr) return;
    if (viewerRole !== 'employee' || !canEditTasks || !selectedEmployee) return;
    if (!dailyRows || dailyRows.length === 0) return;

    let hasDiff = false;
    const currentCustom = savedDttr?.customEntries || {};
    const nextCustom: Record<number, MonthlyDttrDayEntry> = { ...currentCustom };

    dailyRows.forEach((row) => {
      if (row.hours > 0 || row.amArrival || row.amDeparture || row.pmArrival || row.pmDeparture || row.tasks) {
        const existing = nextCustom[row.day];
        // Snapshot mirrors the authoritative row exactly (no sticky stale punches from another device)
        const newAmIn = row.amArrival || '';
        const newAmOut = row.amDeparture || '';
        const newPmIn = row.pmArrival || '';
        const newPmOut = row.pmDeparture || '';
        const newHours = row.hours;
        const newTasks = row.tasks || existing?.tasks || '';

        if (
          !existing ||
          existing.amArrival !== newAmIn ||
          existing.amDeparture !== newAmOut ||
          existing.pmArrival !== newPmIn ||
          existing.pmDeparture !== newPmOut ||
          existing.hours !== newHours ||
          (row.tasks && existing.tasks !== newTasks)
        ) {
          hasDiff = true;
          nextCustom[row.day] = {
            day: row.day,
            amArrival: newAmIn,
            amDeparture: newAmOut,
            pmArrival: newPmIn,
            pmDeparture: newPmOut,
            hours: newHours,
            tasks: newTasks,
          };
        }
      }
    });

    if (hasDiff) {
      const record: MonthlyDttrRecord = {
        id: `${selectedEmployee.id}_${selectedYear}_${selectedMonth}`,
        employeeId: selectedEmployee.id,
        year: selectedYear,
        month: selectedMonth,
        customEntries: nextCustom,
        hteSupervisorName: savedDttr?.hteSupervisorName,
        hteSupervisorTitle: savedDttr?.hteSupervisorTitle,
        hteSignedAt: savedDttr?.hteSignedAt,
        hteSignatureStatus: savedDttr?.hteSignatureStatus || 'pending',
        hteSignatureNotes: savedDttr?.hteSignatureNotes,
        studentSignedAt: savedDttr?.studentSignedAt,
      };
      saveMonthlyDttr(record);
    }
  }, [hasSyncedCloudDttr, dailyRows, viewerRole, canEditTasks, selectedEmployee, selectedYear, selectedMonth, savedDttr, saveMonthlyDttr]);

  // HTE Company and Supervisor details
  const companyName = selectedEmployee?.companyName || (selectedEmployee as any)?.company || selectedEmployee?.department || 'Partner Host Training Establishment';
  const supervisorFromHost = useMemo(() => {
    const comp = selectedEmployee?.companyName || (selectedEmployee as any)?.company;
    if (!comp) return null;
    return hostSupervisors.find(
      (h) => h.companyName?.toLowerCase() === comp.toLowerCase()
    );
  }, [hostSupervisors, selectedEmployee]);

  const defaultSupervisorName =
    savedDttr?.hteSupervisorName ||
    supervisorFromHost?.name ||
    (viewerRole === 'hte' && currentUser?.name ? currentUser.name : 'HTE Supervisor');

  // Change task text for a single day
  const handleTaskChange = (day: number, val: string) => {
    setTaskEdits((prev) => ({
      ...prev,
      [day]: val,
    }));
  };

  // Count modified tasks waiting to be sent
  const modifiedDayCount = useMemo(() => {
    return Object.keys(taskEdits).filter((dayStr) => {
      const day = Number(dayStr);
      const row = dailyRows.find((r) => r.day === day);
      const originalText = row?.tasks || '';
      return taskEdits[day] !== undefined && taskEdits[day].trim() !== originalText.trim();
    }).length;
  }, [taskEdits, dailyRows]);

  // Auto-save modified tasks after 0.7s of inactivity so mobile users don't lose edits if they switch devices without pressing Enter/Send
  useEffect(() => {
    if (!canEditTasks || !selectedEmployee || modifiedDayCount === 0) return;
    const timer = setTimeout(() => {
      Object.keys(taskEdits).forEach((dayStr) => {
        const day = Number(dayStr);
        const row = dailyRows.find((r) => r.day === day);
        const originalText = row?.tasks || '';
        if (taskEdits[day] !== undefined && taskEdits[day].trim() !== originalText.trim()) {
          handleSendSingleTask(day);
        }
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [taskEdits, canEditTasks, selectedEmployee, modifiedDayCount]);

  // Send / Save a single task for a specific day ONLY (preserves arrival, departure, and hours)
  const handleSendSingleTask = async (day: number) => {
    if (!selectedEmployee) {
      toast.error('No trainee intern selected.');
      return;
    }
    if (!canEditTasks) {
      toast.error('Only the trainee intern can enter or edit their Daily Tasks.');
      return;
    }

    const row = dailyRows.find((r) => r.day === day);
    const originalText = row?.tasks || '';
    const currentVal = taskEdits[day] !== undefined ? taskEdits[day] : originalText;
    const taskText = currentVal.trim();

    setSendingDays((prev) => ({ ...prev, [day]: true }));
    try {
      const autoRec = monthTimeRecordsMap.get(day);

      // 1. Sync task text to system time_records notes ONLY if an attendance record already exists for this day
      // (Never create a fake present/off-site TimeRecord without actual punches)
      const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (autoRec && !autoRec.id.startsWith('local-') && !autoRec.id.startsWith('dttr-')) {
        updateTimeRecord(autoRec.id, {
          notes: taskText,
          employeeId: selectedEmployee.id,
          date: dateStr,
        });
      }

      // 2. Sync to MonthlyDttrRecord with full snapshot of official punches and hours
      const existingCustom: Record<number, MonthlyDttrDayEntry> = {
        ...(savedDttr?.customEntries || {}),
      };
      const existingEntry: Partial<MonthlyDttrDayEntry> = existingCustom[day] || {};
      const targetRow = dailyRows.find((r) => r.day === day);
      existingCustom[day] = {
        ...existingEntry,
        day,
        amArrival: targetRow?.amArrival || existingEntry.amArrival || '',
        amDeparture: targetRow?.amDeparture || existingEntry.amDeparture || '',
        pmArrival: targetRow?.pmArrival || existingEntry.pmArrival || '',
        pmDeparture: targetRow?.pmDeparture || existingEntry.pmDeparture || '',
        hours: targetRow?.hours ?? existingEntry.hours ?? 0,
        tasks: taskText,
      };

      const nowIso = new Date().toISOString();
      const record: MonthlyDttrRecord = {
        id: `${selectedEmployee.id}_${selectedYear}_${selectedMonth}`,
        employeeId: selectedEmployee.id,
        year: selectedYear,
        month: selectedMonth,
        customEntries: existingCustom,
        hteSupervisorName: savedDttr?.hteSupervisorName,
        hteSupervisorTitle: savedDttr?.hteSupervisorTitle,
        hteSignedAt: savedDttr?.hteSignedAt,
        hteSignatureStatus: savedDttr?.hteSignatureStatus || 'pending',
        hteSignatureNotes: savedDttr?.hteSignatureNotes,
        studentSignedAt: savedDttr?.studentSignedAt,
        updatedAt: nowIso,
      };
      saveMonthlyDttr(record);

      // 3. Clear draft for this day immediately (cloud sync + live broadcast run in background)
      setTaskEdits((prev) => {
        const next = { ...prev };
        delete next[day];
        return next;
      });

      // 4. Mark visual feedback
      setJustSentDays((prev) => new Set([...prev, day]));
      setTimeout(() => {
        setJustSentDays((prev) => {
          const next = new Set(prev);
          next.delete(day);
          return next;
        });
      }, 3000);

      toast.success(`Task for Day ${day} sent and saved successfully!`);
    } catch (err: any) {
      console.error(`Failed to send task for Day ${day}:`, err);
      toast.error(`Failed to send task for Day ${day}. Please try again.`);
    } finally {
      setSendingDays((prev) => ({ ...prev, [day]: false }));
    }
  };

  // Send all edited tasks at once (ONLY tasks are updated)
  const handleSendAllTasks = async () => {
    if (!selectedEmployee) {
      toast.error('No trainee intern selected.');
      return;
    }
    if (!canEditTasks) {
      toast.error('Only the trainee intern can enter or edit their Daily Tasks.');
      return;
    }

    const modifiedDays = Object.keys(taskEdits)
      .map(Number)
      .filter((day) => {
        const row = dailyRows.find((r) => r.day === day);
        return taskEdits[day].trim() !== (row?.tasks || '').trim();
      });

    if (modifiedDays.length === 0) {
      toast.info('No modified tasks to send.');
      return;
    }

    setIsSavingAll(true);
    try {
      const existingCustom: Record<number, MonthlyDttrDayEntry> = {
        ...(savedDttr?.customEntries || {}),
      };

      modifiedDays.forEach((day) => {
        const taskText = (taskEdits[day] || '').trim();
        const autoRec = monthTimeRecordsMap.get(day);
        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

        if (autoRec && !autoRec.id.startsWith('local-') && !autoRec.id.startsWith('dttr-')) {
          updateTimeRecord(autoRec.id, {
            notes: taskText,
            employeeId: selectedEmployee.id,
            date: dateStr,
          });
        }

        const existingEntry: Partial<MonthlyDttrDayEntry> = existingCustom[day] || {};
        const targetRow = dailyRows.find((r) => r.day === day);
        existingCustom[day] = {
          ...existingEntry,
          day,
          amArrival: targetRow?.amArrival || existingEntry.amArrival || '',
          amDeparture: targetRow?.amDeparture || existingEntry.amDeparture || '',
          pmArrival: targetRow?.pmArrival || existingEntry.pmArrival || '',
          pmDeparture: targetRow?.pmDeparture || existingEntry.pmDeparture || '',
          hours: targetRow?.hours ?? existingEntry.hours ?? 0,
          tasks: taskText,
        };
      });

      const nowIso = new Date().toISOString();
      const record: MonthlyDttrRecord = {
        id: `${selectedEmployee.id}_${selectedYear}_${selectedMonth}`,
        employeeId: selectedEmployee.id,
        year: selectedYear,
        month: selectedMonth,
        customEntries: existingCustom,
        hteSupervisorName: savedDttr?.hteSupervisorName,
        hteSupervisorTitle: savedDttr?.hteSupervisorTitle,
        hteSignedAt: savedDttr?.hteSignedAt,
        hteSignatureStatus: savedDttr?.hteSignatureStatus || 'pending',
        hteSignatureNotes: savedDttr?.hteSignatureNotes,
        studentSignedAt: savedDttr?.studentSignedAt,
        updatedAt: nowIso,
      };

      saveMonthlyDttr(record);
      setTaskEdits({});
      setJustSentDays(new Set(modifiedDays));
      setTimeout(() => setJustSentDays(new Set()), 3000);

      toast.success(`Successfully sent and updated ${modifiedDays.length} task(s)!`);
    } catch (err: any) {
      console.error('Failed to send all tasks:', err);
      toast.error('Failed to send tasks. Please try again.');
    } finally {
      setIsSavingAll(false);
    }
  };

  // Start batch editing tasks modal (ONLY tasks are editable)
  const handleOpenEditTasks = () => {
    if (!canEditTasks) return;
    const entries: Record<number, MonthlyDttrDayEntry> = {};
    dailyRows.forEach((r) => {
      const draft = taskEdits[r.day];
      entries[r.day] = {
        day: r.day,
        amArrival: r.amArrival,
        amDeparture: r.amDeparture,
        pmArrival: r.pmArrival,
        pmDeparture: r.pmDeparture,
        hours: r.hours,
        tasks: draft !== undefined ? draft : r.tasks,
      };
    });
    setEditDayEntries(entries);
    setIsEditingTasks(true);
  };

  // Save tasks from the batch modal (ONLY tasks are updated)
  const handleSaveTasks = async () => {
    if (!selectedEmployee) return;
    if (!canEditTasks) {
      toast.error('Only the trainee intern can enter or edit their Daily Tasks.');
      return;
    }
    setIsSaving(true);
    try {
      const existingCustom: Record<number, MonthlyDttrDayEntry> = {
        ...(savedDttr?.customEntries || {}),
      };

      Object.entries(editDayEntries).forEach(([dayStr, entry]) => {
        const day = Number(dayStr);
        const taskText = (entry.tasks || '').trim();
        const autoRec = monthTimeRecordsMap.get(day);
        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

        if (autoRec && !autoRec.id.startsWith('local-') && !autoRec.id.startsWith('dttr-')) {
          updateTimeRecord(autoRec.id, {
            notes: taskText,
            employeeId: selectedEmployee.id,
            date: dateStr,
          });
        }

        const existingEntry: Partial<MonthlyDttrDayEntry> = existingCustom[day] || {};
        const targetRow = dailyRows.find((r) => r.day === day);
        existingCustom[day] = {
          ...existingEntry,
          day,
          amArrival: targetRow?.amArrival || existingEntry.amArrival || '',
          amDeparture: targetRow?.amDeparture || existingEntry.amDeparture || '',
          pmArrival: targetRow?.pmArrival || existingEntry.pmArrival || '',
          pmDeparture: targetRow?.pmDeparture || existingEntry.pmDeparture || '',
          hours: targetRow?.hours ?? existingEntry.hours ?? 0,
          tasks: taskText,
        };
      });

      const nowIso = new Date().toISOString();
      const record: MonthlyDttrRecord = {
        id: `${selectedEmployee.id}_${selectedYear}_${selectedMonth}`,
        employeeId: selectedEmployee.id,
        year: selectedYear,
        month: selectedMonth,
        customEntries: existingCustom,
        hteSupervisorName: savedDttr?.hteSupervisorName,
        hteSupervisorTitle: savedDttr?.hteSupervisorTitle,
        hteSignedAt: savedDttr?.hteSignedAt,
        hteSignatureStatus: savedDttr?.hteSignatureStatus || 'pending',
        hteSignatureNotes: savedDttr?.hteSignatureNotes,
        studentSignedAt: savedDttr?.studentSignedAt,
        updatedAt: nowIso,
      };
      saveMonthlyDttr(record);
      setTaskEdits({});
      setIsEditingTasks(false);
      toast.success('Tasks updated and sent successfully!');
    } catch (err: any) {
      console.error('Failed to save tasks:', err);
      toast.error('Failed to save tasks. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // Open Sign Modal
  const handleOpenSignModal = () => {
    if (viewerRole !== 'hte') return;
    setSignerName(defaultSupervisorName);
    setSignerTitle(savedDttr?.hteSupervisorTitle || supervisorFromHost?.position || 'HTE Supervisor');
    setSignNotes(savedDttr?.hteSignatureNotes || '');
    setIsSignModalOpen(true);
  };

  // Submit Sign
  const handleConfirmSign = () => {
    if (!selectedEmployee || !signerName.trim()) return;
    signMonthlyDttr(
      selectedEmployee.id,
      selectedYear,
      selectedMonth,
      signerName.trim(),
      signerTitle.trim() || 'HTE Supervisor'
    );
    setIsSignModalOpen(false);
  };

  // CSV Export
  const handleExportCSV = () => {
    if (!selectedEmployee) return;
    const monthName = MONTH_NAMES[selectedMonth - 1];
    const headers = [
      'Day',
      'Time In AM',
      'Time Out AM',
      'Time In PM',
      'Time Out PM',
      'No. of Hours',
      'Tasks / Assignments Performed',
    ];

    const dataRows = dailyRows.map((r) => [
      r.day,
      `"${r.amArrival}"`,
      `"${r.amDeparture}"`,
      `"${r.pmArrival}"`,
      `"${r.pmDeparture}"`,
      r.hours || 0,
      `"${(r.tasks || '').replace(/"/g, '""')}"`,
    ]);

    dataRows.push(['TOTAL', '', '', '', '', formatHoursDisplay(totalMonthlyHours), '']);
    dataRows.push(['Trainee', `"${selectedEmployee.name}"`, '', '', '', '', '']);
    dataRows.push(['HTE Company', `"${companyName}"`, '', '', '', '', '']);
    dataRows.push(['Month', `"${monthName} ${selectedYear}"`, '', '', '', '', '']);
    dataRows.push(['HTE Supervisor Signature', `"${savedDttr?.hteSupervisorName || 'Pending'}"`, '', '', '', '', '']);

    const csvContent = [headers.join(','), ...dataRows.map((e) => e.join(','))].join('\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `DTTR_${selectedEmployee.name.replace(/\s+/g, '_')}_${monthName}_${selectedYear}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const isSignedByHte = savedDttr?.hteSignatureStatus === 'signed';

  return (
    <div className="space-y-6">
      {/* Control & Filter Bar (Hidden on Print) */}
      <div className="no-print bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
              <Calendar size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <span>Monthly DTTR Monitoring</span>
                {isSignedByHte ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <CheckCircle2 size={12} /> HTE Signed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                    <AlertCircle size={12} /> Pending HTE Sign-off
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500">
                Official CHMSU Daily Time & Tasks Record with automatic hours calculation and official HTE supervisor endorsement
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {canEditTasks ? (
              <>
                <button
                  type="button"
                  onClick={handleSendAllTasks}
                  disabled={isSavingAll || modifiedDayCount === 0}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-xs ${
                    modifiedDayCount > 0
                      ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-200 cursor-pointer'
                      : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                  }`}
                  title={modifiedDayCount > 0 ? `Send ${modifiedDayCount} edited task(s)` : 'No edited tasks to send'}
                >
                  {isSavingAll ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Send size={14} />
                  )}
                  <span>{modifiedDayCount > 0 ? `Send Tasks (${modifiedDayCount})` : 'Send Tasks'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenEditTasks}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
                  title="Open batch modal to edit tasks"
                >
                  <Edit3 size={14} />
                  <span>Batch Edit Tasks</span>
                </button>
              </>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold">
                <Lock size={13} className="text-slate-500" />
                <span>Read-Only Official Record</span>
              </div>
            )}

            {viewerRole === 'hte' && (
              <button
                type="button"
                onClick={handleOpenSignModal}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-xs ${
                  isSignedByHte
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                <PenTool size={14} />
                <span>{isSignedByHte ? 'Update HTE Signature' : 'Sign & Endorse as HTE'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              <Download size={14} />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              title="Print Complete Official DTTR Document"
            >
              <Printer size={14} />
              <span>Print Official DTTR (Full Doc)</span>
            </button>
          </div>
        </div>

        {/* Read-Only Banner for Instructors / Viewers */}
        {!canEditTasks && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-emerald-900 text-xs">
            <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
            <div className="flex-1">
              <span className="font-bold text-emerald-950">Official Trainee Record (Protected &amp; Read-Only): </span>
              <span>Only the trainee intern can submit or edit daily tasks. Instructor and supervisor accounts view verified logs in audit mode.</span>
            </div>
          </div>
        )}

        {/* Trainee Search & Dropdown Filters */}
        <div className="pt-3 border-t border-slate-100 space-y-3">
          {!readOnlyTrainee && (
            <TraineeSearchDropdown
              trainees={traineeList}
              searchQuery={traineeSearchQuery}
              onSearchChange={setTraineeSearchQuery}
              selectedId={selectedEmployeeId}
              onSelect={(id, trainee) => {
                setSelectedEmployeeId(id);
                setTraineeSearchQuery(trainee?.name || '');
              }}
              allowAllOption={false}
              placeholder="Search or select trainee intern by name, student ID, course, or HTE company..."
              accentColor="emerald"
              ariaLabel="Search trainee intern"
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {!readOnlyTrainee && (
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  Select Trainee Intern
                  {traineeSearchQuery.trim() ? ` (${filteredTraineeList.length} of ${traineeList.length})` : ''}
                </label>
                <div className="relative">
                  <UserIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                  <select
                    value={filteredTraineeList.length > 0 ? selectedEmployeeId : ''}
                    onChange={(e) => setSelectedEmployeeId(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {filteredTraineeList.length === 0 ? (
                      <option value="" disabled>
                        No matching trainees
                      </option>
                    ) : (
                      filteredTraineeList.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.employeeId || 'No ID'}) - {t.companyName || (t as any).company || 'Unassigned'}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                Month
              </label>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                Year
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {[2024, 2025, 2026, 2027, 2028].map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Quick Stats Banner (Separate Monthly Record + Consolidated All-Months OJT Total) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <span className="text-[10px] uppercase font-bold text-slate-500">
              Rendered Days ({MONTH_NAMES[selectedMonth - 1]?.slice(0, 3)})
            </span>
            <p className="text-lg font-black text-slate-800">
              {totalRenderedDays} day{totalRenderedDays === 1 ? '' : 's'}
            </p>
            <p className="text-[10px] font-semibold text-slate-500 mt-0.5">
              {currentMonthSummary?.presentCount ?? 0} Present • {currentMonthSummary?.lateCount ?? 0} Late
            </p>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
            <span className="text-[10px] uppercase font-bold text-emerald-700">
              Automatic Monthly Hours
            </span>
            <p className="text-lg font-black text-emerald-800">{formatHoursDisplay(totalMonthlyHours)} hrs</p>
            <p className="text-[10px] font-semibold text-emerald-600 mt-0.5">
              Max {MAX_DAILY_OJT_HOURS} hrs/day • {MONTH_NAMES[selectedMonth - 1]}
            </p>
          </div>
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3">
            <span className="text-[10px] uppercase font-bold text-indigo-700">
              Consolidated OJT Total
            </span>
            <p className="text-lg font-black text-indigo-900">
              {formatHoursDisplay(consolidatedAllMonths.cumulativeHours)} hrs
            </p>
            <p className="text-[10px] font-semibold text-indigo-600 mt-0.5">
              {consolidatedAllMonths.totalRenderedDays || totalRenderedDays} total day
              {(consolidatedAllMonths.totalRenderedDays || totalRenderedDays) === 1 ? '' : 's'} across all months
            </p>
          </div>
          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3">
            <span className="text-[10px] uppercase font-bold text-blue-700">HTE Partner</span>
            <p className="text-xs font-bold text-blue-900 truncate" title={companyName}>
              {companyName}
            </p>
          </div>
          <div className={`col-span-2 sm:col-span-1 border rounded-2xl p-3 ${isSignedByHte ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
            <span className="text-[10px] uppercase font-bold text-slate-600">Supervisor Endorsement</span>
            <p className="text-xs font-bold truncate text-slate-900">
              {isSignedByHte ? savedDttr?.hteSupervisorName : 'Pending Signature'}
            </p>
          </div>
        </div>

        {/* Multi-Month Dropdown Switcher (Preserves Separate Monthly Records while Consolidating Grand Total) */}
        {consolidatedAllMonths.monthlySummaries.length > 0 && (() => {
          const activeMonthKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
          const hasActiveInList = consolidatedAllMonths.monthlySummaries.some(
            (m) => m.monthKey === activeMonthKey
          );
          return (
            <div className="flex items-center justify-between gap-3 flex-wrap px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
              <div className="flex items-center gap-2.5 flex-wrap flex-1 min-w-[240px]">
                <label
                  htmlFor="monthly-ojt-breakdown-select"
                  className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 whitespace-nowrap"
                >
                  Monthly OJT Breakdown:
                </label>
                <div className="relative min-w-[240px] sm:min-w-[280px]">
                  <Calendar
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-700 pointer-events-none"
                  />
                  <select
                    id="monthly-ojt-breakdown-select"
                    value={activeMonthKey}
                    onChange={(e) => {
                      const [yrStr, moStr] = e.target.value.split('-');
                      const yr = Number(yrStr);
                      const mo = Number(moStr);
                      if (Number.isFinite(yr) && Number.isFinite(mo) && mo >= 1 && mo <= 12) {
                        setSelectedYearState(yr);
                        setSelectedMonthState(mo);
                        onMonthYearChange?.(mo, yr);
                      }
                    }}
                    className="w-full appearance-none pl-8 pr-8 py-1.5 rounded-xl bg-white border border-blue-200 hover:border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 focus:outline-none text-[11px] font-bold text-slate-800 shadow-2xs transition-all cursor-pointer"
                  >
                    {!hasActiveInList && (
                      <option value={activeMonthKey}>
                        {MONTH_NAMES[selectedMonth - 1]} {selectedYear}: {formatHoursDisplay(totalMonthlyHours)} hrs ({totalRenderedDays}d)
                      </option>
                    )}
                    {consolidatedAllMonths.monthlySummaries.map((m) => (
                      <option key={m.monthKey} value={m.monthKey}>
                        {m.label}: {formatHoursDisplay(m.totalHours)} hrs ({m.renderedDays}d)
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={14}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                  />
                </div>
                <span className="text-[10px] font-semibold text-slate-500">
                  ({consolidatedAllMonths.monthlySummaries.length} recorded month
                  {consolidatedAllMonths.monthlySummaries.length === 1 ? '' : 's'})
                </span>
              </div>

              <span className="text-[11px] font-extrabold text-emerald-700 whitespace-nowrap">
                Total Consolidated: {formatHoursDisplay(consolidatedAllMonths.cumulativeHours)} /{' '}
                {Number(selectedEmployee?.requiredHours) > 0 ? Number(selectedEmployee?.requiredHours) : 600} hrs
              </span>
            </div>
          );
        })()}
      </div>

      {/* =========================================================
          OFFICIAL PRINTABLE / VIEWABLE DTTR DOCUMENT (EXACT CHMSU FORMAT)
          ========================================================= */}
      <div
        id="dttr-printable-document"
        className="dttr-sheet bg-white p-6 sm:p-10 rounded-3xl border border-slate-300 shadow-md print:shadow-none print:border-none print:p-0 print:m-0 print:rounded-none"
      >
        {/* CHMSU Official Institutional Header */}
        <div className="text-center relative pb-3 mb-3 print:pb-1.5 print:mb-1.5 border-b-2 border-slate-900">
          <div className="flex items-center justify-between gap-3 mb-1 print:mb-0.5">
            <div className="w-16 h-16 shrink-0 flex items-center justify-center print:w-12 print:h-12">
              <img
                src="/chmsu-logo.png"
                alt="CHMSU Logo"
                className="w-14 h-14 object-contain drop-shadow-xs print:w-11 print:h-11"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            <div className="flex-1 px-1 text-center">
              <p className="text-[9px] print:text-[7.5pt] uppercase tracking-widest text-slate-600 font-bold">
                Republic of the Philippines
              </p>
              <h1 className="text-base sm:text-lg print:text-[12pt] font-black text-emerald-950 tracking-tight leading-tight uppercase font-serif">
                CARLOS HILADO MEMORIAL STATE UNIVERSITY
              </h1>
              <p className="text-[9.5px] print:text-[7.5pt] text-slate-600 font-medium">
                Alijis Campus • Binalbagan Campus • Fortune Towne Campus • Talisay (Main) Campus
              </p>
              <p className="text-[9px] print:text-[7pt] text-emerald-800 font-semibold italic">
                A leading GREEN institution of higher learning in the global community by 2030
              </p>
              <h2 className="text-xs print:text-[8.5pt] font-black uppercase tracking-wider text-slate-900 mt-1 print:mt-0.5">
                College of Computer Studies
              </h2>
              <h3 className="text-sm sm:text-base print:text-[10pt] font-black text-slate-950 tracking-wide uppercase mt-0.5">
                DAILY TIME &amp; TASKS RECORD (DTTR)
              </h3>
            </div>
            <div className="w-16 h-16 shrink-0 flex flex-col items-center justify-center text-right text-[8px] print:text-[7pt] text-slate-500 font-mono leading-tight print:w-12 print:h-12">
              <span className="font-bold text-slate-700">CHMSU-CCS</span>
              <span>DTTR-FM-01</span>
              <span>Rev: 01</span>
              <span>AY 2026-2027</span>
            </div>
          </div>
        </div>

        {/* Trainee & Agency Details Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 print:gap-2 text-xs print:text-[8pt] font-medium text-slate-800 mb-3 print:mb-1.5">
          <div className="space-y-1.5 print:space-y-0.5">
            <div className="flex items-baseline">
              <span className="font-bold text-[11px] print:text-[8pt] text-slate-900 whitespace-nowrap mr-2">NAME OF TRAINEE:</span>
              <span className="flex-1 font-black text-sm print:text-[9pt] text-slate-950 uppercase border-b border-slate-800 px-1 pb-0.5 tracking-wide">
                {selectedEmployee?.name || '__________________________'}
              </span>
            </div>
            <div className="flex items-baseline">
              <span className="font-bold text-[10px] print:text-[7.5pt] text-slate-700 whitespace-nowrap mr-2">
                HOST TRAINING ESTABLISHMENT (HTE):
              </span>
              <span className="flex-1 font-semibold text-xs print:text-[8pt] text-slate-900 border-b border-slate-800 px-1 pb-0.5 truncate">
                {companyName}
              </span>
            </div>
            <div className="flex items-baseline">
              <span className="font-bold text-[10px] print:text-[7.5pt] text-slate-700 whitespace-nowrap mr-2">
                POSITION / DESIGNATION:
              </span>
              <span className="flex-1 font-semibold text-xs print:text-[8pt] text-slate-900 border-b border-slate-800 px-1 pb-0.5 truncate">
                {selectedEmployee?.position || 'OJT Trainee'}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 print:space-y-0.5 md:pl-4 print:pl-2">
            <div className="flex items-baseline">
              <span className="font-bold text-[11px] print:text-[8pt] text-slate-900 whitespace-nowrap mr-2">MONTH &amp; YEAR:</span>
              <span className="flex-1 font-bold text-sm print:text-[9pt] text-slate-900 border-b border-slate-800 px-1 pb-0.5">
                {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
              </span>
            </div>
            <div className="flex items-baseline">
              <span className="font-bold text-[10px] print:text-[7.5pt] text-slate-700 whitespace-nowrap mr-2">
                OFFICE / DEPARTMENT:
              </span>
              <span className="flex-1 text-xs print:text-[8pt] text-slate-900 border-b border-slate-800 px-1 pb-0.5 truncate">
                {selectedEmployee?.department || 'College of Computer Studies'}
              </span>
            </div>
            <div className="flex items-baseline">
              <span className="font-bold text-[10px] print:text-[7.5pt] text-slate-700 whitespace-nowrap mr-2">
                COURSE, YEAR &amp; SECTION:
              </span>
              <span className="flex-1 text-xs print:text-[8pt] text-slate-900 border-b border-slate-800 px-1 pb-0.5 truncate">
                {selectedEmployee?.course || 'BS Information Systems'} • {selectedEmployee?.campus || 'Alijis Campus'}
              </span>
            </div>
          </div>
        </div>

        {/* Official DTTR Table (Pixel-perfect match to CHMSU paper form) */}
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full border-collapse border-2 border-slate-900 text-xs print:text-[7.5pt] font-sans text-slate-900">
            <thead>
              {/* Row 1 Headers */}
              <tr className="bg-slate-100 text-slate-900 border-b border-slate-900 text-center font-bold">
                <th
                  rowSpan={2}
                  className="border-r border-slate-900 px-1 py-1.5 print:py-0.5 w-8 print:w-7 text-[11px] print:text-[7.5pt] font-black"
                >
                  DAY
                </th>
                <th
                  colSpan={4}
                  className="border-r border-slate-900 py-1 print:py-0.5 text-[11px] print:text-[7.5pt] uppercase tracking-wider font-black"
                >
                  Official Hours: Time In and Time Out
                </th>
                <th
                  rowSpan={2}
                  className="border-r border-slate-900 px-1 py-1.5 print:py-0.5 w-14 print:w-11 text-[10px] print:text-[7pt] font-black uppercase leading-tight"
                >
                  NO. OF<br />HOURS
                </th>
                <th
                  rowSpan={2}
                  className="px-2 py-1.5 print:py-0.5 text-left text-[11px] print:text-[7.5pt] font-black uppercase tracking-wider min-w-[280px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>TASKS / ASSIGNMENTS PERFORMED</span>
                    {!canEditTasks ? (
                      <span className="print:hidden text-[9px] font-bold tracking-normal normal-case text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                        <Lock size={9} />
                        <span>Read-Only Trainee Record</span>
                      </span>
                    ) : (
                      <span className="print:hidden text-[9px] font-bold tracking-normal normal-case text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                        <Edit3 size={9} />
                        <span>Editable • Enter / Send</span>
                      </span>
                    )}
                  </div>
                </th>
              </tr>

              {/* Row 2 Subheaders */}
              <tr className="bg-slate-50 text-slate-800 border-b-2 border-slate-900 text-center text-[10px] print:text-[7pt] font-bold">
                <th colSpan={2} className="border-r border-slate-900 py-0.5 print:py-0">
                  <div className="font-black text-slate-900 border-b border-slate-300 pb-0.5 print:pb-0">AM</div>
                  <div className="grid grid-cols-2 text-[9px] print:text-[6.5pt] pt-0.5 print:pt-0">
                    <span className="border-r border-slate-300">TIME IN</span>
                    <span>TIME OUT</span>
                  </div>
                </th>
                <th colSpan={2} className="border-r border-slate-900 py-0.5 print:py-0">
                  <div className="font-black text-slate-900 border-b border-slate-300 pb-0.5 print:pb-0">PM</div>
                  <div className="grid grid-cols-2 text-[9px] print:text-[6.5pt] pt-0.5 print:pt-0">
                    <span className="border-r border-slate-300">TIME IN</span>
                    <span>TIME OUT</span>
                  </div>
                </th>
              </tr>
            </thead>

            <tbody>
              {dailyRows.map((r) => {
                const isEven = r.day % 2 === 0;
                const hasData = r.hours > 0 || Boolean(r.amArrival || r.amDeparture || r.pmArrival || r.pmDeparture);
                return (
                  <tr
                    key={r.day}
                    className={`border-b border-slate-400 text-center print:py-0 print:border-slate-700 ${
                      !hasData ? 'text-slate-400 bg-white' : isEven ? 'bg-slate-50/60 print:bg-white' : 'bg-white'
                    }`}
                  >
                    {/* DAY */}
                    <td className="border-r border-slate-900 font-bold text-slate-900 text-[11px] print:text-[7.5pt] py-0.5 print:py-0">
                      {r.day}
                    </td>

                    {/* AM ARRIVAL */}
                    <td className="border-r border-slate-300 print:border-slate-400 text-[10px] print:text-[7pt] px-1 py-0.5 print:py-0 font-medium whitespace-nowrap">
                      {r.amArrival || ''}
                    </td>

                    {/* AM DEPARTURE */}
                    <td className="border-r border-slate-900 text-[10px] print:text-[7pt] px-1 py-0.5 print:py-0 font-medium whitespace-nowrap">
                      {r.amDeparture || ''}
                    </td>

                    {/* PM ARRIVAL */}
                    <td className="border-r border-slate-300 print:border-slate-400 text-[10px] print:text-[7pt] px-1 py-0.5 print:py-0 font-medium whitespace-nowrap">
                      {r.pmArrival || ''}
                    </td>

                    {/* PM DEPARTURE */}
                    <td className="border-r border-slate-900 text-[10px] print:text-[7pt] px-1 py-0.5 print:py-0 font-medium whitespace-nowrap">
                      {r.pmDeparture || ''}
                    </td>

                    {/* NO. OF HOURS (Automatic) */}
                    <td className="border-r border-slate-900 font-bold text-slate-900 text-[11px] print:text-[7.5pt] px-1 py-0.5 print:py-0 bg-slate-50/30 print:bg-white">
                      {r.hours > 0 ? r.hours : ''}
                    </td>

                    {/* TASKS / ASSIGNMENTS PERFORMED */}
                    {(() => {
                      const taskValue = taskEdits[r.day] !== undefined ? taskEdits[r.day] : (r.tasks || '');
                      const isModified = taskEdits[r.day] !== undefined && taskEdits[r.day].trim() !== (r.tasks || '').trim();
                      const isSending = !!sendingDays[r.day];
                      const isJustSent = justSentDays.has(r.day);

                      return (
                        <td className="text-left px-1.5 py-0.5 print:py-0 print:px-1 text-[11px] print:text-[7pt] text-slate-800 leading-tight">
                          {/* Official Print View (Pure clean text for paper / PDF export) */}
                          <div className="hidden print:block print:overflow-visible print:whitespace-normal">
                            {taskValue || ''}
                          </div>

                          {/* Screen View */}
                          {!canEditTasks ? (
                            <div className="print:hidden py-1.5 px-2 text-xs text-slate-800 font-normal leading-relaxed break-words min-h-[28px] flex items-center">
                              {r.tasks ? (
                                <span>{r.tasks}</span>
                              ) : (
                                <span className="text-slate-300 italic text-[11px]">—</span>
                              )}
                            </div>
                          ) : (
                            <div className="print:hidden flex items-center gap-1.5 w-full group">
                              <input
                                type="text"
                                value={taskValue}
                                onChange={(e) => handleTaskChange(r.day, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSendSingleTask(r.day);
                                  }
                                }}
                                onBlur={() => {
                                  if (isModified) {
                                    handleSendSingleTask(r.day);
                                  }
                                }}
                                placeholder={hasData ? "Enter task / assignment..." : "Enter task if any..."}
                                className={`flex-1 min-w-0 px-2 py-1 text-xs rounded-lg border transition-all duration-150 focus:outline-none ${
                                  isModified
                                    ? 'bg-blue-50/80 border-blue-400 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500 shadow-xs'
                                    : isJustSent
                                    ? 'bg-emerald-50/70 border-emerald-400 text-slate-900 font-medium'
                                    : 'bg-transparent border-transparent hover:border-slate-300 focus:bg-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-800'
                                }`}
                              />

                              {/* Direct Row Send Button */}
                              {isSending ? (
                                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-blue-700 bg-blue-50 rounded-md border border-blue-200">
                                  <div className="w-2.5 h-2.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                                  <span className="hidden sm:inline">Sending</span>
                                </span>
                              ) : isJustSent ? (
                                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 rounded-md border border-emerald-200">
                                  <CheckCircle2 size={11} className="text-emerald-600" />
                                  <span className="hidden sm:inline">Sent</span>
                                </span>
                              ) : isModified ? (
                                <button
                                  type="button"
                                  onClick={() => handleSendSingleTask(r.day)}
                                  title={`Send task for Day ${r.day} (or press Enter)`}
                                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-800 rounded-md shadow-xs transition-colors cursor-pointer"
                                >
                                  <Send size={11} />
                                  <span>Send</span>
                                </button>
                              ) : taskValue.trim() ? (
                                <button
                                  type="button"
                                  onClick={() => handleSendSingleTask(r.day)}
                                  title={`Resend task for Day ${r.day}`}
                                  className="shrink-0 p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors opacity-70 group-hover:opacity-100 cursor-pointer"
                                >
                                  <Send size={12} />
                                </button>
                              ) : null}
                            </div>
                          )}
                        </td>
                      );
                    })()}
                  </tr>
                );
              })}
            </tbody>

            {/* Table Footer with TOTAL NO. OF HOURS */}
            <tfoot>
              <tr className="border-t-2 border-slate-900 bg-slate-100 print:bg-slate-50 font-black text-slate-900">
                <td colSpan={5} className="border-r border-slate-900 px-3 py-1.5 print:py-0.5 text-right text-xs print:text-[7.5pt] uppercase tracking-wider">
                  TOTAL NO. OF HOURS:
                </td>
                <td className="border-r border-slate-900 px-2 py-1.5 print:py-0.5 text-center text-sm print:text-[8pt] font-black bg-white border-2 border-slate-900">
                  {formatHoursDisplay(totalMonthlyHours)}
                </td>
                <td className="px-3 py-1.5 print:py-0.5 text-[10px] print:text-[7pt] text-slate-600 font-normal italic">
                  Automatic summary of daily rendered OJT hours for {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Certification Statement */}
        <div className="mt-2 text-[10px] sm:text-[11px] print:text-[7.5pt] text-slate-800 text-justify leading-relaxed italic border-t border-slate-400 pt-1.5 print:mt-1 print:pt-1">
          I hereby certify on my honor that the above is a true and correct report of hours and assignments/tasks
          performed, a record of which was made daily at the time of arrival and departure from the office.
        </div>

        {/* Official 3-Party Signatures Section */}
        <div className="mt-4 pt-2 print:mt-2 print:pt-1 border-t border-slate-300 print:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4 print:gap-3 text-center text-xs print:text-[8pt] dttr-break-avoid">
          {/* 1. Student Trainee Signature */}
          <div className="flex flex-col items-center">
            <div className="w-full max-w-[200px] border-b-2 border-slate-900 pb-0.5 mb-0.5 min-h-[20px] print:min-h-[16px] flex items-end justify-center">
              <span className="font-bold text-xs sm:text-sm print:text-[8.5pt] uppercase text-slate-900 truncate block">
                {selectedEmployee?.name}
              </span>
            </div>
            <p className="font-extrabold text-[11px] print:text-[7.5pt] uppercase tracking-wider text-slate-800">
              OJT Trainee Signature
            </p>
            <p className="text-[10px] print:text-[7pt] text-slate-500">
              Student ID: {selectedEmployee?.employeeId || 'OJT-STUDENT'}
            </p>
          </div>

          {/* 2. HTE Supervisor Signature & Endorsement */}
          <div className="flex flex-col items-center">
            <div className="w-full max-w-[220px] border-b-2 border-slate-900 pb-0.5 mb-0.5 relative min-h-[20px] print:min-h-[16px] flex items-end justify-center">
              {isSignedByHte ? (
                <div className="space-y-0.5">
                  <span className="font-black text-xs sm:text-sm print:text-[8.5pt] uppercase text-slate-900 truncate block">
                    {savedDttr?.hteSupervisorName || defaultSupervisorName}
                  </span>
                  <div className="text-[8px] print:text-[6.5pt] font-bold text-emerald-700 uppercase flex items-center justify-center gap-1 print:text-black">
                    <CheckCircle2 size={10} /> Verified &amp; Signed {savedDttr?.hteSignedAt ? new Date(savedDttr.hteSignedAt).toLocaleDateString() : ''}
                  </div>
                </div>
              ) : (
                <span className="font-bold text-xs print:text-[8.5pt] uppercase text-slate-900 truncate block">
                  {savedDttr?.hteSupervisorName || defaultSupervisorName || 'HTE Supervisor'}
                </span>
              )}
            </div>
            <p className="font-extrabold text-[11px] print:text-[7.5pt] uppercase tracking-wider text-slate-800">
              Immediate HTE Supervisor
            </p>
            <p className="text-[10px] print:text-[7pt] text-slate-500 truncate max-w-[220px]">
              {savedDttr?.hteSupervisorTitle || supervisorFromHost?.position || 'Supervisor'} • {companyName}
            </p>
          </div>

          {/* 3. CHMSU OJT Coordinator / Instructor */}
          <div className="flex flex-col items-center">
            <div className="w-full max-w-[220px] border-b-2 border-slate-900 pb-0.5 mb-0.5 min-h-[20px] print:min-h-[16px] flex items-end justify-center">
              <span className="font-black text-xs sm:text-sm print:text-[8.5pt] uppercase text-slate-900 truncate block">
                {instructorName}
              </span>
            </div>
            <p className="font-extrabold text-[11px] print:text-[7.5pt] uppercase tracking-wider text-slate-800">
              CHMSU OJT Coordinator
            </p>
            <p className="text-[10px] print:text-[7pt] text-slate-500">
              College of Computer Studies
            </p>
          </div>
        </div>

        {/* Institutional Footer */}
        <div className="mt-4 pt-1.5 print:mt-1.5 print:pt-1 border-t-2 border-emerald-800/60 print:border-slate-800 flex flex-col sm:flex-row items-center justify-between text-[9px] print:text-[6.5pt] text-slate-600 font-medium">
          <span>college.computerstudies@chmsu.edu.ph • (034) 434 8148 • chmsu.edu.ph</span>
          <span className="font-black tracking-widest text-emerald-900 uppercase">
            GREEN CHMSU EXCELSIOR!
          </span>
          <span>Doc Code: CHMSU-CCS-DTTR-FM-01</span>
        </div>
      </div>

      {/* =========================================================
          MODAL: BATCH EDIT DAILY TASKS ONLY
          ========================================================= */}
      {isEditingTasks && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <Edit3 size={18} className="text-blue-600" />
                  <span>Edit Daily Tasks &amp; Assignments ({MONTH_NAMES[selectedMonth - 1]} {selectedYear})</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Update daily tasks performed for {selectedEmployee?.name}. Official attendance hours and arrival/departure logs remain strictly verified and protected.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingTasks(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-full"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-2 pr-1">
              {dailyRows.map((r) => {
                const entry = editDayEntries[r.day] || {
                  day: r.day,
                  amArrival: r.amArrival,
                  amDeparture: r.amDeparture,
                  pmArrival: r.pmArrival,
                  pmDeparture: r.pmDeparture,
                  hours: r.hours,
                  tasks: r.tasks,
                };
                const hasHours = r.hours > 0;

                return (
                  <div
                    key={r.day}
                    className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center gap-2"
                  >
                    <div className="w-14 font-black text-slate-800 text-xs text-center shrink-0">
                      Day {r.day}
                    </div>

                    <div className="w-20 shrink-0 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          hasHours
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-slate-200/70 text-slate-500'
                        }`}
                        title="Rendered hours (automatic / verified)"
                      >
                        {hasHours ? `${r.hours} hrs` : '0 hrs'}
                      </span>
                    </div>

                    <div className="flex-1">
                      <input
                        type="text"
                        placeholder="Tasks / assignments performed on this day..."
                        value={entry.tasks || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditDayEntries((prev) => ({
                            ...prev,
                            [r.day]: {
                              ...(prev[r.day] || entry),
                              day: r.day,
                              tasks: val,
                            },
                          }));
                        }}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-slate-900"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                type="button"
                onClick={() => setIsEditingTasks(false)}
                disabled={isSaving}
                className="px-4 py-2 border rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTasks}
                disabled={isSaving}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Sending &amp; Saving...</span>
                  </>
                ) : (
                  <>
                    <Send size={14} />
                    <span>Send &amp; Save All Tasks</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          MODAL: SIGN & ENDORSE AS HTE SUPERVISOR
          ========================================================= */}
      {isSignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <PenTool size={16} />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">HTE Supervisor Endorsement</h3>
                  <p className="text-[11px] text-slate-500">Sign official monthly attendance report</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSignModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-full"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Trainee Intern:</span>
                  <span className="font-bold text-slate-800">{selectedEmployee?.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Period:</span>
                  <span className="font-bold text-slate-800">{MONTH_NAMES[selectedMonth - 1]} {selectedYear}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Rendered Hours:</span>
                  <span className="font-black text-emerald-700">{formatHoursDisplay(totalMonthlyHours)} hrs</span>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Supervisor Printed Name *
                </label>
                <input
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="e.g. SERGIO JAMES B. GOLEZ, RN"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Designation / License / Position
                </label>
                <input
                  type="text"
                  value={signerTitle}
                  onChange={(e) => setSignerTitle(e.target.value)}
                  placeholder="e.g. HTE Supervisor / Registered Nurse"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-2xl text-[11px] text-emerald-900 leading-tight flex items-start gap-2">
                <CheckCircle2 size={14} className="text-emerald-600 mt-0.5 shrink-0" />
                <span>
                  By signing, you officially verify that the trainee intern rendered the indicated hours and performed
                  the tasks stated in this monthly record.
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setIsSignModalOpen(false)}
                className="px-4 py-2 border rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSign}
                disabled={!signerName.trim()}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5"
              >
                <PenTool size={14} />
                <span>Confirm &amp; Endorse</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
