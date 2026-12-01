import { Home, Clock, FileText, User, LogOut, Bell, Menu, X, FileCheck, Check, Award, AlertTriangle, CheckCircle, ChevronRight, Sparkles, Settings, ClipboardCheck, Lock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import React, { useState, useEffect, useMemo } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';

import { useApp } from '../store/AppContext';
import { getPhotoUrl } from '../services/config';
import { UserAvatar } from './UserAvatar';
import { LogoutConfirmModal } from './ui/LogoutConfirmModal';
import { REQUIRED_TRAINEE_DOC_KEYS, getTraineeDocItem } from '../data/documentRequirements';
import { computeTraineeOjtNotifications, TraineeOjtNotification } from '../utils/traineeNotifications';
import { isQuestionnaireAnswered, countAnsweredQuestions } from '../types';
import { SystemLogBellButton } from './SystemLogBellButton';
import { isTraineeEnrolledAndDeployed, hasRealUploadedDocFile } from '../utils/hteLocation';


const navItems = [
  { to: '/app', label: 'Home', icon: Home, end: true },
  { to: '/app/time-record', label: 'Time Record', icon: Clock, end: false, isTimeNav: true },
  { to: '/app/records', label: 'Records', icon: FileText, end: false },
  { to: '/app/documents', label: 'OJT Documents', icon: FileCheck, end: false, isDocNav: true },
  { to: '/app/monitoring-report', label: 'Monitoring Report', icon: ClipboardCheck, end: false },
  { to: '/app/evaluation', label: 'OJT Questionnaire', icon: Award, end: false, isEvalNav: true },
  { to: '/app/announcements', label: 'Announcements', icon: Bell, end: false, isAnnounceNav: true },
  { to: '/app/settings', label: 'Settings', icon: Settings, end: false },
  { to: '/app/profile', label: 'Profile', icon: User, end: false },
];

export function EmployeeLayout() {
  const { currentUser, logout, getCurrentEmployee, getEmployeeRecords, settings, evaluations, getActiveAnnouncements, announcements, timeRecords, monthlyDttrs } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (typeof window !== 'undefined' && location.pathname.startsWith('/app')) {
      try {
        sessionStorage.setItem('last_active_route', location.pathname + location.search);
      } catch {}
    }
  }, [location.pathname, location.search]);
  const employee = getCurrentEmployee();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [notifTrayOpen, setNotifTrayOpen] = useState(false);
  const [readNotifIds, setReadNotifIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('trainee_read_notif_ids') || '[]');
    } catch {
      return [];
    }
  });

  const [currentTimeTick, setCurrentTimeTick] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTimeTick(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const traineeRecords = useMemo(() => {
    if (!employee) return [];
    return getEmployeeRecords(employee.id || employee.employeeId || '');
  }, [getEmployeeRecords, employee, timeRecords, monthlyDttrs]);

  const todayRecord = useMemo(() => {
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return traineeRecords.find((r) => r.date === todayStr) || null;
  }, [traineeRecords]);

  const totalRenderedHours = useMemo(() => {
    return traineeRecords
      .filter((r) => r.approvalStatus !== 'disapproved')
      .reduce((sum, r) => sum + (Number(r.totalHours) || 0), 0);
  }, [traineeRecords]);

  const ojtNotifications = useMemo(() => {
    return computeTraineeOjtNotifications(employee, todayRecord, totalRenderedHours, currentTimeTick);
  }, [employee, todayRecord, totalRenderedHours, currentTimeTick]);

  const unreadCount = useMemo(() => {
    return ojtNotifications.filter((n) => !readNotifIds.includes(n.id)).length;
  }, [ojtNotifications, readNotifIds]);

  const handleMarkAsRead = (id: string) => {
    setReadNotifIds((prev) => {
      const next = Array.from(new Set([...prev, id]));
      try {
        localStorage.setItem('trainee_read_notif_ids', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    if (!currentUser) {
      navigate('/login', { replace: true });
    } else if (currentUser.role === 'admin') {
      navigate('/admin', { replace: true });
    } else if (currentUser.role === 'hte' || currentUser.role === 'host') {
      navigate('/hte', { replace: true });
    }
  }, [currentUser, navigate]);

  // Immediately verify on entry to /app that this Trainee account still exists in the database;
  // if an Instructor deleted the account, wipe local session & send directly to /register!
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'employee') return;
    if (typeof window !== 'undefined' && (window as any).Cypress) return;
    const email = (currentUser.email || '').trim().toLowerCase();
    const uid = (currentUser.id || '').trim();
    if (!email && !uid) return;

    let cancelled = false;
    const verifyAccountExists = async () => {
      try {
        const res = await fetch(
          `/api/auth-login?action=lookup-oauth-user&email=${encodeURIComponent(email)}&id=${encodeURIComponent(uid)}&_t=${Date.now()}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (data?.success === true && !data.employee && !data.hostSupervisor) {
          try {
            const rawEmps = JSON.parse(localStorage.getItem('ojt_employees') || '[]');
            if (Array.isArray(rawEmps)) {
              const cleaned = rawEmps.filter(
                (e: any) =>
                  e?.id !== uid &&
                  e?.employeeId !== currentUser.employeeId &&
                  (!email || String(e?.email || '').trim().toLowerCase() !== email)
              );
              localStorage.setItem('ojt_employees', JSON.stringify(cleaned));
            }
          } catch {}
          logout();
          navigate('/register?role=trainee', { replace: true });
        }
      } catch {
        // Network/dev offline — skip check
      }
    };

    void verifyAccountExists();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.email, currentUser?.role, logout, navigate]);

  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 shadow-sm">
          Redirecting to login...
        </div>
      </div>
    );
  }

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const confirmLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const avatarUrl = employee?.photo || currentUser?.photo || '';
  const displayName = employee?.name || currentUser?.name || 'Trainee';
  const displayId = employee?.employeeId || currentUser?.employeeId || 'OJT-STUDENT';
  const displayEmail = employee?.email || currentUser?.email || '';

  const submittedDocs = employee?.submittedDocuments || {};
  const docKeys = REQUIRED_TRAINEE_DOC_KEYS;
  const totalRequired = docKeys.length;
  const uploadedDocsCount = docKeys.filter((k) => {
    const doc = getTraineeDocItem(submittedDocs, k);
    return hasRealUploadedDocFile(doc);
  }).length;
  const missingDocsCount = Math.max(0, totalRequired - uploadedDocsCount);
  const isAttendanceUnlocked = isTraineeEnrolledAndDeployed(employee);

  const traineeEvaluation = evaluations.find(
    (e) => e.employeeId === employee?.id || e.employeeId === employee?.employeeId
  );

  const answeredQuestionsCount = countAnsweredQuestions(traineeEvaluation?.questionnaire);
  const isQuestionnaireComplete = answeredQuestionsCount >= 9;

  const activeAnnouncements = getActiveAnnouncements
    ? getActiveAnnouncements('employee')
    : announcements.filter((a) => !a.expiresAt || new Date(a.expiresAt) >= new Date());
  const activeAnnouncementCount = activeAnnouncements.length;

  const handleMobileNavClick = (to: string) => {
    navigate(to);
    setSidebarOpen(false);
  };

  const renderSidebarContent = (isMobile = false) => (
    <>
      {/* Brand Header */}
      <div className="p-5 border-b border-[#0E1D35] bg-[#0E1D35]/40">
        <div className="flex items-center justify-between">
          <NavLink
            to="/app"
            onClick={() => isMobile && setSidebarOpen(false)}
            className="flex items-center gap-3 hover:opacity-90 transition-opacity"
          >
            <div className="w-10 h-10 bg-white rounded-full p-0.5 shadow flex items-center justify-center shrink-0">
              <img src="/chmsu-logo.png" alt="CHMSU Logo" className="w-full h-full object-contain rounded-full" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-white font-bold text-xs sm:text-[13px] leading-snug">CHMSU OJT Management System</div>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-400/30 text-[11px] font-semibold mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                <span>Trainee Panel</span>
              </div>
            </div>
          </NavLink>
          {isMobile && (
            <button
              onClick={() => setSidebarOpen(false)}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-[#1E3A66] transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          )}
        </div>

        {/* Academic Year Environment Indicator */}
        <div className="mt-3.5 flex items-center justify-between px-3 py-1.5 bg-[#0E1D35]/60 rounded-xl border border-[#1E3A66] text-[11px] text-blue-100 font-semibold">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#146B4D] animate-pulse" />
            <span>AY {settings?.activeAcademicYear || '2026-2027'}</span>
          </div>
          <span className="text-[10px] text-[#D9A441] uppercase tracking-wider font-bold">Active</span>
        </div>
      </div>

      {/* Navigation Items */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto scrollbar-none">
        {navItems.map((item) => {
          const { to, label, icon: Icon, end } = item;
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => {
                if (isMobile) {
                  setSidebarOpen(false);
                }
              }}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-sm font-medium ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'text-slate-300 hover:bg-[#1E3A66] hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div className={`relative p-1.5 rounded-xl transition-all ${isActive ? 'bg-white/15' : ''}`}>
                    <Icon size={18} />
                    {isActive && (
                      <motion.div
                        layoutId={isMobile ? 'nav-indicator-mobile' : 'nav-indicator-desktop'}
                        className="absolute inset-0 bg-white/10 rounded-xl -z-10"
                      />
                    )}
                  </div>
                  <span className="text-sm font-medium whitespace-nowrap">{label}</span>
                  {(item as any).isTimeNav && !isAttendanceUnlocked && (
                    <span
                      className="ml-auto inline-flex items-center gap-1 text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30"
                      title="Attendance locked until documents are verified and Instructor deploys you to a designated HTE"
                    >
                      <Lock size={9} /> Locked
                    </span>
                  )}
                  {(item as any).isDocNav && (
                    <span
                      className={`ml-auto text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                        missingDocsCount > 0
                          ? 'bg-[#DC6B2F] text-white shadow-sm'
                          : 'bg-[#146B4D]/30 text-emerald-300 border border-[#146B4D]/50'
                      }`}
                    >
                      {missingDocsCount > 0 ? `${missingDocsCount} left` : `${totalRequired}/${totalRequired}`}
                    </span>
                  )}
                  {(item as any).isEvalNav && (
                    <span
                      className={`ml-auto text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        isQuestionnaireComplete
                          ? 'bg-[#146B4D]/30 text-emerald-300 border border-[#146B4D]/50'
                          : answeredQuestionsCount > 0
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                          : 'bg-slate-700/50 text-slate-400 border border-slate-600/50'
                      }`}
                    >
                      {isQuestionnaireComplete
                        ? 'Answered'
                        : answeredQuestionsCount > 0
                        ? `${answeredQuestionsCount}/9`
                        : 'Pending'}
                    </span>
                  )}
                  {(item as any).isAnnounceNav && activeAnnouncementCount > 0 && (
                    <span className="ml-auto bg-[#DC6B2F] text-white text-xs rounded-full w-5 h-5 flex items-center justify-center font-bold shadow-sm">
                      {activeAnnouncementCount}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* User Profile Footer (Static display badge, not clickable since Profile is accessible via navigation) */}
      <div className="p-3 border-t border-[#0E1D35] bg-[#0E1D35]/30">
        <div
          className="flex items-center gap-2.5 px-3 py-2 mb-2 rounded-xl bg-[#0E1D35]/40 select-none cursor-default"
        >
          <UserAvatar
            photo={avatarUrl}
            name={displayName}
            role="employee"
            size="md"
            className="border border-white/20 shadow-inner"
          />
          <div className="min-w-0 flex-1">
            <div className="text-white text-xs font-bold truncate">{displayName}</div>
            <div className="text-blue-300 text-[10px] truncate">{displayId}</div>
          </div>
        </div>
        <button
          onClick={() => {
            if (isMobile) setSidebarOpen(false);
            handleLogout();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-slate-300 hover:text-white hover:bg-[#1E3A66] rounded-xl transition-all text-sm font-medium cursor-pointer"
        >
          <LogOut size={15} />
          Logout
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen bg-[#F7F7F3] text-[#1F2937] overflow-hidden font-sans">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-64 bg-[#152B4D] flex-col shrink-0 no-print border-r border-[#0E1D35] shadow-xl">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Left Sidebar Drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSidebarOpen(false)}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-[998] lg:hidden no-print"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 280 }}
              className="fixed inset-y-0 left-0 z-[999] w-72 bg-[#152B4D] flex flex-col shadow-2xl lg:hidden no-print border-r border-[#0E1D35]"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Header */}
        <header className="bg-gradient-to-r from-[#152B4D] to-[#1E3A66] text-white shadow-md z-10 no-print border-b border-[#0E1D35]">
          <div className="max-w-md lg:max-w-none mx-auto px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              {/* Mobile Sidebar Toggle Button */}
              <button
                onClick={() => setSidebarOpen(true)}
                className="relative lg:hidden p-2 rounded-xl text-blue-200 hover:text-white hover:bg-[#152B4D] transition-colors focus:outline-none focus:ring-2 focus:ring-[#146B4D] cursor-pointer"
                aria-label="Open Navigation"
              >
                <Menu size={22} />
                {activeAnnouncementCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-[#DC6B2F] rounded-full border-2 border-[#152B4D] shadow-sm" />
                )}
              </button>

              <NavLink to="/app" className="flex items-center gap-2.5 hover:opacity-95 transition-opacity">
                <div className="w-8 h-8 bg-white rounded-full p-0.5 shadow flex items-center justify-center shrink-0">
                  <img src="/chmsu-logo.png" alt="CHMSU Logo" className="w-full h-full object-contain rounded-full" />
                </div>
                <div>
                  <div className="text-xs text-blue-200 leading-tight">CHMSU OJT System</div>
                  <div className="text-sm font-bold leading-tight truncate max-w-[130px] sm:max-w-[200px]">{displayName}</div>
                </div>
              </NavLink>

              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 bg-[#0E1D35]/60 border border-[#1E3A66] text-blue-100 rounded-full text-[11px] font-bold shadow-sm" title="Active Academic Environment">
                <span className="w-1.5 h-1.5 bg-[#146B4D] rounded-full animate-pulse" />
                <span>AY {settings?.activeAcademicYear || '2026-2027'}</span>
              </div>
            </div>

            {/* Right Header: Notification Bell with System Log History */}
            <div className="flex items-center gap-2 relative">
              <SystemLogBellButton
                currentUserRole="employee"
                currentUserId={employee?.id || currentUser?.id}
                theme="dark"
                extraNotifications={ojtNotifications}
                readExtraNotifIds={readNotifIds}
                onMarkExtraNotifRead={handleMarkAsRead}
                shiftSummary={{
                  schedule: '8:00 AM – 5:00 PM',
                  statusText: todayRecord?.timeOut
                    ? 'Shift Completed'
                    : todayRecord?.timeIn
                      ? 'Currently Clocked In'
                      : 'Not Clocked In',
                  statusVariant: todayRecord?.timeOut
                    ? 'completed'
                    : todayRecord?.timeIn
                      ? 'clocked_in'
                      : 'not_clocked_in',
                }}
              />
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto pb-6">
          <div className="max-w-md lg:max-w-none mx-auto px-4 py-4 lg:p-6">
            <Outlet />
          </div>
        </main>
      </div>

      <LogoutConfirmModal
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={confirmLogout}
      />
    </div>
  );
}
