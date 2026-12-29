import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowRight, Building2, GraduationCap, Presentation } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '../store/AppContext';
import { canonicalPath, portalHome, portalNames, portals, sessionPortal, type Portal } from '../utils/portals';

export function PortalGuard({ portal, children }: { portal: Portal; children?: ReactNode }) {
  const { currentUser } = useApp();
  const active = sessionPortal(currentUser?.role);
  if (!active) return <Navigate to={`/${portal}/login`} replace />;
  if (active !== portal) return <Navigate to={'/' + active} replace />;
  return <>{children}</>;
}

export function LegacyPortal() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={canonicalPath(pathname) + search + hash} replace />;
}

const styles = {
  trainee: { Icon: GraduationCap, color: 'bg-blue-50 text-blue-700' },
  instructor: { Icon: Presentation, color: 'bg-violet-50 text-violet-700' },
  hte: { Icon: Building2, color: 'bg-emerald-50 text-emerald-700' },
};

export function PortalChooser({ restore = true } = {}) {
  const { currentUser } = useApp();
  const active = sessionPortal(currentUser?.role);
  if (active) return <Navigate to={portalHome(active, restore ? sessionStorage.getItem('last_active_route') : null)} replace />;
  return (
    <main className="min-h-screen bg-slate-950 text-white px-5 py-12 grid place-items-center">
      <div className="w-full max-w-4xl text-center">
        <img src="/chmsu-logo.png" alt="CHMSU" className="mx-auto h-20 w-20 object-contain" />
        <p className="mt-5 text-sm text-blue-200">Carlos Hilado Memorial State University</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">CHMSU OJT Management System</h1>
        <p className="mt-3 text-slate-300">Choose your portal to sign in or create an account.</p>
        <nav aria-label="OJT portals" className="mt-9 grid gap-4 sm:grid-cols-3 text-left">
          {portalNames.map(key => {
            const { title, description } = portals[key];
            const { Icon, color } = styles[key];
            return (
              <Link key={key} to={`/${key}/login`} className="group flex flex-col rounded-2xl bg-white p-6 text-slate-900 hover:bg-blue-50 focus-visible:ring-4 ring-sky-400">
                <span className={`w-fit p-3 rounded-xl ${color}`}><Icon size={26} /></span>
                <h2 className="mt-4 text-xl font-bold">{title} Portal</h2>
                <p className="mt-2 mb-6 text-sm text-slate-600 flex-1">{description}</p>
                <span className="flex justify-between text-sm font-bold text-blue-700">Open portal <ArrowRight size={18} /></span>
              </Link>
            );
          })}
        </nav>
      </div>
    </main>
  );
}
