export const portals = {
  trainee: { title: 'Trainee', role: 'trainee', description: 'Log attendance, submit documents and track your OJT hours.' },
  instructor: { title: 'Instructor', role: 'admin', description: 'Review applications, assign HTEs and monitor trainee progress.' },
  hte: { title: 'HTE', role: 'hte', description: 'Monitor assigned trainees, review attendance and submit evaluations.' },
} as const;

export type Portal = keyof typeof portals;
export const portalNames = Object.keys(portals) as Portal[];

export function sessionPortal(role?: string): Portal | null {
  switch (role?.toLowerCase()) {
    case 'admin': case 'instructor': case 'coordinator': return 'instructor';
    case 'employee': case 'trainee': return 'trainee';
    case 'host': case 'hte': return 'hte';
    default: return null;
  }
}

// Older employee records may only identify instructors and supervisors by position.
export function accountRole(account: { role?: string; position?: string }) {
  const position = account.position || '';
  const portal = sessionPortal(account.role);
  if (portal) return portal === 'instructor' ? 'admin' : portal === 'hte' ? 'hte' : 'employee';
  if (/instructor|coordinator|admin/i.test(position)) return 'admin';
  if (/hte|supervisor|representative/i.test(position)) return 'hte';
  return 'employee';
}

export function canonicalPath(path: string) {
  return path.replace(/^\/admin(?=\/|[?#]|$)/i, '/instructor')
    .replace(/^\/app(?=\/|[?#]|$)/i, '/trainee');
}

export function portalHome(portal: Portal, last: string | null) {
  const root = '/' + portal;
  const path = canonicalPath(last || '');
  if (!path.startsWith(root + '/') || /[\\]|\.\.|%2e/i.test(path) ||
      /^\/(login|register)(?:[/?#]|$)/i.test(path.slice(root.length))) return root;
  return path;
}

export function authPath(portal: Portal, page: 'login' | 'register') {
  return portal === 'trainee' ? '/' + page : '/' + portal + '/' + page;
}
