import {
  Users,
  Clock,
  CheckCircle2,
  Star,
  Megaphone,
  Building,
  GraduationCap,
  Calendar,
  Search,
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  MapPin,
  FileText,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  X,
  Compass,
} from 'lucide-react';
import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

import { useApp } from '../store/AppContext';
import { getPhotoUrl } from '../services/config';
import { GeofenceMap } from '../components/GeofenceMap';
import { getPaginationWindow } from '../utils/pagination';
import { isInvalidHteCompany, resolveHteLocation } from '../utils/hteLocation';

function RecordAvatar({ photo, name }: { photo?: string; name: string }) {
  const [hasError, setHasError] = useState(false);
  const initial = name ? name.charAt(0).toUpperCase() : 'T';
  const url = getPhotoUrl(photo);

  return (
    <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center overflow-hidden shrink-0 shadow-xs mx-auto">
      {url && !hasError ? (
        <img
          src={url}
          alt={name}
          className="w-full h-full object-cover"
          onError={() => setHasError(true)}
        />
      ) : (
        <span className="text-blue-700 font-black text-xs">{initial}</span>
      )}
    </div>
  );
}

export function HTEDashboard() {
  const navigate = useNavigate();
  const { employees, timeRecords, evaluations, hostFeedback, announcements, currentUser, getCurrentEmployee, settings, geofenceZones, hostSupervisors = [] } =
    useApp();
  const currentEmp = getCurrentEmployee();
  const [searchTerm, setSearchTerm] = useState('');
  const [showMapModal, setShowMapModal] = useState(false);

  const hteUser = React.useMemo(() => {
    try {
      const stored = localStorage.getItem('ojt_hte_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }, []);

  const companyName = useMemo(() => {
    const c = currentUser?.companyName || currentEmp?.companyName || hteUser?.companyName || localStorage.getItem('ojt_hte_company');
    if (c && c !== 'Host Training Establishment' && c !== 'Host Training Establishment Partner') {
      return c;
    }
    const email = (currentUser?.email || currentEmp?.email || hteUser?.email || '').toLowerCase().trim();
    const id = currentUser?.id || currentEmp?.id || hteUser?.id;
    if (email.includes('reejhey') || id === '95558630-499b-4aac-b869-ba64b0694e8c') {
      return 'Printing Services';
    }
    if (email.includes('ebro') || id === '89405c66-015c-407a-937b-71ab37b829d7') {
      return 'Concentrix';
    }
    return 'Printing Services';
  }, [currentUser, currentEmp, hteUser]);

  const currentHteId = currentUser?.id || currentUser?.employeeId || currentEmp?.id || hteUser?.id || undefined;

  const hteZone = useMemo(() => {
    const activeTarget = currentEmp || currentUser || hteUser;
    const resolvedHte = resolveHteLocation(
      {
        ...activeTarget,
        companyName,
        id: currentHteId,
        role: 'hte',
      },
      hostSupervisors,
      employees,
      geofenceZones
    );

    const normComp = (companyName || '').toLowerCase();
    const isPrinting =
      normComp.includes('printing') ||
      normComp.includes('chmsu') ||
      currentHteId === '95558630-499b-4aac-b869-ba64b0694e8c';

    const defaultFallback = isPrinting
      ? {
          lat: 10.742858,
          lng: 122.970088,
          radius: 40,
          address: 'Domingo Lizares Street, Purok Manpower, Zone 1, Talisay, Negros Occidental, Negros Island Region, 6115, Philippines',
          company: 'CHMSU',
        }
      : {
          lat: 10.694261,
          lng: 122.959987,
          radius: 40,
          address: 'Helix Service Center, Santa Clara Avenue, Banago, Bacolod City',
          company: 'Concentrix',
        };

    const effectiveName = `${companyName || defaultFallback.company} - Workplace Geofence Perimeter`;

    if (resolvedHte) {
      return {
        id: `station-${currentHteId || 'hte'}`,
        name: effectiveName,
        address: resolvedHte.address || defaultFallback.address,
        lat: Number(resolvedHte.lat),
        lng: Number(resolvedHte.lng),
        radius: Math.max(20, Number(resolvedHte.radius || 40)),
        active: true,
      };
    }

    // Default permanent establishment geofence
    return {
      id: `station-${currentHteId || (isPrinting ? 'printing' : 'concentrix')}`,
      name: effectiveName,
      address: defaultFallback.address,
      lat: defaultFallback.lat,
      lng: defaultFallback.lng,
      radius: defaultFallback.radius,
      active: true,
    };
  }, [geofenceZones, companyName, currentUser, currentEmp, hteUser, hostSupervisors, employees, currentHteId]);

  // Trainees tied to active HTE via company name, direct assignment, or all active OJT trainees in the active academic year
  const trainees = useMemo(() => {
    const targetAY = settings?.activeAcademicYear || '2026-2027';
    const defaultAY = settings?.academicYears?.[0] || '2025-2026';

    const rawOjtList = employees.filter((e) => {
      if (!e.active) return false;
      const pos = (e.position || '').toLowerCase();
      const role = ((e as any).role || '').toLowerCase();
      const empId = (e.employeeId || '').toLowerCase();

      // Exclude Instructor and HTE accounts from trainee list
      const isInstructor =
        role === 'admin' ||
        role === 'instructor' ||
        pos.includes('instructor') ||
        empId.startsWith('adm-') ||
        empId.startsWith('instr-');
      const isHte =
        role === 'hte' ||
        role === 'host' ||
        pos.includes('hte') ||
        pos.includes('host training') ||
        empId.startsWith('hte-');
      if (isInstructor || isHte) return false;

      const empAY = e.academicYear || defaultAY;
      return empAY === targetAY;
    });

    const seen = new Set<string>();
    const ojtList = rawOjtList.filter((t) => {
      const email = (t.email || '').trim().toLowerCase();
      const empId = (t.employeeId || '').trim().toLowerCase();
      const id = (t.id || '').trim();
      const key = email ? `email:${email}` : empId ? `empId:${empId}` : `id:${id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      if (email) seen.add(`email:${email}`);
      if (empId) seen.add(`empId:${empId}`);
      if (id) seen.add(`id:${id}`);
      return true;
    });

    const currentEmail = (currentUser?.email || currentEmp?.email || hteUser?.email || '').toLowerCase();
    const normCurrentComp = companyName.trim().toLowerCase();

    const isChmsuOrPrinting =
      currentHteId === '95558630-499b-4aac-b869-ba64b0694e8c' ||
      currentEmail.includes('reejhey') ||
      normCurrentComp.includes('chmsu') ||
      normCurrentComp.includes('printing');

    const specificList = ojtList.filter((e) => {
      const eComp = (e.companyName || '').trim().toLowerCase();
      const eEmpId = (e.employeeId || '').toUpperCase();
      const eEmail = (e.email || '').toLowerCase();
      const eHteId = e.hteId || '';

      const hasAssignedCompany = eComp && !isInvalidHteCompany(eComp);

      if (isChmsuOrPrinting) {
        if (hasAssignedCompany) {
          return (
            eComp.includes('chmsu') ||
            eComp.includes('printing') ||
            eHteId === '95558630-499b-4aac-b869-ba64b0694e8c'
          );
        }
        if (eHteId) {
          return eHteId === '95558630-499b-4aac-b869-ba64b0694e8c';
        }
        return (eEmpId.includes('CHMSU') || eEmpId.includes('PS') || eEmail.includes('.chmsu') || eEmail.includes('.ps')) && !eEmpId.includes('CTX') && !eEmail.includes('.ctx');
      }

      const isConcentrix =
        currentHteId === '89405c66-015c-407a-937b-71ab37b829d7' ||
        normCurrentComp.includes('concentrix') ||
        currentEmail.includes('concentrix') ||
        currentEmail.includes('jheyree.ebro');

      if (isConcentrix) {
        if (hasAssignedCompany) {
          return eComp.includes('concentrix') || eHteId === '89405c66-015c-407a-937b-71ab37b829d7';
        }
        if (eHteId) {
          return eHteId === '89405c66-015c-407a-937b-71ab37b829d7';
        }
        return eEmpId.includes('CTX') || eEmail.includes('.ctx');
      }

      // General HTE matching
      if (hasAssignedCompany) {
        return (
          eComp === normCurrentComp ||
          eComp.includes(normCurrentComp) ||
          normCurrentComp.includes(eComp) ||
          (Boolean(currentHteId) && eHteId === currentHteId)
        );
      }
      if (eHteId && currentHteId) {
        return eHteId === currentHteId;
      }
      return false;
    });

    return specificList;
  }, [employees, currentUser, currentEmp, hteUser, settings, companyName, currentHteId]);

  // Compute rendered hours
  const traineeStats = useMemo(() => {
    const recordsById = new Map<string, typeof timeRecords>();
    const recordsByName = new Map<string, typeof timeRecords>();
    const pushRec = (map: Map<string, typeof timeRecords>, key: string | undefined, rec: (typeof timeRecords)[number]) => {
      if (!key) return;
      const list = map.get(key);
      if (list) list.push(rec);
      else map.set(key, [rec]);
    };
    timeRecords.forEach((r) => {
      if (r.employeeId) {
        pushRec(recordsById, r.employeeId, r);
        const lower = r.employeeId.toLowerCase();
        if (lower !== r.employeeId) pushRec(recordsById, lower, r);
      }
      const empName = (r as any).employeeName;
      if (empName && typeof empName === 'string') {
        pushRec(recordsByName, empName.trim().toLowerCase(), r);
      }
    });

    const evalEmpIds = new Set<string>();
    evaluations.forEach((ev) => {
      if (ev.employeeId) {
        evalEmpIds.add(ev.employeeId);
        evalEmpIds.add(ev.employeeId.toLowerCase());
      }
    });
    hostFeedback.forEach((hf) => {
      if (hf.employeeId) {
        evalEmpIds.add(hf.employeeId);
        evalEmpIds.add(hf.employeeId.toLowerCase());
      }
    });

    return trainees.map((t) => {
      const validIds = new Set<string>();
      if (t.id) {
        validIds.add(t.id);
        validIds.add(t.id.toLowerCase());
      }
      if (t.employeeId) {
        validIds.add(t.employeeId);
        validIds.add(t.employeeId.toLowerCase());
      }
      if (t.email) {
        validIds.add(t.email.toLowerCase());
      }

      const matchedSet = new Set<(typeof timeRecords)[number]>();
      validIds.forEach((idKey) => {
        recordsById.get(idKey)?.forEach((rec) => matchedSet.add(rec));
      });
      if (t.name) {
        recordsByName.get(t.name.trim().toLowerCase())?.forEach((rec) => matchedSet.add(rec));
      }
      const records = Array.from(matchedSet);

      const totalHoursFromRecords = records.reduce((acc, r) => {
        if (r.totalHours != null && !isNaN(Number(r.totalHours))) {
          return acc + Number(r.totalHours);
        }
        if (r.timeIn && r.timeOut) {
          const [inH, inM] = r.timeIn.split(':').map(Number);
          const [outH, outM] = r.timeOut.split(':').map(Number);
          if (!isNaN(inH) && !isNaN(inM) && !isNaN(outH) && !isNaN(outM)) {
            let mins = outH * 60 + outM - (inH * 60 + inM);
            if (mins < 0) mins += 24 * 60;
            return acc + mins / 60;
          }
        }
        return acc;
      }, 0);
      const calculatedRendered = Math.round(totalHoursFromRecords * 10) / 10;
      const directRendered = Number(t.renderedHours) || Number((t.registrationLocation as any)?.renderedHours) || 0;
      const renderedHours = Math.max(calculatedRendered, directRendered);
      const requiredHours = t.requiredHours || 600;
      const progress = Math.min(Math.round((renderedHours / requiredHours) * 100), 100);
      let hasEvaluation = false;
      for (const idKey of validIds) {
        if (evalEmpIds.has(idKey)) {
          hasEvaluation = true;
          break;
        }
      }

      return {
        ...t,
        renderedHours,
        requiredHours,
        progress,
        hasEvaluation,
        logCount: records.length,
      };
    });
  }, [trainees, timeRecords, evaluations, hostFeedback]);

  // High-level summary metrics
  const totalRenderedHours = useMemo(() => {
    return traineeStats.reduce((sum, t) => sum + t.renderedHours, 0);
  }, [traineeStats]);

  const totalRequiredHours = useMemo(() => {
    return traineeStats.reduce((sum, t) => sum + t.requiredHours, 0);
  }, [traineeStats]);

  const evaluatedCount = useMemo(() => {
    return traineeStats.filter((t) => t.hasEvaluation).length;
  }, [traineeStats]);

  const filteredTrainees = useMemo(() => {
    return traineeStats.filter(
      (t) =>
        t.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (t.course && t.course.toLowerCase().includes(searchTerm.toLowerCase()))
    );
  }, [traineeStats, searchTerm]);

  // Trainees Table Pagination
  const [traineePage, setTraineePage] = useState(1);
  const TRAINEES_PER_PAGE = 10;

  React.useEffect(() => {
    setTraineePage(1);
  }, [searchTerm]);

  const totalTraineePages = Math.ceil(filteredTrainees.length / TRAINEES_PER_PAGE) || 1;

  React.useEffect(() => {
    if (traineePage > totalTraineePages) {
      setTraineePage(1);
    }
  }, [traineePage, totalTraineePages]);

  const paginatedTrainees = useMemo(() => {
    const startIndex = (traineePage - 1) * TRAINEES_PER_PAGE;
    return filteredTrainees.slice(startIndex, startIndex + TRAINEES_PER_PAGE);
  }, [filteredTrainees, traineePage]);

  // Recent time records for trainees with pagination
  const allRecentLogs = useMemo(() => {
    const validTraineeIds = new Set<string>();
    trainees.forEach((t) => {
      if (t.id) validTraineeIds.add(t.id);
      if (t.employeeId) validTraineeIds.add(t.employeeId.toLowerCase());
      if (t.email) validTraineeIds.add(t.email.toLowerCase());
    });

    const empLookup = new Map<string, (typeof employees)[number]>();
    employees.forEach((e) => {
      if (e.id) {
        empLookup.set(e.id, e);
        empLookup.set(e.id.toLowerCase(), e);
      }
      if (e.employeeId && !empLookup.has(e.employeeId)) {
        empLookup.set(e.employeeId, e);
        empLookup.set(e.employeeId.toLowerCase(), e);
      }
      if (e.email && !empLookup.has(e.email.toLowerCase())) {
        empLookup.set(e.email.toLowerCase(), e);
      }
    });

    return timeRecords
      .filter((r) => {
        if (validTraineeIds.size === 0) return false;
        return (
          validTraineeIds.has(r.employeeId) ||
          (r.employeeId && validTraineeIds.has(r.employeeId.toLowerCase()))
        );
      })
      .map((r) => {
        const emp = r.employeeId
          ? empLookup.get(r.employeeId) || empLookup.get(r.employeeId.toLowerCase())
          : undefined;

        let displayName = emp?.name;
        let displayCode = emp?.employeeId;

        if (!displayName) {
          if (r.employeeId === 'emp-1') {
            displayName = 'Juan Dela Cruz';
            displayCode = 'OJT-2024-001';
          } else if (r.employeeId === 'emp-2') {
            displayName = 'Maria Santos';
            displayCode = 'OJT-2024-002';
          } else if (r.employeeId === 'emp-3') {
            displayName = 'Carlo Reyes';
            displayCode = 'OJT-2024-003';
          } else if (r.employeeId === 'admin-1') {
            displayName = 'OJT Instructor';
            displayCode = 'ADM-2024-001';
          } else {
            displayName = r.employeeId || 'Trainee';
            const empCodeStr = String(r.employeeId || '');
            displayCode =
              empCodeStr.startsWith('OJT-') || empCodeStr.startsWith('HTE-')
                ? empCodeStr
                : (empCodeStr ? `OJT-${empCodeStr.slice(0, 8)}` : 'OJT-TRAINEE');
          }
        }

        return {
          ...r,
          employeeName: displayName,
          ojtCode: displayCode || 'OJT-TRAINEE',
          course: emp?.course || 'OJT Trainee',
          department: emp?.department || 'College of Computer Studies',
          position: emp?.position || 'OJT Trainee',
          companyName: emp?.companyName || companyName || 'Host Training Establishment',
          photo: emp?.photo || '',
        };
      });
  }, [timeRecords, employees, companyName]);

  const [logPage, setLogPage] = useState(1);
  const LOGS_PER_PAGE = 10;
  const totalLogPages = Math.ceil(allRecentLogs.length / LOGS_PER_PAGE) || 1;

  React.useEffect(() => {
    if (logPage > totalLogPages) {
      setLogPage(1);
    }
  }, [logPage, totalLogPages]);

  const paginatedLogs = useMemo(() => {
    const startIndex = (logPage - 1) * LOGS_PER_PAGE;
    return allRecentLogs.slice(startIndex, startIndex + LOGS_PER_PAGE);
  }, [allRecentLogs, logPage]);

  return (
    <div className="space-y-6 font-sans">
      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-white/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/10 backdrop-blur-md rounded-full text-xs font-semibold text-blue-200 border border-white/10">
              <Building size={14} className="text-blue-300" />
              <span>{companyName}</span>
              <span className="text-white/40">•</span>
              <span className="text-emerald-300 font-bold">Partner Establishment</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Welcome to HTE Management Portal
            </h1>
            <p className="text-blue-100 text-sm max-w-xl">
              Monitor student interns, track daily rendered hours, verify DTR logs, and submit performance evaluations
              synced with the university.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => setShowMapModal(true)}
              className="inline-flex items-center gap-2 px-5 py-3 bg-blue-700/60 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl border border-blue-400/30 backdrop-blur-sm transition-all cursor-pointer"
            >
              <MapPin size={16} className="text-sky-300" />
              <span>Workplace Geofence Map</span>
            </button>
            <button
              onClick={() => navigate('/hte/evaluations')}
              className="inline-flex items-center gap-2 px-5 py-3 bg-white text-blue-900 font-extrabold text-sm rounded-2xl hover:bg-blue-50 shadow-lg shadow-black/10 transition-all cursor-pointer"
            >
              <Star size={16} className="text-amber-500 fill-amber-500" />
              <span>Evaluate Trainee</span>
            </button>
            <button
              onClick={() => navigate('/hte/records')}
              className="inline-flex items-center gap-2 px-5 py-3 bg-blue-700/60 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl border border-blue-400/30 backdrop-blur-sm transition-all cursor-pointer"
            >
              <Clock size={16} />
              <span>View Time Logs</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Total Trainees */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Users size={26} />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active Interns</p>
            <p className="text-2xl font-black text-slate-900 mt-0.5">{trainees.length}</p>
            <p className="text-[11px] text-blue-600 font-semibold mt-0.5">Assigned to Company</p>
          </div>
        </div>

        {/* Rendered Hours */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Clock size={26} />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Rendered Hours</p>
            <p className="text-2xl font-black text-slate-900 mt-0.5">{Math.round(totalRenderedHours)} hrs</p>
            <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">Across all students</p>
          </div>
        </div>

        {/* Evaluations */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Star size={26} />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Evaluations</p>
            <p className="text-2xl font-black text-slate-900 mt-0.5">{evaluatedCount}</p>
            <p className="text-[11px] text-amber-600 font-semibold mt-0.5">Submitted & Synced</p>
          </div>
        </div>

        {/* Notices */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm flex items-center gap-4">
          <div className="w-13 h-13 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
            <Megaphone size={26} />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Announcements</p>
            <p className="text-2xl font-black text-slate-900 mt-0.5">{announcements.length}</p>
            <p className="text-[11px] text-purple-600 font-semibold mt-0.5">University Advisories</p>
          </div>
        </div>
      </div>

      {/* Trainees Roster Section */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
              <GraduationCap className="text-blue-600" size={22} />
              <span>Assigned Student Interns</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Progress toward mandatory OJT rendered hours</p>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search intern name..."
                className="pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 w-48 sm:w-60"
              />
            </div>
            <button
              onClick={() => navigate('/hte/trainees')}
              className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 shrink-0"
            >
              <span>View All</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-100">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 font-bold border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5 min-w-[200px]">Student Intern</th>
                <th className="px-4 py-3.5 min-w-[110px]">HTE</th>
                <th className="px-4 py-3.5 min-w-[200px]">Office / Department</th>
                <th className="px-4 py-3.5 min-w-[120px]">Position</th>
                <th className="px-4 py-3.5 min-w-[150px]">Rendered Hours</th>
                <th className="px-4 py-3.5 min-w-[130px]">Evaluation</th>
                <th className="px-5 py-3.5 min-w-[100px] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {paginatedTrainees.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center overflow-hidden shrink-0 relative select-none">
                        <span className="font-bold text-sm text-blue-700">{t.name.charAt(0)}</span>
                        {t.photo && (
                          <img
                            src={getPhotoUrl(t.photo)}
                            alt=""
                            className="w-full h-full object-cover absolute inset-0 z-10"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 text-sm truncate">{t.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">ID: {t.employeeId || t.id.slice(0, 8)}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4 whitespace-nowrap">
                    <div className="font-semibold text-slate-800 text-xs">
                      {t.companyName || companyName || 'Host Training Establishment'}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <div className="text-xs text-slate-800 font-bold truncate max-w-[220px]" title={t.department || 'College of Computer Studies'}>
                      {t.department || 'College of Computer Studies'}
                    </div>
                    <div className="text-[11px] text-slate-500 font-medium truncate max-w-[220px] mt-0.5" title={t.course || 'OJT Trainee'}>
                      {t.course || 'OJT Trainee'}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex items-center justify-start">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap shadow-2xs">
                        {t.position || 'OJT Trainee'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="w-36 space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-bold text-slate-700">{t.renderedHours} hrs</span>
                        <span className="text-slate-400 font-mono">{t.progress}%</span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            t.progress >= 100 ? 'bg-emerald-500' : 'bg-blue-600'
                          }`}
                          style={{ width: `${t.progress}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {t.hasEvaluation ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 size={12} />
                        Evaluated
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => navigate(`/hte/evaluations?studentId=${t.id}`)}
                      className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                    >
                      Evaluate
                    </button>
                  </td>
                </tr>
              ))}

              {filteredTrainees.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <div className="max-w-md mx-auto space-y-2">
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
                        <Users size={24} />
                      </div>
                      <p className="text-sm font-bold text-slate-800">No Trainees Deployed Yet</p>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Your university OJT Instructor will assign and deploy student interns to {companyName}. Once deployed, their profiles, rendered hours, and evaluation records will appear here.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Trainees Pagination Controls */}
        {filteredTrainees.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <div className="text-xs text-slate-500 font-medium">
              Showing <span className="font-bold text-slate-800">{(traineePage - 1) * TRAINEES_PER_PAGE + 1}</span> to{' '}
              <span className="font-bold text-slate-800">
                {Math.min(traineePage * TRAINEES_PER_PAGE, filteredTrainees.length)}
              </span>{' '}
              of <span className="font-bold text-slate-800">{filteredTrainees.length}</span> interns
            </div>

            {totalTraineePages > 1 && (
              <div className="flex items-center gap-1.5 self-center sm:self-auto">
                <button
                  onClick={() => setTraineePage((p) => Math.max(1, p - 1))}
                  disabled={traineePage === 1}
                  className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft size={16} />
                </button>

                <div className="flex items-center gap-1">
                  {(() => {
                    const pages = getPaginationWindow(traineePage, totalTraineePages, 10);
                    return (
                      <>
                        {pages[0] > 1 && (
                          <>
                            <button
                              onClick={() => setTraineePage(1)}
                              className="min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold border border-slate-200 text-slate-600 hover:bg-slate-50 transition-all cursor-pointer"
                            >
                              1
                            </button>
                            {pages[0] > 2 && <span className="text-slate-400 text-xs px-1">...</span>}
                          </>
                        )}
                        {pages.map((page) => (
                          <button
                            key={page}
                            onClick={() => setTraineePage(page)}
                            className={`min-w-[32px] h-8 px-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                              traineePage === page
                                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                                : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {page}
                          </button>
                        ))}
                        {pages[pages.length - 1] < totalTraineePages && (
                          <>
                            {pages[pages.length - 1] < totalTraineePages - 1 && (
                              <span className="text-slate-400 text-xs px-1">...</span>
                            )}
                            <button
                              onClick={() => setTraineePage(totalTraineePages)}
                              className="min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold border border-slate-200 text-slate-600 hover:bg-slate-50 transition-all cursor-pointer"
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
                  onClick={() => setTraineePage((p) => Math.min(totalTraineePages, p + 1))}
                  disabled={traineePage === totalTraineePages}
                  className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent DTR Activity Logs */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
            <Clock className="text-emerald-600" size={22} />
            <span>Recent Trainee DTR Logs</span>
          </h2>
          <button
            onClick={() => navigate('/hte/records')}
            className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
          >
            <span>View Full Log Sheet</span>
            <ArrowRight size={14} />
          </button>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-100">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 font-bold border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 w-14 text-center">Profile</th>
                <th className="px-4 py-3 min-w-[100px]">Date</th>
                <th className="px-4 py-3 min-w-[170px]">Student Name</th>
                <th className="px-4 py-3 min-w-[110px]">HTE</th>
                <th className="px-4 py-3 min-w-[190px]">Office / Department</th>
                <th className="px-4 py-3 min-w-[120px]">Position</th>
                <th className="px-4 py-3 min-w-[90px]">Time In</th>
                <th className="px-4 py-3 min-w-[90px]">Time Out</th>
                <th className="px-4 py-3 min-w-[130px]">Geofence Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="px-4 py-3 text-center">
                    <RecordAvatar photo={log.photo} name={log.employeeName} />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{log.date}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{log.employeeName}</div>
                    <div className="mt-0.5">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                        {log.ojtCode}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800 text-xs">{log.companyName}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-xs text-slate-800 font-medium">{log.department}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{log.course}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-start">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap shadow-2xs">
                        {log.position}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-emerald-700">
                    {log.timeIn || '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700">
                    {log.timeOut || '—'}
                  </td>
                  <td className="px-4 py-3">
                    {log.timeInGeofenced ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <ShieldCheck size={12} className="text-emerald-600" />
                        Verified In Zone
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        <AlertTriangle size={12} className="text-rose-600" />
                        Outside Geofence
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {allRecentLogs.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No recent time logs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Logs Pagination Controls */}
        {allRecentLogs.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <div className="text-xs text-slate-500 font-medium">
              Showing <span className="font-bold text-slate-800">{(logPage - 1) * LOGS_PER_PAGE + 1}</span> to{' '}
              <span className="font-bold text-slate-800">
                {Math.min(logPage * LOGS_PER_PAGE, allRecentLogs.length)}
              </span>{' '}
              of <span className="font-bold text-slate-800">{allRecentLogs.length}</span> logs
            </div>

            {totalLogPages > 1 && (
              <div className="flex items-center gap-1.5 self-center sm:self-auto">
                <button
                  onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                  disabled={logPage === 1}
                  className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft size={16} />
                </button>

                <div className="flex items-center gap-1">
                  {(() => {
                    const pages = getPaginationWindow(logPage, totalLogPages, 10);
                    return (
                      <>
                        {pages[0] > 1 && (
                          <>
                            <button
                              onClick={() => setLogPage(1)}
                              className="min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold border border-slate-200 text-slate-600 hover:bg-slate-50 transition-all cursor-pointer"
                            >
                              1
                            </button>
                            {pages[0] > 2 && <span className="text-slate-400 text-xs px-1">...</span>}
                          </>
                        )}
                        {pages.map((page) => (
                          <button
                            key={page}
                            onClick={() => setLogPage(page)}
                            className={`min-w-[32px] h-8 px-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                              logPage === page
                                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                                : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {page}
                          </button>
                        ))}
                        {pages[pages.length - 1] < totalLogPages && (
                          <>
                            {pages[pages.length - 1] < totalLogPages - 1 && (
                              <span className="text-slate-400 text-xs px-1">...</span>
                            )}
                            <button
                              onClick={() => setLogPage(totalLogPages)}
                              className="min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold border border-slate-200 text-slate-600 hover:bg-slate-50 transition-all cursor-pointer"
                            >
                              {totalLogPages}
                            </button>
                          </>
                        )}
                      </>
                    );
                  })()}
                </div>

                <button
                  onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
                  disabled={logPage === totalLogPages}
                  className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Workplace Geofence Map Modal */}
      {showMapModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
                  <MapPin size={20} />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Workplace Geofence Perimeter</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {companyName} • Authorized boundary for student attendance
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMapModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden border border-slate-200 relative">
              <GeofenceMap
                zones={hteZone ? [hteZone] : []}
                focusCoords={hteZone ? { lat: hteZone.lat, lng: hteZone.lng } : undefined}
                className="h-80 w-full"
                title={`${companyName} Geofence Map`}
              />
            </div>

            {hteZone && (
              <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-slate-700">Official Location: </span>
                  <span className="text-slate-600">{hteZone.address || 'Company Workplace'}</span>
                </div>
                <div className="flex items-center gap-3 font-mono text-slate-600">
                  <span>GPS: {hteZone.lat.toFixed(5)}, {hteZone.lng.toFixed(5)}</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                    ±{Math.round(hteZone.radius || 40)}m radius
                  </span>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowMapModal(false)}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Close Map
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
