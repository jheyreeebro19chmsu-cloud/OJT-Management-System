import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useApp } from '../store/AppContext';
import { authPath, canonicalPath, sessionPortal, type Portal } from '../utils/portals';

export function PortalGuard({ portal, children }: { portal: Portal; children?: ReactNode }) {
  const { currentUser } = useApp();
  const active = sessionPortal(currentUser?.role);
  if (!active) return <Navigate to={authPath(portal, 'login')} replace />;
  if (active !== portal) return <Navigate to={'/' + active} replace />;
  return <>{children}</>;
}

export function LegacyPortal() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={canonicalPath(pathname) + search + hash} replace />;
}

export function PortalFallback() {
  const { currentUser } = useApp();
  const active = sessionPortal(currentUser?.role);
  return <Navigate to={active ? '/' + active : '/'} replace />;
}
