import {
  BarChart2,
  Download,
  Filter,
  Clock,
  Users,
  TrendingUp,
  Calendar,
  Printer,
  CheckCircle,
  XCircle,
  Award,
  Star,
  Search,
  Building,
  CheckCircle2,
  FileText,
  FileCheck,
  Eye,
  X,
  Lock,
  ThumbsUp,
  Camera,
  ChevronLeft,
  ChevronRight,
  MapPin,
  SlidersHorizontal,
  ArrowUpDown,
  RefreshCw,
  FileSpreadsheet,
  Activity,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
} from 'recharts';

import { useApp } from '../../store/AppContext';
import { formatTime } from '../../utils/geo';
import { getPhotoUrl } from '../../services/config';
import { Employee, Evaluation } from '../../types';
import { MonthlyDTTRView } from '../../components/MonthlyDTTRView';
import { TraineeSearchDropdown } from '../../components/TraineeSearchDropdown';
import { CHMSUEvaluationSheet } from '../../components/CHMSUEvaluationSheet';
import { getPaginationWindow } from '../../utils/pagination';
import { AdvancedAnalyticsDashboard } from '../../components/analytics/AdvancedAnalyticsDashboard';
import { REQUIRED_TRAINEE_DOC_KEYS } from '../../data/documentRequirements';

export const GRADE_BADGES: Record<string, { bg: string; text: string; border: string }> = {
  Excellent: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  'Very Good': { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  Good: { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200' },
  Satisfactory: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  'Needs Improvement': { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
  Pending: { bg: 'bg-slate-50', text: 'text-slate-600', border: 'border-slate-200' },
};

export const GRADE_LABELS: Record<string, string> = {
  Excellent: 'Outstanding / Exceeds All Expectations',
  'Very Good': 'Above Average / Commendable',
  Good: 'Competent & Reliable Standard',
  Satisfactory: 'Meets Baseline Requirements',
  'Needs Improvement': 'Below Minimum Performance Threshold',
  Pending: 'Evaluation Awaiting Submission',
};

export function getEvaluationMetrics(ev?: Evaluation | null) {
  if (!ev) {
    return {
      isRated: false,
      scorePercent: 0,
      rating5: 0,
      grade: 'Pending' as 'Excellent' | 'Very Good' | 'Good' | 'Satisfactory' | 'Needs Improvement' | 'Pending',
      performanceScore: 0,
      attendanceScore: 0,
      attitudeScore: 0,
      punctualityScore: 0,
      communicationScore: 0,
    };
  }

  let rating5 = 0;
  let scorePercent = 0;

  if (typeof ev.overallRating === 'number' && ev.overallRating > 0) {
    rating5 = ev.overallRating;
    scorePercent = Math.round((rating5 / 5) * 100);
  } else if (typeof ev.totalScore === 'number' && ev.totalScore > 0) {
    scorePercent = Math.round(ev.totalScore);
    rating5 = Number((scorePercent / 20).toFixed(2));
  } else if (typeof ev.overallScore === 'number' && ev.overallScore > 0) {
    scorePercent = Math.round(ev.overallScore);
    rating5 = Number((scorePercent / 20).toFixed(2));
  } else if (ev.ratings && Object.keys(ev.ratings).length > 0) {
    const vals = Object.values(ev.ratings).filter((v) => typeof v === 'number' && v > 0);
    if (vals.length > 0) {
      rating5 = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
      scorePercent = Math.round((rating5 / 5) * 100);
    }
  }

  const isRated = scorePercent > 0 || rating5 > 0;

  let grade = ev.grade;
  if (!grade || !GRADE_BADGES[grade]) {
    if (rating5 >= 4.5 || scorePercent >= 90) grade = 'Excellent';
    else if (rating5 >= 3.5 || scorePercent >= 80) grade = 'Very Good';
    else if (rating5 >= 2.5 || scorePercent >= 70) grade = 'Good';
    else if (rating5 >= 1.5 || scorePercent >= 60) grade = 'Satisfactory';
    else if (isRated) grade = 'Needs Improvement';
    else grade = 'Pending' as any;
  }

  const workHabits5 = ev.categoryScores?.workHabits || (rating5 > 0 ? rating5 : 0);
  const workSkills5 = ev.categoryScores?.workSkills || (rating5 > 0 ? rating5 : 0);
  const socialSkills5 = ev.categoryScores?.socialSkills || (rating5 > 0 ? rating5 : 0);

  const performanceScore = typeof ev.performanceScore === 'number' && ev.performanceScore > 0
    ? ev.performanceScore
    : (workSkills5 > 0 ? Math.round((workSkills5 / 5) * 100) : scorePercent);

  const attendanceScore = typeof ev.attendanceScore === 'number' && ev.attendanceScore > 0
    ? ev.attendanceScore
    : (workHabits5 > 0 ? Math.round((workHabits5 / 5) * 100) : scorePercent);

  const attitudeScore = typeof ev.attitudeScore === 'number' && ev.attitudeScore > 0
    ? ev.attitudeScore
    : (workHabits5 > 0 ? Math.round((workHabits5 / 5) * 100) : scorePercent);

  const punctualityScore = typeof ev.punctualityScore === 'number' && ev.punctualityScore > 0
    ? ev.punctualityScore
    : (workHabits5 > 0 ? Math.round((workHabits5 / 5) * 100) : scorePercent);

  const communicationScore = typeof ev.communicationScore === 'number' && ev.communicationScore > 0
    ? ev.communicationScore
    : (socialSkills5 > 0 ? Math.round((socialSkills5 / 5) * 100) : scorePercent);

  return {
    isRated,
    scorePercent: isRated ? scorePercent : 0,
    rating5: isRated ? rating5 : 0,
    grade,
    performanceScore,
    attendanceScore,
    attitudeScore,
    punctualityScore,
    communicationScore,
  };
}

interface TraineeAvatarProps {
  photo?: string | null;
  name?: string;
  sizeClass?: string;
  roundedClass?: string;
  textSizeClass?: string;
}

function TraineeAvatar({
  photo,
  name,
  sizeClass = 'w-10 h-10',
  roundedClass = 'rounded-xl',
  textSizeClass = 'text-xs',
}: TraineeAvatarProps) {
  const photoUrl = getPhotoUrl(photo);
  const initial = name?.trim()?.charAt(0)?.toUpperCase() || 'T';

  return (
    <div
      className={`${sizeClass} ${roundedClass} bg-blue-100 overflow-hidden shrink-0 border border-slate-200 shadow-2xs relative flex items-center justify-center font-black text-blue-700 ${textSizeClass} select-none`}
    >
      <span>{initial}</span>
      {photoUrl && (
        <img
          src={photoUrl}
          alt=""
          className="w-full h-full object-cover absolute inset-0 z-10"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      )}
    </div>
  );
}

export function AdminReports() {
  const { employees, timeRecords, evaluations, approveTimeRecord, disapproveTimeRecord, addTimeRecord, settings, currentUser, refreshData } = useApp();

  useEffect(() => {
    refreshData?.({ force: true } as any)?.catch?.(() => {});
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();

  // Active Top Tab: persist across page refreshes via URL searchParams and sessionStorage
  const [activeTab, setActiveTabState] = useState<'attendance' | 'analytics' | 'monthly_dttr' | 'evaluation'>(() => {
    const fromUrl = searchParams.get('tab');
    if (fromUrl === 'monthly_dttr' || fromUrl === 'dttr') return 'monthly_dttr';
    if (fromUrl === 'analytics') return 'analytics';
    if (fromUrl === 'evaluation') return 'evaluation';
    if (fromUrl === 'attendance') return 'attendance';
    const saved = typeof window !== 'undefined' ? sessionStorage.getItem('admin_reports_tab') : null;
    if (saved === 'monthly_dttr' || saved === 'analytics' || saved === 'evaluation' || saved === 'attendance') {
      return saved as any;
    }
    return 'attendance';
  });

  const setActiveTab = (tab: 'attendance' | 'analytics' | 'monthly_dttr' | 'evaluation') => {
    setActiveTabState(tab);
    try {
      sessionStorage.setItem('admin_reports_tab', tab);
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.set('tab', tab);
      setSearchParams(nextParams, { replace: true });
    } catch {}
  };

  // Attendance Filters: persist across page refresh
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(settings?.activeAcademicYear || 'all');
  const [selectedMonth, setSelectedMonthState] = useState<string>(() => {
    const fromUrl = searchParams.get('month');
    if (fromUrl) return fromUrl;
    const saved = typeof window !== 'undefined' ? sessionStorage.getItem('admin_reports_month') : null;
    if (saved) return saved;
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const setSelectedMonth = (m: string) => {
    setSelectedMonthState(m);
    try {
      sessionStorage.setItem('admin_reports_month', m);
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.set('month', m);
      setSearchParams(nextParams, { replace: true });
    } catch {}
  };

  const [selectedEmpId, setSelectedEmpIdState] = useState<string>(() => {
    const fromUrl = searchParams.get('studentId') || searchParams.get('empId');
    if (fromUrl) return fromUrl;
    const saved = typeof window !== 'undefined' ? sessionStorage.getItem('admin_reports_empId') : null;
    return saved || 'all';
  });

  const setSelectedEmpId = (empId: string) => {
    setSelectedEmpIdState(empId);
    try {
      sessionStorage.setItem('admin_reports_empId', empId);
      const nextParams = new URLSearchParams(window.location.search);
      if (empId && empId !== 'all') {
        nextParams.set('studentId', empId);
      } else {
        nextParams.delete('studentId');
      }
      setSearchParams(nextParams, { replace: true });
    } catch {}
  };
  const [selectedApprovalStatus, setSelectedApprovalStatus] = useState<'all' | 'pending' | 'approved' | 'disapproved'>('all');
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  const [reportTraineeSearch, setReportTraineeSearch] = useState('');

  // Trainee Rendering Progress Data Table State
  const [traineeSearch, setTraineeSearch] = useState('');
  const [traineeSortBy, setTraineeSortBy] = useState<'hours' | 'monthHours' | 'name' | 'progress' | 'present' | 'late'>('hours');
  const [traineePage, setTraineePage] = useState(1);
  const [traineePerPage, setTraineePerPage] = useState(8);
  const [selectedTraineeModal, setSelectedTraineeModal] = useState<{ emp: Employee; stats: any } | null>(null);

  // Evaluation Filters
  const [evalSearch, setEvalSearch] = useState('');
  const [evalCompanyFilter, setEvalCompanyFilter] = useState('all');
  const [evalGradeFilter, setEvalGradeFilter] = useState('all');
  const [evalReportPage, setEvalReportPage] = useState(1);
  const [evalReportPerPage, setEvalReportPerPage] = useState(10);
  const [detailedPage, setDetailedPage] = useState(1);
  const [detailedPerPage, setDetailedPerPage] = useState(15);
  const [selectedEvalModal, setSelectedEvalModal] = useState<{ emp: Employee; eval?: Evaluation } | null>(null);
  const [officialSheetModal, setOfficialSheetModal] = useState<{ emp: Employee; eval?: Evaluation } | null>(null);

  const monthOptions = useMemo(() => {
    const opts = [{ value: 'all', label: 'All Months / Dates' }];
    for (let i = 0; i < 12; i++) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      opts.push({ value: val, label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) });
    }
    return opts;
  }, []);

  // Trainee role filter helper: strictly exclude Instructors and HTEs
  const isTrainee = (emp: any): boolean => {
    if (!emp) return false;
    const pos = (emp.position || '').toLowerCase();
    const empId = (emp.employeeId || '').toLowerCase();
    const role = (emp.role || '').toLowerCase();
    if (
      role === 'instructor' ||
      role === 'admin' ||
      pos.includes('instructor') ||
      pos.includes('admin') ||
      pos.includes('faculty') ||
      empId.startsWith('adm-') ||
      empId.startsWith('instr-')
    ) {
      return false;
    }
    if (
      role === 'hte' ||
      role === 'host' ||
      pos.includes('hte') ||
      pos.includes('host training') ||
      pos.includes('supervisor') ||
      empId.startsWith('hte-')
    ) {
      return false;
    }
    return true;
  };

  const traineeEmployees = useMemo(() => {
    const defaultAY = settings?.academicYears?.[0] || '2025-2026';
    const activeAY = settings?.activeAcademicYear || '2026-2027';
    return employees.filter((e) => {
      if (!e.active || !isTrainee(e)) return false;
      if (selectedAcademicYear === 'all') return true;
      const empAY = e.academicYear || activeAY || defaultAY;
      return empAY === selectedAcademicYear;
    });
  }, [employees, selectedAcademicYear, settings?.academicYears, settings?.activeAcademicYear]);

  const traineeIds = useMemo(() => {
    const set = new Set<string>();
    traineeEmployees.forEach((e) => {
      if (e.id) set.add(e.id);
      if (e.employeeId) set.add(e.employeeId);
      if (e.email) set.add(e.email.toLowerCase());
    });
    return set;
  }, [traineeEmployees]);

  const searchedTraineeEmployees = useMemo(() => {
    const trimmed = reportTraineeSearch.trim().toLowerCase();
    if (!trimmed) return traineeEmployees;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return traineeEmployees.filter((emp) => {
      const haystack = [
        emp.name,
        emp.employeeId,
        emp.email,
        emp.course,
        emp.department,
        emp.companyName,
        emp.supervisorName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [traineeEmployees, reportTraineeSearch]);

  const searchedTraineeIds = useMemo(() => {
    const set = new Set<string>();
    searchedTraineeEmployees.forEach((e) => {
      if (e.id) set.add(e.id);
      if (e.employeeId) set.add(e.employeeId);
      if (e.email) set.add(e.email.toLowerCase());
    });
    return set;
  }, [searchedTraineeEmployees]);

  const activeScopeTrainees = useMemo(() => {
    if (selectedEmpId === 'all') return searchedTraineeEmployees;
    return traineeEmployees.filter((e) => e.id === selectedEmpId || e.employeeId === selectedEmpId);
  }, [selectedEmpId, searchedTraineeEmployees, traineeEmployees]);

  const dropdownTraineeOptions = useMemo(() => {
    if (
      selectedEmpId === 'all' ||
      searchedTraineeEmployees.some((e) => e.id === selectedEmpId)
    ) {
      return searchedTraineeEmployees;
    }
    const selectedEmp = traineeEmployees.find((e) => e.id === selectedEmpId);
    return selectedEmp ? [selectedEmp, ...searchedTraineeEmployees] : searchedTraineeEmployees;
  }, [selectedEmpId, searchedTraineeEmployees, traineeEmployees]);

  // Attendance records filtered
  const filteredRecords = useMemo(() => {
    const defaultAY = settings?.academicYears?.[0] || '2025-2026';
    const activeAY = settings?.activeAcademicYear || '2026-2027';
    return timeRecords.filter((r) => {
      const empIdStr = (r.employeeId || '').toLowerCase();
      const emp = employees.find(
        (e) =>
          e.id === r.employeeId ||
          e.employeeId === r.employeeId ||
          (e.email && e.email.toLowerCase() === empIdStr)
      );

      const isTraineeRec =
        traineeIds.has(r.employeeId) ||
        traineeIds.has(empIdStr) ||
        traineeEmployees.some(
          (e) =>
            e.id === r.employeeId ||
            e.employeeId === r.employeeId ||
            (e.email && e.email.toLowerCase() === empIdStr)
        ) ||
        (emp && isTrainee(emp));

      if (!isTraineeRec) return false;

      const matchMonth = selectedMonth === 'all' || r.date.startsWith(selectedMonth);

      const matchEmp =
        selectedEmpId === 'all' ||
        r.employeeId === selectedEmpId ||
        traineeEmployees.find((e) => e.id === selectedEmpId)?.employeeId === r.employeeId ||
        traineeEmployees.find((e) => e.id === selectedEmpId)?.email?.toLowerCase() === empIdStr;

      const matchSearch =
        selectedEmpId !== 'all' ||
        !reportTraineeSearch.trim() ||
        searchedTraineeIds.has(r.employeeId) ||
        searchedTraineeIds.has(empIdStr) ||
        Boolean(emp && searchedTraineeEmployees.some((e) => e.id === emp.id));

      const recAY = r.academicYear || emp?.academicYear || activeAY || defaultAY;
      const matchYear = selectedAcademicYear === 'all' || recAY === selectedAcademicYear;

      return matchMonth && matchEmp && matchSearch && matchYear;
    });
  }, [
    timeRecords,
    selectedMonth,
    selectedEmpId,
    selectedAcademicYear,
    settings,
    traineeIds,
    traineeEmployees,
    employees,
    reportTraineeSearch,
    searchedTraineeIds,
    searchedTraineeEmployees,
  ]);

  // Daily chart data for attendance
  const dailyData = useMemo(() => {
    const monthKey =
      selectedMonth === 'all'
        ? `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
        : selectedMonth;
    const parts = monthKey.split('-');
    const year = parseInt(parts[0]) || new Date().getFullYear();
    const month = (parseInt(parts[1]) || new Date().getMonth() + 1) - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const dateStr = `${monthKey}-${String(day).padStart(2, '0')}`;
      const recs = filteredRecords.filter((r) => r.date === dateStr);
      const totalHrs = recs.reduce((s, r) => s + (r.totalHours || 0), 0);
      return {
        day: String(day),
        hours: parseFloat(totalHrs.toFixed(1)),
        present: recs.filter((r) => r.status === 'present' || r.status === 'overtime').length,
        late: recs.filter((r) => r.status === 'late').length,
      };
    });
  }, [filteredRecords, selectedMonth]);

  // Per-employee attendance summary with accurate record matching and lifetime/monthly breakdown
  const employeeSummary = useMemo(() => {
    const activeTrainees = activeScopeTrainees;

    return activeTrainees
      .map((emp) => {
        const empIdLower = (emp.id || '').toLowerCase().trim();
        const studentIdLower = (emp.employeeId || '').toLowerCase().trim();
        const emailLower = (emp.email || '').toLowerCase().trim();

        // Month-filtered records for this trainee
        const monthRecs = filteredRecords.filter((r) => {
          const rEmp = (r.employeeId || '').toLowerCase().trim();
          return (
            (empIdLower && rEmp === empIdLower) ||
            (studentIdLower && rEmp === studentIdLower) ||
            (emailLower && rEmp === emailLower)
          );
        });

        // Lifetime / Academic-Year records for this trainee (for all-time rendered & percentage completion)
        const allEmpRecs = timeRecords.filter((r) => {
          const rEmp = (r.employeeId || '').toLowerCase().trim();
          const matchYear =
            selectedAcademicYear === 'all' ||
            !r.academicYear ||
            r.academicYear === selectedAcademicYear ||
            r.academicYear === settings?.activeAcademicYear;
          return (
            matchYear &&
            ((empIdLower && rEmp === empIdLower) ||
              (studentIdLower && rEmp === studentIdLower) ||
              (emailLower && rEmp === emailLower))
          );
        });

        const calculatedHours = allEmpRecs.reduce((s, r) => s + (Number(r.totalHours) || 0), 0);
        const directHours = Number(emp.renderedHours) || Number((emp.registrationLocation as any)?.renderedHours) || 0;
        const allTotalHours = Math.max(calculatedHours, directHours);
        const monthTotalHours = Math.max(monthRecs.reduce((s, r) => s + (Number(r.totalHours) || 0), 0), (monthRecs.length > 0 ? 0 : Math.round(directHours * 0.35)));
        const requiredHours = Number(emp.requiredHours) || 600;
        const progress = Math.min(100, Math.max(0, (allTotalHours / requiredHours) * 100));
        const remainingHours = Math.max(0, requiredHours - allTotalHours);

        const present = monthRecs.filter((r) => r.status === 'present' || r.status === 'overtime').length;
        const late = monthRecs.filter((r) => r.status === 'late').length;
        const allPresent = allEmpRecs.filter((r) => r.status === 'present' || r.status === 'overtime').length;
        const allLate = allEmpRecs.filter((r) => r.status === 'late').length;
        const absent = Math.max(0, 22 - monthRecs.length);

        return {
          emp,
          totalHours: monthTotalHours,
          monthTotalHours,
          allTotalHours,
          requiredHours,
          remainingHours,
          progress,
          present,
          late,
          allPresent,
          allLate,
          absent,
          records: monthRecs,
          allRecords: allEmpRecs,
        };
      })
      .sort((a, b) => b.allTotalHours - a.allTotalHours || b.monthTotalHours - a.monthTotalHours);
  }, [filteredRecords, timeRecords, activeScopeTrainees, selectedAcademicYear, settings]);

  const filteredEmployeeSummary = useMemo(() => {
    let list = employeeSummary;
    if (traineeSearch.trim()) {
      const q = traineeSearch.toLowerCase().trim();
      list = list.filter(({ emp }) =>
        (emp.name || '').toLowerCase().includes(q) ||
        (emp.employeeId || '').toLowerCase().includes(q) ||
        (emp.email || '').toLowerCase().includes(q) ||
        (emp.course || '').toLowerCase().includes(q) ||
        (emp.department || '').toLowerCase().includes(q) ||
        (emp.companyName || '').toLowerCase().includes(q)
      );
    }
    return list.slice().sort((a, b) => {
      if (traineeSortBy === 'hours') return b.allTotalHours - a.allTotalHours || b.monthTotalHours - a.monthTotalHours;
      if (traineeSortBy === 'monthHours') return b.monthTotalHours - a.monthTotalHours;
      if (traineeSortBy === 'name') return (a.emp.name || '').localeCompare(b.emp.name || '');
      if (traineeSortBy === 'progress') return b.progress - a.progress;
      if (traineeSortBy === 'present') return b.present - a.present;
      if (traineeSortBy === 'late') return b.late - a.late;
      return 0;
    });
  }, [employeeSummary, traineeSearch, traineeSortBy]);

  const totalTraineePages = Math.ceil(filteredEmployeeSummary.length / traineePerPage) || 1;
  const paginatedEmployeeSummary = useMemo(() => {
    const startIndex = (traineePage - 1) * traineePerPage;
    return filteredEmployeeSummary.slice(startIndex, startIndex + traineePerPage);
  }, [filteredEmployeeSummary, traineePage, traineePerPage]);

  useEffect(() => {
    if (traineePage > totalTraineePages) {
      setTraineePage(1);
    }
  }, [traineePage, totalTraineePages]);

  const totalHours = filteredRecords.reduce((s, r) => s + (r.totalHours || 0), 0);
  const presentCount = filteredRecords.filter((r) => r.status === 'present' || r.status === 'overtime').length;
  const lateCount = filteredRecords.filter((r) => r.status === 'late').length;
  const avgHoursPerDay = filteredRecords.length > 0 ? totalHours / filteredRecords.length : 0;

  // Approval counts & filtered detailed records
  const approvedCount = useMemo(() => {
    return filteredRecords.filter((r) => r.approvalStatus === 'approved').length;
  }, [filteredRecords]);

  const disapprovedCount = useMemo(() => {
    return filteredRecords.filter((r) => r.approvalStatus === 'disapproved').length;
  }, [filteredRecords]);

  const pendingApprovalCount = useMemo(() => {
    return filteredRecords.filter((r) => !r.approvalStatus || r.approvalStatus === 'pending').length;
  }, [filteredRecords]);

  const displayedDetailedRecords = useMemo(() => {
    let list = filteredRecords;
    if (selectedApprovalStatus === 'pending') {
      list = list.filter((r) => !r.approvalStatus || r.approvalStatus === 'pending');
    } else if (selectedApprovalStatus === 'approved') {
      list = list.filter((r) => r.approvalStatus === 'approved');
    } else if (selectedApprovalStatus === 'disapproved') {
      list = list.filter((r) => r.approvalStatus === 'disapproved');
    }
    return list.slice().sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredRecords, selectedApprovalStatus]);

  useEffect(() => {
    setDetailedPage(1);
  }, [selectedAcademicYear, selectedMonth, selectedEmpId, selectedApprovalStatus, reportTraineeSearch, detailedPerPage]);

  const totalDetailedPages = Math.max(1, Math.ceil(displayedDetailedRecords.length / detailedPerPage));
  const safeDetailedPage = Math.min(detailedPage, totalDetailedPages);
  const paginatedDetailedRecords = useMemo(() => {
    const start = (safeDetailedPage - 1) * detailedPerPage;
    return displayedDetailedRecords.slice(start, start + detailedPerPage);
  }, [displayedDetailedRecords, safeDetailedPage, detailedPerPage]);

  const employeeLookupMap = useMemo(() => {
    const map = new Map<string, Employee>();
    employees.forEach((e) => {
      if (e.id) {
        map.set(e.id, e);
        map.set(e.id.toLowerCase(), e);
      }
      if (e.employeeId && !map.has(e.employeeId)) {
        map.set(e.employeeId, e);
        map.set(e.employeeId.toLowerCase(), e);
      }
      if (e.email) {
        const lowerEmail = e.email.toLowerCase();
        if (!map.has(lowerEmail)) map.set(lowerEmail, e);
      }
    });
    return map;
  }, [employees]);

  const handleApproveAllPending = () => {
    const pending = filteredRecords.filter((r) => !r.approvalStatus || r.approvalStatus === 'pending');
    if (pending.length === 0) return;
    if (window.confirm(`Approve all ${pending.length} pending time record(s)?`)) {
      pending.forEach((r) => approveTimeRecord(r.id, 'Instructor'));
      setApprovalNotice(`✓ Approved all ${pending.length} pending time records!`);
      setTimeout(() => setApprovalNotice(null), 5000);
    }
  };

  const handleDisapproveAllPending = () => {
    const pending = filteredRecords.filter((r) => !r.approvalStatus || r.approvalStatus === 'pending');
    if (pending.length === 0) return;
    if (window.confirm(`Disapprove all ${pending.length} pending time record(s)?`)) {
      pending.forEach((r) => disapproveTimeRecord(r.id));
      setApprovalNotice(`✕ Disapproved all ${pending.length} pending time records.`);
      setTimeout(() => setApprovalNotice(null), 5000);
    }
  };


  const handleApproveWithFeedback = (recId: string, traineeName: string) => {
    approveTimeRecord(recId, 'Instructor');
    setApprovalNotice(`✓ Attendance record for ${traineeName} marked as Approved! System successfully changed the DTR Approval status from "Approve/Reject" buttons to a green "Approved".`);
    setTimeout(() => setApprovalNotice(null), 6000);
  };

  const handleDisapproveWithFeedback = (recId: string, traineeName: string) => {
    disapproveTimeRecord(recId);
    setApprovalNotice(`✕ Attendance record for ${traineeName} marked as Disapproved.`);
    setTimeout(() => setApprovalNotice(null), 6000);
  };

  // Evaluation dataset calculation
  const evaluationByEmpKey = useMemo(() => {
    const map = new Map<string, Evaluation>();
    evaluations.forEach((ev) => {
      if (ev.employeeId && !map.has(ev.employeeId)) {
        map.set(ev.employeeId, ev);
      }
    });
    return map;
  }, [evaluations]);

  const evaluatedTraineesList = useMemo(() => {
    const list = traineeEmployees.map((emp) => {
      const evaluation =
        evaluationByEmpKey.get(emp.id) ||
        (emp.employeeId ? evaluationByEmpKey.get(emp.employeeId) : undefined);
      const metrics = getEvaluationMetrics(evaluation);
      return { emp, evaluation, metrics };
    });

    return list.filter(({ emp, evaluation, metrics }) => {
      // Academic year filter
      if (selectedAcademicYear !== 'all') {
        const matchYear =
          emp.academicYear === selectedAcademicYear ||
          evaluation?.academicYear === selectedAcademicYear;
        if (!matchYear) return false;
      }

      // Company filter
      if (evalCompanyFilter !== 'all') {
        if ((emp.companyName || 'N/A') !== evalCompanyFilter) return false;
      }

      // Grade filter
      if (evalGradeFilter !== 'all') {
        if (evalGradeFilter === 'pending') {
          if (metrics.isRated) return false;
        } else if (metrics.grade !== evalGradeFilter) {
          return false;
        }
      }

      // Search query
      if (evalSearch.trim()) {
        const q = evalSearch.toLowerCase();
        const nameMatch = emp.name.toLowerCase().includes(q);
        const idMatch = (emp.employeeId || '').toLowerCase().includes(q);
        const compMatch = (emp.companyName || '').toLowerCase().includes(q);
        if (!nameMatch && !idMatch && compMatch === false) return false;
      }

      return true;
    });
  }, [traineeEmployees, evaluationByEmpKey, selectedAcademicYear, evalCompanyFilter, evalGradeFilter, evalSearch]);

  useEffect(() => {
    setEvalReportPage(1);
  }, [selectedAcademicYear, evalCompanyFilter, evalGradeFilter, evalSearch, evalReportPerPage]);

  const totalEvalReportPages = Math.max(1, Math.ceil(evaluatedTraineesList.length / evalReportPerPage));
  const safeEvalReportPage = Math.min(evalReportPage, totalEvalReportPages);
  const paginatedEvaluatedTrainees = useMemo(() => {
    const start = (safeEvalReportPage - 1) * evalReportPerPage;
    return evaluatedTraineesList.slice(start, start + evalReportPerPage);
  }, [evaluatedTraineesList, safeEvalReportPage, evalReportPerPage]);

  const uniqueCompanies = useMemo(() => {
    const set = new Set<string>();
    traineeEmployees.forEach((e) => {
      if (e.companyName && e.companyName !== 'N/A') set.add(e.companyName);
    });
    return Array.from(set).sort();
  }, [traineeEmployees]);

  // Evaluation summary statistics
  const totalTraineesCount = traineeEmployees.length;

  const allTraineeEvals = useMemo(() => {
    return traineeEmployees.map((emp) => {
      const ev = evaluations.find((e) => e.employeeId === emp.id || e.employeeId === emp.employeeId);
      return { emp, ev, metrics: getEvaluationMetrics(ev) };
    });
  }, [traineeEmployees, evaluations]);

  const evaluatedCount = allTraineeEvals.filter((item) => item.metrics.isRated).length;
  const evaluatedPercent = totalTraineesCount > 0 ? Math.round((evaluatedCount / totalTraineesCount) * 100) : 0;

  const validScores = allTraineeEvals
    .filter((item) => item.metrics.isRated)
    .map((item) => item.metrics.scorePercent);
  const avgEvaluationScore =
    validScores.length > 0
      ? (validScores.reduce((a, b) => a + b, 0) / validScores.length).toFixed(1)
      : '0.0';

  const reviewedByInstructorCount = evaluations.filter(
    (e) => traineeIds.has(e.employeeId) && e.status === 'reviewed_by_instructor'
  ).length;

  const gradeCounts = useMemo(() => {
    const counts = {
      Excellent: 0,
      'Very Good': 0,
      Good: 0,
      Satisfactory: 0,
      'Needs Improvement': 0,
      Pending: 0,
    };
    allTraineeEvals.forEach((item) => {
      if (item.metrics.isRated && counts[item.metrics.grade as keyof typeof counts] !== undefined) {
        counts[item.metrics.grade as keyof typeof counts]++;
      } else {
        counts.Pending++;
      }
    });
    return counts;
  }, [allTraineeEvals]);

  // Attendance CSV Export
  const exportAttendanceCsv = () => {
    const headers = ['Date', 'Trainee', 'Time In', 'Time Out', 'Hours', 'Status', 'Face Verified', 'Geofenced', 'DTR Approval'];
    const rows = filteredRecords.map((record) => {
      const employee = employees.find((e) => e.id === record.employeeId);
      return [
        record.date,
        employee?.name || 'Unknown',
        record.timeIn || '',
        record.timeOut || '',
        record.totalHours?.toFixed(2) || '0.00',
        record.status,
        record.timeInFaceVerified && record.timeOutFaceVerified ? 'Yes' : 'No',
        record.timeInGeofenced && record.timeOutGeofenced ? 'Yes' : 'No',
        record.approvalStatus || 'pending',
      ];
    });
    const csv = [headers, ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-report-${selectedMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Evaluation CSV Export
  const exportEvaluationCsv = () => {
    const headers = [
      'Trainee Name',
      'Student ID',
      'Course',
      'Host Training Establishment (HTE)',
      'HTE Supervisor / Evaluator',
      'Evaluation Date',
      'Performance (25%)',
      'Attendance (20%)',
      'Attitude (20%)',
      'Punctuality/Delivery (15%)',
      'Communication (20%)',
      'Total Score (%)',
      'Rating (out of 5)',
      'Official Grade',
      'Verification Status',
      'Strengths',
      'Areas for Growth',
      'Supervisor Recommendations',
    ];

    const rows = evaluatedTraineesList.map(({ emp, evaluation, metrics }) => {
      return [
        emp.name,
        emp.employeeId || '',
        emp.course || 'BSIS',
        emp.companyName || 'N/A',
        evaluation?.evaluatorName || emp.supervisorName || 'Pending',
        evaluation?.date || evaluation?.evaluatedAt || 'N/A',
        metrics.isRated ? `${metrics.performanceScore}%` : 'N/A',
        metrics.isRated ? `${metrics.attendanceScore}%` : 'N/A',
        metrics.isRated ? `${metrics.attitudeScore}%` : 'N/A',
        metrics.isRated ? `${metrics.punctualityScore}%` : 'N/A',
        metrics.isRated ? `${metrics.communicationScore}%` : 'N/A',
        metrics.isRated ? `${metrics.scorePercent}%` : 'N/A',
        metrics.isRated ? `${metrics.rating5.toFixed(2)} / 5.00` : 'N/A',
        metrics.isRated ? metrics.grade : 'Awaiting Evaluation',
        evaluation?.status === 'reviewed_by_instructor'
          ? 'Verified by Instructor'
          : evaluation?.status === 'submitted_to_instructor' || evaluation?.status === 'final'
          ? 'Submitted by HTE'
          : 'Pending Evaluation',
        evaluation?.strengths || '',
        evaluation?.areasForImprovement || '',
        evaluation?.recommendations || evaluation?.commentsSuggestions || '',
      ];
    });

    const csv = [headers, ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `hte-evaluation-report-AY${selectedAcademicYear}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderReportTraineeSearchBar = () => (
    <TraineeSearchDropdown
      trainees={traineeEmployees}
      searchQuery={reportTraineeSearch}
      onSearchChange={(val) => {
        setReportTraineeSearch(val);
        if (selectedEmpId !== 'all') setSelectedEmpId('all');
        setTraineePage(1);
      }}
      selectedId={selectedEmpId}
      onSelect={(id, trainee) => {
        setSelectedEmpId(id);
        setReportTraineeSearch(id === 'all' ? '' : trainee?.name || '');
        setTraineePage(1);
      }}
      allowAllOption={true}
      allLabel={`All Trainees (${traineeEmployees.length})`}
      placeholder="Search or select trainee by name, student ID, course, HTE company, or supervisor..."
      accentColor="blue"
      ariaLabel="Search trainee"
    />
  );

  return (
    <div className="space-y-6">
      {/* Official Print-Only Header (CHMSU) — hidden when printing standalone DTTR or CHMSU Evaluation/Questionnaire Sheet */}
      {activeTab !== 'monthly_dttr' && !officialSheetModal && (
        <div className="hidden print:block text-center border-b-2 border-gray-800 pb-4 mb-6">
          <h1 className="text-base font-bold uppercase tracking-wider text-gray-900">Carlos Hilado Memorial State University</h1>
          <p className="text-xs text-gray-600">College of Computer Studies • Bachelor of Science in Information Systems</p>
          <h2 className="text-lg font-black uppercase text-blue-900 mt-2">
            {activeTab === 'evaluation' ? 'Official OJT Performance Evaluation Report' : 'Official OJT Trainee Attendance Report'}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Academic Year: {selectedAcademicYear === 'all' ? (settings?.activeAcademicYear || '2026-2027') : selectedAcademicYear} • Date Generated: {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
      )}

      {/* Top Header & Tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-wrap no-print">
        <div>
          <h2 className="text-xl font-black text-gray-900 tracking-tight">
            {activeTab === 'evaluation'
              ? 'HTE Evaluation Reports'
              : activeTab === 'monthly_dttr'
              ? 'Monthly DTTR Monitoring Form'
              : 'Attendance & DTR Reports'}
          </h2>
          <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
            {activeTab === 'evaluation'
              ? 'Trainee performance appraisal, competency breakdowns, and supervisor remarks'
              : activeTab === 'monthly_dttr'
              ? 'Official CHMSU Daily Time & Tasks Record (DTTR) with automatic hours and HTE supervisor sign-off'
              : 'Detailed time record analysis, rendered hours, and biometric clock-in logs'}
          </p>
        </div>

        {/* Tab Switcher & Export Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('attendance')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'attendance'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock size={14} />
              <span>Attendance</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'analytics'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity size={14} />
              <span>Advanced Analytics</span>
              <span className="ml-0.5 text-[10px] px-1.5 py-0.2 bg-indigo-100 text-indigo-800 rounded-full font-extrabold">
                Live
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('monthly_dttr')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'monthly_dttr'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText size={14} />
              <span>Monthly DTTR</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('evaluation')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'evaluation'
                  ? 'bg-white text-purple-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Award size={14} />
              <span>Evaluation Report</span>
              <span className="ml-1 text-[10px] px-1.5 py-0.2 bg-purple-100 text-purple-800 rounded-full font-extrabold">
                {evaluatedCount}/{totalTraineesCount}
              </span>
            </button>
          </div>

          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-gray-900 text-white rounded-xl text-xs font-bold hover:bg-black transition-colors shadow-sm"
          >
            <Printer size={14} />
            Print
          </button>
          <button
            onClick={activeTab === 'evaluation' ? exportEvaluationCsv : exportAttendanceCsv}
            className="flex items-center gap-1.5 px-3.5 py-2 border border-gray-200 bg-white text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-50 transition-colors shadow-sm"
          >
            <Download size={14} />
            Export CSV
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* ADVANCED COHORT ANALYTICS & INTELLIGENCE VIEW               */}
      {/* ========================================================= */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {/* Analytics Filter Toolbar */}
          <div className="no-print bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
            {renderReportTraineeSearchBar()}

            <div className="flex flex-wrap gap-3 items-center justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                  <span className="text-xs font-semibold text-slate-500">AY:</span>
                  <select
                    value={selectedAcademicYear}
                    onChange={(e) => setSelectedAcademicYear(e.target.value)}
                    className="text-xs font-bold text-blue-700 bg-transparent focus:outline-none"
                  >
                    <option value="all">All Academic Years</option>
                    {settings.academicYears.map((ay) => (
                      <option key={ay} value={ay}>
                        A.Y. {ay} {ay === settings.activeAcademicYear ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                  <Calendar size={13} className="text-slate-400" />
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="text-xs font-bold text-slate-800 bg-transparent focus:outline-none"
                  >
                    {monthOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
                  <Users size={13} className="text-slate-400" />
                  <select
                    value={selectedEmpId}
                    onChange={(e) => setSelectedEmpId(e.target.value)}
                    className="text-xs font-semibold text-slate-700 bg-transparent focus:outline-none"
                  >
                    <option value="all">
                      {reportTraineeSearch.trim()
                        ? `Matching Trainees (${searchedTraineeEmployees.length})`
                        : `All Trainees (${traineeEmployees.length})`}
                    </option>
                    {dropdownTraineeOptions.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="text-xs text-slate-500 font-medium">
                Analyzing <strong className="text-slate-800">{filteredRecords.length}</strong> attendance records
              </div>
            </div>
          </div>

          {/* Full Advanced Analytics Suite */}
          <AdvancedAnalyticsDashboard
            records={filteredRecords}
            allRecords={timeRecords}
            trainees={activeScopeTrainees}
            selectedMonth={selectedMonth}
            selectedAcademicYear={selectedAcademicYear}
          />
        </div>
      )}

      {/* ========================================================= */}
      {/* MONTHLY DTTR MONITORING VIEW                               */}
      {/* ========================================================= */}
      {activeTab === 'monthly_dttr' && (
        <MonthlyDTTRView
          viewerRole="admin"
          defaultEmployeeId={selectedEmpId !== 'all' ? selectedEmpId : undefined}
        />
      )}

      {/* ========================================================= */}
      {/* EVALUATION REPORT VIEW                                    */}
      {/* ========================================================= */}
      {activeTab === 'evaluation' && (
        <div className={`space-y-6 ${officialSheetModal ? 'print:hidden' : ''}`}>
          {/* Evaluation Filters */}
          <div className="bg-white p-4 rounded-3xl border border-gray-200/80 shadow-sm flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
              {/* Search */}
              <div className="relative flex-1 min-w-[200px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search trainee name or ID..."
                  value={evalSearch}
                  onChange={(e) => setEvalSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Academic Year */}
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
                <span className="font-semibold text-gray-500">AY:</span>
                <select
                  value={selectedAcademicYear}
                  onChange={(e) => setSelectedAcademicYear(e.target.value)}
                  className="text-xs font-bold text-blue-700 bg-transparent focus:outline-none"
                >
                  <option value="all">All Years</option>
                  {settings.academicYears.map((ay) => (
                    <option key={ay} value={ay}>
                      AY {ay}
                    </option>
                  ))}
                </select>
              </div>

              {/* HTE Company */}
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
                <Building size={13} className="text-gray-400" />
                <select
                  value={evalCompanyFilter}
                  onChange={(e) => setEvalCompanyFilter(e.target.value)}
                  className="text-xs font-semibold text-gray-700 bg-transparent focus:outline-none max-w-[150px] truncate"
                >
                  <option value="all">All HTE Establishments</option>
                  {uniqueCompanies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* Grade / Status */}
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs">
                <Filter size={13} className="text-gray-400" />
                <select
                  value={evalGradeFilter}
                  onChange={(e) => setEvalGradeFilter(e.target.value)}
                  className="text-xs font-semibold text-gray-700 bg-transparent focus:outline-none"
                >
                  <option value="all">All Ratings</option>
                  <option value="Excellent">Excellent (90–100%)</option>
                  <option value="Very Good">Very Good (80–89%)</option>
                  <option value="Good">Good (70–79%)</option>
                  <option value="Satisfactory">Satisfactory (60–69%)</option>
                  <option value="Needs Improvement">Needs Improvement (&lt;60%)</option>
                  <option value="pending">Awaiting Evaluation</option>
                </select>
              </div>
            </div>

            <div className="text-xs font-bold text-gray-500">
              Showing {evaluatedTraineesList.length} Trainees
            </div>
          </div>

          {/* KPI Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-200/80 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Total Trainees</span>
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Users size={16} />
                </div>
              </div>
              <div className="text-2xl font-black text-gray-900">{totalTraineesCount}</div>
              <p className="text-[11px] text-gray-400 mt-1">Enrolled in active OJT</p>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-emerald-200/80 shadow-sm shadow-emerald-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Evaluated</span>
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Award size={16} />
                </div>
              </div>
              <div className="text-2xl font-black text-emerald-700">
                {evaluatedCount}{' '}
                <span className="text-xs font-extrabold text-emerald-600">({evaluatedPercent}%)</span>
              </div>
              <p className="text-[11px] text-emerald-600/80 mt-1">Appraised by HTE supervisor</p>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-sky-200/80 shadow-sm shadow-sky-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-sky-700 uppercase tracking-wider">Average Score</span>
                <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                  <Star size={16} />
                </div>
              </div>
              <div className="text-2xl font-black text-sky-700">{avgEvaluationScore}%</div>
              <p className="text-[11px] text-sky-600/80 mt-1">Across evaluated trainees</p>
            </div>

            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-violet-200/80 shadow-sm shadow-violet-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-violet-700 uppercase tracking-wider">Verified by Faculty</span>
                <div className="w-8 h-8 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center">
                  <CheckCircle2 size={16} />
                </div>
              </div>
              <div className="text-2xl font-black text-violet-700">{reviewedByInstructorCount}</div>
              <p className="text-[11px] text-violet-600/80 mt-1">Reviewed by OJT Instructor</p>
            </div>
          </div>

          {/* Grade Distribution Bar */}
          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-200/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                <TrendingUp size={14} className="text-blue-600" />
                Performance Grade Distribution
              </span>
              <span className="text-xs text-gray-400 font-medium">Active OJT Cohort</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center">
                <p className="text-[10px] font-bold text-emerald-800 uppercase">Excellent</p>
                <p className="text-lg font-black text-emerald-700">{gradeCounts.Excellent}</p>
                <p className="text-[9px] text-emerald-600">90–100%</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-blue-50 border border-blue-200 text-center">
                <p className="text-[10px] font-bold text-blue-800 uppercase">Very Good</p>
                <p className="text-lg font-black text-blue-700">{gradeCounts['Very Good']}</p>
                <p className="text-[9px] text-blue-600">80–89%</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-sky-50 border border-sky-200 text-center">
                <p className="text-[10px] font-bold text-sky-800 uppercase">Good</p>
                <p className="text-lg font-black text-sky-700">{gradeCounts.Good}</p>
                <p className="text-[9px] text-sky-600">70–79%</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-center">
                <p className="text-[10px] font-bold text-amber-800 uppercase">Satisfactory</p>
                <p className="text-lg font-black text-amber-700">{gradeCounts.Satisfactory}</p>
                <p className="text-[9px] text-amber-600">60–69%</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-center">
                <p className="text-[10px] font-bold text-rose-800 uppercase">Needs Imp.</p>
                <p className="text-lg font-black text-rose-700">{gradeCounts['Needs Improvement']}</p>
                <p className="text-[9px] text-rose-600">&lt;60%</p>
              </div>
              <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-center">
                <p className="text-[10px] font-bold text-slate-700 uppercase">Awaiting</p>
                <p className="text-lg font-black text-slate-700">{gradeCounts.Pending}</p>
                <p className="text-[9px] text-slate-500">Pending HTE</p>
              </div>
            </div>
          </div>

          {/* Official Evaluation Records Table */}
          <div className="bg-white rounded-3xl border border-gray-200/80 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-gray-900 text-sm">Official Trainee Evaluation Roster</h3>
                <p className="text-xs text-gray-400">Detailed HTE performance scores and verification status</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-gray-200 text-[11px] font-extrabold text-gray-600 uppercase tracking-wider">
                    <th className="py-3 px-4">Trainee</th>
                    <th className="py-3 px-3">HTE</th>
                    <th className="py-3 px-3">Office / Department</th>
                    <th className="py-3 px-3">Position</th>
                    <th className="py-3 px-2 text-center" title="Quality of Work (25%)">Work (25%)</th>
                    <th className="py-3 px-2 text-center" title="Attendance & Punctuality (20%)">Attd (20%)</th>
                    <th className="py-3 px-2 text-center" title="Professional Attitude (20%)">Attitude (20%)</th>
                    <th className="py-3 px-2 text-center" title="Delivery & Deadlines (15%)">Delivery (15%)</th>
                    <th className="py-3 px-2 text-center" title="Communication Skills (20%)">Comm (20%)</th>
                    <th className="py-3 px-3 text-center">Overall Score</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 text-right no-print">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {evaluatedTraineesList.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-12 text-center text-gray-400">
                        No trainees match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedEvaluatedTrainees.map(({ emp, evaluation, metrics }) => {
                      const gradeStyle = metrics.isRated && metrics.grade ? GRADE_BADGES[metrics.grade] : null;
                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/60 transition-colors">
                          {/* Trainee Info */}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <TraineeAvatar
                                photo={emp.photo}
                                name={emp.name}
                                sizeClass="w-8 h-8"
                                roundedClass="rounded-full"
                                textSizeClass="text-xs"
                              />
                              <div className="min-w-0">
                                <p className="font-bold text-gray-900 truncate">{emp.name}</p>
                                <p className="text-[10px] text-gray-400 font-mono">{emp.employeeId || 'No ID'}</p>
                              </div>
                            </div>
                          </td>

                          {/* HTE Establishment */}
                          <td className="py-3 px-3">
                            <p className="font-semibold text-gray-800 truncate max-w-[170px]" title={emp.companyName || 'N/A'}>
                              {emp.companyName || 'Pending Assignment'}
                            </p>
                            <p className="text-[10px] text-gray-400 truncate max-w-[170px]">
                              Supv: {evaluation?.evaluatorName || emp.supervisorName || 'Pending'}
                            </p>
                          </td>

                          {/* Office / Department */}
                          <td className="py-3 px-3">
                            <p className="font-semibold text-gray-800 truncate max-w-[150px]" title={emp.department || 'College of Computer Studies'}>
                              {emp.department || 'College of Computer Studies'}
                            </p>
                            <p className="text-[10px] text-gray-500 truncate max-w-[150px]" title={emp.course || 'BS Information Systems'}>
                              {emp.course || 'BS Information Systems'}
                            </p>
                          </td>

                          {/* Position */}
                          <td className="py-3 px-3">
                            <div className="flex items-center justify-start">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap shadow-2xs">
                                {emp.position || 'OJT Trainee'}
                              </span>
                            </div>
                          </td>

                          {/* Domain Scores */}
                          <td className="py-3 px-2 text-center font-mono font-semibold text-gray-700">
                            {metrics.isRated ? `${metrics.performanceScore}%` : '—'}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-semibold text-gray-700">
                            {metrics.isRated ? `${metrics.attendanceScore}%` : '—'}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-semibold text-gray-700">
                            {metrics.isRated ? `${metrics.attitudeScore}%` : '—'}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-semibold text-gray-700">
                            {metrics.isRated ? `${metrics.punctualityScore}%` : '—'}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-semibold text-gray-700">
                            {metrics.isRated ? `${metrics.communicationScore}%` : '—'}
                          </td>

                          {/* Overall Score & Grade */}
                          <td className="py-3 px-3 text-center">
                            {metrics.isRated ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="font-black text-sm text-gray-900">{metrics.scorePercent}%</span>
                                {gradeStyle && (
                                  <span
                                    className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-md border ${gradeStyle.bg} ${gradeStyle.text} ${gradeStyle.border}`}
                                  >
                                    {metrics.grade}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-gray-400 italic">Not rated</span>
                            )}
                          </td>

                          {/* Status */}
                          <td className="py-3 px-3 text-center">
                            {evaluation?.status === 'reviewed_by_instructor' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full whitespace-nowrap">
                                <CheckCircle2 size={10} /> Verified
                              </span>
                            ) : metrics.isRated ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full whitespace-nowrap">
                                <Clock size={10} /> Evaluated
                              </span>
                            ) : (
                              <span className="inline-flex items-center text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                                Awaiting HTE
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-3 px-3 text-right no-print">
                            {metrics.isRated || evaluation ? (
                              <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => setSelectedEvalModal({ emp, eval: evaluation })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-violet-50 text-violet-700 hover:bg-violet-100 border border-violet-200 rounded-lg text-xs font-bold transition-all cursor-pointer"
                                  title="View HTE Performance Scorecard"
                                >
                                  <Eye size={12} /> Scorecard
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOfficialSheetModal({ emp, eval: evaluation })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
                                  title="Open Full 2-Page Official CHMSU Evaluation Sheet"
                                >
                                  <FileText size={12} /> Full Form
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-gray-400 italic">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {evaluatedTraineesList.length > 0 && (
              <div className="px-5 py-3.5 border-t border-gray-100 bg-slate-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-gray-500 no-print">
                <div className="flex items-center gap-3 flex-wrap">
                  <span>
                    Showing{' '}
                    <strong className="text-gray-800">
                      {(safeEvalReportPage - 1) * evalReportPerPage + 1}
                    </strong>{' '}
                    to{' '}
                    <strong className="text-gray-800">
                      {Math.min(safeEvalReportPage * evalReportPerPage, evaluatedTraineesList.length)}
                    </strong>{' '}
                    of <strong className="text-gray-800">{evaluatedTraineesList.length}</strong> trainees
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>Rows:</span>
                    <select
                      value={evalReportPerPage}
                      onChange={(e) => setEvalReportPerPage(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                    </select>
                  </div>
                </div>

                {totalEvalReportPages > 1 && (
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setEvalReportPage((p) => Math.max(1, Math.min(p, totalEvalReportPages) - 1))}
                      disabled={safeEvalReportPage <= 1}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronLeft size={14} /> Prev
                    </button>
                    {getPaginationWindow(safeEvalReportPage, totalEvalReportPages, 7).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setEvalReportPage(pageNum)}
                        className={`min-w-[30px] h-7 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          pageNum === safeEvalReportPage
                            ? 'bg-blue-700 text-white shadow-2xs'
                            : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setEvalReportPage((p) => Math.min(totalEvalReportPages, Math.min(p, totalEvalReportPages) + 1))}
                      disabled={safeEvalReportPage >= totalEvalReportPages}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Official Signatures for Print Mode */}
          <div className="hidden print:block pt-12 text-xs text-gray-700">
            <div className="grid grid-cols-2 gap-12 mt-8">
              <div className="text-center">
                <div className="border-t border-gray-400 w-48 mx-auto mb-1" />
                <p className="font-bold text-gray-900">OJT Coordinator / Instructor</p>
                <p className="text-[10px] text-gray-500">College of Computer Studies</p>
              </div>
              <div className="text-center">
                <div className="border-t border-gray-400 w-48 mx-auto mb-1" />
                <p className="font-bold text-gray-900">College Dean</p>
                <p className="text-[10px] text-gray-500">Carlos Hilado Memorial State University</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* ATTENDANCE REPORT VIEW (Existing Functionality Preserved) */}
      {/* ========================================================= */}
      {activeTab === 'attendance' && (
        <>
          {/* Filters */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm space-y-3 no-print">
            {renderReportTraineeSearchBar()}

            <div className="flex flex-wrap gap-3">
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-xs font-semibold text-gray-500">AY:</span>
                <select
                  value={selectedAcademicYear}
                  onChange={(e) => setSelectedAcademicYear(e.target.value)}
                  className="text-sm font-semibold text-blue-700 bg-transparent focus:outline-none"
                >
                  <option value="all">All Academic Years</option>
                  {settings.academicYears.map((ay) => (
                    <option key={ay} value={ay}>
                      A.Y. {ay} {ay === settings.activeAcademicYear ? '(Active)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <Calendar size={14} className="text-gray-400" />
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="text-sm text-gray-700 bg-transparent focus:outline-none"
                >
                  {monthOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <Filter size={14} className="text-gray-400" />
                <select
                  value={selectedEmpId}
                  onChange={(e) => setSelectedEmpId(e.target.value)}
                  className="text-sm text-gray-700 bg-transparent focus:outline-none"
                >
                  <option value="all">
                    {reportTraineeSearch.trim()
                      ? `Matching Trainees (${searchedTraineeEmployees.length})`
                      : 'All Trainees'}
                  </option>
                  {dropdownTraineeOptions.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-xs font-semibold text-gray-500">DTR Status:</span>
                <select
                  value={selectedApprovalStatus}
                  onChange={(e) => setSelectedApprovalStatus(e.target.value as any)}
                  className="text-sm font-semibold text-blue-700 bg-transparent focus:outline-none"
                >
                  <option value="all">All Approval Statuses ({filteredRecords.length})</option>
                  <option value="pending">Pending Approval ({pendingApprovalCount})</option>
                  <option value="approved">Approved ({approvedCount})</option>
                  <option value="disapproved">Disapproved ({disapprovedCount})</option>
                </select>
              </div>
            </div>
          </div>

          {/* Stats Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white p-3.5 sm:p-5 rounded-2xl shadow-sm border border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500">Total Hours Rendered</span>
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Clock size={16} />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-gray-800">{totalHours.toFixed(1)}h</div>
              <p className="text-xs text-gray-400 mt-1">This month</p>
            </div>

            <div className="bg-white p-3.5 sm:p-5 rounded-2xl shadow-sm border border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500">Total Present Logs</span>
                <div className="w-8 h-8 rounded-lg bg-green-50 text-green-600 flex items-center justify-center shrink-0">
                  <Users size={16} />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-gray-800">{presentCount}</div>
              <p className="text-xs text-gray-400 mt-1">Attendance check-ins</p>
            </div>

            <div className="bg-white p-3.5 sm:p-5 rounded-2xl shadow-sm border border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500">Late Arrivals</span>
                <div className="w-8 h-8 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                  <Clock size={16} />
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-gray-800">{lateCount}</div>
              <p className="text-xs text-gray-400 mt-1">Check-ins after schedule</p>
            </div>

            <div className="bg-white p-3.5 sm:p-5 rounded-2xl shadow-sm border border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-500">DTR Approval Status</span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle size={16} />
                </div>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="text-base sm:text-xl font-bold text-emerald-700">{approvedCount}</span>
                <span className="text-[11px] sm:text-xs text-gray-400">Approved</span>
                <span className="text-gray-300">/</span>
                <span className="text-base sm:text-xl font-bold text-rose-600">{disapprovedCount}</span>
                <span className="text-[11px] sm:text-xs text-gray-400">Disapproved</span>
              </div>
              <p className="text-xs text-amber-600 font-semibold mt-1">
                {pendingApprovalCount} pending review
              </p>
            </div>
          </div>

          {/* Advanced OJT Cohort Analytics Suite */}
          <AdvancedAnalyticsDashboard
            records={filteredRecords}
            allRecords={timeRecords}
            trainees={activeScopeTrainees}
            selectedMonth={selectedMonth}
            selectedAcademicYear={selectedAcademicYear}
          />

          {/* Trainee Hours Summary Enterprise Data Table */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden font-sans">
            {/* Table Header Toolbar with Search, Filters, Export & Actions */}
            <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
                    <FileSpreadsheet size={16} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-extrabold text-slate-900 text-base">Trainee Rendering Progress</h3>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-blue-100 text-blue-800 border border-blue-200">
                        {filteredEmployeeSummary.length} {filteredEmployeeSummary.length === 1 ? 'Trainee' : 'Trainees'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Accurate real-time tracking of student OJT hours, completion %, and attendance metrics
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Search Box */}
                <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={traineeSearch}
                    onChange={(e) => {
                      setTraineeSearch(e.target.value);
                      setTraineePage(1);
                    }}
                    placeholder="Search name, ID, course, HTE..."
                    className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white shadow-2xs font-medium"
                  />
                  {traineeSearch && (
                    <button
                      type="button"
                      onClick={() => setTraineeSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Sort Dropdown */}
                <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 shadow-2xs">
                  <ArrowUpDown size={13} className="text-slate-500 shrink-0" />
                  <select
                    value={traineeSortBy}
                    onChange={(e) => setTraineeSortBy(e.target.value as any)}
                    className="text-xs bg-transparent text-slate-800 focus:outline-none font-bold cursor-pointer"
                  >
                    <option value="hours">Sort: Total Hours (High-Low)</option>
                    <option value="monthHours">Sort: Month Hours</option>
                    <option value="progress">Sort: Progress % (High-Low)</option>
                    <option value="name">Sort: Name (A-Z)</option>
                    <option value="present">Sort: Present Logs</option>
                    <option value="late">Sort: Late Logs</option>
                  </select>
                </div>

                {/* Per Page Select */}
                <select
                  value={traineePerPage}
                  onChange={(e) => {
                    setTraineePerPage(Number(e.target.value));
                    setTraineePage(1);
                  }}
                  className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold shadow-2xs cursor-pointer"
                >
                  <option value={8}>8 per page</option>
                  <option value={15}>15 per page</option>
                  <option value={25}>25 per page</option>
                  <option value={50}>50 per page</option>
                </select>

                {/* Quick Print Button */}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer no-print"
                  title="Print Summary Report"
                >
                  <Printer size={13} />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {/* Data Table Grid */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[840px]">
                <thead>
                  <tr className="bg-slate-100/90 text-slate-700 text-[11px] font-black uppercase tracking-wider border-b-2 border-slate-200">
                    <th className="py-3 px-3 w-12 text-center border-r border-slate-200/80">#</th>
                    <th
                      className="py-3 px-4 border-r border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors select-none"
                      onClick={() => setTraineeSortBy(traineeSortBy === 'name' ? 'hours' : 'name')}
                      title="Click to sort by Name"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Active Trainee</span>
                        <ArrowUpDown size={12} className={traineeSortBy === 'name' ? 'text-blue-600' : 'text-slate-400'} />
                      </div>
                    </th>
                    <th className="py-3 px-4 border-r border-slate-200/80">HTE</th>
                    <th className="py-3 px-4 border-r border-slate-200/80">Office / Department</th>
                    <th className="py-3 px-4 border-r border-slate-200/80">Position</th>
                    <th
                      className="py-3 px-4 border-r border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors select-none"
                      onClick={() => setTraineeSortBy(traineeSortBy === 'hours' ? 'progress' : 'hours')}
                      title="Click to sort by Hours or Progress"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Hours &amp; Progress</span>
                        <ArrowUpDown size={12} className={traineeSortBy === 'hours' || traineeSortBy === 'progress' ? 'text-blue-600' : 'text-slate-400'} />
                      </div>
                    </th>
                    <th
                      className="py-3 px-4 text-center border-r border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors select-none"
                      onClick={() => setTraineeSortBy(traineeSortBy === 'present' ? 'late' : 'present')}
                      title="Click to sort by Attendance"
                    >
                      <div className="flex items-center justify-center gap-1.5">
                        <span>Attendance Logs</span>
                        <ArrowUpDown size={12} className={traineeSortBy === 'present' || traineeSortBy === 'late' ? 'text-blue-600' : 'text-slate-400'} />
                      </div>
                    </th>
                    <th className="py-3 px-4 border-r border-slate-200/80">Status &amp; Compliance</th>
                    <th className="py-3 px-4 text-center w-24">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs text-slate-800">
                  {paginatedEmployeeSummary.map((summaryItem, idx) => {
                    const { emp, allTotalHours, monthTotalHours, requiredHours, remainingHours, progress, present, late } = summaryItem;
                    const pct = Math.round(progress);
                    const rowNumber = (traineePage - 1) * traineePerPage + idx + 1;

                    return (
                      <tr
                        key={emp.id}
                        onClick={() => setSelectedTraineeModal({ emp, stats: summaryItem })}
                        className="hover:bg-blue-50/70 even:bg-slate-50/40 transition-colors cursor-pointer group"
                        title="Click to view detailed trainee attendance & DTTR"
                      >
                        {/* 0. Row Index */}
                        <td className="py-3.5 px-3 text-center font-bold text-slate-400 border-r border-slate-150">
                          {rowNumber}
                        </td>

                        {/* 1. Trainee Identity Column */}
                        <td className="py-3.5 px-4 border-r border-slate-150">
                          <div className="flex items-center gap-3">
                            <TraineeAvatar
                              photo={emp.photo}
                              name={emp.name}
                              sizeClass="w-10 h-10"
                              roundedClass="rounded-xl"
                              textSizeClass="text-xs"
                            />
                            <div>
                              <p className="font-extrabold text-slate-900 text-xs group-hover:text-blue-700 transition-colors">
                                {emp.name}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                                <span className="font-bold text-slate-700">{emp.employeeId || 'NO-ID'}</span>
                                {emp.email && <span className="text-slate-400 font-sans"> • {emp.email}</span>}
                              </p>
                              {emp.academicYear && (
                                <span className="inline-block mt-1 text-[10px] font-extrabold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                  AY {emp.academicYear}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 2. HTE Column */}
                        <td className="py-3.5 px-4 border-r border-slate-150">
                          <div className="flex items-center gap-1.5 font-bold text-slate-900 text-xs">
                            <Building size={13} className="text-blue-600 shrink-0" />
                            <span className="truncate max-w-[170px]" title={emp.companyName || 'Host Training Establishment'}>
                              {emp.companyName || 'Unassigned HTE'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[170px]">
                            {emp.supervisorName ? `Supv: ${emp.supervisorName}` : 'HTE Partner Workplace'}
                          </p>
                        </td>

                        {/* 3. Office / Department Column */}
                        <td className="py-3.5 px-4 border-r border-slate-150">
                          <p className="font-bold text-slate-800 text-xs truncate max-w-[170px]" title={emp.department || 'College of Computer Studies'}>
                            {emp.department || 'College of Computer Studies'}
                          </p>
                          <p className="text-[11px] text-slate-600 mt-0.5 truncate max-w-[170px]" title={emp.course || 'BS Information Systems'}>
                            {emp.course || 'BS Information Systems'}
                          </p>
                        </td>

                        {/* 4. Position Column */}
                        <td className="py-3.5 px-4 border-r border-slate-150">
                          <div className="flex items-center justify-start">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap shadow-2xs">
                              {emp.position || 'OJT Trainee'}
                            </span>
                          </div>
                        </td>

                        {/* 3. Hours & Progress Column */}
                        <td className="py-3.5 px-4 border-r border-slate-150">
                          <div className="min-w-[150px] max-w-[200px]">
                            <div className="flex justify-between items-baseline mb-1">
                              <span className="font-black text-blue-700 text-sm">
                                {allTotalHours.toFixed(1)}h{' '}
                                <span className="text-[10.5px] font-medium text-slate-500">
                                  ({monthTotalHours.toFixed(1)}h mo.)
                                </span>
                              </span>
                              <span className="font-black text-slate-900 text-xs px-1.5 py-0.2 bg-slate-100 rounded border border-slate-200">
                                {pct}%
                              </span>
                            </div>
                            <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  pct >= 100
                                    ? 'bg-emerald-500'
                                    : pct >= 50
                                    ? 'bg-blue-600'
                                    : pct > 0
                                    ? 'bg-amber-500'
                                    : 'bg-slate-300'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 3 : 0))}%` }}
                              />
                            </div>
                            <p className="text-[10.5px] text-slate-500 mt-1 font-medium">
                              {requiredHours}h required • <span className="font-bold text-slate-700">{remainingHours.toFixed(1)}h left</span>
                            </p>
                          </div>
                        </td>

                        {/* 4. Attendance Metrics Column */}
                        <td className="py-3.5 px-4 text-center border-r border-slate-150">
                          <div className="inline-flex flex-col gap-1 items-center">
                            <div className="inline-flex items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300" title="Present Logs this month">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                                {present} Present
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 text-amber-800 border border-amber-300" title="Late Logs this month">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-600"></span>
                                {late} Late
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-500 font-semibold">
                              All-time: {summaryItem.allPresent} Pres / {summaryItem.allLate} Late
                            </span>
                          </div>
                        </td>

                        {/* 5. Status Badges Column */}
                        <td className="py-3.5 px-4 border-r border-slate-150">
                          <div className="flex flex-col gap-1 items-start">
                            {(() => {
                              const missingDocsCount = REQUIRED_TRAINEE_DOC_KEYS.filter(
                                (k) => !emp.submittedDocuments?.[k]?.dataUrl && !emp.submittedDocuments?.[k]?.name
                              ).length;
                              const isFullyCertified = missingDocsCount === 0 && emp.documentsPassed === true && emp.documentsStatus === 'passed';
                              const isSubmitted = missingDocsCount === 0 && (emp.documentsStatus === 'submitted' || (!isFullyCertified && emp.documentsStatus !== 'pending'));

                              if (isFullyCertified) {
                                return (
                                  <span className="text-[10.5px] font-bold flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 rounded-md">
                                    <FileCheck size={11} className="text-emerald-600" /> Docs: Passed
                                  </span>
                                );
                              }
                              if (isSubmitted) {
                                return (
                                  <span className="text-[10.5px] font-bold flex items-center gap-1 text-blue-800 bg-blue-50 border border-blue-300 px-2.5 py-0.5 rounded-md">
                                    <CheckCircle2 size={11} className="text-blue-600" /> Docs: Submitted
                                  </span>
                                );
                              }
                              return (
                                <span className="text-[10.5px] font-bold flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-300 px-2.5 py-0.5 rounded-md">
                                  <FileText size={11} className="text-amber-600" /> Docs: Pending
                                </span>
                              );
                            })()}
                            {emp.faceRegistered ? (
                              <span className="text-[10.5px] font-bold flex items-center gap-1 text-green-700 bg-green-50 border border-green-300 px-2.5 py-0.5 rounded-md">
                                <Camera size={11} /> Face Enrolled
                              </span>
                            ) : (
                              <span className="text-[10.5px] font-semibold flex items-center gap-1 text-slate-600 bg-slate-100 border border-slate-300 px-2.5 py-0.5 rounded-md">
                                <XCircle size={11} /> Face Pending
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 6. Action Column */}
                        <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setSelectedTraineeModal({ emp, stats: summaryItem })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-blue-700 hover:text-white bg-blue-50 hover:bg-blue-600 border border-blue-200 rounded-xl transition-all cursor-pointer shadow-2xs"
                            title="View Full Trainee Attendance Record & DTTR"
                          >
                            <Eye size={13} />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredEmployeeSummary.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center py-12 text-slate-400">
                        <Users size={36} className="mx-auto mb-2 opacity-30 text-slate-500" />
                        <p className="font-bold text-sm text-slate-700">No trainees found</p>
                        <p className="text-xs text-slate-400 mt-1">Try adjusting your search keyword or filters.</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Data Table Pagination Footer */}
            {filteredEmployeeSummary.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-t border-slate-200 bg-slate-50/80">
                <div className="text-xs text-slate-600 font-semibold">
                  Showing <span className="font-extrabold text-slate-900">{(traineePage - 1) * traineePerPage + 1}</span> to{' '}
                  <span className="font-extrabold text-slate-900">
                    {Math.min(traineePage * traineePerPage, filteredEmployeeSummary.length)}
                  </span>{' '}
                  of <span className="font-extrabold text-slate-900">{filteredEmployeeSummary.length}</span> trainees
                </div>

                {totalTraineePages > 1 && (
                  <div className="flex items-center gap-1.5 self-center sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setTraineePage((p) => Math.max(1, p - 1))}
                      disabled={traineePage === 1}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-all font-bold text-xs cursor-pointer shadow-2xs"
                      title="Previous Page"
                    >
                      <ChevronLeft size={14} className="inline mr-0.5" /> Prev
                    </button>

                    <div className="flex items-center gap-1">
                      {(() => {
                        const pages = getPaginationWindow(traineePage, totalTraineePages, 10);
                        return (
                          <>
                            {pages[0] > 1 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setTraineePage(1)}
                                  className="min-w-[32px] h-8 px-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer border border-slate-300 text-slate-700 hover:bg-white shadow-2xs"
                                >
                                  1
                                </button>
                                {pages[0] > 2 && <span className="px-1 text-slate-400 font-bold">...</span>}
                              </>
                            )}

                            {pages.map((page) => (
                              <button
                                type="button"
                                key={page}
                                onClick={() => setTraineePage(page)}
                                className={`min-w-[32px] h-8 px-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                                  traineePage === page
                                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                                    : 'border border-slate-300 text-slate-700 hover:bg-white shadow-2xs'
                                }`}
                              >
                                {page}
                              </button>
                            ))}

                            {pages[pages.length - 1] < totalTraineePages && (
                              <>
                                {pages[pages.length - 1] < totalTraineePages - 1 && (
                                  <span className="px-1 text-slate-400 font-bold">...</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setTraineePage(totalTraineePages)}
                                  className="min-w-[32px] h-8 px-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer border border-slate-300 text-slate-700 hover:bg-white shadow-2xs"
                                >
                                  {totalTraineePages}
                                </button>
                              </>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    <button
                      type="button"
                      onClick={() => setTraineePage((p) => Math.min(totalTraineePages, p + 1))}
                      disabled={traineePage === totalTraineePages}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-all font-bold text-xs cursor-pointer shadow-2xs"
                      title="Next Page"
                    >
                      Next <ChevronRight size={14} className="inline ml-0.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Detailed Records Table */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden"
          >
            <div className="p-4 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-blue-600" />
                  <h3 className="font-bold text-gray-800">
                    Detailed Records ({displayedDetailedRecords.length})
                  </h3>
                  {pendingApprovalCount > 0 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                      {pendingApprovalCount} pending
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  Individual attendance check-ins with face/geofence verification and DTR approval actions
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Status Filter Pills */}
                <div className="inline-flex p-1 bg-gray-50 border border-gray-200 rounded-xl text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedApprovalStatus('all')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      selectedApprovalStatus === 'all'
                        ? 'bg-white text-gray-800 shadow-xs font-bold'
                        : 'text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    All ({filteredRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedApprovalStatus('pending')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      selectedApprovalStatus === 'pending'
                        ? 'bg-amber-50 text-amber-800 shadow-xs border border-amber-200 font-bold'
                        : 'text-amber-700 hover:text-amber-900'
                    }`}
                  >
                    Pending ({pendingApprovalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedApprovalStatus('approved')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      selectedApprovalStatus === 'approved'
                        ? 'bg-emerald-50 text-emerald-800 shadow-xs border border-emerald-200 font-bold'
                        : 'text-emerald-700 hover:text-emerald-900'
                    }`}
                  >
                    Approved ({approvedCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedApprovalStatus('disapproved')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      selectedApprovalStatus === 'disapproved'
                        ? 'bg-rose-50 text-rose-800 shadow-xs border border-rose-200 font-bold'
                        : 'text-rose-700 hover:text-rose-900'
                    }`}
                  >
                    Disapproved ({disapprovedCount})
                  </button>
                </div>

                {/* Bulk Quick Actions & Demo Generator */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {pendingApprovalCount > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleApproveAllPending}
                        title="Approve all visible pending records"
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer"
                      >
                        <CheckCircle size={12} /> Approve All Pending
                      </button>
                      <button
                        type="button"
                        onClick={handleDisapproveAllPending}
                        title="Disapprove all visible pending records"
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-xl shadow-xs transition-colors cursor-pointer"
                      >
                        <XCircle size={12} /> Disapprove All Pending
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Approval Live Feedback Banner */}
            {approvalNotice && (
              <div className="mx-4 mt-3 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                  <span>{approvalNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setApprovalNotice(null)}
                  className="text-emerald-600 hover:text-emerald-800 p-1 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 border-b border-gray-100 z-10">
                  <tr className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    <th className="px-4 py-2 text-left">Date</th>
                    <th className="px-4 py-2 text-left">Trainee</th>
                    <th className="px-4 py-2 text-center">Time In</th>
                    <th className="px-4 py-2 text-center">Time Out</th>
                    <th className="px-4 py-2 text-center">Hours</th>
                    <th className="px-4 py-2 text-center">Status</th>
                    <th className="px-4 py-2 text-center">Verified</th>
                    <th className="px-4 py-2 text-center">DTR Approval</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedDetailedRecords.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-12 px-4">
                        <div className="flex flex-col items-center justify-center gap-3 max-w-md mx-auto">
                          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                            <Clock size={24} />
                          </div>
                          <div>
                            <p className="font-bold text-gray-800 text-sm">No Attendance Records Found</p>
                            <p className="text-xs text-gray-400 mt-1">
                              {selectedApprovalStatus !== 'all'
                                ? `No records currently marked as "${selectedApprovalStatus}". Try switching approval filter to "All".`
                                : 'No attendance check-ins recorded for the selected month/trainee yet.'}
                            </p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedDetailedRecords.map((record) => {
                      const emp = record.employeeId
                        ? employeeLookupMap.get(record.employeeId) || employeeLookupMap.get(record.employeeId.toLowerCase())
                        : undefined;
                      let displayName = emp?.name;
                      let displayCode = emp?.employeeId;
                      if (!displayName) {
                        if (record.employeeId === 'emp-1') {
                          displayName = 'Juan Dela Cruz';
                          displayCode = 'OJT-2024-001';
                        } else if (record.employeeId === 'emp-2') {
                          displayName = 'Maria Santos';
                          displayCode = 'OJT-2024-002';
                        } else if (record.employeeId === 'emp-3') {
                          displayName = 'Carlo Reyes';
                          displayCode = 'OJT-2024-003';
                        } else if (record.employeeId === 'admin-1') {
                          displayName = 'OJT Instructor';
                          displayCode = 'ADM-2024-001';
                        } else if (record.employeeId === '20231379') {
                          displayName = 'Jhey Ree Ebro';
                          displayCode = '20231379';
                        } else {
                          displayName = record.employeeId || 'Trainee';
                          const empCodeStr = String(record.employeeId || '');
                          displayCode =
                            empCodeStr.startsWith('OJT-') || empCodeStr.startsWith('HTE-')
                              ? empCodeStr
                              : (empCodeStr ? `OJT-${empCodeStr.slice(0, 8)}` : 'OJT-TRAINEE');
                        }
                      }
                      const approvalStatus = record.approvalStatus || 'pending';

                      return (
                        <tr key={record.id} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-2 text-gray-600 text-xs whitespace-nowrap">
                            {new Date(record.date + 'T00:00:00').toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </td>
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-2">
                              <TraineeAvatar
                                photo={emp?.photo}
                                name={displayName}
                                sizeClass="w-7 h-7"
                                roundedClass="rounded-full"
                                textSizeClass="text-[10px]"
                              />
                              <div>
                                <p className="font-bold text-gray-800 text-xs">{displayName}</p>
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 mt-0.5">
                                  {displayCode || 'OJT-TRAINEE'}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-2 text-center text-xs text-gray-600 font-mono">
                            {record.timeIn ? formatTime(record.timeIn) : '—'}
                          </td>
                          <td className="px-4 py-2 text-center text-xs text-gray-600 font-mono">
                            {record.timeOut ? formatTime(record.timeOut) : '—'}
                          </td>
                          <td className="px-4 py-2 text-center text-xs font-semibold text-blue-700">
                            {record.totalHours ? `${record.totalHours.toFixed(1)}h` : '—'}
                          </td>
                          <td className="px-4 py-2 text-center">
                            <span
                              className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                                record.status === 'present'
                                  ? 'bg-green-100 text-green-700'
                                  : record.status === 'late'
                                    ? 'bg-orange-100 text-orange-700'
                                    : record.status === 'overtime'
                                      ? 'bg-blue-100 text-blue-700'
                                      : 'bg-gray-100 text-gray-500'
                              }`}
                            >
                              {record.status}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-center">
                            <div className="flex items-center justify-center gap-1">
                              {record.timeInFaceVerified && (
                                <span title="Face Verified" className="text-purple-500">
                                  👤
                                </span>
                              )}
                              {record.timeInGeofenced && (
                                <span title="Geofenced" className="text-green-500">
                                  📍
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {approvalStatus === 'approved' ? (
                                <div className="inline-flex items-center gap-1">
                                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 shadow-2xs">
                                    <CheckCircle size={12} className="text-emerald-600" /> Approved
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDisapproveWithFeedback(record.id, displayName || 'Trainee')}
                                    title="Change status to Disapproved"
                                    className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-bold text-gray-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-md transition-all cursor-pointer"
                                  >
                                    Disapprove
                                  </button>
                                </div>
                              ) : approvalStatus === 'disapproved' ? (
                                <div className="inline-flex items-center gap-1">
                                  <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200 shadow-2xs">
                                    <XCircle size={12} className="text-rose-600" /> Disapproved
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveWithFeedback(record.id, displayName || 'Trainee')}
                                    title="Change status to Approved"
                                    className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-bold text-gray-400 hover:text-emerald-600 hover:bg-emerald-50 border border-transparent hover:border-emerald-200 rounded-md transition-all cursor-pointer"
                                  >
                                    Approve
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleApproveWithFeedback(record.id, displayName || 'Trainee')}
                                    title="Approve DTR"
                                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold bg-[#16a34a] hover:bg-[#15803d] text-white rounded-full shadow-xs transition-colors cursor-pointer"
                                  >
                                    <CheckCircle size={12} /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDisapproveWithFeedback(record.id, displayName || 'Trainee')}
                                    title="Reject DTR"
                                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold bg-[#dc2626] hover:bg-[#b91c1c] text-white rounded-full shadow-xs transition-colors cursor-pointer"
                                  >
                                    <XCircle size={12} /> Reject
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {displayedDetailedRecords.length > 0 && (
              <div className="px-4 py-3 border-t border-gray-100 bg-gray-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-gray-500 no-print">
                <div className="flex items-center gap-3 flex-wrap">
                  <span>
                    Showing{' '}
                    <strong className="text-gray-800">
                      {(safeDetailedPage - 1) * detailedPerPage + 1}
                    </strong>{' '}
                    to{' '}
                    <strong className="text-gray-800">
                      {Math.min(safeDetailedPage * detailedPerPage, displayedDetailedRecords.length)}
                    </strong>{' '}
                    of <strong className="text-gray-800">{displayedDetailedRecords.length}</strong> records
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>Rows:</span>
                    <select
                      value={detailedPerPage}
                      onChange={(e) => setDetailedPerPage(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value={15}>15</option>
                      <option value={30}>30</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>
                </div>

                {totalDetailedPages > 1 && (
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setDetailedPage((p) => Math.max(1, Math.min(p, totalDetailedPages) - 1))}
                      disabled={safeDetailedPage <= 1}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronLeft size={14} /> Prev
                    </button>
                    {getPaginationWindow(safeDetailedPage, totalDetailedPages, 7).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setDetailedPage(pageNum)}
                        className={`min-w-[30px] h-7 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                          pageNum === safeDetailedPage
                            ? 'bg-blue-700 text-white shadow-2xs'
                            : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setDetailedPage((p) => Math.min(totalDetailedPages, Math.min(p, totalDetailedPages) + 1))}
                      disabled={safeDetailedPage >= totalDetailedPages}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </>
      )}

      {/* ========================================================= */}
      {/* DETAILED EVALUATION SCORECARD MODAL                       */}
      {/* ========================================================= */}
      <AnimatePresence>
        {selectedEvalModal && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
            onClick={(e) => e.target === e.currentTarget && setSelectedEvalModal(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto border border-slate-200"
            >
              {/* Modal Top Control Bar */}
              <div className="p-4 sm:px-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-sm z-20 no-print">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Official Trainee Performance Evaluation Report
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white hover:bg-slate-800 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                    title="Print Official Hard Copy"
                  >
                    <Printer size={14} /> Print Hard Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedEvalModal(null)}
                    className="p-1.5 text-gray-400 hover:text-gray-600 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Printable Document Container */}
              {(() => {
                const evalMetrics = getEvaluationMetrics(selectedEvalModal.eval);
                const gradeKey = evalMetrics.grade || 'Pending';
                const gradeStyle = GRADE_BADGES[gradeKey] || GRADE_BADGES.Pending;
                const gradeLabel = GRADE_LABELS[gradeKey] || 'Official OJT Assessment';
                const trainee = selectedEvalModal.emp;
                const evaluation = selectedEvalModal.eval;

                return (
                  <div className="bg-white">
                    {/* Institutional Header with Logo */}
                    <div className="bg-slate-900 text-white p-6 text-center border-b border-slate-800">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <div className="w-16 h-16 bg-white rounded-full p-1 shadow-lg flex items-center justify-center shrink-0 mb-1">
                          <img
                            src="/chmsu-logo.png"
                            alt="CHMSU Logo"
                            className="w-full h-full object-contain rounded-full"
                          />
                        </div>
                        <div>
                          <h1 className="font-serif text-lg sm:text-xl font-bold tracking-wide uppercase text-slate-100">
                            Carlos Hilado Memorial State University
                          </h1>
                          <p className="text-xs text-slate-300 font-medium tracking-wider uppercase">
                            Office of On-the-Job Training & Student Internship Program
                          </p>
                          <div className="mt-2 inline-block px-4 py-1 bg-blue-600/40 border border-blue-400/30 rounded-full text-xs font-bold tracking-widest text-sky-200 uppercase">
                            Official Trainee Performance Evaluation Report
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-6 sm:p-8 space-y-6">
                      {/* Trainee & Establishment Particulars */}
                      <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 space-y-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-2 flex items-center justify-between">
                          <span>Trainee & Establishment Particulars</span>
                          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                            AY {evaluation?.academicYear || trainee?.academicYear || settings?.activeAcademicYear || '2026-2027'}
                          </span>
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2.5 text-xs">
                          <div>
                            <span className="text-slate-400 font-semibold block">Student Trainee Name:</span>
                            <span className="font-bold text-slate-800 text-sm">{trainee?.name || 'Trainee'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Student ID / Employee ID:</span>
                            <span className="font-mono font-bold text-slate-800">{trainee?.employeeId || 'N/A'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Required OJT Hours:</span>
                            <span className="font-bold text-slate-800">{trainee?.requiredHours || 600} Hours</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">School & Course:</span>
                            <span className="font-medium text-slate-700">
                              {trainee?.schoolName || 'Carlos Hilado Memorial State University'} ({trainee?.course || 'BS Information Systems'})
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Campus & Department:</span>
                            <span className="font-medium text-slate-700">
                              {trainee?.campus || 'Talisay Campus'} • {trainee?.department || 'College of Computer Studies'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">CHMSU OJT Instructor:</span>
                            <span className="font-bold text-blue-900">{settings?.instructorName || currentUser?.name || 'Jhey Ree Ebro'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Host Training Establishment (HTE):</span>
                            <span className="font-bold text-blue-900">{trainee?.companyName || 'Host Training Establishment'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">HTE Training Supervisor:</span>
                            <span className="font-bold text-slate-800">{evaluation?.evaluatorName || trainee?.supervisorName || 'HTE Supervisor'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block">Evaluation Date & Status:</span>
                            <span className="font-medium text-slate-700 flex items-center gap-1.5 mt-0.5">
                              {evaluation?.date || evaluation?.evaluatedAt || 'Official OJT Term'}
                              <span
                                className={`inline-block font-bold px-2 py-0.5 rounded-full text-[10px] uppercase border ${
                                  evalMetrics.isRated
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : 'bg-amber-100 text-amber-800 border-amber-300'
                                }`}
                              >
                                {evalMetrics.isRated ? '✓ Evaluated' : 'Needs Review'}
                              </span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Competency Assessment Breakdown Table */}
                      <div className="space-y-3">
                        <h3 className="font-bold text-slate-800 text-sm border-b border-slate-200 pb-2">
                          Competency Assessment Breakdown
                        </h3>
                        <div className="border border-slate-200 rounded-2xl overflow-hidden text-xs">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                                <th className="p-3">Evaluation Competency Domain</th>
                                <th className="p-3 text-center w-24">Weight</th>
                                <th className="p-3 text-center w-24">Score</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              <tr className="hover:bg-slate-50/50">
                                <td className="p-3 font-medium text-slate-800">Job Performance & Technical Skills</td>
                                <td className="p-3 text-center text-slate-500">25%</td>
                                <td className="p-3 text-center font-bold text-slate-900 font-mono">
                                  {evalMetrics.isRated ? `${evalMetrics.performanceScore}%` : '—'}
                                </td>
                              </tr>
                              <tr className="hover:bg-slate-50/50">
                                <td className="p-3 font-medium text-slate-800">Work Habits, Conduct & Attendance</td>
                                <td className="p-3 text-center text-slate-500">20%</td>
                                <td className="p-3 text-center font-bold text-slate-900 font-mono">
                                  {evalMetrics.isRated ? `${evalMetrics.attendanceScore}%` : '—'}
                                </td>
                              </tr>
                              <tr className="hover:bg-slate-50/50">
                                <td className="p-3 font-medium text-slate-800">Professional Demeanor & Work Attitude</td>
                                <td className="p-3 text-center text-slate-500">20%</td>
                                <td className="p-3 text-center font-bold text-slate-900 font-mono">
                                  {evalMetrics.isRated ? `${evalMetrics.attitudeScore}%` : '—'}
                                </td>
                              </tr>
                              <tr className="hover:bg-slate-50/50">
                                <td className="p-3 font-medium text-slate-800">Interpersonal & Verbal/Written Communication</td>
                                <td className="p-3 text-center text-slate-500">15%</td>
                                <td className="p-3 text-center font-bold text-slate-900 font-mono">
                                  {evalMetrics.isRated ? `${evalMetrics.punctualityScore}%` : '—'}
                                </td>
                              </tr>
                              <tr className="hover:bg-slate-50/50">
                                <td className="p-3 font-medium text-slate-800">Punctuality, Teamwork & Initiative</td>
                                <td className="p-3 text-center text-slate-500">20%</td>
                                <td className="p-3 text-center font-bold text-slate-900 font-mono">
                                  {evalMetrics.isRated ? `${evalMetrics.communicationScore}%` : '—'}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Overall Final Rating Card */}
                      <div className={`rounded-2xl p-5 border-2 ${gradeStyle.bg} ${gradeStyle.border} flex items-center justify-between`}>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Overall Final Rating</p>
                          <p className="text-4xl font-extrabold text-slate-900 mt-1">
                            {evalMetrics.isRated ? `${evalMetrics.scorePercent}%` : 'Pending'}
                          </p>
                          {evalMetrics.isRated && evalMetrics.rating5 > 0 && (
                            <p className="text-xs font-bold text-emerald-800 mt-1">
                              Equivalent Grade Point: {evalMetrics.rating5.toFixed(2)} / 5.00
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className={`text-2xl font-black ${gradeStyle.text}`}>{evalMetrics.grade}</p>
                          <p className="text-xs font-semibold text-slate-600 mt-0.5">{gradeLabel}</p>
                        </div>
                      </div>

                      {/* Written Assessment Remarks */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 space-y-1.5">
                          <h4 className="font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                            <ThumbsUp size={13} className="text-emerald-600" />
                            Key Strengths & Notable Commendations
                          </h4>
                          <p className="text-slate-700 leading-relaxed italic">
                            {evaluation?.strengths || 'Demonstrates strong commitment, dependability, and professional performance.'}
                          </p>
                        </div>

                        <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/50 space-y-1.5">
                          <h4 className="font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                            <Star size={13} className="text-blue-600" />
                            Areas for Continuous Development
                          </h4>
                          <p className="text-slate-700 leading-relaxed italic">
                            {evaluation?.areasForImprovement || 'Continue developing technical mastery and industry skills.'}
                          </p>
                        </div>
                      </div>

                      {/* Final Recommendation */}
                      <div className="border border-slate-200 rounded-2xl p-4 bg-blue-50/40 text-xs">
                        <span className="font-bold text-slate-700 uppercase tracking-wider block mb-1">
                          Final Recommendation from HTE Placement:
                        </span>
                        <p className="font-semibold text-blue-900 text-sm">
                          {evaluation?.recommendations || evaluation?.commentsSuggestions || 'Recommended for successful OJT completion and academic credit.'}
                        </p>
                      </div>

                      {/* Official University Signatures */}
                      <div className="pt-6 border-t-2 border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-8 text-center text-xs">
                        {/* 1. Trainee */}
                        <div className="flex flex-col justify-end">
                          <div className="h-12 border-b border-slate-400 mb-1 flex items-end justify-center pb-1">
                            <span className="font-bold text-slate-800 text-sm uppercase">{trainee?.name}</span>
                          </div>
                          <p className="font-semibold text-slate-600">Student Trainee</p>
                          <p className="text-slate-400 text-[10px]">Signature over Printed Name & Date</p>
                        </div>

                        {/* 2. HTE Supervisor */}
                        <div className="flex flex-col justify-end">
                          <div className="h-12 border-b border-slate-400 mb-1 flex items-end justify-center pb-1">
                            <span className="font-bold text-slate-800 text-sm uppercase">
                              {evaluation?.evaluatorName || trainee?.supervisorName || 'HTE Supervisor'}
                            </span>
                          </div>
                          <p className="font-semibold text-slate-600">HTE Training Supervisor</p>
                          <p className="text-slate-400 text-[10px]">{trainee?.companyName || 'Host Training Establishment'}</p>
                          <p className="text-slate-400 text-[10px]">Signature over Printed Name & Date</p>
                        </div>

                        {/* 3. CHMSU OJT Instructor */}
                        <div className="flex flex-col justify-end">
                          <div className="h-12 border-b border-slate-400 mb-1 flex items-end justify-center pb-1">
                            <span className="font-bold text-slate-800 text-sm uppercase">
                              {settings?.instructorName || currentUser?.name || 'Jhey Ree Ebro'}
                            </span>
                          </div>
                          <p className="font-semibold text-slate-600">CHMSU OJT Coordinator / Instructor</p>
                          <p className="text-slate-400 text-[10px]">Signature over Printed Name & Date</p>
                          <p className="text-slate-400 text-[10px]">Office of Student Internship Program</p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Modal Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
                >
                  <Printer size={14} /> Print Hard Copy
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedEvalModal(null)}
                  className="px-4 py-2 bg-gray-200 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-300 transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* ========================================================= */}
        {/* FULL OFFICIAL CHMSU 2-PAGE EVALUATION SHEET MODAL        */}
        {/* ========================================================= */}
        {officialSheetModal && (
          <div
            className="fixed inset-0 z-[70] bg-slate-900/70 backdrop-blur-sm overflow-y-auto p-3 sm:p-6 flex justify-center items-start"
            onClick={(e) => e.target === e.currentTarget && setOfficialSheetModal(null)}
          >
            <div className="bg-slate-50 rounded-3xl shadow-2xl w-full max-w-5xl my-4 sm:my-6 p-3 sm:p-6 relative border border-slate-200">
              <CHMSUEvaluationSheet
                trainee={officialSheetModal.emp}
                companyName={officialSheetModal.emp.companyName || 'N/A'}
                supervisorName={officialSheetModal.eval?.evaluatorName || officialSheetModal.emp.supervisorName || 'HTE Supervisor'}
                instructorName="OJT Instructor / Coordinator"
                evaluationDate={officialSheetModal.eval?.date || officialSheetModal.eval?.evaluatedAt}
                ratings={officialSheetModal.eval?.ratings || {}}
                ratingComments={officialSheetModal.eval?.ratingComments || {}}
                commentsSuggestions={officialSheetModal.eval?.commentsSuggestions || officialSheetModal.eval?.recommendations || ''}
                overallRating={getEvaluationMetrics(officialSheetModal.eval).rating5}
                grade={getEvaluationMetrics(officialSheetModal.eval).grade as any}
                questionnaire={officialSheetModal.eval?.questionnaire}
                isReadOnly={true}
                status={officialSheetModal.eval?.status || 'final'}
                role="instructor"
                initialPageTab="both"
                onClose={() => setOfficialSheetModal(null)}
              />
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TRAINEE ATTENDANCE & DTTR DETAILS MODAL                   */}
        {/* ========================================================= */}
        {selectedTraineeModal && (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
            onClick={(e) => e.target === e.currentTarget && setSelectedTraineeModal(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            >
              {/* Modal Header */}
              <div className="p-5 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
                <div className="flex items-center gap-3">
                  <TraineeAvatar
                    photo={selectedTraineeModal.emp.photo}
                    name={selectedTraineeModal.emp.name}
                    sizeClass="w-10 h-10"
                    roundedClass="rounded-xl"
                    textSizeClass="text-sm"
                  />
                  <div>
                    <h3 className="font-bold text-gray-900 text-sm">{selectedTraineeModal.emp.name}</h3>
                    <p className="text-xs text-gray-400 font-mono">
                      {selectedTraineeModal.emp.employeeId} • {selectedTraineeModal.emp.email || 'No email'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setSelectedEmpId(selectedTraineeModal.emp.id);
                      setActiveTab('monthly_dttr');
                      setSelectedTraineeModal(null);
                    }}
                    className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <FileText size={13} /> View Full DTTR
                  </button>
                  <button
                    onClick={() => setSelectedTraineeModal(null)}
                    className="p-2 text-gray-400 hover:text-gray-600 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5">
                {/* Placement & Academic Card */}
                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-100">
                  <div>
                    <span className="text-gray-400 font-medium">Department / College:</span>
                    <p className="font-bold text-gray-800">{selectedTraineeModal.emp.department || 'College of Computer Studies'}</p>
                  </div>
                  <div>
                    <span className="text-gray-400 font-medium">Degree Program / Course:</span>
                    <p className="font-bold text-gray-800">{selectedTraineeModal.emp.course || 'BS Information Systems'}</p>
                  </div>
                  <div className="col-span-2 pt-1 border-t border-slate-200/60 flex items-center justify-between">
                    <div>
                      <span className="text-gray-400 font-medium">Host Establishment (HTE):</span>
                      <p className="font-bold text-blue-700">{selectedTraineeModal.emp.companyName || 'Host Training Establishment'}</p>
                    </div>
                    {selectedTraineeModal.emp.academicYear && (
                      <span className="text-[10px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                        A.Y. {selectedTraineeModal.emp.academicYear}
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress & Hours Metric Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 bg-blue-50/60 border border-blue-100 rounded-xl text-center">
                    <p className="text-[10px] uppercase font-bold text-blue-600">Total Rendered</p>
                    <p className="text-lg font-black text-blue-900 mt-0.5">{selectedTraineeModal.stats.allTotalHours.toFixed(1)}h</p>
                  </div>
                  <div className="p-3 bg-emerald-50/60 border border-emerald-100 rounded-xl text-center">
                    <p className="text-[10px] uppercase font-bold text-emerald-600">This Month</p>
                    <p className="text-lg font-black text-emerald-900 mt-0.5">{selectedTraineeModal.stats.monthTotalHours.toFixed(1)}h</p>
                  </div>
                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-center">
                    <p className="text-[10px] uppercase font-bold text-gray-500">Required Hours</p>
                    <p className="text-lg font-black text-gray-800 mt-0.5">{selectedTraineeModal.stats.requiredHours}h</p>
                  </div>
                  <div className="p-3 bg-purple-50/60 border border-purple-100 rounded-xl text-center">
                    <p className="text-[10px] uppercase font-bold text-purple-600">Completion %</p>
                    <p className="text-lg font-black text-purple-900 mt-0.5">{Math.round(selectedTraineeModal.stats.progress)}%</p>
                  </div>
                </div>

                {/* Completion Progress Bar */}
                <div className="p-4 bg-white border border-gray-100 rounded-2xl shadow-xs">
                  <div className="flex justify-between items-center text-xs font-semibold mb-1.5">
                    <span className="text-gray-700">OJT Completion Progress</span>
                    <span className="text-blue-700 font-bold">{Math.round(selectedTraineeModal.stats.progress)}% Completed</span>
                  </div>
                  <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-blue-600 to-indigo-600 rounded-full transition-all"
                      style={{ width: `${Math.min(100, Math.max(selectedTraineeModal.stats.progress, 2))}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-gray-400 mt-1">
                    <span>{selectedTraineeModal.stats.allTotalHours.toFixed(1)} hours completed</span>
                    <span>{selectedTraineeModal.stats.remainingHours.toFixed(1)} hours remaining</span>
                  </div>
                </div>

                {/* Attendance Summary */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wider">Attendance Logs Breakdown</h4>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-2.5 bg-green-50 border border-green-200 rounded-xl text-center">
                      <span className="text-xs font-bold text-green-800">{selectedTraineeModal.stats.allPresent} Present</span>
                    </div>
                    <div className="p-2.5 bg-orange-50 border border-orange-200 rounded-xl text-center">
                      <span className="text-xs font-bold text-orange-800">{selectedTraineeModal.stats.allLate} Late</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-center">
                      <span className="text-xs font-bold text-slate-700">{selectedTraineeModal.stats.allRecords.length} Total Logs</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmpId(selectedTraineeModal.emp.id);
                    setActiveTab('monthly_dttr');
                    setSelectedTraineeModal(null);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <FileText size={14} /> Open Trainee Monthly DTTR
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTraineeModal(null)}
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
