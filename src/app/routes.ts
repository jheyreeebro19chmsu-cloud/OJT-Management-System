import { PortalChooser, PortalGuard, LegacyPortal } from './components/Portals';
import { portalNames } from './utils/portals';
import React from 'react';
import { createBrowserRouter, isRouteErrorResponse, useRouteError, Navigate } from 'react-router-dom';

import { AdminLayout } from './components/AdminLayout';
import { EmployeeLayout } from './components/EmployeeLayout';
import { HTELayout } from './components/HTELayout';
import { Login } from './pages/Login';
import OAuthCallback from './pages/OAuthCallback';
function isDynamicChunkLoadError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('unable to preload css') ||
    msg.includes('mime type') ||
    err?.name === 'ChunkLoadError'
  );
}

function triggerFreshDeployReload(sessionKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReload = Number(window.sessionStorage.getItem(sessionKey) || '0');
    if (Date.now() - lastReload > 10_000) {
      window.sessionStorage.setItem(sessionKey, String(Date.now()));
      fetch(window.location.href, { cache: 'reload' })
        .catch(() => {})
        .finally(() => window.location.reload());
      return true;
    }
  } catch {
    window.location.reload();
    return true;
  }
  return false;
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | any>,
  componentName: string
) {
  return React.lazy(async () => {
    const sessionKey = `retry_import_${componentName}`;
    try {
      const module = await factory();
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(sessionKey);
        } catch {}
      }
      return module.default ? module : { default: module };
    } catch (error: any) {
      console.warn(`Dynamic chunk loading failed for ${componentName}:`, error);
      if (isDynamicChunkLoadError(error) && triggerFreshDeployReload(sessionKey)) {
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}

const AdminDashboard = lazyWithRetry(() => import('./pages/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })), 'AdminDashboard');
const AdminEmployees = lazyWithRetry(() => import('./pages/admin/AdminEmployees').then(m => ({ default: m.AdminEmployees })), 'AdminEmployees');
const AdminGeofence = lazyWithRetry(() => import('./pages/admin/AdminGeofence').then(m => ({ default: m.AdminGeofence })), 'AdminGeofence');
const AdminReports = lazyWithRetry(() => import('./pages/admin/AdminReports').then(m => ({ default: m.AdminReports })), 'AdminReports');
const AdminSettings = lazyWithRetry(() => import('./pages/admin/AdminSettings').then(m => ({ default: m.AdminSettings })), 'AdminSettings');
const AcademicYearManagement = lazyWithRetry(() => import('./pages/admin/AcademicYearManagement').then(m => ({ default: m.AcademicYearManagement })), 'AcademicYearManagement');
const AccountProfile = lazyWithRetry(() => import('./pages/AccountProfile').then(m => ({ default: m.AccountProfile })), 'AccountProfile');
const AdminEvaluations = lazyWithRetry(() => import('./pages/admin/AdminEvaluations').then(m => ({ default: m.AdminEvaluations })), 'AdminEvaluations');
const AdminAnnouncements = lazyWithRetry(() => import('./pages/admin/AdminAnnouncements').then(m => ({ default: m.AdminAnnouncements })), 'AdminAnnouncements');
const HostFeedback = lazyWithRetry(() => import('./pages/HostFeedback').then(m => ({ default: m.HostFeedback })), 'HostFeedback');
const AdminHostFeedback = lazyWithRetry(() => import('./pages/admin/AdminHostFeedback').then(m => ({ default: m.AdminHostFeedback })), 'AdminHostFeedback');
const Announcements = lazyWithRetry(() => import('./pages/Announcements').then(m => ({ default: m.Announcements })), 'Announcements');
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })), 'Dashboard');
const HTEDashboard = lazyWithRetry(() => import('./pages/HTEDashboard').then(m => ({ default: m.HTEDashboard })), 'HTEDashboard');
const HTETrainees = lazyWithRetry(() => import('./pages/HTETrainees').then(m => ({ default: m.HTETrainees })), 'HTETrainees');
const HTEEvaluations = lazyWithRetry(() => import('./pages/HTEEvaluations').then(m => ({ default: m.HTEEvaluations })), 'HTEEvaluations');
const HTEAnnouncements = lazyWithRetry(() => import('./pages/HTEAnnouncements').then(m => ({ default: m.HTEAnnouncements })), 'HTEAnnouncements');
const HTERecords = lazyWithRetry(() => import('./pages/HTERecords').then(m => ({ default: m.HTERecords })), 'HTERecords');
const HTESettings = lazyWithRetry(() => import('./pages/HTESettings').then(m => ({ default: m.HTESettings })), 'HTESettings');
const InstructorQR = lazyWithRetry(() => import('./pages/InstructorQR'), 'InstructorQR');
const Profile = lazyWithRetry(() => import('./pages/Profile').then(m => ({ default: m.Profile })), 'Profile');
const QRScanner = lazyWithRetry(() => import('./pages/QRScanner'), 'QRScanner');
const Records = lazyWithRetry(() => import('./pages/Records').then(m => ({ default: m.Records })), 'Records');
const Register = lazyWithRetry(() => import('./pages/Register').then(m => ({ default: m.Register })), 'Register');
const TimeRecord = lazyWithRetry(() => import('./pages/TimeRecord').then(m => ({ default: m.TimeRecord })), 'TimeRecord');
const Documents = lazyWithRetry(() => import('./pages/Documents').then(m => ({ default: m.Documents })), 'Documents');
const TraineeEvaluation = lazyWithRetry(() => import('./pages/TraineeEvaluation').then(m => ({ default: m.TraineeEvaluation })), 'TraineeEvaluation');
const AdminMonitoringReport = lazyWithRetry(() => import('./pages/admin/AdminMonitoringReport').then(m => ({ default: m.AdminMonitoringReport })), 'AdminMonitoringReport');
const MonitoringReport = lazyWithRetry(() => import('./pages/MonitoringReport').then(m => ({ default: m.MonitoringReport })), 'MonitoringReport');

const routeLoaders: Record<string, () => Promise<any>> = {
  '/trainee': () => import('./pages/Dashboard'),
  '/trainee/dashboard': () => import('./pages/Dashboard'),
  '/register': () => import('./pages/Register'),
  '/instructor': () => import('./pages/admin/AdminDashboard'),
  '/instructor/dashboard': () => import('./pages/admin/AdminDashboard'),
  '/instructor/employees': () => import('./pages/admin/AdminEmployees'),
  '/instructor/documents': () => import('./pages/admin/AdminEmployees'),
  '/instructor/records': () => import('./pages/admin/AdminEmployees'),
  '/instructor/geofence': () => import('./pages/admin/AdminGeofence'),
  '/instructor/reports': () => import('./pages/admin/AdminReports'),
  '/instructor/evaluations': () => import('./pages/admin/AdminEvaluations'),
  '/instructor/host-feedback': () => import('./pages/admin/AdminHostFeedback'),
  '/instructor/announcements': () => import('./pages/admin/AdminAnnouncements'),
  '/instructor/academic-years': () => import('./pages/admin/AcademicYearManagement'),
  '/instructor/settings': () => import('./pages/admin/AdminSettings'),
  '/instructor/monitoring-report': () => import('./pages/admin/AdminMonitoringReport'),
  '/trainee/monitoring-report': () => import('./pages/MonitoringReport'),
  '/instructor/profile': () => import('./pages/AccountProfile'),
  '/hte': () => import('./pages/HTEDashboard'),
  '/hte/dashboard': () => import('./pages/HTEDashboard'),
  '/hte/trainees': () => import('./pages/HTETrainees'),
  '/hte/records': () => import('./pages/HTERecords'),
  '/hte/evaluations': () => import('./pages/HTEEvaluations'),
  '/hte/announcements': () => import('./pages/HTEAnnouncements'),
  '/hte/settings': () => import('./pages/HTESettings'),
  '/hte/profile': () => import('./pages/AccountProfile'),
};

export function preloadRoute(path: string) {
  const loader = routeLoaders[path];
  if (loader) {
    loader().catch(() => { });
  }
}

export function preloadAllAdminRoutes() {
  const adminPaths = [
    '/instructor/employees',
    '/instructor/documents',
    '/instructor/reports',
    '/instructor/geofence',
    '/instructor/evaluations',
    '/instructor/host-feedback',
    '/instructor/announcements',
    '/instructor/academic-years',
    '/instructor/monitoring-report',
    '/instructor/settings',
    '/instructor/profile',
  ];
  for (const path of adminPaths) {
    preloadRoute(path);
  }
}

function RouteErrorFallback() {
  const error = useRouteError();
  let message = 'Something went wrong while loading this page.';
  if (isRouteErrorResponse(error)) {
    message = `${error.status} ${error.statusText}`;
  } else if (error instanceof Error) {
    message = error.message;
    if (isDynamicChunkLoadError(error) && triggerFreshDeployReload('route_error_reloaded_ts')) {
      return React.createElement(
        'div',
        { className: 'min-h-screen flex items-center justify-center bg-slate-50' },
        React.createElement('div', { className: 'animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600' })
      );
    }
  }
  return React.createElement(
    'div',
    { className: 'min-h-screen flex items-center justify-center bg-slate-50 p-6' },
    React.createElement(
      'div',
      { className: 'w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm' },
      React.createElement('h2', { className: 'text-lg font-semibold text-slate-900' }, 'Unexpected Application Error'),
      React.createElement('p', { className: 'mt-2 text-sm text-slate-600' }, message),
      React.createElement(
        'div',
        { className: 'mt-4 flex flex-wrap items-center gap-3' },
        React.createElement(
          'button',
          {
            type: 'button',
            onClick: () => {
              if (typeof window !== 'undefined') {
                const p = window.location.pathname;
                const dest = p.startsWith('/instructor') ? '/instructor' : p.startsWith('/hte') ? '/hte' : '/trainee';
                window.location.href = dest;
              }
            },
            className:
              'inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer',
          },
          'Return to Dashboard'
        ),
        React.createElement(
          'button',
          {
            type: 'button',
            onClick: () => {
              if (typeof window !== 'undefined') {
                try {
                  window.sessionStorage.clear();
                } catch {}
                fetch(window.location.href, { cache: 'reload' })
                  .catch(() => {})
                  .finally(() => window.location.reload());
              }
            },
            className:
              'inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 transition-colors cursor-pointer',
          },
          'Reload App'
        )
      )
    )
  );
}

const routeErrorElement = React.createElement(RouteErrorFallback);

function SuspenseLayout({ children }: { children: React.ReactNode }) {
  return React.createElement(
    React.Suspense,
    {
      fallback: React.createElement(
        'div',
        { className: 'flex flex-col items-center justify-center min-h-[340px] w-full p-8 text-slate-400' },
        React.createElement('div', { className: 'w-7 h-7 rounded-full border-2 border-slate-200 border-t-purple-600 animate-spin mb-2.5' }),
        React.createElement('span', { className: 'text-xs font-semibold text-slate-500' }, 'Loading page...')
      )
    },
    children
  );
}

function withSuspense(Component: React.ComponentType) {
  return React.createElement(SuspenseLayout, null, React.createElement(Component));
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: React.createElement(() => {
      const { search, hash } = window.location;
      return /[?#&](code|access_token|error|error_description)=/.test(search + hash)
        ? React.createElement(Login)
        : React.createElement(PortalChooser);
    }),
    errorElement: routeErrorElement,
  },
  ...portalNames.flatMap(portal => [
    {
      path: '/' + portal + '/login',
      element: React.createElement(Login, { key: portal, portal }),
      errorElement: routeErrorElement,
    },
    {
      path: '/' + portal + '/register',
      element: withSuspense(() => React.createElement(Register, { key: portal, portal })),
      errorElement: routeErrorElement,
    },
  ]),
  {
    path: '/admin/*',
    element: React.createElement(LegacyPortal),
  },
  {
    path: '/app/*',
    element: React.createElement(LegacyPortal),
    errorElement: routeErrorElement,
  },
  {
    path: '/login',
    element: React.createElement(Login),
    errorElement: routeErrorElement,
  },
  {
    path: '/register',
    element: withSuspense(Register),
    errorElement: routeErrorElement,
  },
  {
    path: '/oauth-callback',
    element: React.createElement(OAuthCallback),
    errorElement: routeErrorElement,
  },
  {
    path: '/host/feedback',
    element: React.createElement(PortalGuard, { portal: 'hte' }, withSuspense(() => React.createElement(HTELayout, null, React.createElement(HTEEvaluations)))),
    errorElement: routeErrorElement,
  },
  {
    path: '/dashboard',
    element: React.createElement(Navigate, { to: '/trainee', replace: true }),
  },
  {
    path: '/trainee',
    element: React.createElement(PortalGuard, { portal: 'trainee' }, withSuspense(EmployeeLayout)),
    errorElement: routeErrorElement,
    children: [
      { index: true, element: withSuspense(Dashboard) },
      { path: 'dashboard', element: withSuspense(Dashboard) },
      { path: 'time-record', element: withSuspense(TimeRecord) },
      { path: 'records', element: withSuspense(Records) },
      { path: 'documents', element: withSuspense(Documents) },
      { path: 'announcements', element: withSuspense(Announcements) },
      { path: 'evaluation', element: withSuspense(TraineeEvaluation) },
      { path: 'questionnaire', element: withSuspense(TraineeEvaluation) },
      { path: 'hte-feedback', element: withSuspense(TraineeEvaluation) },
      { path: 'profile', element: withSuspense(Profile) },
      { path: 'settings', element: withSuspense(Profile) },
      { path: 'monitoring-report', element: withSuspense(MonitoringReport) },
      { path: 'instructor-qr', element: withSuspense(InstructorQR) },
      { path: 'scan-qr', element: withSuspense(QRScanner) },
    ],
  },
  {
    path: '/instructor',
    element: React.createElement(PortalGuard, { portal: 'instructor' }, React.createElement(AdminLayout)),
    errorElement: routeErrorElement,
    children: [
      { index: true, element: withSuspense(AdminDashboard) },
      { path: 'dashboard', element: withSuspense(AdminDashboard) },
      { path: 'employees', element: withSuspense(AdminEmployees) },
      { path: 'documents', element: withSuspense(AdminEmployees) },
      { path: 'records', element: withSuspense(AdminEmployees) },
      { path: 'geofence', element: withSuspense(AdminGeofence) },
      { path: 'reports', element: withSuspense(AdminReports) },
      { path: 'evaluations', element: withSuspense(AdminEvaluations) },
      { path: 'host-feedback', element: withSuspense(AdminHostFeedback) },
      { path: 'announcements', element: withSuspense(AdminAnnouncements) },
      { path: 'academic-years', element: withSuspense(AcademicYearManagement) },
      { path: 'monitoring-report', element: withSuspense(AdminMonitoringReport) },
      { path: 'settings', element: withSuspense(AdminSettings) },
      { path: 'profile', element: withSuspense(() => React.createElement(AccountProfile, { role: 'admin' })) },
    ],
  },
  {
    path: '/hte',
    element: React.createElement(PortalGuard, { portal: 'hte' }, React.createElement(HTELayout)),
    errorElement: routeErrorElement,
    children: [
      { index: true, element: withSuspense(HTEDashboard) },
      { path: 'dashboard', element: withSuspense(HTEDashboard) },
      { path: 'trainees', element: withSuspense(HTETrainees) },
      { path: 'records', element: withSuspense(HTERecords) },
      { path: 'evaluations', element: withSuspense(HTEEvaluations) },
      { path: 'announcements', element: withSuspense(HTEAnnouncements) },
      { path: 'applications', element: withSuspense(HTERecords) },
      { path: 'approvals', element: withSuspense(HTERecords) },
      { path: 'registrations', element: withSuspense(HTERecords) },
      { path: 'settings', element: withSuspense(HTESettings) },
      { path: 'profile', element: withSuspense(() => React.createElement(AccountProfile, { role: 'hte' })) },
    ],
  },
  {
    path: '*',
    element: React.createElement(PortalChooser, { restore: false }),
  },
]);
