import {
  LayoutDashboard,
  Users,
  Clock,
  Star,
  Megaphone,
  Settings,
  User,
  LogOut,
  Menu,
  X,
  Building,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';

import { useApp } from '../store/AppContext';
import { getPhotoUrl } from '../services/config';
import { UserAvatar } from './UserAvatar';
import { LogoutConfirmModal } from './ui/LogoutConfirmModal';
import { preloadRoute } from '../routes';
import { SystemLogBellButton } from './SystemLogBellButton';

interface HTELayoutProps {
  children?: React.ReactNode;
  hteCompany?: string;
}

const navItems = [
  { to: '/hte', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/hte/trainees', label: 'Trainees', icon: Users, end: false },
  { to: '/hte/records', label: 'DTR Records', icon: Clock, end: false },
  { to: '/hte/evaluations', label: 'Evaluations', icon: Star, end: false },
  { to: '/hte/announcements', label: 'Announcements', icon: Megaphone, end: false },
  { to: '/hte/settings', label: 'Settings', icon: Settings, end: false },
  { to: '/hte/profile', label: 'Profile', icon: User, end: false },
];

export function HTELayout({ children, hteCompany }: HTELayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser, logout, getCurrentEmployee, settings, announcements, getActiveAnnouncements } = useApp();

  useEffect(() => {
    if (typeof window !== 'undefined' && location.pathname.startsWith('/hte')) {
      try {
        sessionStorage.setItem('last_active_route', location.pathname + location.search);
      } catch {}
    }
  }, [location.pathname, location.search]);
  const employee = getCurrentEmployee();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const activeHteAnnouncements = getActiveAnnouncements
    ? getActiveAnnouncements('hte')
    : announcements.filter((a) => !a.expiresAt || new Date(a.expiresAt) >= new Date());
  const hteAnnounceCount = activeHteAnnouncements.length;

  useEffect(() => {
    if (!currentUser) {
      navigate('/hte/login', { replace: true });
    } else if (currentUser.role === 'admin') {
      navigate('/instructor', { replace: true });
    } else if (currentUser.role === 'employee' || (currentUser as any).role === 'trainee') {
      navigate('/trainee', { replace: true });
    }
  }, [currentUser, navigate]);

  const hteUser = React.useMemo(() => {
    try {
      const stored = localStorage.getItem('ojt_hte_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }, []);

  const companyName = React.useMemo(() => {
    if (hteCompany && hteCompany !== 'Host Training Establishment' && hteCompany !== 'Host Training Establishment Partner') {
      return hteCompany;
    }
    const c = currentUser?.companyName || employee?.companyName || hteUser?.companyName || localStorage.getItem('ojt_hte_company');
    if (c && c !== 'Host Training Establishment' && c !== 'Host Training Establishment Partner') {
      return c;
    }
    const email = (currentUser?.email || employee?.email || hteUser?.email || '').toLowerCase().trim();
    const id = currentUser?.id || employee?.id || hteUser?.id;
    if (email.includes('reejhey') || id === '95558630-499b-4aac-b869-ba64b0694e8c') {
      return 'Printing Services';
    }
    if (email.includes('ebro') || id === '89405c66-015c-407a-937b-71ab37b829d7') {
      return 'Concentrix';
    }
    return 'Printing Services';
  }, [hteCompany, currentUser, employee, hteUser]);

  const avatarSource = employee?.photo || currentUser?.photo || hteUser?.photo || '';
  const avatarName = employee?.name || currentUser?.name || hteUser?.name || 'HTE Supervisor';
  const supervisorRole = employee?.position || hteUser?.position || 'HTE Representative';

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const confirmLogout = () => {
    logout();
    navigate('/hte/login', { replace: true });
  };

  const renderSidebarContent = (isMobile = false) => (
    <>
      {/* Brand Header */}
      <div className="p-5 border-b border-[#0E1D35] bg-[#0E1D35]/40">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white rounded-full p-0.5 shadow flex items-center justify-center shrink-0">
              <img src="/chmsu-logo.png" alt="CHMSU Logo" className="w-full h-full object-contain rounded-full" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-white font-bold text-xs sm:text-[13px] leading-snug">CHMSU OJT Management System</div>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[11px] font-semibold mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>HTE Panel</span>
              </div>
            </div>
          </div>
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

      {/* Navigation Items on the Left */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto scrollbar-none">
        {navItems.map((item) => {
          const { to, label, icon: Icon, end } = item;
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => isMobile && setSidebarOpen(false)}
              onMouseEnter={() => preloadRoute(to)}
              onTouchStart={() => preloadRoute(to)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-sm font-medium ${
                  isActive
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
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
                        layoutId={isMobile ? 'nav-indicator-hte-mobile' : 'nav-indicator-hte'}
                        className="absolute inset-0 bg-white/10 rounded-xl -z-10"
                      />
                    )}
                  </div>
                  <span className="text-sm font-medium">{label}</span>
                  {label === 'Announcements' && hteAnnounceCount > 0 && (
                    <span className="ml-auto bg-[#DC6B2F] text-white text-xs rounded-full w-5 h-5 flex items-center justify-center font-bold shadow-sm">
                      {hteAnnounceCount}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Supervisor User Footer on Left Sidebar (Static display badge, not clickable since Profile is accessible via navigation) */}
      <div className="p-3 border-t border-[#0E1D35] bg-[#0E1D35]/30">
        <div
          className="flex items-center gap-2.5 px-3 py-2 mb-2 rounded-xl bg-[#0E1D35]/40 select-none cursor-default"
        >
          <UserAvatar
            photo={avatarSource}
            name={avatarName}
            role="hte"
            size="md"
            className="border border-white/20 shadow-inner"
          />
          <div className="min-w-0 flex-1">
            <div className="text-white text-xs font-bold truncate">{avatarName}</div>
            <div className="text-blue-300 text-[10px] truncate">{companyName}</div>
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
      {/* Desktop Left Sidebar (Matching Instructor & Trainee) */}
      <aside className="hidden lg:flex w-64 bg-[#152B4D] flex-col shrink-0 no-print border-r border-[#0E1D35] shadow-xl">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Left Sidebar Drawer (Navigation on the Left) */}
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

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header with Hamburger Navigation Button on the Left */}
        <header className="bg-gradient-to-r from-[#152B4D] to-[#1E3A66] text-white shadow-md z-10 no-print border-b border-[#0E1D35]">
          <div className="max-w-md lg:max-w-none mx-auto px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              {/* Mobile Sidebar Toggle Button on the Left */}
              <button
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden p-2 rounded-xl text-blue-200 hover:text-white hover:bg-[#152B4D] transition-colors focus:outline-none focus:ring-2 focus:ring-[#146B4D] cursor-pointer"
                aria-label="Open Navigation"
              >
                <Menu size={22} />
              </button>

              <NavLink to="/hte" className="flex items-center gap-2.5 hover:opacity-95 transition-opacity">
                <div className="w-8 h-8 bg-white rounded-full p-0.5 shadow flex items-center justify-center shrink-0">
                  <img src="/chmsu-logo.png" alt="CHMSU Logo" className="w-full h-full object-contain rounded-full" />
                </div>
                <div>
                  <div className="text-xs text-blue-200 leading-tight">CHMSU OJT System</div>
                  <div className="text-sm font-bold leading-tight truncate max-w-[130px] sm:max-w-[200px]">{companyName}</div>
                </div>
              </NavLink>

              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 bg-[#0E1D35]/60 border border-[#1E3A66] text-blue-100 rounded-full text-[11px] font-bold shadow-sm" title="Active Academic Environment">
                <span className="w-1.5 h-1.5 bg-[#146B4D] rounded-full animate-pulse" />
                <span>AY {settings?.activeAcademicYear || '2026-2027'}</span>
              </div>
            </div>

            {/* Right Header: Notification Bell with System Log History */}
            <div className="flex items-center gap-2">
              <SystemLogBellButton
                currentUserRole="hte"
                currentUserId={currentUser?.id}
                theme="dark"
              />
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto pb-6 lg:pb-8">
          <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">
            {children || <Outlet />}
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
