import { Star, Users, X, Save, ChevronLeft, ChevronRight, Award, Clock, Check, Edit2, Trash2, AlertCircle, Printer, FileText, Building, GraduationCap, Calendar, CheckCircle2, Download, RefreshCw, Search, Filter } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import React, { useState, useMemo, useEffect } from 'react';
import { toast } from 'sonner';

import { useApp } from '../../store/AppContext';
import { CHMSU_EVALUATION_CATEGORIES, Employee, Evaluation, EvaluationQuestionnaire, isQuestionnaireAnswered } from '../../types';
import { CHMSUEvaluationSheet } from '../../components/CHMSUEvaluationSheet';
import { getPhotoUrl } from '../../services/config';
import { formatHoursAndMinutes } from './AdminEmployees';
import { isInvalidHteCompany } from '../../utils/hteLocation';
import { getPaginationWindow } from '../../utils/pagination';

const GRADE_CONFIG: Record<Evaluation['grade'], { color: string; bg: string; border: string; min: number; label: string }> = {
  Excellent: { color: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', min: 90, label: 'Excellent / Outstanding (90-100%)' },
  'Very Good': { color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200', min: 80, label: 'Very Good / Above Average (80-89%)' },
  Good: { color: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200', min: 70, label: 'Good / Average (70-79%)' },
  Satisfactory: { color: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200', min: 60, label: 'Satisfactory / Fair (60-69%)' },
  'Needs Improvement': { color: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200', min: 0, label: 'Needs Improvement / Poor (<60%)' },
};

function getGrade(score: number): Evaluation['grade'] {
  if (score >= 90) return 'Excellent';
  if (score >= 80) return 'Very Good';
  if (score >= 70) return 'Good';
  if (score >= 60) return 'Satisfactory';
  return 'Needs Improvement';
}

function getDefaultRatings(): Record<string, number> {
  const ratings: Record<string, number> = {};
  CHMSU_EVALUATION_CATEGORIES.forEach((cat) => {
    cat.items.forEach((item) => {
      ratings[item.id] = 4;
    });
  });
  return ratings;
}

export function AdminEvaluations() {
  const {
    employees,
    hostSupervisors,
    timeRecords,
    evaluations,
    addEvaluation,
    updateEvaluation,
    deleteEvaluation,
    getEmployeeRequiredDocuments,
    getEmployeeRequirementSummary,
    settings,
    currentUser,
    refreshData,
  } = useApp();
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>(settings?.activeAcademicYear || 'all');
  const [selectedHte, setSelectedHte] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [ratings, setRatings] = useState<Record<string, number>>(getDefaultRatings);
  const [ratingComments, setRatingComments] = useState<Record<string, string>>({
    workHabits: '',
    workSkills: '',
    socialSkills: '',
  });
  const [commentsSuggestions, setCommentsSuggestions] = useState<string>('');
  const [questionnaire, setQuestionnaire] = useState<EvaluationQuestionnaire>({});
  const [formStatus, setFormStatus] = useState<Evaluation['status']>('draft');
  const [editEvalId, setEditEvalId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'form' | 'view'>('list');
  const [isSyncing, setIsSyncing] = useState(false);
  const [evalPage, setEvalPage] = useState(1);
  const [evalPerPage, setEvalPerPage] = useState(10);

  // Sync on mount and periodically while visible
  useEffect(() => {
    refreshData({ force: true }).catch(() => {});
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshData().catch(() => {});
      }
    }, 120000);
    return () => clearInterval(interval);
  }, [refreshData]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await refreshData({ force: true });
      toast.success('✓ Evaluations synchronized with cloud!');
    } catch {
      toast.error('Sync failed. Please check internet connection.');
    } finally {
      setIsSyncing(false);
    }
  };

  const evaluationLookupMap = useMemo(() => {
    const map = new Map<string, Evaluation>();
    evaluations.forEach((e) => {
      if (e.employeeId && !map.has(e.employeeId)) {
        map.set(e.employeeId, e);
      }
    });
    return map;
  }, [evaluations]);

  const getEmployeeEvaluation = (emp: Employee) => {
    return (
      evaluationLookupMap.get(emp.id) ||
      (emp.employeeId ? evaluationLookupMap.get(emp.employeeId) : undefined)
    );
  };

  const instructorName = useMemo(() => {
    if (selectedEmp?.instructorId) {
      const linked = employees.find((e) => e.id === selectedEmp.instructorId || e.employeeId === selectedEmp.instructorId);
      if (linked?.name) return linked.name;
    }
    if (currentUser?.name && (currentUser.role === 'admin' || (currentUser as any).position === 'OJT Instructor')) {
      return currentUser.name;
    }
    const anyInst = employees.find((e) => e.position === 'OJT Instructor' || (e.position && e.position.toLowerCase().includes('instructor')));
    if (anyInst?.name) return anyInst.name;
    return 'OJT INSTRUCTOR';
  }, [selectedEmp, employees, currentUser]);

  const baseActiveEmployees = useMemo(() => {
    const defaultAY = settings?.academicYears?.[0] || '2025-2026';
    const activeAY = settings?.activeAcademicYear || '2026-2027';
    return employees.filter((e) => {
      if (!e.active) return false;
      const normalized = (e.position || '').toLowerCase();
      if (normalized.includes('instructor') || normalized.includes('hte') || normalized.includes('host training')) return false;
      if (selectedAcademicYear === 'all') return true;
      const empAY = e.academicYear || activeAY || defaultAY;
      return empAY === selectedAcademicYear;
    });
  }, [employees, selectedAcademicYear, settings?.academicYears, settings?.activeAcademicYear]);

  // Derived list of unique HTE companies and trainees count
  const hteOptions = useMemo(() => {
    const counts = new Map<string, number>();

    baseActiveEmployees.forEach((emp) => {
      const rawComp = (emp.companyName || '').trim();
      if (!rawComp || isInvalidHteCompany(rawComp)) {
        counts.set('Unassigned', (counts.get('Unassigned') || 0) + 1);
      } else {
        counts.set(rawComp, (counts.get(rawComp) || 0) + 1);
      }
    });

    (hostSupervisors || []).forEach((h) => {
      const name = (h.companyName || '').trim();
      if (name && !counts.has(name)) {
        counts.set(name, 0);
      }
    });

    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if (a.name === 'Unassigned') return 1;
        if (b.name === 'Unassigned') return -1;
        return a.name.localeCompare(b.name);
      });
  }, [baseActiveEmployees, hostSupervisors]);

  const matchesHteFilter = (emp: Employee, targetHte: string) => {
    if (targetHte === 'all') return true;
    const rawComp = (emp.companyName || '').trim();
    const isInvalid = !rawComp || isInvalidHteCompany(rawComp);
    if (targetHte === 'Unassigned') {
      return isInvalid;
    }
    if (isInvalid) {
      return false;
    }
    const empComp = rawComp.toLowerCase();
    const target = targetHte.toLowerCase();
    return empComp.includes(target) || target.includes(empComp);
  };

  const filteredEmployees = useMemo(() => {
    return baseActiveEmployees.filter((emp) => {
      if (!matchesHteFilter(emp, selectedHte)) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        (emp.name || '').toLowerCase().includes(q) ||
        (emp.employeeId || '').toLowerCase().includes(q) ||
        (emp.companyName || '').toLowerCase().includes(q) ||
        (emp.department || '').toLowerCase().includes(q)
      );
    });
  }, [baseActiveEmployees, selectedHte, searchQuery]);

  useEffect(() => {
    setEvalPage(1);
  }, [selectedAcademicYear, selectedHte, searchQuery, evalPerPage]);

  const totalEvalPages = Math.max(1, Math.ceil(filteredEmployees.length / evalPerPage));
  const safeEvalPage = Math.min(evalPage, totalEvalPages);
  const paginatedEmployees = useMemo(() => {
    const start = (safeEvalPage - 1) * evalPerPage;
    return filteredEmployees.slice(start, start + evalPerPage);
  }, [filteredEmployees, safeEvalPage, evalPerPage]);

  const categoryStats = useMemo(() => {
    const stats: Record<string, number> = { workHabits: 4, workSkills: 4, socialSkills: 4 };
    CHMSU_EVALUATION_CATEGORIES.forEach((cat) => {
      const valid = cat.items
        .map((item) => ratings[item.id] ?? 4)
        .filter((score) => score > 0);
      const avg = valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : 4;
      stats[cat.id] = Number(avg.toFixed(2));
    });
    return stats;
  }, [ratings]);

  const overallRating = useMemo(() => {
    const allItems = CHMSU_EVALUATION_CATEGORIES.flatMap((c) => c.items);
    const valid = allItems
      .map((item) => ratings[item.id] ?? 4)
      .filter((score) => score > 0);
    const avg = valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : 4;
    return Number(avg.toFixed(2));
  }, [ratings]);

  const grade = useMemo<Evaluation['grade']>(() => {
    if (overallRating >= 4.5) return 'Excellent';
    if (overallRating >= 3.5) return 'Very Good';
    if (overallRating >= 2.5) return 'Good';
    if (overallRating >= 1.5) return 'Satisfactory';
    return 'Needs Improvement';
  }, [overallRating]);

  const openNewEval = (emp: Employee) => {
    const existing = getEmployeeEvaluation(emp);
    setSelectedEmp(emp);
    if (existing) {
      setViewMode('view');
      return;
    } else {
      const recs = timeRecords.filter((r) => r.employeeId === emp.id);
      const lateCount = recs.filter((r) => r.status === 'late').length;
      const initialRatings = getDefaultRatings();
      if (recs.length > 0 && lateCount === 0) {
        initialRatings['wh_1'] = 5;
        initialRatings['wh_2'] = 5;
      } else if (lateCount > 2) {
        initialRatings['wh_1'] = 3;
      }
      setEditEvalId(null);
      setRatings(initialRatings);
      setRatingComments({ workHabits: '', workSkills: '', socialSkills: '' });
      setCommentsSuggestions('');
      setQuestionnaire({
        companyAddress: emp.department || '',
        contactPerson: emp.supervisorName || 'OJT Supervisor',
        trainingDateFrom: '',
        trainingDateTo: '',
        dateOfEvaluation: new Date().toISOString().split('T')[0],
        dateOfLastEvaluation: '',
        employabilityStatus: 'OJT Trainee',
        employedCompanyName: '',
        allowanceSalary: '',
        telephoneNo: emp.phone || '',
        department: emp.department || 'IT Department',
        position: 'ON - THE - JOB TRAINEE',
        otherDeptAssigned: 'None',
      });
      setFormStatus('draft');
    }
    setViewMode('form');
  };

  const viewEval = (emp: Employee) => {
    const existing = getEmployeeEvaluation(emp);
    setSelectedEmp(emp);
    if (existing) {
      setRatings(existing.ratings || getDefaultRatings());
      setRatingComments(
        existing.ratingComments || {
          workHabits: existing.strengths || '',
          workSkills: '',
          socialSkills: existing.areasForImprovement || '',
        }
      );
      setCommentsSuggestions(existing.commentsSuggestions || existing.recommendations || '');
      setQuestionnaire(existing.questionnaire || {});
    } else {
      setRatings(getDefaultRatings());
      setRatingComments({ workHabits: '', workSkills: '', socialSkills: '' });
      setCommentsSuggestions('');
      setQuestionnaire({
        companyAddress: emp.department || '',
        contactPerson: emp.supervisorName || 'OJT Supervisor',
        trainingDateFrom: '',
        trainingDateTo: '',
        dateOfEvaluation: new Date().toISOString().split('T')[0],
        dateOfLastEvaluation: '',
        employabilityStatus: 'OJT Trainee',
        employedCompanyName: '',
        allowanceSalary: '',
        telephoneNo: emp.phone || '',
        department: emp.department || 'IT Department',
        position: 'ON - THE - JOB TRAINEE',
        otherDeptAssigned: 'None',
      });
    }
    setViewMode('view');
  };

  const handleSave = (status: Evaluation['status']) => {
    if (!selectedEmp) return;
    if (status === 'final') {
      const summary = getEmployeeRequirementSummary(selectedEmp.id);
      if (summary.missing > 0 || summary.incomplete > 0) {
        toast.error(`Upload all required documents before finalizing. ${summary.missing} missing, ${summary.incomplete} incomplete.`);
        return;
      }
    }

    const overallPercent = Math.round((overallRating / 5) * 100);
    const attendanceScore = Math.round((categoryStats.workHabits / 5) * 100);
    const performanceScore = Math.round((categoryStats.workSkills / 5) * 100);
    const attitudeScore = Math.round((categoryStats.workHabits / 5) * 100);
    const punctualityScore = ratings['wh_1'] ? Math.round((ratings['wh_1'] / 5) * 100) : attendanceScore;
    const communicationScore = Math.round((categoryStats.socialSkills / 5) * 100);

    const compiledStrengths =
      ratingComments.workSkills ||
      ratingComments.workHabits ||
      'Demonstrates strong technical competence and dedication.';

    const compiledImprovement =
      ratingComments.socialSkills ||
      'Continue broadening industry capabilities and professional communication.';

    const data: Omit<Evaluation, 'id'> = {
      employeeId: selectedEmp.id,
      evaluatedBy: instructorName,
      evaluatorName: instructorName,
      evaluatorPosition: 'CHMSU OJT Instructor',
      date: new Date().toISOString().split('T')[0],
      ratings,
      categoryScores: {
        workHabits: categoryStats.workHabits,
        workSkills: categoryStats.workSkills,
        socialSkills: categoryStats.socialSkills,
      },
      ratingComments,
      overallRating,
      commentsSuggestions,
      questionnaire,
      totalScore: overallPercent,
      attendanceScore,
      performanceScore,
      attitudeScore,
      punctualityScore,
      communicationScore,
      overallScore: overallPercent,
      grade,
      strengths: compiledStrengths,
      areasForImprovement: compiledImprovement,
      recommendations:
        commentsSuggestions ||
        (overallRating >= 3.5 ? 'Endorsed for completion of OJT program.' : 'Requires performance improvement.'),
      evaluatedAt: new Date().toISOString(),
      status,
      academicYear: selectedEmp.academicYear || settings?.activeAcademicYear || '2026-2027',
    };

    if (editEvalId) {
      updateEvaluation(editEvalId, data);
      toast.success(`Evaluation ${status === 'final' ? 'finalized' : 'saved as draft'}!`);
    } else {
      addEvaluation(data);
      toast.success(`Evaluation ${status === 'final' ? 'finalized' : 'saved as draft'}!`);
    }
    setViewMode('list');
  };

  const handleDelete = (evalId: string) => {
    if (confirm('Delete this evaluation?')) {
      deleteEvaluation(evalId);
      toast.success('Evaluation deleted.');
    }
  };

  const handleMarkDoneViewed = (evalId: string) => {
    const existing = evaluations.find((e) => e.id === evalId);
    if (!existing) return;
    const updated: Partial<Evaluation> = {
      status: 'reviewed_by_instructor',
      instructorViewedAt: new Date().toISOString(),
      instructorViewedBy: instructorName,
    };
    updateEvaluation(evalId, updated);
    toast.success('✓ Evaluation marked as Done Viewed! Automatically synchronized to HTE and Trainee.');
  };

  const handlePassToHte = (evalId?: string, emp?: Employee) => {
    const targetEmp = emp || selectedEmp;
    let targetEval = evalId ? evaluations.find((e) => e.id === evalId) : (targetEmp ? getEmployeeEvaluation(targetEmp) : undefined);

    if (targetEval) {
      updateEvaluation(targetEval.id, {
        status: 'passed_to_hte',
      });
      toast.success('✓ Trainee questionnaire forwarded to HTE Supervisor for rating!');
    } else if (targetEmp) {
      const draftData: Omit<Evaluation, 'id'> = {
        employeeId: targetEmp.id,
        evaluatedBy: targetEmp.supervisorName || 'HTE Supervisor',
        evaluatorName: targetEmp.supervisorName || 'HTE Supervisor',
        evaluatorPosition: 'HTE Supervisor',
        date: new Date().toISOString().split('T')[0],
        attendanceScore: 85,
        performanceScore: 85,
        attitudeScore: 85,
        punctualityScore: 85,
        communicationScore: 85,
        overallScore: 85,
        grade: 'Very Good',
        strengths: 'Endorsed by instructor for HTE performance evaluation.',
        areasForImprovement: 'Continuous technical enhancement.',
        recommendations: 'Forwarded to HTE supervisor for formal rating.',
        evaluatedAt: new Date().toISOString(),
        status: 'passed_to_hte',
        questionnaire: {
          companyAddress: targetEmp.department || '',
          contactPerson: targetEmp.supervisorName || 'OJT Supervisor',
          dateOfEvaluation: new Date().toISOString().split('T')[0],
          employabilityStatus: 'OJT Trainee',
          telephoneNo: targetEmp.phone || '',
          department: targetEmp.department || 'IT Department',
          position: 'ON - THE - JOB TRAINEE',
        },
      };
      addEvaluation(draftData);
      toast.success('✓ Evaluation record created & forwarded to HTE Supervisor for rating!');
    }
  };

  const empStatsMap = useMemo(() => {
    const byId = new Map<string, typeof timeRecords>();
    const byName = new Map<string, typeof timeRecords>();

    const pushRec = (map: Map<string, typeof timeRecords>, key: string | undefined, rec: (typeof timeRecords)[number]) => {
      if (!key) return;
      const list = map.get(key);
      if (list) list.push(rec);
      else map.set(key, [rec]);
    };

    timeRecords.forEach((r) => {
      if (r.employeeId) {
        pushRec(byId, r.employeeId, r);
        const lower = r.employeeId.toLowerCase();
        if (lower !== r.employeeId) pushRec(byId, lower, r);
      }
      const empName = (r as any).employeeName;
      if (empName) pushRec(byName, empName, r);
    });

    const statsMap = new Map<string, { totalHours: number; present: number; late: number; totalDays: number }>();
    employees.forEach((targetEmp) => {
      const matched = new Set<(typeof timeRecords)[number]>();
      const candidateKeys = [
        targetEmp.id,
        targetEmp.id?.toLowerCase(),
        targetEmp.employeeId,
        targetEmp.employeeId?.toLowerCase(),
        targetEmp.email?.toLowerCase(),
      ].filter(Boolean) as string[];

      candidateKeys.forEach((k) => {
        byId.get(k)?.forEach((rec) => matched.add(rec));
      });
      if (targetEmp.name) {
        byName.get(targetEmp.name)?.forEach((rec) => matched.add(rec));
      }

      let hoursSum = 0;
      let present = 0;
      let late = 0;
      matched.forEach((r) => {
        hoursSum += Number(r.totalHours) || 0;
        if (r.status === 'present' || r.status === 'overtime') present++;
        else if (r.status === 'late') late++;
      });

      const stats = {
        totalHours: Math.round(hoursSum * 10) / 10,
        present,
        late,
        totalDays: matched.size,
      };
      if (targetEmp.id) statsMap.set(targetEmp.id, stats);
      if (targetEmp.employeeId && !statsMap.has(targetEmp.employeeId)) {
        statsMap.set(targetEmp.employeeId, stats);
      }
    });

    return statsMap;
  }, [employees, timeRecords]);

  const getEmpStats = (empId: string) => {
    return empStatsMap.get(empId) || { totalHours: 0, present: 0, late: 0, totalDays: 0 };
  };

  // ── Evaluation Form Screen (Create / Edit) ───────────────────────────
  if (viewMode === 'form' && selectedEmp) {
    return (
      <CHMSUEvaluationSheet
        trainee={selectedEmp}
        companyName={selectedEmp.companyName || 'Host Training Establishment'}
        supervisorName={selectedEmp.supervisorName || 'OJT Supervisor'}
        instructorName={instructorName}
        evaluationDate={editEvalId ? evaluations.find((e) => e.id === editEvalId)?.evaluatedAt : undefined}
        ratings={ratings}
        ratingComments={ratingComments}
        commentsSuggestions={commentsSuggestions}
        overallRating={overallRating}
        grade={grade}
        questionnaire={questionnaire}
        isReadOnly={false}
        status={formStatus}
        role="instructor"
        onRatingChange={(id, score) => setRatings((prev) => ({ ...prev, [id]: score }))}
        onRatingCommentChange={(catId, comment) =>
          setRatingComments((prev) => ({ ...prev, [catId]: comment }))
        }
        onCommentsSuggestionsChange={setCommentsSuggestions}
        onQuestionnaireChange={setQuestionnaire}
        onSaveDraft={() => handleSave('draft')}
        onSubmitFinal={() => handleSave('final')}
        onPassToHte={() => handlePassToHte(editEvalId || undefined, selectedEmp || undefined)}
        onClose={() => setViewMode('list')}
      />
    );
  }

  // ── Evaluation Form Screen (View / Printable Sheet) ─────────────────
  if (viewMode === 'view' && selectedEmp) {
    const ev = selectedEmp ? getEmployeeEvaluation(selectedEmp) : undefined;
    const viewRatings = ev?.ratings || ratings;
    const viewComments = ev?.ratingComments || ratingComments;
    const viewSuggestions = ev?.commentsSuggestions || ev?.recommendations || commentsSuggestions;
    const viewOverall = ev?.overallRating || (ev?.overallScore ? ev.overallScore / 20 : overallRating);
    const viewGrade = ev?.grade || grade;
    const viewQuestionnaire = ev?.questionnaire || questionnaire;

    return (
      <CHMSUEvaluationSheet
        trainee={selectedEmp}
        companyName={selectedEmp.companyName || 'Host Training Establishment'}
        supervisorName={
          ev?.evaluatorName ||
          ev?.evaluatedBy ||
          ((selectedEmp.companyName || '').toLowerCase().includes('printing') ? 'Jhey Ree' : 'Jhey Ree C Ebro')
        }
        instructorName={instructorName}
        evaluationDate={ev?.evaluatedAt}
        ratings={viewRatings}
        ratingComments={viewComments}
        commentsSuggestions={viewSuggestions}
        overallRating={viewOverall}
        grade={viewGrade}
        questionnaire={viewQuestionnaire}
        isReadOnly={true}
        status={ev?.status || 'draft'}
        role="instructor"
        onPassToHte={() => handlePassToHte(ev?.id, selectedEmp || undefined)}
        onMarkDoneViewed={ev?.id ? () => handleMarkDoneViewed(ev.id) : undefined}
        onClose={() => setViewMode('list')}
      />
    );
  }

  // ── List View (Trainees Roster) ──────────────────────────────────────────
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-800">OJT Trainee Performance Evaluations</h2>
          <p className="text-sm text-gray-500">
            {filteredEmployees.length} of {baseActiveEmployees.length} Trainees displayed • Official evaluation management &amp; performance reports
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Academic Year Filter */}
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-1.5 shadow-sm">
            <span className="text-xs font-semibold text-gray-500">AY:</span>
            <select
              value={selectedAcademicYear}
              onChange={(e) => setSelectedAcademicYear(e.target.value)}
              className="text-xs font-bold text-blue-700 bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="all">All Academic Years</option>
              {settings.academicYears.map((ay) => (
                <option key={ay} value={ay}>
                  A.Y. {ay} {ay === settings.activeAcademicYear ? '(Active)' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* HTE Dropdown Filter */}
          <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-1.5 shadow-sm">
            <Building size={14} className="text-gray-400" />
            <span className="text-xs font-semibold text-gray-500">HTE:</span>
            <select
              value={selectedHte}
              onChange={(e) => setSelectedHte(e.target.value)}
              className="text-xs font-bold text-blue-700 bg-transparent focus:outline-none cursor-pointer max-w-[210px]"
              title="Filter trainees by Host Training Establishment"
            >
              <option value="all">All HTEs ({baseActiveEmployees.length} Trainees)</option>
              {hteOptions.map((h) => (
                <option key={h.name} value={h.name}>
                  {h.name} ({h.count} {h.count === 1 ? 'Trainee' : 'Trainees'})
                </option>
              ))}
            </select>
          </div>

          {/* Trainee Search */}
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, ID, HTE..."
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5"
                title="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <button
            onClick={handleManualSync}
            disabled={isSyncing}
            className="px-3.5 py-2 bg-white border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs shrink-0 cursor-pointer disabled:opacity-50"
            title="Fetch latest evaluations from Supabase"
          >
            <RefreshCw size={13} className={isSyncing ? 'animate-spin text-blue-600' : ''} />
            <span>{isSyncing ? 'Syncing...' : 'Sync Cloud'}</span>
          </button>

          <button
            onClick={() => {
              const csvRows = [
                ['Trainee Name', 'Employee ID', 'Company', 'Department', 'Overall Score', 'Grade', 'Evaluated At', 'Status'],
              ];
              filteredEmployees.forEach((emp) => {
                const ev = getEmployeeEvaluation(emp);
                const isAnswered = isQuestionnaireAnswered(ev?.questionnaire);
                csvRows.push([
                  emp.name,
                  emp.employeeId,
                  emp.companyName,
                  emp.department,
                  ev && isAnswered ? `${ev.overallScore}%` : 'N/A',
                  ev && isAnswered ? ev.grade : 'Awaiting Questionnaire',
                  ev && isAnswered ? ev.evaluatedAt : 'N/A',
                  !isAnswered ? 'Awaiting Questionnaire' : ev?.status || 'Pending',
                ]);
              });
              const csvContent = csvRows.map((e) => e.join(',')).join('\n');
              const url = URL.createObjectURL(new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' }));
              const link = document.createElement('a');
              link.href = url;
              const hteTag = selectedHte !== 'all' ? `_${selectedHte.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
              link.download = `OJT_Evaluations${hteTag}_${new Date().toISOString().split('T')[0]}.csv`;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              URL.revokeObjectURL(url);
              toast.success(`Exported ${filteredEmployees.length} evaluation records to CSV!`);
            }}
            className="px-3.5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 transition-all flex items-center gap-1.5 shadow-sm shrink-0"
          >
            <Download size={14} />
            Export CSV ({filteredEmployees.length})
          </button>
        </div>
      </div>

      {/* Active Filter Pill */}
      {(selectedHte !== 'all' || searchQuery) && (
        <div className="flex items-center gap-2 px-3.5 py-2 bg-blue-50/80 border border-blue-200/80 rounded-xl text-xs text-blue-800">
          <Filter size={13} className="text-blue-600" />
          <span>
            Filtering by:{' '}
            {selectedHte !== 'all' && (
              <strong className="font-semibold text-blue-900">HTE: {selectedHte}</strong>
            )}
            {selectedHte !== 'all' && searchQuery && ' • '}
            {searchQuery && (
              <strong className="font-semibold text-blue-900">Query: "{searchQuery}"</strong>
            )}
            {' '}({filteredEmployees.length} {filteredEmployees.length === 1 ? 'trainee' : 'trainees'} found)
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedHte('all');
              setSearchQuery('');
            }}
            className="ml-auto text-blue-700 hover:text-blue-900 font-bold underline cursor-pointer"
          >
            Clear Filters
          </button>
        </div>
      )}

      <div className="bg-blue-50 rounded-2xl p-4 flex items-start gap-3 border border-blue-100 shadow-sm">
        <AlertCircle size={18} className="text-blue-600 shrink-0 mt-0.5" />
        <div className="text-sm text-blue-800">
          <p className="font-bold mb-0.5">End-of-OJT Performance Evaluation</p>
          <p className="text-xs text-blue-600 leading-relaxed">
            Conduct formal performance evaluations for each trainee upon completion of required OJT hours.
            Finalized evaluation reports generate official university grade sheets printable for student records.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {filteredEmployees.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center border border-gray-100 shadow-sm">
            <Building className="mx-auto h-12 w-12 text-slate-300 mb-3" />
            <h3 className="text-sm font-bold text-slate-800">No trainees found for this filter</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              {selectedHte !== 'all'
                ? `There are no trainees currently assigned to "${selectedHte}".`
                : 'Try adjusting your search query or academic year.'}
            </p>
            {(selectedHte !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedHte('all');
                  setSearchQuery('');
                }}
                className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-sm"
              >
                View All Trainees ({baseActiveEmployees.length})
              </button>
            )}
          </div>
        ) : (
          <>
          {paginatedEmployees.map((emp) => {
          const ev = getEmployeeEvaluation(emp);
          const stats = getEmpStats(emp.id);
          const progress = Math.min((stats.totalHours / emp.requiredHours) * 100, 100);
          const gc = ev ? GRADE_CONFIG[ev.grade] : null;

          return (
            <motion.div
              key={emp.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 hover:border-blue-200 transition-all"
            >
              <div className="flex items-start gap-4">
                {(() => {
                  const photoUrl = getPhotoUrl(emp.photo);
                  return (
                    <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center shrink-0 overflow-hidden border border-slate-200 shadow-inner relative select-none">
                      <span className="text-blue-700 font-bold text-xl">{emp.name.charAt(0)}</span>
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
                })()}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-800 text-base">{emp.name}</p>
                      <p className="text-xs text-slate-500 font-medium">{emp.course} • {emp.schoolName}</p>
                      <p className="text-xs text-blue-600 font-semibold mt-0.5">{emp.companyName || 'Host Training Establishment'}</p>
                    </div>
                    {(() => {
                      const isAnswered = isQuestionnaireAnswered(ev?.questionnaire);
                      if (!isAnswered) {
                        return (
                          <div className="text-right">
                            <span className="inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1 rounded-full border bg-amber-50 text-amber-800 border-amber-300">
                              <Clock size={12} /> Awaiting Trainee Questionnaire
                            </span>
                            <p className="text-[10px] uppercase font-bold mt-1 text-amber-600">
                              Questionnaire Not Answered
                            </p>
                          </div>
                        );
                      }
                      if (ev && gc) {
                        return (
                          <div className="text-right">
                            {ev.status === 'submitted_by_trainee' || ev.status === 'passed_to_hte' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1 rounded-full border bg-sky-50 text-sky-800 border-sky-300">
                                <FileText size={12} /> Questionnaire Answered
                              </span>
                            ) : (
                              <span className={`inline-block text-xs font-extrabold px-3 py-1 rounded-full border ${gc.bg} ${gc.color} ${gc.border}`}>
                                {ev.grade} ({ev.overallScore}%)
                              </span>
                            )}
                            <p className="text-[10px] uppercase font-bold mt-1">
                              {ev.status === 'reviewed_by_instructor' ? (
                                <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                  <CheckCircle2 size={10} /> Done Viewed &amp; Approved
                                </span>
                              ) : ev.status === 'submitted_to_instructor' || ev.status === 'final' ? (
                                <span className="text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                  <Award size={10} /> Ratings Submitted by HTE
                                </span>
                              ) : ev.status === 'passed_to_hte' ? (
                                <span className="text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                  <Clock size={10} /> Passed to HTE (Awaiting Ratings)
                                </span>
                              ) : ev.status === 'submitted_by_trainee' ? (
                                <span className="text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                                  <FileText size={10} /> Questionnaire Received — Pass to HTE
                                </span>
                              ) : (
                                <span className="text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                  Draft
                                </span>
                              )}
                            </p>
                          </div>
                        );
                      }
                      return (
                        <div className="text-right">
                          <span className="inline-flex items-center gap-1 text-xs font-extrabold px-3 py-1 rounded-full border bg-amber-50 text-amber-800 border-amber-300">
                            <Clock size={12} /> Awaiting Trainee Questionnaire
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 text-center">
                      <p className="font-bold text-slate-800">{formatHoursAndMinutes(stats.totalHours)} / {emp.requiredHours}h</p>
                      <p className="text-slate-400 text-[10px]">Rendered Hours</p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 text-center">
                      <p className="font-bold text-emerald-700">{stats.present} Days</p>
                      <p className="text-slate-400 text-[10px]">Present</p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 text-center">
                      <p className="font-bold text-amber-700">{stats.late} Days</p>
                      <p className="text-slate-400 text-[10px]">Late</p>
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="flex justify-between text-xs text-slate-500 mb-1 font-medium">
                      <span>OJT Required Hours Progress</span>
                      <span className="font-bold text-slate-700">{Math.round(progress)}%</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                      <div className="h-full bg-blue-600 rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                <button
                  onClick={() => viewEval(emp)}
                  className="flex-1 min-w-[90px] flex items-center justify-center gap-1.5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                >
                  <FileText size={14} />
                  View Form
                </button>
                <button
                  onClick={() => {
                    setSelectedEmp(emp);
                    setViewMode('view');
                    setTimeout(() => window.print(), 250);
                  }}
                  className="px-3 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                  title="Print Official Hard Copy"
                >
                  <Printer size={13} />
                  <span>Print</span>
                </button>

                {!isQuestionnaireAnswered(ev?.questionnaire) ? (
                  <>
                    <div className="flex-1 min-w-[200px] flex items-center justify-center gap-1.5 py-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-bold">
                      <Clock size={14} />
                      Awaiting Trainee Questionnaire
                    </div>
                    <button
                      onClick={() => handlePassToHte(ev?.id, emp)}
                      className="px-3.5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm shadow-sky-600/20 cursor-pointer"
                      title="Forward to HTE Supervisor for rating"
                    >
                      <Building size={13} />
                      Pass to HTE
                    </button>
                  </>
                ) : (
                  <>
                    {(ev?.status === 'submitted_by_trainee' || ev?.status === 'draft') && (
                      <button
                        onClick={() => handlePassToHte(ev.id, emp)}
                        className="px-3.5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm shadow-sky-600/20 cursor-pointer"
                        title="Forward trainee's answered questionnaire to HTE Supervisor for rating"
                      >
                        <Building size={13} />
                        Pass to HTE
                      </button>
                    )}

                    {(ev?.status === 'submitted_to_instructor' || ev?.status === 'final') && (
                      <button
                        onClick={() => handleMarkDoneViewed(ev.id)}
                        className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1 shadow-sm shadow-emerald-600/20 cursor-pointer"
                        title="Mark as Done Viewed & Approved to sync with HTE and Trainee"
                      >
                        <CheckCircle2 size={13} />
                        Done Viewed &amp; Approved
                      </button>
                    )}
                  </>
                )}
              </div>
            </motion.div>
          );
        })}

          {filteredEmployees.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs no-print">
              <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500">
                <span>
                  Showing{' '}
                  <strong className="text-slate-800">
                    {(safeEvalPage - 1) * evalPerPage + 1}
                  </strong>{' '}
                  to{' '}
                  <strong className="text-slate-800">
                    {Math.min(safeEvalPage * evalPerPage, filteredEmployees.length)}
                  </strong>{' '}
                  of <strong className="text-slate-800">{filteredEmployees.length}</strong> trainees
                </span>
                <div className="flex items-center gap-1.5">
                  <span>Per page:</span>
                  <select
                    value={evalPerPage}
                    onChange={(e) => setEvalPerPage(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </div>
              </div>

              {totalEvalPages > 1 && (
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setEvalPage((p) => Math.max(1, Math.min(p, totalEvalPages) - 1))}
                    disabled={safeEvalPage <= 1}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  {getPaginationWindow(safeEvalPage, totalEvalPages, 7).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setEvalPage(pageNum)}
                      className={`min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        pageNum === safeEvalPage
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setEvalPage((p) => Math.min(totalEvalPages, Math.min(p, totalEvalPages) + 1))}
                    disabled={safeEvalPage >= totalEvalPages}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
}

function UserCircleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" {...props}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M17.982 18.725A7.488 7.488 0 0012 15.75a7.488 7.488 0 00-5.982 2.975m11.963 0a9 9 0 10-11.963 0m11.963 0A8.966 8.966 0 0112 21a8.966 8.966 0 01-5.982-2.275M15 9.75a3 3 0 11-6 0 3 3 0 016 0z" />
    </svg>
  );
}
